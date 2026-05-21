import { NextRequest, NextResponse } from 'next/server';
import { runAI } from '@/utils/aiClient';
import {
  composeDTSystemPrompt,
  parseDTJson,
  validateConfig,
  DTStage,
  DTScenarioSeed,
  DTTurnMessage,
  DTTurnPayload,
} from '@/lib/designThinking/composer';

export const maxDuration = 60;

interface InteractRequestBody {
  simulationType?: string;
  context?: string;
  difficulty?: string;
  scenarioSeed: DTScenarioSeed;
  history: DTTurnMessage[];
  userMessage: string;
  currentStage: DTStage;
  turnCount: number;
  knownFacts: string[];
  lastOptions: string[];
}

const MAX_TURNS = 10;
const MIN_TURNS = 5;

function buildStateInjector(body: InteractRequestBody): string {
  return `
CURRENT SIMULATION STATE (for your reference; do not echo back to user)

Scenario seed:
${JSON.stringify(body.scenarioSeed, null, 2)}

Current stage: ${body.currentStage}
Turn number (next turn will be): ${body.turnCount + 1} of max ${MAX_TURNS} (minimum ${MIN_TURNS})
Facts already revealed to the participant:
${(body.knownFacts || []).map((f, i) => `  ${i + 1}. ${f}`).join('\n') || '  (none yet)'}

Suggested options shown on the previous turn (do NOT reuse these verbatim):
${(body.lastOptions || []).map((o, i) => `  ${i + 1}. ${o}`).join('\n') || '  (none)'}

Constraints:
- You MUST reveal at least 2 fresh facts this turn.
- You MUST generate 3-5 NEW suggested options different from the previous turn's options.
- You MUST emit a single JSON object matching the schema in the CORE prompt — nothing else.
- If turnCount+1 < ${MIN_TURNS}, isComplete must be false.
- If turnCount+1 >= ${MAX_TURNS}, you should be at the Test & Reflection stage and isComplete should likely be true.
`.trim();
}

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as InteractRequestBody;

    const cfg = validateConfig({
      simulationType: body.simulationType as any,
      context: body.context as any,
      difficulty: body.difficulty as any,
    });
    if (!cfg) {
      return NextResponse.json(
        { error: 'Invalid config. Required: simulationType, context, difficulty.' },
        { status: 400 },
      );
    }
    if (!body.scenarioSeed || !body.userMessage || typeof body.turnCount !== 'number') {
      return NextResponse.json(
        { error: 'Missing scenarioSeed, userMessage, or turnCount.' },
        { status: 400 },
      );
    }

    const systemPrompt = composeDTSystemPrompt(cfg, 'turn');
    const stateInjector = buildStateInjector(body);

    const historyMessages = (body.history || []).map((m) => ({
      role: m.role as 'assistant' | 'user',
      content: m.content,
    }));

    const messages = [
      { role: 'system' as const, content: systemPrompt },
      { role: 'system' as const, content: stateInjector },
      ...historyMessages,
      { role: 'user' as const, content: body.userMessage },
    ];

    let raw = await runAI(messages, 2500);
    let parsed = parseDTJson<DTTurnPayload>(raw);

    if (!parsed || !parsed.narrative || !parsed.question) {
      raw = await runAI(
        [
          ...messages,
          { role: 'assistant', content: raw || '' },
          {
            role: 'user',
            content: 'Your previous output was not valid JSON. Re-emit ONLY the JSON turn payload, no prose.',
          },
        ],
        2500,
      );
      parsed = parseDTJson<DTTurnPayload>(raw);
    }

    if (!parsed || !parsed.narrative || !parsed.question) {
      return NextResponse.json(
        { error: 'AI returned an unparseable response. Please retry.' },
        { status: 502 },
      );
    }

    // Enforce minimum turn count server-side.
    const nextTurnNumber = body.turnCount + 1;
    if (nextTurnNumber < MIN_TURNS && parsed.isComplete) {
      parsed.isComplete = false;
    }
    if (nextTurnNumber >= MAX_TURNS) {
      parsed.isComplete = true;
    }

    // internalQuality is NEVER returned to the client (hard restriction).
    // It can be recomputed at evaluation time from the full history if needed.

    return NextResponse.json({
      narrative: parsed.narrative,
      newFacts: parsed.newFacts || [],
      question: parsed.question,
      options: parsed.options || [],
      stage: parsed.stage,
      isComplete: parsed.isComplete,
      turnCount: nextTurnNumber,
    });
  } catch (error) {
    console.error('Error in Design Thinking interact:', error);
    return NextResponse.json(
      { error: 'Unexpected error processing interaction' },
      { status: 500 },
    );
  }
}

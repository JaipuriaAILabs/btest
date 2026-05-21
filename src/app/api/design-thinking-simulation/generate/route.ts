import { NextRequest, NextResponse } from 'next/server';
import { runAI } from '@/utils/aiClient';
import {
  composeDTSystemPrompt,
  parseDTJson,
  validateConfig,
  DTConfig,
  DTScenarioSeed,
  DTTurnPayload,
} from '@/lib/designThinking/composer';

export const maxDuration = 60;

interface GenerateResponse {
  config: DTConfig;
  scenarioSeed: DTScenarioSeed;
  turn1: DTTurnPayload;
}

const GENERATE_USER_PROMPT = `
Start a new Design Thinking microsimulation now.

Produce TWO things in a single JSON object (and nothing else):

1. "scenarioSeed": the underlying case (do NOT show this to the user verbatim — it is metadata the engine will use). Include:
   - persona (name, role, observable behavior, short profile)
   - background (the situation around them)
   - surfaceProblem (what stakeholders think the problem is)
   - hiddenIssue (the actual underlying problem)
   - constraints (array of 2-4 realistic constraints)
   - stakeholderTension (one sentence describing a tension between two parties)

2. "turn1": the opening turn payload the participant will see. Include:
   - role (the participant's role in the simulation, e.g. "Senior product designer at a digital banking startup")
   - narrative (one short scenario narrative paragraph)
   - newFacts (at least 3 concrete facts, observations, or behaviors)
   - quote (at least one direct user quote or behavioral clue — embed it as a string)
   - question (one challenge question grounded in the facts above)
   - options (3-5 suggested response options)
   - internalQuality (use 3 as a neutral starter value)
   - stage ("Empathy Exploration")
   - isComplete (false)

Return JSON of shape:
{
  "scenarioSeed": { ... },
  "turn1": {
    "role": "...",
    "narrative": "...",
    "newFacts": ["...", "...", "..."],
    "quote": "...",
    "question": "...",
    "options": ["...", "...", "..."],
    "internalQuality": 3,
    "stage": "Empathy Exploration",
    "isComplete": false
  }
}

Respect the simulation type, context, and difficulty layers in the system prompt. Output ONLY the JSON object, no prose before or after.
`.trim();

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const cfg = validateConfig(body);
    if (!cfg) {
      return NextResponse.json(
        { error: 'Invalid config. Required: simulationType, context, difficulty.' },
        { status: 400 },
      );
    }

    const systemPrompt = composeDTSystemPrompt(cfg, 'init');

    let raw = await runAI(
      [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: GENERATE_USER_PROMPT },
      ],
      3500,
    );

    let parsed = parseDTJson<{ scenarioSeed: DTScenarioSeed; turn1: DTTurnPayload & { quote?: string } }>(raw);

    if (!parsed || !parsed.scenarioSeed || !parsed.turn1) {
      // One repair retry — ask the model to re-emit valid JSON only.
      raw = await runAI(
        [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: GENERATE_USER_PROMPT },
          { role: 'assistant', content: raw || '' },
          {
            role: 'user',
            content: 'Your previous output was not valid JSON. Re-emit ONLY the JSON object specified, no prose.',
          },
        ],
        3500,
      );
      parsed = parseDTJson<{ scenarioSeed: DTScenarioSeed; turn1: DTTurnPayload & { quote?: string } }>(raw);
    }

    if (!parsed || !parsed.scenarioSeed || !parsed.turn1) {
      return NextResponse.json(
        { error: 'AI returned an unparseable response. Please retry.' },
        { status: 502 },
      );
    }

    // Fold the optional quote into newFacts so the client sees one fact array.
    if (parsed.turn1.quote && !parsed.turn1.newFacts.includes(parsed.turn1.quote)) {
      parsed.turn1.newFacts = [...parsed.turn1.newFacts, `Quote: "${parsed.turn1.quote}"`];
    }

    const response: GenerateResponse = {
      config: cfg,
      scenarioSeed: parsed.scenarioSeed,
      turn1: {
        narrative: parsed.turn1.narrative,
        newFacts: parsed.turn1.newFacts,
        question: parsed.turn1.question,
        options: parsed.turn1.options || [],
        internalQuality: 3,
        stage: 'Empathy Exploration',
        isComplete: false,
        role: parsed.turn1.role,
      },
    };

    return NextResponse.json(response);
  } catch (error) {
    console.error('Error generating Design Thinking simulation:', error);
    return NextResponse.json(
      { error: 'Unexpected error generating simulation' },
      { status: 500 },
    );
  }
}

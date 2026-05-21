import { NextRequest, NextResponse } from 'next/server';
import { runAI } from '@/utils/aiClient';
import {
  composeDTSystemPrompt,
  parseDTJson,
  validateConfig,
  DTEvaluation,
  DTScenarioSeed,
  DTTurnMessage,
} from '@/lib/designThinking/composer';

export const maxDuration = 60;

interface EvaluateRequestBody {
  simulationType?: string;
  context?: string;
  difficulty?: string;
  scenarioSeed: DTScenarioSeed;
  history: DTTurnMessage[];
  suggestedOptionsLog?: string[][]; // per-turn options shown to the user
}

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

function applyScoringNuances(
  evaluation: DTEvaluation,
  history: DTTurnMessage[],
  suggestedOptionsLog: string[][] | undefined,
): DTEvaluation {
  const userMessages = history.filter((m) => m.role === 'user');
  const optionsByTurn = suggestedOptionsLog || [];

  // Option-only ceiling: if EVERY user message exactly matches one of the options shown that turn, cap overall.
  let allOptionMatches = userMessages.length > 0;
  let customResponses = 0;
  userMessages.forEach((msg, idx) => {
    const opts = optionsByTurn[idx] || [];
    const matched = opts.some((o) => o.trim().toLowerCase() === msg.content.trim().toLowerCase());
    if (!matched) {
      customResponses += 1;
      allOptionMatches = false;
    }
  });

  let overall = evaluation.overallScore;

  if (allOptionMatches && userMessages.length > 0) {
    overall = Math.min(overall, 75);
  }

  // Custom response bonus — small bump if half or more responses were custom.
  if (userMessages.length > 0 && customResponses / userMessages.length >= 0.5) {
    overall = Math.min(100, overall + 3);
  }

  // Turn count signal — light reward for tight, high-quality completion (5-7 turns AND high overall).
  const assistantTurns = history.filter((m) => m.role === 'assistant').length;
  if (assistantTurns >= 5 && assistantTurns <= 7 && overall >= 75) {
    overall = Math.min(100, overall + 2);
  }

  return {
    ...evaluation,
    overallScore: clamp(Math.round(overall), 0, 100),
  };
}

const EVALUATE_USER_PROMPT = `
The simulation transcript has been provided in the conversation above. Score the participant on the six dimensions and produce the final report.

Output ONLY a single JSON object with this exact shape:
{
  "overallScore": 0-100,
  "dimensions": {
    "empathyDepth": 1-5,
    "insightQuality": 1-5,
    "problemFraming": 1-5,
    "creativity": 1-5,
    "practicalThinking": 1-5,
    "iterationMindset": 1-5
  },
  "strengths": ["...", "..."],
  "improvementAreas": ["...", "..."],
  "growthSuggestion": "..."
}

Provide 2-3 strengths, 2-3 improvement areas, and exactly 1 growth suggestion. No prose outside the JSON.
`.trim();

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as EvaluateRequestBody;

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
    if (!body.scenarioSeed || !Array.isArray(body.history) || body.history.length === 0) {
      return NextResponse.json(
        { error: 'Missing scenarioSeed or empty history.' },
        { status: 400 },
      );
    }

    const systemPrompt = composeDTSystemPrompt(cfg, 'evaluate');

    const transcriptHeader = `
SCENARIO SEED (engine metadata, for your reference):
${JSON.stringify(body.scenarioSeed, null, 2)}

Below is the full participant transcript followed by an evaluation request.
`.trim();

    const historyMessages = body.history.map((m) => ({
      role: m.role as 'assistant' | 'user',
      content: m.content,
    }));

    const messages = [
      { role: 'system' as const, content: systemPrompt },
      { role: 'system' as const, content: transcriptHeader },
      ...historyMessages,
      { role: 'user' as const, content: EVALUATE_USER_PROMPT },
    ];

    let raw = await runAI(messages, 2000);
    let parsed = parseDTJson<DTEvaluation>(raw);

    if (!parsed || typeof parsed.overallScore !== 'number' || !parsed.dimensions) {
      raw = await runAI(
        [
          ...messages,
          { role: 'assistant', content: raw || '' },
          {
            role: 'user',
            content: 'Your previous output was not valid JSON. Re-emit ONLY the evaluation JSON, no prose.',
          },
        ],
        2000,
      );
      parsed = parseDTJson<DTEvaluation>(raw);
    }

    if (!parsed || typeof parsed.overallScore !== 'number' || !parsed.dimensions) {
      return NextResponse.json(
        { error: 'AI returned an unparseable evaluation.' },
        { status: 502 },
      );
    }

    const final = applyScoringNuances(parsed, body.history, body.suggestedOptionsLog);

    return NextResponse.json(final);
  } catch (error) {
    console.error('Error in Design Thinking evaluate:', error);
    return NextResponse.json(
      { error: 'Unexpected error during evaluation' },
      { status: 500 },
    );
  }
}

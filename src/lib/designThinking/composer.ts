import {
  DT_CORE_PROMPT,
  DT_TURN_ENGINE_PROMPT,
  DT_EVALUATION_PROMPT,
  DT_STRUCTURED_DESIGN_LAB,
  DT_DYNAMIC_DESIGN_CHALLENGE,
  DT_LIVE_DESIGN_PROJECT,
  DT_PRODUCT_CONTEXT,
  DT_SERVICE_CONTEXT,
  DT_BEGINNER_DIFFICULTY,
  DT_INTERMEDIATE_DIFFICULTY,
  DT_ADVANCED_DIFFICULTY,
} from '@/utils/prompts';

export type DTSimulationType = 'structured_design_lab' | 'dynamic_design_challenge' | 'live_design_project';
export type DTContext = 'product' | 'service';
export type DTDifficulty = 'beginner' | 'intermediate' | 'advanced';
export type DTPhase = 'init' | 'turn' | 'evaluate';

export type DTStage =
  | 'Empathy Exploration'
  | 'Insight Identification'
  | 'Problem Definition'
  | 'Ideation'
  | 'Decision / Prototype'
  | 'Test & Reflection';

export interface DTConfig {
  simulationType: DTSimulationType;
  context: DTContext;
  difficulty: DTDifficulty;
}

export interface DTScenarioSeed {
  persona: string;
  background: string;
  surfaceProblem: string;
  hiddenIssue: string;
  constraints: string[];
  stakeholderTension?: string;
}

export interface DTTurnMessage {
  role: 'assistant' | 'user';
  content: string;
  turnQuality?: 1 | 2 | 3 | 4 | 5;
  stage?: DTStage;
}

export interface DTTurnPayload {
  narrative: string;
  newFacts: string[];
  question: string;
  options: string[];
  internalQuality: 1 | 2 | 3 | 4 | 5;
  stage: DTStage;
  isComplete: boolean;
  role?: string;
}

export interface DTEvaluation {
  overallScore: number;
  dimensions: {
    empathyDepth: number;
    insightQuality: number;
    problemFraming: number;
    creativity: number;
    practicalThinking: number;
    iterationMindset: number;
  };
  strengths: string[];
  improvementAreas: string[];
  growthSuggestion: string;
}

const SIM_TYPE_BLOCKS: Record<DTSimulationType, string> = {
  structured_design_lab: DT_STRUCTURED_DESIGN_LAB,
  dynamic_design_challenge: DT_DYNAMIC_DESIGN_CHALLENGE,
  live_design_project: DT_LIVE_DESIGN_PROJECT,
};

const CONTEXT_BLOCKS: Record<DTContext, string> = {
  product: DT_PRODUCT_CONTEXT,
  service: DT_SERVICE_CONTEXT,
};

const DIFFICULTY_BLOCKS: Record<DTDifficulty, string> = {
  beginner: DT_BEGINNER_DIFFICULTY,
  intermediate: DT_INTERMEDIATE_DIFFICULTY,
  advanced: DT_ADVANCED_DIFFICULTY,
};

const cache = new Map<string, string>();

function cacheKey(cfg: DTConfig, phase: DTPhase): string {
  return `${cfg.simulationType}|${cfg.context}|${cfg.difficulty}|${phase}`;
}

export function composeDTSystemPrompt(cfg: DTConfig, phase: DTPhase): string {
  const key = cacheKey(cfg, phase);
  const cached = cache.get(key);
  if (cached) return cached;

  const layerHeader = (label: string) => `\n\n========== ${label} ==========\n`;

  const parts: string[] = [
    layerHeader('CORE'),
    DT_CORE_PROMPT,
    layerHeader('SIMULATION TYPE'),
    SIM_TYPE_BLOCKS[cfg.simulationType],
    layerHeader('CONTEXT'),
    CONTEXT_BLOCKS[cfg.context],
    layerHeader('DIFFICULTY'),
    DIFFICULTY_BLOCKS[cfg.difficulty],
  ];

  if (phase === 'evaluate') {
    parts.push(layerHeader('EVALUATION'), DT_EVALUATION_PROMPT);
  } else {
    parts.push(layerHeader('TURN ENGINE'), DT_TURN_ENGINE_PROMPT);
  }

  const composed = parts.join('\n');
  cache.set(key, composed);
  return composed;
}

export function parseDTJson<T>(raw: string): T | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace === -1 || lastBrace === -1 || lastBrace <= firstBrace) return null;
  try {
    return JSON.parse(trimmed.slice(firstBrace, lastBrace + 1)) as T;
  } catch {
    return null;
  }
}

export function validateConfig(input: Partial<DTConfig>): DTConfig | null {
  const simSet: DTSimulationType[] = ['structured_design_lab', 'dynamic_design_challenge', 'live_design_project'];
  const ctxSet: DTContext[] = ['product', 'service'];
  const diffSet: DTDifficulty[] = ['beginner', 'intermediate', 'advanced'];
  if (!input.simulationType || !simSet.includes(input.simulationType)) return null;
  if (!input.context || !ctxSet.includes(input.context)) return null;
  if (!input.difficulty || !diffSet.includes(input.difficulty)) return null;
  return {
    simulationType: input.simulationType,
    context: input.context,
    difficulty: input.difficulty,
  };
}

/**
 * Single source of truth for how many rounds/turns each round-based simulation runs.
 *
 * Change the number here and it propagates to the API route (the hard stop and the
 * prompt override), the client progress display, and the completion-based scoring.
 * Nothing else needs editing.
 *
 * NOTE: Design Thinking is deliberately absent. It is adaptive (min 5 / max 10 turns,
 * ending when the Empathise -> Test arc completes) and is configured in
 * src/app/api/design-thinking-simulation/interact/route.ts instead.
 */

export type RoundBasedSimulation =
  | 'hospital'
  | 'power-crisis'
  | 'critical-thinking'
  | 'negotiation'
  | 'financial-negotiation'
  | 'forensic-audit';

export const SIMULATION_ROUNDS: Record<RoundBasedSimulation, number> = {
  hospital: 7,
  'power-crisis': 7,
  'critical-thinking': 7,
  negotiation: 7,
  'financial-negotiation': 7,
  'forensic-audit': 7,
};

/**
 * Placeholder token used inside the prompt templates in src/utils/prompts.ts wherever a
 * round count appears. Substituted by withRoundCount() at request time so the prompts
 * never hardcode a number.
 */
export const ROUND_COUNT_TOKEN = '{{TOTAL_ROUNDS}}';

/**
 * Replace every {{TOTAL_ROUNDS}} token in a prompt with the configured count.
 *
 * This matters more than the override instruction below: the prompts contain literal
 * format examples (e.g. "Round 3/5 - ICU Staffing Collapse") and the model copies the
 * example verbatim, which beats a prose instruction telling it otherwise.
 */
export function withRoundCount(prompt: string, totalRounds: number): string {
  return prompt.split(ROUND_COUNT_TOKEN).join(String(totalRounds));
}

/**
 * Prompt fragment that forces the model onto the configured round count.
 *
 * The prompt templates in src/utils/prompts.ts hardcode 5 or 6 rounds in prose and
 * contradict each other. Rather than editing ~25 scattered numbers across 2250 lines,
 * each route appends this as a final, highest-priority system message.
 */
export function roundOverrideInstruction(totalRounds: number, unit: 'round' | 'turn' | 'exchange' = 'round'): string {
  const Unit = unit.charAt(0).toUpperCase() + unit.slice(1);
  return `${Unit.toUpperCase()} COUNT OVERRIDE — HIGHEST PRIORITY. This overrides any ${unit} count stated anywhere else in your instructions.

This session runs for exactly ${totalRounds} ${unit}s.
- Number every ${unit} header as "${Unit} X/${totalRounds}" — from "${Unit} 1/${totalRounds}" through "${Unit} ${totalRounds}/${totalRounds}".
- Do NOT conclude, wrap up, or produce a final evaluation before ${unit} ${totalRounds}.
- Pace the narrative arc so it spans all ${totalRounds} ${unit}s. Do not repeat or pad ${unit}s to fill the count — introduce genuinely new developments, pressures or evidence in each one.
- If any other part of your instructions says this simulation has 5 or 6 ${unit}s, ignore that and use ${totalRounds}.`;
}

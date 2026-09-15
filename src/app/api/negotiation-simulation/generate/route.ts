import { NextRequest, NextResponse } from 'next/server';
import { NEGOTIATION_SIMULATION_PROMPTS } from '@/utils/prompts';
import { runAI } from '@/utils/aiClient';
import { SIMULATION_ROUNDS, withRoundCount } from '@/config/simulationRounds';

export const maxDuration = 60; // Maximum allowed duration for Vercel hobby plan

const TOTAL_TURNS = SIMULATION_ROUNDS.negotiation;

export async function POST(request: NextRequest) {
  console.log('Generating new Negotiation simulation');
  
  try {
    // Parse request body to get the sub-game index
    const body = await request.json();
    const { subGameIndex } = body;

    if (subGameIndex === undefined || subGameIndex < 0 || subGameIndex >= NEGOTIATION_SIMULATION_PROMPTS.length) {
      return NextResponse.json({ error: 'Invalid sub-game index' }, { status: 400 });
    }

    try {
      console.log(`Attempting to generate negotiation simulation for sub-game ${subGameIndex}`);
      
      // Get the specific negotiation prompt for the selected sub-game
      const selectedScenario = NEGOTIATION_SIMULATION_PROMPTS[subGameIndex];
      
      // Create a comprehensive prompt that includes all the scenario details
      const negotiationPrompt = `
You are a Negotiation Training Simulation AI. Create a fresh negotiation scenario based on the following requirements.

==========================
LOCKED SCENARIO TYPE (DO NOT CHANGE)
==========================
${selectedScenario.SCENARIO_TYPE}

The generated scenario MUST match the LOCKED SCENARIO TYPE above. You may vary surface details (company name, character names, industry, numeric amounts, dialogue) but you MUST NOT change the underlying negotiation type, the player's role, or the counter-party's role. If the LOCKED SCENARIO TYPE says "salary negotiation between a candidate and HR", the output MUST be a salary/job-offer negotiation between a candidate and HR — never a freelance fee, project scope, vendor, timeline, or budget negotiation.

==========================
GAME_INTENT: ${selectedScenario.GAME_INTENT}

GAME_BOUNDARIES: ${selectedScenario.GAME_BOUNDARIES}

SCENARIO_GENERATION (reference template — keep the negotiation TYPE the same, only vary surface details):
${selectedScenario.SCENARIO_GENERATION}

GAME_MECHANICS: ${selectedScenario.GAME_MECHANICS}

EXAMPLE_SCENARIO (style/format reference only — do not copy the exact text):
${selectedScenario.EXAMPLE_SCENARIO}

HINT_LOGIC: ${selectedScenario.HINT_LOGIC}

FACILITATOR_NOTE: ${selectedScenario.FACILITATOR_NOTE}

==========================
WHAT TO VARY (surface details only):
- Company / organization name
- Character names and personalities
- Industry / sector (must still fit the LOCKED SCENARIO TYPE — e.g., a salary negotiation can be at a tech, finance, or healthcare company, but is still a salary negotiation)
- Numeric amounts (salary figures, percentages, weeks, etc., as appropriate to the LOCKED type)
- Dialogue wording and stakes

WHAT MUST NOT CHANGE:
- The negotiation TYPE defined by LOCKED SCENARIO TYPE
- The player's role (as specified in GAME_BOUNDARIES)
- The counter-party's role (as specified in GAME_BOUNDARIES)
- The structure: ${TOTAL_TURNS} turns, 4 dialogue options (A, B, C, D)

==========================
OUTPUT FORMAT:
Start with the scenario setup, then present 4 dialogue options (A, B, C, D) for Turn 1 of ${TOTAL_TURNS}. Format clearly with the scenario description followed by choice options.
`;

      const simulationText = await runAI(
        [
          {
            role: 'system',
            content: withRoundCount(negotiationPrompt, TOTAL_TURNS),
          },
          {
            role: 'user',
            content: `Generate a fresh instance of the LOCKED SCENARIO TYPE (Session ID: ${Date.now()}).

Follow these rules strictly:
1. The negotiation TYPE, player role, and counter-party role MUST match the LOCKED SCENARIO TYPE exactly. Do NOT switch to a different kind of negotiation.
2. Vary only surface details: company/organization name, character names and personalities, industry, numeric amounts, and dialogue wording.
3. Do not copy the example scenario verbatim — produce a fresh instance of the same TYPE.
4. Use realistic, contemporary details and authentic stakes.
5. Present 4 dialogue options (A, B, C, D) for Turn 1 of 5.

Re-read the LOCKED SCENARIO TYPE before producing the output and confirm to yourself that the scenario you generate matches it.`,
          }
        ],
        3000
      );
      
      if (!simulationText) {
        throw new Error('No content generated');
      }

      console.log('Successfully generated negotiation simulation scenario');
      return NextResponse.json({ 
        scenario: simulationText,
        subGameIndex: subGameIndex
      });

    } catch (error: any) {
      console.error('Error in OpenAI processing:', error);
      return NextResponse.json({ 
        error: 'Failed to process negotiation simulation request' 
      }, { status: 500 });
    }

  } catch (error: any) {
    console.error('Error generating negotiation simulation:', error);
    return NextResponse.json({ 
      error: 'Internal server error' 
    }, { status: 500 });
  }
} 
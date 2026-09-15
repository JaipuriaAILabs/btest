import { NextRequest, NextResponse } from 'next/server';
import { FINANCIAL_NAGOTIATION_SIMULATION_PROMPTS } from '@/utils/prompts';
import { runAI } from '@/utils/aiClient';
import { SIMULATION_ROUNDS, withRoundCount } from '@/config/simulationRounds';

export const maxDuration = 60;

const TOTAL_TURNS = SIMULATION_ROUNDS['financial-negotiation'];

export async function POST(request: NextRequest) {
  console.log('Generating Financial Investigation simulation');
  
  try {
    // Parse request body
    const body = await request.json();
    const { subGameIndex } = body;

    if (subGameIndex === undefined || subGameIndex < 0 || subGameIndex >= FINANCIAL_NAGOTIATION_SIMULATION_PROMPTS.length) {
      return NextResponse.json({ error: 'Invalid sub-game index' }, { status: 400 });
    }

    // Get the specific scenario configuration
    const selectedScenario = FINANCIAL_NAGOTIATION_SIMULATION_PROMPTS[subGameIndex];

    // Create the system prompt for scenario generation
    const systemPrompt = `
You are a Financial Investigation Training Simulation AI. Generate a realistic financial forensics scenario based on the following configuration:

GAME_INTENT: ${selectedScenario.GAME_INTENT}
GAME_BOUNDARIES: ${selectedScenario.GAME_BOUNDARIES}
SCENARIO_GENERATION: ${selectedScenario.SCENARIO_GENERATION}
GAME_MECHANICS: ${selectedScenario.GAME_MECHANICS}
EXAMPLE_SCENARIO: ${selectedScenario.EXAMPLE_SCENARIO || 'Use provided scenario format'}
FACILITATOR_NOTE: ${selectedScenario.FACILITATOR_NOTE}

Generate a realistic financial investigation scenario that:
1. Follows the specified difficulty level (Beginner/Intermediate/Advanced)
2. Includes suspicious financial activities or irregularities
3. Provides initial context and your role as the investigator
4. Sets up the first interaction with 4 dialogue options (A, B, C, D) if applicable
5. Creates realistic characters and situations
6. Maintains professional audit/forensic investigation tone

The scenario should be immersive, educational, and challenging while remaining realistic and professional.
The investigation runs for ${TOTAL_TURNS} turns in total — pace the opening so the case has room to develop across all of them.

Start the scenario with context setting and your role, then present the initial situation that requires investigation.
`;

    console.log('Making AI API call for financial simulation generation');

    try {
      // Make the API call
      const simulationText = await runAI(
        [
          {
            role: 'system',
            content: withRoundCount(systemPrompt, TOTAL_TURNS),
          },
          {
            role: 'user',
            content: `Generate a ${selectedScenario.SCENARIO_GENERATION.includes('Beginner') ? 'Beginner' :
                                    selectedScenario.SCENARIO_GENERATION.includes('Intermediate') ? 'Intermediate' : 
                                    'Advanced'} level financial investigation scenario.`,
          }
        ],
        3000
      );
      
      if (!simulationText) {
        throw new Error('No simulation text generated');
      }

      console.log('Successfully generated Financial Investigation simulation');
      return NextResponse.json({ simulation: simulationText });

    } catch (aiError: any) {
      console.error('AI API error:', aiError);
      return NextResponse.json({ 
        error: `AI API error: ${aiError.message}` 
      }, { status: 500 });
    }

  } catch (error: any) {
    console.error('Error generating Financial Investigation simulation:', error);
    return NextResponse.json({ 
      error: 'Internal server error' 
    }, { status: 500 });
  }
} 
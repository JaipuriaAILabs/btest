import { NextRequest, NextResponse } from 'next/server';
import { FINANCIAL_NAGOTIATION_SIMULATION_PROMPTS } from '@/utils/prompts';
import { calculateSimulationScore, formatFinalScores } from '@/utils/scoring';
import { runAI } from '@/utils/aiClient';
import { SIMULATION_ROUNDS, roundOverrideInstruction, withRoundCount } from '@/config/simulationRounds';

export const maxDuration = 60;

const TOTAL_TURNS = SIMULATION_ROUNDS['financial-negotiation'];

export async function POST(request: NextRequest) {
  console.log('Processing Financial Investigation simulation interaction');
  
  try {
    // Parse request body
    const body = await request.json();
    const { messages, currentTurn, subGameIndex, requestHint } = body;

    if (!messages || !Array.isArray(messages)) {
      return NextResponse.json({ error: 'Missing or invalid messages array' }, { status: 400 });
    }

    if (subGameIndex === undefined || subGameIndex < 0 || subGameIndex >= FINANCIAL_NAGOTIATION_SIMULATION_PROMPTS.length) {
      return NextResponse.json({ error: 'Invalid sub-game index' }, { status: 400 });
    }

    // Get the specific scenario configuration
    const selectedScenario = FINANCIAL_NAGOTIATION_SIMULATION_PROMPTS[subGameIndex];

    // If requesting a hint
    if (requestHint) {
      return handleHintRequest(selectedScenario, messages, currentTurn);
    }

    // Get the last user message
    const lastUserMessage = messages[messages.length - 1];
    if (!lastUserMessage || lastUserMessage.role !== 'user') {
      return NextResponse.json({ error: 'No user message found' }, { status: 400 });
    }

    const userInput = lastUserMessage.content;

    // Check if we're at the final turn and need to auto-complete
    let isFinalTurn = false;
    if (currentTurn >= TOTAL_TURNS || userInput.toLowerCase().includes('exit')) {
      isFinalTurn = true;
    }

    // Create the system prompt based on the scenario
    const systemPrompt = `
You are a Financial Investigation Training Simulation AI. Continue this financial forensics scenario based on the following configuration:

GAME_INTENT: ${selectedScenario.GAME_INTENT}
GAME_BOUNDARIES: ${selectedScenario.GAME_BOUNDARIES}
SCENARIO_GENERATION: ${selectedScenario.SCENARIO_GENERATION}
GAME_MECHANICS: ${selectedScenario.GAME_MECHANICS}

${roundOverrideInstruction(TOTAL_TURNS, 'turn')}

Current turn: ${currentTurn}/${TOTAL_TURNS}

${isFinalTurn ? `
This is the final turn. Provide a comprehensive performance evaluation that includes:

**Final Scores:**  
Data Accuracy: [score]/10  
Compliance Awareness: [score]/10  
Risk Assessment: [score]/10  
Overall Outcome: [summary outcome]

1. Assessment of the user's investigation approach and professionalism
2. Specific feedback on what they did well and areas for improvement
3. Final recommendation on the case findings

Format the evaluation clearly with the scoring section first, followed by detailed feedback.
` : `
Continue the financial investigation scenario. Respond as the relevant party (manager, colleague, system, etc.) in the investigation, then present the next situation with 4 new dialogue options (A, B, C, D) for turn ${currentTurn + 1}.

IMPORTANT: Do NOT show any scores, ratings, or performance evaluations until the final turn. Focus only on advancing the investigation story and providing realistic responses.

Make sure to:
1. Respond realistically to the user's investigation approach
2. Advance the financial investigation scenario logically  
3. Present 4 varied dialogue options for the next turn
4. Maintain appropriate professional audit/investigation tone
5. Track progress toward uncovering the financial irregularities
6. Keep the scenario dynamic and engaging with realistic character responses
7. Vary the challenges and evidence based on the user's previous choices
8. Do NOT include any scoring information or performance metrics in your response
`}

Conversation history:
${messages.map(msg => `${msg.role}: ${msg.content}`).join('\n')}
`;

    try {
      // Make the API call
      const response = await runAI(
        [
          {
            role: 'system',
            content: withRoundCount(systemPrompt, TOTAL_TURNS),
          },
          {
            role: 'user',
            content: userInput,
          }
        ],
        isFinalTurn ? 4000 : 3000
      );
      
      if (!response) {
        throw new Error('No response generated');
      }

      // If it's the final turn, calculate the 3-parameter scores
      let scoreData = null;
      let formattedScores = null;
      if (isFinalTurn) {
        // Calculate scores using centralized scoring system
        const calculatedScores = calculateSimulationScore(
          'FINANCIAL_NEGOTIATION_SIMULATION',
          response,
          {
            messages: messages.length,
            turnsCompleted: currentTurn
          },
          messages
        );

        // Format the scores for display
        formattedScores = formatFinalScores(calculatedScores, 'FINANCIAL_NEGOTIATION_SIMULATION');

        scoreData = {
          parameter1: calculatedScores.parameter1,
          parameter2: calculatedScores.parameter2,
          parameter3: calculatedScores.parameter3,
          overall: calculatedScores.overall,
          summary: calculatedScores.summary,
          // Legacy compatibility
          dataAccuracy: calculatedScores.parameter1,
          complianceAwareness: calculatedScores.parameter2,
          riskAssessment: calculatedScores.parameter3
        };
      }

      console.log(`Successfully processed financial investigation turn ${currentTurn}`);
      return NextResponse.json({
        response: response,
        isComplete: isFinalTurn,
        score: scoreData,
        formattedScores: formattedScores
      });

    } catch (aiError: any) {
      console.error('AI API error:', aiError);
      return NextResponse.json({ 
        error: `AI API error: ${aiError.message}` 
      }, { status: 500 });
    }

  } catch (error: any) {
    console.error('Error processing Financial Investigation interaction:', error);
    return NextResponse.json({ 
      error: 'Internal server error' 
    }, { status: 500 });
  }
}

async function handleHintRequest(selectedScenario: any, messages: any[], currentTurn: number) {
  const hintPrompt = `
Based on this financial investigation scenario and the current conversation state, provide a helpful hint.

Current turn: ${currentTurn}/${TOTAL_TURNS}
Conversation so far:
${messages.map((msg: any) => `${msg.role}: ${msg.content}`).join('\n')}

Provide a concise, actionable hint that helps the user improve their investigation approach without giving away the exact answer. The hint should be 1-2 sentences and focus on investigation strategy or audit procedure.
`;

  try {
    const hint = await runAI(
      [
        {
          role: 'system',
          content: withRoundCount(hintPrompt, TOTAL_TURNS),
        },
        {
          role: 'user',
          content: "Please provide a helpful financial investigation hint for this situation.",
        }
      ],
      200
    );
    
    return NextResponse.json({ 
      hint: hint || 'Focus on asking specific questions about documentation and cross-verifying information.'
    });

  } catch (error) {
    console.error('Error generating hint:', error);
    return NextResponse.json({ 
      hint: 'Consider the audit trail and ask for supporting documentation to verify claims.'
    });
  }
}

function extractScoreFromResponse(response: string): any {
  // Simple score extraction - this could be enhanced with more sophisticated parsing
  const scoreData = {
    documentationCheck: 0,
    professionalTone: 0,
    evidenceGathering: 0,
    totalScore: 0,
    outcome: 'Acceptable' // Default outcome
  };

  // Look for numeric scores in the response
  const scoreRegex = /(\w+):\s*(\d+)/gi;
  let match;
  let scoreCount = 0;
  let totalScore = 0;

  while ((match = scoreRegex.exec(response)) !== null) {
    const dimension = match[1].toLowerCase();
    const score = parseInt(match[2]);
    
    if (score >= 1 && score <= 10) {
      scoreCount++;
      totalScore += score;
      
      // Map to scoring matrix dimensions based on financial investigation criteria
      if (dimension.includes('documentation') || dimension.includes('check')) scoreData.documentationCheck = score;
      if (dimension.includes('professional') || dimension.includes('tone')) scoreData.professionalTone = score;
      if (dimension.includes('evidence') || dimension.includes('gathering')) scoreData.evidenceGathering = score;
    }
  }

  // Calculate average score
  if (scoreCount > 0) {
    scoreData.totalScore = Math.round(totalScore / scoreCount);
  }

  // Determine outcome based on score
  if (scoreData.totalScore >= 8) scoreData.outcome = 'Excellent Investigation';
  else if (scoreData.totalScore >= 6) scoreData.outcome = 'Thorough Investigation';
  else if (scoreData.totalScore >= 4) scoreData.outcome = 'Basic Investigation';
  else scoreData.outcome = 'Insufficient Investigation';

  return scoreData;
} 
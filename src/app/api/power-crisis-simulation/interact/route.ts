import { NextRequest, NextResponse } from 'next/server';
import { POWERPLANT_CRISIS_SIMULATION_PROMPT } from '@/utils/prompts';
import { calculateSimulationScore, formatFinalScores } from '@/utils/scoring';
import { runAI } from '@/utils/aiClient';
import { SIMULATION_ROUNDS, roundOverrideInstruction, withRoundCount } from '@/config/simulationRounds';

export const maxDuration = 60;

const TOTAL_ROUNDS = SIMULATION_ROUNDS['power-crisis'];

export async function POST(request: NextRequest) {
  console.log('Processing power crisis simulation interaction');
  
  try {
    // Parse request body
    const body = await request.json();
    const { messages, currentRound } = body;

    if (!messages || !Array.isArray(messages)) {
      return NextResponse.json({ error: 'Missing or invalid messages array' }, { status: 400 });
    }

    // Get the last user message
    const lastUserMessage = messages[messages.length - 1];
    if (!lastUserMessage || lastUserMessage.role !== 'user') {
      return NextResponse.json({ error: 'No user message found' }, { status: 400 });
    }

    const userInput = lastUserMessage.content;

    // Check if we're at the final round and need to auto-complete
    let isFinalRound = false;
    if (currentRound >= TOTAL_ROUNDS || userInput.toLowerCase().includes('exit')) {
      isFinalRound = true;
    }

    // Create the user message based on input
    let userMessage = "";
    if (isFinalRound) {
      userMessage = `exit and provide a comprehensive performance evaluation that includes:

**Final Scores:**
Leadership: [score]/10
Resource Management: [score]/10
Decision Clarity: [score]/10
Overall Outcome: [summary outcome]

Provide detailed feedback on the user's performance across all ${TOTAL_ROUNDS} rounds.`;
    } else {
      userMessage = userInput;
    }

    // Make the API call
    try {
      const responseText = await runAI(
        [
          {
            role: 'system',
            content: withRoundCount(POWERPLANT_CRISIS_SIMULATION_PROMPT, TOTAL_ROUNDS),
          },
          {
            role: 'system',
            content: "CRITICAL INSTRUCTION: After receiving the user's decision, acknowledge their choice briefly, then advance to the next round with a completely new scenario. DO NOT repeat the current round."
          },
          {
            role: 'system',
            content: "PROGRESS REQUIREMENT: Each time a user submits a decision, increment the round number and present an entirely new scenario using the simple text format specified in your instructions."
          },
          {
            role: 'system',
            content: roundOverrideInstruction(TOTAL_ROUNDS, 'round')
          },
          ...messages.map((msg: any) => ({
            role: msg.role,
            content: msg.content
          })),
          {
            role: 'user',
            content: userMessage
          }
        ],
        4000
      );

      if (!responseText) {
        console.log('No response text in API response');
        return NextResponse.json({
          error: 'Failed to generate response'
        }, { status: 500 });
      }

      // If it's the final round, calculate the 3-parameter scores
      let scoreData = null;
      let formattedScores = null;
      if (isFinalRound) {
        // Calculate scores using centralized scoring system
        const calculatedScores = calculateSimulationScore(
          'POWERPLANT_CRISIS_SIMULATION',
          responseText,
          {
            messages: messages.length,
            roundsCompleted: currentRound
          },
          messages
        );

        // Format the scores for display
        formattedScores = formatFinalScores(calculatedScores, 'POWERPLANT_CRISIS_SIMULATION');

        scoreData = {
          parameter1: calculatedScores.parameter1,
          parameter2: calculatedScores.parameter2,
          parameter3: calculatedScores.parameter3,
          overall: calculatedScores.overall,
          summary: calculatedScores.summary,
          // Legacy compatibility
          leadership: calculatedScores.parameter1,
          resourceManagement: calculatedScores.parameter2,
          decisionClarity: calculatedScores.parameter3
        };
      }

      // Return the response in the format the client expects
      return NextResponse.json({
        response: responseText,
        isComplete: isFinalRound,
        score: scoreData,
        formattedScores: formattedScores
      });
    } catch (apiError) {
      console.error('API Error:', apiError);
      return NextResponse.json({ 
        error: 'Error processing interaction' 
      }, { status: 500 });
    }
  } catch (error) {
    console.error('Unexpected error in simulation interaction:', error);
    return NextResponse.json({ 
      error: 'Unexpected error processing interaction' 
    }, { status: 500 });
  }
}


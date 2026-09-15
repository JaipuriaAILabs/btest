import { NextRequest, NextResponse } from 'next/server';
import { POWERPLANT_CRISIS_SIMULATION_PROMPT } from '@/utils/prompts';
import { runAI } from '@/utils/aiClient';
import { SIMULATION_ROUNDS, roundOverrideInstruction, withRoundCount } from '@/config/simulationRounds';

export const maxDuration = 60; // Maximum allowed duration for Vercel hobby plan

const TOTAL_ROUNDS = SIMULATION_ROUNDS['power-crisis'];

export async function POST(request: NextRequest) {
  console.log('Generating new Power Crisis simulation');
  
  try {
    console.log('Attempting to generate power crisis simulation');
    
    const simulationText = await runAI(
      [
        {
          role: 'system',
          content: withRoundCount(POWERPLANT_CRISIS_SIMULATION_PROMPT, TOTAL_ROUNDS),
        },
        {
          role: 'system',
          content: roundOverrideInstruction(TOTAL_ROUNDS, 'round'),
        },
        {
          role: 'user',
          content: `Start a new power plant crisis management simulation. Select a random role for the participant from the available options. Begin with Round 1 — labelled exactly "Round 1/${TOTAL_ROUNDS}" — and present an initial power plant crisis scenario using the simple text format described in your instructions.`,
        }
      ],
      4000
    );
    
    if (!simulationText) {
      console.log('No simulation text in API response');
      return NextResponse.json({ 
        error: 'Failed to generate simulation' 
      }, { status: 500 });
    }
    
    // Return the simulation text
    return NextResponse.json({ 
      simulationText: simulationText 
    });
  } catch (error) {
    console.error('Unexpected error generating simulation:', error);
    return NextResponse.json({ 
      error: 'Unexpected error generating simulation' 
    }, { status: 500 });
  }
}


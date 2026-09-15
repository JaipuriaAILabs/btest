import { NextRequest, NextResponse } from 'next/server';
import { CRITICAL_THINKING_SIMULATION_PROMPT } from '@/utils/prompts';
import { runAI } from '@/utils/aiClient';
import { SIMULATION_ROUNDS, roundOverrideInstruction, withRoundCount } from '@/config/simulationRounds';

const TOTAL_ROUNDS = SIMULATION_ROUNDS['critical-thinking'];

export async function POST(request: NextRequest) {
  try {
    const { action, scenario } = await request.json();
    
    if (action === 'start_simulation') {
      // Determine which scenario prompt to use
      let systemPrompt = '';
      if (scenario === 'stranded_asset') {
        systemPrompt = `${CRITICAL_THINKING_SIMULATION_PROMPT}\n\nIMPORTANT: Use ONLY Scenario 2: The Stranded Asset Conundrum. You are the Head of the NTPC RE Investment Board, and the user is the Executive Director of Planning & Strategy.`;
      } else if (scenario === 'reliability_paradox') {
        systemPrompt = `${CRITICAL_THINKING_SIMULATION_PROMPT}\n\nIMPORTANT: Use ONLY Scenario 3: Reliability Paradox. You are the Executive Director (Commercial & Regulatory) from NTPC Corporate Centre, and the user is the Executive Director of Operations, NTPC Vindyachal STPS.`;
      } else if (scenario === 'compliance_crucible') {
        systemPrompt = `${CRITICAL_THINKING_SIMULATION_PROMPT}\n\nIMPORTANT: Use ONLY Scenario 4: The Compliance Crucible. You are the Head of the CERC Audit Team, and the user is the Executive Director of Commercial Operations, NTPC Corporate Centre.`;
      } else {
        // Default to Maggi Crisis
        systemPrompt = `${CRITICAL_THINKING_SIMULATION_PROMPT}\n\nIMPORTANT: Use ONLY Scenario 1: The Maggi Crisis. You are the FSSAI Head, and the user is the CEO of Nestlé India.`;
      }

      // Round count is configured in src/config/simulationRounds.ts
      systemPrompt = `${withRoundCount(systemPrompt, TOTAL_ROUNDS)}\n\n${roundOverrideInstruction(TOTAL_ROUNDS, 'round')}`;

      const content = await runAI(
        [
          {
            role: 'system',
            content: systemPrompt
          },
          {
            role: 'user',
            content: 'Let\'s Start'
          }
        ],
        2000
      );
      
      // Extract the opening statement from the AI response
      const openingStatement = content;
      
      // Determine case title and scenario based on selected scenario
      let caseTitle = '';
      let scenarioDesc = '';
      
      if (scenario === 'stranded_asset') {
        caseTitle = 'The Stranded Asset Conundrum - Korba STPS 2026';
        scenarioDesc = 'Strategy & Financial Focus (NTPC)';
      } else if (scenario === 'reliability_paradox') {
        caseTitle = 'Reliability Paradox - Vindyachal Unit Trip 2024';
        scenarioDesc = 'Corporate Sanctions Focus (NTPC)';
      } else if (scenario === 'compliance_crucible') {
        caseTitle = 'The Compliance Crucible - Farakka CERC Audit 2025';
        scenarioDesc = 'CERC Audit Focus (NTPC)';
      } else {
        caseTitle = 'Maggi Crisis 2015';
        scenarioDesc = 'Food Safety Regulatory Challenge';
      }
      
      return NextResponse.json({
        caseTitle: caseTitle,
        scenario: scenarioDesc,
        openingStatement: openingStatement,
        success: true
      });
    }

    return NextResponse.json({ error: 'Invalid action' }, { status: 400 });
  } catch (error) {
    console.error('Error in food safety simulation generate:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
} 
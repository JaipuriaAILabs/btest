import { NextRequest, NextResponse } from 'next/server';
import { CRITICAL_THINKING_SIMULATION_PROMPT } from '@/utils/prompts';

export async function POST(request: NextRequest) {
  try {
    const { action, scenario } = await request.json();
    
    if (action === 'start_simulation') {
      // Determine which scenario prompt to use
      const systemPrompt = scenario === 'penalty_paradox'
        ? `${CRITICAL_THINKING_SIMULATION_PROMPT}\n\nIMPORTANT: Use ONLY Scenario 2: The Penalty Paradox. You are the GMA Executive Member, and the user is the Executive Director of NTPC Operations.`
        : `${CRITICAL_THINKING_SIMULATION_PROMPT}\n\nIMPORTANT: Use ONLY Scenario 1: The Maggi Crisis. You are the FSSAI Head, and the user is the CEO of Nestlé India.`;
      
      const response = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${process.env.OPENAI_API_KEY}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          // model: 'gpt-4o-mini',
          model: 'gpt-4.1',
          messages: [
            {
              role: 'system',
              content: systemPrompt
            },
            {
              role: 'user',
              content: 'Let\'s Start'
            }
          ],
          temperature: 0.7,
          max_tokens: 2000
        })
      });

      if (!response.ok) {
        throw new Error('Failed to generate simulation');
      }

      const data = await response.json();
      const content = data.choices[0].message.content;
      
      // Extract the opening statement from the AI response
      const openingStatement = content;
      
      // Determine case title and scenario based on selected scenario
      const caseTitle = scenario === 'penalty_paradox' 
        ? 'The Penalty Paradox - Ramagundam Crisis 2024'
        : 'Maggi Crisis 2015';
      const scenarioDesc = scenario === 'penalty_paradox'
        ? 'Power Plant Regulatory Challenge'
        : 'Food Safety Regulatory Challenge';
      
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
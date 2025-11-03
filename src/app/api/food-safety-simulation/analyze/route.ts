import { NextRequest, NextResponse } from 'next/server';
import { CRITICAL_THINKING_SIMULATION_PROMPT } from '@/utils/prompts';

export async function POST(request: NextRequest) {
  try {
    const { action, input, currentRound, interactions, caseTitle, scenario } = await request.json();
    
    // Determine system prompt based on scenario
    const systemPrompt = scenario === 'penalty_paradox'
      ? `${CRITICAL_THINKING_SIMULATION_PROMPT}\n\nIMPORTANT: Use ONLY Scenario 2: The Penalty Paradox. You are the GMA Executive Member, and the user is the Executive Director of NTPC Operations.`
      : `${CRITICAL_THINKING_SIMULATION_PROMPT}\n\nIMPORTANT: Use ONLY Scenario 1: The Maggi Crisis. You are the FSSAI Head, and the user is the CEO of Nestlé India.`;
    
    const maxRounds = scenario === 'penalty_paradox' ? 11 : 4; // 12 total rounds for penalty paradox (0-11), 5 for maggi (0-4)
    const userRole = scenario === 'penalty_paradox' ? 'ED' : 'CEO';
    
    if (action === 'get_hint') {
      const hintResponse = await fetch('https://api.openai.com/v1/chat/completions', {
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
              content: `Round ${currentRound}: Please provide a hint for the ${userRole}. Current context: ${JSON.stringify(interactions.slice(-2))}`
            }
          ],
          temperature: 0.7,
          max_tokens: 1000
        })
      });

      if (!hintResponse.ok) {
        throw new Error('Failed to get hint');
      }

      const hintData = await hintResponse.json();
      const hintContent = hintData.choices[0].message.content;
      
      return NextResponse.json({
        fssaiResponse: hintContent,
        success: true
      });
    }

    // Handle CEO/ED responses
    const contextMessages = [
      {
        role: 'system',
        content: systemPrompt
      },
      {
        role: 'user',
        content: 'Let\'s Start'
      }
    ];

    // Add conversation history
    interactions.forEach((interaction: any) => {
      const isRegulator = interaction.type === 'fssai' || interaction.type === 'gma';
      contextMessages.push({
        role: isRegulator ? 'assistant' : 'user',
        content: interaction.content
      });
    });

    // Add current CEO/ED response
    contextMessages.push({
      role: 'user',
      content: input || action
    });

    const response = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${process.env.OPENAI_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        // model: 'gpt-4o-mini',
        model: 'gpt-4.1',
        messages: contextMessages,
        temperature: 0.7,
        max_tokens: 2000
      })
    });

    if (!response.ok) {
      throw new Error('Failed to analyze response');
    }

    const data = await response.json();
    let fssaiResponse = data.choices[0].message.content;
    
    // Determine if game should end based on scenario
    const gameEnded = (currentRound >= maxRounds) || action === 'submit_final_position';
    
    // Remove "WHAT WOULD YOU LIKE TO DO NEXT?" from the final response
    if (gameEnded) {
      fssaiResponse = fssaiResponse.replace(/WHAT WOULD YOU LIKE TO DO NEXT\?/g, '').trim();
    }
    
    let scores, finalVerdict, finalStatement;
    
    if (gameEnded) {
      // Generate final assessment based on scenario
      const assessmentPrompt = scenario === 'penalty_paradox'
        ? `You are evaluating an Executive Director's performance in a critical thinking simulation. The ED was defending NTPC against GMA's ₹500 Crore penalty for a power plant trip. Provide a detailed assessment in this exact format:

End of the game.
Feedback and Reflection
Summary of User's Questioning Approach:
• [Detailed analysis of what they did well and what they missed]
• [Specific points about their questioning strategy]

Insightfulness of User's Questions:
• [Analysis of question depth and quality]
• [Specific examples of good or missed opportunities]
• Insightful Questions: X/5

Evaluation of Evidence:
• [How well they analyzed and challenged the technical evidence]
• [What they accepted vs what they should have questioned]
• Evidence Evaluation: X/5

Overall, [provide constructive feedback for improvement]`
        : `You are evaluating a CEO's performance in a critical thinking simulation. The CEO was defending against FSSAI's ban on Maggi noodles. Provide a detailed assessment in this exact format:

End of the game.
Feedback and Reflection
Summary of User's Questioning Approach:
• [Detailed analysis of what they did well and what they missed]
• [Specific points about their questioning strategy]

Insightfulness of User's Questions:
• [Analysis of question depth and quality]
• [Specific examples of good or missed opportunities]
• Insightful Questions: X/5

Evaluation of Evidence:
• [How well they analyzed and challenged the evidence]
• [What they accepted vs what they should have questioned]
• Evidence Evaluation: X/5

Overall, [provide constructive feedback for improvement]`;

      const assessmentResponse = await fetch('https://api.openai.com/v1/chat/completions', {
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
              content: assessmentPrompt
            },
            {
              role: 'user',
              content: `Please evaluate the ${userRole}'s performance based on this conversation history: ${JSON.stringify(interactions)}. Focus on their critical thinking, evidence evaluation, and questioning approach.`
            }
          ],
          temperature: 0.7,
          max_tokens: 1500
        })
      });

      if (assessmentResponse.ok) {
        const assessmentData = await assessmentResponse.json();
        const assessment = assessmentData.choices[0].message.content;
        
        // Extract scores from the assessment
        const insightfulnessMatch = assessment.match(/Insightful Questions:\s*(\d+)\/5/);
        const evidenceMatch = assessment.match(/Evidence Evaluation:\s*(\d+)\/5/);
        
        scores = {
          insightfulness: insightfulnessMatch ? parseInt(insightfulnessMatch[1]) : 2,
          evidenceEvaluation: evidenceMatch ? parseInt(evidenceMatch[1]) : 2
        };
        
        // Set verdict based on scenario
        if (scenario === 'penalty_paradox') {
          finalVerdict = scores.insightfulness + scores.evidenceEvaluation >= 8 ? 'penalty_reduced' : 'penalty_enforced';
        } else {
          finalVerdict = scores.insightfulness + scores.evidenceEvaluation >= 8 ? 'ban_lifted' : 'ban_upheld';
        }
        
        finalStatement = assessment;
      }
    }
    
    return NextResponse.json({
      fssaiResponse: fssaiResponse,
      gameEnded: gameEnded,
      scores: scores,
      finalVerdict: finalVerdict,
      finalStatement: finalStatement,
      success: true
    });

  } catch (error) {
    console.error('Error in food safety simulation analyze:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
} 
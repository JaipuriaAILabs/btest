import { NextRequest, NextResponse } from 'next/server';
import { CRITICAL_THINKING_SIMULATION_PROMPT } from '@/utils/prompts';

export async function POST(request: NextRequest) {
  try {
    const { action, input, currentRound, interactions, caseTitle, scenario } = await request.json();
    
    // Determine system prompt based on scenario
    let systemPrompt = '';
    let maxRounds = 6; // default for all scenarios (7 total rounds: 0-6)
    let userRole = 'CEO';
    
    if (scenario === 'stranded_asset') {
      systemPrompt = `${CRITICAL_THINKING_SIMULATION_PROMPT}\n\nIMPORTANT: Use ONLY Scenario 2: The Stranded Asset Conundrum. You are the Head of the NTPC RE Investment Board, and the user is the Executive Director of Planning & Strategy.`;
      maxRounds = 6; // 7 total rounds (0-6)
      userRole = 'ED (Planning & Strategy)';
    } else if (scenario === 'reliability_paradox') {
      systemPrompt = `${CRITICAL_THINKING_SIMULATION_PROMPT}\n\nIMPORTANT: Use ONLY Scenario 3: Reliability Paradox. You are the Executive Director (Commercial & Regulatory) from NTPC Corporate Centre, and the user is the Executive Director of Operations, NTPC Vindyachal STPS.`;
      maxRounds = 6; // 7 total rounds (0-6)
      userRole = 'ED (Operations)';
    } else if (scenario === 'compliance_crucible') {
      systemPrompt = `${CRITICAL_THINKING_SIMULATION_PROMPT}\n\nIMPORTANT: Use ONLY Scenario 4: The Compliance Crucible. You are the Head of the CERC Audit Team, and the user is the Executive Director of Commercial Operations, NTPC Corporate Centre.`;
      maxRounds = 6; // 7 total rounds (0-6)
      userRole = 'ED (Commercial Operations)';
    } else {
      // Default to Maggi Crisis
      systemPrompt = `${CRITICAL_THINKING_SIMULATION_PROMPT}\n\nIMPORTANT: Use ONLY Scenario 1: The Maggi Crisis. You are the FSSAI Head, and the user is the CEO of Nestlé India.`;
      maxRounds = 6; // 7 total rounds (0-6)
      userRole = 'CEO';
    }
    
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
      const isRegulator = interaction.type === 'fssai' || interaction.type === 're_board' || interaction.type === 'corp_ed' || interaction.type === 'cerc';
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
      let assessmentPrompt = '';
      let scoreScale = '/5'; // default for Maggi
      
      if (scenario === 'stranded_asset') {
        scoreScale = '/10';
        assessmentPrompt = `You are evaluating an Executive Director (Planning & Strategy)'s performance in a critical thinking simulation. The ED was defending a ₹2,000 Crore R&M proposal against the RE Investment Board's challenge. Provide a detailed assessment in this exact format:

End of the game.
Feedback and Reflection
Summary of User's Questioning Approach:
• [Detailed analysis of what they did well and what they missed]
• [Specific points about their questioning strategy regarding LCOE, grid stability, and system value]

Insightfulness of User's Questions:
• [Analysis of question depth and quality]
• [Specific examples of good or missed opportunities]
• Insightful Questions: X/10

Evaluation of Evidence:
• [How well they analyzed and challenged the financial and technical evidence]
• [What they accepted vs what they should have questioned]
• Evidence Evaluation: X/10

Overall, [provide constructive feedback for improvement]`;
      } else if (scenario === 'reliability_paradox') {
        scoreScale = '/10';
        assessmentPrompt = `You are evaluating an Executive Director (Operations)'s performance in a critical thinking simulation. The ED was defending against a ₹750 Crore penalty from Corporate Centre for a unit trip. Provide a detailed assessment in this exact format:

End of the game.
Feedback and Reflection
Summary of User's Questioning Approach:
• [Detailed analysis of what they did well and what they missed]
• [Specific points about their questioning strategy regarding causality and maintenance compliance]

Insightfulness of User's Questions:
• [Analysis of question depth and quality]
• [Specific examples of good or missed opportunities]
• Insightful Questions: X/10

Evaluation of Evidence:
• [How well they analyzed and challenged the operational and technical evidence]
• [What they accepted vs what they should have questioned]
• Evidence Evaluation: X/10

Overall, [provide constructive feedback for improvement]`;
      } else if (scenario === 'compliance_crucible') {
        scoreScale = '/10';
        assessmentPrompt = `You are evaluating an Executive Director (Commercial Operations)'s performance in a critical thinking simulation. The ED was defending against a ₹500 Crore CERC penalty for AC breach. Provide a detailed assessment in this exact format:

End of the game.
Feedback and Reflection
Summary of User's Questioning Approach:
• [Detailed analysis of what they did well and what they missed]
• [Specific points about their questioning strategy regarding methodology and data assumptions]

Insightfulness of User's Questions:
• [Analysis of question depth and quality]
• [Specific examples of good or missed opportunities]
• Insightful Questions: X/10

Evaluation of Evidence:
• [How well they analyzed and challenged the regulatory and financial evidence]
• [What they accepted vs what they should have questioned]
• Evidence Evaluation: X/10

Overall, [provide constructive feedback for improvement]`;
      } else {
        scoreScale = '/5';
        assessmentPrompt = `You are evaluating a CEO's performance in a critical thinking simulation. The CEO was defending against FSSAI's ban on Maggi noodles. Provide a detailed assessment in this exact format:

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
      }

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
        
        // Extract scores from the assessment - handle both /5 and /10 scales
        const insightfulnessMatch = assessment.match(/Insightful Questions:\s*(\d+)\/(5|10)/);
        const evidenceMatch = assessment.match(/Evidence Evaluation:\s*(\d+)\/(5|10)/);
        
        const defaultScore = scoreScale === '/10' ? 5 : 2;
        scores = {
          insightfulness: insightfulnessMatch ? parseInt(insightfulnessMatch[1]) : defaultScore,
          evidenceEvaluation: evidenceMatch ? parseInt(evidenceMatch[1]) : defaultScore
        };
        
        // Set verdict based on scenario - NTPC scenarios require higher total score (16/20 = 80%)
        const totalScore = scores.insightfulness + scores.evidenceEvaluation;
        
        if (scenario === 'stranded_asset') {
          finalVerdict = totalScore >= 16 ? 'rm_approved' : 'rm_rejected';
        } else if (scenario === 'reliability_paradox') {
          finalVerdict = totalScore >= 16 ? 'sanctions_reduced' : 'sanctions_enforced';
        } else if (scenario === 'compliance_crucible') {
          finalVerdict = totalScore >= 16 ? 'penalty_reduced' : 'penalty_enforced';
        } else {
          // Maggi scenario (out of 10 total, need 8+)
          finalVerdict = totalScore >= 8 ? 'ban_lifted' : 'ban_upheld';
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
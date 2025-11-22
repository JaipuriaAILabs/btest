import { NextRequest, NextResponse } from 'next/server';
import { runAI } from '@/utils/aiClient';
import { calculateSimulationScore, formatFinalScores } from '@/utils/scoring';

export const maxDuration = 60;

// Helper function to truncate long case details
function truncateText(text: string, maxLength: number = 2000): string {
  if (text.length <= maxLength) return text;
  return text.substring(0, maxLength) + '... [truncated for brevity]';
}

export async function POST(request: NextRequest) {
  try {
    const { 
      action, 
      suspect, 
      evidence, 
      suspectName,
      caseDetails, 
      murderer,
      gameState 
    } = await request.json();
    
    // Handle different actions
    switch (action) {
      case 'interrogate':
        return await handleInterrogate(suspect, caseDetails, murderer);
      
      case 'analyze':
        return await handleAnalyze(evidence, caseDetails, murderer);
      
      case 'hint':
        return await handleHint(caseDetails, murderer);
      
      case 'arrest':
        return await handleArrest(suspectName, gameState);
      
      default:
        return NextResponse.json({ 
          error: 'Invalid action' 
        }, { status: 400 });
    }
  } catch (error) {
    console.error('Error in detective simulation interaction:', error);
    return NextResponse.json({ 
      error: 'Internal server error' 
    }, { status: 500 });
  }
}

async function handleInterrogate(suspectName: string, caseDetails: string, murderer: string) {
  if (!suspectName) {
    return NextResponse.json({ error: 'No suspect provided' }, { status: 400 });
  }
  
  const truncatedCaseDetails = truncateText(caseDetails, 2000);
  const isMurderer = suspectName === murderer;
  
  const prompt = `You are simulating an interrogation in a murder mystery game.

CASE CONTEXT (truncated for brevity):
${truncatedCaseDetails}

SUSPECT BEING INTERROGATED: ${suspectName}

${isMurderer ? 
  `[HIDDEN INFO: This suspect IS the murderer. Make them slightly nervous, evasive, or defensive while appearing cooperative. Include subtle inconsistencies in their story.]` : 
  `[HIDDEN INFO: This suspect is INNOCENT. Make them helpful but naturally limited in what they know. They should be consistent and truthful.]`
}

Generate a realistic interrogation response from ${suspectName}. Keep it concise (3-4 sentences), natural, and consistent with their guilt/innocence status. Focus on their alibi, whereabouts, and any relevant information they might share.`;

  try {
    const response = await runAI(
      [
        {
          role: 'system',
          content: 'You are a detective game simulation AI. Generate realistic suspect interrogation responses.'
        },
        {
          role: 'user',
          content: prompt
        }
      ],
      1200
    );
    
    return NextResponse.json({
      success: true,
      response: response || `${suspectName}: I was nowhere near the crime scene. I have nothing to hide.`,
      suspect: suspectName
    });
  } catch (error) {
    console.error('Error during interrogation:', error);
    return NextResponse.json({ 
      error: 'Failed to interrogate suspect' 
    }, { status: 500 });
  }
}

async function handleAnalyze(evidenceItem: string, caseDetails: string, murderer: string) {
  if (!evidenceItem) {
    return NextResponse.json({ error: 'No evidence provided' }, { status: 400 });
  }
  
  const truncatedCaseDetails = truncateText(caseDetails, 2000);
  
  const prompt = `You are a forensic analyst in a murder mystery game.

CASE CONTEXT (truncated):
${truncatedCaseDetails}

EVIDENCE TO ANALYZE: ${evidenceItem}

[HIDDEN INFO: The murderer is ${murderer}]

Provide a concise forensic analysis (3-4 sentences) of this evidence. Include:
- What the evidence shows
- How it might relate to suspects
- Any forensic details (fingerprints, DNA, timing, etc.)
- Subtle clues that point toward ${murderer} without being too obvious

Keep the analysis professional and realistic.`;

  try {
    const response = await runAI(
      [
        {
          role: 'system',
          content: 'You are a forensic analysis AI for a detective game. Provide realistic evidence analysis.'
        },
        {
          role: 'user',
          content: prompt
        }
      ],
      1200
    );
    
    return NextResponse.json({
      success: true,
      response: response || `Analysis of ${evidenceItem}: This evidence provides important insights into the case and may help narrow down the suspects.`,
      evidence: evidenceItem
    });
  } catch (error) {
    console.error('Error analyzing evidence:', error);
    return NextResponse.json({ 
      error: 'Failed to analyze evidence' 
    }, { status: 500 });
  }
}

async function handleHint(caseDetails: string, murderer: string) {
  const truncatedCaseDetails = truncateText(caseDetails, 2000);
  
  const prompt = `You are providing a subtle hint for a detective game.

CASE CONTEXT (truncated):
${truncatedCaseDetails}

[HIDDEN INFO: The murderer is ${murderer}]

Provide a helpful but subtle hint (2-3 sentences) that:
- Points the detective in the right direction toward ${murderer}
- Doesn't directly reveal the murderer's name
- Suggests what evidence to look at or which suspect to focus on
- Uses phrases like "pay attention to...", "consider...", or "look closely at..."

Keep it mysterious and helpful, not obvious.`;

  try {
    const hint = await runAI(
      [
        {
          role: 'system',
          content: 'You are a hint system for a detective game. Provide subtle, helpful clues.'
        },
        {
          role: 'user',
          content: prompt
        }
      ],
      500
    );
    
    return NextResponse.json({
      success: true,
      hint: hint || 'Pay close attention to the alibis and timeline. One suspect\'s story doesn\'t quite add up with the evidence found at the scene.'
    });
  } catch (error) {
    console.error('Error getting hint:', error);
    return NextResponse.json({ 
      error: 'Failed to get hint' 
    }, { status: 500 });
  }
}

async function handleArrest(suspectName: string, gameState: any) {
  if (!suspectName || !gameState || !gameState.suspects.includes(suspectName)) {
    return NextResponse.json({ 
      error: 'Invalid suspect or game state' 
    }, { status: 400 });
  }
  
  const correctSuspect = gameState.murderer || gameState.suspects[0];
  const correct = suspectName === correctSuspect;
  
  const reasoning = `${correctSuspect} had both motive and opportunity. The evidence shows they were present at the crime scene at the time of the murder, and their fingerprints were found on the murder weapon. Their alibi didn't check out when cross-referenced with witness testimonies.`;
  
  // Calculate scores
  const evidenceCount = gameState.analyzedEvidence?.length || 0;
  const suspectCount = gameState.interrogatedSuspects?.length || 0;
  const hintsUsed = gameState.hintsUsed || 0;
  
  const performanceContent = `
Investigation Report:
- Arrested: ${suspectName}
- Correct suspect: ${correctSuspect}
- Result: ${correct ? 'Correct arrest' : 'Incorrect arrest'}
- Evidence analyzed: ${evidenceCount} pieces
- Suspects interrogated: ${suspectCount} suspects
- Hints used: ${hintsUsed}

Performance Assessment:
Critical Thinking: ${correct ? 'Excellent logical deduction' : 'Needs improvement in connecting evidence'}
Evidence Analysis: ${evidenceCount >= 3 ? 'Thorough investigation' : 'Limited evidence gathering'}
Intuition: ${correct ? 'Strong intuitive abilities' : 'Needs to develop better instincts'}
  `.trim();
  
  const calculatedScores = calculateSimulationScore(
    'DETECTIVE_SIMULATION',
    performanceContent,
    {
      correct,
      evidenceCount,
      suspectCount,
      hintsUsed
    }
  );
  
  const formattedScores = formatFinalScores(calculatedScores, 'DETECTIVE_SIMULATION');
  
  return NextResponse.json({
    success: true,
    correctSuspect,
    correctSuspectIdentified: correct,
    reasoning: `${reasoning}\n\n${formattedScores}`,
    explanation: correct
      ? `Well done! ${suspectName} was indeed the murderer. Your detective skills are impressive.`
      : `Unfortunately, ${suspectName} was not the murderer. The real murderer was ${correctSuspect}. Better luck next time.`,
    scores: {
      parameter1: calculatedScores.parameter1,
      parameter2: calculatedScores.parameter2,
      parameter3: calculatedScores.parameter3,
      overall: calculatedScores.overall,
      summary: calculatedScores.summary,
      // Legacy format for backward compatibility
      criticalThinking: calculatedScores.parameter1,
      evidenceAnalysis: calculatedScores.parameter2,
      intuition: calculatedScores.parameter3
    },
    formattedScores
  });
}


import { NextRequest, NextResponse } from 'next/server';
import { runAI } from '@/utils/aiClient';
import { QUICK_MODE_PROMPT } from '@/utils/prompts';

export const maxDuration = 60;

function cleanText(text: string): string {
  return text
    .replace(/\r\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[^\S\n]+/g, ' ')
    .trim();
}

function extractSuspectsAndEvidence(caseDetails: string) {
  const suspects: string[] = [];
  const evidence: string[] = [];
  
  const lines = caseDetails.split('\n');
  let inSuspectSection = false;
  let inEvidenceSection = false;
  
  for (let line of lines) {
    line = line.trim();
    
    if (line.toUpperCase().includes('SUSPECTS:') || line.toUpperCase().includes('SUSPECT LIST:')) {
      inSuspectSection = true;
      inEvidenceSection = false;
      continue;
    }
    if (line.toUpperCase().includes('EVIDENCE:') || line.toUpperCase().includes('EVIDENCE LIST:')) {
      inSuspectSection = false;
      inEvidenceSection = true;
      continue;
    }
    
    if (inSuspectSection && line && !line.includes('[Button:') && !line.includes('WHAT WOULD YOU LIKE TO DO')) {
      const suspectMatch = line.match(/(?:\d+\.\s*)?([^-\n]+)(?:\s*-.*)?/);
      if (suspectMatch && suspectMatch[1]) {
        const suspect = suspectMatch[1].trim();
        if (suspect && !suspects.includes(suspect) && !suspect.toUpperCase().includes('SUSPECTS')) {
          suspects.push(suspect);
        }
      }
    }
    
    if (inEvidenceSection && line && !line.includes('[Button:') && !line.includes('WHAT WOULD YOU LIKE TO DO')) {
      const evidenceMatch = line.match(/(?:[-•*]\s*|(?:\d+\.\s*))?([^:]+)(?:\s*:.*)?/);
      if (evidenceMatch && evidenceMatch[1]) {
        const evidenceItem = evidenceMatch[1].trim();
        if (evidenceItem && 
            !evidence.includes(evidenceItem) && 
            !evidenceItem.toUpperCase().includes('EVIDENCE') &&
            !evidenceItem.toUpperCase().includes('INITIAL REPORT') &&
            !evidenceItem.includes('At approximately') &&
            !evidenceItem.includes('WHAT WOULD YOU LIKE TO DO')) {
          evidence.push(evidenceItem);
        }
      }
    }
  }
  
  return { 
    suspects: suspects.filter(s => s), 
    evidence: evidence.filter(e => e) 
  };
}

export async function POST(request: NextRequest) {
  try {
    console.log('Generating new Detective simulation case...');
    
    const timestamp = new Date().toISOString();
    const seedValue = Math.floor(Math.random() * 9000000) + 1000000;
    
    // Generate case using AI
    const caseResponse = await runAI(
      [
        {
          role: 'system',
          content: QUICK_MODE_PROMPT
        },
        {
          role: 'user',
          content: `Generate a unique detective case. Use timestamp ${timestamp} and hidden randomness factor ${seedValue} to ensure uniqueness.`
        }
      ],
      4500
    );
    
    const caseDetails = cleanText(caseResponse);
    
    // Extract suspects and evidence
    const { suspects, evidence } = extractSuspectsAndEvidence(caseDetails);
    
    // Validate extracted data
    if (suspects.length === 0 || evidence.length === 0) {
      console.error('Failed to extract suspects or evidence from case');
      return NextResponse.json({ 
        error: 'Invalid case generated' 
      }, { status: 500 });
    }
    
    // Secretly select a murderer (hidden from frontend)
    const murderer = suspects[Math.floor(Math.random() * suspects.length)];
    
    return NextResponse.json({
      success: true,
      caseDetails,
      suspects,
      evidence,
      murderer // Keep this hidden on frontend - only use for backend validation
    });
  } catch (error) {
    console.error('Error generating detective case:', error);
    return NextResponse.json({ 
      error: 'Failed to generate case' 
    }, { status: 500 });
  }
}


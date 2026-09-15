'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import Image from 'next/image';
import GameHeader from '@/components/ui/GameHeader';

import { handleGameEnd, useGameSession } from '@/lib/gameSession';
import { updateUserStatsOnGameStart } from '@/lib/firestore';
import { useAuth } from '@/contexts/AuthContext';
import { SIMULATION_ROUNDS } from '@/config/simulationRounds';

const TOTAL_ROUNDS = SIMULATION_ROUNDS['critical-thinking'];



interface FoodSafetyState {
  caseTitle: string;
  scenario: string;
  selectedScenario?: 'maggi' | 'stranded_asset' | 'reliability_paradox' | 'compliance_crucible';
  interactions: Array<{
    type: 'fssai' | 'ceo' | 're_board' | 'corp_ed' | 'cerc' | 'ed_planning' | 'ed_operations' | 'ed_commercial';
    content: string;
    timestamp: Date;
  }>;
  currentRound: number;
  maxRounds: number;
  gameStarted: boolean;
  gameEnded: boolean;
  scenarioSelected: boolean;
  finalVerdict?: 'ban_lifted' | 'ban_upheld' | 'rm_approved' | 'rm_rejected' | 'sanctions_reduced' | 'sanctions_enforced' | 'penalty_reduced' | 'penalty_enforced';
  scores?: {
    insightfulness: number;
    evidenceEvaluation: number;
  };
  finalStatement?: string;
}

export default function FoodSafetySimulationClientPage() {
  const router = useRouter();
  const [mounted, setMounted] = useState(false);
  const [loading, setLoading] = useState(false);
  const [resetKey, setResetKey] = useState(0);
  const [gameState, setGameState] = useState<FoodSafetyState>({
    caseTitle: '',
    scenario: '',
    interactions: [],
    currentRound: 0,
    maxRounds: TOTAL_ROUNDS,
    gameStarted: false,
    gameEnded: false,
    scenarioSelected: false,
  });
  const [userInput, setUserInput] = useState('');
  const { userData } = useAuth();
  const { startSession, updateSession } = useGameSession();
  const [sessionStartTime, setSessionStartTime] = useState<Date | null>(null);
  const [finalElapsedTime, setFinalElapsedTime] = useState<string>('');

  useEffect(() => {
    setMounted(true);
  }, []);

  const selectScenario = (scenario: 'maggi' | 'stranded_asset' | 'reliability_paradox' | 'compliance_crucible') => {
    setGameState(prev => ({
      ...prev,
      selectedScenario: scenario,
      scenarioSelected: true,
      maxRounds: TOTAL_ROUNDS
    }));
  };

  const startFoodSafetySimulation = async () => {
    setLoading(true);
    try {
      const response = await fetch('/api/food-safety-simulation/generate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          action: 'start_simulation',
          scenario: gameState.selectedScenario
        }),
      });

      if (response.ok) {
        const data = await response.json();
        
        // Start game session tracking after AI response is received
        const startTime = new Date();
        await startSession('food-safety');
        
        // Update user stats when game starts (count games on start, not end)
        if (userData) {
        console.log(`📊 Updating user stats for game start: food-safety`);
        await updateUserStatsOnGameStart(userData.uid, 'food-safety');
        console.log(`✅ User stats updated for game start`);
        }
        
        setSessionStartTime(startTime);
        console.log('✅ Food safety simulation session started after AI response');
        
        // Determine interaction type based on scenario
        let interactionType: 'fssai' | 're_board' | 'corp_ed' | 'cerc' = 'fssai';
        if (gameState.selectedScenario === 'stranded_asset') {
          interactionType = 're_board';
        } else if (gameState.selectedScenario === 'reliability_paradox') {
          interactionType = 'corp_ed';
        } else if (gameState.selectedScenario === 'compliance_crucible') {
          interactionType = 'cerc';
        }
        
        setGameState(prev => ({
          ...prev,
          caseTitle: data.caseTitle,
          scenario: data.scenario,
          interactions: [
            {
              type: interactionType,
              content: data.openingStatement,
              timestamp: new Date()
            }
          ],
          gameStarted: true,
          currentRound: 1
        }));
      }
    } catch (error) {
      console.error('Error starting food safety simulation:', error);
    }
    setLoading(false);
  };

  const handleCEOResponse = async (action: string, input?: string) => {
    if (gameState.currentRound > gameState.maxRounds || gameState.gameEnded) return;

    setLoading(true);
    try {
      const requestBody = {
        action,
        input: input || userInput,
        currentRound: gameState.currentRound,
        interactions: gameState.interactions,
        caseTitle: gameState.caseTitle,
        scenario: gameState.selectedScenario
      };

      const response = await fetch('/api/food-safety-simulation/analyze', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(requestBody),
      });

      if (response.ok) {
        const data = await response.json();
        
        // Determine user and response types based on scenario
        let userType: 'ceo' | 'ed_planning' | 'ed_operations' | 'ed_commercial' = 'ceo';
        let responseType: 'fssai' | 're_board' | 'corp_ed' | 'cerc' = 'fssai';
        
        if (gameState.selectedScenario === 'stranded_asset') {
          userType = 'ed_planning';
          responseType = 're_board';
        } else if (gameState.selectedScenario === 'reliability_paradox') {
          userType = 'ed_operations';
          responseType = 'corp_ed';
        } else if (gameState.selectedScenario === 'compliance_crucible') {
          userType = 'ed_commercial';
          responseType = 'cerc';
        }
        
        const newInteractions = [
          ...gameState.interactions,
          {
            type: userType,
            content: input || userInput || action,
            timestamp: new Date()
          },
          {
            type: responseType,
            content: data.fssaiResponse,
            timestamp: new Date()
          }
        ];

        setGameState(prev => ({
          ...prev,
          interactions: newInteractions,
          currentRound: prev.currentRound + 1,
          gameEnded: data.gameEnded || prev.currentRound + 1 > prev.maxRounds,
          scores: data.scores,
          finalVerdict: data.finalVerdict,
          finalStatement: data.finalStatement
        }));

        // Update user stats when game ends
        if (data.gameEnded || gameState.currentRound + 1 > gameState.maxRounds) {
          // Capture elapsed time before ending session
          if (sessionStartTime) {
            const endTime = new Date();
            const elapsedMs = endTime.getTime() - sessionStartTime.getTime();
            const elapsedMinutes = Math.floor(elapsedMs / 60000);
            const elapsedSeconds = Math.floor((elapsedMs % 60000) / 1000);
            setFinalElapsedTime(`${elapsedMinutes}m ${elapsedSeconds}s`);
          }
          
          try {
            // NTPC scenarios score out of 10, Maggi out of 5
            const maxScore = gameState.selectedScenario === 'maggi' ? 10 : 20; // 2 parameters: either 5+5 or 10+10
            const totalScore = data.scores ?
              ((data.scores.insightfulness + data.scores.evidenceEvaluation) / maxScore) * 100 : 50;
            // Consider game completed (not necessarily "solved") if they finished all rounds
            const caseSolved = totalScore >= 0; // Any score means they completed the game

            // Save analysis data to game session before ending
            try {
              await updateSession({
                analysis: data.finalStatement || '',
                caseTitle: gameState.caseTitle || 'Food Safety Crisis',
                scoreBreakdown: data.scores ? {
                  parameter1: data.scores.insightfulness,
                  parameter1Name: 'Insightful Questions',
                  parameter2: data.scores.evidenceEvaluation,
                  parameter2Name: 'Evidence Evaluation',
                  parameter3: 0,
                  parameter3Name: 'Not Applicable',
                  overall: totalScore
                } : undefined
              });
              console.log('✅ Analysis data saved to game session');
            } catch (error) {
              console.error('❌ Error saving analysis data:', error);
            }

            await handleGameEnd(caseSolved, totalScore);
            console.log('✅ Food safety simulation stats updated successfully');
          } catch (error) {
            console.error('❌ Error updating food safety simulation stats:', error);
          }
        }

        setUserInput('');
      }
    } catch (error) {
      console.error('Error processing CEO response:', error);
    }
    setLoading(false);
  };

  const getHint = async () => {
    setLoading(true);
    try {
      const response = await fetch('/api/food-safety-simulation/analyze', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          action: 'get_hint',
          currentRound: gameState.currentRound,
          interactions: gameState.interactions,
          caseTitle: gameState.caseTitle,
          scenario: gameState.selectedScenario
        }),
      });

      if (response.ok) {
        const data = await response.json();
        // Determine response type based on scenario
        let responseType: 'fssai' | 're_board' | 'corp_ed' | 'cerc' = 'fssai';
        if (gameState.selectedScenario === 'stranded_asset') {
          responseType = 're_board';
        } else if (gameState.selectedScenario === 'reliability_paradox') {
          responseType = 'corp_ed';
        } else if (gameState.selectedScenario === 'compliance_crucible') {
          responseType = 'cerc';
        }
        
        setGameState(prev => ({
          ...prev,
          interactions: [
            ...prev.interactions,
            {
              type: responseType,
              content: data.fssaiResponse,
              timestamp: new Date()
            }
          ]
        }));
      }
    } catch (error) {
      console.error('Error getting hint:', error);
    }
    setLoading(false);
  };

  const restartGame = () => {
    setGameState({
      caseTitle: '',
      scenario: '',
      interactions: [],
      currentRound: 0,
      maxRounds: TOTAL_ROUNDS,
      gameStarted: false,
      gameEnded: false,
      scenarioSelected: false,
    });
    // Reset all session timing state
    setSessionStartTime(null);
    setFinalElapsedTime('');
    setResetKey(prev => prev + 1);
  };

  if (!mounted) {
    return null;
  }

  // The Maggi scenario is scored out of 5 per parameter, the three NTPC scenarios out of 10
  // (see the assessment prompts in the analyze route). Display must match the scale used.
  const scoreScale = gameState.selectedScenario === 'maggi' || !gameState.selectedScenario ? 5 : 10;

  return (
    <main className="min-h-screen bg-gradient-to-br from-cyan-50 via-teal-50 to-blue-50 dark:from-gray-900 dark:via-cyan-900 dark:to-teal-900">
      <GameHeader 
        gameTitle="Critical Thinking Simulation"
        showTimestamp={true}
        startTiming={sessionStartTime !== null && !gameState.gameEnded}
        gameEnded={gameState.gameEnded}
        resetKey={resetKey}
        sessionStartTime={sessionStartTime}
      />
      
      <div className="container mx-auto px-4 py-8">
        <div className="max-w-4xl mx-auto">
          {/* Header */}
          <div className="text-center mb-8">
            <h1 className="text-4xl font-bold mb-4">
              Critical Thinking Simulation
            </h1>
            <p className="text-lg text-cyan-700 dark:text-cyan-300">
              {gameState.selectedScenario === 'stranded_asset' 
                ? 'The Stranded Asset Conundrum | NTPC Strategy & Finance'
                : gameState.selectedScenario === 'reliability_paradox'
                ? 'Reliability Paradox | NTPC Operations'
                : gameState.selectedScenario === 'compliance_crucible'
                ? 'The Compliance Crucible | NTPC Commercial'
                : 'The Maggi Crisis | IIM-Ahmedabad Focus'
              }
            </p>
          </div>

          {!gameState.scenarioSelected ? (
            <div className="w-full">
              <div className="bg-white dark:bg-gray-800 rounded-lg shadow-lg p-8">
                <h2 className="text-3xl font-bold mb-8 text-center text-cyan-800 dark:text-cyan-200">
                  Choose Your Scenario
                </h2>

                {/* 2x2 grid container for better card sizing */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6 max-w-6xl mx-auto">
                  {/* === Card Template === */}
                  {([
                    {
                      id: 'maggi' as const,
                      title: '🍜 The Maggi Crisis',
                      tag: 'IIM-Ahmedabad Focus',
                      tagColor: 'bg-cyan-100 dark:bg-cyan-900 text-cyan-800 dark:text-cyan-200',
                      border: 'border-cyan-300 hover:border-cyan-500 hover:shadow-cyan-200/60',
                      button: 'bg-cyan-600 hover:bg-cyan-700',
                      image: '/07_food_safety.png',
                      details: [
                        ['Year', '2015'],
                        ['Role', 'CEO, Nestlé India'],
                        ['Opponent', 'Head of FSSAI'],
                        ['Stakes', '38,000 tons of product, nationwide ban'],
                        ['Rounds', `${TOTAL_ROUNDS} exchanges`],
                      ],
                      desc:
                        'The FSSAI has issued a nationwide ban claiming excess lead and MSG. Use critical thinking to challenge their evidence and save your product.',
                    },
                    {
                      id: 'stranded_asset' as const,
                      title: '💰 The Stranded Asset Conundrum',
                      tag: 'NTPC Strategy & Finance',
                      tagColor: 'bg-green-100 dark:bg-green-900 text-green-800 dark:text-green-200',
                      border: 'border-green-300 hover:border-green-500 hover:shadow-green-200/60',
                      button: 'bg-green-600 hover:bg-green-700',
                      image: '/penalty paradox.png',
                      details: [
                        ['Year', '2026'],
                        ['Role', 'ED, Planning & Strategy'],
                        ['Opponent', 'RE Investment Board'],
                        ['Stakes', '₹2,000 Crore R&M decision, ESG rating'],
                        ['Rounds', `${TOTAL_ROUNDS} exchanges`],
                      ],
                      desc:
                        'A 25-year-old thermal unit needs ₹2,000 Cr R&M. The RE Board argues for retirement in favor of a Solar-Wind Hybrid Park. Defend your thermal asset.',
                    },
                    {
                      id: 'reliability_paradox' as const,
                      title: '⚡ Reliability Paradox',
                      tag: 'NTPC Operations',
                      tagColor: 'bg-orange-100 dark:bg-orange-900 text-orange-800 dark:text-orange-200',
                      border: 'border-orange-300 hover:border-orange-500 hover:shadow-orange-200/60',
                      button: 'bg-orange-600 hover:bg-orange-700',
                      image: '/penalty paradox.png',
                      details: [
                        ['Year', '2024'],
                        ['Role', 'ED, Operations (Vindyachal)'],
                        ['Opponent', 'Corporate Centre Regulatory'],
                        ['Stakes', '₹750 Crore penalty, ABT suspension'],
                        ['Rounds', `${TOTAL_ROUNDS} exchanges`],
                      ],
                      desc:
                        'A 660 MW unit trip blamed on maintenance lapse. Corporate Centre demands ₹750 Cr penalty. Question the causality and defend your operations team.',
                    },
                    {
                      id: 'compliance_crucible' as const,
                      title: '📋 The Compliance Crucible',
                      tag: 'NTPC Commercial & CERC',
                      tagColor: 'bg-purple-100 dark:bg-purple-900 text-purple-800 dark:text-purple-200',
                      border: 'border-purple-300 hover:border-purple-500 hover:shadow-purple-200/60',
                      button: 'bg-purple-600 hover:bg-purple-700',
                      image: '/penalty paradox.png',
                      details: [
                        ['Year', '2025'],
                        ['Role', 'ED, Commercial Operations'],
                        ['Opponent', 'CERC Audit Team'],
                        ['Stakes', '₹500 Crore tariff penalty, efficiency downgrade'],
                        ['Rounds', `${TOTAL_ROUNDS} exchanges`],
                      ],
                      desc:
                        'CERC claims Auxiliary Consumption breach at Farakka. Face ₹500 Cr retrospective penalty. Challenge their methodology and data assumptions.',
                    },
                  ] as const).map((scenario) => (
                    <div
                      key={scenario.id}
                      onClick={() => selectScenario(scenario.id)}
                      className={`group ${scenario.border} border-2 rounded-xl overflow-hidden cursor-pointer flex flex-col transition-all duration-300 hover:shadow-xl hover:scale-[1.02]`}
                    >
                      {/* Image section */}
                      <div className="relative h-44 w-full bg-gray-50 dark:bg-gray-700">
                        <Image
                          src={scenario.image}
                          alt={scenario.title}
                          fill
                          className={`${scenario.id === 'maggi' ? 'object-cover' : 'object-contain p-4'} transition-transform duration-300`}
                          sizes="(max-width: 768px) 100vw, 50vw"
                          priority
                        />
                      </div>

                      {/* Text section */}
                      <div className="p-5 flex flex-col flex-grow">
                        <h3 className="text-lg font-bold mb-2 text-gray-800 dark:text-gray-100">
                          {scenario.title}
                        </h3>
                        <span
                          className={`inline-block text-xs px-2 py-1 rounded mb-2 w-fit ${scenario.tagColor}`}
                        >
                          {scenario.tag}
                        </span>

                        <p className="text-gray-600 dark:text-gray-300 text-xs mb-2 leading-relaxed">
                          {scenario.details.map(([k, v]) => (
                            <span key={k}>
                              <strong>{k}:</strong> {v}
                              <br />
                            </span>
                          ))}
                        </p>

                        <p className="text-gray-600 dark:text-gray-300 text-xs flex-grow mb-3 leading-relaxed">
                          {scenario.desc}
                        </p>

                        <button
                          className={`w-full ${scenario.button} text-white px-4 py-2.5 rounded-lg font-semibold mt-auto transition-all duration-200 hover:shadow-md`}
                          onClick={(e) => {
                            e.stopPropagation();
                            selectScenario(scenario.id);
                          }}
                        >
                          Select This Scenario
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ) : !gameState.gameStarted ? (
            /* Start Simulation Screen */
            <div className="bg-white dark:bg-gray-800 rounded-lg shadow-lg p-8 text-center">
              <h2 className="text-2xl font-bold mb-4 text-cyan-800 dark:text-cyan-200">
                Ready to Start?
              </h2>
              <p className="text-gray-600 dark:text-gray-400 mb-6">
                {gameState.selectedScenario === 'stranded_asset' 
                  ? 'You are the ED of Planning & Strategy. The RE Investment Board questions your ₹2,000 Cr R&M proposal.'
                  : gameState.selectedScenario === 'reliability_paradox'
                  ? 'You are the ED of Operations at Vindyachal. Corporate Centre demands ₹750 Cr penalty for a unit trip.'
                  : gameState.selectedScenario === 'compliance_crucible'
                  ? 'You are the ED of Commercial Operations. CERC threatens ₹500 Cr penalty for Auxiliary Consumption breach.'
                  : 'You are the CEO of Nestlé India. FSSAI has banned Maggi claiming excess lead. Defend your product.'
                }
              </p>
              <div className="flex gap-4 justify-center">
                <button
                  onClick={startFoodSafetySimulation}
                  disabled={loading}
                  className="bg-cyan-600 hover:bg-cyan-700 disabled:bg-gray-400 text-white px-8 py-3 rounded-lg font-semibold text-lg transition-all duration-200 hover:shadow-lg"
                >
                  {loading ? 'Starting...' : 'Start Simulation'}
                </button>
                <button
                  onClick={() => setGameState(prev => ({ ...prev, scenarioSelected: false }))}
                  disabled={loading}
                  className="bg-gray-500 hover:bg-gray-600 disabled:bg-gray-400 text-white px-8 py-3 rounded-lg font-semibold text-lg transition-all duration-200"
                >
                  Change Scenario
                </button>
              </div>
            </div>
          ) : (
            /* Game Interface */
            <>
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 min-h-[600px]">
              
              {/* Left Column - Case Info & Actions */}
              <div className="lg:col-span-1 space-y-4">
                {/* Case Information */}
                <div className="bg-white dark:bg-gray-800 rounded-lg shadow-lg p-4 sticky top-4">
                  <h2 className="text-lg font-bold mb-2 text-cyan-800 dark:text-cyan-200">
                    {gameState.caseTitle || 'Food Safety Crisis'}
                  </h2>
                  <p className="text-sm text-gray-600 dark:text-gray-400 mb-4">
                    Round {gameState.currentRound} of {gameState.maxRounds}
                  </p>
                  
                  {/* Progress Bar */}
                  <div className="w-full bg-gray-200 rounded-full h-2 mb-4">
                    <div 
                      className="bg-cyan-600 h-2 rounded-full transition-all duration-300" 
                      style={{ width: `${(gameState.currentRound / gameState.maxRounds) * 100}%` }}
                    ></div>
                  </div>
                  
                  {/* Current Scores */}
                  {gameState.scores && (
                    <div className="space-y-2">
                      <div className="text-center p-2 bg-cyan-50 dark:bg-cyan-900/20 rounded">
                        <p className="text-sm text-cyan-700 dark:text-cyan-300">
                          Insightfulness: <span className="font-bold">{gameState.scores.insightfulness}/{scoreScale}</span>
                        </p>
                      </div>
                      <div className="text-center p-2 bg-cyan-50 dark:bg-cyan-900/20 rounded">
                        <p className="text-sm text-cyan-700 dark:text-cyan-300">
                          Evidence Evaluation: <span className="font-bold">{gameState.scores.evidenceEvaluation}/{scoreScale}</span>
                        </p>
                      </div>
                    </div>
                  )}
                </div>

                {!gameState.gameEnded && (
                  /* Action Panel */
                  <div className="bg-white dark:bg-gray-800 rounded-lg shadow-lg p-4 sticky top-4">
                    <h3 className="text-lg font-semibold mb-3 text-cyan-800 dark:text-cyan-200">
                      {gameState.selectedScenario === 'stranded_asset'
                        ? 'ED (Planning) Response Options'
                        : gameState.selectedScenario === 'reliability_paradox'
                        ? 'ED (Operations) Response Options'
                        : gameState.selectedScenario === 'compliance_crucible'
                        ? 'ED (Commercial) Response Options'
                        : 'CEO Response Options'
                      }
                    </h3>
                    
                    <div className="space-y-2">
                      <button
                        onClick={() => handleCEOResponse('ask_lab_report')}
                        disabled={loading}
                        className="w-full bg-cyan-100 hover:bg-cyan-200 dark:bg-cyan-800 dark:hover:bg-cyan-700 text-cyan-800 dark:text-cyan-200 px-3 py-2 rounded border disabled:opacity-50 text-sm text-left"
                      >
                        📊 Ask for Lab Report
                      </button>
                      <button
                        onClick={() => handleCEOResponse('ask_calibration_data')}
                        disabled={loading}
                        className="w-full bg-cyan-100 hover:bg-cyan-200 dark:bg-cyan-800 dark:hover:bg-cyan-700 text-cyan-800 dark:text-cyan-200 px-3 py-2 rounded border disabled:opacity-50 text-sm text-left"
                      >
                        🔬 Ask for Calibration Data
                      </button>
                      <button
                        onClick={() => handleCEOResponse('ask_testing_process')}
                        disabled={loading}
                        className="w-full bg-cyan-100 hover:bg-cyan-200 dark:bg-cyan-800 dark:hover:bg-cyan-700 text-cyan-800 dark:text-cyan-200 px-3 py-2 rounded border disabled:opacity-50 text-sm text-left"
                      >
                        🧪 Ask About Testing Process
                      </button>
                      <button
                        onClick={() => handleCEOResponse('challenge_sample_size')}
                        disabled={loading}
                        className="w-full bg-cyan-100 hover:bg-cyan-200 dark:bg-cyan-800 dark:hover:bg-cyan-700 text-cyan-800 dark:text-cyan-200 px-3 py-2 rounded border disabled:opacity-50 text-sm text-left"
                      >
                        📋 Challenge Sample Size
                      </button>
                      <button
                        onClick={() => handleCEOResponse('submit_final_position')}
                        disabled={loading}
                        className="w-full bg-red-100 hover:bg-red-200 dark:bg-red-800 dark:hover:bg-red-700 text-red-800 dark:text-red-200 px-3 py-2 rounded border disabled:opacity-50 text-sm text-left"
                      >
                        📋 Submit Final Position
                      </button>
                      <button
                        onClick={getHint}
                        disabled={loading}
                        className="w-full bg-yellow-100 hover:bg-yellow-200 dark:bg-yellow-800 dark:hover:bg-yellow-700 text-yellow-800 dark:text-yellow-200 px-3 py-2 rounded border disabled:opacity-50 text-sm text-left"
                      >
                        💡 Get Hint
                      </button>
                    </div>

                    <div className="mt-4 space-y-2">
                      <textarea
                        value={userInput}
                        onChange={(e) => setUserInput(e.target.value)}
                        placeholder="Enter your custom question or challenge..."
                        className="w-full p-3 border rounded-lg resize-none h-20 bg-gray-50 dark:bg-gray-700 dark:border-gray-600 text-sm"
                        disabled={loading}
                      />
                      <button
                        onClick={() => handleCEOResponse('custom_response')}
                        disabled={loading || !userInput.trim()}
                        className="w-full bg-cyan-600 hover:bg-cyan-700 text-white px-4 py-2 rounded-lg disabled:opacity-50 text-sm"
                      >
                        {loading ? 'Processing...' : 'Send Response'}
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Right Column - Conversation History */}
              <div className="lg:col-span-2">
                <div className="bg-white dark:bg-gray-800 rounded-lg shadow-lg h-full min-h-[600px] flex flex-col">
                  <div className="p-4 border-b border-gray-200 dark:border-gray-700">
                    <h3 className="text-lg font-semibold text-cyan-800 dark:text-cyan-200">
                      {gameState.selectedScenario === 'stranded_asset'
                        ? 'Investment Board Meeting'
                        : gameState.selectedScenario === 'reliability_paradox'
                        ? 'Corporate Centre Regulatory Desk'
                        : gameState.selectedScenario === 'compliance_crucible'
                        ? 'CERC Headquarters'
                        : 'Crisis Meeting'
                      }
                    </h3>
                    <p className="text-sm text-gray-600 dark:text-gray-400">
                      {gameState.selectedScenario === 'stranded_asset'
                        ? 'Strategic debate between RE Board and ED (Planning)'
                        : gameState.selectedScenario === 'reliability_paradox'
                        ? 'Regulatory challenge between Corporate ED and ED (Operations)'
                        : gameState.selectedScenario === 'compliance_crucible'
                        ? 'Audit defense between CERC Team and ED (Commercial)'
                        : 'Live conversation between FSSAI Head and CEO'
                      }
                    </p>
                  </div>
                  
                  <div className="flex-1 overflow-y-auto p-4">
                    <div className="space-y-4">
                      {gameState.interactions.length === 0 ? (
                        <div className="text-center text-gray-500 mt-8">
                          <p>Crisis meeting will begin shortly...</p>
                        </div>
                      ) : (
                        gameState.interactions.map((interaction, index) => {
                          const isUserMessage = interaction.type === 'ceo' || interaction.type === 'ed_planning' || interaction.type === 'ed_operations' || interaction.type === 'ed_commercial';
                          const isRegulatorMessage = interaction.type === 'fssai' || interaction.type === 're_board' || interaction.type === 'corp_ed' || interaction.type === 'cerc';
                          
                          let displayName = '';
                          let displayIcon = '';
                          
                          if (interaction.type === 'fssai') {
                            displayName = 'FSSAI Head';
                            displayIcon = '🏛️';
                          } else if (interaction.type === 're_board') {
                            displayName = 'RE Investment Board';
                            displayIcon = '💰';
                          } else if (interaction.type === 'corp_ed') {
                            displayName = 'Corporate ED (Regulatory)';
                            displayIcon = '⚡';
                          } else if (interaction.type === 'cerc') {
                            displayName = 'CERC Audit Head';
                            displayIcon = '📋';
                          } else if (interaction.type === 'ceo') {
                            displayName = 'CEO (Nestlé India)';
                            displayIcon = '👤';
                          } else if (interaction.type === 'ed_planning') {
                            displayName = 'ED (Planning & Strategy)';
                            displayIcon = '👨‍💼';
                          } else if (interaction.type === 'ed_operations') {
                            displayName = 'ED (Operations)';
                            displayIcon = '👨‍💼';
                          } else if (interaction.type === 'ed_commercial') {
                            displayName = 'ED (Commercial)';
                            displayIcon = '👨‍💼';
                          }
                          
                          return (
                          <div
                            key={index}
                              className={`flex ${isUserMessage ? 'justify-end' : 'justify-start'}`}
                          >
                            <div className={`max-w-[80%] p-4 rounded-lg ${
                                isRegulatorMessage
                                ? 'bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800'
                                : 'bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-800'
                            }`}>
                              <div className="flex items-center gap-2 mb-2">
                                <span className="font-semibold text-sm">
                                    {displayIcon} {displayName}
                                </span>
                                <span className="text-xs text-gray-500">
                                  {interaction.timestamp.toLocaleTimeString()}
                                </span>
                              </div>
                              
                              <p className="text-sm whitespace-pre-wrap leading-relaxed">
                                {interaction.content}
                              </p>
                            </div>
                          </div>
                          );
                        })
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {gameState.gameEnded && (
              /* Results Section */
              <div className="mt-6 bg-white dark:bg-gray-800 rounded-lg shadow-lg p-6">
                <h3 className="text-xl font-bold mb-4 text-cyan-800 dark:text-cyan-200">
                  Crisis Results
                </h3>
                {finalElapsedTime && (
                  <div className="text-center mb-4">
                    <div className="text-lg font-semibold text-cyan-600 dark:text-cyan-400">
                      Total Time: {finalElapsedTime}
                    </div>
                  </div>
                )}
                <div className="space-y-4">
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    <div>
                      <p className="text-sm font-semibold text-gray-600 dark:text-gray-400">Insightfulness:</p>
                      <p className="text-lg font-bold text-cyan-600">
                        {gameState.scores?.insightfulness || 0}/{scoreScale}
                      </p>
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-gray-600 dark:text-gray-400">Evidence Evaluation:</p>
                      <p className="text-lg font-bold text-cyan-600">
                        {gameState.scores?.evidenceEvaluation || 0}/{scoreScale}
                      </p>
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-gray-600 dark:text-gray-400">Final Verdict:</p>
                      <p className={`text-lg font-bold ${
                        gameState.finalVerdict === 'ban_lifted' || 
                        gameState.finalVerdict === 'rm_approved' || 
                        gameState.finalVerdict === 'sanctions_reduced' || 
                        gameState.finalVerdict === 'penalty_reduced'
                          ? 'text-green-600' 
                          : 'text-red-600'
                      }`}>
                        {gameState.finalVerdict === 'ban_lifted' && 'Ban Lifted'}
                        {gameState.finalVerdict === 'ban_upheld' && 'Ban Upheld'}
                        {gameState.finalVerdict === 'rm_approved' && 'R&M Investment Approved'}
                        {gameState.finalVerdict === 'rm_rejected' && 'R&M Investment Rejected'}
                        {gameState.finalVerdict === 'sanctions_reduced' && 'Sanctions Reduced'}
                        {gameState.finalVerdict === 'sanctions_enforced' && 'Full Sanctions Enforced'}
                        {gameState.finalVerdict === 'penalty_reduced' && 'Penalty Reduced'}
                        {gameState.finalVerdict === 'penalty_enforced' && 'Full Penalty Enforced'}
                      </p>
                    </div>
                  </div>
                  {gameState.finalStatement && (
                    <div>
                      <p className="text-sm font-semibold text-gray-600 dark:text-gray-400 mb-2">Final Assessment:</p>
                      <div className="text-sm bg-gray-50 dark:bg-gray-700 p-4 rounded border">
                        <div className="whitespace-pre-wrap leading-relaxed">
                          {gameState.finalStatement}
                        </div>
                      </div>
                    </div>
                  )}
                  <div className="flex gap-4">
                    <button
                      onClick={restartGame}
                      className="bg-cyan-600 hover:bg-cyan-700 text-white px-6 py-2 rounded-lg"
                    >
                      Start New Crisis
                    </button>
                    <button
                      onClick={() => router.push('/')}
                      className="bg-gray-500 hover:bg-gray-600 text-white px-6 py-2 rounded-lg"
                    >
                      Return Home
                    </button>
                  </div>
                </div>
              </div>
            )}
            </>
          )}
        </div>
      </div>
    </main>
  );
} 
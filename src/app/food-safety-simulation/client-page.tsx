'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import Image from 'next/image';
import GameHeader from '@/components/ui/GameHeader';

import { handleGameEnd, useGameSession } from '@/lib/gameSession';
import { updateUserStatsOnGameStart } from '@/lib/firestore';
import { useAuth } from '@/contexts/AuthContext';



interface FoodSafetyState {
  caseTitle: string;
  scenario: string;
  selectedScenario?: 'maggi' | 'penalty_paradox';
  interactions: Array<{
    type: 'fssai' | 'ceo' | 'gma' | 'ed';
    content: string;
    timestamp: Date;
  }>;
  currentRound: number;
  maxRounds: number;
  gameStarted: boolean;
  gameEnded: boolean;
  scenarioSelected: boolean;
  finalVerdict?: 'ban_lifted' | 'ban_upheld' | 'penalty_reduced' | 'penalty_enforced';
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
    maxRounds: 5,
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

  const selectScenario = (scenario: 'maggi' | 'penalty_paradox') => {
    const maxRounds = scenario === 'penalty_paradox' ? 12 : 5;
    setGameState(prev => ({
      ...prev,
      selectedScenario: scenario,
      scenarioSelected: true,
      maxRounds: maxRounds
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
        
        const interactionType = gameState.selectedScenario === 'penalty_paradox' ? 'gma' : 'fssai';
        
        setGameState(prev => ({
          ...prev,
          caseTitle: data.caseTitle,
          scenario: data.scenario,
          interactions: [
            {
              type: interactionType as any,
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
    if (gameState.currentRound >= gameState.maxRounds || gameState.gameEnded) return;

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
        
        const userType = gameState.selectedScenario === 'penalty_paradox' ? 'ed' : 'ceo';
        const responseType = gameState.selectedScenario === 'penalty_paradox' ? 'gma' : 'fssai';
        
        const newInteractions = [
          ...gameState.interactions,
          {
            type: userType as any,
            content: input || userInput || action,
            timestamp: new Date()
          },
          {
            type: responseType as any,
            content: data.fssaiResponse,
            timestamp: new Date()
          }
        ];

        setGameState(prev => ({
          ...prev,
          interactions: newInteractions,
          currentRound: prev.currentRound + 1,
          gameEnded: data.gameEnded || prev.currentRound + 1 >= prev.maxRounds,
          scores: data.scores,
          finalVerdict: data.finalVerdict,
          finalStatement: data.finalStatement
        }));

        // Update user stats when game ends
        if (data.gameEnded || gameState.currentRound + 1 >= gameState.maxRounds) {
          // Capture elapsed time before ending session
          if (sessionStartTime) {
            const endTime = new Date();
            const elapsedMs = endTime.getTime() - sessionStartTime.getTime();
            const elapsedMinutes = Math.floor(elapsedMs / 60000);
            const elapsedSeconds = Math.floor((elapsedMs % 60000) / 1000);
            setFinalElapsedTime(`${elapsedMinutes}m ${elapsedSeconds}s`);
          }
          
          try {
            const totalScore = data.scores ?
              ((data.scores.insightfulness + data.scores.evidenceEvaluation) / 10) * 100 : 50;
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
        const responseType = gameState.selectedScenario === 'penalty_paradox' ? 'gma' : 'fssai';
        
        setGameState(prev => ({
          ...prev,
          interactions: [
            ...prev.interactions,
            {
              type: responseType as any,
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
      maxRounds: 5,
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

  return (
    <main className="min-h-screen bg-gradient-to-br from-cyan-50 via-teal-50 to-blue-50 dark:from-gray-900 dark:via-cyan-900 dark:to-teal-900">
      <GameHeader 
        gameTitle="Food Safety Simulation"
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
              {gameState.selectedScenario === 'penalty_paradox' 
                ? 'The Penalty Paradox | NTPC Executive Training'
                : 'The Maggi Crisis | IIM-Ahmedabad Focus'
              }
            </p>
          </div>

          {!gameState.scenarioSelected ? (
            /* Scenario Selection Screen */
            <div className="bg-white dark:bg-gray-800 rounded-lg shadow-lg p-8">
              <h2 className="text-2xl font-bold mb-6 text-center text-cyan-800 dark:text-cyan-200">
                Choose Your Scenario
              </h2>
              
              <div className="grid md:grid-cols-2 gap-6">
                {/* Scenario 1: Maggi Crisis */}
                <div className="border-2 border-cyan-200 dark:border-cyan-700 rounded-lg overflow-hidden hover:border-cyan-500 dark:hover:border-cyan-500 transition-all cursor-pointer"
                     onClick={() => selectScenario('maggi')}>
                  {/* Food Safety Image */}
                  <div className="relative h-48 w-full bg-gray-100 dark:bg-gray-700">
                    <Image
                      src="/07_food_safety.png"
                      alt="Food Safety Crisis"
                      fill
                      className="object-cover"
                      sizes="(max-width: 768px) 100vw, 50vw"
                      priority
                    />
                  </div>
                  
                  <div className="p-6">
                    <div className="mb-4">
                      <h3 className="text-xl font-bold text-cyan-800 dark:text-cyan-200 mb-2">
                        🍜 The Maggi Crisis
                      </h3>
                      <span className="inline-block bg-cyan-100 dark:bg-cyan-900 text-cyan-800 dark:text-cyan-200 text-xs px-2 py-1 rounded">
                        IIM-Ahmedabad Focus
                      </span>
                    </div>
                    <p className="text-gray-600 dark:text-gray-300 mb-4 text-sm">
                      <strong>Year:</strong> 2015<br />
                      <strong>Role:</strong> CEO, Nestlé India<br />
                      <strong>Opponent:</strong> Head of FSSAI<br />
                      <strong>Stakes:</strong> 38,000 tons of product, nationwide ban<br />
                      <strong>Rounds:</strong> 5 exchanges
                    </p>
                    <p className="text-gray-600 dark:text-gray-300 mb-4 text-sm">
                      The FSSAI has issued a nationwide ban claiming excess lead and MSG. 
                      Use critical thinking to challenge their evidence and save your product.
                    </p>
                    <button
                      className="w-full bg-cyan-600 hover:bg-cyan-700 text-white px-4 py-2 rounded-lg font-semibold"
                      onClick={(e) => {
                        e.stopPropagation();
                        selectScenario('maggi');
                      }}
                    >
                      Select This Scenario
                    </button>
                  </div>
                </div>

                {/* Scenario 2: Penalty Paradox */}
                <div className="border-2 border-orange-200 dark:border-orange-700 rounded-lg overflow-hidden hover:border-orange-500 dark:hover:border-orange-500 transition-all cursor-pointer"
                     onClick={() => selectScenario('penalty_paradox')}>
                  {/* Thermal Power Plant Image */}
                  <div className="relative h-48 w-full bg-gray-100 dark:bg-gray-700">
                    <Image
                      src="/penalty paradox.png"
                      alt="Thermal Power Plant Diagram"
                      fill
                      className="object-contain p-2"
                      sizes="(max-width: 768px) 100vw, 50vw"
                      priority
                    />
                  </div>
                  
                  <div className="p-6">
                    <div className="mb-4">
                      <h3 className="text-xl font-bold text-orange-800 dark:text-orange-200 mb-2">
                        ⚡ The Penalty Paradox
                      </h3>
                      <span className="inline-block bg-orange-100 dark:bg-orange-900 text-orange-800 dark:text-orange-200 text-xs px-2 py-1 rounded">
                        NTPC Executive Training
                      </span>
                    </div>
                    <p className="text-gray-600 dark:text-gray-300 mb-4 text-sm">
                      <strong>Year:</strong> 2024<br />
                      <strong>Role:</strong> Executive Director, NTPC Operations<br />
                      <strong>Opponent:</strong> Grid Monitoring Authority<br />
                      <strong>Stakes:</strong> ₹500 Crore penalty, 90-day PPA suspension<br />
                      <strong>Rounds:</strong> 12 exchanges
                    </p>
                    <p className="text-gray-600 dark:text-gray-300 mb-4 text-sm">
                      A 660 MW unit trip has destabilized the grid. Question the GMA's assumptions 
                      about hydrogen cooler leakage and maintenance compliance to reduce the penalty.
                    </p>
                    <button
                      className="w-full bg-orange-600 hover:bg-orange-700 text-white px-4 py-2 rounded-lg font-semibold"
                      onClick={(e) => {
                        e.stopPropagation();
                        selectScenario('penalty_paradox');
                      }}
                    >
                      Select This Scenario
                    </button>
                  </div>
                </div>
              </div>
            </div>
          ) : !gameState.gameStarted ? (
            /* Start Screen after scenario selection */
            <div className="bg-white dark:bg-gray-800 rounded-lg shadow-lg p-8 text-center">
              <h2 className="text-2xl font-bold mb-4 text-cyan-800 dark:text-cyan-200">
                {gameState.selectedScenario === 'penalty_paradox' 
                  ? '⚡ Ready to Enter GMA Headquarters?'
                  : '🍜 Ready to Enter the Crisis Room?'
                }
              </h2>
              <p className="text-gray-600 dark:text-gray-300 mb-6">
                {gameState.selectedScenario === 'penalty_paradox'
                  ? 'As Executive Director of NTPC Operations, you must defend your plant against severe regulatory penalties. Question every assumption and piece of evidence.'
                  : 'As CEO of Nestlé India, you must defend Maggi against the FSSAI ban. Use critical thinking to challenge their evidence.'
                }
              </p>
              <div className="flex gap-4 justify-center">
                <button
                  onClick={() => setGameState(prev => ({ ...prev, scenarioSelected: false }))}
                  className="bg-gray-500 hover:bg-gray-600 text-white px-6 py-3 rounded-lg font-semibold"
                >
                  ← Change Scenario
                </button>
              <button
                onClick={startFoodSafetySimulation}
                disabled={loading}
                className="bg-cyan-600 hover:bg-cyan-700 text-white px-6 py-3 rounded-lg font-semibold disabled:opacity-50"
              >
                  {loading ? 'Starting...' : 'Begin Simulation'}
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
                          Insightfulness: <span className="font-bold">{gameState.scores.insightfulness}/5</span>
                        </p>
                      </div>
                      <div className="text-center p-2 bg-cyan-50 dark:bg-cyan-900/20 rounded">
                        <p className="text-sm text-cyan-700 dark:text-cyan-300">
                          Evidence Evaluation: <span className="font-bold">{gameState.scores.evidenceEvaluation}/5</span>
                        </p>
                      </div>
                    </div>
                  )}
                </div>

                {!gameState.gameEnded && (
                  /* Action Panel */
                  <div className="bg-white dark:bg-gray-800 rounded-lg shadow-lg p-4 sticky top-4">
                    <h3 className="text-lg font-semibold mb-3 text-cyan-800 dark:text-cyan-200">
                      {gameState.selectedScenario === 'penalty_paradox' ? 'ED Response Options' : 'CEO Response Options'}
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
                      {gameState.selectedScenario === 'penalty_paradox' ? 'GMA Headquarters' : 'Crisis Meeting'}
                    </h3>
                    <p className="text-sm text-gray-600 dark:text-gray-400">
                      {gameState.selectedScenario === 'penalty_paradox' 
                        ? 'Live conversation between GMA Executive and ED'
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
                          const isUserMessage = interaction.type === 'ceo' || interaction.type === 'ed';
                          const isRegulatorMessage = interaction.type === 'fssai' || interaction.type === 'gma';
                          
                          let displayName = '';
                          let displayIcon = '';
                          
                          if (interaction.type === 'fssai') {
                            displayName = 'FSSAI Head';
                            displayIcon = '🏛️';
                          } else if (interaction.type === 'gma') {
                            displayName = 'GMA Executive';
                            displayIcon = '⚡';
                          } else if (interaction.type === 'ceo') {
                            displayName = 'CEO';
                            displayIcon = '👤';
                          } else if (interaction.type === 'ed') {
                            displayName = 'Executive Director';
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
                              
                              {/* Show thermal power plant image for GMA Executive (only on Turn 1) */}
                              {interaction.type === 'gma' && index === 0 && (
                                <div className="mb-3 rounded-lg overflow-hidden bg-white dark:bg-gray-700">
                                  <div className="relative w-full h-48">
                                    <Image
                                      src="/penalty paradox.png"
                                      alt="Thermal Power Plant Diagram"
                                      fill
                                      className="object-contain p-2"
                                      sizes="(max-width: 768px) 100vw, 50vw"
                                    />
                                  </div>
                                  <div className="px-3 py-2 bg-gray-50 dark:bg-gray-800 border-t border-gray-200 dark:border-gray-700">
                                    <p className="text-xs text-gray-600 dark:text-gray-400 text-center font-medium">
                                      THERMAL POWER PLANT
                                    </p>
                                  </div>
                                </div>
                              )}
                              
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
                      <p className="text-lg font-bold text-cyan-600">{gameState.scores?.insightfulness || 0}/5</p>
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-gray-600 dark:text-gray-400">Evidence Evaluation:</p>
                      <p className="text-lg font-bold text-cyan-600">{gameState.scores?.evidenceEvaluation || 0}/5</p>
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-gray-600 dark:text-gray-400">Final Verdict:</p>
                      <p className={`text-lg font-bold ${
                        gameState.finalVerdict === 'ban_lifted' || gameState.finalVerdict === 'penalty_reduced'
                          ? 'text-green-600' 
                          : 'text-red-600'
                      }`}>
                        {gameState.finalVerdict === 'ban_lifted' && 'Ban Lifted'}
                        {gameState.finalVerdict === 'ban_upheld' && 'Ban Upheld'}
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
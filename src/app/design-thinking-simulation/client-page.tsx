'use client';

import { useState, useEffect, useRef } from 'react';
import { ShimmerButton } from '@/components/magicui/shimmer-button';
import { useGameSession, handleGameEnd } from '@/lib/gameSession';
import type {
  DTConfig,
  DTScenarioSeed,
  DTTurnPayload,
  DTTurnMessage,
  DTStage,
  DTEvaluation,
} from '@/lib/designThinking/composer';

const STAGE_ORDER: DTStage[] = [
  'Empathy Exploration',
  'Insight Identification',
  'Problem Definition',
  'Ideation',
  'Decision / Prototype',
  'Test & Reflection',
];

const STAGE_SHORT: Record<DTStage, string> = {
  'Empathy Exploration': 'Empathy',
  'Insight Identification': 'Insight',
  'Problem Definition': 'Define',
  Ideation: 'Ideate',
  'Decision / Prototype': 'Prototype',
  'Test & Reflection': 'Test',
};

interface Props {
  config: DTConfig;
  scenarioSeed: DTScenarioSeed;
  turn1: DTTurnPayload & { role?: string };
  onStartNewCase: () => void;
  onSessionStart?: (startTime: Date) => void;
  onSessionEnd?: () => void;
}

interface InteractResponse {
  narrative: string;
  newFacts: string[];
  question: string;
  options: string[];
  stage: DTStage;
  isComplete: boolean;
  turnCount: number;
}

const DesignThinkingClient: React.FC<Props> = ({
  config,
  scenarioSeed,
  turn1,
  onStartNewCase,
  onSessionStart,
  onSessionEnd,
}) => {
  const [theme, setTheme] = useState<'light' | 'dark'>('dark');
  const { updateSession } = useGameSession();

  const [history, setHistory] = useState<DTTurnMessage[]>([
    {
      role: 'assistant',
      content: turn1.narrative,
      stage: turn1.stage,
    },
  ]);
  const [currentStage, setCurrentStage] = useState<DTStage>(turn1.stage);
  const [turnCount, setTurnCount] = useState<number>(1);
  const [knownFacts, setKnownFacts] = useState<string[]>([...turn1.newFacts]);
  const [currentQuestion, setCurrentQuestion] = useState<string>(turn1.question);
  const [currentOptions, setCurrentOptions] = useState<string[]>(turn1.options);
  const [latestNarrative, setLatestNarrative] = useState<string>(turn1.narrative);
  const [latestFacts, setLatestFacts] = useState<string[]>(turn1.newFacts);
  const [suggestedOptionsLog, setSuggestedOptionsLog] = useState<string[][]>([turn1.options]);

  const [userInput, setUserInput] = useState<string>('');
  const [isThinking, setIsThinking] = useState<boolean>(false);
  const [isComplete, setIsComplete] = useState<boolean>(false);
  const [evaluation, setEvaluation] = useState<DTEvaluation | null>(null);
  const [isEvaluating, setIsEvaluating] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedOption, setSelectedOption] = useState<string | null>(null);

  const sessionStartRef = useRef<boolean>(false);
  const gameEndedRef = useRef<boolean>(false);
  const transcriptEndRef = useRef<HTMLDivElement>(null);

  // Notify parent of session start once
  useEffect(() => {
    if (!sessionStartRef.current) {
      sessionStartRef.current = true;
      onSessionStart?.(new Date());
    }
  }, [onSessionStart]);

  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [history, currentQuestion]);

  const submitResponse = async (text: string, fromOption: boolean = false) => {
    if (!text.trim() || isThinking || isComplete) return;
    setError(null);
    setIsThinking(true);
    if (fromOption) setSelectedOption(text);

    const updatedHistory: DTTurnMessage[] = [
      ...history,
      { role: 'user', content: text },
    ];
    setHistory(updatedHistory);
    setUserInput('');

    try {
      const response = await fetch('/api/design-thinking-simulation/interact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          simulationType: config.simulationType,
          context: config.context,
          difficulty: config.difficulty,
          scenarioSeed,
          history: updatedHistory,
          userMessage: text,
          currentStage,
          turnCount,
          knownFacts,
          lastOptions: currentOptions,
        }),
      });

      if (!response.ok) {
        const errorText = await response.text();
        let errMsg = `Error: ${response.status}`;
        try {
          const parsed = JSON.parse(errorText);
          if (parsed.error) errMsg = parsed.error;
        } catch {
          errMsg = errorText || errMsg;
        }
        throw new Error(errMsg);
      }

      const data = (await response.json()) as InteractResponse;

      const assistantBlock = [
        data.narrative,
        ...(data.newFacts?.length ? data.newFacts.map((f) => `• ${f}`) : []),
      ].join('\n');

      const newHistory: DTTurnMessage[] = [
        ...updatedHistory,
        { role: 'assistant', content: assistantBlock, stage: data.stage },
      ];

      setHistory(newHistory);
      setCurrentStage(data.stage);
      setTurnCount(data.turnCount);
      setKnownFacts((prev) => [...prev, ...(data.newFacts || [])]);
      setLatestNarrative(data.narrative);
      setLatestFacts(data.newFacts || []);
      setCurrentQuestion(data.question);
      setCurrentOptions(data.options || []);
      setSuggestedOptionsLog((prev) => [...prev, data.options || []]);
      setSelectedOption(null);

      // Persist incremental session progress
      try {
        await updateSession({
          actions: newHistory.filter((m) => m.role === 'user').map((m) => m.content),
          evidence: [...knownFacts, ...(data.newFacts || [])],
        });
      } catch (e) {
        console.warn('updateSession failed (non-fatal):', e);
      }

      if (data.isComplete) {
        setIsComplete(true);
        // Wait a beat to show the closing turn, then evaluate
        setTimeout(() => evaluateNow(newHistory), 600);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setIsThinking(false);
    }
  };

  const evaluateNow = async (finalHistory: DTTurnMessage[]) => {
    if (isEvaluating || evaluation) return;
    setIsEvaluating(true);
    setError(null);
    try {
      const response = await fetch('/api/design-thinking-simulation/evaluate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          simulationType: config.simulationType,
          context: config.context,
          difficulty: config.difficulty,
          scenarioSeed,
          history: finalHistory,
          suggestedOptionsLog,
        }),
      });
      if (!response.ok) {
        const errorText = await response.text();
        let errMsg = `Error: ${response.status}`;
        try {
          const parsed = JSON.parse(errorText);
          if (parsed.error) errMsg = parsed.error;
        } catch {
          errMsg = errorText || errMsg;
        }
        throw new Error(errMsg);
      }
      const evalData = (await response.json()) as DTEvaluation;
      setEvaluation(evalData);

      // Persist and end the game session
      if (!gameEndedRef.current) {
        gameEndedRef.current = true;
        try {
          await updateSession({
            score: evalData.overallScore,
            analysis: evalData.growthSuggestion,
            caseTitle: `Design Thinking — ${config.simulationType} / ${config.context} / ${config.difficulty}`,
            scoreBreakdown: {
              overall: evalData.overallScore,
              parameter1: evalData.dimensions.empathyDepth * 2,
              parameter1Name: 'Empathy Depth',
              parameter2: evalData.dimensions.insightQuality * 2,
              parameter2Name: 'Insight Quality',
              parameter3: evalData.dimensions.problemFraming * 2,
              parameter3Name: 'Problem Framing',
              summary: evalData.growthSuggestion,
            },
            userDecisions: {
              simulationType: config.simulationType,
              context: config.context,
              difficulty: config.difficulty,
              dimensions: evalData.dimensions,
              strengths: evalData.strengths,
              improvementAreas: evalData.improvementAreas,
            },
          });
          await handleGameEnd(true, evalData.overallScore);
          onSessionEnd?.();
        } catch (e) {
          console.warn('Game end persist failed (non-fatal):', e);
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Evaluation failed');
    } finally {
      setIsEvaluating(false);
    }
  };

  const stageIndex = STAGE_ORDER.indexOf(currentStage);
  const isDark = theme === 'dark';

  // ---------------- REPORT VIEW ----------------
  if (evaluation) {
    return (
      <div className={`min-h-screen ${isDark ? 'bg-gray-900 text-white' : 'bg-gray-100 text-gray-900'}`}>
        <div className="max-w-4xl mx-auto px-8 py-10">
          <div className={`${isDark ? 'bg-gray-800' : 'bg-white'} rounded-lg shadow-lg p-8 mb-6`}>
            <h1 className="text-3xl font-bold mb-1">Your Design Thinking Report</h1>
            <p className={`text-sm ${isDark ? 'text-gray-400' : 'text-gray-500'} mb-6`}>
              {config.simulationType.replace(/_/g, ' ')} · {config.context} · {config.difficulty}
            </p>

            <div className="flex items-center justify-center mb-8">
              <div className="text-center">
                <div className="text-6xl font-bold text-orange-500">{evaluation.overallScore}</div>
                <div className={`text-sm mt-1 ${isDark ? 'text-gray-300' : 'text-gray-600'}`}>Overall Score / 100</div>
              </div>
            </div>

            <h2 className="text-xl font-semibold mb-4">Skill Breakdown</h2>
            <div className="space-y-3 mb-8">
              {Object.entries(evaluation.dimensions).map(([dim, score]) => (
                <div key={dim}>
                  <div className="flex justify-between text-sm mb-1">
                    <span className="capitalize">{dim.replace(/([A-Z])/g, ' $1').trim()}</span>
                    <span className="font-semibold">{score} / 5</span>
                  </div>
                  <div className={`h-2 rounded-full ${isDark ? 'bg-gray-700' : 'bg-gray-200'}`}>
                    <div
                      className="h-2 rounded-full bg-orange-500"
                      style={{ width: `${(score / 5) * 100}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-6">
              <div>
                <h3 className="text-lg font-semibold mb-2 text-green-500">Top Strengths</h3>
                <ul className={`list-disc pl-5 space-y-1 text-sm ${isDark ? 'text-gray-300' : 'text-gray-700'}`}>
                  {evaluation.strengths.map((s, i) => (
                    <li key={i}>{s}</li>
                  ))}
                </ul>
              </div>
              <div>
                <h3 className="text-lg font-semibold mb-2 text-yellow-500">Improvement Areas</h3>
                <ul className={`list-disc pl-5 space-y-1 text-sm ${isDark ? 'text-gray-300' : 'text-gray-700'}`}>
                  {evaluation.improvementAreas.map((s, i) => (
                    <li key={i}>{s}</li>
                  ))}
                </ul>
              </div>
            </div>

            <div className={`${isDark ? 'bg-gray-700' : 'bg-orange-50'} rounded-lg p-4 mb-6`}>
              <h3 className="text-md font-semibold mb-1 text-orange-500">Growth Suggestion</h3>
              <p className={`text-sm ${isDark ? 'text-gray-200' : 'text-gray-700'}`}>{evaluation.growthSuggestion}</p>
            </div>

            <div className="flex gap-3">
              <ShimmerButton
                onClick={onStartNewCase}
                className="flex-1 py-3 text-white font-medium"
                shimmerColor="rgba(255, 255, 255, 0.8)"
                shimmerSize="0.1em"
                shimmerDuration="2s"
                borderRadius="0.5rem"
                background="rgb(217, 119, 87)"
              >
                New Simulation
              </ShimmerButton>
              <ShimmerButton
                onClick={() => (window.location.href = '/')}
                className={`flex-1 py-3 ${isDark ? 'text-white' : 'text-gray-700'} font-medium`}
                shimmerColor="rgba(255, 255, 255, 0.5)"
                shimmerSize="0.05em"
                shimmerDuration="2s"
                borderRadius="0.5rem"
                background={isDark ? 'rgb(55, 65, 81)' : 'rgb(229, 231, 235)'}
              >
                Home
              </ShimmerButton>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ---------------- EVALUATING VIEW ----------------
  if (isEvaluating) {
    return (
      <div className={`min-h-screen flex items-center justify-center ${isDark ? 'bg-gray-900' : 'bg-gray-100'}`}>
        <div className={`${isDark ? 'bg-gray-800 text-white' : 'bg-white text-gray-800'} p-8 rounded-lg shadow-lg text-center max-w-md`}>
          <h2 className="text-2xl font-bold mb-3">Generating your evaluation</h2>
          <p className={`mb-6 text-sm ${isDark ? 'text-gray-300' : 'text-gray-600'}`}>
            Reviewing your responses across all six Design Thinking dimensions...
          </p>
          <div className="w-12 h-12 border-t-4 border-b-4 border-orange-500 rounded-full animate-spin mx-auto"></div>
        </div>
      </div>
    );
  }

  // ---------------- TURN LOOP VIEW ----------------
  const handleExit = () => {
    if (window.confirm('Exit this simulation? Your current run will not be evaluated and progress will be lost.')) {
      onStartNewCase();
    }
  };

  return (
    <div className={`min-h-screen ${isDark ? 'bg-gray-900 text-white' : 'bg-gray-100 text-gray-900'}`}>
      <div className="max-w-6xl mx-auto px-6 py-6">
        {/* Top action bar */}
        <div className="flex items-center justify-between mb-3">
          <button
            onClick={handleExit}
            className={`flex items-center text-sm px-3 py-1.5 rounded border transition ${
              isDark
                ? 'bg-gray-800 border-gray-700 text-gray-300 hover:border-orange-400 hover:text-orange-300'
                : 'bg-white border-gray-200 text-gray-700 hover:border-orange-500 hover:text-orange-600'
            }`}
          >
            <span className="mr-1">←</span> Exit Simulation
          </button>
          <button
            onClick={() => (window.location.href = '/')}
            className={`text-sm px-3 py-1.5 rounded border transition ${
              isDark
                ? 'bg-gray-800 border-gray-700 text-gray-300 hover:border-orange-400 hover:text-orange-300'
                : 'bg-white border-gray-200 text-gray-700 hover:border-orange-500 hover:text-orange-600'
            }`}
          >
            Home
          </button>
        </div>

        {/* Stage progress bar */}
        <div className={`${isDark ? 'bg-gray-800' : 'bg-white'} rounded-lg shadow p-3 mb-4`}>
          <div className="flex justify-between items-center">
            {STAGE_ORDER.map((stage, i) => {
              const reached = i <= stageIndex;
              return (
                <div key={stage} className="flex items-center flex-1">
                  <div className={`flex flex-col items-center flex-1`}>
                    <div
                      className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold ${
                        reached
                          ? 'bg-orange-500 text-white'
                          : isDark
                          ? 'bg-gray-700 text-gray-400'
                          : 'bg-gray-200 text-gray-500'
                      }`}
                    >
                      {i + 1}
                    </div>
                    <div className={`text-xs mt-1 ${reached ? 'text-orange-500 font-semibold' : isDark ? 'text-gray-500' : 'text-gray-400'}`}>
                      {STAGE_SHORT[stage]}
                    </div>
                  </div>
                  {i < STAGE_ORDER.length - 1 && (
                    <div className={`h-0.5 flex-1 ${i < stageIndex ? 'bg-orange-500' : isDark ? 'bg-gray-700' : 'bg-gray-200'}`} />
                  )}
                </div>
              );
            })}
          </div>
          <div className="flex justify-between text-xs mt-3 px-1">
            <span className={isDark ? 'text-gray-400' : 'text-gray-500'}>Turn {turnCount} of up to 10</span>
            <span className={isDark ? 'text-gray-400' : 'text-gray-500'}>
              {config.simulationType.replace(/_/g, ' ')} · {config.context} · {config.difficulty}
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {/* Scenario panel */}
          <div className={`lg:col-span-2 ${isDark ? 'bg-gray-800' : 'bg-white'} rounded-lg shadow p-5`}>
            {turn1.role && turnCount === 1 && (
              <div className={`mb-4 p-3 rounded ${isDark ? 'bg-gray-700' : 'bg-orange-50'}`}>
                <div className="text-xs uppercase tracking-wide text-orange-500 font-semibold mb-1">Your role</div>
                <div className="text-sm">{turn1.role}</div>
              </div>
            )}

            <div className="mb-4">
              <h3 className={`text-xs uppercase tracking-wide font-semibold mb-2 ${isDark ? 'text-gray-400' : 'text-gray-500'}`}>
                Scenario update
              </h3>
              <p className={`text-base leading-relaxed ${isDark ? 'text-gray-200' : 'text-gray-800'}`}>
                {latestNarrative}
              </p>
            </div>

            {latestFacts.length > 0 && (
              <div className="mb-4">
                <h3 className={`text-xs uppercase tracking-wide font-semibold mb-2 ${isDark ? 'text-gray-400' : 'text-gray-500'}`}>
                  What you've just observed
                </h3>
                <ul className={`list-disc pl-5 space-y-1 text-sm ${isDark ? 'text-gray-200' : 'text-gray-800'}`}>
                  {latestFacts.map((f, i) => (
                    <li key={i}>{f}</li>
                  ))}
                </ul>
              </div>
            )}

            <div className={`mt-6 pt-4 border-t ${isDark ? 'border-gray-700' : 'border-gray-200'}`}>
              <h3 className={`text-xs uppercase tracking-wide font-semibold mb-2 ${isDark ? 'text-gray-400' : 'text-gray-500'}`}>
                Question
              </h3>
              <p className={`text-base font-medium ${isDark ? 'text-white' : 'text-gray-900'}`}>{currentQuestion}</p>
            </div>
          </div>

          {/* Response panel */}
          <div className={`${isDark ? 'bg-gray-800' : 'bg-white'} rounded-lg shadow p-5`}>
            <h3 className={`text-xs uppercase tracking-wide font-semibold mb-2 ${isDark ? 'text-gray-400' : 'text-gray-500'}`}>
              Suggested responses
            </h3>
            <div className="space-y-2 mb-4">
              {currentOptions.map((opt, i) => {
                const isSelected = selectedOption === opt;
                const baseDark = 'bg-gray-700 border-gray-600 text-gray-200';
                const hoverDark = 'hover:border-orange-400 hover:bg-orange-400 hover:text-orange-100';
                const baseLight = 'bg-gray-50 border-gray-200 text-gray-800';
                const hoverLight = 'hover:border-orange-500 hover:bg-orange-100';
                const selectedDark = 'bg-orange-200 border-orange-200 text-white shadow-inner';
                const selectedLight = 'bg-orange-200 border-orange-300 text-white shadow-inner';
                const className = isSelected
                  ? `${isDark ? selectedDark : selectedLight}`
                  : `${isDark ? `${baseDark} ${hoverDark}` : `${baseLight} ${hoverLight}`}`;
                return (
                  <button
                    key={i}
                    onClick={() => submitResponse(opt, true)}
                    disabled={isThinking}
                    className={`w-full text-left text-sm px-3 py-2 rounded border transition disabled:cursor-not-allowed ${className}`}
                  >
                    {opt}
                  </button>
                );
              })}
            </div>

            <h3 className={`text-xs uppercase tracking-wide font-semibold mb-2 ${isDark ? 'text-gray-400' : 'text-gray-500'}`}>
              Or write your own
            </h3>
            <textarea
              value={userInput}
              onChange={(e) => setUserInput(e.target.value)}
              disabled={isThinking}
              placeholder="Type your response..."
              className={`w-full rounded border p-2 text-sm resize-none ${
                isDark
                  ? 'bg-gray-700 border-gray-600 text-white placeholder-gray-400'
                  : 'bg-white border-gray-300 text-gray-900 placeholder-gray-400'
              }`}
              rows={4}
            />
            <ShimmerButton
              onClick={() => submitResponse(userInput)}
              className="w-full mt-3 py-2 text-white font-medium disabled:opacity-50"
              shimmerColor="rgba(255, 255, 255, 0.8)"
              shimmerSize="0.1em"
              shimmerDuration="2s"
              borderRadius="0.375rem"
              background="rgb(186, 99, 70)"
            >
              {isThinking ? 'Thinking...' : 'Submit response'}
            </ShimmerButton>

            {error && (
              <div className={`mt-3 text-sm p-2 rounded ${isDark ? 'bg-red-900 text-red-200' : 'bg-red-100 text-red-800'}`}>
                {error}
              </div>
            )}
          </div>
        </div>

        <div ref={transcriptEndRef} />
      </div>
    </div>
  );
};

export default DesignThinkingClient;

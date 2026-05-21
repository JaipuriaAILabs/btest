'use client';

import { useState } from 'react';
import { ThemeProvider } from '@/utils/theme';
import { ShimmerButton } from '@/components/magicui/shimmer-button';
import { TextAnimate } from '@/components/magicui/text-animate';
import GameHeader from '@/components/ui/GameHeader';
import { useGameAuth } from '@/hooks/useGameAuth';
import { SignInPopup } from '@/components/auth/SignInPopup';
import { useAuth } from '@/contexts/AuthContext';
import { useGameSession } from '@/lib/gameSession';
import { updateUserStatsOnGameStart } from '@/lib/firestore';
import DesignThinkingClient from './client-page';
import type {
  DTConfig,
  DTSimulationType,
  DTContext,
  DTDifficulty,
  DTScenarioSeed,
  DTTurnPayload,
} from '@/lib/designThinking/composer';

interface GenerateResponse {
  config: DTConfig;
  scenarioSeed: DTScenarioSeed;
  turn1: DTTurnPayload & { role?: string };
}

const SIM_TYPE_OPTIONS: { value: DTSimulationType; label: string; blurb: string }[] = [
  {
    value: 'structured_design_lab',
    label: 'Structured Design Lab',
    blurb: 'Same canonical case every run. Best for repeat practice and workshops.',
  },
  {
    value: 'dynamic_design_challenge',
    label: 'Dynamic Design Challenge',
    blurb: 'Fresh scenario generated every run. Tests transfer of skills.',
  },
  {
    value: 'live_design_project',
    label: 'Live Design Project',
    blurb: 'Evolving project that adapts to your decisions over time.',
  },
];

const CONTEXT_OPTIONS: { value: DTContext; label: string; blurb: string }[] = [
  { value: 'product', label: 'Product', blurb: 'Apps, platforms, devices, digital tools.' },
  { value: 'service', label: 'Service', blurb: 'Healthcare, banking, retail, hospitality, support.' },
];

const DIFFICULTY_OPTIONS: { value: DTDifficulty; label: string; blurb: string }[] = [
  { value: 'beginner', label: 'Beginner', blurb: 'Clearer problems, guided options, supportive tone.' },
  { value: 'intermediate', label: 'Intermediate', blurb: 'Partial ambiguity, fewer guides, deeper questions.' },
  { value: 'advanced', label: 'Advanced', blurb: 'High ambiguity, minimal guides, challenges your framing.' },
];

export default function DesignThinkingSimulationPage() {
  const [theme, setTheme] = useState<'light' | 'dark'>('dark');
  const [simulationType, setSimulationType] = useState<DTSimulationType>('dynamic_design_challenge');
  const [context, setContext] = useState<DTContext>('product');
  const [difficulty, setDifficulty] = useState<DTDifficulty>('intermediate');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [generated, setGenerated] = useState<GenerateResponse | null>(null);
  const [sessionStartTime, setSessionStartTime] = useState<Date | null>(null);
  const [sessionActive, setSessionActive] = useState(false);
  const [gameEnded, setGameEnded] = useState(false);

  const { startSession } = useGameSession();
  const { userData } = useAuth();
  const { checkAuthAndProceed, showSignInPopup, closeSignInPopup, onSignInSuccess } = useGameAuth();

  const toggleTheme = () => setTheme(theme === 'dark' ? 'light' : 'dark');

  const handleStart = () => {
    checkAuthAndProceed(generateSimulation, 'Design Thinking');
  };

  const generateSimulation = async () => {
    setIsLoading(true);
    setError(null);

    try {
      await startSession('design-thinking');
      if (userData?.uid) {
        await updateUserStatsOnGameStart(userData.uid, 'design-thinking');
      }
    } catch (sessionError) {
      console.error('Error starting DT session:', sessionError);
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 70000);

    try {
      const response = await fetch('/api/design-thinking-simulation/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ simulationType, context, difficulty }),
        signal: controller.signal,
      });
      clearTimeout(timeoutId);

      if (!response.ok) {
        const errorText = await response.text();
        let errorMessage = `Error: ${response.status} ${response.statusText}`;
        try {
          const errorData = JSON.parse(errorText);
          if (errorData.error) errorMessage = errorData.error;
        } catch {
          errorMessage = errorText || 'Failed to generate simulation';
        }
        throw new Error(errorMessage);
      }

      const data = (await response.json()) as GenerateResponse;
      setGenerated(data);
    } catch (err) {
      clearTimeout(timeoutId);
      if (err instanceof DOMException && err.name === 'AbortError') {
        setError('Request timed out. Please try again.');
      } else {
        setError(err instanceof Error ? err.message : 'An unknown error occurred');
      }
    } finally {
      setIsLoading(false);
    }
  };

  const handleStartNewCase = () => {
    setGenerated(null);
    setError(null);
    setSessionStartTime(null);
    setSessionActive(false);
    setGameEnded(false);
  };

  const handleSessionStart = (startTime: Date) => {
    setSessionStartTime(startTime);
    setSessionActive(true);
  };

  const handleSessionEnd = () => {
    setSessionActive(false);
    setGameEnded(true);
  };

  if (isLoading) {
    return (
      <ThemeProvider value={{ theme, toggleTheme }}>
        <GameHeader
          gameTitle="Design Thinking Simulation"
          showTimestamp={true}
          startTiming={false}
          gameEnded={gameEnded}
          sessionStartTime={sessionStartTime}
        />
        <div className={`flex min-h-screen items-center justify-center ${theme === 'dark' ? 'bg-gray-900' : 'bg-gray-100'}`}>
          <div className={`${theme === 'dark' ? 'bg-gray-800 text-white' : 'bg-white text-gray-800'} p-8 rounded-lg shadow-lg max-w-md w-full text-center`}>
            <TextAnimate className="text-2xl font-bold mb-4" animation="blurInUp" by="word" duration={0.3}>
              Generating your Design Thinking case
            </TextAnimate>
            <TextAnimate className={`${theme === 'dark' ? 'text-gray-300' : 'text-gray-600'} mb-6`} animation="slideUp" by="word" duration={0.2}>
              Please wait while the engine assembles a scenario for you...
            </TextAnimate>
            <div className="w-16 h-16 border-t-4 border-b-4 border-orange-500 rounded-full animate-spin mx-auto"></div>
          </div>
        </div>
      </ThemeProvider>
    );
  }

  if (error) {
    return (
      <ThemeProvider value={{ theme, toggleTheme }}>
        <GameHeader
          gameTitle="Design Thinking Simulation"
          showTimestamp={true}
          startTiming={false}
          gameEnded={gameEnded}
          sessionStartTime={sessionStartTime}
        />
        <div className={`min-h-screen ${theme === 'dark' ? 'bg-gray-900' : 'bg-gray-100'} flex items-center justify-center`}>
          <div className={`${theme === 'dark' ? 'bg-gray-800 text-white' : 'bg-white text-gray-800'} p-8 rounded-lg shadow-lg max-w-md w-full`}>
            <h2 className="text-2xl font-bold mb-4">Error</h2>
            <p className={`${theme === 'dark' ? 'text-gray-300' : 'text-gray-600'} mb-6`}>{error}</p>
            <div className="flex justify-end space-x-4">
              <ShimmerButton
                onClick={() => setError(null)}
                className={`px-4 py-2 ${theme === 'dark' ? 'text-white' : 'text-gray-700'}`}
                shimmerColor="rgba(255, 255, 255, 0.5)"
                shimmerSize="0.05em"
                shimmerDuration="2s"
                borderRadius="0.375rem"
                background={theme === 'dark' ? 'rgb(55, 65, 81)' : 'rgb(229, 231, 235)'}
              >
                Go Back
              </ShimmerButton>
              <ShimmerButton
                onClick={handleStart}
                className="px-4 py-2 text-white"
                shimmerColor="rgba(255, 255, 255, 0.8)"
                shimmerSize="0.1em"
                shimmerDuration="2s"
                borderRadius="0.375rem"
                background="rgb(217, 119, 87)"
              >
                Try Again
              </ShimmerButton>
            </div>
          </div>
        </div>
      </ThemeProvider>
    );
  }

  if (generated) {
    return (
      <ThemeProvider value={{ theme, toggleTheme }}>
        <GameHeader
          gameTitle="Design Thinking Simulation"
          showTimestamp={true}
          startTiming={sessionActive}
          gameEnded={gameEnded}
          sessionStartTime={sessionStartTime}
        />
        <DesignThinkingClient
          config={generated.config}
          scenarioSeed={generated.scenarioSeed}
          turn1={generated.turn1}
          onStartNewCase={handleStartNewCase}
          onSessionStart={handleSessionStart}
          onSessionEnd={handleSessionEnd}
        />
      </ThemeProvider>
    );
  }

  // Mode picker landing
  const cardBase = `cursor-pointer rounded-lg p-4 border transition hover:shadow-lg`;
  const cardSelected = theme === 'dark' ? 'bg-orange-900 border-orange-400' : 'bg-orange-100 border-orange-500';
  const cardIdle = theme === 'dark' ? 'bg-gray-800 border-gray-700 hover:border-orange-400' : 'bg-white border-gray-300 hover:border-orange-500';

  return (
    <ThemeProvider value={{ theme, toggleTheme }}>
      <GameHeader
        gameTitle="Design Thinking Simulation"
        showTimestamp={true}
        startTiming={false}
        gameEnded={gameEnded}
        sessionStartTime={sessionStartTime}
      />
      <div className={`flex h-screen ${theme === 'dark' ? 'bg-gray-900' : 'bg-gray-100'}`}>
        {/* Sidebar */}
        <div className={`w-64 ${theme === 'dark' ? 'bg-gray-800' : 'bg-gray-200'} flex flex-col p-4 border-r ${theme === 'dark' ? 'border-gray-700' : 'border-gray-300'}`}>
          <div className="mb-4 flex justify-center">
            <div className="w-24 h-24 relative">
              <img src="/img.png" alt="Logo" className="w-full h-full object-contain" />
            </div>
          </div>
          <ShimmerButton
            onClick={() => (window.location.href = '/')}
            className={`mb-4 w-full py-2 px-4 ${theme === 'dark' ? 'text-white' : 'text-gray-700'}`}
            shimmerColor="rgba(255, 255, 255, 0.5)"
            shimmerSize="0.05em"
            shimmerDuration="2s"
            borderRadius="0.375rem"
            background={theme === 'dark' ? 'rgb(55, 65, 81)' : 'rgb(229, 231, 235)'}
          >
            Home
          </ShimmerButton>
          <ShimmerButton
            onClick={toggleTheme}
            className={`mb-4 w-full py-2 px-4 ${theme === 'dark' ? 'text-white' : 'text-gray-700'}`}
            shimmerColor="rgba(255, 255, 255, 0.5)"
            shimmerSize="0.05em"
            shimmerDuration="2s"
            borderRadius="0.375rem"
            background={theme === 'dark' ? 'rgb(55, 65, 81)' : 'rgb(229, 231, 235)'}
          >
            {theme === 'dark' ? '☀️ Light Mode' : '🌙 Dark Mode'}
          </ShimmerButton>
        </div>

        {/* Main */}
        <div className="flex-1 overflow-auto">
          <div className="max-w-5xl mx-auto px-8 py-6">
            <div className={`${theme === 'dark' ? 'bg-gray-800' : 'bg-white'} p-6 rounded-lg shadow-lg mb-6`}>
              <h1 className={`text-2xl font-bold mb-2 ${theme === 'dark' ? 'text-white' : 'text-gray-800'}`}>
                Design Thinking Simulation
              </h1>
              <p className={`${theme === 'dark' ? 'text-gray-300' : 'text-gray-600'} text-sm mb-2`}>
                A 5–10 turn microsimulation that walks you through the six stages of Design Thinking — Empathy, Insight, Define, Ideate, Prototype, Test & Reflect. The case unfolds turn by turn based on how you think.
              </p>
              <p className={`${theme === 'dark' ? 'text-gray-400' : 'text-gray-500'} text-xs`}>
                Pick a simulation type, a context, and a difficulty to begin. You'll receive a structured evaluation at the end.
              </p>
            </div>

            {/* Simulation Type */}
            <section className="mb-6">
              <h2 className={`text-lg font-semibold mb-3 ${theme === 'dark' ? 'text-white' : 'text-gray-800'}`}>1. Simulation Type</h2>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {SIM_TYPE_OPTIONS.map((opt) => (
                  <div
                    key={opt.value}
                    onClick={() => setSimulationType(opt.value)}
                    className={`${cardBase} ${simulationType === opt.value ? cardSelected : cardIdle}`}
                  >
                    <h3 className={`font-bold text-sm mb-1 ${theme === 'dark' ? 'text-white' : 'text-gray-800'}`}>{opt.label}</h3>
                    <p className={`text-xs ${theme === 'dark' ? 'text-gray-300' : 'text-gray-600'}`}>{opt.blurb}</p>
                  </div>
                ))}
              </div>
            </section>

            {/* Context */}
            <section className="mb-6">
              <h2 className={`text-lg font-semibold mb-3 ${theme === 'dark' ? 'text-white' : 'text-gray-800'}`}>2. Context</h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {CONTEXT_OPTIONS.map((opt) => (
                  <div
                    key={opt.value}
                    onClick={() => setContext(opt.value)}
                    className={`${cardBase} ${context === opt.value ? cardSelected : cardIdle}`}
                  >
                    <h3 className={`font-bold text-sm mb-1 ${theme === 'dark' ? 'text-white' : 'text-gray-800'}`}>{opt.label}</h3>
                    <p className={`text-xs ${theme === 'dark' ? 'text-gray-300' : 'text-gray-600'}`}>{opt.blurb}</p>
                  </div>
                ))}
              </div>
            </section>

            {/* Difficulty */}
            <section className="mb-6">
              <h2 className={`text-lg font-semibold mb-3 ${theme === 'dark' ? 'text-white' : 'text-gray-800'}`}>3. Difficulty</h2>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {DIFFICULTY_OPTIONS.map((opt) => (
                  <div
                    key={opt.value}
                    onClick={() => setDifficulty(opt.value)}
                    className={`${cardBase} ${difficulty === opt.value ? cardSelected : cardIdle}`}
                  >
                    <h3 className={`font-bold text-sm mb-1 ${theme === 'dark' ? 'text-white' : 'text-gray-800'}`}>{opt.label}</h3>
                    <p className={`text-xs ${theme === 'dark' ? 'text-gray-300' : 'text-gray-600'}`}>{opt.blurb}</p>
                  </div>
                ))}
              </div>
            </section>

            <ShimmerButton
              onClick={handleStart}
              className="w-full py-3 text-white text-lg font-medium"
              shimmerColor="rgba(255, 255, 255, 0.8)"
              shimmerSize="0.1em"
              shimmerDuration="2s"
              borderRadius="0.5rem"
              background="rgb(217, 119, 87)"
            >
              Start Simulation
            </ShimmerButton>
          </div>
        </div>
      </div>

      <SignInPopup
        isOpen={showSignInPopup}
        onClose={closeSignInPopup}
        onSuccess={onSignInSuccess}
        gameName="Design Thinking"
      />
    </ThemeProvider>
  );
}

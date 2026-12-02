import './index.css';

import { navigateTo } from '@devvit/web/client';
import { context, requestExpandedMode } from '@devvit/web/client';
import { StrictMode, useEffect, useState } from 'react';
import type { TodayResponse } from '../shared/api';
import { createRoot } from 'react-dom/client';

const useToday = () => {
  const [today, setToday] = useState<TodayResponse | null>(null);
  useEffect(() => {
    fetch('/api/today')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: TodayResponse | null) => setToday(data))
      .catch((err) => console.error('Failed to load today', err));
  }, []);
  return today;
};

export const Splash = () => {
  const today = useToday();
  return (
    <div className="flex relative flex-col justify-center items-center min-h-screen gap-4 bg-white dark:bg-gray-900">
      <img
        className="object-contain w-1/2 max-w-[250px] mx-auto"
        src="/snoo.png"
        alt="Snoo"
      />
      <div className="flex flex-col items-center gap-2">
        <h1 className="text-2xl font-bold text-center text-gray-900 dark:text-white">
          {today ? `Fog Ride #${today.ride.day}` : 'Fog Ride'}
        </h1>
        <p className="text-base text-center text-gray-600 dark:text-gray-300">
          {today
            ? `${today.ride.route.en}, ${today.ride.fog.toLowerCase()}. ${today.ride.gates.length} signs to the finish at ${today.ride.finish.en}.`
            : 'Loading today’s ride…'}
        </p>
        <p className="text-sm text-center text-gray-500">
          Hi {context.username ?? 'rider'}. The real opening screen comes in step 6.
        </p>
      </div>
      <div className="flex items-center justify-center mt-5">
        <button
          className="flex items-center justify-center bg-[#d93900] dark:bg-orange-600 text-white w-auto h-10 rounded-full cursor-pointer transition-colors px-4 hover:bg-[#c23300] dark:hover:bg-orange-700"
          onClick={(e) => requestExpandedMode(e.nativeEvent, 'game')}
        >
          Tap to Start
        </button>
      </div>
      <footer className="absolute bottom-4 left-1/2 -translate-x-1/2 flex gap-3 text-[0.8em] text-gray-600 dark:text-gray-400">
        <button
          className="cursor-pointer hover:text-gray-900 dark:hover:text-white transition-colors"
          onClick={() => navigateTo('https://developers.reddit.com/docs')}
        >
          Docs
        </button>
        <span className="text-gray-300 dark:text-gray-600">|</span>
        <button
          className="cursor-pointer hover:text-gray-900 dark:hover:text-white transition-colors"
          onClick={() => navigateTo('https://www.reddit.com/r/Devvit')}
        >
          r/Devvit
        </button>
        <span className="text-gray-300 dark:text-gray-600">|</span>
        <button
          className="cursor-pointer hover:text-gray-900 dark:hover:text-white transition-colors"
          onClick={() => navigateTo('https://discord.com/invite/R7yu2wh9Qz')}
        >
          Discord
        </button>
      </footer>
    </div>
  );
};

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Splash />
  </StrictMode>
);

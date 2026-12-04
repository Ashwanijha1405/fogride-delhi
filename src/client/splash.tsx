import './index.css';
import './ride.css';
import './landing.css';
import '@fontsource/overpass/800.css';
import '@fontsource/overpass/900.css';
import '@fontsource/mukta/400.css';
import '@fontsource/mukta/600.css';

import { requestExpandedMode } from '@devvit/web/client';
import { StrictMode, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { TodayResponse } from '../shared/api';
import { saveMode, savedMode, type Mode } from './mode';
import { leagueFor, leagueLabel } from '../shared/league';
import { Skyline } from './scene/skyline';

// the night post shows the night city, the morning post the dawn
const useToday = (setMode: (m: Mode) => void) => {
  const [today, setToday] = useState<TodayResponse | null>(null);
  useEffect(() => {
    fetch('/api/today')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: TodayResponse | null) => {
        setToday(data);
        if (data) setMode(data.ride.slot === 'night' ? 'night' : 'dawn');
      })
      .catch((err: unknown) => console.error('Failed to load today', err));
  }, [setMode]);
  return today;
};

const ridersLine = (t: TodayResponse) => {
  const n = t.board.total;
  if (t.mine) return `You rode it in ${(t.mine.ms / 1000).toFixed(1)} s. ${n === 1 ? 'Only you so far.' : `${n} riders so far.`}`;
  if (n === 0) return 'Nobody is out yet. Be the first ghost in the fog.';
  return `${n} ${n === 1 ? 'Redditor is' : 'Redditors are'} already out in the fog.`;
};

export const Splash = () => {
  const [mode, setMode] = useState<Mode>(savedMode);
  const today = useToday(setMode);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const skyRef = useRef<Skyline | null>(null);
  const ghosts = today ? Math.min(2, today.board.total) : 2;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const sky = new Skyline(canvas, savedMode(), ghosts);
    skyRef.current = sky;
    return () => sky.dispose();
  }, [ghosts]);

  useEffect(() => {
    skyRef.current?.setMode(mode);
  }, [mode]);

  const flip = () => {
    const next: Mode = mode === 'dawn' ? 'night' : 'dawn';
    saveMode(next);
    setMode(next);
  };

  const streak = today?.streak ?? 0;
  const points = today?.league ?? 0;
  const league = leagueFor(points);
  return (
    <div className={`land grain ${mode}`}>
      <canvas ref={canvasRef} aria-hidden="true" />
      <div className="vignette" />
      <button
        type="button"
        className="land-mode"
        onClick={flip}
        aria-label={mode === 'dawn' ? 'Switch to night ride' : 'Switch to morning ride'}
      >
        {mode === 'dawn' ? '☾' : '☀'}
      </button>
      <div className="land-ui">
        <h1 className="land-title">
          <span className="hi">धुंध सवारी</span>
          <span className="en">FOG RIDE</span>
        </h1>
        <div className="land-bottom">
          <p className="land-day">
            {today ? (
              <>
                <b>
                  Day {today.ride.day} {today.ride.slot === 'night' ? 'night ride' : 'morning ride'}
                </b>{' '}
                on {today.ride.route.en}. {ridersLine(today)}
              </>
            ) : (
              'Checking the fog…'
            )}
          </p>
          {today && (
            <div className="fr-meter land-meter">
              <span>
                {today.ride.twist ? <b className="land-twist">{today.ride.twist.name} · </b> : null}
                r/{today.community.subreddit} cleared <b>{Math.round(today.community.cleared * 100)}%</b> of the
                fog
              </span>
              <span className="fr-meter-bar">
                <i style={{ width: `${Math.max(2, Math.round(today.community.cleared * 100))}%` }} />
              </span>
            </div>
          )}
          {(streak > 0 || points > 0) && (
            <div className="land-streak">
              <span>
                {league.icon} {leagueLabel(league)}
              </span>
              {streak > 0 && (
                <>
                  <span className="fr-lanes">
                    {Array.from({ length: 7 }, (_, i) => (
                      <i key={i} className={i < Math.min(streak, 7) ? 'right' : ''} />
                    ))}
                  </span>
                  <span>{streak}-day streak</span>
                </>
              )}
            </div>
          )}
          <button type="button" className="fr-btn" onClick={(e) => requestExpandedMode(e.nativeEvent, 'game')}>
            {today?.mine ? 'See the board' : 'Start ride'}
          </button>
        </div>
      </div>
    </div>
  );
};

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Splash />
  </StrictMode>
);

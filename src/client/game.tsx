import './index.css';
import './ride.css';
import '@fontsource/overpass/600.css';
import '@fontsource/overpass/800.css';
import '@fontsource/overpass/900.css';
import '@fontsource/mukta/400.css';
import '@fontsource/mukta/600.css';

import { StrictMode, useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { FogRoad } from './scene/road';
import { createRoot } from 'react-dom/client';
import type { TodayResponse } from '../shared/api';
import { GATE_COUNT, type Ride } from '../shared/ride';
import {
  GATE_TIME_MS,
  SPEED,
  finalTimeMs,
  rideReducer,
  rightCount,
  startRide,
  type RideAction,
  type RideState,
} from '../shared/rideState';

const seconds = (ms: number) => (ms / 1000).toFixed(1);
const clock = (ms: number) => {
  const s = Math.max(0, ms) / 1000;
  return `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`;
};

const Lanes = ({ results, current }: { results: RideState['results']; current: number }) => (
  <span className="fr-lanes" aria-label={`Sign ${Math.min(current + 1, GATE_COUNT)} of ${GATE_COUNT}`}>
    {Array.from({ length: GATE_COUNT }, (_, i) => (
      <i key={i} className={results[i] ?? (i === current ? 'now' : '')} />
    ))}
  </span>
);

const FLASH_TEXT: Record<'right' | 'wrong' | 'miss', string> = {
  right: `+${SPEED.right} km/h`,
  wrong: `${SPEED.wrong} km/h`,
  miss: 'Missed the sign',
};

const Riding = ({ ride, state, dispatch }: { ride: Ride; state: RideState; dispatch: (a: RideAction) => void }) => {
  const gate = ride.gates[state.gate];
  const recent = state.last && state.now - state.last.at < 700 ? state.last.kind : null;

  const press = useCallback(
    (key: string) => {
      const now = performance.now();
      if (key === 'clear') dispatch({ type: 'clear' });
      else if (key === 'skip') dispatch({ type: 'skip', now });
      else dispatch({ type: 'digit', digit: key, now });
    },
    [dispatch]
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (/^\d$/.test(e.key)) press(e.key);
      else if (e.key === 'Backspace' || e.key === 'Delete') press('clear');
      else if (e.key === 'Escape') press('skip');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [press]);

  if (!gate) return null;
  return (
    <>
      <div className="fr-hud">
        <Lanes results={state.results} current={state.gate} />
        <span className="fr-clock">{clock(state.now - state.startedAt)}</span>
      </div>
      <p className="fr-sr" aria-live="polite">
        {gate.text} = {state.typed}
      </p>
      <div className="fr-speed">
        <b>{state.speed}</b>
        <small>KM/H</small>
      </div>
      {recent && <div className={`fr-flash ${recent}`}>{FLASH_TEXT[recent]}</div>}
      <div className="fr-pad">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
          <button key={d} type="button" className="fr-key" onPointerDown={() => press(d)}>
            {d}
          </button>
        ))}
        <button type="button" className="fr-key fn" onPointerDown={() => press('clear')}>Clear</button>
        <button type="button" className="fr-key" onPointerDown={() => press('0')}>0</button>
        <button type="button" className="fr-key fn" onPointerDown={() => press('skip')}>Skip</button>
      </div>
    </>
  );
};

const Start = ({ ride, onStart }: { ride: Ride; onStart: () => void }) => (
  <div className="fr-panel">
    <p className="fr-dim">Fog Ride #{ride.day}</p>
    <h1>{ride.route.en}</h1>
    <p>
      {ride.fog} today. {GATE_COUNT} signs to {ride.finish.en}. Type each answer before the sign reaches you. Right answers
      speed you up and clear the fog.
    </p>
    <button type="button" className="fr-btn" onClick={onStart}>Start ride</button>
  </div>
);

const Finish = ({ ride, state, onAgain }: { ride: Ride; state: RideState; onAgain: () => void }) => (
  <div className="fr-panel">
    <p className="fr-dim">Fog Ride #{ride.day} · {ride.route.en}</p>
    <div className="fr-result">
      <div>
        <b>{seconds(finalTimeMs(state))}s</b>
        <Lanes results={state.results} current={-1} />
        <span>
          {rightCount(state)} of {GATE_COUNT} signs, {state.wrongs} wrong {state.wrongs === 1 ? 'try' : 'tries'}
        </span>
      </div>
    </div>
    <p className="fr-dim">Scores, the leaderboard and ghost riders arrive in step 5.</p>
    <button type="button" className="fr-btn quiet" onClick={onAgain}>Ride again</button>
  </div>
);

const App = () => {
  const [ride, setRide] = useState<Ride | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [runKey, setRunKey] = useState(0);

  useEffect(() => {
    fetch('/api/today')
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .then((data: TodayResponse) => setRide(data.ride))
      .catch((err: unknown) => setError(err instanceof Error ? err.message : 'Unknown error'));
  }, []);

  return (
    <div className="fr">
      {error && (
        <div className="fr-panel">
          <p>Today's ride didn't load ({error}). Close and reopen the post to try again.</p>
        </div>
      )}
      {!error && !ride && (
        <div className="fr-panel">
          <p className="fr-dim">Loading today's ride…</p>
        </div>
      )}
      {ride && runKey === 0 && <Start ride={ride} onStart={() => setRunKey(1)} />}
      {ride && runKey > 0 && <RideSession key={runKey} ride={ride} onAgain={() => setRunKey((k) => k + 1)} />}
    </div>
  );
};

// Mounted the moment the rider taps Start, so the clock starts then.
const RideSession = ({ ride, onAgain }: { ride: Ride; onAgain: () => void }) => {
  const [state, dispatch] = useReducer(rideReducer, ride, (r) => startRide(r, performance.now()));

  useEffect(() => {
    if (state.phase !== 'riding') return;
    const id = window.setInterval(() => dispatch({ type: 'tick', now: performance.now() }), 100);
    return () => window.clearInterval(id);
  }, [state.phase]);

  return (
    <>
      <RoadView ride={ride} state={state} />
      {state.phase === 'done' ? (
        <Finish ride={ride} state={state} onAgain={onAgain} />
      ) : (
        <Riding ride={ride} state={state} dispatch={dispatch} />
      )}
    </>
  );
};

const FOG_SCALE = [0.75, 0.75, 0.9, 1, 1.12, 1.25];

// Bridges React state into the three.js scene.
const RoadView = ({ ride, state }: { ride: Ride; state: RideState }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const roadRef = useRef<FogRoad | null>(null);
  const shownGate = useRef(0);
  const shownWrongAt = useRef(0);
  const [fontsReady, setFontsReady] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const road = new FogRoad(canvas);
    roadRef.current = road;
    void Promise.all([
      document.fonts.load('900 196px Overpass'),
      document.fonts.load('800 50px Overpass'),
      document.fonts.load('600 62px Mukta', 'इंडिया'),
    ]).finally(() => setFontsReady(true));
    return () => {
      road.dispose();
      roadRef.current = null;
    };
  }, []);

  useEffect(() => {
    const road = roadRef.current;
    if (!road) return;
    if (state.gate !== shownGate.current) {
      const passed = ride.gates[shownGate.current];
      if (passed) road.passSign({ gate: passed, typed: '', result: state.results[shownGate.current] === 'right' ? 'right' : null });
      shownGate.current = state.gate;
    }
    const gate = ride.gates[state.gate];
    if (gate) road.setSign({ gate, typed: state.typed, result: null });
  }, [ride, state.gate, state.typed, state.results, fontsReady]);

  useEffect(() => {
    const road = roadRef.current;
    if (!road || !state.last || state.last.kind !== 'wrong' || state.last.at === shownWrongAt.current) return;
    shownWrongAt.current = state.last.at;
    road.shake();
  }, [state.last]);

  useEffect(() => {
    roadRef.current?.setSpeed(state.speed, SPEED.min, SPEED.max, FOG_SCALE[ride.difficulty] ?? 1);
  }, [state.speed, ride.difficulty]);

  useEffect(() => {
    roadRef.current?.setApproach(state.phase === 'done' ? 0 : (state.now - state.gateStartedAt) / GATE_TIME_MS);
  }, [state.now, state.gateStartedAt, state.phase]);

  return <canvas ref={canvasRef} className="fr-canvas" aria-hidden="true" />;
};

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);

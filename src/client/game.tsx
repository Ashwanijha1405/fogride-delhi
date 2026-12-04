import './index.css';
import './ride.css';
import './landing.css';
import '@fontsource/overpass/600.css';
import '@fontsource/overpass/800.css';
import '@fontsource/overpass/900.css';
import '@fontsource/mukta/400.css';
import '@fontsource/mukta/600.css';

import { StrictMode, createContext, useCallback, useContext, useEffect, useReducer, useRef, useState } from 'react';
import { FogRoad } from './scene/road';
import { markSeen, seenTutorial } from './seen';
import { sound } from './sound';
import { Tutorial } from './tutorial';
import { saveMode, savedMode, type Mode } from './mode';
import { createRoot } from 'react-dom/client';
import { ghostProgress, racePosition, riderProgress, type Ghost } from '../shared/ghosts';
import type { Board, Community, ScoreRequest, ScoreResponse, ShareResponse, Standing, StartResponse, TodayResponse } from '../shared/api';
import { leagueFor, leagueIndex, leagueLabel, leagueProgress, type RidePoints } from '../shared/league';
import { GATE_COUNT, type Ride, type TwistId } from '../shared/ride';
import {
  GATE_TIME_MS,
  SPEED,
  actionFor,
  finalTimeMs,
  goldenHit,
  rideReducer,
  rightCount,
  startRide,
  type InputLog,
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

const flashText = (kind: 'right' | 'wrong' | 'miss', s: RideState) => {
  if (kind === 'right' && s.goldenGate !== null && s.gate - 1 === s.goldenGate) return 'Golden sign · −3 s';
  if (kind === 'wrong' && s.wrongPenaltyMs > 1000) return 'Auto cut in · +2 s';
  return FLASH_TEXT[kind];
};

// First ride only: one short hint at a time, at the moment it matters.
const coachText = (s: RideState): string | null => {
  if (s.last?.kind === 'wrong' && s.wrongs === 1 && s.now - s.last.at < 2600)
    return `Wrong try: +${s.wrongPenaltyMs / 1000} s. Keep typing`;
  if (s.last?.kind === 'miss' && s.now - s.last.at < 2600) return 'Missed: +3 s. Skip if you are stuck';
  if (s.gate === 0) return s.typed ? 'Right answers speed you up' : 'Type the answer on the keypad';
  if (s.gate === 1 || s.gate === 2) return 'Pale riders are today’s Redditors. Pass them';
  if (s.gate === 3 && s.now - s.gateStartedAt < 2500) return 'Warm-up done. Signs get harder now';
  return null;
};

const slotName = (ride: Ride) => (ride.slot === 'night' ? 'Night ride' : 'Morning ride');
const modeFor = (ride: Ride): Mode => (ride.slot === 'night' ? 'night' : 'dawn');

type Field = Pick<TodayResponse, 'ghosts' | 'field' | 'fieldTotal' | 'community'>;
type Mark = { kind: 'passed' | 'lost'; at: number };
type Race = { ahead: (boolean | null)[]; marks: (Mark | null)[]; delta: { text: string; up: boolean; at: number } | null };

const ghostName = (g: Ghost) => (g.pace ? 'Pace bike' : `u/${g.name}`);
const MARK_MS = 2500;
const DELTA_MS = 1800;

// Who is ahead of whom, with a little hysteresis so a ghost riding level with
// you doesn't flicker between passed and lost.
const stepRace = (r: Race, leads: number[], ghosts: Ghost[], now: number): Race => {
  const ahead = leads.map((lead, i) => (lead > 0.06 ? true : lead < -0.06 ? false : (r.ahead[i] ?? null)));
  const passed: string[] = [];
  const lost: string[] = [];
  const marks = ahead.map((a, i) => {
    const was = r.ahead[i];
    const g = ghosts[i];
    if (g && was === true && a === false) {
      passed.push(ghostName(g));
      return { kind: 'passed' as const, at: now };
    }
    if (g && was === false && a === true) {
      lost.push(ghostName(g));
      return { kind: 'lost' as const, at: now };
    }
    const m = r.marks[i];
    return m && now - m.at < MARK_MS ? m : null;
  });
  let delta = r.delta && now - r.delta.at < DELTA_MS ? r.delta : null;
  if (passed.length) delta = { text: passed.length === 1 ? `Passed ${passed[0]}` : `Passed ${passed.length} riders`, up: true, at: now };
  else if (lost.length) delta = { text: lost.length === 1 ? `${lost[0]} passed you` : `${lost.length} riders passed you`, up: false, at: now };
  const same = delta === r.delta && marks.every((m, i) => m === r.marks[i]) && ahead.every((a, i) => a === r.ahead[i]);
  return same ? r : { ahead, marks, delta };
};

const leadsAt = (ghosts: Ghost[], state: RideState) => {
  const me = riderProgress(state);
  return ghosts.map((g) => ghostProgress(g.splits, state.now) - me);
};

type Session = { ride: RideState; race: Race };
const NO_RACE: Race = { ahead: [], marks: [], delta: null };

// The ride reducer plus the race against the ghosts, stepped on every action.
const sessionReducer = (ghosts: Ghost[]) => (s: Session, a: RideAction): Session => {
  const ride = rideReducer(s.ride, a);
  if (ride === s.ride) return s;
  return { ride, race: stepRace(s.race, leadsAt(ghosts, ride), ghosts, ride.now) };
};

const Riding = ({
  state,
  input,
  pos,
  race,
  coach,
}: {
  state: RideState;
  input: (key: string) => void;
  pos: { place: number; of: number };
  race: Race;
  coach: boolean;
}) => {
  const gate = state.answers[state.gate] !== undefined;
  const recent = state.last && state.now - state.last.at < 700 ? state.last.kind : null;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (/^\d$/.test(e.key)) input(e.key);
      else if (e.key === 'Backspace' || e.key === 'Delete') input('c');
      else if (e.key === 'Escape') input('s');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [input]);

  if (!gate) return null;
  return (
    <>
      <div className="fr-hud">
        <Lanes results={state.results} current={state.gate} />
        <span className="fr-clock">{clock(state.now - state.startedAt)}</span>
      </div>
      <SignReader state={state} />
      {pos.of > 1 && (
        <div className="fr-pos" aria-label={`Position ${pos.place} of ${pos.of}`}>
          <b>{ordinal(pos.place)}</b>
          <small>of {pos.of}</small>
        </div>
      )}
      {race.delta && state.now - race.delta.at < DELTA_MS && (
        <div className={`fr-delta ${race.delta.up ? 'up' : 'down'}`} role="status">
          {race.delta.text}
        </div>
      )}
      <div className="fr-speed">
        <b>{state.speed}</b>
        <small>KM/H</small>
      </div>
      {recent && <div className={`fr-flash ${recent}`}>{flashText(recent, state)}</div>}
      {coach && coachText(state) && (
        <div className="fr-coach" role="status" key={coachText(state)}>
          {coachText(state)}
        </div>
      )}
      <div className={`fr-pad${coach && state.gate === 0 && !state.typed ? ' coach' : ''}`}>
        {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
          <button key={d} type="button" className="fr-key" onPointerDown={() => input(d)}>
            {d}
          </button>
        ))}
        <button type="button" className="fr-key fn" onPointerDown={() => input('c')}>Clear</button>
        <button type="button" className="fr-key" onPointerDown={() => input('0')}>0</button>
        <button type="button" className="fr-key fn" onPointerDown={() => input('s')}>Skip</button>
      </div>
    </>
  );
};

// Screen readers hear the current sign; the 3D canvas is hidden from them.
const SignReader = ({ state }: { state: RideState }) => {
  const ride = useRideContext();
  const gate = ride.gates[state.gate];
  return gate ? (
    <p className="fr-sr" aria-live="polite">
      {gate.text} = {state.typed}
    </p>
  ) : null;
};

const ordinal = (n: number) => {
  const tail = n % 100 >= 11 && n % 100 <= 13 ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th');
  return `${n}${tail}`;
};

const BoardList = ({ board }: { board: Board }) => {
  if (board.total === 0) return null;
  const shown = board.top.slice(0, 5);
  const meOutside = board.me && !shown.some((r) => r.rank === board.me?.rank);
  const row = (r: Standing) => {
    const me = board.me?.name === r.name;
    return (
      <div key={r.rank} className={`fr-row${me ? ' me' : ''}`}>
        <span>{r.rank}</span>
        <span>
          <i className="fr-lg" title={leagueLabel(leagueFor(r.pts))}>{leagueFor(r.pts).icon}</i>
          {me ? 'You' : `u/${r.name}`}
        </span>
        <span className="t">{seconds(r.ms)} s</span>
      </div>
    );
  };
  return (
    <div className="fr-board">
      <div className="fr-board-head">
        <span>This ride's riders</span>
        <b>{board.me ? `You're ${ordinal(board.me.rank)} of ${board.total}` : `${board.total} ranked`}</b>
      </div>
      {shown.map(row)}
      {meOutside && board.me && (
        <>
          {board.me.rank > 6 && <div className="fr-row gap"><span /><span>⋯</span><span /></div>}
          {row(board.me)}
        </>
      )}
    </div>
  );
};

const Streak = ({ days }: { days: number }) =>
  days > 0 ? <span className="fr-streak">🔥 {days}-day streak</span> : null;

// Your league, points and the bar to the next one. On the finish card it also
// shows what this ride earned and any promotion.
const LeagueCard = ({
  points,
  streak,
  earned,
  before,
}: {
  points: number;
  streak: number;
  earned?: RidePoints | undefined;
  before?: number | undefined;
}) => {
  const league = leagueFor(points);
  const { next, progress, toGo } = leagueProgress(points);
  const promoted = before !== undefined && leagueIndex(points) > leagueIndex(before);
  return (
    <div className={`fr-league${promoted ? ' up' : ''}`}>
      {promoted && <p className="fr-promo">Promoted to {league.icon} {leagueLabel(league)}!</p>}
      <div className="fr-league-head">
        <b>
          <span aria-hidden="true">{league.icon}</span> {leagueLabel(league)}
        </b>
        <Streak days={streak} />
      </div>
      <div className="fr-league-bar" aria-hidden="true">
        <i style={{ width: `${Math.round(progress * 100)}%` }} />
      </div>
      <small>
        {earned
          ? `+${earned.total} league pts: ${earned.accuracy} for answers, ${earned.place} for your place, ${earned.streak} for your streak. `
          : ''}
        {next ? `${toGo} pts to ${next.icon} ${leagueLabel(next)}` : `${points} pts · the top league`}
      </small>
    </div>
  );
};

const TWIST_ICON: Record<TwistId, string> = { 'rush-hour': '🛺', 'toll-plaza': '🚧', 'golden-sign': '🪙', kohra: '🌫️' };

const TwistCard = ({ ride }: { ride: Ride }) =>
  ride.twist ? (
    <div className="fr-twist">
      <span className="ic" aria-hidden="true">{TWIST_ICON[ride.twist.id]}</span>
      <b>
        {ride.twist.name}
        <span lang="hi">{ride.twist.hi}</span>
      </b>
      <small>{ride.twist.blurb}</small>
    </div>
  ) : null;

const rivalOf = (ghosts: Ghost[]) => ghosts.find((g) => g.rival) ?? null;

const RivalGoal = ({ ghosts }: { ghosts: Ghost[] }) => {
  const rival = rivalOf(ghosts);
  if (!rival?.ms) return null;
  return (
    <p className="fr-goal">
      <span>Your rival</span>
      <b>
        Beat {ghostName(rival)} · {seconds(rival.ms)} s
      </b>
    </p>
  );
};

export const CommunityMeter = ({ c, gained = 0 }: { c: Community; gained?: number }) => {
  const pct = Math.round(c.cleared * 100);
  const where = c.subreddit ? `r/${c.subreddit}` : 'This subreddit';
  return (
    <div className="fr-meter">
      <span>
        {where} has cleared <b>{pct}%</b> of today's kohra{gained > 0 ? ` (you cleared ${gained} signs)` : ''}
      </span>
      <span className="fr-meter-bar" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
        <i style={{ width: `${Math.max(2, pct)}%` }} />
      </span>
      <small>
        {c.yesterday > 0
          ? `Yesterday's riders cleared ${Math.round(c.yesterday * 100)}%, so today's fog is thinner.`
          : 'Every right answer in a ranked ride thins tomorrow’s fog for everyone.'}
      </small>
    </div>
  );
};

const Start = ({ today, onStart, onHowTo }: { today: TodayResponse; onStart: () => void; onHowTo: () => void }) => {
  const { ride, attempt, mine } = today;
  return (
    <div className="fr-panel">
      <p className="fr-dim">Fog Ride #{ride.day} · {slotName(ride)}</p>
      <h1>{ride.route.en}</h1>
      {mine ? (
        <>
          <div className="fr-result">
            <div>
              <b>{seconds(mine.ms)}s</b>
              <Lanes results={mine.results} current={-1} />
              <span className="fr-score">Your ranked ride is done. A new road comes out at 6 AM and 6 PM.</span>
            </div>
          </div>
          <BoardList board={today.board} />
        </>
      ) : (
        <p>
          {ride.fog} today. {GATE_COUNT} signs to {ride.finish.en}. Type each answer before the sign reaches you.
        </p>
      )}
      <TwistCard ride={ride} />
      {!mine && <RivalGoal ghosts={today.ghosts} />}
      <CommunityMeter c={today.community} />
      {attempt === 'open' && <p className="fr-dim">Your first ride on this road counts for the leaderboard. A new road every 12 hours.</p>}
      {attempt === 'used' && !mine && <p className="fr-dim">Your ranked ride on this road was started but not finished. Practice rides don't count.</p>}
      {attempt === 'none' && <p className="fr-dim">Log in to Reddit to get on the leaderboard. You can still ride.</p>}
      {attempt !== 'none' && <LeagueCard points={today.league} streak={today.streak} />}
      <button type="button" className={`fr-btn${attempt === 'open' ? '' : ' quiet'}`} onClick={onStart}>
        {attempt === 'open' ? 'Start ranked ride' : 'Practice ride'}
      </button>
      <button type="button" className="fr-link" onClick={onHowTo}>
        How to ride
      </button>
    </div>
  );
};

// Subscribes the rider to the subreddit so tomorrow's ride shows up in their feed. Only on tap.
const JoinButton = ({ subreddit }: { subreddit: string }) => {
  const [state, setState] = useState<'idle' | 'sending' | 'done' | 'failed'>('idle');
  const join = () => {
    setState('sending');
    getJson<{ ok: boolean }>('/api/subscribe', { method: 'POST' })
      .then((r) => setState(r.ok ? 'done' : 'failed'))
      .catch(() => setState('failed'));
  };
  if (state === 'done') return <p className="fr-note">Joined r/{subreddit}. Tomorrow's road will be in your feed.</p>;
  // a new road every morning: give the rider a reason to come back
  return (
    <>
      <button type="button" className="fr-btn quiet" onClick={join} disabled={state === 'sending'}>
        🔔 Join r/{subreddit}
      </button>
      {state === 'failed' && <p className="fr-note">Couldn't join right now.</p>}
    </>
  );
};

// Posts the rider's result as a comment from their account. Only on tap.
const ShareButton = () => {
  const [state, setState] = useState<'idle' | 'sending' | 'done' | string>('idle');
  const share = () => {
    setState('sending');
    getJson<ShareResponse>('/api/share', { method: 'POST' })
      .then((r) => setState(r.ok ? 'done' : (r.reason ?? 'failed')))
      .catch(() => setState("couldn't reach Reddit"));
  };
  if (state === 'done') return <p className="fr-note">Shared in the comments ✓</p>;
  return (
    <>
      <button type="button" className="fr-btn" onClick={share} disabled={state === 'sending'}>
        {state === 'sending' ? 'Sharing…' : 'Share in comments'}
      </button>
      {state !== 'idle' && state !== 'sending' && <p className="fr-note">Not shared: {state}.</p>}
    </>
  );
};

type Submit = { status: 'practice' } | { status: 'sending' } | { status: 'done'; res: ScoreResponse } | { status: 'failed' };

const Finish = ({
  state,
  submit,
  onAgain,
  ghosts,
}: {
  state: RideState;
  submit: Submit;
  onAgain: () => void;
  ghosts: Ghost[];
}) => {
  const ride = useRideContext();
  const rival = rivalOf(ghosts);
  const res = submit.status === 'done' ? submit.res : null;
  const ms = res?.ranked ? res.mine.ms : finalTimeMs(state);
  return (
    <div className="fr-panel fr-finish">
      <p className="fr-dim">Fog Ride #{ride.day} · {slotName(ride)} · {ride.route.en}</p>
      <div className="fr-result">
        <div>
          <b>{seconds(ms)}s</b>
          <Lanes results={state.results} current={-1} />
          <span className="fr-score">
            {rightCount(state)} of {GATE_COUNT} signs, {state.wrongs} wrong {state.wrongs === 1 ? 'try' : 'tries'}
          </span>
        </div>
      </div>
      {goldenHit(state) && <p className="fr-rival won">🪙 Golden sign: 3 s off your time</p>}
      {rival?.ms !== undefined &&
        (() => {
          const diff = (rival.ms - finalTimeMs(state)) / 1000;
          return diff > 0 ? (
            <p className="fr-rival won">You beat your rival {ghostName(rival)} by {diff.toFixed(1)} s</p>
          ) : (
            <p className="fr-rival lost">
              {ghostName(rival)} was {Math.max(0.1, -diff).toFixed(1)} s faster. Next ride.
            </p>
          );
        })()}
      {submit.status === 'sending' && <p className="fr-note">Checking your ride…</p>}
      {submit.status === 'failed' && <p className="fr-note">Couldn't reach the server, so this ride wasn't ranked.</p>}
      {submit.status === 'practice' && <p className="fr-note">Practice ride, not ranked.</p>}
      {res && !res.ranked && <p className="fr-note">Not ranked: {res.reason}.</p>}
      {res && <BoardList board={res.board} />}
      {res?.ranked && <CommunityMeter c={res.community} gained={res.mine.right} />}
      {res?.ranked && (
        <LeagueCard points={res.league.after} before={res.league.before} earned={res.league.earned} streak={res.streak} />
      )}
      {res?.ranked && <ShareButton />}
      {res?.ranked && res.community.subreddit && <JoinButton subreddit={res.community.subreddit} />}
      <button type="button" className={res?.ranked ? 'fr-link' : 'fr-btn quiet'} onClick={onAgain}>
        Practice ride
      </button>
    </div>
  );
};

const RideContext = createContext<Ride | null>(null);
const useRideContext = () => {
  const ride = useContext(RideContext);
  if (!ride) throw new Error('RideContext missing');
  return ride;
};

const getJson = async <T,>(url: string, init?: RequestInit): Promise<T> => {
  const res = await fetch(url, init);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as T;
};

const SoundToggle = () => {
  const [on, setOn] = useState(sound.on);
  const flip = () => {
    sound.unlock();
    sound.setOn(!on);
    setOn(!on);
  };
  return (
    <button type="button" className="land-mode fr-sound" onClick={flip} aria-label={on ? 'Mute sound' : 'Turn sound on'} aria-pressed={!on}>
      {on ? '🔊' : '🔇'}
    </button>
  );
};

const App = () => {
  const [today, setToday] = useState<TodayResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [runKey, setRunKey] = useState(0);
  const [mode, setMode] = useState<Mode>(savedMode);
  const flipMode = () => {
    const next: Mode = mode === 'dawn' ? 'night' : 'dawn';
    saveMode(next);
    setMode(next);
  };
  const [ranked, setRanked] = useState<Promise<boolean>>(() => Promise.resolve(false));
  // The How to ride cards, opened from the link on the Start screen.
  const [tut, setTut] = useState<'again' | null>(null);
  const [coach, setCoach] = useState(false);

  // The first touch anywhere starts the bike idling: browsers allow sound only after a tap.
  useEffect(() => {
    const wake = () => {
      sound.unlock();
      sound.engineOn();
    };
    window.addEventListener('pointerdown', wake, { once: true });
    window.addEventListener('keydown', wake, { once: true });
    return () => {
      window.removeEventListener('pointerdown', wake);
      window.removeEventListener('keydown', wake);
    };
  }, []);

  useEffect(() => {
    getJson<TodayResponse>('/api/today')
      .then((t) => {
        setToday(t);
        // the night ride is ridden at night and the morning ride at dawn; the toggle still overrides
        setMode(modeFor(t.ride));
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : 'Unknown error'));
  }, []);

  const start = () => {
    sound.unlock();
    // a new rider goes straight in, with hints on the road instead of cards up front
    if (runKey === 0 && !seenTutorial()) {
      markSeen();
      setCoach(true);
    }
    if (today?.attempt === 'open') {
      setRanked(
        getJson<StartResponse>('/api/start', { method: 'POST' })
          .then((r) => r.ranked)
          .catch(() => false)
      );
      setToday({ ...today, attempt: 'used' });
    } else {
      setRanked(Promise.resolve(false));
    }
    setRunKey((k) => k + 1);
  };

  const onScored = (res: ScoreResponse) =>
    setToday((t) => (t ? { ...t, board: res.board, ...(res.ranked ? { mine: res.mine, streak: res.streak, league: res.league.after } : {}) } : t));

  return (
    <div className={`fr grain ${mode}`}>
      <div className="vignette" />
      {error && (
        <div className="fr-panel">
          <p>This ride didn't load ({error}). Close and reopen the post to try again.</p>
        </div>
      )}
      {!error && !today && (
        <div className="fr-panel">
          <p className="fr-dim">Loading the ride…</p>
        </div>
      )}
      {today && (
        <RideContext.Provider value={today.ride}>
          {runKey === 0 && (
            <>
              <IdleRoad fogScale={fogScaleFor(today.ride, today.community)} mode={mode} />
              <button
                type="button"
                className="land-mode"
                onClick={flipMode}
                aria-label={mode === 'dawn' ? 'Switch to night ride' : 'Switch to morning ride'}
              >
                {mode === 'dawn' ? '☾' : '☀'}
              </button>
              <SoundToggle />
              {tut === null && <Start today={today} onStart={start} onHowTo={() => setTut('again')} />}
              {tut === 'again' && <Tutorial cta="Got it" onDone={() => setTut(null)} />}
            </>
          )}
          {runKey > 0 && (
            <RideSession key={runKey} mode={mode} field={today} ranked={ranked} onScored={onScored} onAgain={start} coach={coach && runKey === 1} />
          )}
        </RideContext.Provider>
      )}
    </div>
  );
};

// Mounted the moment the rider taps Start, so the clock starts then. Times are
// whole ms since Start, the same numbers the server replays.
const RideSession = ({
  mode,
  field,
  ranked,
  onScored,
  onAgain,
  coach,
}: {
  coach: boolean;
  mode: Mode;
  field: Field;
  ranked: Promise<boolean>;
  onScored: (res: ScoreResponse) => void;
  onAgain: () => void;
}) => {
  const ride = useRideContext();
  const [t0] = useState(() => performance.now());
  const log = useRef<InputLog>([]);
  const [reducer] = useState(() => sessionReducer(field.ghosts));
  const [session, dispatch] = useReducer(reducer, ride, (r) => ({ ride: startRide(r, 0), race: NO_RACE }));
  const state = session.ride;
  const race = session.race;
  const [submit, setSubmit] = useState<Submit>({ status: 'sending' });

  const input = useCallback(
    (key: string) => {
      const entry: [number, string] = [Math.round(performance.now() - t0), key];
      log.current.push(entry);
      dispatch(actionFor(entry));
    },
    [t0]
  );

  useEffect(() => {
    if (state.phase !== 'riding') return;
    const id = window.setInterval(() => dispatch({ type: 'tick', now: Math.round(performance.now() - t0) }), 100);
    return () => window.clearInterval(id);
  }, [state.phase, t0]);

  const leads = leadsAt(field.ghosts, state);
  const pos = racePosition(riderProgress(state), field.field, field.fieldTotal, state.now);

  const done = state.phase === 'done';

  // Sound follows the ride: engine with speed, a cue for every result and overtake.
  useEffect(() => {
    sound.startRide(SPEED.start);
    return () => sound.endRide();
  }, []);
  useEffect(() => sound.speed(state.speed), [state.speed]);
  const lastAt = state.last?.at;
  useEffect(() => {
    const kind = state.last?.kind;
    if (kind) sound.answered(kind === 'right');
    if (kind === 'right') {
      if (state.goldenGate !== null && state.gate - 1 === state.goldenGate) sound.golden();
      else sound.right();
    } else if (kind === 'wrong') sound.wrong();
    else if (kind === 'miss') sound.miss();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per result
  }, [lastAt]);
  const passAt = race.delta?.up ? race.delta.at : null;
  useEffect(() => {
    if (passAt !== null) sound.whoosh();
  }, [passAt]);
  useEffect(() => {
    if (!done) return;
    sound.finish();
    sound.endRide();
  }, [done]);

  useEffect(() => {
    if (!done) return;
    let live = true;
    void (async () => {
      if (!(await ranked)) {
        if (live) setSubmit({ status: 'practice' });
        return;
      }
      try {
        const body: ScoreRequest = { log: log.current };
        const res = await getJson<ScoreResponse>('/api/score', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        });
        onScored(res);
        if (live) setSubmit({ status: 'done', res });
      } catch {
        if (live) setSubmit({ status: 'failed' });
      }
    })();
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- submit exactly once, when the ride ends
  }, [done]);

  return (
    <>
      <RoadView mode={mode} fogScale={fogScaleFor(ride, field.community)} ride={ride} state={state} ghosts={field.ghosts} leads={leads} marks={race.marks} />
      {done ? (
        <Finish state={state} submit={submit} onAgain={onAgain} ghosts={field.ghosts} />
      ) : (
        <Riding state={state} input={input} pos={pos} race={race} coach={coach} />
      )}
    </>
  );
};

// The road behind the start screen: no sign yet, cruising in the fog.
const IdleRoad = ({ fogScale, mode }: { fogScale: number; mode: Mode }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const roadRef = useRef<FogRoad | null>(null);
  useEffect(() => {
    roadRef.current?.setMode(mode);
  }, [mode]);
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let road: FogRoad;
    try {
      road = new FogRoad(canvas, savedMode());
    } catch (err) {
      console.error('3D road failed to start', err);
      return;
    }
    roadRef.current = road;
    road.setSign(null);
    road.setSpeed(SPEED.start, SPEED.min, SPEED.max, fogScale);
    return () => {
      road.dispose();
      roadRef.current = null;
    };
  }, [fogScale]);
  return <canvas ref={canvasRef} className="fr-canvas" aria-hidden="true" />;
};

const FOG_SCALE = [0.75, 0.75, 0.9, 1, 1.12, 1.25];

// The day's fog: harder days are thicker, Kohra Sunday thicker still, and
// whatever the subreddit cleared yesterday thins it by up to 30%.
const fogScaleFor = (ride: Ride, c: Community) =>
  (FOG_SCALE[ride.difficulty] ?? 1) * (ride.twist?.id === 'kohra' ? 1.1 : 1) * (1 - 0.3 * c.yesterday);

// Bridges React state into the three.js scene.
const RoadView = ({
  mode,
  fogScale,
  ride,
  state,
  ghosts,
  leads,
  marks,
}: {
  mode: Mode;
  fogScale: number;
  ride: Ride;
  state: RideState;
  ghosts: Ghost[];
  leads: number[];
  marks: (Mark | null)[];
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const roadRef = useRef<FogRoad | null>(null);
  const shownGate = useRef(0);
  const shownWrongAt = useRef(0);
  const [fontsReady, setFontsReady] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let road: FogRoad;
    try {
      road = new FogRoad(canvas, savedMode());
    } catch (err) {
      console.error('3D road failed to start', err); // the ride still works without it
      return;
    }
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
    roadRef.current?.setGhosts(
      ghosts.map(ghostName),
      ghosts.findIndex((g) => g.rival)
    );
  }, [ghosts]);

  useEffect(() => {
    roadRef.current?.setMode(mode);
  }, [mode]);

  const finished = state.phase === 'done';
  useEffect(() => {
    if (finished) roadRef.current?.dawnBreak();
  }, [finished]);

  useEffect(() => {
    roadRef.current?.setGhostLeads(
      leads,
      marks.map((m) => m?.kind ?? null)
    );
  }, [leads, marks]);

  useEffect(() => {
    const road = roadRef.current;
    if (!road) return;
    if (state.gate !== shownGate.current) {
      const passed = ride.gates[shownGate.current];
      if (passed) {
        road.passSign({
          gate: passed,
          typed: '',
          result: state.results[shownGate.current] === 'right' ? 'right' : null,
          golden: passed.index === state.goldenGate,
        });
      }
      shownGate.current = state.gate;
    }
    const gate = ride.gates[state.gate];
    road.setSign(gate ? { gate, typed: state.typed, result: null, golden: gate.index === state.goldenGate } : null);
  }, [ride, state.gate, state.typed, state.results, state.goldenGate, fontsReady]);

  useEffect(() => {
    const road = roadRef.current;
    if (!road || !state.last || state.last.kind !== 'wrong' || state.last.at === shownWrongAt.current) return;
    shownWrongAt.current = state.last.at;
    road.shake();
  }, [state.last]);

  useEffect(() => {
    roadRef.current?.setSpeed(state.speed, SPEED.min, SPEED.max, fogScale);
  }, [state.speed, fogScale]);

  useEffect(() => {
    const p = (state.now - state.gateStartedAt) / GATE_TIME_MS;
    // Kohra Sunday: the sign stays lost in the fog for the first third of its time
    const shown = ride.twist?.lateSigns ? Math.max(0, (p - 0.3) / 0.7) : p;
    roadRef.current?.setApproach(state.phase === 'done' ? 0 : shown);
  }, [state.now, state.gateStartedAt, state.phase, ride.twist?.lateSigns]);

  return <canvas ref={canvasRef} className="fr-canvas" aria-hidden="true" />;
};

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);

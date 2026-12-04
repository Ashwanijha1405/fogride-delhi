# Fog Ride · धुंध सवारी

A mental-math bike ride through Delhi's winter fog, built on Reddit's Devvit Web.

Two rides a day are posted automatically: the morning ride at 00:30 UTC (6:00 AM IST) and the night ride at 12:30 UTC (6:00 PM IST). Each post is one road with 15 green highway signs. Each sign holds a sum: type the answer before the sign reaches you. The road's other riders appear as ghost riders replaying their real runs, and every right answer helps the subreddit clear the fog. Ranked rides earn league points for accuracy, place and streak, from 🔰 Novice L-Plate up to 👑 Extreme Pro Legend.

## How it works

- `src/shared/ride.ts`: seeded ride generator (same ride id, same ride for everyone; `2026-12-04` is the morning ride, `2026-12-04-night` the night ride), weekday twists, warm-up signs.
- `src/shared/rideState.ts`, `src/shared/check.ts`: ride logic shared by client and server. The server replays the player's key log to check every ranked score.
- `src/shared/ghosts.ts`: ghost replay, race position, rival choice.
- `src/shared/league.ts`: leagues and league points per ride.
- `src/server`: Hono routes (`/api/today`, `/api/start`, `/api/score`, `/api/share`, `/api/subscribe`), Redis storage, the morning and night post scheduler.
- `src/client/splash.tsx`: the inline feed card. `src/client/game.tsx`: the expanded game. `src/client/scene/`: three.js road and canvas skyline. `src/client/sound.ts`: recorded engine and pass-by clips through Web Audio, with a synth fallback.

## Commands

- `npm run dev`: playtest on r/fogride_delhi_dev
- `npm run test:unit`: unit tests
- `npm run test:types`, `npm run lint`: checks
- `npm run login`: log the Devvit CLI in

## Credits

Engine and pass-by sounds: "350cc bike firing" and "bike passing by" by freesound_community, from Pixabay (Pixabay Content License).
Riding sound: "NS200 bike driving" field recording by SoundQue, from Pixabay (Pixabay Content License).

The ride starts on the Royal Enfield; after two right answers it settles into the NS200 riding note, and a slowdown brings the Enfield back for at least 2 s until the next right answer (`src/client/engineVoice.ts`).

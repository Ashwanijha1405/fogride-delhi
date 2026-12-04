# Fog Ride · धुंध सवारी

A daily mental-math bike ride through Delhi's winter fog, built on Reddit's Devvit Web.

Each day's post is one road with 15 green highway signs. Each sign holds a sum: type the answer before the sign reaches you. Today's other riders appear as ghost riders replaying their real runs, and every right answer helps the subreddit clear the fog.

## How it works

- `src/shared/ride.ts`: seeded daily ride generator (same date, same ride for everyone), weekday twists, warm-up signs.
- `src/shared/rideState.ts`, `src/shared/check.ts`: ride logic shared by client and server. The server replays the player's key log to check every ranked score.
- `src/shared/ghosts.ts`: ghost replay, race position, rival choice.
- `src/server`: Hono routes (`/api/today`, `/api/start`, `/api/score`, `/api/share`, `/api/subscribe`), Redis storage, the daily post scheduler.
- `src/client/splash.tsx`: the inline feed card. `src/client/game.tsx`: the expanded game. `src/client/scene/`: three.js road and canvas skyline. `src/client/sound.ts`: Web Audio synth.

## Commands

- `npm run dev`: playtest on r/fogride_delhi_dev
- `npm run test:unit`: unit tests
- `npm run test:types`, `npm run lint`: checks
- `npm run login`: log the Devvit CLI in

## Credits

Engine and pass-by sounds: "350cc bike firing" and "bike passing by" by freesound_community, from Pixabay (Pixabay Content License).

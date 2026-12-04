import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LEAGUES, leagueFor, leagueIndex, leagueProgress, ridePoints } from './league.ts';

test('leagues climb from Novice to Extreme Pro', () => {
  assert.equal(LEAGUES[0]!.name, 'Novice');
  assert.equal(LEAGUES.at(-1)!.name, 'Extreme Pro');
  for (let i = 1; i < LEAGUES.length; i++) assert.ok(LEAGUES[i]!.min > LEAGUES[i - 1]!.min);
});

test('a rider sits in the highest league they have the points for', () => {
  assert.equal(leagueFor(0).name, 'Novice');
  assert.equal(leagueFor(99).name, 'Novice');
  assert.equal(leagueFor(100).name, 'Sum Rider');
  assert.equal(leagueFor(1_000_000).name, 'Extreme Pro');
  assert.equal(leagueIndex(4000), LEAGUES.length - 1);
});

test('progress shows how far to the next league', () => {
  assert.deepEqual(leagueProgress(50), { next: LEAGUES[1], progress: 0.5, toGo: 50 });
  assert.equal(leagueProgress(5000).next, null);
  assert.equal(leagueProgress(5000).progress, 1);
});

test('winning, accuracy and streak all earn points', () => {
  const base = { right: 15, rank: 1, field: 20, streak: 1 };
  const win = ridePoints(base);
  assert.equal(win.total, 30 + 20 + 2);
  assert.ok(ridePoints({ ...base, rank: 15 }).total < win.total);
  assert.ok(ridePoints({ ...base, right: 8 }).total < win.total);
  assert.ok(ridePoints({ ...base, streak: 7 }).total > win.total);
  assert.equal(ridePoints({ ...base, streak: 30 }).streak, 14);
});

test('placing needs a field of five before it pays a podium bonus', () => {
  assert.equal(ridePoints({ right: 10, rank: 1, field: 1, streak: 0 }).place, 5);
  assert.equal(ridePoints({ right: 10, rank: 1, field: 5, streak: 0 }).place, 20);
});

test('a steady daily winner reaches Extreme Pro in about six weeks of both rides', () => {
  const perRide = ridePoints({ right: 15, rank: 1, field: 30, streak: 7 }).total;
  const rides = Math.ceil(4000 / perRide);
  assert.ok(rides / 2 >= 30 && rides / 2 <= 50, `days ${rides / 2}`);
});

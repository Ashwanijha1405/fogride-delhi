import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateRide } from './ride.ts';
import { ghostProgress, paceBike, pickRival, racePosition, spreadPick } from './ghosts.ts';

test('a ghost moves smoothly between its splits and keeps riding after the finish', () => {
  const splits = [1000, 3000, 4000];
  assert.equal(ghostProgress(splits, 0), 0);
  assert.equal(ghostProgress(splits, 500), 0.5);
  assert.equal(ghostProgress(splits, 2000), 1.5);
  assert.equal(ghostProgress(splits, 4000), 3);
  assert.equal(ghostProgress(splits, 6000), 4);
});

test('the pace bike is slower on hard days', () => {
  const monday = paceBike(generateRide('2026-12-07'));
  const sunday = paceBike(generateRide('2026-12-06'));
  assert.equal(monday.splits.length, 15);
  assert.ok(sunday.splits[14]! > monday.splits[14]!);
});

test('spreadPick takes runs from across the board', () => {
  assert.deepEqual(spreadPick([1, 2], 3), [1, 2]);
  assert.deepEqual(spreadPick([...Array(10).keys()], 3), [2, 5, 8]);
});

test('race position counts riders ahead and scales a sampled field', () => {
  const field = [[1000], [2000], [3000], [4000]];
  assert.deepEqual(racePosition(0.6, field, 4, 1000), { place: 2, of: 5 });
  assert.deepEqual(racePosition(0.6, field, 40, 1000), { place: 11, of: 41 });
});

test('the rival is the slowest rider still faster than you', () => {
  const board = [{ name: 'a', ms: 30000 }, { name: 'b', ms: 40000 }, { name: 'c', ms: 50000 }, { name: 'd', ms: 60000 }];
  assert.equal(pickRival(board, 45000), 1); // b: 40 s beats your 45 s
  assert.equal(pickRival(board, 20000), 0); // faster than everyone: chase the leader
  assert.equal(pickRival(board, null), 1); // first day: the middle of the pack
  assert.equal(pickRival([], 45000), -1);
});

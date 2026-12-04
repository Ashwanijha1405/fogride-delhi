import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EngineVoice } from './engineVoice.ts';

test('the ride starts on the Enfield and cruises on the NS200 after two right answers', () => {
  const v = new EngineVoice();
  assert.equal(v.right(1), null);
  assert.equal(v.voice, 'enfield');
  assert.equal(v.right(2), 2);
  assert.equal(v.voice, 'ns200');
});

test('a slowdown brings the Enfield back for at least 2 s, then the next right answer returns to the NS200', () => {
  const v = new EngineVoice();
  v.right(1);
  v.right(2);
  assert.equal(v.drop(5), true);
  assert.equal(v.voice, 'enfield');
  assert.equal(v.right(5.5), 7); // waits out the 2 s
  assert.equal(v.voice, 'ns200');
  v.drop(10);
  assert.equal(v.right(13), 13);
});

test('wrong answers in a row keep the Enfield', () => {
  const v = new EngineVoice();
  v.right(1);
  v.right(2);
  v.drop(3);
  assert.equal(v.drop(4), false);
  assert.equal(v.voice, 'enfield');
});

test('a slowdown before cruising still needs two right answers in total', () => {
  const v = new EngineVoice();
  v.drop(1);
  assert.equal(v.right(2), null);
  assert.equal(v.right(5), 5);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { getMascotMoodLabel, resolveMascotMood } from './mascotMood';

test('resolveMascotMood prioritizes celebration over running and break states', () => {
  assert.equal(
    resolveMascotMood({ isRunning: true, isBreak: false, celebrationRemainingSec: 1.2 }),
    'celebrating'
  );
  assert.equal(
    resolveMascotMood({ isRunning: false, isBreak: false, celebrationRemainingSec: 0.4 }),
    'celebrating'
  );
});

test('resolveMascotMood distinguishes idle, focused, and resting accurately', () => {
  assert.equal(
    resolveMascotMood({ isRunning: false, isBreak: false, celebrationRemainingSec: 0 }),
    'idle'
  );
  assert.equal(
    resolveMascotMood({ isRunning: true, isBreak: false, celebrationRemainingSec: 0 }),
    'focused'
  );
  assert.equal(
    resolveMascotMood({ isRunning: true, isBreak: true, celebrationRemainingSec: 0 }),
    'resting'
  );
});

test('getMascotMoodLabel returns concise human-readable Turkish labels', () => {
  assert.equal(getMascotMoodLabel('celebrating'), 'Harika gidiyorsun!');
  assert.equal(getMascotMoodLabel('focused'), 'Odakta seninle');
  assert.equal(getMascotMoodLabel('resting'), 'Mola zamanı');
  assert.equal(getMascotMoodLabel('idle'), 'Çalışmaya hazır');
});

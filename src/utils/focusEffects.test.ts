import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FOCUS_EFFECT_SPECS,
  FocusEffectKind,
  getFocusEffectSpec,
  shouldTriggerCelebrationMood,
} from './focusEffects';
import { FOCUS_SOUND_PROFILES, playFocusSound } from './focusSound';

const ALL_EFFECTS: FocusEffectKind[] = [
  'start',
  'pause',
  'resume',
  'lap',
  'finish',
  'complete',
  'reset',
  'break',
  'owl_tap',
  'clock_tap',
];

test('every focus effect kind has both a visual choreography spec and a procedural sound profile', () => {
  for (const kind of ALL_EFFECTS) {
    const spec = getFocusEffectSpec(kind);
    const sound = FOCUS_SOUND_PROFILES[kind];

    assert.ok(spec, `missing visual spec for ${kind}`);
    assert.ok(spec.durationSec > 0.5, `duration too short for ${kind}`);
    assert.ok(spec.reactionLabel.length > 0, `missing Turkish label for ${kind}`);
    assert.ok(sound, `missing sound profile for ${kind}`);
    assert.ok(sound.tones.length > 0, `expected synthesized tones for ${kind}`);
  }
});

test('finish, complete, and owl_tap trigger celebratory mood and rich sparkle bursts', () => {
  assert.equal(shouldTriggerCelebrationMood('finish'), true);
  assert.equal(shouldTriggerCelebrationMood('complete'), true);
  assert.equal(shouldTriggerCelebrationMood('owl_tap'), true);
  assert.equal(shouldTriggerCelebrationMood('pause'), false);
  assert.equal(shouldTriggerCelebrationMood('reset'), false);

  assert.ok(FOCUS_EFFECT_SPECS.finish.sparkleCount >= 20);
  assert.ok(FOCUS_EFFECT_SPECS.complete.sparkleCount >= 20);
  assert.equal(FOCUS_EFFECT_SPECS.owl_tap.owlAction, 'hoot');
  assert.equal(FOCUS_EFFECT_SPECS.lap.pusherPunch > 0, true);
  assert.equal(FOCUS_EFFECT_SPECS.clock_tap.ringPulse, true);
});

test('playFocusSound respects enabled=false and safely no-ops outside browser audio contexts', () => {
  assert.equal(playFocusSound('start', false), false);
  assert.equal(playFocusSound('owl_tap', true), false); // Node has no window.AudioContext
});

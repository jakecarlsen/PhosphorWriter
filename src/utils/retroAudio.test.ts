import test from 'node:test';
import assert from 'node:assert/strict';
import { getKeyclickKind, getKeyclickParams } from './retroAudio';

test('getKeyclickKind classifies printable characters, space, enter, and backspace', () => {
  const noMods = { ctrlKey: false, metaKey: false, altKey: false };
  assert.equal(getKeyclickKind('a', noMods), 'char');
  assert.equal(getKeyclickKind('Q', noMods), 'char');
  assert.equal(getKeyclickKind('.', noMods), 'char');
  assert.equal(getKeyclickKind(' ', noMods), 'space');
  assert.equal(getKeyclickKind('Enter', noMods), 'enter');
  assert.equal(getKeyclickKind('Backspace', noMods), 'backspace');
  assert.equal(getKeyclickKind('Delete', noMods), 'backspace');
});

test('getKeyclickKind ignores modifier shortcuts and navigation keys', () => {
  assert.equal(getKeyclickKind('s', { ctrlKey: true, metaKey: false, altKey: false }), null);
  assert.equal(getKeyclickKind('c', { ctrlKey: false, metaKey: true, altKey: false }), null);
  assert.equal(getKeyclickKind('a', { ctrlKey: false, metaKey: false, altKey: true }), null);
  assert.equal(getKeyclickKind('Shift', { ctrlKey: false, metaKey: false, altKey: false }), null);
  assert.equal(getKeyclickKind('ArrowDown', { ctrlKey: false, metaKey: false, altKey: false }), null);
  assert.equal(getKeyclickKind('Escape', { ctrlKey: false, metaKey: false, altKey: false }), null);
});

test('getKeyclickParams returns subtle low-fatigue acoustic profiles', () => {
  const enter = getKeyclickParams('enter');
  const char = getKeyclickParams('char');
  const space = getKeyclickParams('space');

  assert.ok(enter.bodyFreq < char.bodyFreq, 'Enter should have a deeper resonance than character keys');
  assert.ok(space.bodyFreq < char.bodyFreq, 'Space should have a deeper resonance than character keys');
  assert.ok(enter.gain > 0 && enter.gain <= 0.1, 'Keyclick gain must stay subtle');
  assert.ok(char.durationSec > 0 && char.durationSec <= 0.05, 'Keyclick envelope must stay crisp');
});

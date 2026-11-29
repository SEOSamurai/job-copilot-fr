import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateGate, CV_THRESHOLD, LETTRE_THRESHOLD } from '../worker/gate.mjs';

test('gate: score >= 3.5 → CV + lettre', () => {
  const g = evaluateGate(4.2);
  assert.equal(g.generateCv, true);
  assert.equal(g.generateLettre, true);
  assert.equal(g.offerForce, false);
});

test('gate: 3.0 <= score < 3.5 → CV seul', () => {
  const g = evaluateGate(3.2);
  assert.equal(g.generateCv, true);
  assert.equal(g.generateLettre, false);
  assert.match(g.message, /lettre non générée/i);
});

test('gate: score < 3.0 → aucun doc + propose forcer', () => {
  const g = evaluateGate(2.4);
  assert.equal(g.generateCv, false);
  assert.equal(g.generateLettre, false);
  assert.equal(g.offerForce, true);
  assert.match(g.message, /faible/i);
});

test('gate: bornes exactes', () => {
  assert.equal(evaluateGate(LETTRE_THRESHOLD).generateLettre, true);
  assert.equal(evaluateGate(CV_THRESHOLD).generateCv, true);
  assert.equal(evaluateGate(CV_THRESHOLD).generateLettre, false);
  assert.equal(evaluateGate(CV_THRESHOLD - 0.01).generateCv, false);
});

test('gate: force → génère les deux malgré score bas', () => {
  const g = evaluateGate(1.5, { force: true });
  assert.equal(g.generateCv, true);
  assert.equal(g.generateLettre, true);
  assert.match(g.message, /forcée/i);
});

test('gate: score illisible → rien + propose forcer', () => {
  const g = evaluateGate('n/a');
  assert.equal(g.generateCv, false);
  assert.equal(g.offerForce, true);
  assert.equal(g.score, null);
});

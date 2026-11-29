import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calibrerScores, MIN_ENVOYEES } from '../calibration.mjs';
import { computeMetrics } from '../metrics.mjs';

const lignes = (n, score, statut) => Array.from({ length: n }, () => ({ score: String(score), statut }));

test('pas assez de candidatures envoyées → pas-assez, avec ce qui manque', () => {
  const c = calibrerScores([...lignes(3, 4.5, 'entretien'), ...lignes(3, 3.2, 'refus')]);
  assert.equal(c.verdict, 'pas-assez');
  assert.match(c.message, new RegExp(`il en faut ${MIN_ENVOYEES}`));
});

test('un groupe trop petit → pas-assez, même avec assez de lignes au total', () => {
  const c = calibrerScores([...lignes(12, 4.5, 'refus'), ...lignes(1, 3.2, 'refus')]);
  assert.equal(c.verdict, 'pas-assez');
  assert.match(c.message, /de chaque côté/);
});

test('les offres bien notées décrochent plus d\'entretiens → predit', () => {
  const c = calibrerScores([
    ...lignes(3, 4.5, 'entretien'), ...lignes(3, 4.2, 'refus'),
    ...lignes(1, 3.6, 'entretien'), ...lignes(5, 3.4, 'postulée'),
  ]);
  assert.equal(c.verdict, 'predit');
  assert.equal(c.haut.tauxEntretien, 50);
  assert.equal(c.bas.tauxEntretien, 16.7);
});

test('l\'inverse → inverse, avec la piste de correction', () => {
  const c = calibrerScores([...lignes(6, 4.5, 'refus'), ...lignes(3, 3.2, 'entretien'), ...lignes(3, 3.1, 'refus')]);
  assert.equal(c.verdict, 'inverse');
  assert.match(c.message, /poids du scoring/);
});

test('aucun écart → neutre', () => {
  const c = calibrerScores([...lignes(3, 4.5, 'entretien'), ...lignes(3, 4.1, 'refus'), ...lignes(3, 3.2, 'offre'), ...lignes(3, 3.1, 'refus')]);
  assert.equal(c.verdict, 'neutre');
});

test('seules les candidatures envoyées et notées comptent', () => {
  const c = calibrerScores([
    ...lignes(5, 4.5, 'cv_généré'), // pas envoyées
    { score: '', statut: 'entretien' }, // pas de score
    { score: '4,5', statut: 'acceptée' }, // virgule décimale acceptée
  ]);
  assert.equal(c.envoyees, 1);
  assert.equal(c.tranches[0].entretiens, 1);
});

test('computeMetrics expose la calibration (dashboard /api/metrics)', () => {
  const m = computeMetrics(lignes(2, 4.5, 'entretien').map(r => ({ ...r, archetype: 'X' })));
  assert.equal(m.calibration.verdict, 'pas-assez');
  assert.equal(m.calibration.tranches.length, 4);
});

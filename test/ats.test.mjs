import { test } from 'node:test';
import assert from 'node:assert/strict';
import { atsCoverage } from '../worker/ats.mjs';

test('ats: couverture partielle covered/missing', () => {
  const r = atsCoverage(
    ['SEO', 'Google Analytics', 'Salesforce'],
    ['seo technique', 'google analytics 4', 'hubspot'],
  );
  assert.deepEqual(r.covered.sort(), ['Google Analytics', 'SEO']);
  assert.deepEqual(r.missing, ['Salesforce']);
  assert.equal(r.total, 3);
  assert.ok(Math.abs(r.ratio - 66.7) < 0.1);
});

test('ats: insensible casse + accents', () => {
  const r = atsCoverage(['Référencement'], ['referencement naturel']);
  assert.equal(r.covered.length, 1);
  assert.equal(r.missing.length, 0);
});

test('ats: aucun must-have → ratio 100', () => {
  const r = atsCoverage([], ['x']);
  assert.equal(r.total, 0);
  assert.equal(r.ratio, 100);
});

test('ats: anti-fabrication — un must-have absent reste manquant', () => {
  const r = atsCoverage(['Tableau', 'Power BI'], ['excel']);
  assert.deepEqual(r.missing.sort(), ['Power BI', 'Tableau']);
  assert.equal(r.covered.length, 0);
});

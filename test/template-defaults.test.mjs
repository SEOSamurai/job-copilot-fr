import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { withTemplateDefaults, DEFAULT_LABELS } from '../generate-pdf.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

test('cv: libellés FR par défaut', () => {
  const d = withTemplateDefaults('cv', { PRENOM: 'X' });
  assert.equal(d.LABEL_PROFIL, 'Profil');
  assert.equal(d.LABEL_EXPERIENCES, 'Expériences');
  assert.equal(d.PRENOM, 'X');
});

test('cv: libellés fournis (EN) écrasent les défauts', () => {
  const d = withTemplateDefaults('cv', { LABEL_PROFIL: 'Summary', LABEL_EXPERIENCES: 'Experience' });
  assert.equal(d.LABEL_PROFIL, 'Summary');
  assert.equal(d.LABEL_EXPERIENCES, 'Experience');
  assert.equal(d.LABEL_FORMATION, 'Formation'); // non fourni → défaut
});

test('lettre: rétro-compatibilité — LIEU_DATE et OBJET composés depuis les anciens champs', () => {
  const d = withTemplateDefaults('lettre', {
    VILLE: 'Toulouse', DATE: '26 juillet 2026', POSTE: 'AI Engineer', REFERENCE: 'REF-12',
  });
  assert.equal(d.LIEU_DATE, 'Toulouse, le 26 juillet 2026');
  assert.equal(d.OBJET, 'Candidature au poste de AI Engineer — REF-12');
  assert.equal(d.LABEL_OBJET, 'Objet :');
});

test('lettre: valeurs explicites (EN) respectées', () => {
  const d = withTemplateDefaults('lettre', {
    LIEU_DATE: 'Paris, July 26, 2026', OBJET: 'Application — AI Solutions Engineer', LABEL_OBJET: 'Subject:',
  });
  assert.equal(d.LIEU_DATE, 'Paris, July 26, 2026');
  assert.equal(d.LABEL_OBJET, 'Subject:');
});

test('lettre: champs manquants → chaînes vides, jamais "undefined"', () => {
  const d = withTemplateDefaults('lettre', {});
  assert.equal(d.LIEU_DATE, '');
  assert.equal(d.OBJET, '');
});

// Garde-fou : aucun placeholder {{LABEL_*}} / {{LIEU_DATE}} / {{OBJET}} des
// templates ne doit rester non substitué (sinon des accolades fuitent dans le PDF).
test('templates : tous les placeholders de libellé ont une valeur par défaut', async () => {
  for (const [type, file] of [['cv', 'cv-template.html'], ['lettre', 'lettre-template.html']]) {
    const html = await readFile(join(ROOT, 'templates', file), 'utf-8');
    const found = [...html.matchAll(/\{\{(LABEL_[A-Z_]+|LIEU_DATE|OBJET)\}\}/g)].map(m => m[1]);
    const filled = withTemplateDefaults(type, {});
    for (const key of found) {
      assert.ok(filled[key] !== undefined, `${file} : ${key} sans valeur par défaut`);
    }
  }
  // le pack de libellés couvre bien les 6 sections du CV
  assert.equal(Object.keys(DEFAULT_LABELS.cv).length, 6);
});

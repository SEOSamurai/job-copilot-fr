import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createTrackerWriter } from '../tracker-writer.mjs';
import { loadTracker, COLUMNS } from '../metrics.mjs';

let dir;
let file;
let writer;

before(async () => {
  dir = await mkdtemp(join(tmpdir(), 'jfa-trk-'));
  file = join(dir, 'tracker.tsv');
  writer = createTrackerWriter(file);
});

after(async () => {
  await rm(dir, { recursive: true, force: true }).catch(() => {});
});

test('append: remplit les 11 colonnes, valeurs manquantes vides', async () => {
  const row = await writer.appendTrackerRow({
    date: '2026-07-10', entreprise: 'Acme', poste: 'CDP Digital', statut: 'évaluée',
  });
  for (const c of COLUMNS) assert.ok(c in row);
  assert.equal(row.url, '');
  const rows = await loadTracker(file);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].entreprise, 'Acme');
});

test('append: statut invalide → throw', async () => {
  await assert.rejects(() => writer.appendTrackerRow({ entreprise: 'X', poste: 'Y', statut: 'bidon' }),
    /statut invalide/);
});

test('update: modifie une candidature existante', async () => {
  await writer.appendTrackerRow({ entreprise: 'Globex', poste: 'Growth', statut: 'évaluée' });
  const m = await writer.updateTrackerRow({ entreprise: 'globex', poste: 'growth', statut: 'postulée', notes: 'relancer' });
  assert.equal(m.statut, 'postulée');
  const rows = await loadTracker(file);
  const g = rows.find(r => r.entreprise === 'Globex');
  assert.equal(g.statut, 'postulée');
  assert.equal(g.notes, 'relancer');
});

test('update: candidature inconnue → throw', async () => {
  await assert.rejects(() => writer.updateTrackerRow({ entreprise: 'Nope', poste: 'Nada', statut: 'refus' }),
    /introuvable/);
});

test('concurrence: 8 appends simultanés → aucune ligne perdue', async () => {
  const d = await mkdtemp(join(tmpdir(), 'jfa-cc-'));
  const f = join(d, 'tracker.tsv');
  const w = createTrackerWriter(f);
  await Promise.all(
    Array.from({ length: 8 }, (_, i) =>
      w.appendTrackerRow({ date: '2026-07-10', entreprise: `E${i}`, poste: `P${i}`, statut: 'évaluée' })),
  );
  const rows = await loadTracker(f);
  assert.equal(rows.length, 8);
  const names = new Set(rows.map(r => r.entreprise));
  assert.equal(names.size, 8, 'chaque append doit survivre (pas de lost update)');
  await rm(d, { recursive: true, force: true }).catch(() => {});
});

test('lost-update: update concurrent de deux lignes → les deux persistent', async () => {
  const d = await mkdtemp(join(tmpdir(), 'jfa-lu-'));
  const f = join(d, 'tracker.tsv');
  const w = createTrackerWriter(f);
  await w.appendTrackerRow({ entreprise: 'A', poste: 'a', statut: 'évaluée' });
  await w.appendTrackerRow({ entreprise: 'B', poste: 'b', statut: 'évaluée' });
  await Promise.all([
    w.updateTrackerRow({ entreprise: 'A', poste: 'a', statut: 'postulée' }),
    w.updateTrackerRow({ entreprise: 'B', poste: 'b', notes: 'note B' }),
  ]);
  const rows = await loadTracker(f);
  assert.equal(rows.find(r => r.entreprise === 'A').statut, 'postulée');
  assert.equal(rows.find(r => r.entreprise === 'B').notes, 'note B');
  await rm(d, { recursive: true, force: true }).catch(() => {});
});

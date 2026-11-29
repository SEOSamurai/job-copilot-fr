// Profils d'exemple versionnés (T3 du plan open source).
//
// Les anciens tests « profils réels » lisaient `profils/<nom>` et SAUTAIENT en
// silence si le dossier manquait : en CI, ils passaient sans rien tester. Ces
// tests-ci lisent `examples/profils/`, versionné, et ÉCHOUENT si un fichier manque.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';
import { resolveProfile, listProfiles } from '../profiles.mjs';
import { resolveArchetypes } from '../scan.mjs';
import { checkFixtures } from '../worker/run-job.mjs';
import { COLUMNS, PIPELINE_COLUMNS, STATUTS } from '../metrics.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const EXAMPLES = join(ROOT, 'examples');
const EXPECTED = { alice: 'marketing', bruno: 'ia' };
const FILES = ['profile.yml', '_profil.md', 'cv.md', 'tracker.tsv', 'pipeline.tsv'];

// Retire seulement les fins de ligne finales : trimEnd() mangerait les tabulations
// d'une dernière ligne aux colonnes vides.
const rows = async f => (await readFile(f, 'utf-8')).replace(/\r\n/g, '\n').replace(/\n+$/, '').split('\n').map(l => l.split('\t'));

test('exemples : exactement alice et bruno, chacun avec tous ses fichiers', async () => {
  assert.deepEqual((await listProfiles(EXAMPLES)).map(p => p.slug), Object.keys(EXPECTED));
  for (const slug of Object.keys(EXPECTED)) {
    for (const f of FILES) assert.ok(existsSync(join(EXAMPLES, 'profils', slug, f)), `manquant : examples/profils/${slug}/${f}`);
    assert.deepEqual(checkFixtures(resolveProfile(slug, EXAMPLES)), { ok: true, missing: [] });
  }
});

test('exemples : domaine attendu, archétypes tous résolus', async () => {
  const arch = yaml.load(await readFile(join(ROOT, 'config', 'archetypes.yml'), 'utf-8'));
  for (const [slug, domaine] of Object.entries(EXPECTED)) {
    const yml = yaml.load(await readFile(resolveProfile(slug, EXAMPLES).profileYml, 'utf-8'));
    const r = resolveArchetypes(yml, arch);
    assert.equal(r.domaine, domaine, slug);
    assert.deepEqual(r.inconnus, [], `${slug} : libellés non mappés`);
    assert.ok(r.cles.length >= 3, `${slug} : au moins 3 archétypes résolus`);
  }
});

test('exemples : tracker et pipeline aux bons en-têtes, statuts valides', async () => {
  for (const slug of Object.keys(EXPECTED)) {
    const p = resolveProfile(slug, EXAMPLES);
    const [head, ...tracker] = await rows(p.trackerFile);
    assert.deepEqual(head, COLUMNS, `${slug} tracker`);
    assert.ok(tracker.length >= 5, `${slug} : tracker trop maigre pour une démo`);
    for (const r of tracker) {
      assert.equal(r.length, COLUMNS.length, `${slug} : ligne à ${r.length} colonnes`);
      assert.ok(STATUTS.includes(r[COLUMNS.indexOf('statut')]), `${slug} : statut ${r[COLUMNS.indexOf('statut')]}`);
    }
    const [phead, ...pipe] = await rows(p.pipelineFile);
    assert.deepEqual(phead, PIPELINE_COLUMNS, `${slug} pipeline`);
    // Vide exprès : la démo le remplit par le scan des offres d'exemple. Une ligne
    // pré-remplie pointerait vers une offre sans texte ni rejeu.
    assert.equal(pipe.length, 0, `${slug} : pipeline d'exemple à en-tête seul`);
  }
});

test('exemples : aucune donnée réelle possible (URL et adresses en example.com)', async () => {
  for (const slug of Object.keys(EXPECTED)) {
    for (const f of FILES) {
      const text = await readFile(join(EXAMPLES, 'profils', slug, f), 'utf-8');
      for (const url of text.match(/https?:\/\/[^\s)]+/g) ?? []) {
        assert.match(url, /^https:\/\/([a-z0-9-]+\.)*example\.com\//, `${slug}/${f} : ${url}`);
      }
      for (const mail of text.match(/[\w.+-]+@[\w.-]+/g) ?? []) {
        assert.match(mail, /@example\.com$/, `${slug}/${f} : ${mail}`);
      }
    }
  }
});

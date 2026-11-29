// Registre de providers découvert (D15 du plan open source, T0).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';
import { discoverProviders, providerIdFromFile } from '../scan.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

test('providerIdFromFile: tirets → underscores, extension retirée', () => {
  assert.equal(providerIdFromFile('indeed-fr.mjs'), 'indeed_fr');
  assert.equal(providerIdFromFile('wttj.mjs'), 'wttj');
});

test('registre réel : chaque provider déclare son id, aucun auxiliaire, chaque portail a son provider', async () => {
  const reg = discoverProviders(join(ROOT, 'providers'));
  assert.ok(!('_browser' in reg) && !('browser' in reg), 'les modules _*.mjs ne sont pas des sources');
  for (const [id, load] of Object.entries(reg)) {
    const mod = await load();
    assert.equal(mod.id, id);
  }
  const portals = yaml.load(await readFile(join(ROOT, 'config', 'portals.yml'), 'utf-8'));
  const sansProvider = Object.keys(portals.portals ?? portals).filter(k => !(k in reg));
  assert.deepEqual(sansProvider, [], `portails sans provider : ${sansProvider.join(', ')}`);
});

async function dirWith(files) {
  const dir = await mkdtemp(join(tmpdir(), 'jfa-prov-'));
  for (const [name, src] of Object.entries(files)) await writeFile(join(dir, name), src, 'utf-8');
  return dir;
}

test('découverte : auxiliaire ignoré, id vérifié au chargement, erreurs qui nomment le fichier', async () => {
  const dir = await dirWith({
    '_aide.mjs': 'export const x = 1;',
    'foo-bar.mjs': "export const id = 'foo_bar'; export async function scan() { return []; }",
    'mauvais-id.mjs': "export const id = 'autre'; export async function scan() { return []; }",
    'sans-scan.mjs': "export const id = 'sans_scan';",
    'casse.mjs': 'export const id = ;',
    'notes.txt': 'pas un module',
  });
  const reg = discoverProviders(dir);
  assert.deepEqual(Object.keys(reg).sort(), ['casse', 'foo_bar', 'mauvais_id', 'sans_scan']);
  assert.equal((await reg.foo_bar()).id, 'foo_bar');
  await assert.rejects(reg.mauvais_id(), /mauvais-id\.mjs : exporte id « autre », attendu « mauvais_id »/);
  await assert.rejects(reg.sans_scan(), /sans-scan\.mjs : export scan\(\) manquant/);
  await assert.rejects(reg.casse(), /casse\.mjs : import impossible/);
});

test('découverte : deux fichiers pour le même id → refus explicite', async () => {
  const dir = await dirWith({
    'indeed-fr.mjs': "export const id = 'indeed_fr'; export async function scan() { return []; }",
    'indeed_fr.mjs': "export const id = 'indeed_fr'; export async function scan() { return []; }",
  });
  assert.throws(() => discoverProviders(dir), /providers en conflit pour l'id « indeed_fr »/);
});

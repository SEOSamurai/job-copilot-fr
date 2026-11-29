// Démo hors ligne (T6 du plan open source).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, mkdir, cp, writeFile, readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { amorcer, envDemo, profilsReels } from '../scripts/demo.mjs';
import { createReplayRunJob, AUCUN_REJEU, BANDEAU_REJEU, offerFingerprint } from '../worker/replay.mjs';

const run = promisify(execFile);
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

async function racine() {
  const root = await mkdtemp(join(tmpdir(), 'jfa-demo-'));
  await cp(join(ROOT, 'examples', 'profils'), join(root, 'examples', 'profils'), { recursive: true });
  return root;
}

test('amorcer : copie les profils d\'exemple, n\'écrase jamais', async () => {
  const root = await racine();
  assert.deepEqual(await amorcer({ root }), ['profil d\'exemple « alice » copié', 'profil d\'exemple « bruno » copié']);
  const cv = join(root, 'profils', 'alice', 'cv.md');
  await writeFile(cv, '# modifié par la personne');
  assert.deepEqual(await amorcer({ root }), [], 'second lancement : rien à copier');
  assert.equal(await readFile(cv, 'utf-8'), '# modifié par la personne');
});

test('amorcer : un vrai profil présent → refus, rien touché', async () => {
  const root = await racine();
  await mkdir(join(root, 'profils', 'camille'), { recursive: true });
  await writeFile(join(root, 'profils', 'camille', 'cv.md'), '# vrai CV');
  assert.deepEqual(await profilsReels(root), ['camille']);
  await assert.rejects(amorcer({ root }), /refus : profils\/ contient de vrais profils \(camille\)/);
  assert.equal(existsSync(join(root, 'profils', 'alice')), false);
  assert.equal(await readFile(join(root, 'profils', 'camille', 'cv.md'), 'utf-8'), '# vrai CV');
});

test('amorcer --reset : efface seulement les données des profils d\'exemple', async () => {
  const root = await racine();
  await amorcer({ root });
  await mkdir(join(root, 'output', 'alice'), { recursive: true });
  await writeFile(join(root, 'output', 'alice', 'cv.pdf'), 'x');
  await writeFile(join(root, 'profils', 'alice', 'cv.md'), '# modifié');
  await amorcer({ root, reset: true });
  assert.equal(existsSync(join(root, 'output', 'alice', 'cv.pdf')), false);
  assert.match(await readFile(join(root, 'profils', 'alice', 'cv.md'), 'utf-8'), /Alice Martin/);
});

test('garde réseau : chaque process de la démo refuse tout fetch', async () => {
  const env = envDemo(ROOT, { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot });
  assert.equal(env.JFA_REPLAY, '1');
  assert.equal(env.JFA_OFFLINE, '1');
  assert.match(env.NODE_OPTIONS, /--import=file:.*offline-guard\.mjs/);
  const { stdout } = await run(process.execPath, ['-e', "fetch('https://example.com').then(() => console.log('SORTI'), e => console.log(e.message))"], { env });
  assert.match(stdout, /démo hors ligne : appel réseau refusé \(https:\/\/example\.com\)/);
});

test('rejeu en démo : vrai runJob avec le rejeu de l\'offre, bandeau affiché ; sinon refus clair', async () => {
  const offre = 'Chargée de contenus · Acme (Lyon)\n\nTexte';
  const rejeu = { schema: 1, offre_sha256: offerFingerprint(offre), tools_version: '0.4.0', model: 'm', date: '2026-11-20', steps: [], texte_assistant: '' };
  const appels = [];
  const runJob = async (args) => { appels.push(args); return { status: 'done' }; };
  const impl = createReplayRunJob({ rejeux: [rejeu], runJob });
  const events = [];

  assert.deepEqual(await impl({ offerText: 'autre offre', profile: 'alice' }), { status: 'error', message: AUCUN_REJEU, profile: 'alice' });
  assert.equal((await impl({ offerText: offre, resume: 'S1', profile: 'alice' })).status, 'error');
  assert.equal(appels.length, 0);

  const fini = await impl({ offerText: offre, profile: 'alice', onEvent: e => events.push(e) });
  assert.equal(fini.status, 'done');
  assert.ok(fini.message.includes(BANDEAU_REJEU), 'le bandeau reste dans le message final');
  assert.equal(appels.length, 1);
  assert.equal(typeof appels[0]._query, 'function', 'le modèle est remplacé par le rejeu');
  assert.deepEqual(events[0], { type: 'text', text: BANDEAU_REJEU });
});

test('npm run demo : posé dans package.json sans syntaxe VAR=1 (Windows)', async () => {
  const pkg = JSON.parse(await readFile(join(ROOT, 'package.json'), 'utf-8'));
  assert.equal(pkg.scripts.demo, 'node scripts/demo.mjs');
  for (const s of Object.values(pkg.scripts)) assert.doesNotMatch(s, /^[A-Z_]+=\S+ /);
  assert.ok(pathToFileURL(join(ROOT, 'scripts', 'offline-guard.mjs')));
});

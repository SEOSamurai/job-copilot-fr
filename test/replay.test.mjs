// Rejeu d'évaluation (T0 du plan open source) : le rejeu traverse runJob et
// exécute les outils jfa par le vrai protocole MCP, pas par un raccourci.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, readdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { runJob } from '../worker/run-job.mjs';
import { createReplayQuery, validateReplay, offerFingerprint, ReplayError } from '../worker/replay.mjs';

const OFFRE = 'Chargé·e de communication, Acme (Lyon). Missions : réseaux sociaux, newsletter.';
const TOOLS_VERSION = '0.5.0';

async function tempProject() {
  const dir = await mkdtemp(join(tmpdir(), 'jfa-replay-'));
  const pdir = join(dir, 'profils', 'alice');
  await mkdir(pdir, { recursive: true });
  await writeFile(join(pdir, 'profile.yml'), 'nom: Alice\ndomaine: marketing\n', 'utf-8');
  await writeFile(join(pdir, '_profil.md'), '# Alice\nChargée de communication, 3 ans.\n', 'utf-8');
  await writeFile(join(pdir, 'cv.md'), '# Alice Martin\nHausse de 40 % du trafic du site.\n', 'utf-8');
  return dir;
}

const replay = (steps, extra = {}) => ({
  schema: 1,
  offre_sha256: offerFingerprint(OFFRE),
  tools_version: TOOLS_VERSION,
  model: 'claude-test',
  date: '2026-11-18',
  steps,
  texte_assistant: 'Score 4,2/5 : CV et lettre générés.',
  ...extra,
});

const appendStep = {
  tool: 'mcp__jfa__append_candidature',
  input: { date: '2026-11-18', entreprise: 'Acme', poste: 'Chargé·e de communication', statut: 'évaluée' },
};

// Rapport portant le score : sans lui, generate_pdf refuse (Codex 22).
const reportStep = (score = '4.2') => ({
  tool: 'mcp__jfa__save_report',
  input: { filename: 'acme-chargee-de-communication', content: `# Acme

## Score final : ${score}/5.0 — Grade B
` },
});

async function run(root, r) {
  return runJob({ offerText: OFFRE, profile: 'alice', projectRoot: root, _query: createReplayQuery(r, { offerText: OFFRE }) });
}

test('rejeu: un outil jfa rejoué écrit vraiment dans le tracker du profil', async () => {
  const root = await tempProject();
  const res = await run(root, replay([
    { tool: 'mcp__jfa__signaux_offre', input: { entreprise: 'Acme', poste: 'Chargé·e de communication' } },
    appendStep,
  ]));
  assert.equal(res.status, 'no-docs', JSON.stringify(res));
  assert.equal(res.apiKeySource, 'none');
  assert.deepEqual(res.artifacts.tracker, [{ op: 'append', entreprise: 'Acme', poste: 'Chargé·e de communication' }]);
  const tsv = await readFile(join(root, 'profils', 'alice', 'tracker.tsv'), 'utf-8');
  assert.match(tsv, /Acme\tChargé·e de communication/);
});

test('rejeu: un refus du contrôle des faits arrête tout (ni PDF, ni tracker)', async () => {
  const root = await tempProject();
  const res = await run(root, replay([
    reportStep(),
    { tool: 'mcp__jfa__generate_pdf', input: { type: 'cv', filename: 'cv-acme', templateData: { BULLET_1: 'Hausse de 75 % du trafic du site' } } },
    appendStep,
  ]));
  assert.equal(res.status, 'no-docs');
  assert.deepEqual(res.artifacts.pdfs, []);
  assert.deepEqual(res.artifacts.tracker, [], 'l\'étape après le refus ne doit pas tourner');
  assert.match(res.message, /PDF NON généré/);
  assert.equal(existsSync(join(root, 'profils', 'alice', 'tracker.tsv')), false);
  assert.equal(existsSync(join(root, 'output', 'alice')), false);
});

test('rejeu: une entrée invalide est refusée par la validation zod du serveur MCP', async () => {
  const root = await tempProject();
  const res = await run(root, replay([
    { tool: 'mcp__jfa__generate_pdf', input: { type: 'brochure', filename: 'x', templateData: {} } },
    appendStep,
  ]));
  assert.equal(res.status, 'no-docs');
  assert.match(res.message, /Input validation error/);
  assert.deepEqual(res.artifacts.tracker, []);
});

test('rejeu: une autre offre que celle enregistrée est refusée, jamais adaptée', () => {
  assert.throws(() => createReplayQuery(replay([appendStep]), { offerText: OFFRE + ' Poste en CDI.' }), ReplayError);
});

test('rejeu: une autre version des outils est refusée', async () => {
  const root = await tempProject();
  const res = await run(root, replay([appendStep], { tools_version: '0.3.0' }));
  assert.equal(res.status, 'error');
  assert.match(res.message, /version 0\.5\.0, rejeu enregistré en 0\.3\.0/);
  assert.equal(existsSync(join(root, 'profils', 'alice', 'tracker.tsv')), false);
});

test('validateReplay: champs autorisés seulement, aucun chemin absolu, outils jfa seuls', () => {
  const ok = replay([appendStep]);
  assert.equal(validateReplay(ok), ok);
  assert.throws(() => validateReplay({ ...ok, transcript: [] }), /champ non autorisé : transcript/);
  assert.throws(() => validateReplay({ ...ok, steps: [{ ...appendStep, output: 'x' }] }), /champ non autorisé : output/);
  assert.throws(() => validateReplay(replay([{ tool: 'Read', input: { file_path: 'cv.md' } }])), /seuls les outils mcp__jfa__/);
  assert.throws(
    () => validateReplay(replay([{ tool: 'mcp__jfa__save_report', input: { filename: 'r', content: 'vu dans C:\\Users\\x\\cv.md' } }])),
    /chemin absolu/,
  );
  assert.throws(() => validateReplay(replay([appendStep], { texte_assistant: 'lu /home/x/cv.md' })), /chemin absolu/);
  assert.throws(() => validateReplay({ ...ok, schema: 2 }), /schéma 2 inconnu/);
  assert.throws(() => validateReplay({ ...ok, offre_sha256: 'abc' }), /empreinte/);
});

test('offerFingerprint: insensible aux fins de ligne et aux espaces de bord', () => {
  assert.equal(offerFingerprint(' a\r\nb \n'), offerFingerprint('a\nb'));
  assert.notEqual(offerFingerprint('a'), offerFingerprint('b'));
});

// Le seul test qui a besoin de chromium. Sauté s'il manque, SAUF si la CI exige
// chromium (JFA_REQUIRE_CHROMIUM=1) : là, un saut serait un faux vert.
const hasChromium = (() => { try { return existsSync(chromium.executablePath()); } catch { return false; } })();
const requireChromium = process.env.JFA_REQUIRE_CHROMIUM === '1';

test('rejeu: generate_pdf rejoué produit un vrai PDF', { skip: !hasChromium && !requireChromium && 'chromium absent (npx playwright install chromium)' }, async () => {
  const root = await tempProject();
  const res = await run(root, replay([
    reportStep(),
    { tool: 'mcp__jfa__generate_pdf', input: { type: 'cv', filename: 'cv-acme', templateData: { BULLET_1: 'Hausse de 40 % du trafic du site' } } },
    appendStep,
  ]));
  assert.equal(res.status, 'done', JSON.stringify(res));
  assert.deepEqual(res.artifacts.pdfs, [{ type: 'cv', path: 'output/alice/cv-acme.pdf' }]);
  const files = await readdir(join(root, 'output', 'alice'));
  assert.deepEqual(files, ['cv-acme.pdf']);
  const head = (await readFile(join(root, 'output', 'alice', 'cv-acme.pdf'))).subarray(0, 5).toString();
  assert.equal(head, '%PDF-');
  assert.equal(res.artifacts.tracker.length, 1);
});

test('rejeu: un nom de fichier qui vise un autre dossier est ramené dans celui du profil actif', async () => {
  const root = await tempProject();
  const res = await run(root, replay([
    { tool: 'mcp__jfa__save_report', input: { filename: '../../profils/bruno/rapport', content: '# intrus' } },
    appendStep,
  ]));
  // Le chemin est réduit à son nom de base : l'écriture reste dans reports/alice/.
  assert.deepEqual(res.artifacts.reports, ['reports/alice/rapport.md']);
  assert.equal(await readFile(join(root, 'reports', 'alice', 'rapport.md'), 'utf-8'), '# intrus');
  assert.equal(existsSync(join(root, 'profils', 'bruno')), false, 'aucune écriture hors du profil actif');
});

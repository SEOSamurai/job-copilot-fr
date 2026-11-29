// Durcissements relevés par la revue Codex (section 9 du plan open source) :
//   22 : pas de PDF sans évaluation validée, gate de score appliqué en code ;
//   24 : save_profile limité (seul outil en onboarding, gardé ensuite) ;
//   32 : annulation coopérative, plus aucune écriture après l'abort.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { Readable, Writable } from 'node:stream';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createJfaToolServer, lireScoreRapport } from '../worker/tools.mjs';
import { chiffresNonSources } from '../faits.mjs';
import { runJob } from '../worker/run-job.mjs';
import { runServe } from '../worker/serve.mjs';
import { createReplayQuery, offerFingerprint } from '../worker/replay.mjs';
import { resolveProfile } from '../profiles.mjs';

const CV = '# Alice Martin\nHausse de 40 % du trafic du site.\n';

async function tempProfile() {
  const root = await mkdtemp(join(tmpdir(), 'jfa-durc-'));
  const p = resolveProfile('alice', root);
  await mkdir(p.dir, { recursive: true });
  await writeFile(join(p.dir, 'profile.yml'), 'nom: Alice\ndomaine: marketing\n', 'utf-8');
  await writeFile(p.profilMd, '# Alice\nChargée de communication.\n', 'utf-8');
  await writeFile(p.cvMd, CV, 'utf-8');
  return { root, p };
}

const newCollector = () => ({ pdfs: [], reports: [], tracker: [], profileFiles: [] });

function tools(p, collector, opts) {
  const { server, toolNames } = createJfaToolServer(p, collector, opts);
  const call = (name, args) => {
    const t = server.instance._registeredTools[name];
    assert.ok(t, `outil ${name} non exposé`);
    return (t.callback ?? t.handler)(args, {});
  };
  return { call, toolNames };
}

const text = res => res.content[0].text;

// --- Codex 22 : évaluation validée + gate de score ---

test('lireScoreRapport: lit la ligne « Score final » de modes/offre.md', () => {
  assert.equal(lireScoreRapport('## Score final : 3.1/5.0 — Grade D'), 3.1);
  assert.equal(lireScoreRapport('**Score final : 4.6/5.0 — Grade A** · Recommandation'), 4.6);
  assert.equal(lireScoreRapport('Score final : 3,42/5 — Grade D'), 3.42);
  assert.equal(lireScoreRapport('**Score final : 3.0/5** puis\n## Score final : 3.8/5.0'), 3.8, 'la dernière occurrence fait foi');
  assert.equal(lireScoreRapport('# Audit de CV\n2 lecteurs sur 8'), null);
  assert.equal(lireScoreRapport('Score final : 7/5'), null, 'un score hors échelle ne compte pas');
  assert.equal(lireScoreRapport('Score final : 4/50'), null);
});

test('generate_pdf: refusé sans évaluation enregistrée, rien écrit', async () => {
  const { root, p } = await tempProfile();
  try {
    const c = newCollector();
    const res = await tools(p, c).call('generate_pdf', { type: 'cv', filename: 'cv', templateData: { BULLET_1: 'Hausse de 40 % du trafic' } });
    assert.equal(res.isError, true);
    assert.match(text(res), /aucune évaluation enregistrée/);
    assert.equal(existsSync(p.outputDir), false);
    assert.deepEqual(c.pdfs, []);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('save_report: un rapport avec score devient l\'évaluation, un rapport sans score non', async () => {
  const { root, p } = await tempProfile();
  try {
    const c = newCollector();
    const { call } = tools(p, c);
    const audit = await call('save_report', { filename: 'audit-cv', content: '# Audit de CV\n2 lecteurs sur 8' });
    assert.equal(audit.isError, undefined);
    assert.match(text(audit), /ne débloque pas la génération/);
    assert.equal(c.evaluation, null);

    const rapport = await call('save_report', { filename: 'acme', content: '# Acme\n## Score final : 3.2/5.0 — Grade D' });
    assert.match(text(rapport), /Évaluation retenue : 3.2\/5/);
    assert.deepEqual(c.evaluation, { score: 3.2, report: `${p.rel.reportsDir}/acme.md` });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('generate_pdf: le gate du code s\'applique (lettre refusée à 3.2), sauf forçage par la personne', async () => {
  const { root, p } = await tempProfile();
  try {
    const lettre = { type: 'lettre', filename: 'lettre', templateData: { PARAGRAPHE_MOI: 'J\'ai porté le trafic de 75 %.' } };

    const bas = await tools(p, newCollector(), { evaluation: { score: 3.2 } }).call('generate_pdf', lettre);
    assert.equal(bas.isError, true);
    assert.match(text(bas), /Lettre NON généré\(e\).*seuil lettre : 3\.5/);

    // Forcé : le gate laisse passer, et c'est le contrôle des faits (étape
    // suivante) qui refuse le chiffre inventé. Preuve que le gate a été franchi.
    const force = await tools(p, newCollector(), { evaluation: { score: 3.2 }, force: true }).call('generate_pdf', lettre);
    assert.equal(force.isError, true);
    assert.match(text(force), /PDF NON généré/);
    assert.doesNotMatch(text(force), /seuil/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('generate_pdf: forcer ne dispense pas d\'une évaluation', async () => {
  const { root, p } = await tempProfile();
  try {
    const res = await tools(p, newCollector(), { force: true }).call('generate_pdf', { type: 'cv', filename: 'cv', templateData: {} });
    assert.match(text(res), /aucune évaluation enregistrée/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('createJfaToolServer: une évaluation sans score lisible ne débloque rien', async () => {
  const { root, p } = await tempProfile();
  try {
    const c = newCollector();
    tools(p, c, { evaluation: { score: 'élevé' } });
    assert.equal(c.evaluation, null);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

// --- Codex 24 : save_profile ---

test('onboarding: save_profile est le SEUL outil exposé', async () => {
  const { root, p } = await tempProfile();
  try {
    const { toolNames } = tools(p, newCollector(), { mode: 'onboarding' });
    assert.deepEqual(toolNames, ['mcp__jfa__save_profile']);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('chiffresNonSources: seuls les chiffres absents de toutes les sources ressortent', () => {
  assert.deepEqual(chiffresNonSources('40 % puis +75 % et 2 ans', [CV]), ['75 %']);
  assert.deepEqual(chiffresNonSources('budget de 20 k€', ['géré 20 000 € de budget']), []);
  assert.deepEqual(chiffresNonSources('75 % et 75%', []), ['75 %']);
});

test('save_profile hors onboarding: un chiffre inventé n\'entre pas dans cv.md', async () => {
  const { root, p } = await tempProfile();
  try {
    const res = await tools(p, newCollector()).call('save_profile', { file: 'cv.md', content: `${CV}Hausse de 75 % des leads.\n` });
    assert.equal(res.isError, true);
    assert.match(text(res), /cv\.md NON écrit.*« 75 % »/);
    assert.equal(await readFile(p.cvMd, 'utf-8'), CV, 'cv.md inchangé');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('save_profile hors onboarding: un chiffre écrit par la personne dans son message passe', async () => {
  const { root, p } = await tempProfile();
  try {
    const { call } = tools(p, newCollector(), { personMessage: 'Oui, les leads ont augmenté de 75 % en 2024.' });
    const res = await call('save_profile', { file: 'cv.md', content: `${CV}Hausse de 75 % des leads (déclaré par Alice).\n` });
    assert.equal(res.isError, undefined, text(res));
    assert.match(await readFile(p.cvMd, 'utf-8'), /75 %/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('save_profile hors onboarding: réécrire avec les chiffres déjà présents passe, profile.yml n\'est pas gardé', async () => {
  const { root, p } = await tempProfile();
  try {
    const { call } = tools(p, newCollector());
    assert.equal((await call('save_profile', { file: 'cv.md', content: '# Alice\nTrafic du site : +40 %.\n' })).isError, undefined);
    assert.equal((await call('save_profile', { file: 'profile.yml', content: 'nom: Alice\nsalaire_min: 42000\n' })).isError, undefined);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('save_profile en onboarding: pas de garde (le CV de la personne arrive avec ses chiffres)', async () => {
  const { root, p } = await tempProfile();
  try {
    const res = await tools(p, newCollector(), { mode: 'onboarding' }).call('save_profile', { file: 'cv.md', content: '# Alice\n120 k€ de budget, +35 % d\'engagement.\n' });
    assert.equal(res.isError, undefined, text(res));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

// --- Codex 32 : annulation coopérative ---

test('tour annulé: aucun outil n\'écrit plus rien', async () => {
  const { root, p } = await tempProfile();
  try {
    const ac = new AbortController();
    ac.abort();
    const c = newCollector();
    const { call } = tools(p, c, { evaluation: { score: 4.5 }, signal: ac.signal });
    const calls = [
      call('save_report', { filename: 'r', content: '## Score final : 4.5/5.0' }),
      call('generate_pdf', { type: 'cv', filename: 'cv', templateData: {} }),
      call('append_candidature', { date: '2026-11-29', entreprise: 'Acme', poste: 'Chargée de com' }),
      call('update_candidature', { entreprise: 'Acme', poste: 'Chargée de com', statut: 'envoyée' }),
      call('save_profile', { file: 'profile.yml', content: 'nom: Alice\n' }),
    ];
    for (const res of await Promise.all(calls)) {
      assert.equal(res.isError, true);
      assert.match(text(res), /tour annulé/);
    }
    assert.equal(existsSync(p.reportsDir), false);
    assert.equal(existsSync(p.outputDir), false);
    assert.equal(existsSync(p.trackerFile), false);
    assert.deepEqual([c.reports, c.pdfs, c.tracker, c.profileFiles], [[], [], [], []]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('runJob: le flux cesse d\'être lu dès l\'abort (délai dépassé)', async () => {
  const { root } = await tempProfile();
  try {
    let lus = 0;
    const query = () => (async function* () {
      yield { type: 'system', subtype: 'init', apiKeySource: 'none', session_id: 'S' };
      await new Promise(r => setTimeout(r, 60));
      for (;;) {
        lus += 1;
        yield { type: 'assistant', session_id: 'S', message: { content: [{ type: 'text', text: 'encore' }] } };
        if (lus > 1000) break;
        await new Promise(r => setImmediate(r));
      }
    })();
    const res = await runJob({ offerText: 'offre', profile: 'alice', projectRoot: root, timeoutMs: 20, _query: query });
    assert.equal(res.status, 'error');
    assert.match(res.message, /Délai dépassé/);
    assert.ok(lus <= 1, `messages lus après l'abort : ${lus}`);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

// --- Bout en bout : l'évaluation suit la candidature d'un tour à l'autre ---

test('runJob: l\'évaluation est rendue, et un tour de suivi la retrouve', async () => {
  const { root } = await tempProfile();
  try {
    const OFFRE = 'Chargé·e de communication, Acme (Lyon).';
    const replay = steps => ({
      schema: 1, offre_sha256: offerFingerprint(OFFRE), tools_version: '0.5.0', model: 'm', date: '2026-11-29', steps, texte_assistant: '',
    });
    const premier = await runJob({
      offerText: OFFRE, profile: 'alice', projectRoot: root,
      _query: createReplayQuery(replay([{ tool: 'mcp__jfa__save_report', input: { filename: 'acme', content: '## Score final : 3.2/5.0' } }]), { offerText: OFFRE }),
    });
    assert.deepEqual(premier.artifacts.evaluation, { score: 3.2, report: 'reports/alice/acme.md' });

    // Tour de suivi : la lettre reste bloquée par le score du premier tour.
    const lettre = { tool: 'mcp__jfa__generate_pdf', input: { type: 'lettre', filename: 'l', templateData: { PARAGRAPHE_MOI: 'x' } } };
    const suivi = await runJob({
      offerText: OFFRE, profile: 'alice', projectRoot: root, resume: 'S', evaluation: premier.artifacts.evaluation,
      _query: createReplayQuery(replay([lettre]), { offerText: OFFRE }),
    });
    assert.match(suivi.message, /seuil lettre/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('serve: l\'évaluation est gardée par profil, rendue au suivi, oubliée à la nouvelle candidature', async () => {
  const vus = [];
  const impl = async ({ resume, evaluation }) => {
    vus.push({ resume, evaluation });
    return { status: 'no-docs', sessionId: 'S1', artifacts: { pdfs: [], evaluation: { score: 3.9, report: 'r.md' } } };
  };
  const input = Readable.from([
    { type: 'message', text: 'offre A' },
    { type: 'message', text: 'rends la lettre plus courte' },
    { type: 'message', text: 'offre B', newJob: true },
    { type: 'shutdown' },
  ].map(l => `${JSON.stringify(l)}\n`));
  const output = new Writable({ write(_c, _e, cb) { cb(); } });
  await runServe({ input, output, runJobImpl: impl, projectRoot: '/tmp/x' });
  assert.deepEqual(vus, [
    { resume: null, evaluation: null },
    { resume: 'S1', evaluation: { score: 3.9, report: 'r.md' } },
    { resume: null, evaluation: null },
  ]);
});

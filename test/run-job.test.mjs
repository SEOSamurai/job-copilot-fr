import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runJob, buildPrompt, checkFixtures, isAuthError, AUTH_REQUIRED_MESSAGE } from '../worker/run-job.mjs';
import { resolveProfile } from '../profiles.mjs';

// Fabrique un faux `query` du SDK : renvoie un async-generator des messages donnés.
function fakeQuery(messages) {
  return () => (async function* () {
    for (const m of messages) yield m;
  })();
}
const successResult = (extra = {}) => ({
  type: 'result', subtype: 'success', is_error: false, result: 'terminé',
  total_cost_usd: 0, permission_denials: [], ...extra,
});
// Message système d'init du SDK — porte la source d'auth ('oauth' = abonnement).
const initMsg = (apiKeySource) => ({ type: 'system', subtype: 'init', apiKeySource });

// Projet temporaire contenant UN profil « test » (implicite pour pickProfile).
async function tempProject({ withFixtures }) {
  const dir = await mkdtemp(join(tmpdir(), 'jfa-proj-'));
  const pdir = join(dir, 'profils', 'test');
  await mkdir(pdir, { recursive: true });
  if (withFixtures) {
    await writeFile(join(pdir, '_profil.md'), '# profil', 'utf-8');
    await writeFile(join(pdir, 'cv.md'), '# cv', 'utf-8');
  }
  return dir;
}

test('buildPrompt: offre encadrée comme donnée délimitée', () => {
  const p = buildPrompt('POSTE: CDP', {});
  assert.match(p, /DÉBUT OFFRE/);
  assert.match(p, /FIN OFFRE/);
  assert.match(p, /POSTE: CDP/);
  assert.doesNotMatch(p, /GÉNÉRER QUAND MÊME/);
});

test('buildPrompt: une demande d\'avis sur le CV est routée vers audit-cv, pas vers une candidature', () => {
  const p = buildPrompt('tu peux regarder mon CV ?', {});
  assert.match(p, /modes\/audit-cv\.md/);
  assert.match(p, /ne lance pas le pipeline de candidature/);
  // Le tour de suivi n'est pas concerné : la session a déjà son contexte.
  assert.doesNotMatch(buildPrompt('plus court', { resume: true }), /audit-cv/);
});

test('buildPrompt: note de forçage présente si force', () => {
  assert.match(buildPrompt('x', { force: true }), /GÉNÉRER QUAND MÊME/);
});

test('buildPrompt: nomme explicitement les fichiers du profil actif', () => {
  const prof = resolveProfile('alice', '/tmp/x');
  const p = buildPrompt('offre', { profile: prof });
  assert.match(p, /Profil actif : « alice »/);
  assert.match(p, /profils\/alice\/_profil\.md/);
  assert.match(p, /profils\/alice\/cv\.md/);
  assert.match(p, /profils\/alice\/profile\.yml/);
  assert.match(p, /jamais les fichiers d'un autre profil/);
});

test('checkFixtures: détecte profil/cv absents puis présents (par profil)', async () => {
  const noFx = await tempProject({ withFixtures: false });
  const withFx = await tempProject({ withFixtures: true });
  try {
    const a = checkFixtures(resolveProfile('test', noFx));
    assert.equal(a.ok, false);
    assert.ok(a.missing.includes('profils/test/cv.md'));
    assert.equal(checkFixtures(resolveProfile('test', withFx)).ok, true);
    assert.equal(checkFixtures(null).ok, false);
  } finally {
    await rm(noFx, { recursive: true, force: true }).catch(() => {});
    await rm(withFx, { recursive: true, force: true }).catch(() => {});
  }
});

test('runJob: refuse de deviner entre plusieurs profils', async () => {
  const dir = await tempProject({ withFixtures: true });
  await mkdir(join(dir, 'profils', 'autre'), { recursive: true });
  let spawned = false;
  try {
    const r = await runJob({
      offerText: 'POSTE', projectRoot: dir,
      _query: () => { spawned = true; return (async function* () {})(); },
    });
    assert.equal(r.status, 'error');
    assert.match(r.message, /plusieurs profils/);
    assert.equal(spawned, false, 'ne doit pas lancer l\'agent sur un profil deviné');
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
});

test('runJob: profil inconnu → error explicite', async () => {
  const dir = await tempProject({ withFixtures: true });
  try {
    const r = await runJob({ offerText: 'POSTE', profile: 'fantome', projectRoot: dir, _query: fakeQuery([successResult()]) });
    assert.equal(r.status, 'error');
    assert.match(r.message, /inconnu/);
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
});

test('runJob: le profil actif est renvoyé dans le résultat', async () => {
  const dir = await tempProject({ withFixtures: true });
  try {
    const r = await runJob({ offerText: 'POSTE', projectRoot: dir, _query: fakeQuery([initMsg('none'), successResult()]) });
    assert.equal(r.profile, 'test');
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
});

test('runJob: offre vide → error', async () => {
  const r = await runJob({ offerText: '   ', _query: fakeQuery([successResult()]) });
  assert.equal(r.status, 'error');
});

test('runJob: profil incomplet → onboarding conversationnel (l\'agent EST lancé)', async () => {
  // Comportement voulu depuis JFA-031 : on n'oppose plus un « blocked » à la
  // personne, on l'onboarde dans le chat — donc l'agent doit bien démarrer.
  const dir = await tempProject({ withFixtures: false });
  let spawned = false;
  try {
    const r = await runJob({
      offerText: 'bonjour', projectRoot: dir,
      _query: () => { spawned = true; return fakeQuery([successResult()])(); },
    });
    assert.equal(r.status, 'onboarding');
    assert.equal(r.profile, 'test');
    assert.equal(spawned, true, 'l\'onboarding a besoin de l\'agent pour poser ses questions');
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
});

test('runJob: succès sans PDF → no-docs (oauth ⇒ pas de facturation)', async () => {
  const dir = await tempProject({ withFixtures: true });
  try {
    const r = await runJob({ offerText: 'POSTE', projectRoot: dir, _query: fakeQuery([initMsg('oauth'), successResult()]) });
    assert.equal(r.status, 'no-docs');
    assert.equal(r.apiKeySource, 'oauth');
    assert.equal(r.apiBilled, false);
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
});

test('runJob: source clé ≠ oauth → apiBilled true (fuite facturation API)', async () => {
  const dir = await tempProject({ withFixtures: true });
  try {
    // coût notionnel > 0 mais oauth ⇒ PAS de facturation (ne doit pas suffire à alerter)
    const sub = await runJob({
      offerText: 'POSTE', projectRoot: dir,
      _query: fakeQuery([initMsg('oauth'), successResult({ total_cost_usd: 0.42 })]),
    });
    assert.equal(sub.apiBilled, false, 'oauth + coût notionnel > 0 ne doit pas déclencher apiBilled');

    // source clé API réelle ⇒ facturation
    const billed = await runJob({
      offerText: 'POSTE', projectRoot: dir,
      _query: fakeQuery([initMsg('user'), successResult()]),
    });
    assert.equal(billed.apiBilled, true);
    assert.equal(billed.apiKeySource, 'user');
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
});

test('isAuthError: reconnaît une expiration de session, ignore le reste', () => {
  // message réel observé du SDK
  assert.equal(isAuthError('Claude Code returned an error result: Failed to authenticate: OAuth session expired and could not be refreshed'), true);
  assert.equal(isAuthError('Not logged in'), true);
  assert.equal(isAuthError('please run `claude login`'), true);
  assert.equal(isAuthError('chromium.launch() failed'), false);
  assert.equal(isAuthError('Timeout dépassé'), false);
  assert.equal(isAuthError(undefined), false);
});

test('runJob: session expirée (exception) → auth-required + message actionnable', async () => {
  const dir = await tempProject({ withFixtures: true });
  try {
    const r = await runJob({
      offerText: 'POSTE', projectRoot: dir,
      _query: () => { throw new Error('Failed to authenticate: OAuth session expired and could not be refreshed'); },
    });
    assert.equal(r.status, 'auth-required');
    assert.equal(r.message, AUTH_REQUIRED_MESSAGE);
    assert.match(r.message, /claude login/);
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
});

test('runJob: session expirée (résultat erreur) → auth-required', async () => {
  const dir = await tempProject({ withFixtures: true });
  try {
    const r = await runJob({
      offerText: 'POSTE', projectRoot: dir,
      _query: fakeQuery([initMsg('none'), {
        type: 'result', subtype: 'error_during_execution', is_error: true, total_cost_usd: 0,
        errors: ['Failed to authenticate: OAuth session expired'], permission_denials: [],
      }]),
    });
    assert.equal(r.status, 'auth-required');
    assert.match(r.message, /claude login/);
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
});

test('runJob: timeout n\'est PAS confondu avec auth-required', async () => {
  const dir = await tempProject({ withFixtures: true });
  try {
    const r = await runJob({
      offerText: 'POSTE', projectRoot: dir, timeoutMs: 10,
      // Simule le SDK : l'abort interrompt le flux en jetant.
      _query: ({ options }) => (async function* () {
        await new Promise((res, rej) => {
          const t = setTimeout(res, 200);
          options.abortController.signal.addEventListener('abort', () => {
            clearTimeout(t); rej(new Error('aborted'));
          });
        });
        yield successResult();
      })(),
    });
    assert.equal(r.status, 'error');
    assert.match(r.message, /Timeout/);
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
});

test('runJob: résultat en erreur → status error', async () => {
  const dir = await tempProject({ withFixtures: true });
  try {
    const r = await runJob({
      offerText: 'POSTE', projectRoot: dir,
      _query: fakeQuery([{ type: 'result', subtype: 'error_during_execution', is_error: true, total_cost_usd: 0, errors: ['boom'], permission_denials: [] }]),
    });
    assert.equal(r.status, 'error');
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
});

test('runJob: interrompu sans résultat (délai dépassé) → message de délai, pas « aucun résultat »', async () => {
  const root = await tempProject({ withFixtures: true });
  // Un faux SDK qui s'arrête proprement quand on l'interrompt, sans lever.
  const lent = ({ options }) => (async function* () {
    yield { type: 'system', subtype: 'init', apiKeySource: 'none' };
    await new Promise(r => options.abortController.signal.addEventListener('abort', r));
  })();
  const res = await runJob({ offerText: 'POSTE: CDP', projectRoot: root, timeoutMs: 50, _query: lent });
  assert.equal(res.status, 'error');
  assert.match(res.message, /Délai dépassé \(0 s\)/);
});

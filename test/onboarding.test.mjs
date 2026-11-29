import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runJob, buildOnboardingPrompt } from '../worker/run-job.mjs';
import { resolveProfile, ensureProfile } from '../profiles.mjs';
import { createJfaToolServer, writeProfileFile, PROFILE_FILES } from '../worker/tools.mjs';

async function tempRoot({ slug = 'alice', fixtures = false } = {}) {
  const root = await mkdtemp(join(tmpdir(), 'jfa-onb-'));
  const p = await ensureProfile(slug, root);
  if (fixtures) {
    await writeFile(p.profilMd, '# profil', 'utf-8');
    await writeFile(p.cvMd, '# cv', 'utf-8');
  }
  return { root, p: resolveProfile(slug, root) };
}

const fakeQuery = (messages) => () => (async function* () {
  for (const m of messages) yield m;
})();
const successResult = (extra = {}) => ({
  type: 'result', subtype: 'success', is_error: false, result: 'ok',
  total_cost_usd: 0, permission_denials: [], ...extra,
});

test('buildOnboardingPrompt: suit onboarding.md, interdit l\'invention, cible le bon dossier', () => {
  const p = resolveProfile('alice', '/tmp/x');
  const prompt = buildOnboardingPrompt('bonjour', p, { missing: ['profils/alice/cv.md'] });
  assert.match(prompt, /ONBOARDING/);
  assert.match(prompt, /modes\/onboarding\.md/);
  assert.match(prompt, /save_profile/);
  assert.match(prompt, /profils\/alice/);
  assert.match(prompt, /n'invente jamais une information/i);
  assert.match(prompt, /petits groupes/);
});

test('runJob: profil incomplet → tour d\'onboarding (plus de blocked)', async () => {
  const { root } = await tempRoot({ fixtures: false });
  try {
    const r = await runJob({
      offerText: 'salut, je cherche un poste en marketing',
      projectRoot: root,
      _query: fakeQuery([successResult()]),
    });
    assert.equal(r.status, 'onboarding', 'doit onboarder au lieu de bloquer');
    assert.equal(r.profile, 'alice');
  } finally {
    await rm(root, { recursive: true, force: true }).catch(() => {});
  }
});

test('runJob: profil complété pendant le tour → onboarding-done', async () => {
  const { root, p } = await tempRoot({ fixtures: false });
  try {
    // Le "SDK" écrit les fichiers pendant le tour, comme le ferait save_profile.
    const writingQuery = () => (async function* () {
      await writeFile(p.profilMd, '# profil', 'utf-8');
      await writeFile(p.cvMd, '# cv', 'utf-8');
      yield successResult();
    })();
    const r = await runJob({ offerText: 'voici mes infos', projectRoot: root, _query: writingQuery });
    assert.equal(r.status, 'onboarding-done');
  } finally {
    await rm(root, { recursive: true, force: true }).catch(() => {});
  }
});

test('runJob: profil complet → candidature normale (pas d\'onboarding)', async () => {
  const { root } = await tempRoot({ fixtures: true });
  try {
    const r = await runJob({ offerText: 'POSTE marketing', projectRoot: root, _query: fakeQuery([successResult()]) });
    assert.equal(r.status, 'no-docs'); // pas de PDF dans ce faux run, mais pas onboarding
  } finally {
    await rm(root, { recursive: true, force: true }).catch(() => {});
  }
});

test('save_profile: l\'outil est exposé au worker', async () => {
  const { root, p } = await tempRoot({ fixtures: false });
  try {
    const { toolNames } = createJfaToolServer(p, { pdfs: [], reports: [], tracker: [], profileFiles: [] });
    assert.ok(toolNames.includes('mcp__jfa__save_profile'));
  } finally {
    await rm(root, { recursive: true, force: true }).catch(() => {});
  }
});

test('writeProfileFile: écrit dans le dossier du profil', async () => {
  const { root, p } = await tempRoot({ fixtures: false });
  try {
    const rel = await writeProfileFile(p, '_profil.md', '# profil de Alice');
    assert.equal(rel, `${p.rel.dir}/_profil.md`);
    assert.equal((await readFile(p.profilMd, 'utf-8')).trim(), '# profil de Alice');
    await writeProfileFile(p, 'cv.md', '# cv');
    await writeProfileFile(p, 'profile.yml', 'domaine: marketing');
    assert.equal(resolveProfile('alice', root).hasFixtures, true);
  } finally {
    await rm(root, { recursive: true, force: true }).catch(() => {});
  }
});

test('writeProfileFile: refuse tout fichier hors whitelist et toute évasion de chemin', async () => {
  const { root, p } = await tempRoot({ fixtures: false });
  try {
    for (const bad of ['evil.md', '../../evil.md', 'profils/autre/cv.md', '.env', 'cv.md.bak']) {
      await assert.rejects(() => writeProfileFile(p, bad, 'x'), /non autorisé/, `doit refuser : ${bad}`);
    }
    assert.deepEqual(PROFILE_FILES, ['profile.yml', '_profil.md', 'cv.md']);
  } finally {
    await rm(root, { recursive: true, force: true }).catch(() => {});
  }
});

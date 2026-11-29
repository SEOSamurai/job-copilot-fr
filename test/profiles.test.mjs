import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  slugify, resolveProfile, listProfiles, ensureProfile, pickProfile,
} from '../profiles.mjs';

async function tempRoot(profiles = []) {
  const root = await mkdtemp(join(tmpdir(), 'jfa-prof-'));
  for (const { slug, fixtures } of profiles) {
    const p = await ensureProfile(slug, root);
    if (fixtures) {
      await writeFile(p.profilMd, '# profil', 'utf-8');
      await writeFile(p.cvMd, '# cv', 'utf-8');
    }
  }
  return root;
}

test('slugify: accents, espaces, casse, caractères douteux', () => {
  assert.equal(slugify('Alice'), 'alice');
  assert.equal(slugify('Élodie Lefèvre'), 'elodie-lefevre');
  assert.equal(slugify('  Marie   Curie  '), 'marie-curie');
  assert.equal(slugify('../../etc/passwd'), 'etc-passwd'); // pas d'évasion de chemin
  assert.throws(() => slugify('***'), /invalide/);
  assert.throws(() => slugify(''), /invalide/);
});

test('resolveProfile: chemins cloisonnés par profil', async () => {
  const root = await tempRoot();
  try {
    const a = resolveProfile('alice', root);
    assert.match(a.dir, /profils[\\/]alice$/);
    assert.equal(a.rel.profilMd, 'profils/alice/_profil.md');
    assert.equal(a.rel.outputDir, 'output/alice');
    assert.equal(a.rel.reportsDir, 'reports/alice');
    assert.match(a.trackerFile, /profils[\\/]alice[\\/]tracker\.tsv$/);
    // deux profils = zéro chemin partagé
    const b = resolveProfile('bruno', root);
    for (const k of ['dir', 'profilMd', 'cvMd', 'trackerFile', 'outputDir', 'reportsDir']) {
      assert.notEqual(a[k], b[k], `${k} devrait différer entre profils`);
    }
  } finally {
    await rm(root, { recursive: true, force: true }).catch(() => {});
  }
});

test('hasFixtures: faux sans _profil.md/cv.md, vrai avec', async () => {
  const root = await tempRoot([{ slug: 'vide' }, { slug: 'pret', fixtures: true }]);
  try {
    assert.equal(resolveProfile('vide', root).hasFixtures, false);
    assert.equal(resolveProfile('pret', root).hasFixtures, true);
  } finally {
    await rm(root, { recursive: true, force: true }).catch(() => {});
  }
});

test('listProfiles: trié, ignore les non-dossiers', async () => {
  const root = await tempRoot([{ slug: 'bruno' }, { slug: 'alice' }]);
  await writeFile(join(root, 'profils', 'note.txt'), 'x', 'utf-8');
  try {
    const all = await listProfiles(root);
    assert.deepEqual(all.map(p => p.slug), ['alice', 'bruno']);
  } finally {
    await rm(root, { recursive: true, force: true }).catch(() => {});
  }
});

test('pickProfile: implicite si UN seul profil', async () => {
  const root = await tempRoot([{ slug: 'bruno', fixtures: true }]);
  try {
    const p = await pickProfile(null, { root });
    assert.equal(p.slug, 'bruno');
  } finally {
    await rm(root, { recursive: true, force: true }).catch(() => {});
  }
});

test('pickProfile: AMBIGU refusé si plusieurs profils (le bug qu\'on corrige)', async () => {
  const root = await tempRoot([{ slug: 'bruno', fixtures: true }, { slug: 'alice', fixtures: true }]);
  try {
    await assert.rejects(() => pickProfile(null, { root }), /plusieurs profils/);
    // ...mais explicite = OK
    const p = await pickProfile('alice', { root });
    assert.equal(p.slug, 'alice');
  } finally {
    await rm(root, { recursive: true, force: true }).catch(() => {});
  }
});

test('pickProfile: profil inconnu refusé, sauf allowNew', async () => {
  const root = await tempRoot([{ slug: 'bruno' }]);
  try {
    await assert.rejects(() => pickProfile('fantome', { root }), /inconnu/);
    const p = await pickProfile('fantome', { root, allowNew: true });
    assert.equal(p.slug, 'fantome');
    assert.equal(p.exists, false);
  } finally {
    await rm(root, { recursive: true, force: true }).catch(() => {});
  }
});

test('pickProfile: aucun profil → message d\'onboarding', async () => {
  const root = await tempRoot();
  try {
    await assert.rejects(() => pickProfile(null, { root }), /aucun profil/);
  } finally {
    await rm(root, { recursive: true, force: true }).catch(() => {});
  }
});

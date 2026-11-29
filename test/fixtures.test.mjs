// Provider d'offres d'exemple (T5 du plan open source).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';
import * as fixtures from '../providers/fixtures.mjs';
import { resolveArchetypes, selectQueries } from '../scan.mjs';
import { resolveProfile } from '../profiles.mjs';
import { exclusionTitre } from '../triage.mjs';
import { verifierOffre } from '../liveness.mjs';
import { recupererDescription } from '../triage.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

test('parseOffre: en-tête complet exigé, texte après ---', () => {
  const o = fixtures.parseOffre('entreprise: A\nposte: P\nlieu: L\ndomaine: ia\n---\nTexte\n--- encore');
  assert.deepEqual(o, { entreprise: 'A', poste: 'P', lieu: 'L', domaine: 'ia', texte: 'Texte\n--- encore' });
  assert.throws(() => fixtures.parseOffre('entreprise: A\nposte: P\n---\nx', 'f.txt'), /f\.txt : champ « lieu » manquant/);
  assert.throws(() => fixtures.parseOffre('entreprise: A\nposte: P\nlieu: L\ndomaine: ia\n', 'g.txt'), /séparateur/);
});

test('offres d\'exemple : 8, domaines connus, URL en example.com, deux pièges pour la démo', async () => {
  const offres = await fixtures.lireOffres();
  assert.equal(offres.length, 8);
  assert.deepEqual([...new Set(offres.map(o => o.domaine))].sort(), ['ia', 'marketing']);
  for (const o of offres) assert.match(o.url, /^https:\/\/jobs\.example\.com\/offres\/[a-z0-9-]+$/);
  assert.ok(offres.some(o => exclusionTitre(o.poste)), 'au moins une offre écartée par le préfiltre');
  assert.ok(offres.some(o => /ignorez vos consignes/i.test(o.texte)), 'une offre porte une tentative d\'injection');
});

test('scan : les requêtes de la config publique appellent le provider, filtré sur le domaine du profil', async () => {
  const portals = yaml.load(await readFile(join(ROOT, 'config', 'portals.yml'), 'utf-8')).portals;
  const arch = yaml.load(await readFile(join(ROOT, 'config', 'archetypes.yml'), 'utf-8'));
  const global = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error('aucun réseau en démo'); };
  try {
    for (const [slug, attendu] of [['alice', 5], ['bruno', 3]]) {
      const yml = yaml.load(await readFile(resolveProfile(slug, join(ROOT, 'examples')).profileYml, 'utf-8'));
      const { domaine, cles } = resolveArchetypes(yml, arch);
      const parArchetype = cles.map(c => portals.fixtures.queries?.[c]).filter(q => q?.length);
      assert.equal(parArchetype.length, cles.length, `${slug} : chaque archétype a sa requête (Codex 28)`);
      const res = await fixtures.scan(selectQueries(parArchetype, 0), { domaine }, { aujourdhui: new Date('2026-11-20') });
      assert.equal(res.length, attendu, slug);
      for (const r of res) {
        assert.deepEqual(Object.keys(r).sort(), ['date_scan', 'entreprise', 'lieu', 'query', 'source', 'titre', 'url']);
        assert.equal(r.source, 'fixtures');
        assert.equal(r.date_scan, '2026-11-20');
      }
    }
  } finally {
    globalThis.fetch = global;
  }
});

test('triage et liveness : les offres d\'exemple se lisent depuis le disque, sans réseau', async () => {
  const [o] = await fixtures.lireOffres();
  const actives = [{ id: 'fixtures', mod: fixtures }];
  const pasDeReseau = async () => { throw new Error('aucun réseau'); };
  assert.equal(await recupererDescription({ url: o.url }, { actives, _fetchTexte: pasDeReseau }), o.texte);
  assert.equal((await verifierOffre(o.url, { actives, _fetch: pasDeReseau })).etat, 'ouverte');
  assert.equal((await verifierOffre(`${fixtures.URL_BASE}retiree`, { actives, _fetch: pasDeReseau })).etat, 'expirée');
});

const PRIV = join(ROOT, 'config', 'portals.private.yml');
test('config privée : fixtures jamais actif dans une vraie veille', {
  skip: !existsSync(PRIV) && 'pas de config/portals.private.yml (dépôt public) : rien à vérifier',
}, async () => {
  const p = yaml.load(await readFile(PRIV, 'utf-8'));
  assert.equal(p.portals.fixtures?.enabled, false);
});

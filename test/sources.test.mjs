// Politique de sources unique (T4 du plan open source, constat Codex 26) :
// une source désactivée ou absente n'est appelée ni par le scan, ni par le
// triage, ni par liveness ; un hôte restreint n'est jamais lu par le code générique.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';
import { hoteRestreint, fusionner, loadPortals, sourcesActives, crochetPour } from '../sources.mjs';
import { recupererDescription } from '../triage.mjs';
import { verifierOffre } from '../liveness.mjs';
import * as wttj from '../providers/wttj.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const RESTREINTES = ['linkedin', 'indeed_fr', 'apec', 'hellowork', 'jobteaser', 'wttj'];

test('hoteRestreint: sites qui interdisent la collecte automatisée, URL illisible comprise', () => {
  for (const u of [
    'https://www.linkedin.com/jobs/view/1/', 'https://fr.indeed.com/viewjob?jk=1', 'https://www.indeed.fr/x',
    'https://www.apec.fr/candidat/x', 'https://www.hellowork.com/fr-fr/emplois/1.html',
    'https://www.jobteaser.com/fr/job-offers/1', 'https://www.welcometothejungle.com/fr/companies/a/jobs/b',
    'pas une url',
  ]) assert.equal(hoteRestreint(u), true, u);
  for (const u of ['https://jobs.example.com/a', 'https://teamis.nicoka.com/public/jobs/1', 'https://notlinkedin.com/x']) {
    assert.equal(hoteRestreint(u), false, u);
  }
});

test('config publique : aucune source restreinte activée', async () => {
  const pub = yaml.load(await readFile(join(ROOT, 'config', 'portals.yml'), 'utf-8')).portals;
  const actives = Object.entries(pub).filter(([, c]) => c.enabled).map(([id]) => id);
  assert.deepEqual(actives.filter(id => RESTREINTES.includes(id)), []);
});

test('fusionner: la surcharge gagne, en profondeur ; les listes sont remplacées', () => {
  const base = { portals: { a: { enabled: false, q: ['x'] }, b: { enabled: true } }, s: 1 };
  const over = { portals: { a: { enabled: true, q: ['y'] }, c: { enabled: true } } };
  assert.deepEqual(fusionner(base, over), {
    portals: { a: { enabled: true, q: ['y'] }, b: { enabled: true }, c: { enabled: true } }, s: 1,
  });
});

async function racine({ pub, priv, providers = {} }) {
  const root = await mkdtemp(join(tmpdir(), 'jfa-src-'));
  await mkdir(join(root, 'config'), { recursive: true });
  await mkdir(join(root, 'providers'), { recursive: true });
  await writeFile(join(root, 'config', 'portals.yml'), yaml.dump({ portals: pub }));
  if (priv) await writeFile(join(root, 'config', 'portals.private.yml'), yaml.dump({ portals: priv }));
  for (const id of Object.keys(providers)) {
    await writeFile(join(root, 'providers', `${id}.mjs`), `export const id = '${id}'; export async function scan() { return []; }`);
  }
  return root;
}

test('loadPortals + sourcesActives : provider présent ET portail activé, surcharge privée comprise', async () => {
  const root = await racine({
    pub: { alpha: { enabled: true }, beta: { enabled: false }, gamma: { enabled: true } },
    priv: { beta: { enabled: true } },
    providers: { alpha: 1, beta: 1 },
  });
  const p = await loadPortals({ root });
  assert.equal(p.portals.beta.enabled, true);
  const ids = (await sourcesActives({ root })).map(a => a.id).sort();
  assert.deepEqual(ids, ['alpha', 'beta'], 'gamma activé mais sans provider : inactif');

  const sansPrive = await racine({ pub: { alpha: { enabled: true }, beta: { enabled: false } }, providers: { alpha: 1, beta: 1 } });
  assert.deepEqual((await sourcesActives({ root: sansPrive })).map(a => a.id), ['alpha']);
});

const espion = (reponse = '') => {
  const appels = [];
  const f = async url => { appels.push(url); return reponse; };
  return { appels, f };
};

test('triage : hôte restreint jamais lu ; hôte libre lu ; crochet d\'un provider actif utilisé', async () => {
  const s = espion('<script type="application/ld+json">{"@type":"JobPosting","description":"<p>Missions</p>"}</script>');
  assert.equal(await recupererDescription({ url: 'https://www.linkedin.com/jobs/view/4483501611/' }, { _fetchTexte: s.f }), null);
  assert.equal(await recupererDescription({ url: 'https://www.welcometothejungle.com/fr/companies/a/jobs/b' }, { _fetchTexte: s.f }), null);
  assert.deepEqual(s.appels, [], 'aucun appel réseau vers un hôte restreint');
  assert.equal(await recupererDescription({ url: 'https://jobs.example.com/a' }, { _fetchTexte: s.f }), 'Missions');
  assert.deepEqual(s.appels, ['https://jobs.example.com/a']);

  const mod = { matchesUrl: u => u.startsWith('https://jobs.example.com/'), descriptionFor: async () => 'par le crochet' };
  assert.equal(await recupererDescription({ url: 'https://jobs.example.com/b' }, { actives: [{ id: 'x', mod }], _fetchTexte: s.f }), 'par le crochet');
  assert.equal(s.appels.length, 1, 'le crochet remplace la lecture générique');
});

test('liveness : WTTJ désactivé n\'est pas vérifié ; activé, tout passe par le transport injecté', async () => {
  const url = 'https://www.welcometothejungle.com/fr/companies/acme/jobs/chargee-de-communication';
  const appels = [];
  // /api/env répond avec des identifiants FACTICES valides : le test ne dépend
  // d'aucun repli local (.env), et l'index Algolia répond ensuite en erreur.
  const _fetch = async (u) => {
    appels.push(String(u));
    if (String(u).includes('/api/env')) {
      return new Response('window.env = {"PUBLIC_ALGOLIA_APPLICATION_ID":"APPTEST123","PUBLIC_ALGOLIA_API_KEY_CLIENT":"cle0factice0de0test0000000000000"};', { status: 200 }); // gitleaks:allow (valeur factice, pas une vraie clé)
    }
    return new Response('{}', { status: 500 });
  };
  // Le fetch global lève : un appel réseau par un chemin non injecté ferait échouer le test
  // (constat Codex 27 : les identifiants WTTJ partaient par le fetch global).
  const global = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error('appel réseau non injecté'); };
  wttj._viderCacheCreds();
  try {
    const r = await verifierOffre(url, { actives: [], _fetch });
    assert.equal(r.etat, 'incertaine');
    assert.match(r.raison, /restreinte ou inactive/);
    assert.deepEqual(appels, [], 'aucun appel quand WTTJ est inactif');

    assert.equal(crochetPour(url, [{ id: 'wttj', mod: wttj }], 'etatOffre'), wttj.etatOffre);
    const r2 = await verifierOffre(url, { actives: [{ id: 'wttj', mod: wttj }], _fetch });
    assert.equal(r2.etat, 'incertaine');
    assert.match(appels[0], /welcometothejungle\.com\/api\/env/, 'identifiants lus par le transport injecté');
    assert.match(appels[1], /algolia\.net/, 'puis l\'index, toujours par le transport injecté');
    assert.ok(appels.every(u => !u.includes('welcometothejungle.com/fr/companies')), 'jamais la page elle-même');
  } finally {
    globalThis.fetch = global;
    wttj._viderCacheCreds();
  }
});

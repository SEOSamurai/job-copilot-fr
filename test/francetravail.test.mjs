import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { versOffre, parametresRecherche, lireIdentifiants, scan, etatOffre, estUrlFranceTravail } from '../providers/francetravail.mjs';

const OFFRE = {
  id: '201ABCD',
  intitule: 'Chargé de communication (H/F)',
  entreprise: { nom: 'ACME' },
  lieuTravail: { libelle: '75 - Paris 8e Arrondissement' },
  origineOffre: { origine: '2', partenaires: [{ nom: 'APEC', url: 'https://www.apec.fr/x' }] },
};

// --- Conversion ---

test('versOffre: format commun, partenaire gardé dans la source', () => {
  const o = versOffre(OFFRE, 'communication', new Date('2026-11-03T08:00:00Z'));
  assert.deepEqual(o, {
    titre: 'Chargé de communication (H/F)',
    entreprise: 'ACME',
    lieu: '75 - Paris 8e Arrondissement',
    url: 'https://candidat.francetravail.fr/offres/recherche/detail/201ABCD',
    source: 'francetravail/apec',
    query: 'communication',
    date_scan: '2026-11-03',
  });
});

test('versOffre: offre France Travail directe, entreprise anonyme', () => {
  const o = versOffre({ id: '1', intitule: 'X', origineOffre: { origine: '1' } }, 'q');
  assert.equal(o.source, 'francetravail');
  assert.equal(o.entreprise, '');
});

test('parametresRecherche: débutant → experience=1, fenêtre 7 jours, tri par date', () => {
  const p = parametresRecherche('brand manager', { experience: 'debutant' });
  assert.equal(p.get('motsCles'), 'brand manager');
  assert.equal(p.get('experience'), '1');
  assert.equal(p.get('publieeDepuis'), '7');
  assert.equal(p.get('range'), '0-49');
  assert.equal(parametresRecherche('x').get('experience'), null);
});

// --- Identifiants ---

test('lireIdentifiants: lus depuis .env sans toucher process.env', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'jfa-ft-'));
  try {
    const envFile = join(dir, '.env');
    await writeFile(envFile, 'FRANCE_TRAVAIL_CLIENT_ID=abc\nFRANCE_TRAVAIL_CLIENT_SECRET=s3cr3t\n');
    assert.deepEqual(lireIdentifiants({ envFile, env: {} }), { clientId: 'abc', clientSecret: 's3cr3t' });
    assert.equal(process.env.FRANCE_TRAVAIL_CLIENT_SECRET, undefined);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('lireIdentifiants: absents → erreur qui dit quoi remplir', () => {
  assert.throws(() => lireIdentifiants({ envFile: join(tmpdir(), 'absent.env'), env: {} }), /FRANCE_TRAVAIL_CLIENT_ID/);
});

// --- Appels (fetch injecté) ---

const reponse = (status, body) => ({ status, ok: status >= 200 && status < 300, json: async () => body, text: async () => JSON.stringify(body) });

test('scan: jeton puis recherche, 204 ignoré, doublons retirés', async () => {
  process.env.FRANCE_TRAVAIL_CLIENT_ID = 'id';
  process.env.FRANCE_TRAVAIL_CLIENT_SECRET = 'secret';
  try {
    const appels = [];
    const _fetch = async (url, opts) => {
      appels.push(url);
      if (url.includes('access_token')) {
        assert.match(String(opts.body), /grant_type=client_credentials/);
        return reponse(200, { access_token: 'tok', expires_in: 1499 });
      }
      assert.equal(opts.headers.Authorization, 'Bearer tok');
      if (url.includes('motsCles=vide')) return reponse(204, null);
      return reponse(206, { resultats: [OFFRE, OFFRE] });
    };
    const r = await scan(['communication', 'vide'], {}, { _fetch });
    assert.equal(r.length, 1);
    assert.equal(r[0].source, 'francetravail/apec');
  } finally {
    delete process.env.FRANCE_TRAVAIL_CLIENT_ID;
    delete process.env.FRANCE_TRAVAIL_CLIENT_SECRET;
  }
});

test('etatOffre: 200 ouverte, 204/404 expirée, URL étrangère incertaine', async () => {
  const url = 'https://candidat.francetravail.fr/offres/recherche/detail/201ABCD';
  assert.ok(estUrlFranceTravail(url));
  // Le jeton du test précédent est en cache : seul l'appel offre est simulé.
  const avec = status => async u => (u.includes('access_token') ? reponse(200, { access_token: 't', expires_in: 1499 }) : reponse(status, {}));
  assert.equal((await etatOffre(url, { _fetch: avec(200) })).etat, 'ouverte');
  assert.equal((await etatOffre(url, { _fetch: avec(204) })).etat, 'expirée');
  assert.equal((await etatOffre(url, { _fetch: avec(404) })).etat, 'expirée');
  assert.equal((await etatOffre(url, { _fetch: avec(503) })).etat, 'incertaine');
  assert.equal((await etatOffre('https://exemple.fr/1')).etat, 'incertaine');
});


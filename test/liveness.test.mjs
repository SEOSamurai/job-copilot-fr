import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classerPage, normaliser, marquerExpirees, verifierOffre, aVerifier } from '../liveness.mjs';
import { parseJobUrl } from '../providers/wttj.mjs';

// Corps de page assez long pour ne pas être lu comme « page vide ».
const page = bandeau => `<html><body><h1>Chargé de communication</h1><p>${'Description du poste et des missions. '.repeat(10)}</p><div>${bandeau}</div></body></html>`;

// --- Classement d'une réponse ---

test('classerPage: 404 et 410 → expirée', () => {
  assert.equal(classerPage({ status: 404 }).etat, 'expirée');
  assert.equal(classerPage({ status: 410 }).etat, 'expirée');
});

test('classerPage: anti-bot, blocage, panne → incertaine, jamais expirée', () => {
  for (const status of [202, 401, 403, 429, 500, 503]) {
    assert.equal(classerPage({ status, html: page('') }).etat, 'incertaine', `HTTP ${status}`);
  }
});

test('classerPage: page vide (rendue en JS) → incertaine', () => {
  assert.equal(classerPage({ status: 200, html: '<div id="root"></div>' }).etat, 'incertaine');
});

test('classerPage: bandeaux de clôture FR et EN → expirée', () => {
  const bandeaux = [
    'Cette offre n’est plus disponible.', // apostrophe typographique (WTTJ)
    "Cette offre d'emploi a expiré sur Indeed",
    'Ce poste n\'est plus à pourvoir',
    'Annonce déjà pourvue',
    'Les candidatures sont closes',
    'No longer accepting applications',
    'This job has expired',
    'This position has been filled',
  ];
  for (const b of bandeaux) assert.equal(classerPage({ status: 200, html: page(b) }).etat, 'expirée', b);
});

test('classerPage: offre vivante, y compris « poste à pourvoir » et « closed-loop » → ouverte', () => {
  const vivants = [
    'Poste à pourvoir dès que possible',
    'Expérience en contrôle closed-loop appréciée. This role is closed-loop control.',
    'Filtrer : masquer les offres expirées',
  ];
  for (const b of vivants) assert.equal(classerPage({ status: 200, html: page(b) }).etat, 'ouverte', b);
});

test('normaliser: accents retirés, apostrophes ramenées à ASCII', () => {
  assert.equal(normaliser('Offre EXPIRÉE n’est'), "offre expiree n'est");
});

// --- Réseau (fetch injecté) ---

test('verifierOffre: une erreur réseau rend incertaine, sans lever', async () => {
  const _fetch = async () => { throw new Error('ECONNRESET'); };
  const r = await verifierOffre('https://exemple.fr/offre/1', { _fetch });
  assert.equal(r.etat, 'incertaine');
});

test('verifierOffre: URL absente → incertaine', async () => {
  assert.equal((await verifierOffre('')).etat, 'incertaine');
});

test('verifierOffre: 200 avec bandeau → expirée', async () => {
  const _fetch = async () => ({ status: 200, text: async () => page('Cette offre a expiré') });
  assert.equal((await verifierOffre('https://exemple.fr/offre/1', { _fetch })).etat, 'expirée');
});

// --- Mise à jour du pipeline ---

test('marquerExpirees: seules les lignes `nouvelle` ciblées changent', () => {
  const tsv = [
    'date\tentreprise\tposte\tlieu\turl\tsource\tquery\tstatut',
    '2026-10-01\tA\tP1\tParis\thttps://a/1\twttj\tq\tnouvelle',
    '2026-10-02\tB\tP2\tLyon\thttps://b/2\twttj\tq\tnouvelle',
    '2026-10-03\tC\tP3\tLille\thttps://a/1\twttj\tq\tévaluée',
    '',
  ].join('\n');
  const out = marquerExpirees(tsv, ['https://a/1']).split('\n');
  assert.match(out[1], /\texpirée$/);
  assert.match(out[2], /\tnouvelle$/);
  assert.match(out[3], /\tévaluée$/, 'une offre déjà évaluée ne repasse pas en expirée');
  assert.equal(out.length, 5, 'la ligne vide finale est conservée');
});

test('aVerifier: nouvelles avec URL, âge minimum, plus récentes d\'abord, plafonnées', () => {
  const l = (date, statut = 'nouvelle', url = `https://x/${date}`) => [date, 'E', 'P', 'L', url, 'wttj', 'q', statut];
  const lignes = [l('2026-10-20'), l('2026-11-02'), l('2026-10-31'), l('2026-10-25', 'évaluée'), l('2026-10-28', 'nouvelle', '')];
  const auj = new Date('2026-11-03T08:00:00Z');
  assert.deepEqual(aVerifier(lignes, { ageMin: 3, aujourdhui: auj }).map(c => c[0]), ['2026-10-31', '2026-10-20']);
  assert.deepEqual(aVerifier(lignes, { aujourdhui: auj }).map(c => c[0]), ['2026-11-02', '2026-10-31', '2026-10-20']);
  assert.equal(aVerifier(lignes, { max: 1, aujourdhui: auj }).length, 1);
});

// --- WTTJ : URL d'offre ---

test('parseJobUrl: extrait entreprise et slug, ignore le reste', () => {
  assert.deepEqual(
    parseJobUrl('https://www.welcometothejungle.com/fr/companies/elis-france/jobs/chef-de-projet_puteaux?q=1'),
    { org: 'elis-france', slug: 'chef-de-projet_puteaux' },
  );
  assert.equal(parseJobUrl('https://www.apec.fr/candidat/offre/123'), null);
  assert.equal(parseJobUrl('https://welcometothejungle.com.evil.fr/companies/a/jobs/b'), null);
});

// France Travail — API officielle « Offres d'emploi v2 » (francetravail.io).
//
// POURQUOI : France Travail publie
// une API ouverte, gratuite, qui agrège ses propres offres ET celles de
// partenaires (dont une partie des offres APEC). C'est la voie propre :
// authentifiée, documentée, sans anti-robot à contourner.
//
// Identifiants : une application créée sur francetravail.io, abonnée à l'API
// « Offres d'emploi v2 ». Client ID et secret dans `.env` (gitignoré) :
//   FRANCE_TRAVAIL_CLIENT_ID=…
//   FRANCE_TRAVAIL_CLIENT_SECRET=…
// Lus avec dotenv.parse, SANS les injecter dans process.env : le scan enchaîne
// le tri (triage.mjs), qui lance l'agent ; un secret de plus dans l'env n'a
// rien à y faire.

import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

// Identifiant de la source, vérifié par le registre de scan.mjs (= nom de fichier, tirets → _).
export const id = 'francetravail';

const PROVIDER_NAME = 'francetravail';
const TOKEN_URL = 'https://entreprise.francetravail.fr/connexion/oauth2/access_token?realm=%2Fpartenaire';
const SEARCH_URL = 'https://api.francetravail.io/partenaire/offresdemploi/v2/offres/search';
const OFFRE_URL = 'https://api.francetravail.io/partenaire/offresdemploi/v2/offres';
const SCOPE = 'api_offresdemploiv2 o2dsoffre';
const DETAIL_URL = id => `https://candidat.francetravail.fr/offres/recherche/detail/${encodeURIComponent(id)}`;
const PAR_REQUETE = 50;   // range=0-49 : 150 maximum par appel côté API
const PUBLIEE_DEPUIS = 7; // jours ; valeurs admises par l'API : 1, 3, 7, 14, 31

const ENV_FILE = join(dirname(fileURLToPath(import.meta.url)), '..', '.env');

/** Identifiants depuis `.env` (ou l'environnement, pour les tests). */
export function lireIdentifiants({ envFile = ENV_FILE, env = process.env } = {}) {
  const fichier = existsSync(envFile) ? dotenv.parse(readFileSync(envFile)) : {};
  const clientId = fichier.FRANCE_TRAVAIL_CLIENT_ID || env.FRANCE_TRAVAIL_CLIENT_ID || '';
  const clientSecret = fichier.FRANCE_TRAVAIL_CLIENT_SECRET || env.FRANCE_TRAVAIL_CLIENT_SECRET || '';
  if (!clientId || !clientSecret) {
    throw new Error('identifiants absents : renseigner FRANCE_TRAVAIL_CLIENT_ID et FRANCE_TRAVAIL_CLIENT_SECRET dans .env (voir .env.example)');
  }
  return { clientId, clientSecret };
}

let jeton = null;

/** Jeton OAuth2 client_credentials, réutilisé jusqu'à 1 min avant expiration. */
export async function obtenirJeton({ _fetch = fetch, ids = null } = {}) {
  if (jeton && Date.now() < jeton.expire) return jeton.valeur;
  const { clientId, clientSecret } = ids ?? lireIdentifiants();
  const res = await _fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'client_credentials', client_id: clientId, client_secret: clientSecret, scope: SCOPE }),
  });
  if (!res.ok) {
    // Le corps d'erreur OAuth est court et ne contient pas le secret.
    const detail = (await res.text()).slice(0, 200);
    throw new Error(`authentification France Travail refusée (HTTP ${res.status}) : ${detail}`);
  }
  const data = await res.json();
  jeton = { valeur: data.access_token, expire: Date.now() + Math.max(0, (data.expires_in ?? 600) - 60) * 1000 };
  return jeton.valeur;
}

/**
 * Convertit une offre de l'API au format commun des providers. PURE.
 * Une offre relayée d'un partenaire (APEC, Indeed…) garde le nom du
 * partenaire dans `source` (« francetravail/apec ») : on sait d'où elle vient.
 */
export function versOffre(o, query, aujourdhui = new Date()) {
  const partenaire = o.origineOffre?.partenaires?.[0]?.nom;
  return {
    titre: o.intitule || '',
    entreprise: o.entreprise?.nom || '',
    lieu: o.lieuTravail?.libelle || '',
    url: o.id ? DETAIL_URL(o.id) : (o.origineOffre?.urlOrigine || ''),
    source: partenaire ? `${PROVIDER_NAME}/${String(partenaire).toLowerCase().replace(/[^a-z0-9]+/g, '-')}` : PROVIDER_NAME,
    query,
    date_scan: aujourdhui.toISOString().split('T')[0],
  };
}

/** Paramètres de recherche pour une requête. PURE. */
export function parametresRecherche(query, filters = {}) {
  const p = new URLSearchParams({
    motsCles: query,
    range: `0-${PAR_REQUETE - 1}`,
    publieeDepuis: String(PUBLIEE_DEPUIS),
    sort: '1', // date de création décroissante
  });
  // experience : 1 = moins d'un an, 2 = 1 à 3 ans, 3 = plus de 3 ans
  if (filters.experience === 'debutant') p.set('experience', '1');
  return p;
}

export async function scan(queries, filters = {}, { _fetch = fetch } = {}) {
  const token = await obtenirJeton({ _fetch });
  const results = [];
  for (const query of queries) {
    try {
      const res = await _fetch(`${SEARCH_URL}?${parametresRecherche(query, filters)}`, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      });
      // 204 = aucune offre ; 206 = résultats partiels (pagination), normal.
      if (res.status === 204) continue;
      if (!res.ok) {
        console.error(`[${PROVIDER_NAME}] API ${res.status} pour "${query}"`);
        continue;
      }
      const data = await res.json();
      for (const o of data.resultats || []) results.push(versOffre(o, query));
    } catch (err) {
      console.error(`[${PROVIDER_NAME}] Erreur sur "${query}": ${err.message}`);
    }
    await new Promise(r => setTimeout(r, 300)); // l'API limite le débit par seconde
  }
  return dedup(results);
}

function dedup(results) {
  const seen = new Set();
  return results.filter(r => {
    const key = r.url || `${r.entreprise}-${r.titre}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * Vivacité d'une offre France Travail (JFA-036) : l'API rend l'offre si elle
 * est en ligne, 204/404 sinon. Ne lève jamais.
 */
export async function etatOffre(url, { _fetch = fetch } = {}) {
  const m = String(url ?? '').match(/candidat\.francetravail\.fr\/offres\/recherche\/detail\/([A-Za-z0-9]+)/);
  if (!m) return { etat: 'incertaine', raison: 'URL France Travail non reconnue' };
  try {
    const token = await obtenirJeton({ _fetch });
    const res = await _fetch(`${OFFRE_URL}/${m[1]}`, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } });
    if (res.status === 200) return { etat: 'ouverte', raison: "toujours publiée sur l'API France Travail" };
    if (res.status === 204 || res.status === 404) return { etat: 'expirée', raison: `retirée de France Travail (HTTP ${res.status})` };
    return { etat: 'incertaine', raison: `API France Travail HTTP ${res.status}` };
  } catch (err) {
    return { etat: 'incertaine', raison: `API France Travail : ${err.message}` };
  }
}

export const estUrlFranceTravail = url => /candidat\.francetravail\.fr\/offres\/recherche\/detail\//.test(String(url ?? ''));

/** Crochet de la politique de sources (sources.mjs). PURE. */
export const matchesUrl = estUrlFranceTravail;

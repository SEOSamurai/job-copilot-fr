import { existsSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { pickUserAgent } from './_browser.mjs';

// Identifiant de la source, vérifié par le registre de scan.mjs (= nom de fichier, tirets → _).
export const id = 'wttj';

const PROVIDER_NAME = 'wttj';
const ALGOLIA_INDEX = 'wk_cms_jobs_production';
const WTTJ_BASE = 'https://www.welcometothejungle.com/fr/companies';
// Identifiants Algolia publics du site WTTJ. Ils tournent : on les relit à
// chaque scan depuis /api/env (ce que fait le site lui-même).
const ENV_URL = 'https://www.welcometothejungle.com/api/env';
const ENV_FILE = join(dirname(fileURLToPath(import.meta.url)), '..', '.env');

/**
 * Repli FACULTATIF si /api/env est injoignable : WTTJ_ALGOLIA_APP_ID et
 * WTTJ_ALGOLIA_API_KEY, dans .env ou l'environnement. Jamais en dur dans le
 * code : même publique, une clé d'un tiers n'a rien à faire dans un dépôt
 * (gitleaks la signalait). Sans repli, WTTJ est simplement ignoré, et le dit.
 */
export function credsDeRepli({ envFile = ENV_FILE, env = process.env } = {}) {
  const fichier = existsSync(envFile) ? dotenv.parse(readFileSync(envFile)) : {};
  const appId = fichier.WTTJ_ALGOLIA_APP_ID || env.WTTJ_ALGOLIA_APP_ID || '';
  const apiKey = fichier.WTTJ_ALGOLIA_API_KEY || env.WTTJ_ALGOLIA_API_KEY || '';
  return appId && apiKey ? { appId, apiKey } : null;
}

// /api/env renvoie du JS (`window.env = {...}`), pas du JSON pur : on isole
// l'objet, puis on valide la forme des deux valeurs avant de s'en servir
// (l'app id entre dans un nom d'hôte).
export function parseEnv(text) {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1 || end <= start) throw new Error('/api/env sans objet JSON');
  const env = JSON.parse(text.slice(start, end + 1));
  const appId = String(env.PUBLIC_ALGOLIA_APPLICATION_ID ?? '').trim();
  const apiKey = String(env.PUBLIC_ALGOLIA_API_KEY_CLIENT ?? '').trim();
  if (!/^[A-Z0-9]{6,16}$/i.test(appId)) throw new Error(`app id Algolia inattendu "${appId}"`);
  if (!/^[a-z0-9]{16,64}$/i.test(apiKey)) throw new Error('clé Algolia de forme inattendue');
  return { appId, apiKey };
}

// Mémorisés pour la durée d'un passage : la vérification de vivacité appelle
// etatOffre() une fois par offre, inutile de relire /api/env à chaque fois.
// Courte durée, puisque les identifiants tournent.
const CREDS_TTL_MS = 10 * 60 * 1000;
let credsCache = null;

// Le transport (`_fetch`) est injecté sur TOUTE la chaîne, identifiants compris
// (constat Codex 27) : un test ou une démo hors ligne qui passe un faux `fetch`
// ne doit jamais voir partir une vraie requête par un chemin oublié.
async function fetchCreds({ _fetch = fetch } = {}) {
  if (credsCache && Date.now() - credsCache.at < CREDS_TTL_MS) return credsCache.creds;
  const { creds, repli } = await lireCreds({ _fetch });
  if (!repli) credsCache = { creds, at: Date.now() };
  return creds;
}

/** Vide le cache des identifiants (tests). */
export function _viderCacheCreds() { credsCache = null; }

async function lireCreds({ _fetch = fetch } = {}) {
  try {
    // Pas de User-Agent navigateur ici : sur cet endpoint, l'anti-bot de WTTJ
    // répond 202 avec un corps vide à un UA de navigateur (challenge JS), et
    // sert bien le payload au UA par défaut de Node (vérifié 2026-11-03).
    const response = await _fetch(ENV_URL, {
      headers: { 'Referer': 'https://www.welcometothejungle.com/' },
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return { creds: parseEnv(await response.text()), repli: false };
  } catch (err) {
    const repli = credsDeRepli();
    if (!repli) throw new Error(`identifiants Algolia illisibles (${err.message}) et aucun repli (WTTJ_ALGOLIA_APP_ID / WTTJ_ALGOLIA_API_KEY dans .env)`);
    console.error(`[${PROVIDER_NAME}] Identifiants Algolia illisibles (${err.message}), repli sur .env`);
    return { creds: repli, repli: true };
  }
}

export async function scan(queries, filters = {}, { _fetch = fetch } = {}) {
  const results = [];
  const { appId, apiKey } = await fetchCreds({ _fetch });
  const algoliaUrl = `https://${appId.toLowerCase()}-dsn.algolia.net/1/indexes/${ALGOLIA_INDEX}/query`;

  for (const query of queries) {
    try {
      const algoliaFilters = buildFilters(filters);
      const response = await _fetch(algoliaUrl, {
        method: 'POST',
        headers: {
          'x-algolia-application-id': appId,
          'x-algolia-api-key': apiKey,
          'Content-Type': 'application/json',
          'Referer': 'https://www.welcometothejungle.com/',
          'Origin': 'https://www.welcometothejungle.com',
          'User-Agent': pickUserAgent(),
        },
        body: JSON.stringify({
          query,
          hitsPerPage: 20,
          filters: algoliaFilters,
        }),
      });

      if (!response.ok) {
        console.error(`[${PROVIDER_NAME}] API ${response.status} pour "${query}"`);
        continue;
      }

      const data = await response.json();

      for (const hit of data.hits || []) {
        const orgSlug = hit.organization?.slug || '';
        const jobSlug = hit.slug || '';
        const url = orgSlug && jobSlug
          ? `${WTTJ_BASE}/${orgSlug}/jobs/${jobSlug}`
          : '';

        results.push({
          titre: hit.name || '',
          entreprise: hit.organization?.name || '',
          lieu: hit.office_city || '',
          url,
          source: PROVIDER_NAME,
          query,
          date_scan: new Date().toISOString().split('T')[0],
        });
      }
    } catch (err) {
      console.error(`[${PROVIDER_NAME}] Erreur sur "${query}": ${err.message}`);
    }

    await new Promise(r => setTimeout(r, 500));
  }

  return dedup(results);
}

function buildFilters(filters) {
  // Les offres IA sont souvent rédigées en anglais : `language:fr` les écartait
  // toutes pour le domaine ia. On le garde pour le marketing (offres FR).
  // Sans lui, il faut borner au pays (l'index couvre aussi UK/US).
  const parts = [filters.domaine === 'ia' ? 'offices.country_code:FR' : 'language:fr'];

  if (filters.contract && Array.isArray(filters.contract)) {
    const contractFilters = filters.contract
      .map(c => `contract_type_names.fr:"${c}"`)
      .join(' OR ');
    if (contractFilters) parts.push(`(${contractFilters})`);
  }

  return parts.join(' AND ');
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

/** Extrait `{org, slug}` d'une URL d'offre WTTJ, ou null. PURE. */
export function parseJobUrl(url) {
  try {
    const u = new URL(url);
    if (!/(^|\.)welcometothejungle\.com$/i.test(u.hostname)) return null;
    const m = u.pathname.match(/\/companies\/([^/]+)\/jobs\/([^/?#]+)/);
    return m ? { org: decodeURIComponent(m[1]), slug: decodeURIComponent(m[2]) } : null;
  } catch {
    return null;
  }
}

/** Crochet de la politique de sources (sources.mjs). PURE. */
export const matchesUrl = url => parseJobUrl(url) !== null;

/**
 * Vivacité d'une offre WTTJ (JFA-036). Les pages d'offre répondent 403 à un
 * client sans navigateur ; on interroge donc l'index Algolia public (celui du
 * scan), qui ne contient que les offres en ligne : l'offre y est, ou elle a été
 * retirée. Rend aussi la date de publication, utile au bloc légitimité.
 * Ne lève jamais : un échec rend `incertaine`.
 */
export async function etatOffre(url, { _fetch = fetch } = {}) {
  const job = parseJobUrl(url);
  if (!job) return { etat: 'incertaine', raison: 'URL WTTJ non reconnue' };
  if (!/^[a-z0-9-]+$/i.test(job.org)) return { etat: 'incertaine', raison: 'entreprise WTTJ illisible' };
  try {
    const { appId, apiKey } = await fetchCreds({ _fetch });
    const response = await _fetch(`https://${appId.toLowerCase()}-dsn.algolia.net/1/indexes/${ALGOLIA_INDEX}/query`, {
      method: 'POST',
      headers: {
        'x-algolia-application-id': appId,
        'x-algolia-api-key': apiKey,
        'Content-Type': 'application/json',
        'Referer': 'https://www.welcometothejungle.com/',
      },
      // `slug` n'est pas filtrable sur cet index, `organization.slug` l'est :
      // on liste les offres en ligne de l'entreprise et on cherche la nôtre.
      body: JSON.stringify({
        query: '',
        filters: `organization.slug:"${job.org}"`,
        hitsPerPage: 1000,
        attributesToRetrieve: ['slug', 'published_at'],
      }),
    });
    if (!response.ok) return { etat: 'incertaine', raison: `Algolia HTTP ${response.status}` };
    const data = await response.json();
    const hit = (data.hits || []).find(h => h.slug === job.slug);
    if (hit) {
      return {
        etat: 'ouverte',
        raison: 'toujours dans l\'index WTTJ',
        publieLe: hit.published_at ? String(hit.published_at).slice(0, 10) : null,
      };
    }
    return {
      etat: 'expirée',
      raison: data.nbHits
        ? `retirée de l'index WTTJ (${data.nbHits} autre(s) offre(s) en ligne chez ${job.org})`
        : `plus aucune offre de ${job.org} dans l'index WTTJ`,
    };
  } catch (err) {
    return { etat: 'incertaine', raison: `Algolia : ${err.message}` };
  }
}

export async function verify(url, { _fetch = fetch } = {}) {
  try {
    const response = await _fetch(url, { method: 'HEAD', redirect: 'follow' });
    return response.ok;
  } catch {
    return false;
  }
}

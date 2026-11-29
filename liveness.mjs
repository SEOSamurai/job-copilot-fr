// Vivacité des offres (JFA-036) — l'annonce est-elle encore ouverte ?
//
// PROBLÈME : la veille empile des offres pendant des semaines. Une offre
// pourvue ou retirée reste `nouvelle` dans le pipeline, et on peut payer une
// évaluation complète (+ CV + lettre) pour un poste qui n'existe plus. Le
// pipeline ne marquait `expirée` que sur l'âge (30 jours), ce qui rate les
// offres closes au bout d'une semaine et garde des offres longues encore vivantes.
//
// SOLUTION (idée reprise de career-ops, `liveness-core.mjs`, MIT) : un GET de
// la page, sans LLM ni navigateur, puis un classement prudent :
//   - `expirée`    : HTTP 404/410, ou un bandeau de clôture explicite ;
//   - `incertaine` : tout ce qu'on ne sait pas lire (anti-bot, 403, 5xx,
//                    timeout, page vide). Jamais compté comme expiré ;
//   - `ouverte`    : page servie, aucun signal de clôture.
// Le biais est volontaire : une fausse `expirée` fait perdre une vraie offre,
// une fausse `ouverte` coûte au pire une évaluation.
//
// Usage :
//   node liveness.mjs <url>                        une offre, JSON sur stdout
//   node liveness.mjs [--profil <slug>] [--max 30] [--age-min <jours>] [--dry]
//       vérifie les offres `nouvelle` de la veille (tous les profils par
//       défaut, les plus récentes d'abord) et passe les closes en `expirée`.
//       Lancé automatiquement par `scan.mjs --triage` (tâche du matin) avec
//       `--age-min 3`, avant le tri, pour que le tri ne note pas d'offres closes.

import { readFile, writeFile, rename } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { listProfiles, resolveProfile } from './profiles.mjs';
import { sourcesActives, crochetPour, hoteRestreint } from './sources.mjs';

const MAX_PAR_RUN = 30;
const PAUSE_MS = 400;

// Texte comparé sans accents, apostrophes typographiques ramenées à « ' »
// (WTTJ écrit « n’est plus disponible » avec U+2019), espaces compactés.
// Classes écrites en points de code : un caractère combinant littéral dans le
// source est invisible à la relecture.
const APOSTROPHES = new RegExp(`[${String.fromCodePoint(0x2018, 0x2019, 0x02bc, 0x00b4)}\`]`, 'g');
export function normaliser(texte) {
  return String(texte ?? '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(APOSTROPHES, "'")
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

/** HTML → texte visible approximatif (scripts et styles retirés). PURE. */
export function htmlVersTexte(html) {
  return String(html ?? '')
    .replace(/<(script|style|noscript)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;|&#160;/g, ' ')
    .replace(/&#39;|&apos;|&rsquo;/g, "'")
    .replace(/&amp;/g, '&');
}

// Bandeaux de clôture, sur texte normalisé. Chaque motif exige un sujet
// (« offre », « poste », « annonce », « job »…) : « expiré » seul apparaît
// aussi dans des filtres ou des FAQ de pages bien vivantes.
export const MOTIFS_EXPIREE = [
  /(?:offre|annonce)(?: d'emploi)? (?:a )?expiree?\b/,
  /(?:offre|annonce)(?: d'emploi)? n'est plus (?:disponible|en ligne|active|accessible|valable)/,
  /ce poste n'est plus (?:disponible|a pourvoir|ouvert)/,
  /(?:offre|poste|annonce) (?:deja |a deja ete |a ete )?pourvue?\b/,
  /candidatures? (?:sont |est )?(?:closes?|cloturees?|fermees?)\b/,
  /recrutement (?:est )?(?:clos|termine|cloture)\b/,
  /job (?:is )?no longer (?:available|open)/,
  /no longer accepting applications/,
  /this job (?:posting )?has expired/,
  /this (?:job|role|position)(?: listing)? is closed\b(?!-)/,
  /(?:position|role|job) (?:has been|is) filled/,
];

/**
 * Classe une réponse HTTP. PURE.
 * @param {{status:number, html?:string}} page
 * @returns {{etat:'ouverte'|'expirée'|'incertaine', raison:string}}
 */
export function classerPage({ status, html = '' }) {
  if (status === 404 || status === 410) return { etat: 'expirée', raison: `HTTP ${status}` };
  // 202 = challenge anti-bot (WTTJ), 401/403/429 = bloqué, 5xx = panne : on ne
  // sait pas. Surtout ne pas conclure « expirée ».
  if (status !== 200) return { etat: 'incertaine', raison: `HTTP ${status}` };
  const texte = normaliser(htmlVersTexte(html));
  if (texte.trim().length < 200) return { etat: 'incertaine', raison: 'page vide ou rendue en JavaScript' };
  const motif = MOTIFS_EXPIREE.find(m => m.test(texte));
  if (motif) {
    const extrait = texte.match(motif)[0];
    return { etat: 'expirée', raison: `bandeau « ${extrait} »` };
  }
  return { etat: 'ouverte', raison: 'page servie, aucun signal de clôture' };
}

/**
 * Vérifie une URL d'offre. Ne lève jamais : un échec réseau rend `incertaine`.
 * Politique de sources unique (sources.mjs) : une URL reconnue par un provider
 * ACTIF passe par son crochet `etatOffre` (WTTJ par son index public, France
 * Travail par son API) ; une URL d'hôte restreint n'est jamais lue par le code
 * générique et reste `incertaine` (on ne contourne aucun anti-robot) ; les
 * autres sont lues par un GET simple.
 * @param {string} url
 * @param {{ actives?: {id,mod}[], timeoutMs?: number, _fetch?: Function }} [opts]
 */
export async function verifierOffre(url, { actives = [], timeoutMs = 10000, _fetch = fetch } = {}) {
  if (!/^https?:\/\//i.test(String(url ?? ''))) return { etat: 'incertaine', raison: 'URL absente ou invalide' };
  const crochet = crochetPour(url, actives, 'etatOffre');
  // Un provider peut déléguer à la lecture générique (`lireGenerique`) : c'est
  // SON choix, pris dans son fichier, pas celui du code commun.
  if (crochet) return crochet(url, { _fetch, lireGenerique: u => lireGenerique(u, { timeoutMs, _fetch }) });
  if (hoteRestreint(url)) return { etat: 'incertaine', raison: 'source restreinte ou inactive : jamais lue par le code générique' };
  return lireGenerique(url, { timeoutMs, _fetch });
}

/** GET simple de la page, classée par `classerPage`. Ne lève jamais. */
async function lireGenerique(url, { timeoutMs = 10000, _fetch = fetch } = {}) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  try {
    // Pas de User-Agent de navigateur : certains anti-bots (WTTJ) répondent par
    // un challenge vide à un UA de navigateur, et servent la page au UA de Node.
    const res = await _fetch(url, { redirect: 'follow', signal: ac.signal });
    const html = res.status === 200 ? await res.text() : '';
    return classerPage({ status: res.status, html });
  } catch (e) {
    return { etat: 'incertaine', raison: ac.signal.aborted ? 'timeout' : `réseau : ${e.message}` };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Passe en `expirée` les lignes `nouvelle` du pipeline dont l'URL est dans
 * `urlsExpirees`. Les autres lignes sont rendues à l'identique. PURE.
 */
export function marquerExpirees(contenu, urlsExpirees) {
  const cibles = new Set(urlsExpirees);
  return contenu.split('\n').map((ligne, i) => {
    if (i === 0 || !ligne.trim()) return ligne;
    const cols = ligne.replace(/\r$/, '').split('\t');
    // Colonnes : date entreprise poste lieu url source query statut
    if (cols[7] === 'nouvelle' && cibles.has(cols[4])) {
      cols[7] = 'expirée';
      return cols.join('\t');
    }
    return ligne;
  }).join('\n');
}

/**
 * Lignes du pipeline à vérifier : `nouvelle`, avec URL, repérées il y a au
 * moins `ageMin` jours, les plus récentes d'abord, au plus `max`. PURE.
 * `ageMin` sert au passage automatique du matin : une offre détectée le jour
 * même est en ligne par construction, la vérifier ne fait que coûter.
 */
export function aVerifier(lignes, { max = MAX_PAR_RUN, ageMin = 0, aujourdhui = new Date() } = {}) {
  const limite = new Date(aujourdhui.getTime() - ageMin * 86400000).toISOString().slice(0, 10);
  return lignes
    .filter(c => c[7] === 'nouvelle' && /^https?:\/\//.test(c[4] ?? '') && String(c[0] ?? '') <= limite)
    .sort((a, b) => String(b[0]).localeCompare(String(a[0])))
    .slice(0, max);
}

async function verifierPipeline(profile, { max = MAX_PAR_RUN, ageMin = 0, dry = false, actives = [] } = {}) {
  if (!existsSync(profile.pipelineFile)) {
    console.log(`  ${profile.slug} : pas de veille (${profile.rel.pipelineFile} absent)`);
    return { verifiees: 0, expirees: 0 };
  }
  const contenu = await readFile(profile.pipelineFile, 'utf-8');
  const lignes = contenu.split('\n').slice(1).filter(Boolean).map(l => l.replace(/\r$/, '').split('\t'));
  const cibles = aVerifier(lignes, { max, ageMin });

  const expirees = [];
  const compte = { ouverte: 0, 'expirée': 0, incertaine: 0 };
  for (const c of cibles) {
    const r = await verifierOffre(c[4], { actives });
    compte[r.etat]++;
    if (r.etat === 'expirée') {
      expirees.push(c[4]);
      console.log(`  ✗ ${c[1]} · ${c[2]} — ${r.raison}`);
    }
    await new Promise(res => setTimeout(res, PAUSE_MS));
  }

  if (expirees.length && !dry) {
    // Écriture atomique : tmp puis rename, pour ne jamais laisser un pipeline
    // tronqué si le process meurt en route.
    const tmp = `${profile.pipelineFile}.tmp`;
    await writeFile(tmp, marquerExpirees(contenu, expirees), 'utf-8');
    await rename(tmp, profile.pipelineFile);
  }
  console.log(`  ${profile.slug} : ${cibles.length} vérifiée(s) · ${compte.ouverte} ouverte(s) · ${compte['expirée']} expirée(s)${dry ? ' (dry, rien écrit)' : ''} · ${compte.incertaine} incertaine(s)`);
  return { verifiees: cibles.length, expirees: expirees.length };
}

export async function run(argv = process.argv.slice(2)) {
  const arg = n => { const i = argv.indexOf(`--${n}`); return i !== -1 ? argv[i + 1] : null; };
  const url = argv.find(a => /^https?:\/\//i.test(a));
  if (url) {
    console.log(JSON.stringify({ url, ...(await verifierOffre(url, { actives: await sourcesActives() })) }, null, 2));
    return;
  }
  const slug = arg('profil');
  const max = Number(arg('max')) || MAX_PAR_RUN;
  const ageMin = Number(arg('age-min')) || 0;
  const dry = argv.includes('--dry');
  const profils = slug ? [resolveProfile(slug)] : await listProfiles();
  console.log(`\n🔎 Vivacité des offres en veille (max ${max} par profil${ageMin ? `, repérées il y a ${ageMin} j ou plus` : ''})\n`);
  const actives = await sourcesActives();
  for (const p of profils) await verifierPipeline(p, { max, ageMin, dry, actives });
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  run().catch(e => { console.error(`Erreur : ${e.message}`); process.exit(1); });
}

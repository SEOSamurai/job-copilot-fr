// Import dans la veille d'offres relevées hors du scan automatique.
//
// POURQUOI : certaines sources ne se lisent pas par un scan automatisé, mais
// une personne peut y relever des offres elle-même. Ce script les ajoute à la
// veille du profil avec
// la MÊME déduplication que scan.mjs (URL, ou clé entreprise+poste+lieu), pour
// qu'une offre déjà vue sur un autre portail ne réapparaisse pas.
//
// Usage :
//   node veille-import.mjs --profil <slug> --source apec --file offres.json [--dry]
// offres.json : [{ "titre", "entreprise", "lieu", "url", "query" }, …]

import { readFile, appendFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolveProfile } from './profiles.mjs';

const PIPELINE_HEADER = 'date\tentreprise\tposte\tlieu\turl\tsource\tquery\tstatut\n';
const HISTORY_HEADER = 'date\tentreprise\tposte\tlieu\turl\tsource\n';

// DOIT rester identique à slugify/offerKey de scan.mjs : c'est la clé de dédup
// partagée entre portails.
function slugify(s) {
  return (s || '')
    .toLowerCase()
    .normalize('NFD').replace(/\p{Diacritic}/gu, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}
export const offerKey = (entreprise, titre, lieu) => `${slugify(entreprise)}|${slugify(titre)}|${slugify(lieu)}`;

// Une cellule TSV ne doit contenir ni tabulation ni retour à la ligne.
const cellule = v => String(v ?? '').replace(/[\t\r\n]+/g, ' ').trim();

/** URLs et clés déjà présentes dans un `scan-history.tsv`. PURE. */
export function indexHistorique(contenu) {
  const urls = new Set();
  const keys = new Set();
  for (const ligne of String(contenu ?? '').replace(/^﻿/, '').split('\n').slice(1)) {
    const p = ligne.replace(/\r$/, '').split('\t');
    if (!p[0]) continue;
    if (p[4]) urls.add(p[4]);
    keys.add(offerKey(p[1], p[2], p[3]));
  }
  return { urls, keys };
}

/**
 * Offres à ajouter : valides (titre + URL http(s)), absentes de l'historique,
 * dédupliquées entre elles. PURE.
 */
export function filtrerNouvelles(offres, historique) {
  const urls = new Set(historique.urls);
  const keys = new Set(historique.keys);
  const nouvelles = [];
  for (const o of Array.isArray(offres) ? offres : []) {
    const url = cellule(o?.url);
    const titre = cellule(o?.titre);
    if (!titre || !/^https?:\/\//i.test(url)) continue;
    const key = offerKey(o.entreprise, titre, o.lieu);
    if (urls.has(url) || keys.has(key)) continue;
    urls.add(url);
    keys.add(key);
    nouvelles.push({ titre, entreprise: cellule(o.entreprise), lieu: cellule(o.lieu), url, query: cellule(o.query) });
  }
  return nouvelles;
}

export async function importer({ profile, source, offres, dry = false, aujourdhui = new Date() }) {
  const historique = existsSync(profile.scanHistoryFile)
    ? indexHistorique(await readFile(profile.scanHistoryFile, 'utf-8'))
    : { urls: new Set(), keys: new Set() };
  const nouvelles = filtrerNouvelles(offres, historique);
  if (dry || !nouvelles.length) return { recues: offres.length, ajoutees: nouvelles.length, nouvelles };

  await mkdir(profile.dir, { recursive: true });
  if (!existsSync(profile.pipelineFile)) await writeFile(profile.pipelineFile, PIPELINE_HEADER, 'utf-8');
  if (!existsSync(profile.scanHistoryFile)) await writeFile(profile.scanHistoryFile, HISTORY_HEADER, 'utf-8');
  const date = aujourdhui.toISOString().slice(0, 10);
  const src = cellule(source);
  await appendFile(profile.pipelineFile,
    nouvelles.map(o => [date, o.entreprise, o.titre, o.lieu, o.url, src, o.query, 'nouvelle'].join('\t')).join('\n') + '\n', 'utf-8');
  await appendFile(profile.scanHistoryFile,
    nouvelles.map(o => [date, o.entreprise, o.titre, o.lieu, o.url, src].join('\t')).join('\n') + '\n', 'utf-8');
  return { recues: offres.length, ajoutees: nouvelles.length, nouvelles };
}

export async function run(argv = process.argv.slice(2)) {
  const arg = n => { const i = argv.indexOf(`--${n}`); return i !== -1 ? argv[i + 1] : null; };
  const slug = arg('profil');
  const source = arg('source');
  const file = arg('file');
  if (!slug || !source || !file) {
    console.error('Usage : node veille-import.mjs --profil <slug> --source <portail> --file offres.json [--dry]');
    process.exit(1);
  }
  const profile = resolveProfile(slug);
  if (!profile.exists) throw new Error(`profil inconnu : ${profile.slug}`);
  const offres = JSON.parse(await readFile(file, 'utf-8'));
  const r = await importer({ profile, source, offres, dry: argv.includes('--dry') });
  console.log(`${r.recues} offre(s) reçue(s) · ${r.ajoutees} nouvelle(s) ${argv.includes('--dry') ? '(dry, rien écrit)' : `→ ${profile.rel.pipelineFile}`}`);
  for (const o of r.nouvelles) console.log(`  + ${o.entreprise || '?'} · ${o.titre} · ${o.lieu}`);
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  run().catch(e => { console.error(`Erreur : ${e.message}`); process.exit(1); });
}

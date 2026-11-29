// Offres d'exemple (démo hors ligne, T5 du plan open source).
//
// Lit `examples/offres/*.txt` : des offres FICTIVES écrites à la main (pas copiées
// de vrais sites : le texte d'une annonce appartient à son auteur). Aucun appel
// réseau. Les URL sont en example.com (RFC 2606), donc sans risque d'être
// confondues avec une vraie annonce.
//
// Format d'un fichier :
//   entreprise: …
//   poste: …
//   lieu: …
//   domaine: marketing | ia
//   ---
//   texte de l'offre
//
// Activé dans la config publique ; désactivé dans la surcharge privée, pour
// qu'une vraie veille ne reçoive jamais d'offres d'exemple.

import { readFile, readdir } from 'node:fs/promises';
import { join, dirname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';

// Identifiant de la source, vérifié par le registre (sources.mjs).
export const id = 'fixtures';

const PROVIDER_NAME = 'fixtures';
export const OFFRES_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'examples', 'offres');
export const URL_BASE = 'https://jobs.example.com/offres/';

/** URL d'une offre d'exemple depuis son nom de fichier. PURE. */
export const urlOffre = file => `${URL_BASE}${basename(file, '.txt')}`;

export const matchesUrl = url => String(url ?? '').startsWith(URL_BASE);

/**
 * Lit un fichier d'offre. Jette si l'en-tête est incomplet. PURE.
 * @returns {{ entreprise, poste, lieu, domaine, texte }}
 */
export function parseOffre(contenu, nom = 'offre') {
  const [tete, ...corps] = String(contenu).replace(/\r\n/g, '\n').split('\n---\n');
  const champs = {};
  for (const ligne of tete.split('\n')) {
    const m = ligne.match(/^(\w+):\s*(.*)$/);
    if (m) champs[m[1]] = m[2].trim();
  }
  for (const c of ['entreprise', 'poste', 'lieu', 'domaine']) {
    if (!champs[c]) throw new Error(`${nom} : champ « ${c} » manquant`);
  }
  if (!corps.length) throw new Error(`${nom} : séparateur --- manquant`);
  return { entreprise: champs.entreprise, poste: champs.poste, lieu: champs.lieu, domaine: champs.domaine, texte: corps.join('\n---\n').trim() };
}

/**
 * Texte d'une offre d'exemple tel qu'il part au chat. Son empreinte identifie le
 * rejeu enregistré (worker/replay.mjs) : la capture et le bouton « Évaluer » du
 * tableau de bord passent tous deux par cette fonction. PURE.
 */
export const texteOffre = o => `${o.poste} · ${o.entreprise} (${o.lieu})\n\n${o.texte}`;

/** Offre d'exemple d'après son URL, ou null. */
export async function offreParUrl(url, { dir = OFFRES_DIR } = {}) {
  return (await lireOffres({ dir })).find(o => o.url === url) ?? null;
}

/** Toutes les offres d'exemple, avec leur URL. */
export async function lireOffres({ dir = OFFRES_DIR } = {}) {
  const files = (await readdir(dir)).filter(f => f.endsWith('.txt')).sort();
  return Promise.all(files.map(async f => ({ ...parseOffre(await readFile(join(dir, f), 'utf-8'), f), url: urlOffre(f) })));
}

/**
 * Contrat d'un provider : les offres du DOMAINE du profil (`filters.domaine`).
 * Les requêtes servent seulement à ce que le scan appelle ce provider ; la
 * première est notée comme requête d'origine.
 */
// En démo, la date est fixée (JFA_DEMO_NOW, posée par scripts/demo.mjs) : les
// offres d'exemple gardent le même âge à chaque lancement (constat Codex 29).
const maintenant = () => (process.env.JFA_DEMO_NOW ? new Date(process.env.JFA_DEMO_NOW) : new Date());

export async function scan(queries, filters = {}, { dir = OFFRES_DIR, aujourdhui = maintenant() } = {}) {
  const date_scan = aujourdhui.toISOString().split('T')[0];
  return (await lireOffres({ dir }))
    .filter(o => !filters.domaine || o.domaine === filters.domaine)
    .map(o => ({
      titre: o.poste, entreprise: o.entreprise, lieu: o.lieu, url: o.url,
      source: PROVIDER_NAME, query: queries[0] ?? '', date_scan,
    }));
}

/** Crochet du triage : la description vient du fichier, jamais du réseau. */
export async function descriptionFor(url, { dir = OFFRES_DIR } = {}) {
  const o = (await lireOffres({ dir })).find(x => x.url === url);
  return o ? o.texte : null;
}

/** Crochet de liveness : une offre d'exemple présente est ouverte. */
export async function etatOffre(url, { dir = OFFRES_DIR } = {}) {
  const o = (await lireOffres({ dir })).find(x => x.url === url);
  return o ? { etat: 'ouverte', raison: 'offre d\'exemple présente' } : { etat: 'expirée', raison: 'offre d\'exemple retirée' };
}

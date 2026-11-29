// Signaux de légitimité d'une offre (JFA-038) — bloc H de modes/offre.md.
//
// PROBLÈME : une partie des annonces ne correspond à aucun recrutement réel ou
// imminent : vivier de CV, annonce republiée en boucle, même poste dupliqué dans
// dix villes par une école ou un cabinet. Une jeune diplômée y passe du temps
// (CV, lettre, relances) pour rien, et s'en attribue l'absence de réponse.
//
// SOLUTION (idée reprise de career-ops, bloc G « Posting Legitimacy », MIT) :
// des signaux FACTUELS tirés de la veille du profil, sans LLM, que l'évaluation
// combine avec la lecture de l'annonce. Ce module ne juge pas : il compte.
//   - date de première détection par la veille (ancienneté minimale) ;
//   - nombre de publications d'un même intitulé chez la même entreprise
//     (villes ou URL différentes) ;
//   - volume d'annonces de l'entreprise dans la veille.
//
// Limite à connaître : `scan-history.tsv` n'enregistre que la PREMIÈRE
// détection d'une clé entreprise+poste+lieu (dédup du scan). Une annonce
// republiée à l'identique au même endroit n'y laisse donc pas de trace ; une
// annonce dupliquée sur plusieurs villes, si.
//
// Usage : node legitimite.mjs --profil <slug> --entreprise "X" --poste "Y" [--url U]

import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolveProfile } from './profiles.mjs';

const JOURS_ANCIENNE = 45;
const PUBLICATIONS_MULTIPLES = 3;
const VOLUME_ENTREPRISE = 15;

const norme = s => String(s ?? '')
  .normalize('NFD')
  .replace(/\p{M}/gu, '')
  .toLowerCase()
  .replace(/[^a-z0-9]+/g, ' ')
  .trim();

// Intitulé comparable : sans marqueurs de genre (« H/F », « (F/H/X) »), ni
// tirets ou ponctuation. « Chargé(e) de com - H/F » ≡ « Chargé de com F/H ».
export function cleIntitule(poste) {
  return norme(String(poste ?? '')
    .replace(/\(?\b[hfmx](?:\s*\/\s*[hfmx])+\b\)?/gi, ' ')
    .replace(/\(e\)/gi, ''));
}

/** Lit un `scan-history.tsv` (BOM et lignes vides tolérés). */
export async function lireHistorique(fichier) {
  if (!fichier || !existsSync(fichier)) return [];
  const contenu = (await readFile(fichier, 'utf-8')).replace(/^﻿/, '');
  return contenu.split('\n').slice(1).map(l => l.replace(/\r$/, '')).filter(l => l.trim()).map(l => {
    const [date, entreprise, poste, lieu, url, source] = l.split('\t');
    return { date, entreprise, poste, lieu, url, source };
  });
}

const joursEntre = (isoA, b) => Math.floor((b.getTime() - new Date(`${isoA}T00:00:00Z`).getTime()) / 86400000);

/**
 * Signaux factuels pour une offre. PURE.
 * @param {{entreprise:string, poste:string, url?:string}} offre
 * @param {{date:string, entreprise:string, poste:string, lieu:string, url:string, source:string}[]} historique
 */
export function signauxLegitimite(offre, historique, aujourdhui = new Date()) {
  const ent = norme(offre.entreprise);
  const intitule = cleIntitule(offre.poste);
  const datees = historique.filter(r => /^\d{4}-\d{2}-\d{2}$/.test(r.date ?? ''));
  const memeEntreprise = ent ? datees.filter(r => norme(r.entreprise) === ent) : [];
  const publications = memeEntreprise.filter(r => cleIntitule(r.poste) === intitule);
  const parUrl = offre.url ? datees.find(r => r.url === offre.url) : null;
  const toutes = parUrl && !publications.includes(parUrl) ? [parUrl, ...publications] : publications;

  const premiere = toutes.map(r => r.date).sort()[0] ?? null;
  const anciennete = premiere ? joursEntre(premiere, aujourdhui) : null;
  const lieux = [...new Set(toutes.map(r => r.lieu).filter(Boolean))];
  const sources = [...new Set(toutes.map(r => r.source).filter(Boolean))];

  const signaux = [];
  if (anciennete !== null && anciennete >= JOURS_ANCIENNE) {
    signaux.push(`Repérée par la veille il y a ${anciennete} jours (le ${premiere}) : annonce ancienne, vérifier qu'elle est toujours active.`);
  }
  if (toutes.length >= PUBLICATIONS_MULTIPLES) {
    signaux.push(`Même intitulé publié ${toutes.length} fois par l'entreprise${lieux.length > 1 ? ` (${lieux.length} lieux : ${lieux.slice(0, 5).join(', ')}${lieux.length > 5 ? '…' : ''})` : ''} : recrutement en volume ou constitution de vivier possible.`);
  }
  if (memeEntreprise.length >= VOLUME_ENTREPRISE) {
    signaux.push(`${memeEntreprise.length} annonces de cette entreprise dans la veille : gros recruteur, cabinet, école ou agrégateur. Vérifier qu'un poste précis est ouvert.`);
  }

  return {
    vueDansLaVeille: toutes.length > 0,
    premiereDetection: premiere,
    joursDepuisPremiereDetection: anciennete,
    publications: toutes.length,
    lieux,
    sources,
    annoncesEntrepriseDansLaVeille: memeEntreprise.length,
    signaux,
    note: toutes.length
      ? "La veille n'enregistre que la première détection d'une annonce à un même lieu : une republication à l'identique n'y laisse pas de trace."
      : "Offre absente de la veille du profil (collée à la main, ou portail non scanné) : pas de signal d'historique, juger sur l'annonce seule.",
  };
}

export async function run(argv = process.argv.slice(2)) {
  const arg = n => { const i = argv.indexOf(`--${n}`); return i !== -1 ? argv[i + 1] : null; };
  const slug = arg('profil');
  if (!slug || !arg('entreprise') || !arg('poste')) {
    console.error('Usage : node legitimite.mjs --profil <slug> --entreprise "X" --poste "Y" [--url U]');
    process.exit(1);
  }
  const historique = await lireHistorique(resolveProfile(slug).scanHistoryFile);
  const r = signauxLegitimite({ entreprise: arg('entreprise'), poste: arg('poste'), url: arg('url') }, historique);
  console.log(JSON.stringify(r, null, 2));
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  run().catch(e => { console.error(`Erreur : ${e.message}`); process.exit(1); });
}

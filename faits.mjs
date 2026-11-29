// Contrôle des faits chiffrés d'un CV ou d'une lettre générés (JFA-037).
//
// PROBLÈME : la règle « ne rien inventer » n'existait que dans les prompts
// (pdf.md, lettre.md, relecture.md). Le chiffre est l'invention la plus
// tentante pour un modèle (« +35 % d'engagement », « 120 k€ de budget ») et la
// plus coûteuse pour la candidate : c'est exactement ce qu'un recruteur relève
// en entretien. Une consigne se contourne par oubli ; du code, non.
//
// SOLUTION (idée reprise de career-ops, `verify-cv-facts.mjs`, MIT, en beaucoup
// plus étroit) : avant de rendre le PDF, chaque nombre écrit dans le document
// doit se retrouver dans les sources du profil (`cv.md`, `_profil.md`). Un
// chiffre absent bloque la génération, avec la liste de ce qui manque.
//
// Périmètre volontairement étroit — les chiffres seulement :
//   - noms d'employeurs, diplômes, outils : laissés à la relecture par
//     sous-agent (modes/relecture.md), un contrôle textuel y ferait trop de
//     faux positifs (reformulations légitimes) ;
//   - entiers de 0 à 9 sans unité ignorés (« 2 ans », « Master 2 », « GA4 ») :
//     trop de bruit, peu de risque ;
//   - lettre : seul le paragraphe MOI (le parcours du candidat) est contrôlé.
//     VOUS et NOUS parlent de l'entreprise et reprennent légitimement des
//     chiffres de l'annonce, que le profil ne contient pas.
// Comparaison sur la VALEUR (« 20 k€ » = « 20 000 € », « 40% » = « 40 % »),
// pas sur l'écriture.

import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';

// Champs d'identité ou de mise en page : coordonnées, dates du jour, intitulé
// et références de l'offre. Ils portent des chiffres qui ne sont pas des faits
// de parcours (téléphone, code postal, référence d'annonce).
const CHAMPS_IGNORES = new Set([
  'PRENOM', 'NOM', 'EMAIL', 'TELEPHONE', 'VILLE', 'LINKEDIN', 'ADRESSE',
  'DATE', 'LIEU_DATE', 'REFERENCE', 'ENTREPRISE_NOM', 'ENTREPRISE_ADRESSE',
  'POSTE', 'OBJET', 'FORMULE_APPEL', 'FORMULE_POLITESSE',
]);
const CHAMPS_LETTRE = new Set(['PARAGRAPHE_MOI']);

// Nombre : groupes de milliers séparés par espace (y compris insécable), ou
// suite de chiffres ; décimale à 1-2 chiffres ; unité facultative. Un chiffre
// collé à une lettre (« GA4 », « B2B », « M2 ») n'est pas un nombre.
const NOMBRE = /(?<![\p{L}\p{N}_.,])(\d{1,3}(?:[   ]\d{3})+|\d+)(?:[.,](\d{1,2}))?(?!\p{N})(?:\s?(%|k€|keur|k(?![\p{L}])|m€|M€|€))?/gu;

const texteBrut = v => String(v ?? '')
  .replace(/<[^>]+>/g, ' ')
  .replace(/&nbsp;|&#160;/g, ' ')
  .replace(/&euro;/g, '€')
  .replace(/&amp;/g, '&');

/**
 * Extrait les nombres d'un texte, normalisés en valeur. PURE.
 * @returns {{brut:string, valeur:number, unite:string|null, index:number}[]}
 */
export function extraireNombres(texte) {
  const t = texteBrut(texte);
  const out = [];
  for (const m of t.matchAll(NOMBRE)) {
    const entier = m[1].replace(/[   ]/g, '');
    let valeur = Number(m[2] ? `${entier}.${m[2]}` : entier);
    const unite = m[3] ? m[3].toLowerCase() : null;
    if (unite === 'k€' || unite === 'k' || unite === 'keur') valeur *= 1000;
    if (unite === 'm€') valeur *= 1_000_000;
    out.push({ brut: m[0].trim(), valeur: Math.round(valeur * 100) / 100, unite, index: m.index });
  }
  return out;
}

// Un nombre mérite d'être contrôlé s'il porte une unité (%, €) ou vaut au moins 10.
const aControler = n => n.unite !== null || n.valeur >= 10;

/**
 * Vérifie que chaque chiffre du document existe dans les sources. PURE.
 * @param {'cv'|'lettre'} type
 * @param {Record<string,string>} templateData  données du template
 * @param {string[]} sources  textes de cv.md / _profil.md
 * @returns {{ok:boolean, verifie:boolean, nonSources:{champ:string, chiffre:string, contexte:string}[]}}
 */
export function verifierFaits(type, templateData, sources) {
  const textes = (sources || []).filter(s => typeof s === 'string' && s.trim());
  // Sans source, on ne peut rien affirmer : on ne bloque pas, on le dit.
  if (!textes.length) return { ok: true, verifie: false, nonSources: [] };

  const connus = new Set(textes.flatMap(s => extraireNombres(s).map(n => n.valeur)));
  const nonSources = [];
  const vus = new Set();
  for (const [champ, valeur] of Object.entries(templateData || {})) {
    if (champ.startsWith('LABEL_') || CHAMPS_IGNORES.has(champ)) continue;
    if (type !== 'cv' && !CHAMPS_LETTRE.has(champ)) continue;
    const texte = texteBrut(valeur);
    for (const n of extraireNombres(valeur)) {
      if (!aControler(n) || connus.has(n.valeur)) continue;
      const cle = `${champ}|${n.valeur}`;
      if (vus.has(cle)) continue;
      vus.add(cle);
      const debut = Math.max(0, n.index - 40);
      const contexte = texte.slice(debut, n.index + n.brut.length + 30).replace(/\s+/g, ' ').trim();
      nonSources.push({ champ, chiffre: n.brut, contexte });
    }
  }
  return { ok: nonSources.length === 0, verifie: true, nonSources };
}

/** Message actionnable pour l'agent ou la CLI. PURE. */
export function messageFaits(res, { sourcesRel = 'cv.md / _profil.md' } = {}) {
  if (res.ok) return res.verifie ? 'Faits chiffrés : tous retrouvés dans le profil.' : 'Faits chiffrés : non vérifiés (aucune source de profil).';
  return [
    `Chiffres absents de ${sourcesRel} — PDF NON généré :`,
    ...res.nonSources.map(f => `- [${f.champ}] « ${f.chiffre} » dans « …${f.contexte}… »`),
    "Pour chacun : retire-le ou reformule sans chiffre, OU demande à la personne de l'écrire elle-même dans sa réponse, puis ajoute-le à cv.md (save_profile) avec la date et « déclaré par… ». Puis relance la génération.",
  ].join('\n');
}

/**
 * Chiffres d'un texte qu'aucune source ne contient (Codex 24). PURE.
 * Sert à `save_profile` hors onboarding : un chiffre ne peut entrer dans
 * cv.md / _profil.md que s'il y était déjà ou si la personne l'a écrit elle-même
 * dans son message du tour. Sinon l'agent pourrait inscrire un chiffre inventé
 * au profil, puis le faire passer le contrôle de `generate_pdf`.
 * @param {string} texte    contenu à écrire
 * @param {string[]} sources textes de confiance (profil actuel, message de la personne)
 * @returns {string[]} chiffres non sourcés, écriture d'origine, sans doublon
 */
export function chiffresNonSources(texte, sources) {
  const connus = new Set((sources || []).flatMap(s => extraireNombres(s).map(n => n.valeur)));
  const vus = new Set();
  const out = [];
  for (const n of extraireNombres(texte)) {
    if (!aControler(n) || connus.has(n.valeur) || vus.has(n.valeur)) continue;
    vus.add(n.valeur);
    out.push(n.brut);
  }
  return out;
}

/** Lit les sources de faits d'un profil (celles qui existent). */
export async function chargerSources(profile) {
  const fichiers = [profile.cvMd, profile.profilMd].filter(f => f && existsSync(f));
  return Promise.all(fichiers.map(f => readFile(f, 'utf-8')));
}

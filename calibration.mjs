// Le score prédit-il les réponses ? (JFA-039)
//
// PROBLÈME : le score /5 décide de tout — générer ou non un CV, une lettre,
// passer du temps sur une offre. Mais ses poids (`_partage.md`) ont été posés
// a priori. Si les offres notées 4+ ne décrochent pas plus d'entretiens que
// celles notées 3, le score fait trier au hasard, et rien ne le signale.
//
// SOLUTION (idée reprise de career-ops, `calibrate.mjs`, MIT) : comparer, dans
// le tracker du profil, le taux d'entretien des candidatures ENVOYÉES par
// tranche de score. Les seules données sont celles qui existent déjà : le
// score et le statut de chaque ligne. Rien à saisir en plus, à condition de
// tenir les statuts à jour (postulée → refus / entretien…).
//
// Garde-fou statistique : en dessous de 10 candidatures envoyées notées, ou de
// 3 dans chacun des deux groupes comparés, le verdict est « pas assez de
// données ». Avec si peu de lignes, un écart de taux n'est que du bruit.
//
// Usage : node calibration.mjs --profil <slug>   (ou via /api/metrics)

import { fileURLToPath } from 'node:url';

// Rang ≥ 4 : la candidature a été envoyée. Rang ≥ 5 : entretien obtenu.
// Mêmes rangs que metrics.mjs (STATUS_RANK).
const RANG = {
  'postulée': 4, 'relance': 4, 'refus': 4,
  'entretien': 5, 'offre': 6, 'acceptée': 7,
};

export const TRANCHES = [
  { label: '4.0 et plus', min: 4.0, max: Infinity },
  { label: '3.5 – 3.9', min: 3.5, max: 4.0 },
  { label: '3.0 – 3.4', min: 3.0, max: 3.5 },
  { label: 'moins de 3.0', min: -Infinity, max: 3.0 },
];
export const MIN_ENVOYEES = 10;
export const MIN_PAR_GROUPE = 3;
// Frontière des deux groupes comparés. 4.0 et non 3.5 : on ne postule presque
// jamais sous 3.0 (pas de CV généré), donc sous 3.5 le groupe du bas reste vide.
// 4.0 sépare « candidater » (A/B) de « si disponible » (C/D).
const SEUIL_HAUT = 4.0;
const SEUIL_TXT = SEUIL_HAUT.toFixed(1);
const ECART_SIGNIFICATIF = 10; // points de pourcentage

const pct = (n, d) => (d ? Math.round((n / d) * 1000) / 10 : null);

function groupe(rows) {
  const entretiens = rows.filter(r => RANG[r.statut] >= 5).length;
  const reponses = rows.filter(r => RANG[r.statut] >= 5 || r.statut === 'refus').length;
  return { envoyees: rows.length, entretiens, tauxEntretien: pct(entretiens, rows.length), tauxReponse: pct(reponses, rows.length) };
}

/**
 * Calibration du score sur les candidatures envoyées. PURE.
 * @param {{score:string, statut:string}[]} rows  lignes du tracker
 */
export function calibrerScores(rows) {
  const envoyees = rows
    .map(r => ({ ...r, s: parseFloat(String(r.score ?? '').replace(',', '.')) }))
    .filter(r => RANG[r.statut] >= 4 && Number.isFinite(r.s));

  const tranches = TRANCHES.map(t => ({ label: t.label, ...groupe(envoyees.filter(r => r.s >= t.min && r.s < t.max)) }));
  const haut = groupe(envoyees.filter(r => r.s >= SEUIL_HAUT));
  const bas = groupe(envoyees.filter(r => r.s < SEUIL_HAUT));

  let verdict;
  let message;
  if (envoyees.length < MIN_ENVOYEES || haut.envoyees < MIN_PAR_GROUPE || bas.envoyees < MIN_PAR_GROUPE) {
    verdict = 'pas-assez';
    const manque = envoyees.length < MIN_ENVOYEES
      ? `${envoyees.length} candidature(s) envoyée(s) avec un score, il en faut ${MIN_ENVOYEES}`
      : `${haut.envoyees} candidature(s) notée(s) ${SEUIL_TXT} ou plus et ${bas.envoyees} en dessous, il en faut ${MIN_PAR_GROUPE} de chaque côté pour comparer`;
    message = `Pas encore assez de données : ${manque}. Tiens les statuts à jour (postulée, refus, entretien) pour que la mesure devienne possible.`;
  } else {
    const ecart = Math.round((haut.tauxEntretien - bas.tauxEntretien) * 10) / 10;
    if (ecart >= ECART_SIGNIFICATIF) {
      verdict = 'predit';
      message = `Le score trie bien : ${haut.tauxEntretien} % d'entretiens au-dessus de ${SEUIL_TXT}, contre ${bas.tauxEntretien} % en dessous (+${ecart} points).`;
    } else if (ecart <= -ECART_SIGNIFICATIF) {
      verdict = 'inverse';
      message = `Le score trie à l'envers : les offres notées sous ${SEUIL_TXT} décrochent plus d'entretiens (${bas.tauxEntretien} % contre ${haut.tauxEntretien} %). Revoir les poids du scoring dans le pack de domaine, en regardant quelles dimensions surnotent.`;
    } else {
      verdict = 'neutre';
      message = `Le score ne fait pas de différence : ${haut.tauxEntretien} % d'entretiens au-dessus de ${SEUIL_TXT}, ${bas.tauxEntretien} % en dessous (écart de ${ecart} points). Il ne prédit pas encore les réponses de ce profil.`;
    }
  }

  return { verdict, message, envoyees: envoyees.length, seuil: SEUIL_HAUT, haut, bas, tranches };
}

export async function run(argv = process.argv.slice(2)) {
  const i = argv.indexOf('--profil');
  const { pickProfile } = await import('./profiles.mjs');
  const { loadTracker } = await import('./metrics.mjs');
  const profile = await pickProfile(i !== -1 ? argv[i + 1] : null);
  const c = calibrerScores(await loadTracker(profile.trackerFile));
  console.log(`\n🎯 Calibration du score — ${profile.slug}\n`);
  console.log(c.message);
  console.log('\n  Tranche          Envoyées  Entretiens  Taux');
  for (const t of c.tranches) {
    console.log(`  ${t.label.padEnd(16)} ${String(t.envoyees).padStart(8)}  ${String(t.entretiens).padStart(10)}  ${t.tauxEntretien === null ? '   –' : `${t.tauxEntretien} %`}`);
  }
  console.log('');
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  run().catch(e => { console.error(`Erreur : ${e.message}`); process.exit(1); });
}

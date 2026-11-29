// Vérification de couverture des mots-clés ATS (JFA-009, réutilisé par JFA-025).
//
// Les ATS matchent des termes EXACTS. Le pipeline /job (offre.md Bloc C +
// pdf.md 2.5) extrait les mots-clés must-have de la JD et n'en injecte au CV que
// ceux réellement présents dans le profil (jamais de fabrication). Ce module
// re-vérifie la couverture de façon PURE et déterministe : combien de must-have
// le profil couvre, lesquels manquent (= gaps réels à signaler, pas à inventer).
//
// Utilisé pour surfacer la couverture à la personne et, en post-génération,
// confirmer que la valeur produit (bons mots-clés verbatim) est là.

// Normalise pour comparaison : minuscules, accents retirés, espaces compactés.
// ̀-ͯ = plage des diacritiques combinants (après normalize NFD).
const strip = s => String(s ?? '')
  .toLowerCase()
  .normalize('NFD')
  .replace(/[̀-ͯ]/g, '')
  .replace(/\s+/g, ' ')
  .trim();

/**
 * Couverture des mots-clés must-have par les termes réellement possédés.
 *
 * @param {string[]} mustHave     mots-clés must-have extraits de la JD (verbatim)
 * @param {string[]} profilTerms  termes présents dans le profil / cv.md
 * @returns {{total:number, covered:string[], missing:string[], ratio:number}}
 *   ratio = % de must-have couverts (100 si aucun must-have).
 */
export function atsCoverage(mustHave = [], profilTerms = []) {
  const haystack = profilTerms.map(strip).filter(Boolean);
  const covered = [];
  const missing = [];

  for (const kw of mustHave) {
    const k = strip(kw);
    if (!k) continue;
    // Couvert si un terme du profil est exactement le mot-clé ou le contient.
    const hit = haystack.some(t => t === k || t.includes(k));
    (hit ? covered : missing).push(kw);
  }

  const total = covered.length + missing.length;
  const ratio = total ? Math.round((covered.length / total) * 1000) / 10 : 100;
  return { total, covered, missing, ratio };
}

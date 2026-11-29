// Gate de génération sur le score (JFA-025 / Tension 3A).
//
// Le pipeline /job gate la génération sur le score (AGENTS.md l.46-47) :
//   - CV généré si score >= 3.0
//   - lettre générée si score >= 3.5
//
// La GUI conversationnelle ne doit JAMAIS finir en impasse silencieuse : on
// surface toujours un message clair, et quand rien n'est généré on propose de
// forcer (« génère quand même »). Cette logique est PURE et déterministe
// (testable, T5/T6) — le worker s'en sert pour décider quoi générer et quel
// message renvoyer, plutôt que de dépendre de l'agent pour l'appliquer.

export const CV_THRESHOLD = 3.0;
export const LETTRE_THRESHOLD = 3.5;

/**
 * Décide quels documents générer selon le score, et le message à afficher.
 *
 * @param {number} score  score /5 issu de l'évaluation d'offre
 * @param {{force?: boolean}} [opts]  force = la personne a demandé « génère quand même »
 * @returns {{generateCv:boolean, generateLettre:boolean, offerForce:boolean, message:string, score:number|null}}
 */
export function evaluateGate(score, { force = false } = {}) {
  const s = Number(score);
  const valid = Number.isFinite(s);

  // Forçage explicite : on génère les deux, en assumant le score bas.
  if (force) {
    return {
      generateCv: true,
      generateLettre: true,
      offerForce: false,
      score: valid ? s : null,
      message: valid
        ? `Génération forcée malgré un score de ${s.toFixed(1)}/5. CV et lettre produits — à relire de près.`
        : 'Génération forcée (score indisponible). CV et lettre produits — à relire de près.',
    };
  }

  // Score absent/illisible : pas de génération, on le dit.
  if (!valid) {
    return {
      generateCv: false,
      generateLettre: false,
      offerForce: true,
      score: null,
      message: "Impossible de lire un score pour cette offre. Aucun document généré — tu peux forcer la génération.",
    };
  }

  if (s >= LETTRE_THRESHOLD) {
    return {
      generateCv: true,
      generateLettre: true,
      offerForce: false,
      score: s,
      message: `Score ${s.toFixed(1)}/5 — bonne correspondance. CV et lettre de motivation générés.`,
    };
  }

  if (s >= CV_THRESHOLD) {
    return {
      generateCv: true,
      generateLettre: false,
      offerForce: false,
      score: s,
      message: `Score ${s.toFixed(1)}/5 — correspondance correcte. CV généré ; lettre non générée (seuil lettre : ${LETTRE_THRESHOLD.toFixed(1)}).`,
    };
  }

  // score < 3.0
  return {
    generateCv: false,
    generateLettre: false,
    offerForce: true,
    score: s,
    message: `Score ${s.toFixed(1)}/5 — correspondance faible (seuil CV : ${CV_THRESHOLD.toFixed(1)}). Aucun document généré. Tu peux forcer la génération si tu veux quand même postuler.`,
  };
}

// Détection des candidatures à relancer (JFA-014).
// Flag les candidatures "postulée"/"relance" sans réponse depuis > N jours.
// Lecture seule. Aucun appel réseau.

import { loadTracker } from './metrics.mjs';

const DAY_MS = 86400000;

// Pur et testable : passer `today` pour les tests.
export function computeRelances(rows, { jours = 14, today = new Date() } = {}) {
  const out = [];
  for (const r of rows) {
    if (r.statut !== 'postulée' && r.statut !== 'relance') continue;
    const d = new Date(r.date);
    if (Number.isNaN(d.getTime())) continue;
    const joursDepuis = Math.floor((today.getTime() - d.getTime()) / DAY_MS);
    if (joursDepuis >= jours) {
      out.push({
        entreprise: r.entreprise, poste: r.poste, statut: r.statut,
        date: r.date, joursDepuis, url: r.url,
      });
    }
  }
  return out.sort((a, b) => b.joursDepuis - a.joursDepuis);
}

// CLI
if (process.argv[1] && process.argv[1].endsWith('relances.mjs')) {
  const args = process.argv.slice(2);
  const jIdx = args.indexOf('--jours');
  const jours = jIdx !== -1 ? parseInt(args[jIdx + 1], 10) || 14 : 14;
  const rows = await loadTracker();
  const relances = computeRelances(rows, { jours });

  if (args.includes('--json')) {
    console.log(JSON.stringify(relances, null, 2));
  } else {
    console.log(`\n🔔 Candidatures à relancer (sans réponse depuis ≥ ${jours} jours)\n`);
    if (!relances.length) {
      console.log('Aucune relance à faire. 👍\n');
    } else {
      for (const r of relances) {
        console.log(`  ${r.joursDepuis}j · ${r.entreprise} — ${r.poste} (${r.statut})`);
      }
      console.log(`\n${relances.length} candidature(s) à relancer.\n`);
    }
  }
}

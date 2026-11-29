import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { calibrerScores } from './calibration.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const TRACKER_FILE = join(__dirname, 'data', 'tracker.tsv');

export const PIPELINE_COLUMNS = [
  'date', 'entreprise', 'poste', 'lieu', 'url', 'source', 'query', 'statut',
];

export const COLUMNS = [
  'date', 'entreprise', 'poste', 'url', 'archetype',
  'score', 'grade', 'statut', 'cv_pdf', 'lettre_pdf', 'notes',
];

export const STATUTS = [
  'évaluée', 'cv_généré', 'lettre_générée', 'postulée', 'entretien',
  'relance', 'refus', 'offre', 'acceptée', 'abandonnée',
];

// Rang de progression d'une candidature. Permet un funnel cumulatif :
// un statut "entretien" implique que l'offre a été postulée.
// refus = a au moins postulé (rang 4). abandonnée = sortie (0, non comptée).
const STATUS_RANK = {
  'évaluée': 1,
  'cv_généré': 2,
  'lettre_générée': 3,
  'postulée': 4,
  'relance': 4,
  'refus': 4,
  'entretien': 5,
  'offre': 6,
  'acceptée': 7,
  'abandonnée': 0,
};

export function parseTracker(content) {
  const lines = content.split('\n').map(l => l.replace(/\r$/, ''));
  const rows = [];
  for (const line of lines.slice(1)) { // skip header
    if (!line.trim()) continue;
    const parts = line.split('\t');
    const row = {};
    COLUMNS.forEach((col, i) => { row[col] = parts[i] ?? ''; });
    rows.push(row);
  }
  return rows;
}

export async function loadTracker(path = TRACKER_FILE) {
  if (!existsSync(path)) return [];
  return parseTracker(await readFile(path, 'utf-8'));
}

// Sérialise les lignes en TSV (header + lignes). Les tabs/newlines dans les
// valeurs sont neutralisés en espaces pour ne pas casser le format.
export function serializeTracker(rows) {
  const clean = v => String(v ?? '').replace(/[\t\r\n]+/g, ' ');
  const header = COLUMNS.join('\t');
  const lines = rows.map(r => COLUMNS.map(c => clean(r[c])).join('\t'));
  return [header, ...lines].join('\n') + '\n';
}

export { TRACKER_FILE };

// Pipeline = offres détectées par le scan, en attente d'évaluation.
// `path` est OBLIGATOIRE depuis JFA-034 : la veille vit dans
// `profils/<slug>/pipeline.tsv`. Un défaut pointant sur l'ancien fichier global
// ferait lire silencieusement la veille de quelqu'un d'autre — on préfère
// échouer bruyamment.
export async function loadPipeline(path) {
  if (!path) throw new Error('loadPipeline : chemin de veille requis (profils/<slug>/pipeline.tsv)');
  if (!existsSync(path)) return [];
  const content = await readFile(path, 'utf-8');
  const lines = content.split('\n').map(l => l.replace(/\r$/, ''));
  const rows = [];
  for (const line of lines.slice(1)) {
    if (!line.trim()) continue;
    const parts = line.split('\t');
    const row = {};
    PIPELINE_COLUMNS.forEach((c, i) => { row[c] = parts[i] ?? ''; });
    rows.push(row);
  }
  return rows;
}

function pct(num, denom) {
  if (!denom) return 0;
  return Math.round((num / denom) * 1000) / 10; // 1 décimale
}

function tally(rows, key) {
  const out = {};
  for (const r of rows) {
    const v = r[key] || '(vide)';
    out[v] = (out[v] || 0) + 1;
  }
  return out;
}

export function computeMetrics(rows) {
  const total = rows.length;
  const reached = rank => rows.filter(r => (STATUS_RANK[r.statut] ?? 0) >= rank).length;

  // Funnel cumulatif
  const evaluees = reached(1);
  const postulees = reached(4);
  const entretiens = reached(5);
  const offres = reached(6);
  const acceptees = reached(7);

  const refus = rows.filter(r => r.statut === 'refus').length;
  const abandons = rows.filter(r => r.statut === 'abandonnée').length;
  // Réponse recruteur = signal post-candidature (entretien, offre, acceptée, refus)
  const reponses = entretiens + refus; // entretiens inclut offre+acceptée (cumulatif)

  const scores = rows
    .map(r => parseFloat(r.score))
    .filter(s => Number.isFinite(s));
  const scoreMoyen = scores.length
    ? Math.round((scores.reduce((a, b) => a + b, 0) / scores.length) * 100) / 100
    : null;

  // Conversion par archétype : qui décroche des entretiens
  const parArchetype = tally(rows, 'archetype');
  const archetypesConversion = {};
  for (const arch of Object.keys(parArchetype)) {
    const sous = rows.filter(r => (r.archetype || '(vide)') === arch);
    const evalA = sous.length;
    const entA = sous.filter(r => (STATUS_RANK[r.statut] ?? 0) >= 5).length;
    archetypesConversion[arch] = {
      evaluees: evalA,
      entretiens: entA,
      tauxEntretien: pct(entA, evalA),
    };
  }

  return {
    total,
    parStatut: tally(rows, 'statut'),
    parGrade: tally(rows, 'grade'),
    parArchetype,
    scoreMoyen,
    funnel: { evaluees, postulees, entretiens, offres, acceptees, refus, abandons },
    taux: {
      postulation: pct(postulees, evaluees),     // % des évaluées qui sont postulées
      reponse: pct(reponses, postulees),          // % des postulées avec réponse recruteur
      entretien: pct(entretiens, postulees),      // % des postulées → entretien
      offre: pct(offres, entretiens),             // % des entretiens → offre
      acceptation: pct(acceptees, offres),        // % des offres acceptées
    },
    archetypesConversion,
    // Le score prédit-il les entretiens ? (JFA-039)
    calibration: calibrerScores(rows),
  };
}

// CLI
const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  const args = process.argv.slice(2);
  const rows = await loadTracker();
  const m = computeMetrics(rows);

  if (args.includes('--pretty')) {
    console.log(`\n📊 Métriques candidatures (${m.total} au total)\n`);
    if (m.total === 0) {
      console.log('Tracker vide. Lance des évaluations via /job pour générer des données.\n');
    } else {
      console.log(`Score moyen : ${m.scoreMoyen ?? 'n/a'}`);
      console.log(`\nFunnel :`);
      console.log(`  Évaluées    ${m.funnel.evaluees}`);
      console.log(`  Postulées   ${m.funnel.postulees}  (${m.taux.postulation}%)`);
      console.log(`  Entretiens  ${m.funnel.entretiens}  (${m.taux.entretien}% des postulées)`);
      console.log(`  Offres      ${m.funnel.offres}`);
      console.log(`  Acceptées   ${m.funnel.acceptees}`);
      console.log(`  Refus ${m.funnel.refus} · Abandons ${m.funnel.abandons}`);
      console.log(`\nTaux de réponse recruteur : ${m.taux.reponse}%`);
    }
  } else {
    console.log(JSON.stringify(m, null, 2));
  }
}

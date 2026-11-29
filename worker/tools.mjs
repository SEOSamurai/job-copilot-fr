// Outils custom du worker (JFA-021, scopés par profil en JFA-029).
//
// Ce sont les SEULES portes d'écriture de l'agent : PDF, rapport, tracker.
// Chacun valide son propre périmètre — et depuis JFA-029 ce périmètre est celui
// d'UN profil : `output/<slug>/`, `reports/<slug>/`, `profils/<slug>/tracker.tsv`.
// Deux personnes ne peuvent donc pas écrire dans les fichiers l'une de l'autre,
// même si l'agent se trompait de chemin : le code, pas le prompt, décide.
//
// L'agent n'a ni Bash ni Write brut (cf. permissions.mjs) : pour produire un PDF
// il DOIT passer par `generate_pdf` (code Node hors agent).

import { tool, createSdkMcpServer } from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';
import yaml from 'js-yaml';
import { writeFile, mkdir } from 'node:fs/promises';
import { resolve, sep, basename } from 'node:path';
import { generatePdf } from '../generate-pdf.mjs';
import { createTrackerWriter } from '../tracker-writer.mjs';
import { verifierFaits, messageFaits, chargerSources, chiffresNonSources } from '../faits.mjs';
import { signauxLegitimite, lireHistorique } from '../legitimite.mjs';
import { evaluateGate } from './gate.mjs';

const ok = text => ({ content: [{ type: 'text', text }] });
const fail = text => ({ content: [{ type: 'text', text }], isError: true });

// Annulation coopérative (Codex 32) : une fois le tour annulé (délai dépassé),
// aucun outil n'écrit plus rien. Sans ce garde, l'agent pouvait encore produire
// un PDF ou une ligne de tracker APRÈS que runJob avait rendu « délai dépassé ».
const CANCELLED = 'tour annulé (délai dépassé) : rien n\'a été écrit.';

/**
 * Lit le score d'un rapport d'évaluation : la ligne « Score final : X.X/5 »
 * imposée par modes/offre.md. La dernière occurrence fait foi (section
 * « ## Score final » en fin de rapport). PURE.
 * @returns {number|null}
 */
export function lireScoreRapport(markdown) {
  const re = /Score final\s*:\s*\**\s*(\d+(?:[.,]\d+)?)\s*\/\s*5(?:[.,]0+)?(?!\d)/gi;
  let score = null;
  for (const m of String(markdown ?? '').matchAll(re)) {
    const s = Number(m[1].replace(',', '.'));
    if (Number.isFinite(s) && s >= 0 && s <= 5) score = s;
  }
  return score;
}

// Nom de fichier sûr : basename seul, extension attendue, pas de séparateur ni '..'.
function safeFilename(name, ext) {
  const b = basename(String(name || ''));
  if (!b || b.includes('..') || b.includes('/') || b.includes('\\')) {
    throw new Error(`nom de fichier invalide : ${name}`);
  }
  return b.toLowerCase().endsWith(ext) ? b : `${b}${ext}`;
}

// Résout un chemin sous un dossier autorisé ; jette s'il s'en échappe.
function scopedPath(dir, filename) {
  const base = resolve(dir);
  const abs = resolve(base, filename);
  if (abs !== base && !abs.startsWith(base + sep)) {
    throw new Error(`chemin hors périmètre : ${filename}`);
  }
  return abs;
}

// Seuls fichiers qu'un onboarding peut écrire dans un dossier de profil.
// Whitelist EN CODE (pas dans le prompt) : l'agent ne peut pas la contourner.
export const PROFILE_FILES = ['profile.yml', '_profil.md', 'cv.md'];

// Version des outils, portée par le serveur MCP et enregistrée dans chaque rejeu
// (worker/replay.mjs) : un rejeu enregistré avec d'autres outils est refusé.
// 0.5.0 : gate de score avant generate_pdf, save_profile gardé hors onboarding,
// annulation coopérative (durcissements Codex 22, 24, 32). Entrées inchangées.
export const TOOLS_VERSION = '0.5.0';

/**
 * Écrit un fichier de profil après validation (whitelist + périmètre).
 * Exporté pour être testable sans passer par la plomberie MCP.
 * @returns {Promise<string>} chemin relatif écrit
 */
export async function writeProfileFile(profile, file, content) {
  if (!PROFILE_FILES.includes(file)) throw new Error(`fichier non autorisé : ${file}`);
  // `profile.yml` est lu par du CODE (scan.mjs), pas seulement par l'agent : un
  // YAML invalide passe inaperçu à l'écriture puis casse plus tard, loin d'ici.
  // Vécu le 2026-08-26 : l'onboarding a écrit un `certifications:` mal indenté
  // dans le profil de la personne ; le scan de fond s'est arrêté net sur
  // « Erreur fatale », pour TOUS les profils. On valide donc avant d'écrire :
  // l'agent reçoit l'erreur et peut corriger tout de suite.
  if (file === 'profile.yml') {
    try {
      const parsed = yaml.load(content);
      if (!parsed || typeof parsed !== 'object') {
        throw new Error('le contenu ne décrit pas un objet YAML');
      }
    } catch (e) {
      throw new Error(`profile.yml invalide (non écrit) : ${e.message.split('\n')[0]}`);
    }
  }
  const abs = scopedPath(profile.dir, file);
  await mkdir(profile.dir, { recursive: true });
  await writeFile(abs, content, 'utf-8');
  return `${profile.rel.dir}/${file}`;
}

/**
 * Fabrique le serveur MCP in-process du worker + la liste des noms d'outils
 * (préfixés `mcp__jfa__`) à autoriser côté permissions. `collector` accumule les
 * artefacts produits pour que l'orchestrateur sache ce qui a été généré sans
 * parser la sortie de l'agent.
 *
 * @param {object} profile  objet renvoyé par profiles.resolveProfile()
 * @param {{pdfs:Array, reports:Array, tracker:Array, evaluation?:object|null}} [collector]
 *   `collector.evaluation` porte l'évaluation validée du tour ({score, report}),
 *   que runJob rend pour qu'un tour de suivi la retrouve.
 * @param {object} [opts]
 * @param {'offre'|'onboarding'} [opts.mode] onboarding : save_profile SEUL ;
 *   offre : tous les outils, save_profile gardé (aucun chiffre non sourcé).
 * @param {boolean} [opts.force]  la personne a demandé « génère quand même »
 * @param {{score:number, report?:string}|null} [opts.evaluation] évaluation d'un tour précédent de la même candidature
 * @param {string} [opts.personMessage] message écrit par la personne à ce tour
 *   (tour de suivi seulement : au premier tour, le texte est l'offre)
 * @param {AbortSignal} [opts.signal] annulation du tour
 */
export function createJfaToolServer(
  profile,
  collector = { pdfs: [], reports: [], tracker: [], profileFiles: [] },
  { mode = 'offre', force = false, evaluation = null, personMessage = '', signal = null } = {},
) {
  collector.profileFiles ??= [];
  // Une évaluation n'est reprise que si son score est lisible : un état
  // incomplet venu de l'appelant ne débloque rien.
  collector.evaluation ??= (evaluation && Number.isFinite(Number(evaluation.score)))
    ? { score: Number(evaluation.score), report: evaluation.report ?? null }
    : null;
  const cancelled = () => Boolean(signal?.aborted);
  const writer = createTrackerWriter(profile.trackerFile);

  const generate_pdf = tool(
    'generate_pdf',
    "Génère un PDF (CV ou lettre) depuis des données de template, dans le dossier de sortie du profil actif. "
      + "À utiliser à la place de tout appel shell à generate-pdf.mjs.",
    {
      type: z.enum(['cv', 'lettre']),
      templateData: z.record(z.string(), z.string())
        .describe('Paires {{PLACEHOLDER}} → valeur pour le template HTML (dont les libellés LABEL_* si le document n\'est pas en français).'),
      filename: z.string().describe('Nom du fichier PDF de sortie (sans dossier).'),
    },
    async ({ type, templateData, filename }) => {
      try {
        if (cancelled()) return fail(`échec generate_pdf : ${CANCELLED}`);
        // Codex 22 : pas de document sans évaluation validée, et le gate de score
        // est celui du code (gate.mjs), pas celui que l'agent croit appliquer.
        const evalState = collector.evaluation;
        if (!evalState) {
          return fail("échec generate_pdf : aucune évaluation enregistrée pour cette candidature. "
            + "Enregistre d'abord le rapport via save_report, avec la ligne « Score final : X.X/5.0 » de modes/offre.md.");
        }
        const gate = evaluateGate(evalState.score, { force });
        if ((type === 'cv' && !gate.generateCv) || (type === 'lettre' && !gate.generateLettre)) {
          return fail(`${type === 'cv' ? 'CV' : 'Lettre'} NON généré(e) : ${gate.message} `
            + 'Dis-le à la personne ; seule elle peut demander de générer quand même.');
        }
        const name = safeFilename(filename, '.pdf');
        const abs = scopedPath(profile.outputDir, name);
        // JFA-037 : tout chiffre du document doit exister dans cv.md/_profil.md.
        // Vérifié ICI, en code, avant le rendu : l'agent ne peut pas l'oublier.
        const faits = verifierFaits(type, templateData, await chargerSources(profile));
        if (!faits.ok) {
          return fail(messageFaits(faits, { sourcesRel: `${profile.rel.cvMd} / ${profile.rel.profilMd}` }));
        }
        if (cancelled()) return fail(`échec generate_pdf : ${CANCELLED}`);
        await mkdir(profile.outputDir, { recursive: true });
        await generatePdf({ type, templateData, outputPath: abs });
        const rel = `${profile.rel.outputDir}/${name}`;
        collector.pdfs.push({ type, path: rel });
        return ok(`PDF ${type} généré : ${rel}`);
      } catch (e) {
        return fail(`échec generate_pdf : ${e.message}`);
      }
    },
  );

  const save_report = tool(
    'save_report',
    "Enregistre le rapport d'évaluation d'offre (markdown) dans le dossier de rapports du profil actif.",
    {
      filename: z.string().describe('Nom du fichier .md (sans dossier).'),
      content: z.string().describe('Contenu markdown du rapport.'),
    },
    async ({ filename, content }) => {
      try {
        if (cancelled()) return fail(`échec save_report : ${CANCELLED}`);
        const name = safeFilename(filename, '.md');
        const abs = scopedPath(profile.reportsDir, name);
        await mkdir(profile.reportsDir, { recursive: true });
        await writeFile(abs, content, 'utf-8');
        const rel = `${profile.rel.reportsDir}/${name}`;
        collector.reports.push(rel);
        // Un rapport qui porte un score devient l'évaluation de la candidature
        // (Codex 22). Un rapport sans score (audit de CV, par exemple) s'enregistre
        // aussi, mais ne débloque aucun PDF.
        const score = lireScoreRapport(content);
        if (score === null) {
          return ok(`Rapport enregistré : ${rel} (aucune ligne « Score final : X.X/5.0 » lue : ce rapport ne débloque pas la génération de PDF).`);
        }
        collector.evaluation = { score, report: rel };
        return ok(`Rapport enregistré : ${rel}. Évaluation retenue : ${score}/5. ${evaluateGate(score, { force }).message}`);
      } catch (e) {
        return fail(`échec save_report : ${e.message}`);
      }
    },
  );

  const append_candidature = tool(
    'append_candidature',
    "Ajoute une nouvelle candidature au tracker du profil actif (sous lock).",
    {
      date: z.string(),
      entreprise: z.string(),
      poste: z.string(),
      url: z.string().optional(),
      archetype: z.string().optional(),
      score: z.string().optional(),
      grade: z.string().optional(),
      statut: z.string().optional(),
      cv_pdf: z.string().optional(),
      lettre_pdf: z.string().optional(),
      notes: z.string().optional(),
    },
    async (row) => {
      try {
        if (cancelled()) return fail(`échec append_candidature : ${CANCELLED}`);
        const written = await writer.appendTrackerRow(row);
        collector.tracker.push({ op: 'append', entreprise: written.entreprise, poste: written.poste });
        return ok(`Candidature ajoutée au tracker : ${written.entreprise} — ${written.poste} (${written.statut || 'sans statut'})`);
      } catch (e) {
        return fail(`échec append_candidature : ${e.message}`);
      }
    },
  );

  const update_candidature = tool(
    'update_candidature',
    "Met à jour statut/notes d'une candidature existante du profil actif (entreprise+poste), sous lock.",
    {
      entreprise: z.string(),
      poste: z.string(),
      statut: z.string().optional(),
      notes: z.string().optional(),
    },
    async ({ entreprise, poste, statut, notes }) => {
      try {
        if (cancelled()) return fail(`échec update_candidature : ${CANCELLED}`);
        const m = await writer.updateTrackerRow({ entreprise, poste, statut, notes });
        collector.tracker.push({ op: 'update', entreprise: m.entreprise, poste: m.poste });
        return ok(`Candidature mise à jour : ${m.entreprise} — ${m.poste} → ${m.statut}`);
      } catch (e) {
        return fail(`échec update_candidature : ${e.message}`);
      }
    },
  );

  // Onboarding conversationnel (JFA-031) : la personne crée son propre profil
  // depuis le chat. Seuls ces trois fichiers, et seulement dans SON dossier —
  // la whitelist est en code, pas dans le prompt.
  const save_profile = tool(
    'save_profile',
    "Écrit un fichier du profil actif pendant l'onboarding : profile.yml (config), _profil.md (profil rédigé) ou cv.md (CV). Aucun autre fichier n'est autorisé.",
    {
      file: z.enum(PROFILE_FILES),
      content: z.string().describe('Contenu complet du fichier (il est écrasé).'),
    },
    async ({ file, content }) => {
      try {
        if (cancelled()) return fail(`échec save_profile : ${CANCELLED}`);
        // Codex 24 : hors onboarding, cv.md et _profil.md sont les SOURCES du
        // contrôle des faits de generate_pdf. Un chiffre ne peut y entrer que s'il
        // y figurait déjà ou si la personne l'a écrit dans son message du tour ;
        // sinon l'agent pourrait y inscrire un chiffre inventé puis le « vérifier ».
        if (mode !== 'onboarding' && (file === 'cv.md' || file === '_profil.md')) {
          const sources = [...await chargerSources(profile), personMessage];
          const inconnus = chiffresNonSources(content, sources);
          if (inconnus.length) {
            return fail(`échec save_profile : ${file} NON écrit. Chiffres absents du profil et du message de la personne : `
              + `${inconnus.map(c => `« ${c} »`).join(', ')}. Demande-lui de les écrire elle-même dans sa réponse `
              + '(un « oui » ne suffit pas), ou retire-les.');
          }
        }
        const rel = await writeProfileFile(profile, file, content);
        collector.profileFiles.push(rel);
        return ok(`Enregistré : ${rel}`);
      } catch (e) {
        return fail(`échec save_profile : ${e.message}`);
      }
    },
  );

  // Légitimité de l'offre (JFA-038), bloc H de modes/offre.md : lecture seule,
  // bornée à l'historique de veille DU profil actif. L'agent n'a pas de shell
  // pour lancer `node legitimite.mjs` ; cet outil lui donne les mêmes signaux.
  const signaux_offre = tool(
    'signaux_offre',
    "Signaux de légitimité d'une offre tirés de l'historique de veille du profil : date de première détection, nombre de publications (republication, multi-villes). Pour le bloc H de l'évaluation.",
    {
      entreprise: z.string(),
      poste: z.string(),
      url: z.string().optional(),
    },
    async ({ entreprise, poste, url }) => {
      try {
        const historique = await lireHistorique(profile.scanHistoryFile);
        return ok(JSON.stringify(signauxLegitimite({ entreprise, poste, url }, historique), null, 2));
      } catch (e) {
        return fail(`échec signaux_offre : ${e.message}`);
      }
    },
  );

  // Onboarding : le profil est incomplet, il n'y a rien à évaluer ni à générer.
  // On n'expose que save_profile (moindre privilège, Codex 24) : un PDF ne peut
  // donc jamais naître d'un profil écrit dans le même tour.
  const tools = mode === 'onboarding'
    ? [save_profile]
    : [generate_pdf, save_report, append_candidature, update_candidature, save_profile, signaux_offre];

  const server = createSdkMcpServer({ name: 'jfa', version: TOOLS_VERSION, tools });
  const toolNames = tools.map(t => `mcp__jfa__${t.name}`);

  return { server, toolNames };
}

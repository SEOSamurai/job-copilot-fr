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
import { verifierFaits, messageFaits, chargerSources } from '../faits.mjs';
import { signauxLegitimite, lireHistorique } from '../legitimite.mjs';

const ok = text => ({ content: [{ type: 'text', text }] });
const fail = text => ({ content: [{ type: 'text', text }], isError: true });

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
export const TOOLS_VERSION = '0.4.0';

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
 * @param {{pdfs:Array, reports:Array, tracker:Array}} [collector]
 */
export function createJfaToolServer(profile, collector = { pdfs: [], reports: [], tracker: [], profileFiles: [] }) {
  collector.profileFiles ??= [];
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
        const name = safeFilename(filename, '.pdf');
        const abs = scopedPath(profile.outputDir, name);
        // JFA-037 : tout chiffre du document doit exister dans cv.md/_profil.md.
        // Vérifié ICI, en code, avant le rendu : l'agent ne peut pas l'oublier.
        const faits = verifierFaits(type, templateData, await chargerSources(profile));
        if (!faits.ok) {
          return fail(messageFaits(faits, { sourcesRel: `${profile.rel.cvMd} / ${profile.rel.profilMd}` }));
        }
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
        const name = safeFilename(filename, '.md');
        const abs = scopedPath(profile.reportsDir, name);
        await mkdir(profile.reportsDir, { recursive: true });
        await writeFile(abs, content, 'utf-8');
        const rel = `${profile.rel.reportsDir}/${name}`;
        collector.reports.push(rel);
        return ok(`Rapport enregistré : ${rel}`);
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

  const server = createSdkMcpServer({
    name: 'jfa',
    version: TOOLS_VERSION,
    tools: [generate_pdf, save_report, append_candidature, update_candidature, save_profile, signaux_offre],
  });

  const toolNames = [
    'mcp__jfa__generate_pdf',
    'mcp__jfa__save_report',
    'mcp__jfa__append_candidature',
    'mcp__jfa__update_candidature',
    'mcp__jfa__save_profile',
    'mcp__jfa__signaux_offre',
  ];

  return { server, toolNames };
}

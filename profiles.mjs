// Profils multiples (JFA-029).
//
// PROBLÈME : `config/profile.yml`, `modes/_profil.md`, `cv.md` et
// `data/tracker.tsv` étaient des fichiers UNIQUES. Deux personnes (l'une en
// domaine `ia`, l'autre en domaine `marketing`) ne pouvaient pas utiliser
// l'outil : la seconde aurait été évaluée avec le profil et le CV de la
// première, sans aucune erreur affichée. Un faux résultat silencieux.
//
// SOLUTION : tout ce qui est propre à une personne vit sous `profils/<slug>/` :
//   profils/<slug>/profile.yml    (config, dont `domaine`)
//   profils/<slug>/_profil.md     (résumé lu par les modes)
//   profils/<slug>/cv.md          (CV source)
//   profils/<slug>/tracker.tsv    (ses candidatures — writer unique par profil)
// Les artefacts produits sont eux aussi cloisonnés : `output/<slug>/`, `reports/<slug>/`.
//
// RÈGLE ANTI-AMBIGUÏTÉ : quand plusieurs profils existent, le profil doit être
// choisi EXPLICITEMENT (jamais de défaut devinée — c'est exactement le piège
// qu'on corrige). Avec un seul profil, il est implicite (zéro friction).

import { readdir, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
export const PROFILES_DIR = join(__dirname, 'profils');

/** Slug de dossier sûr : minuscules, sans accents, [a-z0-9-] seulement. */
export function slugify(name) {
  const s = String(name ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  if (!s) throw new Error('nom de profil invalide');
  return s;
}

/**
 * Résout les chemins d'un profil. Ne touche pas au disque (sauf tests
 * d'existence) — la création se fait via `ensureProfile`.
 */
export function resolveProfile(slug, root = __dirname) {
  const safe = slugify(slug);
  const dir = join(root, 'profils', safe);
  const profileYml = join(dir, 'profile.yml');
  const profilMd = join(dir, '_profil.md');
  const cvMd = join(dir, 'cv.md');
  const trackerFile = join(dir, 'tracker.tsv');
  const outputDir = join(root, 'output', safe);
  const reportsDir = join(root, 'reports', safe);
  // Fichiers déposés dans le chat (JFA-033) : CV, export LinkedIn, capture d'écran.
  // Sous `profils/<slug>/` — donc cloisonnés par personne, déjà gitignorés, et
  // dans le projet, ce qui les rend lisibles par l'agent (Read scopé projet).
  const uploadsDir = join(dir, 'uploads');
  // Veille par profil (JFA-034). Un pipeline COMMUN mélangeait les offres de
  // deux personnes de domaines différents — le défaut même que JFA-029 a corrigé
  // pour le tracker et le CV. L'historique est scopé lui aussi : sinon le scan
  // de l'un masquerait par dédup une offre que l'autre n'a jamais vue.
  const pipelineFile = join(dir, 'pipeline.tsv');
  const scanHistoryFile = join(dir, 'scan-history.tsv');
  return {
    slug: safe,
    dir,
    profileYml,
    profilMd,
    cvMd,
    trackerFile,
    outputDir,
    reportsDir,
    uploadsDir,
    pipelineFile,
    scanHistoryFile,
    exists: existsSync(dir),
    // Le flux offre→PDF exige le profil rédigé + le CV (sinon : onboarding).
    hasFixtures: existsSync(profilMd) && existsSync(cvMd),
    // Chemins relatifs au projet, à donner à l'agent dans le prompt.
    rel: {
      dir: `profils/${safe}`,
      profileYml: `profils/${safe}/profile.yml`,
      profilMd: `profils/${safe}/_profil.md`,
      cvMd: `profils/${safe}/cv.md`,
      uploadsDir: `profils/${safe}/uploads`,
      pipelineFile: `profils/${safe}/pipeline.tsv`,
      outputDir: `output/${safe}`,
      reportsDir: `reports/${safe}`,
    },
  };
}

/** Liste les profils présents sur le disque (dossiers de `profils/`). */
export async function listProfiles(root = __dirname) {
  const base = join(root, 'profils');
  if (!existsSync(base)) return [];
  const entries = await readdir(base, { withFileTypes: true });
  return entries
    .filter(e => e.isDirectory() && !e.name.startsWith('.'))
    .map(e => resolveProfile(e.name, root))
    .sort((a, b) => a.slug.localeCompare(b.slug));
}

/** Crée l'arborescence d'un profil (idempotent). */
export async function ensureProfile(slug, root = __dirname) {
  const p = resolveProfile(slug, root);
  await mkdir(p.dir, { recursive: true });
  await mkdir(p.outputDir, { recursive: true });
  await mkdir(p.reportsDir, { recursive: true });
  return resolveProfile(slug, root);
}

/**
 * Choisit le profil à utiliser.
 * - `requested` fourni → celui-là (doit exister, sauf `allowNew`).
 * - sinon, s'il n'existe qu'UN profil → celui-là (implicite, pas de friction).
 * - sinon → erreur explicite. On ne devine JAMAIS entre plusieurs personnes.
 */
export async function pickProfile(requested, { root = __dirname, allowNew = false } = {}) {
  const all = await listProfiles(root);
  if (requested) {
    const p = resolveProfile(requested, root);
    if (!p.exists && !allowNew) {
      throw new Error(`profil inconnu : ${p.slug}`);
    }
    return p;
  }
  if (all.length === 1) return all[0];
  if (all.length === 0) throw new Error('aucun profil : commence par en créer un (onboarding)');
  throw new Error(`plusieurs profils existent (${all.map(p => p.slug).join(', ')}) — précise lequel`);
}

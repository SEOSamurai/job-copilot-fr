// Migration one-shot vers les profils multiples (JFA-029).
//
// Déplace les fichiers personnels globaux vers `profils/<slug>/` :
//   config/profile.yml  -> profils/<slug>/profile.yml
//   modes/_profil.md    -> profils/<slug>/_profil.md
//   cv.md               -> profils/<slug>/cv.md
//   data/tracker.tsv    -> profils/<slug>/tracker.tsv
// Déplace aussi les artefacts existants vers output/<slug>/ et reports/<slug>/,
// et RÉÉCRIT les chemins cv_pdf / lettre_pdf du tracker en conséquence (sinon
// les liens du dashboard casseraient).
//
// Usage : node scripts/migrate-profiles.mjs <slug> [--dry]
// Idempotent : ne réécrase pas une destination existante.

import { readdir, copyFile, rename, mkdir, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, dirname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ensureProfile, resolveProfile } from '../profiles.mjs';
import { parseTracker, serializeTracker } from '../metrics.mjs';
import { readFile } from 'node:fs/promises';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const slug = process.argv[2];
const dry = process.argv.includes('--dry');

if (!slug) {
  console.error('Usage: node scripts/migrate-profiles.mjs <slug> [--dry]');
  process.exit(1);
}

const log = (...a) => console.log(dry ? '[dry]' : '[migr]', ...a);

const p = dry ? resolveProfile(slug, ROOT) : await ensureProfile(slug, ROOT);
log(`profil cible : profils/${p.slug}`);

// 1. Fichiers de profil
const moves = [
  [join(ROOT, 'config', 'profile.yml'), p.profileYml],
  [join(ROOT, 'modes', '_profil.md'), p.profilMd],
  [join(ROOT, 'cv.md'), p.cvMd],
  [join(ROOT, 'data', 'tracker.tsv'), p.trackerFile],
];
for (const [src, dest] of moves) {
  if (!existsSync(src)) { log(`absent, ignoré : ${basename(src)}`); continue; }
  if (existsSync(dest)) { log(`déjà migré, ignoré : ${dest.replace(ROOT, '.')}`); continue; }
  log(`${src.replace(ROOT, '.')} -> ${dest.replace(ROOT, '.')}`);
  if (!dry) await copyFile(src, dest);
}

// 2. Artefacts à la racine de output/ et reports/ -> sous-dossier du profil
const renamed = new Map(); // ancien chemin relatif -> nouveau
for (const [dirName, destDir] of [['output', p.outputDir], ['reports', p.reportsDir]]) {
  const dir = join(ROOT, dirName);
  if (!existsSync(dir)) continue;
  if (!dry) await mkdir(destDir, { recursive: true });
  const entries = await readdir(dir, { withFileTypes: true });
  for (const e of entries) {
    if (!e.isFile()) continue;
    const src = join(dir, e.name);
    const dest = join(destDir, e.name);
    if (existsSync(dest)) { log(`déjà présent, ignoré : ${dest.replace(ROOT, '.')}`); continue; }
    renamed.set(`${dirName}/${e.name}`, `${dirName}/${p.slug}/${e.name}`);
    log(`${dirName}/${e.name} -> ${dirName}/${p.slug}/${e.name}`);
    if (!dry) await rename(src, dest);
  }
}

// 3. Réécriture des chemins d'artefacts dans le tracker migré
if (existsSync(p.trackerFile) && renamed.size && !dry) {
  const rows = parseTracker(await readFile(p.trackerFile, 'utf-8'));
  let touched = 0;
  for (const r of rows) {
    for (const col of ['cv_pdf', 'lettre_pdf']) {
      const v = r[col];
      if (v && renamed.has(v)) { r[col] = renamed.get(v); touched++; }
    }
  }
  await writeFile(p.trackerFile, serializeTracker(rows), 'utf-8');
  log(`tracker : ${touched} chemin(s) d'artefact réécrit(s)`);
}

log('terminé.');
log('Les fichiers d\'origine sont CONSERVÉS (copie, pas suppression) — supprime-les à la main après vérification :');
log('  config/profile.yml · modes/_profil.md · cv.md · data/tracker.tsv');

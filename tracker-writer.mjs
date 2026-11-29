// Writer unique pour data/tracker.tsv (JFA-022).
//
// PROBLÈME : deux processus écrivent le tracker — server.mjs (édition
// dashboard, statut/notes) ET le worker Agent SDK (nouvelle candidature après
// offre→PDF). Chacun fait un read-modify-write du fichier entier
// (serializeTracker). Sans discipline, un write concurrent écrase l'autre →
// lost update (une ligne éditée au dashboard disparaît pendant qu'un job
// tourne, ou inversement).
//
// SOLUTION : sérialiser TOUTES les écritures derrière un lock consultatif
// cross-process, zéro-dépendance (fidèle à l'éthos du repo). Le lock = un
// fichier créé en exclusif (`open` flag `wx`, atomique sur NTFS/POSIX). Écriture
// atomique via fichier temporaire + rename (pas de tracker.tsv à moitié écrit
// si crash en plein write).
//
// Les DEUX chemins d'écriture (server.mjs + worker) DOIVENT passer par ce
// module. Un write direct de tracker.tsv ailleurs casse l'invariant.

import { open, writeFile, rename, unlink, stat } from 'node:fs/promises';
import {
  loadTracker, serializeTracker, COLUMNS, STATUTS, TRACKER_FILE,
} from './metrics.mjs';

// Un read-modify-write normal dure < 100 ms. Un lock plus vieux que ça d'un
// ordre de grandeur = détenteur probablement crashé → on le vole.
const STALE_MS = 15_000;
// Fenêtre d'attente d'acquisition avant d'abandonner (200 essais × 25 ms).
const RETRY_MS = 25;
const MAX_WAIT_MS = 5_000;

const sleep = ms => new Promise(r => setTimeout(r, ms));
const norm = s => String(s ?? '').trim().toLowerCase();

/**
 * Fabrique un writer sérialisé pour un fichier tracker donné. La prod utilise
 * `TRACKER_FILE` (voir exports liés en bas) ; les tests passent un fichier temp
 * pour l'isolation.
 */
export function createTrackerWriter(trackerFile) {
  const LOCK_FILE = `${trackerFile}.lock`;

  async function tryAcquire() {
    let handle;
    try {
      handle = await open(LOCK_FILE, 'wx'); // EEXIST si déjà pris
    } catch (err) {
      if (err.code === 'EEXIST') return false;
      throw err;
    }
    try {
      await handle.writeFile(`${process.pid} ${Date.now()}\n`, 'utf-8');
    } finally {
      await handle.close();
    }
    return true;
  }

  async function stealIfStale() {
    try {
      const st = await stat(LOCK_FILE);
      if (Date.now() - st.mtimeMs > STALE_MS) {
        await unlink(LOCK_FILE).catch(() => {});
      }
    } catch {
      // lock disparu entre-temps : rien à faire
    }
  }

  async function acquireLock() {
    const deadline = Date.now() + MAX_WAIT_MS;
    for (;;) {
      if (await tryAcquire()) return;
      await stealIfStale();
      if (Date.now() >= deadline) {
        throw new Error(`tracker verrouillé (>${MAX_WAIT_MS}ms) : ${LOCK_FILE}`);
      }
      await sleep(RETRY_MS);
    }
  }

  const releaseLock = () => unlink(LOCK_FILE).catch(() => {}); // idempotent

  /** Exécute `fn` en section critique (lock détenu, toujours relâché). */
  async function withTrackerLock(fn) {
    await acquireLock();
    try {
      return await fn();
    } finally {
      await releaseLock();
    }
  }

  // Écriture atomique : temp par-pid puis rename (atomique même-FS).
  async function atomicWrite(content) {
    const tmp = `${trackerFile}.tmp.${process.pid}`;
    await writeFile(tmp, content, 'utf-8');
    await rename(tmp, trackerFile);
  }

  /**
   * Met à jour statut/notes d'UNE candidature (entreprise+poste), sous lock.
   * Aucune ligne supprimée, 11 colonnes conservées. Jette si statut invalide ou
   * candidature introuvable.
   */
  async function updateTrackerRow({ entreprise, poste, statut, notes }) {
    if (statut !== undefined && !STATUTS.includes(statut)) {
      throw new Error(`statut invalide : ${statut}`);
    }
    return withTrackerLock(async () => {
      const rows = await loadTracker(trackerFile);
      const match = rows.find(r =>
        norm(r.entreprise) === norm(entreprise) && norm(r.poste) === norm(poste));
      if (!match) throw new Error('candidature introuvable');
      if (statut !== undefined) match.statut = statut;
      if (notes !== undefined) match.notes = notes;
      await atomicWrite(serializeTracker(rows));
      return match;
    });
  }

  /**
   * Ajoute une nouvelle candidature, sous lock. `row` partiel sur COLUMNS ; clés
   * absentes remplies vides. Statut validé s'il est fourni. Renvoie la ligne écrite.
   */
  async function appendTrackerRow(row) {
    if (row?.statut && !STATUTS.includes(row.statut)) {
      throw new Error(`statut invalide : ${row.statut}`);
    }
    const clean = {};
    for (const col of COLUMNS) clean[col] = row?.[col] ?? '';
    return withTrackerLock(async () => {
      const rows = await loadTracker(trackerFile);
      rows.push(clean);
      await atomicWrite(serializeTracker(rows));
      return clean;
    });
  }

  return { withTrackerLock, updateTrackerRow, appendTrackerRow, LOCK_FILE, trackerFile };
}

// Instance liée au tracker de prod (utilisée par server.mjs et le worker).
const prod = createTrackerWriter(TRACKER_FILE);
export const withTrackerLock = prod.withTrackerLock;
export const updateTrackerRow = prod.updateTrackerRow;
export const appendTrackerRow = prod.appendTrackerRow;
export { TRACKER_FILE };

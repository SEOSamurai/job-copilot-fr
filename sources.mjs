// Politique de sources unique (T4 du plan open source, constat Codex 26).
//
// PROBLÈME : désactiver une source dans le scan ne suffisait pas. Le triage
// récupérait la description de n'importe quelle URL (LinkedIn compris, par son
// API invitée), et liveness vérifiait n'importe quelle URL, WTTJ compris, même
// désactivé. Trois endroits, trois règles.
//
// RÈGLE, la même pour le scan, le triage et liveness :
//   1. une source est ACTIVE si son provider existe (`providers/<id>.mjs`) ET si
//      son portail est `enabled` dans la config fusionnée ;
//   2. une URL qu'un provider actif reconnaît (`matchesUrl`) passe par SES
//      crochets (`descriptionFor`, `etatOffre`) ;
//   3. une URL d'un hôte RESTREINT (sites dont les conditions interdisent la
//      collecte automatisée) n'est jamais lue par le code générique : seul son
//      provider, s'il est présent et actif, peut y toucher ;
//   4. toute autre URL (page carrière d'une entreprise…) peut être lue par le
//      code générique.
//
// Config : `config/portals.yml` (publique) fusionnée avec
// `config/portals.private.yml` (facultative, jamais publiée) qui active des
// sources supplémentaires sur une machine donnée.

import { readFile } from 'node:fs/promises';
import { existsSync, readdirSync } from 'node:fs';
import { join, dirname, basename } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import yaml from 'js-yaml';

const __dirname = dirname(fileURLToPath(import.meta.url));

// Hôtes jamais lus par le code générique. Leurs conditions d'utilisation
// interdisent l'extraction automatisée, ou un anti-robot les protège.
export const HOTES_RESTREINTS = [
  /(^|\.)linkedin\.com$/,
  /(^|\.)indeed\.[a-z.]+$/,
  /(^|\.)apec\.fr$/,
  /(^|\.)hellowork\.com$/,
  /(^|\.)jobteaser\.com$/,
  /(^|\.)welcometothejungle\.com$/,
];

/** L'URL est-elle sur un hôte restreint ? Une URL illisible est traitée comme restreinte. PURE. */
export function hoteRestreint(url) {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return HOTES_RESTREINTS.some(re => re.test(host));
  } catch {
    return true;
  }
}

// ─── Registre des providers (D15) ────────────────────────────────────────────
// Découvert depuis `providers/*.mjs` : retirer le fichier d'une source retire la
// source, sans ligne orpheline. L'id vient du nom de fichier (`indeed-fr.mjs` →
// `indeed_fr`, la clé de portals.yml) et chaque provider DÉCLARE le même `id`.
// Les modules auxiliaires (`_browser.mjs`) commencent par `_`. Chargement paresseux.

/** `indeed-fr.mjs` → `indeed_fr`. PURE. */
export function providerIdFromFile(file) {
  return basename(file, '.mjs').replace(/-/g, '_');
}

/**
 * Découvre les providers d'un dossier. Jette si deux fichiers donnent le même id.
 * @returns {Record<string, () => Promise<object>>} id → chargeur paresseux validant
 */
export function discoverProviders(dir = join(__dirname, 'providers')) {
  const registry = {};
  const origin = {};
  for (const file of readdirSync(dir).sort()) {
    if (!file.endsWith('.mjs') || file.startsWith('_')) continue;
    const id = providerIdFromFile(file);
    if (origin[id]) throw new Error(`providers en conflit pour l'id « ${id} » : ${origin[id]} et ${file}`);
    origin[id] = file;
    registry[id] = async () => {
      let mod;
      try {
        mod = await import(pathToFileURL(join(dir, file)).href);
      } catch (e) {
        throw new Error(`provider ${file} : import impossible (${e.message})`);
      }
      if (mod.id !== id) throw new Error(`provider ${file} : exporte id « ${mod.id} », attendu « ${id} »`);
      if (typeof mod.scan !== 'function') throw new Error(`provider ${file} : export scan() manquant`);
      return mod;
    };
  }
  return registry;
}

// ─── Config ──────────────────────────────────────────────────────────────────

const isObj = v => v && typeof v === 'object' && !Array.isArray(v);

/** Fusion profonde : `over` gagne, les listes sont remplacées. PURE. */
export function fusionner(base, over) {
  if (!isObj(base) || !isObj(over)) return over === undefined ? base : over;
  const out = { ...base };
  for (const [k, v] of Object.entries(over)) out[k] = isObj(v) && isObj(base[k]) ? fusionner(base[k], v) : v;
  return out;
}

/** Config des portails : publique, puis surcharge privée si elle existe. */
export async function loadPortals({ root = __dirname } = {}) {
  const pub = yaml.load(await readFile(join(root, 'config', 'portals.yml'), 'utf-8')) ?? {};
  const privFile = join(root, 'config', 'portals.private.yml');
  if (!existsSync(privFile)) return pub;
  return fusionner(pub, yaml.load(await readFile(privFile, 'utf-8')) ?? {});
}

/**
 * Sources actives : provider présent ET portail activé.
 * @returns {Promise<{ id: string, mod: object }[]>}
 */
export async function sourcesActives({ root = __dirname, portals = null, registry = null } = {}) {
  const conf = portals ?? (await loadPortals({ root })).portals ?? {};
  const reg = registry ?? discoverProviders(join(root, 'providers'));
  const actives = [];
  for (const [id, cfg] of Object.entries(conf)) {
    if (!cfg?.enabled || !reg[id]) continue;
    actives.push({ id, mod: await reg[id]() });
  }
  return actives;
}

/** Provider actif qui reconnaît l'URL et expose le crochet demandé, ou null. PURE. */
export function crochetPour(url, actives, nom) {
  for (const { mod } of actives ?? []) {
    if (typeof mod.matchesUrl === 'function' && typeof mod[nom] === 'function' && mod.matchesUrl(url)) return mod[nom];
  }
  return null;
}

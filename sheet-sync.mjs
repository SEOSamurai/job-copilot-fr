// Synchro du tri vers un Google Sheet de suivi (un classeur par profil).
//
// PROBLÈME : une personne qui n'utilise pas Claude Code suit sa recherche dans
// un Google Sheet partagé. Les offres notées chaque matin par le tri
// (`triage.mjs`) doivent y arriver sans intervention, et sans jamais écraser ce
// qu'elle y saisit (cases cochées, résultats, commentaires).
//
// SOLUTION : le classeur porte un Apps Script déployé en application Web
// (`scripts/google-sheet-suivi.gs`). Ce module lui envoie TOUTES les offres
// notées du profil et la liste des offres closes ; le script n'ajoute que les
// liens absents et ne réécrit jamais une ligne existante. Envoyer tout (plutôt
// que le delta du jour) rend la synchro idempotente et auto-réparatrice : un
// matin manqué est rattrapé le lendemain.
//
// Config locale, jamais versionnée : `config/sheet-sync.local.json`
//   { "profils": { "<slug>": { "url": "https://script.google.com/macros/s/…/exec", "token": "…" } } }
//
// Usage : node sheet-sync.mjs [--profil <slug>] [--dry]
// Appelé automatiquement par `scan.mjs --triage`, juste après le tri.

import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveProfile } from './profiles.mjs';
import { STATUT_FILE } from './triage.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
export const CONFIG_FILE = join(__dirname, 'config', 'sheet-sync.local.json');

/** Lignes de triage.tsv en offres, dédoublonnées par lien (la dernière note gagne). PURE. */
export function offresDuTriage(contenu) {
  const parUrl = new Map();
  for (const l of contenu.split('\n').slice(1)) {
    if (!l.trim()) continue;
    const [date, url, entreprise, poste, lieu, source, score, verdict, raison] = l.replace(/\r$/, '').split('\t');
    if (!url) continue;
    if (/NE PAS POSTULER/i.test(poste || '')) continue; // annonces de test des portails
    parUrl.set(url.trim(), {
      date, url: url.trim(), entreprise, poste, lieu, source,
      score: Number(score) || '', verdict: (verdict || '').trim() || 'à trier', raison: raison || '',
    });
  }
  return [...parUrl.values()];
}

/** Liens des offres passées en `expirée` dans le pipeline. PURE. */
export function liensExpires(contenuPipeline) {
  return contenuPipeline.split('\n').slice(1)
    .map(l => l.replace(/\r$/, '').split('\t'))
    .filter(c => c[7] === 'expirée' && c[4])
    .map(c => c[4].trim());
}

/**
 * Date de repérage = date du scan (pipeline), pas celle du tri : un rattrapage
 * qui note d'un coup des offres vieilles de plusieurs semaines ne doit pas les
 * faire passer pour des offres du jour dans le sheet. PURE.
 */
export function avecDateDeReperage(offres, contenuPipeline) {
  const vu = new Map();
  for (const l of contenuPipeline.split('\n').slice(1)) {
    const c = l.replace(/\r$/, '').split('\t');
    if (c[4] && c[0] && !vu.has(c[4].trim())) vu.set(c[4].trim(), c[0]);
  }
  return offres.map(o => (vu.has(o.url) ? { ...o, date: vu.get(o.url) } : o));
}

async function lireConfig() {
  if (!existsSync(CONFIG_FILE)) return { profils: {} };
  return JSON.parse(await readFile(CONFIG_FILE, 'utf-8'));
}

export async function syncProfil(slug, cible, { dry = false, _fetch = fetch } = {}) {
  const profile = resolveProfile(slug);
  const triageFile = join(profile.dir, 'triage.tsv');
  if (!existsSync(triageFile)) return { slug, ajoutees: 0, note: 'pas de triage.tsv' };
  const pipeline = existsSync(profile.pipelineFile) ? await readFile(profile.pipelineFile, 'utf-8') : '';
  const offres = avecDateDeReperage(offresDuTriage(await readFile(triageFile, 'utf-8')), pipeline);
  const expirees = liensExpires(pipeline);
  // Bilan du dernier tri (triage.mjs) : le sheet affiche une alerte s'il a échoué.
  const statutFile = join(profile.dir, STATUT_FILE);
  const statut = existsSync(statutFile) ? JSON.parse(await readFile(statutFile, 'utf-8')) : null;
  if (dry) return { slug, offres: offres.length, expirees: expirees.length, statut: statut?.statut, dry: true };

  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), 120000);
  try {
    // Apps Script répond par une redirection 302 vers le résultat : fetch la suit.
    const rep = await _fetch(cible.url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ token: cible.token, offres, expirees, statut }),
      redirect: 'follow',
      signal: ac.signal,
    });
    const texte = await rep.text();
    let json;
    try { json = JSON.parse(texte); } catch { throw new Error(`réponse non JSON (HTTP ${rep.status}) : ${texte.slice(0, 120)}`); }
    if (!json.ok) throw new Error(json.erreur || 'refus du script');
    return { slug, ...json };
  } finally {
    clearTimeout(timer);
  }
}

export async function run(argv = process.argv.slice(2)) {
  const i = argv.indexOf('--profil');
  const seul = i !== -1 ? argv[i + 1] : null;
  const dry = argv.includes('--dry');
  const { profils = {} } = await lireConfig();
  const slugs = Object.keys(profils).filter(s => !seul || s === seul);
  if (!slugs.length) {
    console.log('\n📄 Synchro Google Sheet : aucun classeur configuré (config/sheet-sync.local.json).');
    return;
  }
  console.log('\n📄 Synchro Google Sheet');
  for (const slug of slugs) {
    try {
      const r = await syncProfil(slug, profils[slug], { dry });
      console.log(dry
        ? `  ${slug} : ${r.offres} offre(s), ${r.expirees} close(s) à envoyer (dry)`
        : `  ✓ ${slug} : ${r.ajoutees} ajoutée(s), ${r.expirees} passée(s) en expirée, ${r.total} au total`);
    } catch (e) {
      console.error(`  ✗ ${slug} : ${e.message}`);
      process.exitCode = 1;
    }
  }
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) run().catch(e => { console.error(`Erreur : ${e.message}`); process.exit(1); });

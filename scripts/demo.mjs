#!/usr/bin/env node
// Démo hors ligne en une commande (T6 du plan open source, D14 et D17).
//
//   npm run demo                 amorce les profils d'exemple, scanne les offres
//                                d'exemple, lance le tableau de bord
//   npm run demo -- --reset      repart de zéro (données des profils d'exemple seulement)
//   npm run demo -- --port 4400   autre port (si 4317 est déjà pris)
//   npm run demo -- --check      même chose, puis vérifie le parcours de bout en bout
//                                (offre → évaluation rejouée → PDF → tracker) et s'arrête
//
// Tout tourne pour de vrai, sauf l'appel au modèle : l'évaluation de l'agent est
// REJOUÉE depuis examples/replay/ (une vraie exécution enregistrée), et le chat
// le dit. Aucun appel réseau : chaque process Node de la démo charge
// scripts/offline-guard.mjs, qui fait échouer tout `fetch`.
//
// Les variables d'environnement sont posées ICI, pas dans package.json :
// `VAR=1 node …` ne marche pas dans le shell Windows des scripts npm.

import { spawn } from 'node:child_process';
import { cp, mkdir, rm, readdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
export const PROFILS_EXEMPLE = ['alice', 'bruno'];
// Date fixe : les offres d'exemple gardent le même âge à chaque démo (Codex 29).
export const DEMO_NOW = '2026-11-20T09:00:00Z';

/** Profils présents qui ne sont pas des profils d'exemple. */
export async function profilsReels(root = ROOT) {
  const dir = join(root, 'profils');
  if (!existsSync(dir)) return [];
  return (await readdir(dir, { withFileTypes: true }))
    .filter(e => e.isDirectory() && !e.name.startsWith('.') && !PROFILS_EXEMPLE.includes(e.name))
    .map(e => e.name);
}

/**
 * Amorce `profils/` depuis `examples/profils/`. Ne touche JAMAIS un vrai profil :
 * s'il en existe un, refus (constat Codex 3). Avec `reset`, efface seulement les
 * données des profils d'exemple.
 * @returns {Promise<string[]>} ce qui a été fait
 */
export async function amorcer({ root = ROOT, reset = false } = {}) {
  const reels = await profilsReels(root);
  if (reels.length) {
    throw new Error(
      `refus : profils/ contient de vrais profils (${reels.join(', ')}). La démo ne tourne que sur un clone `
      + 'sans données personnelles ; elle ne les lira ni ne les modifiera jamais. Clone le dépôt ailleurs pour la lancer.',
    );
  }
  const fait = [];
  for (const slug of PROFILS_EXEMPLE) {
    const dest = join(root, 'profils', slug);
    if (reset) {
      for (const d of [dest, join(root, 'output', slug), join(root, 'reports', slug)]) await rm(d, { recursive: true, force: true });
    }
    if (!existsSync(dest)) {
      await mkdir(join(root, 'profils'), { recursive: true });
      await cp(join(root, 'examples', 'profils', slug), dest, { recursive: true });
      fait.push(`profil d'exemple « ${slug} » copié`);
    }
  }
  return fait;
}

/** Environnement commun à tous les process de la démo. */
export function envDemo(root = ROOT, base = process.env) {
  const garde = pathToFileURL(join(root, 'scripts', 'offline-guard.mjs')).href;
  return {
    ...base,
    JFA_REPLAY: '1',
    JFA_OFFLINE: '1',
    JFA_DEMO_NOW: DEMO_NOW,
    NODE_OPTIONS: `${base.NODE_OPTIONS ?? ''} --import=${garde}`.trim(),
  };
}

function lancer(args, env, { attendre = true } = {}) {
  const child = spawn(process.execPath, args, { cwd: ROOT, env, stdio: attendre ? 'inherit' : ['ignore', 'pipe', 'inherit'] });
  if (!attendre) return child;
  return new Promise((ok, ko) => child.on('exit', code => (code === 0 ? ok() : ko(new Error(`${args[0]} : code ${code}`)))));
}

/**
 * Attend que NOTRE serveur réponde. Deux pièges vécus : le port peut être tenu
 * par un autre serveur JFA (le vrai tableau de bord de la machine), qui
 * répondrait à notre place ; et le nôtre peut mourir au démarrage (port pris).
 * On exige donc que notre process vive ET que le serveur n'expose que les
 * profils d'exemple.
 */
async function attendreServeur(base, serveur, essais = 50) {
  for (let i = 0; i < essais; i++) {
    if (serveur.exitCode !== null) {
      throw new Error(`le serveur de démo s'est arrêté au démarrage (port ${new URL(base).port} déjà pris ?). Relance avec un autre port : npm run demo -- --port 4400`);
    }
    try {
      const r = await realFetch(`${base}/api/profils`);
      if (r.ok) {
        const slugs = ((await r.json()).profils ?? []).map(p => p.slug).sort();
        if (slugs.join() !== PROFILS_EXEMPLE.join()) {
          throw new Error(`le port ${new URL(base).port} répond, mais ce n'est pas la démo (profils : ${slugs.join(', ')}). Relance avec un autre port : npm run demo -- --port 4400`);
        }
        return slugs;
      }
    } catch (e) {
      if (/n'est pas la démo/.test(e.message)) throw e;
      /* pas encore prêt */
    }
    await new Promise(r => setTimeout(r, 200));
  }
  throw new Error('le serveur de démo ne répond pas');
}

const realFetch = globalThis.fetch;

/**
 * --check : le parcours complet par le vrai serveur et le vrai worker.
 * Envoie une offre d'exemple qui a un rejeu, attend la fin du tour, et exige
 * un PDF réellement écrit et une ligne de tracker.
 */
async function verifierParcours(base, serveur) {
  await attendreServeur(base, serveur);
  const pipe = await (await realFetch(`${base}/api/pipeline?profil=alice`)).json();
  if (!pipe.nouvelles?.length) throw new Error('pipeline vide : le scan des offres d\'exemple n\'a rien ajouté');
  const { chargerRejeux } = await import('../worker/replay.mjs');
  const { lireOffres, texteOffre } = await import('../providers/fixtures.mjs');
  const { offerFingerprint } = await import('../worker/replay.mjs');
  const rejeux = await chargerRejeux(join(ROOT, 'examples', 'replay'));
  const offres = await lireOffres();
  const offre = offres.find(o => o.domaine === 'marketing' && rejeux.some(r => r.offre_sha256 === offerFingerprint(texteOffre(o))));
  if (!offre) throw new Error('aucun rejeu enregistré pour une offre marketing');

  const flux = await realFetch(`${base}/api/chat/stream`);
  const lecteur = flux.body.getReader();
  const fin = (async () => {
    const dec = new TextDecoder();
    let tampon = '';
    for (;;) {
      const { value, done } = await lecteur.read();
      if (done) throw new Error('flux du chat fermé');
      tampon += dec.decode(value, { stream: true });
      for (const bloc of tampon.split('\n\n').slice(0, -1)) {
        const ligne = bloc.split('\n').find(l => l.startsWith('data: '));
        if (!ligne) continue;
        const ev = JSON.parse(ligne.slice(6));
        if (ev.type === 'turn-done' || ev.type === 'turn-error') return ev;
      }
      tampon = tampon.slice(tampon.lastIndexOf('\n\n') + 2);
    }
  })();
  // Même chemin que le bouton « Évaluer » : le texte vient du serveur.
  const lu = await realFetch(`${base}/api/offre-exemple?url=${encodeURIComponent(offre.url)}`);
  if (!lu.ok) throw new Error(`/api/offre-exemple : HTTP ${lu.status}`);
  const { texte } = await lu.json();
  if (texte !== texteOffre(offre)) throw new Error('le serveur ne rend pas le texte canonique de l\'offre');
  const post = await realFetch(`${base}/api/chat/message`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text: texte, profile: 'alice', newJob: true }),
  });
  if (!post.ok) throw new Error(`message refusé : HTTP ${post.status}`);
  let minuteur;
  const ev = await Promise.race([fin, new Promise((_, ko) => { minuteur = setTimeout(() => ko(new Error('tour trop long (120 s)')), 120_000); })])
    .finally(() => clearTimeout(minuteur)); // sinon le process attend 120 s après un succès
  await lecteur.cancel().catch(() => {});
  const r = ev.result ?? {};
  if (ev.type === 'turn-error' || r.status !== 'done') throw new Error(`parcours en échec : ${ev.message ?? r.message ?? r.status}`);
  const pdfs = r.artifacts?.pdfs ?? [];
  if (!pdfs.length || !pdfs.every(p => existsSync(join(ROOT, p.path)))) throw new Error('aucun PDF réellement écrit');
  if (!r.artifacts?.tracker?.length) throw new Error('aucune ligne de tracker écrite');
  return { offre: `${offre.entreprise} · ${offre.poste}`, pdfs: pdfs.map(p => p.path), tracker: r.artifacts.tracker.length };
}

async function main(argv) {
  const reset = argv.includes('--reset');
  const check = argv.includes('--check');
  for (const f of await amorcer({ reset })) console.log(`✓ ${f}`);
  const env = envDemo();

  console.log('\n— Scan des offres d\'exemple (sans réseau)');
  await lancer(['scan.mjs', '--portail', 'fixtures'], env);

  const i = argv.indexOf('--port');
  const port = String((i >= 0 && argv[i + 1]) || env.PORT || (check ? 4399 : 4317));
  const serveur = lancer(['server.mjs'], { ...env, PORT: port }, { attendre: false });
  serveur.stdout.pipe(process.stdout);
  const base = `http://127.0.0.1:${port}`;
  const arreter = () => { serveur.kill(); };
  process.on('SIGINT', () => { arreter(); process.exit(130); });

  if (!check) {
    try {
      await attendreServeur(base, serveur);
    } catch (e) {
      arreter();
      throw e;
    }
    console.log(`\nDémo prête : ${base}/chat.html (profil « alice » ou « bruno »).`);
    console.log('Ouvre la veille, clique « Évaluer » sur une offre : l\'évaluation est rejouée, le PDF et le tracker sont réels.');
    return;
  }
  try {
    const r = await verifierParcours(base, serveur);
    console.log(`\n✓ parcours complet : ${r.offre} → ${r.pdfs.join(', ')} · ${r.tracker} ligne(s) de tracker`);
  } finally {
    arreter();
  }
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) main(process.argv.slice(2)).catch(e => { console.error(`\n✗ ${e.message}`); process.exit(1); });

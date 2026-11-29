// Entrée CLI du worker JFA (JFA-021). Dogfood depuis le terminal :
//   node worker.mjs --file offre.txt
//   node worker.mjs --text "..."            (ou pipe : cat offre.txt | node worker.mjs)
//   node worker.mjs --file offre.txt --force
//
// Le worker exécute le flux offre→PDF en moindre privilège (voir worker/run-job.mjs).
// server.mjs le spawnera par job (SSE) en JFA-023 ; ici c'est l'usage direct.

import { readFile } from 'node:fs/promises';
import { runJob, AUTH_REQUIRED_MESSAGE } from './worker/run-job.mjs';

const args = process.argv.slice(2);
const has = name => args.includes(`--${name}`);
const getArg = name => {
  const i = args.indexOf(`--${name}`);
  return i !== -1 && i + 1 < args.length ? args[i + 1] : null;
};

async function readStdin() {
  if (process.stdin.isTTY) return '';
  let data = '';
  for await (const chunk of process.stdin) data += chunk;
  return data;
}

// Impl mock pour --serve --mock : rejoue une séquence d'events sans SDK ni creds,
// pour tester la plomberie SSE (server ↔ navigateur) de bout en bout, vite.
async function mockRunJob({ offerText = '', attachments = [], profile = null, force = false, resume = null, onEvent = () => {} }) {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  // Rend les pièces jointes OBSERVABLES : c'est ainsi qu'on vérifie que le
  // chemin déposé a bien traversé server.mjs → stdin worker (JFA-033).
  if (attachments.length) {
    onEvent({ type: 'text', text: `[mock] pièces jointes reçues : ${attachments.join(', ')}` });
  }
  // « AUTHFAIL » dans le message simule une session expirée (test du rendu JFA-026).
  if (/AUTHFAIL/i.test(offerText)) {
    return {
      status: 'auth-required', message: AUTH_REQUIRED_MESSAGE, profile,
      artifacts: { pdfs: [], reports: [], tracker: [] }, sessionId: `mock-${profile ?? 'x'}`,
    };
  }
  // « ONBOARD » simule un tour d'onboarding (profil incomplet) pour vérifier l'UI.
  if (/ONBOARD/i.test(offerText)) {
    onEvent({ type: 'text', text: 'Bienvenue ! Deux questions pour commencer : ton prénom, et quel type de poste tu cherches ?' });
    onEvent({ type: 'tool', name: 'mcp__jfa__save_profile' });
    return {
      status: /ONBOARD-FIN/i.test(offerText) ? 'onboarding-done' : 'onboarding',
      profile,
      message: /ONBOARD-FIN/i.test(offerText)
        ? 'Profil enregistré (mock).'
        : 'Bienvenue ! Deux questions pour commencer : ton prénom, et quel type de poste tu cherches ?',
      artifacts: { pdfs: [], reports: [], tracker: [], profileFiles: [`profils/${profile ?? 'x'}/_profil.md`] },
      sessionId: `mock-${profile ?? 'x'}`,
    };
  }
  onEvent({ type: 'auth', apiKeySource: 'none' });
  if (!resume) onEvent({ type: 'session', sessionId: 'mock-session-1' });
  onEvent({ type: 'text', text: resume ? 'Je reprends ta candidature…' : "Je lis l'offre et j'évalue…" });
  await sleep(100);
  onEvent({ type: 'tool', name: 'Read' });
  onEvent({ type: 'tool', name: 'mcp__jfa__generate_pdf' });
  await sleep(100);
  const lowScore = /refus|nul|aucun match/i.test(offerText);
  const slug = profile ?? 'mock';
  const pdfs = (force || !lowScore)
    ? [{ type: 'cv', path: `output/${slug}/cv-mock.pdf` }, { type: 'lettre', path: `output/${slug}/lettre-mock.pdf` }]
    : [];
  return {
    status: pdfs.length ? 'done' : 'no-docs',
    profile,
    message: pdfs.length ? 'Candidature prête (mock).' : 'Score bas (mock) — aucun document. Tu peux forcer.',
    artifacts: { pdfs, reports: [`reports/${slug}/mock.md`], tracker: [{ op: 'append' }] },
    sessionId: `mock-${slug}`, apiKeySource: 'none', apiBilled: false, permissionDenials: [],
  };
}

async function main() {
  if (has('help')) {
    console.log(`Usage: node worker.mjs [--file <path> | --text <offre>] [--profil <slug>] [--force] [--timeout <s>]
       node worker.mjs --serve [--mock]
       node worker.mjs --profils            (liste les profils)

  --file    fichier texte contenant l'offre
  --text    texte de l'offre en argument
  --profil  slug du profil (obligatoire dès qu'il y a plusieurs profils)
  --force   génère CV+lettre même si le score est sous le seuil
  --timeout timeout du tour en secondes
  --serve   mode worker persistant (messages JSON sur stdin, events sur stdout) — utilisé par server.mjs
  --mock    (avec --serve) rejoue des events factices sans SDK (test plomberie)
  (sans --file/--text, l'offre est lue sur stdin)`);
    return;
  }

  if (has('profils')) {
    const { listProfiles } = await import('./profiles.mjs');
    const all = await listProfiles();
    if (!all.length) { console.log('Aucun profil. Crée-en un via le chat (onboarding).'); return; }
    for (const p of all) {
      console.log(`- ${p.slug}${p.hasFixtures ? '' : '  (onboarding incomplet)'}`);
    }
    return;
  }

  if (has('serve')) {
    const { runServe } = await import('./worker/serve.mjs');
    // --replay (démo, D17) passe AVANT --mock : il garde le vrai runJob et ne
    // remplace que l'appel au modèle ; le mock, lui, remplace runJob en entier.
    if (has('replay')) {
      const { fileURLToPath } = await import('node:url');
      const { chargerRejeux, createReplayRunJob } = await import('./worker/replay.mjs');
      if (process.env.JFA_OFFLINE) {
        // Démo hors ligne : tout appel réseau depuis ce process est une erreur visible.
        globalThis.fetch = async (u) => { throw new Error(`démo hors ligne : appel réseau refusé (${u})`); };
      }
      const rejeux = await chargerRejeux(fileURLToPath(new URL('./examples/replay/', import.meta.url)));
      await runServe({ runJobImpl: createReplayRunJob({ rejeux, runJob }) });
      return;
    }
    await runServe(has('mock') ? { runJobImpl: mockRunJob } : {});
    return;
  }

  let offerText = getArg('text');
  const file = getArg('file');
  if (file) offerText = await readFile(file, 'utf-8');
  if (!offerText) offerText = await readStdin();

  const timeoutSec = Number(getArg('timeout')) || 0;
  const res = await runJob({
    offerText,
    profile: getArg('profil'),
    force: has('force'),
    timeoutMs: timeoutSec > 0 ? timeoutSec * 1000 : undefined,
    onEvent: e => {
      if (e.type === 'tool') process.stderr.write(`  · ${e.name}\n`);
      else if (e.type === 'warn') process.stderr.write(`  ⚠ ${e.message}\n`);
    },
  });

  console.log(`\n[${res.status}] ${res.message ?? ''}`);
  if (res.artifacts?.pdfs?.length) {
    console.log('PDF :', res.artifacts.pdfs.map(p => p.path).join(', '));
  }
  if (res.apiKeySource) console.error(`  (source auth : ${res.apiKeySource}${res.apiKeySource === 'oauth' ? ' = abonnement' : ''})`);
  if (res.apiBilled) {
    console.error(`\n⚠ ALERTE : source clé = ${res.apiKeySource} (≠ oauth) → facturation API, pas abonnement.`);
  }
  if (res.status === 'auth-required') {
    console.error('\n👉 Reconnexion : lance `claude login` dans un terminal, puis relance.');
  }
  // Statuts "sains" (blocked/no-docs) = exit 0 ; error et auth-required = exit 1.
  process.exit(['error', 'auth-required'].includes(res.status) ? 1 : 0);
}

main().catch(err => {
  console.error(`worker: ${err.message}`);
  process.exit(1);
});

#!/usr/bin/env node
// Capture d'un rejeu de démo (T6 du plan open source, D17).
//
// Lance une VRAIE évaluation (agent Claude, sur l'abonnement) d'une offre
// d'exemple pour un profil d'exemple, et enregistre le strict nécessaire pour
// la rejouer hors ligne : les appels d'outils `mcp__jfa__*` RÉUSSIS, dans
// l'ordre, et le texte final. Jamais la transcription brute (elle porterait des
// chemins locaux, le prompt système, des identifiants de session).
//
// À lancer UNIQUEMENT dans un clone assaini (constat Codex 23) : les lectures de
// l'agent sont autorisées à l'échelle du projet, donc un vrai profil présent
// dans `profils/` pourrait être lu. Le script refuse de tourner si `profils/`
// contient autre chose que les profils d'exemple.
//
//   node scripts/capture-replay.mjs --root <clone-assaini> --profil alice \
//        --offre examples/offres/atelier-sorbe-contenus.txt [--out <fichier.json>]

import { query } from '@anthropic-ai/claude-agent-sdk';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { join, basename, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runJob } from '../worker/run-job.mjs';
import { validateReplay, offerFingerprint, REPLAY_SCHEMA } from '../worker/replay.mjs';
import { TOOLS_VERSION } from '../worker/tools.mjs';
import { parseOffre, texteOffre, urlOffre } from '../providers/fixtures.mjs';
import { profilsReels, PROFILS_EXEMPLE } from './demo.mjs';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..');

/**
 * Enveloppe le `query` du SDK : laisse passer tous les messages, et retient
 * les appels d'outils jfa qui ont RÉUSSI (tool_result sans is_error).
 */
export function capturer(queryImpl = query) {
  const steps = [];
  const enCours = new Map();
  const etat = { model: null, texte: '' };
  const wrapped = (args) => {
    const it = queryImpl(args);
    return (async function* () {
      for await (const msg of it) {
        if (msg.type === 'system' && msg.subtype === 'init') etat.model = msg.model ?? null;
        for (const b of msg.message?.content ?? []) {
          if (msg.type === 'assistant' && b.type === 'tool_use' && String(b.name).startsWith('mcp__jfa__')) {
            enCours.set(b.id, { tool: b.name, input: b.input });
          } else if (msg.type === 'user' && b.type === 'tool_result' && enCours.has(b.tool_use_id)) {
            if (!b.is_error) steps.push(enCours.get(b.tool_use_id));
            enCours.delete(b.tool_use_id);
          }
        }
        if (msg.type === 'result') etat.texte = msg.result ?? '';
        yield msg;
      }
    })();
  };
  return { wrapped, steps, etat };
}

function arg(argv, name) {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
}

async function main(argv) {
  const root = resolve(arg(argv, '--root') ?? '');
  const profil = arg(argv, '--profil');
  const offreFile = arg(argv, '--offre');
  if (!arg(argv, '--root') || !profil || !offreFile) throw new Error('usage : --root <clone> --profil <slug> --offre <fichier.txt> [--out <json>]');
  if (resolve(root) === resolve(REPO)) throw new Error('refus : --root est le dépôt de travail ; capturer dans un clone assaini');
  const reels = await profilsReels(root);
  if (reels.length) throw new Error(`refus : profils non fictifs dans ${root}/profils (${reels.join(', ')})`);
  if (!PROFILS_EXEMPLE.includes(profil)) throw new Error(`refus : ${profil} n'est pas un profil d'exemple`);

  const offre = parseOffre(await readFile(offreFile, 'utf-8'), offreFile);
  const offerText = texteOffre(offre);
  const out = arg(argv, '--out') ?? join(REPO, 'examples', 'replay', `${basename(offreFile, '.txt')}.json`);
  console.log(`Capture : ${profil} × ${basename(offreFile)} (${urlOffre(offreFile)}), dans ${root}`);

  const { wrapped, steps, etat } = capturer();
  const res = await runJob({
    offerText, profile: profil, projectRoot: root, timeoutMs: 600_000, _query: wrapped,
    onEvent: e => { if (e.type === 'tool') console.log(`  outil : ${e.name}`); },
  });
  console.log(`Statut : ${res.status}${res.message ? ` · ${String(res.message).slice(0, 200)}` : ''}`);
  if (!['done', 'no-docs'].includes(res.status)) throw new Error(`évaluation non terminée (${res.status}) : rien enregistré`);

  const rejeu = validateReplay({
    schema: REPLAY_SCHEMA,
    offre_sha256: offerFingerprint(offerText),
    tools_version: TOOLS_VERSION,
    model: etat.model ?? 'inconnu',
    date: new Date().toISOString().slice(0, 10),
    steps,
    texte_assistant: etat.texte,
  });
  await mkdir(dirname(out), { recursive: true });
  await writeFile(out, `${JSON.stringify(rejeu, null, 2)}\n`);
  console.log(`Rejeu enregistré : ${out} (${steps.length} étape(s), PDF : ${res.artifacts?.pdfs?.length ?? 0})`);
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) main(process.argv.slice(2)).catch(e => { console.error(`✗ ${e.message}`); process.exit(1); });

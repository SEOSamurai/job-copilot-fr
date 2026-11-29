// Rejeu d'une évaluation enregistrée (démo hors ligne, D14/D17 du plan open source).
//
// Le rejeu remplace UNIQUEMENT l'appel au modèle. Il se branche sur le point
// d'injection `runJob({ _query })` et rend des messages au format du SDK, donc
// tout le reste de runJob tourne pour de vrai : choix du profil, scrub d'env,
// construction des outils, interprétation du résultat.
//
// Les outils `mcp__jfa__*` ne sont PAS appelés en direct : le rejeu ouvre un vrai
// client MCP sur le serveur que runJob lui passe (`options.mcpServers.jfa`). Les
// entrées passent donc par la même validation zod et les mêmes handlers qu'en mode
// réel (contrôle des faits, périmètre du profil, writer unique du tracker). Un
// outil qui renvoie `isError` ARRÊTE le rejeu : rien de ce qui suit ne s'exécute.
//
// Ce que le rejeu ne reproduit pas : la décision de permission du SDK
// (`canUseTool`). Les outils jfa y sont de toute façon auto-autorisés ; le dire
// plutôt que le simuler.
//
// Format d'un fichier de rejeu : champs autorisés seulement, jamais une
// transcription brute (elle porterait chemins locaux, prompts, identifiants).

import { createHash } from 'node:crypto';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';

export const REPLAY_SCHEMA = 1;
const TOP_FIELDS = ['schema', 'offre_sha256', 'tools_version', 'model', 'date', 'steps', 'texte_assistant'];
const STEP_FIELDS = ['tool', 'input'];
const TOOL_PREFIX = 'mcp__jfa__';

export class ReplayError extends Error {
  constructor(message) {
    super(`rejeu refusé : ${message}`);
    this.name = 'ReplayError';
  }
}

/** Empreinte stable d'un texte d'offre (espaces de bord et fins de ligne normalisés). PURE. */
export function offerFingerprint(text) {
  const norm = String(text ?? '').replace(/\r\n/g, '\n').trim();
  return createHash('sha256').update(norm, 'utf-8').digest('hex');
}

// Un chemin absolu dans une entrée d'outil trahit une capture brute (cwd de la
// machine de capture). Les outils jfa ne prennent que des noms de fichiers.
const ABSOLUTE_PATH = /(^|[\s"'(])([A-Za-z]:[\\/]|\\\\|\/(?:Users|home|root|mnt|tmp)\/)/;

function assertNoAbsolutePath(value, where) {
  if (typeof value === 'string') {
    if (ABSOLUTE_PATH.test(value)) throw new ReplayError(`chemin absolu dans ${where}`);
  } else if (Array.isArray(value)) {
    value.forEach((v, i) => assertNoAbsolutePath(v, `${where}[${i}]`));
  } else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) assertNoAbsolutePath(v, `${where}.${k}`);
  }
}

/**
 * Valide la forme d'un rejeu (schéma à champs autorisés). Jette ReplayError. PURE.
 * @returns {object} le rejeu, inchangé
 */
export function validateReplay(replay) {
  if (!replay || typeof replay !== 'object' || Array.isArray(replay)) {
    throw new ReplayError('fichier vide ou illisible');
  }
  const extra = Object.keys(replay).filter(k => !TOP_FIELDS.includes(k));
  if (extra.length) throw new ReplayError(`champ non autorisé : ${extra.join(', ')}`);
  if (replay.schema !== REPLAY_SCHEMA) throw new ReplayError(`schéma ${replay.schema} inconnu (attendu ${REPLAY_SCHEMA})`);
  if (!/^[0-9a-f]{64}$/.test(String(replay.offre_sha256 ?? ''))) throw new ReplayError('empreinte d\'offre manquante');
  if (typeof replay.tools_version !== 'string' || !replay.tools_version) throw new ReplayError('version des outils manquante');
  if (!Array.isArray(replay.steps)) throw new ReplayError('`steps` doit être une liste');
  replay.steps.forEach((s, i) => {
    if (!s || typeof s !== 'object') throw new ReplayError(`étape ${i} invalide`);
    const bad = Object.keys(s).filter(k => !STEP_FIELDS.includes(k));
    if (bad.length) throw new ReplayError(`étape ${i} : champ non autorisé : ${bad.join(', ')}`);
    if (typeof s.tool !== 'string' || !s.tool.startsWith(TOOL_PREFIX)) {
      throw new ReplayError(`étape ${i} : seuls les outils ${TOOL_PREFIX}* se rejouent (reçu ${s.tool})`);
    }
    if (!s.input || typeof s.input !== 'object' || Array.isArray(s.input)) {
      throw new ReplayError(`étape ${i} : entrée manquante`);
    }
  });
  assertNoAbsolutePath(replay.steps, 'steps');
  assertNoAbsolutePath(replay.texte_assistant ?? '', 'texte_assistant');
  return replay;
}

const textOf = r => (r?.content ?? []).filter(c => c.type === 'text').map(c => c.text).join('\n');

/**
 * Fabrique un `_query` compatible avec runJob qui rejoue `replay`.
 * @param {object} replay       rejeu validé par validateReplay
 * @param {object} ctx
 * @param {string} ctx.offerText texte de l'offre réellement soumise : son empreinte
 *                               doit correspondre, sinon refus (jamais « adapté »)
 */
export function createReplayQuery(replay, { offerText } = {}) {
  validateReplay(replay);
  if (offerFingerprint(offerText) !== replay.offre_sha256) {
    throw new ReplayError('ce rejeu a été enregistré pour une autre offre');
  }

  return function replayQuery({ options = {} } = {}) {
    const signal = options.abortController?.signal;
    const sdkServer = options.mcpServers?.jfa;
    const sessionId = `replay-${replay.offre_sha256.slice(0, 12)}`;

    return (async function* run() {
      if (!sdkServer?.instance) throw new ReplayError('serveur d\'outils jfa absent des options');
      const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
      await sdkServer.instance.connect(serverSide);
      const client = new Client({ name: 'jfa-replay', version: String(REPLAY_SCHEMA) });
      await client.connect(clientSide);
      try {
        const version = client.getServerVersion()?.version;
        if (version !== replay.tools_version) {
          throw new ReplayError(`outils en version ${version}, rejeu enregistré en ${replay.tools_version}`);
        }
        yield { type: 'system', subtype: 'init', apiKeySource: 'none', session_id: sessionId, replay: true };

        for (const step of replay.steps) {
          if (signal?.aborted) throw new Error('rejeu interrompu (abort)');
          const id = `${sessionId}-${replay.steps.indexOf(step)}`;
          yield {
            type: 'assistant',
            session_id: sessionId,
            message: { content: [{ type: 'tool_use', id, name: step.tool, input: step.input }] },
          };
          const res = await client.callTool({ name: step.tool.slice(TOOL_PREFIX.length), arguments: step.input });
          if (res.isError) {
            const why = textOf(res);
            yield {
              type: 'assistant',
              session_id: sessionId,
              message: { content: [{ type: 'text', text: `(réponse enregistrée) L'outil ${step.tool} a refusé : ${why}` }] },
            };
            yield { type: 'result', subtype: 'success', is_error: false, session_id: sessionId, result: why, replay: true, stoppedAt: step.tool };
            return;
          }
        }

        if (replay.texte_assistant) {
          yield {
            type: 'assistant',
            session_id: sessionId,
            message: { content: [{ type: 'text', text: replay.texte_assistant }] },
          };
        }
        yield { type: 'result', subtype: 'success', is_error: false, session_id: sessionId, result: replay.texte_assistant ?? '', replay: true };
      } finally {
        await client.close();
      }
    })();
  };
}

// ─── Mode démo : choisir le rejeu d'une offre et l'exécuter dans le vrai runJob ──

/** Charge et valide les rejeux d'un dossier. Un fichier invalide fait échouer le chargement. */
export async function chargerRejeux(dir) {
  const { readdir, readFile } = await import('node:fs/promises');
  const { existsSync } = await import('node:fs');
  const { join } = await import('node:path');
  if (!existsSync(dir)) return [];
  const files = (await readdir(dir)).filter(f => f.endsWith('.json')).sort();
  return Promise.all(files.map(async f => {
    try {
      return validateReplay(JSON.parse(await readFile(join(dir, f), 'utf-8')));
    } catch (e) {
      throw new ReplayError(`${f} : ${e.message.replace(/^rejeu refusé : /, '')}`);
    }
  }));
}

export const BANDEAU_REJEU = 'Réponse enregistrée : démo hors ligne, aucun modèle n\'est appelé. Les outils (contrôle des faits, PDF, tracker) tournent, eux, pour de vrai.';
export const AUCUN_REJEU = "Cette démo ne rejoue que les offres d'exemple (bouton « Évaluer » du pipeline). Pour évaluer une vraie offre, lance l'outil avec ton abonnement Claude : `npm run dashboard`.";

/**
 * Fabrique un `runJobImpl` pour `worker.mjs --serve --replay` : le VRAI runJob,
 * avec `_query` remplacé par le rejeu dont l'empreinte correspond à l'offre.
 * @param {{ rejeux: object[], runJob: Function }} deps
 */
export function createReplayRunJob({ rejeux, runJob }) {
  return async (args = {}) => {
    const { offerText = '', resume = null, onEvent = () => {} } = args;
    const rejeu = rejeux.find(r => r.offre_sha256 === offerFingerprint(offerText));
    if (resume || !rejeu) {
      return { status: 'error', message: resume ? `Pas de suite de conversation en démo. ${AUCUN_REJEU}` : AUCUN_REJEU, profile: args.profile ?? null };
    }
    onEvent({ type: 'text', text: BANDEAU_REJEU });
    const res = await runJob({ ...args, _query: createReplayQuery(rejeu, { offerText }) });
    // Le chat remplace le texte diffusé par le message final : le bandeau doit
    // aussi y figurer, sinon il disparaît à la fin du tour (vu dans le navigateur).
    return { ...res, message: [`(${BANDEAU_REJEU})`, res.message].filter(Boolean).join('\n\n') };
  };
}

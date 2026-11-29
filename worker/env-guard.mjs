// Garde d'environnement : zéro clé API (JFA-021 / Success Criteria).
//
// Tout JFA tourne sur l'abonnement Claude (OAuth, lu depuis
// ~/.claude/.credentials.json). Si une variable d'API traîne dans l'env (machine
// de dev), le SDK/CLI bascule en FACTURATION API au lieu de l'abonnement. Le
// worker doit donc scrubber ces variables de l'env du subprocess + assert
// qu'elles ont bien disparu avant de lancer l'agent.
//
// Le SDK remplace entièrement l'env du subprocess quand on passe `env` — on lui
// passe donc un clone scrubbé de process.env (PATH/USERPROFILE/HOME conservés,
// donc les creds OAuth sur disque restent trouvables).

export const API_ENV_KEYS = [
  'ANTHROPIC_API_KEY',
  'ANTHROPIC_AUTH_TOKEN',
  'CLAUDE_CODE_USE_BEDROCK',
  'CLAUDE_CODE_USE_VERTEX',
];

// Une valeur est "dangereuse" (bascule facturation) si la clé est présente avec
// une valeur active. '', '0', 'false' = inoffensif (équivaut à absente).
function isDangerous(value) {
  if (value === undefined || value === null) return false;
  const v = String(value).trim().toLowerCase();
  return v !== '' && v !== '0' && v !== 'false';
}

/**
 * Renvoie les clés API présentes avec une valeur active dans `env`.
 * @param {Record<string,string|undefined>} [env]
 * @returns {string[]}
 */
export function findApiKeys(env = process.env) {
  return API_ENV_KEYS.filter(k => isDangerous(env[k]));
}

/**
 * Clone `env` sans AUCUNE des clés API (supprimées, pas seulement vidées).
 * @param {Record<string,string|undefined>} [env]
 * @returns {Record<string,string|undefined>}
 */
export function scrubApiEnv(env = process.env) {
  const clean = { ...env };
  for (const k of API_ENV_KEYS) delete clean[k];
  return clean;
}

/**
 * Produit l'env scrubbé pour le subprocess worker et ASSERTE qu'aucune clé API
 * dangereuse ne subsiste. Jette si l'assert échoue (ceinture + bretelles).
 * @param {Record<string,string|undefined>} [env]
 * @returns {Record<string,string|undefined>}
 */
export function cleanEnvForWorker(env = process.env) {
  const clean = scrubApiEnv(env);
  const leaked = findApiKeys(clean);
  if (leaked.length) {
    throw new Error(`scrub env échoué, clés API résiduelles : ${leaked.join(', ')}`);
  }
  return clean;
}

/**
 * Options de `spawn` du process worker (constat Codex 16) : l'environnement est
 * scrubbé AVANT le lancement. Sans ça, le process enfant héritait de toutes les
 * variables du serveur, clés API comprises, et seul l'environnement passé
 * ensuite au SDK était nettoyé. Jette si une clé subsiste (cleanEnvForWorker).
 * @param {string} cwd
 * @param {Record<string,string|undefined>} [env]
 */
export function workerSpawnOptions(cwd, env = process.env) {
  return { cwd, env: cleanEnvForWorker(env) };
}

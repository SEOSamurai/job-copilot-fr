// Garde réseau de la démo hors ligne (T6 du plan open source, constat Codex 11).
//
// Chargé par `scripts/demo.mjs` dans CHAQUE process Node de la démo (serveur,
// worker, scan) via NODE_OPTIONS=--import, que les process enfants héritent.
// Tout `fetch` lève : une démo qui annonce « hors ligne » ne doit pas pouvoir
// sortir sur le réseau par un chemin oublié, et si elle essaie, ça se voit.
globalThis.fetch = async (input) => {
  const url = typeof input === 'string' ? input : input?.url ?? String(input);
  throw new Error(`démo hors ligne : appel réseau refusé (${url})`);
};

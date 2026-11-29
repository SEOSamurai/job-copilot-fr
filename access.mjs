// Contrôle d'accès du serveur local (JFA-030).
//
// PROBLÈME : `server.listen(PORT)` sans hôte écoute sur TOUTES les interfaces,
// et aucun endpoint n'était protégé. Sur un réseau partagé, n'importe qui
// pouvait piloter l'agent (sur l'abonnement de la personne qui administre l'outil) et télécharger les
// CV/rapports — qui contiennent des données personnelles.
//
// RÈGLE : par défaut on n'écoute que sur la boucle locale (127.0.0.1). Pour
// exposer au réseau local (la personne depuis une autre machine), il faut
// choisir explicitement l'hôte ET fournir un jeton partagé ; sans jeton, le
// serveur refuse de démarrer plutôt que de s'ouvrir en clair.
//
// Le jeton n'est pas un système d'authentification multi-utilisateur : c'est un
// garde-barrière pour un outil de foyer. Il ne remplace pas HTTPS sur un réseau
// non fiable.

const LOOPBACK = new Set(['127.0.0.1', 'localhost', '::1']);

export function isLoopback(host) {
  return LOOPBACK.has(String(host ?? '').trim());
}

/**
 * Résout la configuration d'accès depuis l'environnement. PURE.
 * @param {Record<string,string|undefined>} env
 * @returns {{host:string, token:string|null, loopbackOnly:boolean, error:string|null}}
 */
export function resolveAccess(env = process.env) {
  const host = (env.JFA_HOST || '127.0.0.1').trim();
  const token = (env.JFA_TOKEN || '').trim() || null;
  const loopbackOnly = isLoopback(host);
  // Exposition réseau sans jeton = refus de démarrer (fail-closed).
  const error = (!loopbackOnly && !token)
    ? `Refus de démarrer : JFA_HOST=${host} expose le serveur au réseau sans JFA_TOKEN. `
      + 'Définis un jeton (JFA_TOKEN=…) ou reste en 127.0.0.1.'
    : null;
  return { host, token, loopbackOnly, error };
}

/** Extrait le jeton présenté par un client (en-tête ou paramètre `t`). */
export function extractToken(req, url) {
  const header = req.headers?.['x-jfa-token'];
  if (typeof header === 'string' && header.trim()) return header.trim();
  const auth = req.headers?.authorization;
  if (typeof auth === 'string' && /^Bearer\s+/i.test(auth)) return auth.replace(/^Bearer\s+/i, '').trim();
  const q = url?.searchParams?.get('t');
  return q ? q.trim() : null;
}

// Comparaison à temps constant (évite de fuiter le jeton octet par octet).
function safeEqual(a, b) {
  const A = String(a ?? '');
  const B = String(b ?? '');
  if (A.length !== B.length) return false;
  let diff = 0;
  for (let i = 0; i < A.length; i++) diff |= A.charCodeAt(i) ^ B.charCodeAt(i);
  return diff === 0;
}

/**
 * Le chemin demandé exige-t-il un jeton ? Les données (API, artefacts) oui ;
 * les pages/JS statiques non, sinon le navigateur ne peut pas charger l'UI qui
 * porte le jeton.
 */
export function pathNeedsToken(path) {
  return path.startsWith('/api/') || path.startsWith('/output/');
}

/**
 * Autorise (ou non) une requête. PURE.
 * @returns {{ok:true} | {ok:false, status:number, error:string}}
 */
export function authorize({ access, req, url, path }) {
  if (!access.token) return { ok: true }; // boucle locale sans jeton : rien à vérifier
  if (!pathNeedsToken(path)) return { ok: true };
  const presented = extractToken(req, url);
  if (!presented) return { ok: false, status: 401, error: 'jeton requis' };
  if (!safeEqual(presented, access.token)) return { ok: false, status: 403, error: 'jeton invalide' };
  return { ok: true };
}

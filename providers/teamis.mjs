// Team.is — cabinet de recrutement (job board Nicoka public).
//
// Pas de moteur de recherche côté site : TOUTES les offres (~450, tous métiers,
// beaucoup d'industrie et de logistique) tiennent sur une seule page HTML
// statique. Donc un seul fetch, sans navigateur, et le filtrage se fait ici, sur
// l'intitulé. Comme le fetch est unique, filtrer avec la liste COMPLÈTE de mots
// clés du domaine (`filters.mots_cles`) ne coûte rien : la rotation de requêtes
// de scan.mjs n'a de sens que pour les portails à une requête par recherche.
//
// L'entreprise cliente n'est jamais nommée par le cabinet : on écrit
// « TEAM.IS (client confidentiel) ». La page de détail porte un JSON-LD
// JobPosting (description, salaire, contrat) que triage.mjs lit tout seul.

// Identifiant de la source, vérifié par le registre de scan.mjs (= nom de fichier, tirets → _).
export const id = 'teamis';

const PROVIDER_NAME = 'teamis';
const LIST_URL = 'https://teamis.nicoka.com/public/jobs/';
const ENTREPRISE = 'TEAM.IS (client confidentiel)';

const decode = s => String(s)
  .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&#0?39;|&apos;/g, "'")
  .replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim();

/** Minuscules, sans accents : « Intelligence Artificielle » ≡ « intelligence artificielle ». */
const norm = s => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Offres de la page liste : { titre, lieu, url }. PURE. */
export function parseListing(html) {
  const jobs = [];
  for (const bloc of String(html).split(/<div class="job[^"]*" id="job-\d+">/).slice(1)) {
    const a = bloc.match(/<h5 class="job-title"><a href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/);
    if (!a) continue;
    const lieu = bloc.match(/<li class="job-location">(?:<i[^>]*><\/i>)?([\s\S]*?)<\/li>/);
    jobs.push({ titre: decode(a[2].replace(/<[^>]+>/g, '')), lieu: lieu ? decode(lieu[1]) : '', url: a[1] });
  }
  return jobs;
}

/**
 * Premier mot clé trouvé dans l'intitulé, en MOT ENTIER (sinon « IA » matcherait
 * « spécialiste », et « agent » les agents logistiques). PURE.
 */
export function motCleTrouve(titre, motsCles) {
  const t = norm(titre);
  return motsCles.find(k => {
    const esc = norm(k).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`(^|[^a-z0-9])${esc}($|[^a-z0-9])`).test(t);
  }) ?? null;
}

export async function scan(queries, filters = {}) {
  const motsCles = [...new Set([...(filters.mots_cles?.[filters.domaine] ?? []), ...queries])];
  const r = await fetch(LIST_URL, {
    headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 'Accept-Language': 'fr-FR,fr;q=0.9' },
    signal: AbortSignal.timeout(20000),
  });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);

  const date_scan = new Date().toISOString().split('T')[0];
  const results = [];
  for (const job of parseListing(await r.text())) {
    const query = motCleTrouve(job.titre, motsCles);
    if (query) results.push({ ...job, entreprise: ENTREPRISE, source: PROVIDER_NAME, query, date_scan });
  }
  return results;
}

export async function verify(url) {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(10000) });
    return r.status === 200;
  } catch {
    return false;
  }
}

import { readFile, writeFile, appendFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';
// La veille est scopée par profil depuis JFA-034 : mêmes chemins que le reste
// des données personnelles (JFA-029), résolus par le même module.
import { listProfiles, resolveProfile } from './profiles.mjs';
import { discoverProviders, loadPortals } from './sources.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));

// JFA-034 : la veille est SCOPÉE PAR PROFIL. Il n'y a plus de pipeline global
// `data/pipeline.tsv` — deux personnes de domaines différents (marketing / ia)
// se partageaient un même flux d'offres, ce qui est le défaut que JFA-029 a
// corrigé pour le tracker et le CV. Chaque profil a sa veille et son historique
// de dédup : `profils/<slug>/pipeline.tsv` et `profils/<slug>/scan-history.tsv`.
const PIPELINE_HEADER = 'date\tentreprise\tposte\tlieu\turl\tsource\tquery\tstatut\n';
const HISTORY_HEADER = 'date\tentreprise\tposte\tlieu\turl\tsource\n';

// Registre des providers et config des portails : sources.mjs (politique de
// sources unique, partagée avec le triage et liveness). Ré-exportés ici pour les
// appelants existants.
export { discoverProviders, providerIdFromFile } from './sources.mjs';

const PROVIDERS = discoverProviders(join(__dirname, 'providers'));

// Config publique + surcharge privée facultative (config/portals.private.yml).
const loadConfig = () => loadPortals({ root: __dirname });

// Config des archétypes par domaine (JFA-034). Le mapping libellé → clé vivait
// en dur ici et ne connaissait que le marketing : un profil `domaine: ia` n'en
// matchait aucun, et le scan cherchait zéro requête sans le dire.
async function loadArchetypeConfig() {
  const p = join(__dirname, 'config', 'archetypes.yml');
  if (!existsSync(p)) return { domaines: {}, repli: {} };
  return yaml.load(await readFile(p, 'utf-8')) ?? { domaines: {}, repli: {} };
}

// Profil d'UN candidat : `profils/<slug>/profile.yml` (JFA-029).
// `config/profile.yml` n'est plus lu — c'est le chemin d'avant le cloisonnement.
async function loadProfileYml(profile) {
  if (!existsSync(profile.profileYml)) return null;
  return yaml.load(await readFile(profile.profileYml, 'utf-8'));
}

function slugify(s) {
  return (s || '')
    .toLowerCase()
    .normalize('NFD').replace(/\p{Diacritic}/gu, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

// Clé de dédup inter-portails : même offre republiée sur WTTJ et LinkedIn
// a une URL différente mais entreprise+titre+lieu identiques.
function offerKey(entreprise, titre, lieu) {
  return `${slugify(entreprise)}|${slugify(titre)}|${slugify(lieu)}`;
}

async function loadHistory(historyFile) {
  const urls = new Set();
  const keys = new Set();
  if (!existsSync(historyFile)) return { urls, keys };
  const content = await readFile(historyFile, 'utf-8');
  for (const line of content.split('\n').slice(1)) {
    const parts = line.split('\t');
    if (!parts[0]) continue; // ligne vide
    if (parts[4]) urls.add(parts[4]);
    // colonnes historique : date, entreprise, poste, lieu, url, source
    keys.add(offerKey(parts[1], parts[2], parts[3]));
  }
  return { urls, keys };
}

async function ensureProfileFiles(profile) {
  await mkdir(profile.dir, { recursive: true });
  if (!existsSync(profile.pipelineFile)) await writeFile(profile.pipelineFile, PIPELINE_HEADER, 'utf-8');
  if (!existsSync(profile.scanHistoryFile)) await writeFile(profile.scanHistoryFile, HISTORY_HEADER, 'utf-8');
}

/**
 * Archétypes actifs d'un profil, résolus DANS SON DOMAINE.
 * Rend { domaine, cles, inconnus } — `inconnus` permet de dire ce qui n'a pas
 * été reconnu au lieu de le laisser disparaître en silence. PURE.
 */
export function resolveArchetypes(profileYml, archConfig) {
  const domaine = profileYml?.domaine || 'marketing';
  const mapping = archConfig?.domaines?.[domaine] ?? {};
  const libelles = profileYml?.cibles?.archetypes ?? [];
  const cles = [];
  const inconnus = [];
  for (const l of libelles) {
    const k = mapping[l];
    if (k) cles.push(k);
    else inconnus.push(l);
  }
  return { domaine, cles, inconnus };
}

/** Repli DANS LE DOMAINE : un profil ia sans archétype reconnu cherche de l'IA,
 *  jamais du marketing (c'était le comportement absurde d'avant). PURE. */
export function archetypesDeRepli(domaine, archConfig) {
  return archConfig?.repli?.[domaine] ?? archConfig?.repli?.marketing ?? [];
}

/**
 * Choisit les requêtes du jour : une par archétype, à tour de rôle, plafonnées.
 *
 * Le plafond (3 requêtes, ou une par archétype) laissait toujours passer les
 * MÊMES : la tête de chaque liste. Sur un profil à 3 archétypes, seules 3
 * requêtes sur 13 étaient jamais interrogées. `rotation` (un compteur de jours)
 * décale le point de départ dans chaque liste : même budget par scan, mais
 * toutes les requêtes passent en quelques jours.
 */
export function selectQueries(parArchetype, rotation = 0) {
  // Au moins une requête par archétype, sinon on retombe dans le même piège.
  const maxQueries = Math.max(3, parArchetype.length);
  const limitedQueries = [];
  for (let tour = 0; limitedQueries.length < maxQueries; tour++) {
    let ajoute = false;
    for (const qs of parArchetype) {
      if (tour >= qs.length) continue;
      limitedQueries.push(qs[(tour + rotation) % qs.length]);
      ajoute = true;
      if (limitedQueries.length >= maxQueries) break;
    }
    if (!ajoute) break; // toutes les listes épuisées
  }
  return limitedQueries;
}

function joursDepuisEpoch() {
  return Math.floor(Date.now() / 86400000);
}

async function scanPortal(portalName, portalConfig, archetypes, domaine) {
  if (!portalConfig.enabled) {
    console.log(`  ⏭  ${portalConfig.name} — désactivé`);
    return [];
  }

  console.log(`  🔍 ${portalConfig.name}...`);

  const providerLoader = PROVIDERS[portalName];
  if (!providerLoader) {
    console.error(`  ✗ Provider inconnu : ${portalName}`);
    return [];
  }

  const PROVIDER_TIMEOUT = 60000;
  try {
    const provider = await providerLoader();
    if (typeof provider.scan !== 'function') {
      throw new Error('export scan() manquant');
    }

    // Sélection des requêtes : UNE PAR ARCHÉTYPE, À TOUR DE RÔLE (JFA-034).
    //
    // L'ancienne version concaténait toutes les requêtes puis coupait aux 3
    // premières — qui appartenaient donc toutes au PREMIER archétype. Les
    // suivants n'étaient jamais interrogés, sur aucun portail : 5 des 6
    // archétypes marketing n'avaient jamais été scannés une seule fois. Le
    // plafond doit répartir la couverture, pas la tronquer par la tête.
    const parArchetype = archetypes
      .map(a => portalConfig.queries?.[a])
      .filter(qs => Array.isArray(qs) && qs.length);

    if (!parArchetype.length) {
      console.log(`    Aucune requête pour les archétypes sélectionnés`);
      return [];
    }

    const limitedQueries = selectQueries(parArchetype, joursDepuisEpoch());

    const total = parArchetype.reduce((n, qs) => n + qs.length, 0);
    if (total > limitedQueries.length) {
      console.log(`    (${limitedQueries.length}/${total} requêtes — ${parArchetype.length} archétype(s) couvert(s))`);
    }

    // Le minuteur est désarmé dès que le provider répond : sinon il gardait le
    // process en vie 60 s après un scan réussi (constat Codex 32, vécu sur la démo).
    let minuteur;
    const results = await Promise.race([
      provider.scan(limitedQueries, { ...portalConfig.filters, domaine }),
      new Promise((_, reject) => { minuteur = setTimeout(() => reject(new Error('Timeout (60s)')), PROVIDER_TIMEOUT); }),
    ]).finally(() => clearTimeout(minuteur));
    console.log(`    ✓ ${results.length} offre(s) trouvée(s)`);
    return results;
  } catch (err) {
    console.error(`    ✗ ${portalConfig.name} ignoré — ${err.message}`);
    return [];
  }
}

/**
 * Scanne les portails POUR UN PROFIL, avec ses archétypes et dans son domaine.
 * Écrit dans sa veille et son historique à lui (JFA-034).
 */
async function scanForProfile(profile, config, archConfig) {
  await ensureProfileFiles(profile);

  let profileYml;
  try {
    profileYml = await loadProfileYml(profile);
  } catch (e) {
    // Un profile.yml illisible ne doit PAS emporter la veille des autres.
    // Vécu le 2026-08-26 : le `profile.yml` d'un profil (écrit par l'onboarding
    // conversationnel) avait une indentation invalide → « Erreur fatale » et
    // scan interrompu pour tout le monde. On signale, on passe au suivant.
    console.error(`  ✖ profile.yml illisible : ${e.message.split('\n')[0]}`);
    console.error(`     → ${profile.rel.profileYml} — corrige l'indentation, puis relance.`);
    return { found: 0, added: 0, erreur: true };
  }
  const { domaine, cles, inconnus } = resolveArchetypes(profileYml, archConfig);

  if (inconnus.length) {
    // On NOMME ce qui n'a pas été reconnu. L'ancienne version laissait
    // disparaître ces libellés en silence et scannait zéro requête.
    console.log(`  ⚠  Archétypes non reconnus pour le domaine « ${domaine} » : ${inconnus.join(', ')}`);
    console.log(`     Ajoute-les dans config/archetypes.yml > domaines.${domaine}`);
  }

  let actifs = cles;
  if (!actifs.length) {
    actifs = archetypesDeRepli(domaine, archConfig);
    console.log(`  ⚠  Aucun archétype exploitable → repli sur tout le domaine « ${domaine} ».`);
  }
  if (!actifs.length) {
    console.log(`  ✖ Domaine « ${domaine} » inconnu de config/archetypes.yml — rien à scanner.`);
    return { found: 0, added: 0 };
  }

  console.log(`  Domaine : ${domaine} · archétypes : ${actifs.join(', ')}`);

  const history = await loadHistory(profile.scanHistoryFile);
  let found = 0;
  let added = 0;

  for (const [name, portalConfig] of Object.entries(config.portals || {})) {
    const results = await scanPortal(name, portalConfig, actifs, domaine);
    found += results.length;

    for (const result of results) {
      const url = result.url || '';
      const key = offerKey(result.entreprise, result.titre, result.lieu);
      // dédup : URL exacte (si présente) OU clé normalisée entreprise+titre+lieu
      if ((url && history.urls.has(url)) || history.keys.has(key)) continue;
      if (url) history.urls.add(url);
      history.keys.add(key);
      added++;

      await appendFile(profile.pipelineFile, [
        result.date_scan, result.entreprise, result.titre,
        result.lieu, result.url, result.source, result.query, 'nouvelle',
      ].join('\t') + '\n', 'utf-8');

      await appendFile(profile.scanHistoryFile, [
        result.date_scan, result.entreprise, result.titre,
        result.lieu, result.url, result.source,
      ].join('\t') + '\n', 'utf-8');
    }
  }

  return { found, added };
}

async function run() {
  const args = process.argv.slice(2);
  const i = args.indexOf('--profil');
  const seul = i !== -1 && i + 1 < args.length ? args[i + 1] : null;

  const j = args.indexOf('--portail');
  const portail = j !== -1 && j + 1 < args.length ? args[j + 1] : null;

  console.log('\n📡 Scanner de portails d\'emploi\n');

  const config = await loadConfig();
  // `--portail <nom>` : un seul portail (ex. tester un portail qu'on vient d'ajouter
  // sans relancer les six autres).
  if (portail) {
    if (!config.portals?.[portail]) {
      console.error(`✖ portail inconnu : ${portail}`);
      process.exitCode = 1;
      return;
    }
    config.portals = { [portail]: config.portals[portail] };
  }
  const archConfig = await loadArchetypeConfig();

  // Sans --profil, on scanne TOUS les profils : c'est ce que fait la tâche
  // planifiée, pour que chacun ait sa veille à jour le matin.
  const profils = seul ? [resolveProfile(seul)] : await listProfiles();
  if (!profils.length) {
    console.log('Aucun profil. Crée-en un via le chat (onboarding), puis relance.\n');
    return;
  }
  for (const p of profils) {
    if (!p.exists) {
      console.error(`✖ profil inconnu : ${p.slug}`);
      process.exitCode = 1;
      return;
    }
  }

  let grandTotal = 0;
  for (const profile of profils) {
    console.log(`\n👤 Profil « ${profile.slug} »`);
    const { found, added } = await scanForProfile(profile, config, archConfig);
    grandTotal += added;
    console.log(`  📊 ${found} offre(s) vue(s), ${added} nouvelle(s) → ${profile.rel.pipelineFile}`);
  }

  console.log(
    grandTotal
      ? `\n✓ ${grandTotal} nouvelle(s) offre(s) au total\n  → Lance /job pipeline pour les évaluer\n`
      : '\nAucune nouvelle offre.\n',
  );

  // `--triage` : enchaîne le pré-tri des nouvelles offres (tâche planifiée du matin).
  if (args.includes('--triage')) {
    // JFA-041 : écarter d'abord les offres closes, pour que le tri ne paie pas
    // de notation sur des postes pourvus. Les offres repérées ce matin sont en
    // ligne par construction (--age-min 3). Une panne ici ne bloque pas le tri.
    try {
      const { run: verifier } = await import('./liveness.mjs');
      await verifier([...(seul ? ['--profil', seul] : []), '--age-min', '3']);
    } catch (e) {
      console.error(`⚠ Vérification des offres closes sautée : ${e.message}`);
    }
    const { run: trier } = await import('./triage.mjs');
    await trier(seul ? ['--profil', seul] : []);
    // Pousse aussitôt les offres notées vers les Google Sheets de suivi
    // configurés (sheet-sync.mjs). Une panne ici ne doit pas faire échouer le scan.
    try {
      const { run: synchroniser } = await import('./sheet-sync.mjs');
      await synchroniser(seul ? ['--profil', seul] : []);
    } catch (e) {
      console.error(`⚠ Synchro Google Sheet sautée : ${e.message}`);
    }
  }
}


// Garde d'exécution : sans elle, importer ce module (depuis un test, par
// exemple) LANCERAIT un scan complet des portails. Même motif que metrics.mjs.
const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) run().catch(err => {
  console.error('Erreur fatale :', err.message);
  process.exit(1);
});

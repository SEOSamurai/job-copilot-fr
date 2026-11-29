import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';
import { resolveArchetypes, archetypesDeRepli, selectQueries } from '../scan.mjs';
import { resolveProfile, listProfiles } from '../profiles.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const loadArch = async () => yaml.load(await readFile(join(ROOT, 'config', 'archetypes.yml'), 'utf-8'));
const loadPortals = async () => yaml.load(await readFile(join(ROOT, 'config', 'portals.yml'), 'utf-8'));

// --- Résolution des archétypes, par domaine ---

test('resolveArchetypes: profil marketing → clés marketing', async () => {
  const arch = await loadArch();
  const r = resolveArchetypes(
    { domaine: 'marketing', cibles: { archetypes: ['Marketing Digital / Growth', 'Trade Marketing'] } },
    arch,
  );
  assert.equal(r.domaine, 'marketing');
  assert.deepEqual(r.cles, ['marketing_digital', 'trade_marketing']);
  assert.deepEqual(r.inconnus, []);
});

test('resolveArchetypes: profil ia → clés ia (le bug de JFA-034)', async () => {
  const arch = await loadArch();
  const r = resolveArchetypes(
    {
      domaine: 'ia',
      cibles: {
        archetypes: [
          'Forward-Deployed / Solutions Engineer (AI)',
          'Growth / MarTech AI Engineer',
          'AI Automation / Integration Engineer',
        ],
      },
    },
    arch,
  );
  assert.equal(r.domaine, 'ia');
  // C'est CE cas qui rendait [] et tuait le scan pendant un mois.
  assert.equal(r.cles.length, 3, 'les 3 archétypes ia doivent être reconnus');
  assert.deepEqual(r.inconnus, []);
});

test('resolveArchetypes: un libellé inconnu est REMONTÉ, pas avalé', async () => {
  const arch = await loadArch();
  const r = resolveArchetypes(
    { domaine: 'marketing', cibles: { archetypes: ['Marketing Digital / Growth', 'Astrologue Senior'] } },
    arch,
  );
  assert.deepEqual(r.cles, ['marketing_digital']);
  assert.deepEqual(r.inconnus, ['Astrologue Senior'], 'le libellé non reconnu doit être nommé');
});

test('resolveArchetypes: domaine absent → marketing par défaut', async () => {
  const arch = await loadArch();
  const r = resolveArchetypes({ cibles: { archetypes: ['Trade Marketing'] } }, arch);
  assert.equal(r.domaine, 'marketing');
  assert.deepEqual(r.cles, ['trade_marketing']);
});

test('resolveArchetypes: profil vide ou nul ne jette pas', async () => {
  const arch = await loadArch();
  for (const p of [null, undefined, {}, { domaine: 'ia' }]) {
    const r = resolveArchetypes(p, arch);
    assert.deepEqual(r.cles, []);
    assert.deepEqual(r.inconnus, []);
  }
});

// --- Repli : il doit RESTER dans le domaine ---

test('archetypesDeRepli: un profil ia se replie sur de l\'IA, jamais du marketing', async () => {
  const arch = await loadArch();
  const repli = archetypesDeRepli('ia', arch);
  assert.ok(repli.length >= 3);
  assert.ok(repli.every(k => k.startsWith('ai_')), `repli ia inattendu : ${repli.join(', ')}`);
  // Le comportement d'avant (scanner du marketing pour un profil IA) est un bug.
  assert.ok(!repli.includes('marketing_digital'));
});

test('archetypesDeRepli: marketing rend les 6 archétypes', async () => {
  const arch = await loadArch();
  assert.equal(archetypesDeRepli('marketing', arch).length, 6);
});

test('archetypesDeRepli: domaine inconnu → repli marketing, jamais vide', async () => {
  const arch = await loadArch();
  assert.ok(archetypesDeRepli('paleontologie', arch).length > 0);
});

// --- Cohérence config : toute clé doit avoir des requêtes ---

test('config: chaque archétype mappé a des requêtes sur les portails actifs', async () => {
  const arch = await loadArch();
  const portals = await loadPortals();
  const cles = new Set();
  for (const m of Object.values(arch.domaines)) for (const k of Object.values(m)) cles.add(k);
  for (const k of Object.values(arch.repli).flat()) cles.add(k);

  const manquants = [];
  for (const [nom, p] of Object.entries(portals.portals || {})) {
    if (p.enabled === false) continue;
    for (const k of cles) {
      if (!p.queries?.[k]?.length) manquants.push(`${nom}.${k}`);
    }
  }
  assert.deepEqual(manquants, [], `archétypes sans requête : ${manquants.join(', ')}`);
});

test('config: tout archétype de profil réel est résolvable', async () => {
  const arch = await loadArch();
  for (const p of await listProfiles(ROOT)) {
    const slug = p.slug;
    if (!existsSync(p.profileYml)) continue;
    const yml = yaml.load(await readFile(p.profileYml, 'utf-8'));
    const r = resolveArchetypes(yml, arch);
    assert.deepEqual(
      r.inconnus, [],
      `profil ${slug} (domaine ${r.domaine}) : libellés non mappés → ${r.inconnus.join(', ')}`,
    );
    assert.ok(r.cles.length > 0, `profil ${slug} : aucun archétype résolu`);
  }
});

// --- Cloisonnement des chemins de veille ---

test('profils: veille et historique sont scopés par profil', () => {
  const a = resolveProfile('bruno', ROOT);
  const b = resolveProfile('alice', ROOT);
  assert.notEqual(a.pipelineFile, b.pipelineFile);
  assert.notEqual(a.scanHistoryFile, b.scanHistoryFile);
  assert.match(a.rel.pipelineFile, /^profils\/bruno\/pipeline\.tsv$/);
  // Plus de fichier global : la veille ne vit plus sous data/.
  assert.ok(/profils/.test(a.pipelineFile) && !/[\\/]data[\\/]pipeline/.test(a.pipelineFile));
});

test('scan.mjs importable sans effet de bord (pas de scan déclenché)', async () => {
  // Régression : `run()` s'exécutait à l'import. Importer le module depuis un
  // test aurait lancé un scan réseau complet des portails.
  const m = await import('../scan.mjs');
  assert.equal(typeof m.resolveArchetypes, 'function');
  assert.equal(typeof m.archetypesDeRepli, 'function');
});

// --- Sélection des requêtes : rotation quotidienne ---

test('selectQueries: une par archétype, budget inchangé', () => {
  const q = selectQueries([['a1', 'a2', 'a3'], ['b1', 'b2'], ['c1']], 0);
  assert.deepEqual(q, ['a1', 'b1', 'c1']);
});

test('selectQueries: la rotation finit par couvrir TOUTES les requêtes', () => {
  // Régression : sans rotation, seules les têtes de liste étaient jamais interrogées.
  const listes = [['a1', 'a2', 'a3', 'a4'], ['b1', 'b2'], ['c1', 'c2', 'c3']];
  const vues = new Set();
  for (let jour = 0; jour < 12; jour++) selectQueries(listes, jour).forEach(q => vues.add(q));
  assert.equal(vues.size, listes.flat().length);
});

test('selectQueries: un seul archétype → plafond de 3 requêtes distinctes', () => {
  const q = selectQueries([['x1', 'x2', 'x3', 'x4', 'x5']], 2);
  assert.equal(q.length, 3);
  assert.equal(new Set(q).size, 3);
});

// --- Cause racine : un profile.yml invalide ne doit jamais être écrit ---

test('writeProfileFile: refuse un profile.yml au YAML invalide', async () => {
  const { writeProfileFile } = await import('../worker/tools.mjs');
  const faux = resolveProfile('profil-inexistant-test', ROOT);
  // Reproduit le vrai défaut du 2026-08-26 : clé sur-indentée sous une liste.
  const casse = 'domaine: marketing\nexperiences:\n  - poste: "X"\n\n  certifications:\n    - "Y"\n';
  await assert.rejects(
    () => writeProfileFile(faux, 'profile.yml', casse),
    /profile.yml invalide/,
  );
});

test('writeProfileFile: refuse un contenu qui n\'est pas un objet', async () => {
  const { writeProfileFile } = await import('../worker/tools.mjs');
  const faux = resolveProfile('profil-inexistant-test', ROOT);
  await assert.rejects(() => writeProfileFile(faux, 'profile.yml', 'juste du texte'), /invalide/);
});

test("profils réels : profile.yml parsable (régression d'un onboarding mal indenté)", async () => {
  for (const p of await listProfiles(ROOT)) {
    const slug = p.slug;
    if (!existsSync(p.profileYml)) continue;
    const raw = await readFile(p.profileYml, 'utf-8');
    assert.doesNotThrow(() => yaml.load(raw), `${slug}/profile.yml doit être du YAML valide`);
  }
});

// --- Provider Team.is (job board Nicoka, filtrage local des intitulés) ---

test('teamis: parseListing lit titre, lieu et url des cartes', async () => {
  const { parseListing } = await import('../providers/teamis.mjs');
  const html = '<div class="job shown" id="job-10001"><div class="col-centered"><h5 class="job-title">'
    + '<a href="https://teamis.nicoka.com/public/jobs/1000-0a1b2c3d4e5f607"  class="text-primary">Tech Lead IA Coding H/F</a></h5>'
    + '<ul class="meta"><li class="job-location"><i class="fas fa-map-marker-alt me-1"></i>75017 Paris</li></ul></div></div>'
    + '<div class="job shown" id="job-10002"><h5 class="job-title"><a href="https://x/1000-2" class="text-primary">Chef d&#039;équipe logistique H/F</a></h5></div>';
  assert.deepEqual(parseListing(html), [
    { titre: 'Tech Lead IA Coding H/F', lieu: '75017 Paris', url: 'https://teamis.nicoka.com/public/jobs/1000-0a1b2c3d4e5f607' },
    { titre: "Chef d'équipe logistique H/F", lieu: '', url: 'https://x/1000-2' },
  ]);
});

test('teamis: mot clé en mot entier, sans accents ni casse', async () => {
  const { motCleTrouve } = await import('../providers/teamis.mjs');
  assert.equal(motCleTrouve('Tech Lead IA Coding H/F', ['IA']), 'IA');
  assert.equal(motCleTrouve('Spécialiste paie', ['IA']), null);           // pas « ia » dans « spécialiste »
  assert.equal(motCleTrouve('Ingénieur Intelligence Artificielle', ['intelligence artificielle']), 'intelligence artificielle');
  assert.equal(motCleTrouve('Chargé d’études', ['etudes']), 'etudes');
  assert.equal(motCleTrouve('Agent de production', ['agents IA']), null);
});

test('portals.yml: teamis couvre tous les archétypes des deux domaines', async () => {
  const [arch, portals] = await Promise.all([loadArch(), loadPortals()]);
  const t = portals.portals.teamis;
  for (const domaine of ['marketing', 'ia']) {
    assert.ok(t.filters.mots_cles[domaine]?.length, `mots_cles.${domaine}`);
    for (const cle of Object.values(arch.domaines[domaine])) assert.ok(t.queries[cle]?.length, `queries.${cle}`);
  }
});

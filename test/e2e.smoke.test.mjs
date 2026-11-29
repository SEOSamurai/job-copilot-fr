import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { runJob, PROJECT_ROOT, checkFixtures } from '../worker/run-job.mjs';
import { listProfiles, resolveProfile } from '../profiles.mjs';

// Smoke E2E du flux offre→PDF. GARDÉ à trois conditions : opt-in explicite
// (`JFA_E2E=1`), creds OAuth présentes, et un profil onboardé (profil rédigé + CV).
// L'opt-in est obligatoire parce que ce test lance un VRAI run d'agent (~2-4 min)
// et écrit dans le tracker du profil — hors de question sur un `npm test` ordinaire.
//   Lancer :  JFA_E2E=1 JFA_E2E_PROFIL=bruno node --test test/e2e.smoke.test.mjs
const optIn = process.env.JFA_E2E === '1';
const hasCreds = existsSync(join(homedir(), '.claude', '.credentials.json'));

const wanted = process.env.JFA_E2E_PROFIL || null;
const all = await listProfiles(PROJECT_ROOT);
const prof = wanted
  ? resolveProfile(wanted, PROJECT_ROOT)
  : (all.length === 1 ? all[0] : null);
const fixturesOk = Boolean(prof) && checkFixtures(prof).ok;

const skip = (!optIn || !hasCreds || !fixturesOk)
  ? `opt-in JFA_E2E ${optIn ? 'ok' : 'absent'} / creds OAuth ${hasCreds ? 'ok' : 'absents'} / profil onboardé ${fixturesOk ? prof.slug : 'aucun (préciser JFA_E2E_PROFIL)'}`
  : false;

const SAMPLE_OFFER = `Chef de projet marketing digital (CDI, Paris).
Missions : pilotage campagnes d'acquisition, SEO/SEA, Google Analytics, reporting.
Profil recherché : 1-2 ans d'expérience, junior accepté, maîtrise HubSpot et A/B testing.`;

test('E2E: offre→PDF sur abonnement (zéro coût API)', { skip }, async () => {
  const res = await runJob({ offerText: SAMPLE_OFFER, profile: prof.slug, timeoutMs: 240_000 });
  assert.ok(['done', 'no-docs'].includes(res.status), `statut inattendu: ${res.status} — ${res.message}`);
  assert.equal(res.profile, prof.slug);
  assert.equal(res.apiBilled, false, 'ne doit jamais basculer en facturation API');
  assert.deepEqual(res.permissionDenials ?? [], [], 'aucun refus de permission attendu sur le chemin nominal');
  // Les artefacts doivent être cloisonnés dans le dossier du profil.
  for (const p of res.artifacts?.pdfs ?? []) {
    assert.ok(p.path.startsWith(`output/${prof.slug}/`), `PDF hors périmètre du profil : ${p.path}`);
  }
});

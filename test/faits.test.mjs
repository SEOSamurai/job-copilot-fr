import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { extraireNombres, verifierFaits, messageFaits } from '../faits.mjs';
import { createJfaToolServer } from '../worker/tools.mjs';
import { resolveProfile } from '../profiles.mjs';

const CV = `## Expériences
- Chargée de communication, Maison X (2022 – 2024) : budget ~20 k€/mois, +40 % d'engagement Instagram, 1 200 abonnés gagnés.
- Master 2 Marketing, 2021.`;

// --- Extraction ---

test('extraireNombres: milliers, décimales, unités normalisés en valeur', () => {
  const v = extraireNombres('20 k€, 20 000 €, 35k, 40 %, 3,5, 12.5%, 1 200').map(n => n.valeur);
  assert.deepEqual(v, [20000, 20000, 35000, 40, 3.5, 12.5, 1200]);
});

test('extraireNombres: chiffre collé à une lettre ignoré (GA4, B2B, M2)', () => {
  assert.deepEqual(extraireNombres('GA4, B2B, M2, Web3').map(n => n.valeur), []);
});

test('extraireNombres: balises et entités HTML ignorées', () => {
  assert.deepEqual(extraireNombres('<li style="width:50%">Budget 20&nbsp;000&euro;</li>').map(n => n.valeur), [20000]);
});

// --- Vérification ---

test('verifierFaits: chiffres du CV source, réécrits autrement → OK', () => {
  const r = verifierFaits('cv', { EXPERIENCES: '<li>Budget de 20 000 € par mois, 40% d\'engagement, 1200 abonnés (2022-2024)</li>' }, [CV]);
  assert.equal(r.ok, true, JSON.stringify(r.nonSources));
});

test('verifierFaits: chiffre inventé → bloqué, avec champ et contexte', () => {
  const r = verifierFaits('cv', { PROFIL: 'Chargée de communication, +37 % de trafic.' }, [CV]);
  assert.equal(r.ok, false);
  assert.equal(r.nonSources[0].champ, 'PROFIL');
  assert.equal(r.nonSources[0].chiffre, '37 %');
  assert.match(r.nonSources[0].contexte, /trafic/);
});

test('verifierFaits: petits entiers sans unité ignorés (« 2 ans »), avec unité contrôlés (« 5 % »)', () => {
  assert.equal(verifierFaits('cv', { PROFIL: '2 ans d\'expérience' }, [CV]).ok, true);
  assert.equal(verifierFaits('cv', { PROFIL: '5 % de churn en moins' }, [CV]).ok, false);
});

test('verifierFaits: champs d\'identité et libellés ignorés', () => {
  const r = verifierFaits('cv', { TELEPHONE: '06 12 34 56 78', VILLE: 'Paris 75011', LABEL_PROFIL: 'Profil 2026' }, [CV]);
  assert.equal(r.ok, true);
});

test('verifierFaits: lettre — seul le paragraphe MOI est contrôlé', () => {
  const data = {
    PARAGRAPHE_VOUS: 'Vos 300 boutiques et vos 12 000 collaborateurs…',
    PARAGRAPHE_MOI: 'Chez Maison X, j\'ai gagné 1 200 abonnés.',
    PARAGRAPHE_NOUS: 'Contribuer à vos 300 boutiques.',
  };
  assert.equal(verifierFaits('lettre', data, [CV]).ok, true);
  assert.equal(verifierFaits('lettre', { PARAGRAPHE_MOI: 'J\'ai géré 80 k€ de budget.' }, [CV]).ok, false);
});

test('verifierFaits: sans source, ne bloque pas mais le signale', () => {
  const r = verifierFaits('cv', { PROFIL: '+37 %' }, []);
  assert.equal(r.ok, true);
  assert.equal(r.verifie, false);
  assert.match(messageFaits(r), /non vérifiés/);
});

test('messageFaits: liste les chiffres et dit quoi faire', () => {
  const m = messageFaits(verifierFaits('cv', { PROFIL: '+37 % de trafic' }, [CV]));
  assert.match(m, /NON généré/);
  assert.match(m, /« 37 % »/);
  assert.match(m, /save_profile/);
});

// --- Câblage dans l'outil generate_pdf du worker ---

test('generate_pdf (worker) refuse un CV au chiffre inventé, sans écrire de PDF', async () => {
  const root = await mkdtemp(join(tmpdir(), 'jfa-faits-'));
  try {
    const p = resolveProfile('test-faits', root);
    await mkdir(p.dir, { recursive: true });
    await writeFile(p.cvMd, CV, 'utf-8');
    const collector = { pdfs: [], reports: [], tracker: [], profileFiles: [] };
    const { server } = createJfaToolServer(p, collector, { evaluation: { score: 4.2 } });
    const handler = server.instance._registeredTools.generate_pdf.callback
      ?? server.instance._registeredTools.generate_pdf.handler;
    const res = await handler({ type: 'cv', templateData: { PROFIL: '+37 % de trafic' }, filename: 'cv-test' }, {});
    assert.equal(res.isError, true);
    assert.match(res.content[0].text, /37 %/);
    assert.equal(collector.pdfs.length, 0);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

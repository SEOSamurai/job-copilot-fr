import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, readFile, mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { offerKey, indexHistorique, filtrerNouvelles, importer } from '../veille-import.mjs';
import { resolveProfile } from '../profiles.mjs';

const HIST = [
  'date\tentreprise\tposte\tlieu\turl\tsource',
  '2026-10-01\tACME\tChargé de communication\tParis 01 - 75\thttps://wttj/1\twttj',
  '',
].join('\n');

test('offerKey: même clé que scan.mjs (accents, casse, ponctuation)', () => {
  assert.equal(offerKey('ACME', 'Chargé de Com', 'Paris 01 - 75'), 'acme|charge-de-com|paris-01-75');
});

test('filtrerNouvelles: écarte les vues (URL ou clé), invalides et doublons', () => {
  const h = indexHistorique(`﻿${HIST}`);
  const offres = [
    { titre: 'Chargé de communication', entreprise: 'Acme', lieu: 'Paris 01 - 75', url: 'https://apec/9' }, // même clé
    { titre: 'Autre', entreprise: 'B', lieu: 'Lyon', url: 'https://wttj/1' },                            // même URL
    { titre: '', entreprise: 'C', lieu: 'Lyon', url: 'https://apec/2' },                                   // sans titre
    { titre: 'Brand manager', entreprise: 'D', lieu: 'Lille', url: 'javascript:alert(1)' },               // URL invalide
    { titre: 'Brand\tmanager', entreprise: 'D', lieu: 'Lille', url: 'https://apec/3', query: 'brand' },
    { titre: 'Brand manager', entreprise: 'D', lieu: 'Lille', url: 'https://apec/3' },                    // doublon interne
  ];
  const n = filtrerNouvelles(offres, h);
  assert.equal(n.length, 1);
  assert.equal(n[0].titre, 'Brand manager', 'les tabulations sont retirées des cellules');
});

test('importer: ajoute au pipeline (statut nouvelle) et à l\'historique du profil', async () => {
  const root = await mkdtemp(join(tmpdir(), 'jfa-import-'));
  try {
    const p = resolveProfile('test-import', root);
    await mkdir(p.dir, { recursive: true });
    await writeFile(p.scanHistoryFile, HIST, 'utf-8');
    const offres = [{ titre: 'Brand manager', entreprise: 'D', lieu: 'Lille - 59', url: 'https://www.apec.fr/x/1', query: 'brand' }];
    const r = await importer({ profile: p, source: 'apec', offres, aujourdhui: new Date('2026-11-03T08:00:00Z') });
    assert.equal(r.ajoutees, 1);
    const pipeline = await readFile(p.pipelineFile, 'utf-8');
    assert.match(pipeline, /^date\t/);
    assert.match(pipeline, /2026-11-03\tD\tBrand manager\tLille - 59\thttps:\/\/www\.apec\.fr\/x\/1\tapec\tbrand\tnouvelle\n$/);
    assert.match(await readFile(p.scanHistoryFile, 'utf-8'), /https:\/\/www\.apec\.fr\/x\/1\tapec\n$/);
    // Second import identique : rien de nouveau.
    assert.equal((await importer({ profile: p, source: 'apec', offres })).ajoutees, 0);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

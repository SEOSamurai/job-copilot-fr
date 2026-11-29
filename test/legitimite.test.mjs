import { test } from 'node:test';
import assert from 'node:assert/strict';
import { signauxLegitimite, cleIntitule } from '../legitimite.mjs';

const AUJ = new Date('2026-11-03T12:00:00Z');
const row = (date, entreprise, poste, lieu, url = `https://x/${Math.random()}`, source = 'hellowork') =>
  ({ date, entreprise, poste, lieu, url, source });

test('cleIntitule: marqueurs de genre et ponctuation ignorés', () => {
  assert.equal(cleIntitule('Chargé(e) de com - H/F'), cleIntitule('Chargé de com (F/H/X)'));
  assert.equal(cleIntitule('Responsable Marketing H / F'), 'responsable marketing');
});

test('offre absente de la veille : aucun signal, et on le dit', () => {
  const r = signauxLegitimite({ entreprise: 'Acme', poste: 'Chef de produit' }, [], AUJ);
  assert.equal(r.vueDansLaVeille, false);
  assert.deepEqual(r.signaux, []);
  assert.match(r.note, /absente de la veille/);
});

test('offre récente publiée une fois : aucun signal', () => {
  const h = [row('2026-10-25', 'Acme', 'Chef de produit H/F', 'Paris')];
  const r = signauxLegitimite({ entreprise: 'ACME', poste: 'Chef de produit (F/H)' }, h, AUJ);
  assert.equal(r.vueDansLaVeille, true);
  assert.equal(r.joursDepuisPremiereDetection, 9);
  assert.deepEqual(r.signaux, []);
});

test('ancienneté ≥ 45 jours → signal', () => {
  const h = [row('2026-09-01', 'Acme', 'Chef de produit', 'Paris')];
  const r = signauxLegitimite({ entreprise: 'Acme', poste: 'Chef de produit' }, h, AUJ);
  assert.equal(r.premiereDetection, '2026-09-01');
  assert.match(r.signaux[0], /63 jours/);
});

test('même intitulé dans plusieurs villes → signal de volume ou vivier', () => {
  const h = ['Lille', 'Lyon', 'Nantes', 'Paris'].map(v => row('2026-10-30', 'École Z', 'Alternance - Community Manager H/F', v));
  const r = signauxLegitimite({ entreprise: 'École Z', poste: 'Alternance - Community Manager F/H' }, h, AUJ);
  assert.equal(r.publications, 4);
  assert.equal(r.lieux.length, 4);
  assert.ok(r.signaux.some(s => /publié 4 fois/.test(s)));
});

test('gros volume de l\'entreprise → signal, même pour un intitulé unique', () => {
  const h = Array.from({ length: 15 }, (_, i) => row('2026-10-30', 'Cabinet Y', `Poste ${i}`, 'Paris'));
  const r = signauxLegitimite({ entreprise: 'Cabinet Y', poste: 'Poste 0' }, h, AUJ);
  assert.ok(r.signaux.some(s => /15 annonces/.test(s)));
});

test('retrouvée par URL même si l\'intitulé a été reformulé', () => {
  const h = [row('2026-08-01', 'Acme', 'Chargé de marketing digital', 'Paris', 'https://acme/1')];
  const r = signauxLegitimite({ entreprise: 'Acme', poste: 'Marketing digital (stage)', url: 'https://acme/1' }, h, AUJ);
  assert.equal(r.vueDansLaVeille, true);
  assert.equal(r.premiereDetection, '2026-08-01');
});

test('lignes sans date valide ignorées', () => {
  const h = [row('', 'Acme', 'Chef de produit', 'Paris'), row('date', 'Acme', 'Chef de produit', 'Paris')];
  assert.equal(signauxLegitimite({ entreprise: 'Acme', poste: 'Chef de produit' }, h, AUJ).vueDansLaVeille, false);
});

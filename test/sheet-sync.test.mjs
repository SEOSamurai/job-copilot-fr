import { test } from 'node:test';
import assert from 'node:assert/strict';
import { offresDuTriage, liensExpires } from '../sheet-sync.mjs';

const H = 'date\turl\tentreprise\tposte\tlieu\tsource\tscore\tverdict\traison\n';

test('offresDuTriage : une offre par lien, la dernière note gagne', () => {
  const tsv = H
    + '2026-11-01\thttps://a\tAcme\tCM\tParis\twttj\t2\técarter\tbof\n'
    + '2026-11-02\thttps://a\tAcme\tCM\tParis\twttj\t4\tcandidater\tbien\n'
    + '2026-11-02\thttps://b\tBeta\tSMM\tLyon\tlinkedin\t3\t\tà voir\r\n';
  const o = offresDuTriage(tsv);
  assert.equal(o.length, 2);
  assert.equal(o[0].score, 4);
  assert.equal(o[0].verdict, 'candidater');
  assert.equal(o[1].verdict, 'à trier');
  assert.equal(o[1].raison, 'à voir');
});

test('offresDuTriage : écarte les annonces de test des portails', () => {
  const tsv = H + '2026-11-03\thttps://t\tLa Poste\t[TEST - NE PAS POSTULER] CM\tParis\tlinkedin\t1\t\tx\n';
  assert.deepEqual(offresDuTriage(tsv), []);
});

test('liensExpires : seules les offres expirées du pipeline', () => {
  const p = 'date\tentreprise\tposte\tlieu\turl\tsource\tquery\tstatut\n'
    + '2026-11-01\tA\tCM\tParis\thttps://a\twttj\tq\texpirée\n'
    + '2026-11-01\tB\tCM\tParis\thttps://b\twttj\tq\tnouvelle\n';
  assert.deepEqual(liensExpires(p), ['https://a']);
});

test('avecDateDeReperage : la date du scan remplace celle du tri', async () => {
  const { avecDateDeReperage } = await import('../sheet-sync.mjs');
  const p = 'date\tentreprise\tposte\tlieu\turl\tsource\tquery\tstatut\n'
    + '2026-09-02\tA\tCM\tParis\thttps://a\twttj\tq\tnouvelle\n';
  const o = avecDateDeReperage([{ url: 'https://a', date: '2026-11-26' }, { url: 'https://z', date: '2026-11-26' }], p);
  assert.equal(o[0].date, '2026-09-02');
  assert.equal(o[1].date, '2026-11-26');
});

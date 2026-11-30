/**
 * Suivi des candidatures dans Google Sheets (Apps Script lié au classeur).
 *
 * À coller dans le classeur : Extensions > Apps Script, remplacer le contenu de
 * Code.gs, renseigner TOKEN, enregistrer, puis Déployer > Nouveau déploiement >
 * Application Web (Exécuter en tant que : moi ; Accès : tout le monde).
 * L'URL du déploiement et le TOKEN vont dans config/sheet-sync.local.json.
 *
 * Deux rôles :
 *  1. onEdit : quand la case « Postulé » est cochée, inscrit la date du jour
 *     dans « Date candidature » (la date de relance J+7 en découle par formule).
 *     Décochée : la date est effacée.
 *  2. doPost : reçoit les offres notées par `sheet-sync.mjs` (après le scan du
 *     matin), ajoute en bas de l'onglet Offres celles qui n'y sont pas encore
 *     (clé : le lien), et passe en « expirée » les offres closes non postulées.
 *     Ne réécrit JAMAIS une ligne existante : les colonnes de suivi restent
 *     intactes, même si l'onglet a été trié ou filtré. Quand quelque chose a
 *     changé (ou si `trier: true` est envoyé), retrie l'onglet : « candidater »
 *     en tête, les lignes bougeant en entier.
 *
 * Après toute modification de ce fichier : recoller dans l'éditeur, puis
 * Déployer > Gérer les déploiements > modifier > Nouvelle version (l'URL reste).
 */

const TOKEN = 'À_RENSEIGNER';
const ONGLET = 'Offres';
const ONGLET_CALCULS = 'Calculs';
const COL = { verdict: 1, lien: 9, postule: 10, dateCandidature: 11 };
const RANG_VERDICT = { 'candidater': 1, 'à regarder': 2, 'à trier': 3, 'écarter': 4, 'expirée': 5 };

function onEdit(e) {
  const r = e && e.range;
  if (!r || r.getSheet().getName() !== ONGLET) return;
  if (r.getColumn() > COL.postule || r.getLastColumn() < COL.postule || r.getRow() < 2) return;
  const sheet = r.getSheet();
  for (let row = r.getRow(); row <= r.getLastRow(); row++) {
    const coche = sheet.getRange(row, COL.postule).getValue() === true;
    const cible = sheet.getRange(row, COL.dateCandidature);
    if (coche && cible.getValue() === '') {
      const d = new Date();
      cible.setValue(new Date(d.getFullYear(), d.getMonth(), d.getDate()));
    } else if (!coche && cible.getValue() !== '') {
      cible.clearContent();
    }
  }
}

function doPost(e) {
  let body;
  try {
    body = JSON.parse(e.postData.contents);
  } catch (err) {
    return repondre({ ok: false, erreur: 'JSON illisible' });
  }
  if (body.token !== TOKEN) return repondre({ ok: false, erreur: 'token refusé' });

  const lock = LockService.getDocumentLock();
  lock.waitLock(30000);
  try {
    noterStatut(body.statut);
    const sheet = SpreadsheetApp.getActive().getSheetByName(ONGLET);
    const dernier = derniereLigne(sheet);
    const n = Math.max(dernier - 1, 0);
    const existants = n ? sheet.getRange(2, 1, n, COL.postule).getValues() : [];
    const index = new Map();
    existants.forEach((l, i) => { if (l[COL.lien - 1]) index.set(String(l[COL.lien - 1]).trim(), i); });

    // 1. offres closes : verdict « expirée » si pas encore postulé
    let expirees = 0;
    for (const url of body.expirees || []) {
      const i = index.get(String(url).trim());
      if (i === undefined) continue;
      const l = existants[i];
      if (l[COL.postule - 1] === true || l[COL.verdict - 1] === 'expirée') continue;
      sheet.getRange(i + 2, COL.verdict).setValue('expirée');
      expirees++;
    }

    // 2. nouvelles offres, ajoutées en bas
    const nouvelles = [];
    for (const o of body.offres || []) {
      const url = String(o.url || '').trim();
      if (!url || index.has(url)) continue;
      index.set(url, -1);
      nouvelles.push([o.verdict, Number(o.score) || '', o.entreprise, o.poste, o.lieu, o.source,
        o.date ? new Date(o.date + 'T12:00:00') : '', o.raison, url]);
    }
    if (nouvelles.length) {
      if (dernier + nouvelles.length > sheet.getMaxRows()) {
        sheet.insertRowsAfter(sheet.getMaxRows(), dernier + nouvelles.length - sheet.getMaxRows() + 500);
      }
      sheet.getRange(dernier + 1, 1, nouvelles.length, COL.lien).setValues(nouvelles);
    }
    // 3. tri : « candidater » en tête, puis meilleure note, puis la plus récente
    const trie = nouvelles.length > 0 || expirees > 0 || body.trier === true;
    if (trie) trier(sheet);
    return repondre({ ok: true, ajoutees: nouvelles.length, expirees: expirees, total: index.size, trie: trie });
  } finally {
    lock.releaseLock();
  }
}

/**
 * Trie les lignes d'offres par verdict (ordre métier, pas alphabétique), puis
 * note décroissante, puis date repérée décroissante. Les lignes bougent en
 * entier, colonnes de suivi comprises. Une colonne temporaire porte le rang du
 * verdict le temps du tri, puis elle est vidée.
 */
function trier(sheet) {
  const dernier = derniereLigne(sheet);
  if (dernier < 3) return;
  const n = dernier - 1;
  const colTri = Math.max(16, sheet.getLastColumn() + 1);
  if (sheet.getMaxColumns() < colTri) sheet.insertColumnsAfter(sheet.getMaxColumns(), colTri - sheet.getMaxColumns());
  const verdicts = sheet.getRange(2, COL.verdict, n, 1).getValues();
  const tri = sheet.getRange(2, colTri, n, 1);
  tri.setValues(verdicts.map(v => [RANG_VERDICT[v[0]] || 9]));
  sheet.getRange(2, 1, n, colTri).sort([
    { column: colTri, ascending: true },
    { column: 2, ascending: false },
    { column: 7, ascending: false },
  ]);
  tri.clearContent();
}

/**
 * Heure de la synchro et bilan du dernier tri, dans l'onglet caché Calculs
 * (R2:U2). Le Dashboard en tire son bandeau d'alerte : synchro trop ancienne
 * (scan pas lancé) ou notation en échec (session expirée…).
 */
function noterStatut(statut) {
  const calculs = SpreadsheetApp.getActive().getSheetByName(ONGLET_CALCULS);
  if (!calculs) return;
  const s = statut || {};
  calculs.getRange('R1:U2').setValues([
    ['Dernière synchro', 'Notation', 'Détail', 'Date du tri'],
    [new Date(), s.statut || 'inconnu', s.detail || '', s.date ? new Date(s.date) : ''],
  ]);
}

/** Dernière ligne remplie de la colonne Lien (les cases à cocher vides ne comptent pas). */
function derniereLigne(sheet) {
  const vals = sheet.getRange(1, COL.lien, sheet.getMaxRows(), 1).getValues();
  for (let i = vals.length - 1; i >= 0; i--) if (vals[i][0] !== '') return i + 1;
  return 1;
}

function repondre(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

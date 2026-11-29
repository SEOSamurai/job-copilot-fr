// Ingestion de fichiers dans le chat (JFA-033).
//
// POURQUOI CE MODULE : importer un CV ou un profil LinkedIn ne doit pas demander
// un terminal ni un copier-coller manuel. La personne dépose son fichier dans la
// conversation, et l'agent le lit.
//
// PAS D'EXTRACTION DE TEXTE ICI — et c'est le choix central (spike 2026-08-23) :
// le `Read` du SDK est multimodal, il lit un PDF *et* une image. Vérifié sur un
// vrai CV PDF (1 page, texte exploitable) et sur une capture d'écran LinkedIn
// (texte exploitable). Donc zéro dépendance d'extraction : ni `pdfjs`, ni
// `poppler`. La note du ROADMAP (« polices CID non extractibles en zéro-dép »)
// portait sur une extraction *en Node* ; on n'extrait plus en Node du tout, on
// délègue au modèle. Repli si un PDF exotique rend du charabia : la capture
// d'écran, qui est prouvée lisible.
//
// CE MODULE NE FAIT QUE DU CONTRÔLE, et il est PUR (testable en adversarial) :
// découpage multipart, assainissement du nom de fichier, whitelist d'extensions,
// plafond de taille. Le fichier déposé est une DONNÉE NON FIABLE, au même titre
// que le texte d'offre (cf. permissions.mjs) : son nom est choisi par le client,
// jamais par nous, donc il est réécrit en code — pas nettoyé « en confiance ».

import { basename, extname, resolve, sep } from 'node:path';

// Extensions acceptées. Whitelist sur l'EXTENSION, jamais sur le Content-Type
// annoncé : celui-ci est fourni par le client et ne prouve rien.
// Les images sont de première classe : la capture d'écran est le repli officiel
// quand un PDF n'est pas exploitable.
export const ALLOWED_UPLOAD_EXT = ['.pdf', '.png', '.jpg', '.jpeg', '.webp', '.md', '.txt'];

// 10 Mio : une capture d'écran pleine page pèse déjà ~1 Mio, un PDF scanné plus.
// Le plafond protège la mémoire du serveur (le corps est bufferisé).
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

/** Extrait la frontière multipart d'un en-tête Content-Type. Rend null si absent. */
export function boundaryFromContentType(contentType) {
  const ct = String(contentType ?? '');
  if (!/^multipart\/form-data/i.test(ct)) return null;
  // boundary=xxx  ou  boundary="xxx"
  const m = ct.match(/boundary=(?:"([^"]+)"|([^;]+))/i);
  const b = (m?.[1] ?? m?.[2] ?? '').trim();
  return b || null;
}

/**
 * Réécrit un nom de fichier fourni par le client en nom sûr.
 *
 * On ne « nettoie » pas le nom d'origine, on le RECONSTRUIT : basename seul, jeu
 * de caractères restreint, extension obligatoirement dans la whitelist. Bloque
 * donc `../`, les chemins absolus, les noms cachés (`.env`, `.credentials.json`)
 * et les séparateurs Windows comme POSIX.
 *
 * @throws si l'extension n'est pas autorisée ou s'il ne reste rien d'utilisable
 */
export function safeUploadName(filename) {
  const raw = String(filename ?? '');
  // basename() ne connaît qu'un séparateur selon la plateforme : on coupe les deux.
  const base = basename(raw.replace(/\\/g, '/').split('/').pop() || '');
  const ext = extname(base).toLowerCase();
  if (!ALLOWED_UPLOAD_EXT.includes(ext)) {
    throw new Error(`type de fichier non accepté : ${ext || '(sans extension)'} — accepté : ${ALLOWED_UPLOAD_EXT.join(', ')}`);
  }
  const stem = base
    .slice(0, base.length - ext.length)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')     // accents
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')          // tout le reste devient '-'
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  if (!stem) throw new Error('nom de fichier invalide');
  return `${stem}${ext}`;
}

/** Résout un chemin sous un dossier autorisé ; jette s'il s'en échappe. */
export function scopedUploadPath(dir, filename) {
  const base = resolve(dir);
  const abs = resolve(base, filename);
  if (abs !== base && !abs.startsWith(base + sep)) {
    throw new Error(`chemin hors périmètre : ${filename}`);
  }
  return abs;
}

/**
 * Découpe un corps `multipart/form-data`. Travaille sur un Buffer (les PDF et les
 * images sont binaires : passer par une string les corromprait).
 *
 * @param {Buffer} buffer
 * @param {string} boundary
 * @returns {Array<{name:string|null, filename:string|null, contentType:string|null, data:Buffer}>}
 */
export function parseMultipart(buffer, boundary) {
  if (!Buffer.isBuffer(buffer)) throw new Error('corps multipart invalide');
  if (!boundary) throw new Error('frontière multipart absente');

  const delim = Buffer.from(`--${boundary}`);
  const parts = [];

  let pos = buffer.indexOf(delim);
  if (pos === -1) throw new Error('frontière multipart introuvable dans le corps');

  while (pos !== -1) {
    let start = pos + delim.length;
    // Fin du flux : `--boundary--`
    if (buffer.slice(start, start + 2).toString() === '--') break;
    // Saut du CRLF qui suit la frontière.
    if (buffer.slice(start, start + 2).toString() === '\r\n') start += 2;
    else if (buffer.slice(start, start + 1).toString() === '\n') start += 1;

    const next = buffer.indexOf(delim, start);
    if (next === -1) break;

    // Le CRLF qui précède la frontière suivante appartient au délimiteur, pas aux données.
    let end = next;
    if (buffer.slice(end - 2, end).toString() === '\r\n') end -= 2;
    else if (buffer.slice(end - 1, end).toString() === '\n') end -= 1;

    const sepIdx = buffer.indexOf(Buffer.from('\r\n\r\n'), start);
    if (sepIdx !== -1 && sepIdx < end) {
      const headers = buffer.slice(start, sepIdx).toString('utf-8');
      const data = buffer.slice(sepIdx + 4, end);
      const disp = headers.match(/content-disposition:[^\r\n]*/i)?.[0] ?? '';
      parts.push({
        name: disp.match(/\bname="([^"]*)"/i)?.[1] ?? null,
        filename: disp.match(/\bfilename="([^"]*)"/i)?.[1] ?? null,
        contentType: headers.match(/content-type:\s*([^\r\n]+)/i)?.[1]?.trim() ?? null,
        data,
      });
    }
    pos = next;
  }
  return parts;
}

/**
 * Sélectionne la première partie qui est un fichier non vide.
 * @throws si aucun fichier n'est présent ou s'il dépasse le plafond
 */
export function pickFilePart(parts) {
  const file = parts.find(p => p.filename && p.data?.length);
  if (!file) throw new Error('aucun fichier reçu');
  if (file.data.length > MAX_UPLOAD_BYTES) {
    throw new Error(`fichier trop lourd (${Math.round(file.data.length / 1048576)} Mio, max ${MAX_UPLOAD_BYTES / 1048576} Mio)`);
  }
  return file;
}

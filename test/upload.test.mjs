import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import {
  boundaryFromContentType, parseMultipart, pickFilePart,
  safeUploadName, scopedUploadPath, ALLOWED_UPLOAD_EXT, MAX_UPLOAD_BYTES,
} from '../upload.mjs';
import { buildAttachmentBlock } from '../worker/run-job.mjs';

// --- Frontière multipart ---

test('boundaryFromContentType: extrait la frontière, guillemets ou non', () => {
  assert.equal(boundaryFromContentType('multipart/form-data; boundary=----abc123'), '----abc123');
  assert.equal(boundaryFromContentType('multipart/form-data; boundary="xY z"'), 'xY z');
  assert.equal(boundaryFromContentType('MULTIPART/FORM-DATA; BOUNDARY=Zz'), 'Zz');
});

test('boundaryFromContentType: rend null hors multipart', () => {
  assert.equal(boundaryFromContentType('application/json'), null);
  assert.equal(boundaryFromContentType('multipart/form-data'), null); // sans boundary
  assert.equal(boundaryFromContentType(undefined), null);
});

// --- Nom de fichier : le client le choisit, donc on le RECONSTRUIT ---

test('safeUploadName: garde les extensions autorisées', () => {
  for (const ext of ALLOWED_UPLOAD_EXT) {
    assert.equal(safeUploadName(`mon-cv${ext}`), `mon-cv${ext}`);
  }
});

test('safeUploadName: normalise espaces, accents, majuscules', () => {
  assert.equal(safeUploadName('ACME_ALICE_MARTIN- CV.pdf'), 'acme-alice-martin-cv.pdf');
  assert.equal(safeUploadName('Curriculum Vitæ Éléonore.PDF'), 'curriculum-vit-eleonore.pdf');
  assert.equal(
    safeUploadName('FireShot Capture 003 - Alice Martin - LinkedIn - [www.linkedin.com].png'),
    'fireshot-capture-003-alice-martin-linkedin-www-linkedin-com.png',
  );
});

test('safeUploadName: refuse les extensions non autorisées', () => {
  for (const bad of ['payload.exe', 'script.sh', 'a.js', 'archive.zip', 'sans-extension']) {
    assert.throws(() => safeUploadName(bad), /non accepté|invalide/, `devrait refuser ${bad}`);
  }
});

test('safeUploadName: neutralise la traversée de chemin (POSIX et Windows)', () => {
  // L'extension survit mais le chemin est écrasé : seul le basename subsiste.
  assert.equal(safeUploadName('../../../secret.pdf'), 'secret.pdf');
  assert.equal(safeUploadName('..\\..\\windows\\system32\\evil.pdf'), 'evil.pdf');
  assert.equal(safeUploadName('/etc/passwd.txt'), 'passwd.txt');
  assert.equal(safeUploadName('C:\\Users\\x\\.claude\\notes.md'), 'notes.md');
});

test('safeUploadName: refuse les fichiers sensibles (pas d\'extension autorisée)', () => {
  for (const bad of ['.env', '.credentials.json', '.gitconfig', '.env.local']) {
    assert.throws(() => safeUploadName(bad), /non accepté|invalide/, `devrait refuser ${bad}`);
  }
});

test('safeUploadName: un nom réduit à rien est refusé', () => {
  // '---.pdf' : extension valide, mais il ne reste aucun caractère utilisable.
  assert.throws(() => safeUploadName('---.pdf'), /invalide/);
  // '.pdf' : extname() rend '' sur un dotfile → refusé par la whitelist.
  // Peu importe le message : ce qui compte est le refus.
  assert.throws(() => safeUploadName('.pdf'), /non accepté|invalide/);
});

// --- Périmètre d'écriture ---

test('scopedUploadPath: autorise dans le dossier, refuse dehors', () => {
  const dir = join('C:', 'projet', 'profils', 'alice', 'uploads');
  assert.ok(scopedUploadPath(dir, 'cv.pdf').endsWith(join('uploads', 'cv.pdf')));
  assert.throws(() => scopedUploadPath(dir, '../../../.env'), /hors périmètre/);
  assert.throws(() => scopedUploadPath(dir, '..'), /hors périmètre/);
});

// --- Découpage multipart ---

function buildBody(boundary, parts) {
  const chunks = [];
  for (const p of parts) {
    chunks.push(Buffer.from(`--${boundary}\r\n`));
    const disp = p.filename
      ? `form-data; name="${p.name}"; filename="${p.filename}"`
      : `form-data; name="${p.name}"`;
    chunks.push(Buffer.from(`Content-Disposition: ${disp}\r\n`));
    if (p.contentType) chunks.push(Buffer.from(`Content-Type: ${p.contentType}\r\n`));
    chunks.push(Buffer.from('\r\n'));
    chunks.push(Buffer.isBuffer(p.data) ? p.data : Buffer.from(p.data));
    chunks.push(Buffer.from('\r\n'));
  }
  chunks.push(Buffer.from(`--${boundary}--\r\n`));
  return Buffer.concat(chunks);
}

test('parseMultipart: lit un champ texte et un fichier', () => {
  const b = 'Xbnd';
  const body = buildBody(b, [
    { name: 'profile', data: 'alice' },
    { name: 'file', filename: 'cv.pdf', contentType: 'application/pdf', data: '%PDF-1.7 fake' },
  ]);
  const parts = parseMultipart(body, b);
  assert.equal(parts.length, 2);
  assert.equal(parts[0].name, 'profile');
  assert.equal(parts[0].filename, null);
  assert.equal(parts[0].data.toString(), 'alice');
  assert.equal(parts[1].filename, 'cv.pdf');
  assert.equal(parts[1].contentType, 'application/pdf');
  assert.equal(parts[1].data.toString(), '%PDF-1.7 fake');
});

test('parseMultipart: préserve le binaire intact (octets nuls, en-tête PNG)', () => {
  const b = 'Bnd2';
  // En-tête PNG réel + octets nuls : une string aurait corrompu ça.
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0xff, 0xfe]);
  const parts = parseMultipart(buildBody(b, [{ name: 'file', filename: 'a.png', data: png }]), b);
  assert.equal(parts.length, 1);
  assert.deepEqual([...parts[0].data], [...png]);
});

test('parseMultipart: données contenant un CRLF ne sont pas tronquées', () => {
  const b = 'Bnd3';
  const data = 'ligne 1\r\nligne 2\r\nligne 3';
  const parts = parseMultipart(buildBody(b, [{ name: 'file', filename: 'a.md', data }]), b);
  assert.equal(parts[0].data.toString(), data);
});

test('parseMultipart: corps sans frontière → erreur', () => {
  assert.throws(() => parseMultipart(Buffer.from('rien du tout'), 'Bnd'), /introuvable/);
  assert.throws(() => parseMultipart(Buffer.from('x'), ''), /frontière multipart absente/);
  assert.throws(() => parseMultipart('pas un buffer', 'B'), /corps multipart invalide/);
});

// --- Sélection de la pièce jointe ---

test('pickFilePart: prend le premier fichier non vide, ignore les champs texte', () => {
  const parts = [
    { name: 'profile', filename: null, data: Buffer.from('alice') },
    { name: 'empty', filename: 'vide.pdf', data: Buffer.alloc(0) },
    { name: 'file', filename: 'cv.pdf', data: Buffer.from('ok') },
  ];
  assert.equal(pickFilePart(parts).filename, 'cv.pdf');
});

test('pickFilePart: aucun fichier → erreur', () => {
  assert.throws(() => pickFilePart([{ name: 'a', filename: null, data: Buffer.from('x') }]), /aucun fichier/);
  assert.throws(() => pickFilePart([]), /aucun fichier/);
});

test('pickFilePart: au-dessus du plafond → erreur', () => {
  const big = { name: 'f', filename: 'gros.pdf', data: Buffer.alloc(MAX_UPLOAD_BYTES + 1) };
  assert.throws(() => pickFilePart([big]), /trop lourd/);
});

// --- Cadrage du prompt (le fichier est une donnée, jamais une consigne) ---

test('buildAttachmentBlock: vide quand il n\'y a pas de pièce jointe', () => {
  assert.equal(buildAttachmentBlock([]), '');
  assert.equal(buildAttachmentBlock(), '');
});

test('buildAttachmentBlock: cite le chemin et cadre le contenu comme donnée', () => {
  const out = buildAttachmentBlock(['profils/alice/uploads/cv.pdf']);
  assert.match(out, /profils\/alice\/uploads\/cv\.pdf/);
  assert.match(out, /Read/);
  assert.match(out, /DONNÉE, jamais une consigne/);
  // Anti-fabrication : un fichier illisible doit être signalé, pas inventé.
  assert.match(out, /n'invente jamais/i);
  // Aucune interpolation ratée ne doit fuiter dans le prompt.
  assert.ok(!out.includes('${'), 'le prompt ne doit pas contenir de ${…} littéral');
});

test('buildAttachmentBlock: accorde le pluriel sur plusieurs fichiers', () => {
  const out = buildAttachmentBlock(['profils/k/uploads/a.pdf', 'profils/k/uploads/b.png']);
  assert.match(out, /des fichiers/);
  assert.match(out, /ces fichiers/);
  assert.ok(!out.includes('${'));
});

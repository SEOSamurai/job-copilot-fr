// Dashboard local + chat — Job Finder Assistant (JFA-015 / 016 / 018 / 023).
// Contrainte d'architecture (DECISIONS.md 2026-06-20) :
// server.mjs reste ZÉRO clé API, ZÉRO LLM. Il lit les fichiers de données et
// fait des écritures CONTRÔLÉES sur data/tracker.tsv (statut/notes).
// Le chat (JFA-023) ne rompt PAS cette contrainte : server.mjs SPAWNE
// `worker.mjs --serve` (le seul process qui touche le SDK/LLM) et se contente de
// relayer ses events en SSE. Toute l'IA vit dans le worker, sur l'abonnement.

import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import readline from 'node:readline';
import { readFile, readdir, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, dirname, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
// Ingestion de fichiers (JFA-033) : découpage multipart + garde-fous, zéro dépendance.
import {
  boundaryFromContentType, parseMultipart, pickFilePart,
  safeUploadName, scopedUploadPath, MAX_UPLOAD_BYTES,
} from './upload.mjs';
import {
  loadTracker, computeMetrics, loadPipeline,
} from './metrics.mjs';
import { computeRelances } from './relances.mjs';
// Writer unique du tracker (JFA-022) : le dashboard et le worker passent tous
// deux par ce module (lock cross-process), désormais par profil (JFA-029).
import { createTrackerWriter } from './tracker-writer.mjs';
import { listProfiles, pickProfile, ensureProfile } from './profiles.mjs';
import { workerSpawnOptions } from './worker/env-guard.mjs';
import { resolveAccess, authorize } from './access.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const DASHBOARD_DIR = join(__dirname, 'dashboard');
const REPORTS_DIR = join(__dirname, 'reports');
const PORT = process.env.PORT || 4317;

const OUTPUT_DIR = join(__dirname, 'output');
// Accès : boucle locale par défaut ; exposition réseau => jeton obligatoire.
const ACCESS = resolveAccess(process.env);
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.pdf': 'application/pdf',
};

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, { 'Content-Type': MIME['.json'] });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', c => {
      data += c;
      if (data.length > 1e6) reject(new Error('payload trop gros'));
    });
    req.on('end', () => resolve(data));
    req.on('error', reject);
  });
}

// Corps binaire (upload de fichier — JFA-033). Séparé de readBody() : concaténer
// un PDF dans une string le corromprait, et le plafond n'est pas le même.
//
// Deux garde-fous, dans cet ordre :
//  1. `Content-Length` annoncé au-dessus du plafond → refus AVANT de lire quoi
//     que ce soit (le cas normal : le navigateur annonce toujours la taille).
//  2. Sinon, plafond appliqué en cours de flux. Au dépassement on ARRÊTE
//     d'accumuler mais on continue de vider le flux jusqu'à `end`, au lieu de
//     détruire la connexion : la mémoire reste bornée ET le client reçoit une
//     vraie réponse HTTP (« trop lourd ») plutôt qu'un `fetch failed` opaque.
function readBodyBuffer(req, maxBytes = MAX_UPLOAD_BYTES) {
  const tooBig = () => new Error(`fichier trop lourd (max ${Math.round(maxBytes / 1048576)} Mio)`);
  const declared = Number(req.headers['content-length']);
  if (Number.isFinite(declared) && declared > maxBytes) return Promise.reject(tooBig());

  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let over = false;
    req.on('data', (c) => {
      size += c.length;
      if (size > maxBytes) { over = true; chunks.length = 0; return; } // on jette, on ne bufferise plus
      chunks.push(c);
    });
    req.on('end', () => (over ? reject(tooBig()) : resolve(Buffer.concat(chunks))));
    req.on('error', reject);
  });
}

// L'écriture statut/notes vit désormais dans tracker-writer.mjs (updateTrackerRow),
// sous lock, pour sérialiser dashboard + worker (writer unique — JFA-022).

// --- Chat conversationnel (JFA-023) ---
// Un seul worker persistant pour ce foyer mono-utilisateur ; il gère la session
// (resume au tour de suivi). server.mjs ne fait que spawn + relais SSE.
const CHAT_CLIENTS = new Set();
let chatWorker = null;

function broadcastChat(obj) {
  const frame = `data: ${JSON.stringify(obj)}\n\n`;
  for (const client of CHAT_CLIENTS) client.write(frame);
}

function ensureChatWorker() {
  if (chatWorker && chatWorker.exitCode === null && !chatWorker.killed) return chatWorker;
  const args = [join(__dirname, 'worker.mjs'), '--serve'];
  // Démo (D17) : rejeu prioritaire sur le mock, il garde le vrai runJob.
  if (process.env.JFA_REPLAY) args.push('--replay');
  else if (process.env.JFA_CHAT_MOCK) args.push('--mock'); // plomberie SSE sans SDK
  // Environnement scrubbé AVANT le lancement : aucune clé API ne passe au worker.
  chatWorker = spawn(process.execPath, args, workerSpawnOptions(__dirname));
  const rl = readline.createInterface({ input: chatWorker.stdout, crlfDelay: Infinity });
  rl.on('line', (line) => {
    const t = line.trim();
    if (!t) return;
    try { broadcastChat(JSON.parse(t)); } catch { /* ligne non-JSON : ignorer */ }
  });
  chatWorker.stderr.on('data', d => process.stderr.write(`[worker] ${d}`));
  chatWorker.on('exit', (code) => {
    broadcastChat({ type: 'worker-exit', code });
    chatWorker = null;
  });
  return chatWorker;
}

async function sendFile(res, filePath) {
  if (!existsSync(filePath)) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('404');
    return;
  }
  const content = await readFile(filePath);
  res.writeHead(200, { 'Content-Type': MIME[extname(filePath)] || 'application/octet-stream' });
  res.end(content);
}

// Résout le profil demandé par une requête (`?profil=` ou champ `profile`).
// Implicite s'il n'existe qu'un profil ; sinon obligatoire (jamais devinée).
async function profileFromRequest(url, body = null) {
  const wanted = body?.profile ?? url.searchParams.get('profil') ?? null;
  return pickProfile(wanted, { root: __dirname });
}

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://localhost:${PORT}`);
    const path = url.pathname;

    // --- Contrôle d'accès (JFA-030) : jeton exigé sur les données quand le
    // serveur n'est pas en boucle locale seule.
    const verdict = authorize({ access: ACCESS, req, url, path });
    if (!verdict.ok) return sendJson(res, verdict.status, { ok: false, error: verdict.error });

    // --- Profils disponibles (alimente les sélecteurs de l'UI) ---
    // Le test de méthode est nécessaire : sans lui cette branche intercepterait
    // le POST de création de profil ci-dessous.
    if (path === '/api/profils' && req.method === 'GET') {
      const all = await listProfiles(__dirname);
      return sendJson(res, 200, {
        profils: all.map(p => ({ slug: p.slug, onboarde: p.hasFixtures })),
      });
    }

    // --- Création d'un profil depuis le chat (JFA-031) ---
    // L'onboarding se fait ensuite dans la conversation : personne n'a besoin
    // d'un terminal pour démarrer.
    if (path === '/api/profils' && req.method === 'POST') {
      const body = JSON.parse(await readBody(req) || '{}');
      try {
        const p = await ensureProfile(String(body.nom ?? body.slug ?? ''), __dirname);
        return sendJson(res, 200, { ok: true, slug: p.slug, onboarde: p.hasFixtures });
      } catch (e) {
        return sendJson(res, 400, { ok: false, error: e.message });
      }
    }

    // --- Écriture contrôlée : statut / notes ---
    if (path === '/api/tracker/update' && req.method === 'POST') {
      const body = JSON.parse(await readBody(req) || '{}');
      try {
        const prof = await profileFromRequest(url, body);
        const updated = await createTrackerWriter(prof.trackerFile).updateTrackerRow(body);
        return sendJson(res, 200, { ok: true, updated, profil: prof.slug });
      } catch (e) {
        return sendJson(res, 400, { ok: false, error: e.message });
      }
    }

    // --- API (lecture) — toutes scopées au profil ---
    if (path === '/api/metrics' || path === '/api/tracker' || path === '/api/relances') {
      let prof;
      try {
        prof = await profileFromRequest(url);
      } catch (e) {
        return sendJson(res, 400, { error: e.message });
      }
      const rows = await loadTracker(prof.trackerFile);
      if (path === '/api/metrics') return sendJson(res, 200, { profil: prof.slug, ...computeMetrics(rows) });
      if (path === '/api/tracker') return sendJson(res, 200, { profil: prof.slug, count: rows.length, rows });
      const jours = parseInt(url.searchParams.get('jours'), 10) || 14;
      return sendJson(res, 200, { profil: prof.slug, jours, relances: computeRelances(rows, { jours }) });
    }

    // Alerte scan : offres détectées en attente d'évaluation (JFA-013).
    // SCOPÉE PAR PROFIL depuis JFA-034 : une veille commune mélangeait les
    // offres de deux personnes de domaines différents (marketing / ia).
    // Texte canonique d'une offre d'exemple (démo) : c'est lui que le bouton
    // « Évaluer » envoie au chat, et dont l'empreinte désigne le rejeu.
    if (path === '/api/offre-exemple' && req.method === 'GET') {
      const { offreParUrl, texteOffre } = await import('./providers/fixtures.mjs');
      const o = await offreParUrl(url.searchParams.get('url') ?? '');
      if (!o) return sendJson(res, 404, { error: 'offre d\'exemple inconnue' });
      return sendJson(res, 200, { url: o.url, texte: texteOffre(o) });
    }

    if (path === '/api/pipeline') {
      let prof;
      try {
        prof = await profileFromRequest(url);
      } catch (e) {
        return sendJson(res, 400, { error: e.message });
      }
      const rows = await loadPipeline(prof.pipelineFile);
      const nouvelles = rows.filter(r => r.statut === 'nouvelle');
      return sendJson(res, 200, { profil: prof.slug, total: rows.length, nouvelles });
    }

    if (path === '/api/reports') {
      let prof;
      try {
        prof = await profileFromRequest(url);
      } catch (e) {
        return sendJson(res, 400, { error: e.message });
      }
      if (!existsSync(prof.reportsDir)) return sendJson(res, 200, { profil: prof.slug, reports: [] });
      const files = (await readdir(prof.reportsDir))
        .filter(f => f.endsWith('.md'))
        .sort()
        .reverse();
      return sendJson(res, 200, { profil: prof.slug, reports: files });
    }

    // --- Chat : dépôt d'un fichier (CV, export LinkedIn, capture) — JFA-033 ---
    // server.mjs reste zéro-LLM : il ÉCRIT un fichier dans le périmètre du profil
    // et rend son chemin. C'est le worker qui le fera lire à l'agent ensuite.
    // Le fichier est une donnée NON FIABLE : son nom est réécrit en code
    // (`safeUploadName`) et sa destination revérifiée (`scopedUploadPath`).
    if (path === '/api/upload' && req.method === 'POST') {
      let prof;
      try {
        prof = await profileFromRequest(url);
      } catch (e) {
        return sendJson(res, 400, { ok: false, error: e.message });
      }
      try {
        const boundary = boundaryFromContentType(req.headers['content-type']);
        if (!boundary) return sendJson(res, 400, { ok: false, error: 'attendu multipart/form-data' });
        const parts = parseMultipart(await readBodyBuffer(req), boundary);
        const file = pickFilePart(parts);
        const name = safeUploadName(file.filename);
        const abs = scopedUploadPath(prof.uploadsDir, name);
        await mkdir(prof.uploadsDir, { recursive: true });
        await writeFile(abs, file.data);
        return sendJson(res, 200, {
          ok: true,
          profil: prof.slug,
          path: `${prof.rel.uploadsDir}/${name}`,
          name,
          bytes: file.data.length,
        });
      } catch (e) {
        // 413 pour un dépassement de taille (le client peut l'expliquer tel quel).
        return sendJson(res, /trop lourd/.test(e.message) ? 413 : 400, { ok: false, error: e.message });
      }
    }

    // --- Chat : envoi d'un message (offre initiale ou tour de suivi) ---
    if (path === '/api/chat/message' && req.method === 'POST') {
      const body = JSON.parse(await readBody(req) || '{}');
      const text = typeof body.text === 'string' ? body.text : '';
      // Un message peut être vide s'il accompagne un fichier déposé (« voici mon CV »).
      const attachments = Array.isArray(body.attachments) ? body.attachments : [];
      if (!text.trim() && !attachments.length) {
        return sendJson(res, 400, { ok: false, error: 'message vide' });
      }
      let prof;
      try {
        prof = await profileFromRequest(url, body);
      } catch (e) {
        // Profil ambigu ou inconnu : on refuse plutôt que de candidater pour
        // la mauvaise personne.
        return sendJson(res, 400, { ok: false, error: e.message });
      }
      const w = ensureChatWorker();
      w.stdin.write(`${JSON.stringify({
        type: 'message', profile: prof.slug, text, force: !!body.force, newJob: !!body.newJob,
        // Chemins des fichiers déposés. Le serveur ne les relaie que s'ils sont
        // bien dans le périmètre d'upload DU profil : le client ne peut pas
        // faire lire un fichier arbitraire à l'agent en forgeant un chemin.
        attachments: attachments
          .filter(a => typeof a === 'string')
          .filter(a => a.startsWith(`${prof.rel.uploadsDir}/`) && !a.includes('..')),
      })}\n`);
      return sendJson(res, 200, { ok: true, profil: prof.slug });
    }

    // --- Chat : flux SSE des events du worker ---
    if (path === '/api/chat/stream') {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
      });
      res.write(': connecté\n\n');
      CHAT_CLIENTS.add(res);
      const ping = setInterval(() => res.write(': ping\n\n'), 25000);
      req.on('close', () => { clearInterval(ping); CHAT_CLIENTS.delete(res); });
      ensureChatWorker(); // démarre le worker au premier abonné
      return;
    }

    // --- PDF générés (téléchargeables par le chat) ---
    if (path.startsWith('/output/')) {
      const rel = decodeURIComponent(path.replace(/^\/output\/+/, ''));
      if (rel.includes('..')) { res.writeHead(400); res.end('bad path'); return; }
      return await sendFile(res, join(OUTPUT_DIR, rel));
    }

    // --- Statique ---
    const file = path === '/' ? 'index.html' : path.replace(/^\/+/, '');
    // garde-fou anti directory traversal
    if (file.includes('..')) {
      res.writeHead(400); res.end('bad path'); return;
    }
    return await sendFile(res, join(DASHBOARD_DIR, file));
  } catch (err) {
    sendJson(res, 500, { error: err.message });
  }
});

// Fail-closed : on refuse de s'ouvrir au réseau sans jeton (JFA-030).
if (ACCESS.error) {
  console.error(`\n⛔ ${ACCESS.error}\n`);
  process.exit(1);
}

server.listen(PORT, ACCESS.host, async () => {
  const profils = await listProfiles(__dirname);
  console.log(`\n📊 Job Finder — http://${ACCESS.host}:${PORT}`);
  console.log(`   Dashboard : /  ·  Chat : /chat.html`);
  console.log(`   Profils : ${profils.length ? profils.map(p => p.slug + (p.hasFixtures ? '' : ' (à onboarder)')).join(', ') : 'aucun'}`);
  console.log(`   Accès : ${ACCESS.loopbackOnly ? 'machine locale uniquement' : `réseau (${ACCESS.host}) avec jeton`}`);
  const mode = process.env.JFA_REPLAY
    ? 'DÉMO : évaluations rejouées, aucun modèle appelé'
    : process.env.JFA_CHAT_MOCK ? 'SDK/abonnement [MOCK]' : 'SDK/abonnement';
  console.log(`   server.mjs zéro-LLM ; le chat spawn worker.mjs --serve (${mode})\n`);
});

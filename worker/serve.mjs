// Worker persistant, mode « serve » (JFA-023b ; multi-profil en JFA-029).
//
// Boucle long-lived pilotée par des messages JSON sur `input` (stdin quand lancé
// par server.mjs). Chaque message = un tour de conversation POUR UN PROFIL.
//
// Le worker garde un `sessionId` **par profil** : deux personnes peuvent
// converser en parallèle sans que les tours de suivi de l'une reprennent la
// session de l'autre (« rends la lettre plus courte » doit reprendre SA
// candidature). Une seule session partagée mélangerait leurs contextes.
//
// Protocole entrée  : {"type":"message","profile":"alice","text":"…","force":false,"newJob":false,"attachments":["profils/alice/uploads/cv.pdf"]}
//                     {"type":"shutdown"}
// Protocole sortie  : {"type":"ready"} au démarrage
//                     events runJob (text|tool|session|warn|auth) tels quels, tagués du profil
//                     {"type":"turn-start","profile":…,"resume":bool}
//                     {"type":"turn-done","profile":…,"result":{…}}  |  {"type":"turn-error",…}
//                     {"type":"bye"} à l'arrêt

import readline from 'node:readline';
import { runJob, PROJECT_ROOT } from './run-job.mjs';

export async function runServe({
  input = process.stdin,
  output = process.stdout,
  projectRoot = PROJECT_ROOT,
  runJobImpl = runJob,
} = {}) {
  /** @type {Map<string, string>} slug de profil -> sessionId en cours */
  const sessions = new Map();
  /** @type {Map<string, {score:number, report?:string}>} slug -> évaluation validée de la candidature en cours (Codex 22) */
  const evaluations = new Map();
  const send = (obj) => output.write(`${JSON.stringify(obj)}\n`);
  const rl = readline.createInterface({ input, crlfDelay: Infinity });

  send({ type: 'ready' });

  for await (const line of rl) {
    const t = line.trim();
    if (!t) continue;

    let msg;
    try {
      msg = JSON.parse(t);
    } catch {
      send({ type: 'error', message: 'message JSON invalide' });
      continue;
    }

    if (msg.type === 'shutdown') break;
    if (msg.type !== 'message' || typeof msg.text !== 'string') {
      send({ type: 'error', message: 'attendu {type:"message", text}' });
      continue;
    }

    // Clé de session = profil. `null` couvre le cas mono-profil implicite.
    const key = msg.profile ?? '(implicite)';
    // Tour de suivi si ce profil a déjà une session et que le client ne demande
    // pas une nouvelle candidature.
    const resume = (!msg.newJob && sessions.get(key)) || null;
    if (msg.newJob) sessions.delete(key);
    // Nouvelle candidature (explicite ou première) : l'évaluation précédente ne
    // doit pas débloquer les PDF d'une autre offre.
    if (!resume) evaluations.delete(key);
    send({ type: 'turn-start', profile: msg.profile ?? null, resume: Boolean(resume) });

    try {
      const res = await runJobImpl({
        offerText: msg.text,
        // Fichiers déposés dans le chat (JFA-033) — déjà filtrés au périmètre du
        // profil par server.mjs. L'agent les lira avec Read (PDF et images).
        attachments: Array.isArray(msg.attachments) ? msg.attachments : [],
        profile: msg.profile ?? null,
        force: Boolean(msg.force),
        resume,
        evaluation: resume ? (evaluations.get(key) ?? null) : null,
        projectRoot,
        onEvent: (e) => send({ ...e, profile: msg.profile ?? null }),
      });
      if (res?.sessionId) sessions.set(key, res.sessionId);
      if (res?.artifacts?.evaluation) evaluations.set(key, res.artifacts.evaluation);
      send({
        type: 'turn-done',
        profile: res?.profile ?? msg.profile ?? null,
        result: {
          status: res?.status,
          message: res?.message,
          artifacts: res?.artifacts,
          sessionId: res?.sessionId,
          apiKeySource: res?.apiKeySource,
          apiBilled: res?.apiBilled,
          permissionDenials: res?.permissionDenials,
          missing: res?.missing,
          profile: res?.profile ?? msg.profile ?? null,
        },
      });
    } catch (e) {
      send({ type: 'turn-error', profile: msg.profile ?? null, message: e.message });
    }
  }

  send({ type: 'bye' });
}

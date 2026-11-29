import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Readable, Writable } from 'node:stream';
import { runServe } from '../worker/serve.mjs';

// Pilote runServe avec un flux d'entrée scripté + un runJob mock, et capture la
// sortie (JSON lines) pour vérifier le protocole et le fil de session.
async function drive(lines, impl) {
  const input = Readable.from(lines.map(l => `${JSON.stringify(l)}\n`));
  const chunks = [];
  const output = new Writable({
    write(chunk, _enc, cb) { chunks.push(chunk.toString()); cb(); },
  });
  await runServe({ input, output, runJobImpl: impl, projectRoot: '/tmp/x' });
  return chunks.join('').split('\n').filter(Boolean).map(l => JSON.parse(l));
}

test('serve: ready au démarrage, bye à la fin, turn-start/turn-done par message', async () => {
  const impl = async ({ onEvent }) => {
    onEvent({ type: 'text', text: 'ok' });
    return { status: 'done', sessionId: 'S1', artifacts: { pdfs: [] } };
  };
  const out = await drive([{ type: 'message', text: 'a' }, { type: 'shutdown' }], impl);
  const types = out.map(o => o.type);
  assert.equal(types[0], 'ready');
  assert.ok(types.includes('turn-start'));
  assert.ok(types.includes('text'));
  assert.ok(types.includes('turn-done'));
  assert.equal(types[types.length - 1], 'bye');
});

test('serve: fil de session — suivi RESUME, newJob réinitialise', async () => {
  const calls = [];
  const impl = async ({ offerText, resume }) => {
    calls.push({ offerText, resume });
    return { status: 'done', sessionId: 'S1', artifacts: { pdfs: [] } };
  };
  await drive([
    { type: 'message', text: 'offre A' },              // initial → resume null
    { type: 'message', text: 'rends la lettre courte' }, // suivi → resume S1
    { type: 'message', text: 'offre C', newJob: true },  // nouvelle → resume null
    { type: 'shutdown' },
  ], impl);
  assert.equal(calls.length, 3);
  assert.equal(calls[0].resume, null);
  assert.equal(calls[1].resume, 'S1');
  assert.equal(calls[2].resume, null);
});

test('serve: sessions CLOISONNÉES par profil (deux personnes en parallèle)', async () => {
  const calls = [];
  const impl = async ({ profile, resume }) => {
    calls.push({ profile, resume });
    return { status: 'done', profile, sessionId: `S-${profile}`, artifacts: { pdfs: [] } };
  };
  await drive([
    { type: 'message', profile: 'bruno', text: 'offre B1' }, // initial B
    { type: 'message', profile: 'alice', text: 'offre A1' },    // initial A (ne doit PAS reprendre S-bruno)
    { type: 'message', profile: 'bruno', text: 'suivi B' },  // suivi B → S-bruno
    { type: 'message', profile: 'alice', text: 'suivi A' },     // suivi A → S-alice
    { type: 'shutdown' },
  ], impl);
  assert.deepEqual(calls, [
    { profile: 'bruno', resume: null },
    { profile: 'alice', resume: null },
    { profile: 'bruno', resume: 'S-bruno' },
    { profile: 'alice', resume: 'S-alice' },
  ]);
});

test('serve: le profil est transmis à runJob et tagué sur les events', async () => {
  const impl = async ({ profile, onEvent }) => {
    onEvent({ type: 'text', text: 'coucou' });
    return { status: 'done', profile, sessionId: 'S', artifacts: { pdfs: [] } };
  };
  const out = await drive([{ type: 'message', profile: 'alice', text: 'x' }, { type: 'shutdown' }], impl);
  const txt = out.find(o => o.type === 'text');
  assert.equal(txt.profile, 'alice');
  assert.equal(out.find(o => o.type === 'turn-start').profile, 'alice');
  assert.equal(out.find(o => o.type === 'turn-done').profile, 'alice');
});

test('serve: message invalide → event error, la boucle continue', async () => {
  const impl = async () => ({ status: 'done', sessionId: 'S1', artifacts: { pdfs: [] } });
  const out = await drive([
    { type: 'message' },              // pas de text → error
    { type: 'message', text: 'ok' },  // valide → turn-done
    { type: 'shutdown' },
  ], impl);
  assert.ok(out.some(o => o.type === 'error'));
  assert.ok(out.some(o => o.type === 'turn-done'));
});

test('serve: exception de runJob → turn-error (jamais figé)', async () => {
  const impl = async () => { throw new Error('boom'); };
  const out = await drive([{ type: 'message', text: 'a' }, { type: 'shutdown' }], impl);
  const err = out.find(o => o.type === 'turn-error');
  assert.ok(err);
  assert.match(err.message, /boom/);
});

test('serve: force est transmis à runJob', async () => {
  let seenForce = null;
  const impl = async ({ force }) => { seenForce = force; return { status: 'done', sessionId: 'S', artifacts: { pdfs: [] } }; };
  await drive([{ type: 'message', text: 'a', force: true }, { type: 'shutdown' }], impl);
  assert.equal(seenForce, true);
});

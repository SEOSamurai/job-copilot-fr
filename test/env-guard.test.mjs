import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  API_ENV_KEYS, scrubApiEnv, findApiKeys, cleanEnvForWorker,
} from '../worker/env-guard.mjs';

test('scrubApiEnv: retire toutes les clés API, garde le reste', () => {
  const env = {
    PATH: '/usr/bin',
    USERPROFILE: 'C:/Users/x',
    ANTHROPIC_API_KEY: 'sk-ant-xxx',
    ANTHROPIC_AUTH_TOKEN: 'tok',
    CLAUDE_CODE_USE_BEDROCK: '1',
    CLAUDE_CODE_USE_VERTEX: 'true',
  };
  const clean = scrubApiEnv(env);
  for (const k of API_ENV_KEYS) assert.equal(k in clean, false, `${k} devrait être supprimée`);
  assert.equal(clean.PATH, '/usr/bin');
  assert.equal(clean.USERPROFILE, 'C:/Users/x');
  // n'altère pas l'original
  assert.equal(env.ANTHROPIC_API_KEY, 'sk-ant-xxx');
});

test('findApiKeys: détecte valeurs actives, ignore vides/0/false', () => {
  assert.deepEqual(findApiKeys({ ANTHROPIC_API_KEY: 'sk-x' }), ['ANTHROPIC_API_KEY']);
  assert.deepEqual(findApiKeys({ CLAUDE_CODE_USE_BEDROCK: '0' }), []);
  assert.deepEqual(findApiKeys({ CLAUDE_CODE_USE_VERTEX: 'false' }), []);
  assert.deepEqual(findApiKeys({ ANTHROPIC_AUTH_TOKEN: '' }), []);
  assert.deepEqual(findApiKeys({ PATH: '/x' }), []);
});

test('cleanEnvForWorker: renvoie un env sans clé API dangereuse', () => {
  const clean = cleanEnvForWorker({ ANTHROPIC_API_KEY: 'sk-x', PATH: '/x' });
  assert.equal('ANTHROPIC_API_KEY' in clean, false);
  assert.equal(clean.PATH, '/x');
  assert.deepEqual(findApiKeys(clean), []);
});

// --- Spawn du worker (constat Codex 16 : nettoyer AVANT le lancement) ---

test('workerSpawnOptions: une clé API posée côté serveur n\'atteint pas le process worker', async () => {
  const { workerSpawnOptions } = await import('../worker/env-guard.mjs');
  const { spawn } = await import('node:child_process');
  const opts = workerSpawnOptions(process.cwd(), { ...process.env, ANTHROPIC_API_KEY: 'sk-ant-test', ANTHROPIC_AUTH_TOKEN: 'x' });
  assert.equal(opts.env.ANTHROPIC_API_KEY, undefined);
  // Le vrai process enfant : il affiche ce qu'il voit de la variable.
  const vu = await new Promise((ok, ko) => {
    const p = spawn(process.execPath, ['-e', 'process.stdout.write(String(process.env.ANTHROPIC_API_KEY))'], opts);
    let out = '';
    p.stdout.on('data', d => { out += d; });
    p.on('exit', () => ok(out));
    p.on('error', ko);
  });
  assert.equal(vu, 'undefined');
});

test('server.mjs lance le worker avec workerSpawnOptions (pas avec l\'environnement brut)', async () => {
  const { readFile } = await import('node:fs/promises');
  const src = await readFile(new URL('../server.mjs', import.meta.url), 'utf-8');
  assert.match(src, /spawn\(process\.execPath, args, workerSpawnOptions\(__dirname\)\)/);
});

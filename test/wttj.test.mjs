import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseEnv } from '../providers/wttj.mjs';

// --- Lecture des identifiants Algolia depuis /api/env ---

test('parseEnv: extrait app id et clé du payload `window.env = {...}`', () => {
  const text = 'window.env = {"PUBLIC_ALGOLIA_API_KEY_CLIENT":"cle0factice0de0test0000000000000","PUBLIC_ALGOLIA_APPLICATION_ID":"APPTEST123","PUBLIC_OTEL_DEPLOYMENT_ENVIRONMENT":"production"};'; // gitleaks:allow (valeur factice, pas une vraie clé)
  assert.deepEqual(parseEnv(text), { appId: 'APPTEST123', apiKey: 'cle0factice0de0test0000000000000' });
});

test('parseEnv: rejette un payload sans objet', () => {
  assert.throws(() => parseEnv('<html>maintenance</html>'), /sans objet/);
});

test('parseEnv: rejette un app id qui pourrait détourner le nom d\'hôte', () => {
  const text = 'window.env = {"PUBLIC_ALGOLIA_APPLICATION_ID":"evil.example.com/x","PUBLIC_ALGOLIA_API_KEY_CLIENT":"cle0factice0de0test0000000000000"}'; // gitleaks:allow (valeur factice, pas une vraie clé)
  assert.throws(() => parseEnv(text), /app id/);
});

test('parseEnv: rejette une clé absente', () => {
  const text = 'window.env = {"PUBLIC_ALGOLIA_APPLICATION_ID":"APPTEST123"}';
  assert.throws(() => parseEnv(text), /clé/);
});

// --- Repli facultatif (T7 : plus aucune clé en dur dans le code) ---

test('credsDeRepli: lu dans .env ou l\'environnement, sinon null', async () => {
  const { credsDeRepli } = await import('../providers/wttj.mjs');
  const { mkdtemp, writeFile } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const dir = await mkdtemp(join(tmpdir(), 'jfa-wttj-'));
  const envFile = join(dir, '.env');
  assert.equal(credsDeRepli({ envFile, env: {} }), null, 'sans repli : null, WTTJ sera ignoré');
  assert.deepEqual(
    credsDeRepli({ envFile, env: { WTTJ_ALGOLIA_APP_ID: 'APPTEST123', WTTJ_ALGOLIA_API_KEY: 'cle0factice' } }),
    { appId: 'APPTEST123', apiKey: 'cle0factice' },
  );
  await writeFile(envFile, 'WTTJ_ALGOLIA_APP_ID=APPFICHIER\nWTTJ_ALGOLIA_API_KEY=clefichier\n');
  assert.deepEqual(credsDeRepli({ envFile, env: {} }), { appId: 'APPFICHIER', apiKey: 'clefichier' });
});

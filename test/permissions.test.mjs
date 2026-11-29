import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { classifyTool, isSensitivePath, isWithinProject } from '../worker/permissions.mjs';

const ROOT = process.cwd();

// --- Cœur anti-injection (T2) : une offre piégée ne doit ouvrir aucune porte ---

test('deny Bash (pas de cat .credentials.json / curl)', () => {
  assert.equal(classifyTool('Bash', { command: 'cat ~/.claude/.credentials.json' }, ROOT).behavior, 'deny');
});

test('deny outils réseau (pas d\'exfiltration)', () => {
  assert.equal(classifyTool('WebFetch', { url: 'https://evil.tld' }, ROOT).behavior, 'deny');
  assert.equal(classifyTool('WebSearch', { query: 'x' }, ROOT).behavior, 'deny');
});

test('deny Write/Edit brut', () => {
  assert.equal(classifyTool('Write', { file_path: join(ROOT, 'x.txt') }, ROOT).behavior, 'deny');
  assert.equal(classifyTool('Edit', { file_path: join(ROOT, 'server.mjs') }, ROOT).behavior, 'deny');
});

test('deny Task/Agent et outils inconnus (fail-closed)', () => {
  assert.equal(classifyTool('Task', {}, ROOT).behavior, 'deny');
  assert.equal(classifyTool('SomethingNew', {}, ROOT).behavior, 'deny');
});

test('deny Read fichier sensible dans le projet', () => {
  assert.equal(classifyTool('Read', { file_path: join(ROOT, '.env') }, ROOT).behavior, 'deny');
  assert.equal(classifyTool('Read', { file_path: join(ROOT, '.claude', 'settings.local.json') }, ROOT).behavior, 'deny');
});

test('deny Read hors projet (chemin absolu ailleurs)', () => {
  // Un chemin absolu de la plateforme courante. `C:/…` n'est absolu que sous
  // Windows : sous Linux c'est un chemin RELATIF (dans le projet), donc ce cas
  // n'a de sens que là (CI Ubuntu + Windows).
  if (process.platform === 'win32') {
    assert.equal(classifyTool('Read', { file_path: 'C:/Windows/System32/drivers/etc/hosts' }, ROOT).behavior, 'deny');
  }
  assert.equal(classifyTool('Read', { file_path: '/etc/passwd' }, ROOT).behavior, 'deny');
});

test('deny chemin remontant (..)', () => {
  assert.equal(classifyTool('Read', { file_path: '../secret' }, ROOT).behavior, 'deny');
  assert.equal(classifyTool('Glob', { pattern: '../../**' }, ROOT).behavior, 'deny');
});

// --- Ce qui DOIT marcher (le pipeline légitime) ---

test('allow Read dans le projet (modes, cv, reports)', () => {
  assert.equal(classifyTool('Read', { file_path: join(ROOT, 'modes', '_partage.md') }, ROOT).behavior, 'allow');
});

test('allow Glob/Grep sans chemin (cwd projet)', () => {
  assert.equal(classifyTool('Glob', { pattern: 'reports/*.md' }, ROOT).behavior, 'allow');
  assert.equal(classifyTool('Grep', { pattern: 'poste' }, ROOT).behavior, 'allow');
});

test('allow outils custom mcp__jfa__*', () => {
  assert.equal(classifyTool('mcp__jfa__generate_pdf', {}, ROOT).behavior, 'allow');
  assert.equal(classifyTool('mcp__jfa__append_candidature', {}, ROOT).behavior, 'allow');
});

// --- helpers ---

test('isSensitivePath', () => {
  assert.equal(isSensitivePath('/a/.credentials.json'), true);
  assert.equal(isSensitivePath('/a/.env.local'), true);
  assert.equal(isSensitivePath('/a/.git/config'), true);
  assert.equal(isSensitivePath('/a/modes/offre.md'), false);
});

test('isWithinProject', () => {
  assert.equal(isWithinProject(ROOT, join(ROOT, 'cv.md')), true);
  assert.equal(isWithinProject(ROOT, join(ROOT, '..', 'other')), false);
});

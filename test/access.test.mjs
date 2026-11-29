import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  resolveAccess, authorize, extractToken, pathNeedsToken, isLoopback,
} from '../access.mjs';

const reqWith = (headers = {}) => ({ headers });
const urlWith = (qs = '') => new URL(`http://localhost:4317/api/tracker${qs}`);

test('resolveAccess: boucle locale par défaut, sans jeton', () => {
  const a = resolveAccess({});
  assert.equal(a.host, '127.0.0.1');
  assert.equal(a.loopbackOnly, true);
  assert.equal(a.token, null);
  assert.equal(a.error, null);
});

test('resolveAccess: exposition réseau SANS jeton → refus de démarrer', () => {
  const a = resolveAccess({ JFA_HOST: '0.0.0.0' });
  assert.equal(a.loopbackOnly, false);
  assert.match(a.error, /Refus de démarrer/);
  assert.match(a.error, /JFA_TOKEN/);
});

test('resolveAccess: exposition réseau AVEC jeton → OK', () => {
  const a = resolveAccess({ JFA_HOST: '192.168.1.20', JFA_TOKEN: 'secret-123' });
  assert.equal(a.error, null);
  assert.equal(a.token, 'secret-123');
  assert.equal(a.loopbackOnly, false);
});

test('isLoopback', () => {
  assert.equal(isLoopback('127.0.0.1'), true);
  assert.equal(isLoopback('localhost'), true);
  assert.equal(isLoopback('::1'), true);
  assert.equal(isLoopback('0.0.0.0'), false);
  assert.equal(isLoopback('192.168.1.20'), false);
});

test('pathNeedsToken: données protégées, pages statiques non', () => {
  assert.equal(pathNeedsToken('/api/tracker'), true);
  assert.equal(pathNeedsToken('/api/chat/stream'), true);
  assert.equal(pathNeedsToken('/output/bruno/cv.pdf'), true);
  assert.equal(pathNeedsToken('/chat.html'), false);
  assert.equal(pathNeedsToken('/'), false);
  assert.equal(pathNeedsToken('/chat.js'), false);
});

test('extractToken: en-tête dédié, Bearer, ou ?t=', () => {
  assert.equal(extractToken(reqWith({ 'x-jfa-token': 'A' }), urlWith()), 'A');
  assert.equal(extractToken(reqWith({ authorization: 'Bearer B' }), urlWith()), 'B');
  assert.equal(extractToken(reqWith(), urlWith('?t=C')), 'C');
  assert.equal(extractToken(reqWith(), urlWith()), null);
});

test('authorize: sans jeton configuré, tout passe (usage local)', () => {
  const access = resolveAccess({});
  assert.deepEqual(authorize({ access, req: reqWith(), url: urlWith(), path: '/api/tracker' }), { ok: true });
});

test('authorize: jeton configuré — refus si absent, si faux ; OK si bon', () => {
  const access = resolveAccess({ JFA_HOST: '0.0.0.0', JFA_TOKEN: 'bon-jeton' });
  const absent = authorize({ access, req: reqWith(), url: urlWith(), path: '/api/tracker' });
  assert.equal(absent.ok, false);
  assert.equal(absent.status, 401);

  const faux = authorize({ access, req: reqWith({ 'x-jfa-token': 'mauvais--' }), url: urlWith(), path: '/api/tracker' });
  assert.equal(faux.ok, false);
  assert.equal(faux.status, 403);

  const bon = authorize({ access, req: reqWith({ 'x-jfa-token': 'bon-jeton' }), url: urlWith(), path: '/api/tracker' });
  assert.equal(bon.ok, true);
});

test('authorize: les PDF (données perso) sont protégés, la page du chat non', () => {
  const access = resolveAccess({ JFA_HOST: '0.0.0.0', JFA_TOKEN: 'k' });
  assert.equal(authorize({ access, req: reqWith(), url: urlWith(), path: '/output/bruno/cv.pdf' }).ok, false);
  assert.equal(authorize({ access, req: reqWith(), url: urlWith(), path: '/chat.html' }).ok, true);
});

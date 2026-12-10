'use strict';

const assert = require('node:assert/strict');
const { once } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { after, before, test } = require('node:test');

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dashmesh-http-'));
process.env.DASHMESH_DATA_DIR = dataDir;
process.env.CRM_DATA_DIR = dataDir;
process.env.NODE_ENV = 'production';
process.env.ADMIN_SECRET_KEY = 'isolated-test-key';

const omnichannel = require('../omnichannel_engine');
const server = require('../server');
let origin;

before(async () => {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  origin = 'http://127.0.0.1:' + server.address().port;
});

after(async () => {
  await new Promise((resolve, reject) => server.close(err => err ? reject(err) : resolve()));
  fs.rmSync(dataDir, { recursive: true, force: true });
});

function post(route, body, admin = false) {
  const headers = { 'Content-Type': 'application/json' };
  if (admin) headers['X-Admin-Key'] = process.env.ADMIN_SECRET_KEY;
  return fetch(origin + route, { method: 'POST', headers, body: JSON.stringify(body) });
}

test('protected route handlers require admin credentials before processing a request', async () => {
  const routes = [
    '/api/mrea/execute-agent', '/api/mrea/master-loop', '/api/mrea/run-cycle',
    '/api/ai/auto-execute', '/api/ai/send-whatsapp-update', '/api/projects',
    '/api/gbp/reviews', '/api/gbp/connect-google'
  ];
  for (const route of routes) {
    const response = await post(route, {});
    assert.equal(response.status, 401, route);
    assert.equal((await response.json()).error, 'Unauthorized');
  }
  assert.equal((await fetch(origin + '/api/projects')).status, 200);
  assert.equal((await post('/api/projects', {}, true)).status, 400);
});

test('admin sign-in handles malformed input and accepts the configured credential', async () => {
  assert.equal((await post('/api/auth/verify-pin', null)).status, 401);
  assert.equal((await post('/api/auth/verify-pin', { pin: 123 })).status, 401);
  const response = await post('/api/auth/verify-pin', { pin: process.env.ADMIN_SECRET_KEY });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
});

test('Google provider failure creates no publication history', async t => {
  t.mock.method(omnichannel, 'omniPublish', async payload => {
    assert.deepEqual(payload.platforms, ['google']);
    return { platformReports: { google: { success: false, error: 'Provider rejected the post.' } } };
  });
  const response = await post('/api/posts/publish', { title: 'Draft', snippet: 'Draft content' }, true);
  assert.equal(response.status, 502);
  assert.equal((await response.json()).success, false);
  assert.equal(fs.existsSync(path.join(dataDir, 'posts.json')), false);
});

test('post and review drafts create no published records', async () => {
  const postDraft = await post('/api/gbp/posts/generate', {}, true);
  assert.equal(postDraft.status, 200);
  assert.equal((await postDraft.json()).publishedLive, false);
  assert.equal((await post('/api/gbp/reviews', {}, true)).status, 400);
  const reviewDraft = await post('/api/gbp/reviews', {
    customerName: 'Review author', reviewText: 'Thank you for your help.', rating: 4
  }, true);
  assert.equal(reviewDraft.status, 200);
  const review = await reviewDraft.json();
  assert.ok(review.autoReply);
  assert.equal(review.publishedLive, false);
  for (const file of ['posts.json', 'reviews.json']) {
    assert.equal(fs.existsSync(path.join(dataDir, file)), false);
  }
});

test('the dashboard and assets load, and missing routes return 404', async () => {
  for (const route of ['/', '/rate-card', '/rent-agreement-ambernath', '/manifest.json', '/sw.js', '/js/app.js']) {
    const response = await fetch(origin + route);
    assert.equal(response.status, 200, route);
    assert.ok((await response.text()).length > 0, route);
  }
  const missingApi = await fetch(origin + '/api/missing');
  assert.equal(missingApi.status, 404);
  assert.match(missingApi.headers.get('content-type'), /application\/json/);
  assert.equal((await fetch(origin + '/js/missing.js')).status, 404);
});

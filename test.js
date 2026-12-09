'use strict';

const assert = require('assert');
const { Claude } = require('./index');

async function test() {
  const client = new Claude();

  const minimalArgs = new Claude({ minimal: true })._buildCommand({ prompt: 'x' }).args;
  assert(minimalArgs.includes('--setting-sources') && minimalArgs.includes('--disable-slash-commands'), 'minimal flags');

  console.log('Test 0: auth.status / expiresAt');
  const status = await client.auth.status();
  assert(status.loggedIn, 'logged in');
  const exp = await client.auth.expiresAt();
  assert(exp instanceof Date, 'expiresAt is Date');
  const expired = await client.auth.isExpired();
  console.log('  loggedIn: %s | expires: %s | expired: %s', status.loggedIn, exp.toISOString(), expired);

  console.log('Test 0b: usage');
  const usage = await client.usage();
  assert(usage.session && typeof usage.session.percent === 'number', 'session usage parsed');
  assert(usage.week && typeof usage.week.percent === 'number', 'week usage parsed');
  console.log('  session: %s%% (resets %s) | week: %s%% (resets %s)',
    usage.session.percent, usage.session.resets, usage.week.percent, usage.week.resets);

  console.log('Test 1: messages.create');
  const res = await client.messages.create({
    model: 'claude-haiku-5-5',
    system: 'Reply in exactly one word.',
    messages: [{ role: 'user', content: 'Say hello' }],
  });
  assert.strictEqual(res.type, 'message');
  assert.strictEqual(res.role, 'assistant');
  assert(res.content[0].text.length > 0, 'has text');
  assert(res.session_id, 'has session_id');
  console.log('  text: %s | model: %s | cost: $%s', res.content[0].text, res.model, res.cost_usd);

  console.log('Test 2: session continuity');
  const res2 = await client.messages.create({
    model: 'claude-haiku-5-5',
    messages: [{ role: 'user', content: 'What word did you just say?' }],
    session_id: res.session_id,
  });
  assert(res2.content[0].text.length > 0, 'has follow-up');
  console.log('  text:', res2.content[0].text);

  console.log('Test 3: json_schema');
  const res3 = await client.messages.create({
    model: 'claude-haiku-5-5',
    messages: [{ role: 'user', content: 'Give me a greeting' }],
    json_schema: { type: 'object', properties: { greeting: { type: 'string' } }, required: ['greeting'] },
  });
  const parsed = JSON.parse(res3.content[0].text);
  assert(parsed.greeting, 'has greeting');
  console.log('  parsed:', parsed);

  console.log('Test 4: stream().text()');
  const text = await client.messages.stream({
    model: 'claude-haiku-5-5',
    system: 'Reply in exactly one word.',
    messages: [{ role: 'user', content: 'Say goodbye' }],
  }).text();
  assert(text.length > 0, 'stream text');
  console.log('  text:', text);

  console.log('\nAll tests passed.');
}

test().catch(err => { console.error(err); process.exit(1); });

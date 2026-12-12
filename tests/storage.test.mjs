import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { ConversationStorage as storage } from '../lib/conversation-storage.ts';
import { ScriptAnalysis } from '../lib/script-analysis.ts';

let raw;
let writes;

beforeEach(() => {
  raw = null;
  writes = 0;
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem() { return raw; },
      setItem(key, value) { writes += 1; raw = value; },
    },
  });
});

test('one replaceable draft retains the legacy history and a manual title', () => {
  const script = storage.createNewConversation();
  script.messages.push({ role: 'user', content: 'Legacy message', timestamp: script.createdAt });
  storage.saveConversation(script);
  storage.saveDraft(script.id, 'version one', 'First line');
  assert.equal(storage.getConversation(script.id).title, 'First line');
  storage.updateConversationTitle(script.id, 'Chosen name');
  for (let i = 0; i < 250; i++) storage.saveDraft(script.id, String(i), 'Changed');
  const current = storage.getConversation(script.id);
  assert.equal(current.title, 'Chosen name');
  assert.deepEqual(current.messages.map(m => m.content), ['Legacy message', '249']);
  const before = writes;
  storage.saveDraft(script.id, '249', 'Changed');
  assert.equal(writes, before);
});

test('most recently edited script opens first and pending autosave cannot undo deletion', () => {
  const older = storage.createNewConversation();
  older.updatedAt = '2000-01-01T00:00:00Z';
  storage.saveConversation(older);
  const recent = storage.createNewConversation();
  storage.saveConversation(recent);
  assert.equal(storage.getAllConversations()[0].id, recent.id);
  storage.deleteConversation(recent.id);
  storage.saveDraft(recent.id, 'late change', 'ignored');
  assert.equal(storage.getConversation(recent.id), null);
  assert.equal(storage.getAllConversations()[0].id, older.id);
});

test('a malformed history remains available for manual recovery', () => {
  for (const damaged of ['{', '{}', 'null', '[null]', '[{"messages":4}]']) {
    raw = damaged;
    assert.deepEqual(storage.getAllConversations(), []);
    assert.throws(() => storage.saveConversation(storage.createNewConversation()));
    assert.equal(raw, damaged);
  }
  assert.equal(writes, 0);
});

test('failed writes propagate without marking the draft saved', () => {
  const script = storage.createNewConversation();
  storage.saveConversation(script);
  const original = raw;
  localStorage.setItem = () => { throw new Error('QuotaExceededError'); };
  assert.throws(() => storage.saveDraft(script.id, 'draft', 'title'), /QuotaExceededError/);
  assert.equal(raw, original);
});

test('a late analysis of A cannot replace the saved draft of B', async t => {
  const first = storage.createNewConversation();
  const second = storage.createNewConversation();
  storage.saveConversation(first);
  storage.saveConversation(second);
  storage.saveDraft(first.id, 'Text A', 'A');
  storage.saveDraft(second.id, 'Draft B', 'B');
  const saved = raw;

  // Pause JSON decoding so cancellation occurs after the HTTP response.
  const decoding = Promise.withResolvers();
  const body = Promise.withResolvers();
  t.mock.method(globalThis, 'fetch', async (_url, { signal }) => ({
    ok: true,
    json() {
      decoding.resolve(signal);
      return body.promise;
    },
  }));
  const analysis = new ScriptAnalysis();
  let active = first;
  const pending = analysis.run('Text A', [], data => {
    storage.saveDraft(active.id, data.lines[0].text, active.title);
  });
  const signal = await decoding.promise;
  analysis.cancel();
  active = second;
  assert.equal(signal.aborted, true);
  assert.equal(analysis.active, false);
  body.resolve({ lines: [{ text: 'Annotated A' }] });
  await pending;
  assert.equal(raw, saved);
  assert.equal(storage.getConversation(second.id).messages.at(-1).content, 'Draft B');
});

test('a cancelled request cannot apply results or clear a newer analysis', async t => {
  const older = Promise.withResolvers();
  const newer = Promise.withResolvers();
  const responses = [older, newer];
  t.mock.method(globalThis, 'fetch', () => responses.shift().promise);
  const analysis = new ScriptAnalysis();
  const applied = [];
  const oldRequest = analysis.run('Original', [], data => applied.push(data));
  const newRequest = analysis.run('Edited', [], data => applied.push(data));
  older.reject(new Error('aborted'));
  await oldRequest;
  assert.equal(analysis.active, true);
  newer.resolve({ ok: true, json: async () => ({ analyses: ['new'] }) });
  await newRequest;
  assert.deepEqual(applied, [{ analyses: ['new'] }]);
  assert.equal(analysis.active, false);
});

test('a failure of the current analysis remains visible and leaves the draft alone', async t => {
  t.mock.method(globalThis, 'fetch', async () => ({
    ok: false, json: async () => ({ error: 'Analysis unavailable' }),
  }));
  const analysis = new ScriptAnalysis();
  await assert.rejects(analysis.run('Text', [], assert.fail), /Analysis unavailable/);
  assert.equal(analysis.active, false);
});

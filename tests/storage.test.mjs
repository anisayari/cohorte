import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { ConversationStorage as storage } from '../lib/conversation-storage.ts';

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

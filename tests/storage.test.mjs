import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { ConversationStorage as storage, isPersonaList, readPopulations } from '../lib/conversation-storage.ts';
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

test('analysis anchors keep inline styles, repeated lines, page breaks and emoji in order', async () => {
  const { matchHighlights } = await import('../lib/script-highlights.ts');
  const ids = new Map([[1, 'first'], [3, 'second'], [4, 'last']]);
  assert.deepEqual(matchHighlights(
    'First bold\n\nSecond page 🎥\nFirst bold',
    ['First ', 'bold', 'Second\u00a0page 🎥', 'First bold'],
    ids,
  ), [
    { node: 0, start: 0, end: 5, threadId: 'first' },
    { node: 1, start: 0, end: 4, threadId: 'first' },
    { node: 2, start: 0, end: 14, threadId: 'second' },
    { node: 3, start: 0, end: 10, threadId: 'last' },
  ]);
});

test('one node can hold multiple lines without guessing offsets for changed text', async () => {
  const { matchHighlights } = await import('../lib/script-highlights.ts');
  const ids = new Map([[1, 'first'], [3, 'last']]);
  const text = 'One\nTwo\nThree';
  assert.deepEqual(matchHighlights(text, [text], ids), [
    { node: 0, start: 0, end: 3, threadId: 'first' },
    { node: 0, start: 8, end: 13, threadId: 'last' },
  ]);
  assert.deepEqual(matchHighlights(text, ['One', 'Two'], ids), []);
  assert.deepEqual(matchHighlights(text, ['One', 'Two', 'Changed'], ids), []);
  assert.deepEqual(matchHighlights(text, ['One', 'Two', 'Three', '!'], ids), []);
});

test('PDF pages do not repeat or skip rows when a line crosses the bottom margin', async () => {
  const { pageSlices } = await import('../lib/pdf-pages.ts');
  assert.deepEqual(pageSlices(200, 100, []), [{ top: 0, height: 100 }, { top: 100, height: 100 }]);
  assert.deepEqual(pageSlices(240, 100, [{top: 92.5, bottom: 106.5}]), [
    { top: 0, height: 92 }, { top: 92, height: 100 }, { top: 192, height: 48 },
  ]);
  assert.equal(pageSlices(241, 100, [{top: 0, bottom: 241}]).length, 3);
  assert.throws(() => pageSlices(100, 0, []), /Invalid PDF page size/);
});

test('selection feedback uses the current line annotation schema and keeps its order', async () => {
  const { personaFeedback } = await import('../lib/script-analysis.ts');
  const annotations = [
    { category: 'praise', severity: 'low', comment: 'Nice intro' },
    { category: 'issue', severity: 'high', comment: 'Explain this' },
  ];
  assert.equal(personaFeedback({ annotations }), '[issue/high] Explain this');
  assert.equal(annotations[0].category, 'praise');
  assert.equal(personaFeedback({ annotations: [], overall: {comment: 'Clear'} }), 'Overall: Clear');
});

test('each tab reopens its selected script without changing the order of recent edits', t => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
  t.after(() => {
    if (descriptor) Object.defineProperty(globalThis, 'sessionStorage', descriptor);
    else delete globalThis.sessionStorage;
  });
  const first = storage.createNewConversation();
  first.updatedAt = '2000-01-01T00:00:00Z';
  storage.saveConversation(first);
  const recent = storage.saveCopy('newer contents', 'Newer');
  const tabs = new Map();
  let tab = 1;
  Object.defineProperty(globalThis, 'sessionStorage', {
    configurable: true,
    value: {
      getItem() { return tabs.get(tab) ?? null; },
      setItem(key, value) { tabs.set(tab, value); },
    },
  });
  const before = raw;
  storage.rememberOpenScript(first.id);
  tab = 2;
  assert.equal(storage.getOpenScript().id, recent.id);
  storage.rememberOpenScript(recent.id);
  tab = 1;
  assert.equal(storage.getOpenScript().id, first.id);
  assert.equal(raw, before);
  storage.deleteConversation(first.id);
  assert.equal(storage.getOpenScript().id, recent.id);
  Object.defineProperty(globalThis, 'sessionStorage', {
    configurable: true,
    get() { throw new Error('Storage disabled'); },
  });
  assert.doesNotThrow(() => storage.rememberOpenScript(recent.id));
  assert.equal(storage.getOpenScript().id, recent.id);
});

test('a stale draft never overwrites a newer edit and can be saved as a separate script', () => {
  const script = storage.saveCopy('base', 'Original');
  assert.equal(storage.saveDraft(script.id, 'remote', 'Title', 'base'), true);
  const otherEdit = raw;
  assert.equal(storage.saveDraft(script.id, 'local', 'Title', 'base'), false);
  assert.equal(storage.saveDraft(script.id, 'remote', 'Title', 'base'), true);
  assert.equal(raw, otherEdit);
  const before = writes;
  const copy = storage.saveCopy('local', 'Copy');
  assert.equal(writes, before + 1);
  assert.notEqual(copy.id, script.id);
  assert.equal(storage.getConversation(copy.id).messages.at(-1).content, 'local');
  assert.equal(storage.getConversation(script.id).messages.at(-1).content, 'remote');
});

test('a rename preserves the draft base and a deleted script reports an unsuccessful save', () => {
  const script = storage.createNewConversation();
  storage.saveConversation(script);
  storage.updateConversationTitle(script.id, 'Chosen name');
  assert.equal(storage.saveDraft(script.id, 'first', 'Auto', null), true);
  assert.equal(storage.getConversation(script.id).title, 'Chosen name');
  storage.deleteConversation(script.id);
  const after = raw;
  assert.equal(storage.saveDraft(script.id, 'unsaved', 'Deleted', 'first'), false);
  assert.equal(raw, after);
});

test('a batch delete and optional blank replacement use one all-or-nothing write', () => {
  const a = storage.saveCopy('one', 'A');
  const b = storage.saveCopy('two', 'B');
  const c = storage.saveCopy('three', 'C');
  const blank = storage.createNewConversation();
  const ids = new Set([a.id, b.id]);
  const before = raw;
  const write = localStorage.setItem;
  localStorage.setItem = () => { throw new Error('Storage full'); };
  assert.throws(() => storage.deleteConversations(ids, blank), /Storage full/);
  assert.equal(raw, before);
  assert.throws(() => storage.saveCopy('unsaved', 'D'), /Storage full/);
  assert.equal(raw, before);
  localStorage.setItem = write;
  const start = writes;
  storage.deleteConversations(ids, blank);
  assert.equal(writes, start + 1);
  assert.deepEqual(JSON.parse(raw).map(s => s.id), [c.id, blank.id]);
});


test('invalid saved profiles are rejected before rendering or overwriting storage', () => {
  const profile = { first_name: 'Sample', last_name: 'Reader', age: 30, city: 'City', profession: 'Writer' };
  const entry = { id: 'one', seed: '', createdAt: 123, personas: [profile] };
  raw = JSON.stringify([entry]);
  assert.deepEqual(readPopulations(), [entry]);
  for (const invalid of [null, {}, { ...profile, values: 'wrong' }, { ...profile, bio: {} }]) {
    assert.equal(isPersonaList([invalid]), false);
    raw = JSON.stringify([{ ...entry, personas: [invalid] }]);
    assert.throws(() => readPopulations(), /Invalid saved populations/);
  }
  for (const invalid of [null, {}, { ...entry, seed: 1 }]) {
    raw = JSON.stringify([invalid]);
    assert.throws(() => readPopulations(), /Invalid saved populations/);
  }
  assert.equal(writes, 0);
});

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const DIST = path.join(__dirname, 'dist');
const entryCode = fs.readFileSync(path.join(DIST, 'entry.js'), 'utf8');
const predefineCode = fs.readFileSync(path.join(DIST, 'lib', 'predefine.js'), 'utf8');

// Mock Tavo environment
const varStore = { global: {}, chat: {} };
const events = new Map();
const messages = [
  { id: 10, index: 0, role: 'assistant', isUser: false, name: 'Elara', content: 'Hello {{user}}!', hidden: false, swipes: ['Hello {{user}}!'], swipeId: 0 },
  { id: 11, index: 1, role: 'user', isUser: true, name: 'Ding', content: 'Hi Elara', hidden: false, swipes: ['Hi Elara'], swipeId: 0 },
];
const toasts = [];
let composerText = '';

const mockTavo = {
  plugin: {
    pluginId: 'io.github.tavo-jsr.runner',
    config: { get: () => null, all: () => ({}) },
    on: (t, fn) => {
      if (!events.has(t)) events.set(t, []);
      events.get(t).push(fn);
      return () => { const a = events.get(t); const i = a.indexOf(fn); if (i >= 0) a.splice(i, 1); };
    },
    emit: (t, d) => { (events.get(t) || []).forEach((fn) => fn(d)); },
    onSidebarAction: () => {},
    onInputAction: () => {},
  },
  chat: {
    current: async () => ({ id: 1, characters: [1], persona: 1, preset: 1, lorebooks: [1] }),
    update: async () => ({}),
  },
  message: {
    find: async () => messages.map((m, i) => ({ ...m, index: i })),
    count: async () => messages.length,
    get: async (q) => messages[q.index] || messages.find((m) => m.id === q),
    append: async (p) => { const m = { id: 100 + messages.length, index: messages.length, ...p, isUser: p.role === 'user', swipes: [p.content], swipeId: 0 }; messages.push(m); return m; },
    update: async (id, patch) => { const m = messages.find((x) => x.id === id || x.index === (id && id.index)); if (m) Object.assign(m, patch); return m; },
    delete: async (id) => { const i = messages.findIndex((x) => x.id === id); if (i >= 0) messages.splice(i, 1); },
    variant: { list: async () => [], select: async () => {} },
  },
  character: { all: async () => [{ id: 1, name: 'Elara', first_mes: 'Hello!', description: 'Forest elf' }], create: async (x) => ({ id: 2, ...x }), update: async (x) => x, delete: async () => true },
  persona: { all: async () => [{ id: 1, name: 'Ding', description: 'Traveler' }], create: async (x) => x, update: async (x) => x, delete: async () => true },
  preset: { all: async () => [{ id: 1, name: 'Default', settings: { temperature: 0.8 }, prompts: [] }], create: async (x) => x, update: async (x) => x, delete: async () => true },
  lorebook: {
    all: async () => [{ id: 1, name: 'ForestLore', entries: [{ uid: 1, name: 'Moss', keywords: ['moss'], content: 'Old ditch', enabled: true, strategy: 'keyword' }] }],
    get: async () => ({ id: 1, name: 'ForestLore', entries: [{ uid: 1, name: 'Moss', keywords: ['moss'], content: 'Old ditch', enabled: true, strategy: 'keyword' }] }),
    create: async (x) => x, update: async (x) => x, delete: async () => true,
  },
  regex: { all: async () => [{ id: 1, name: 'Group1', entries: [{ id: 'r1', name: 'NamedTag', enabled: true, findRegex: '/<(?<tag>w)>(.*?)<\\/\\k<tag>>/g', replaceString: '[$<tag>:$2]', placements: ['char'], timing: 'display' }] }], update: async () => {} },
  variable: {
    get: async (k, s) => varStore[s || 'chat'][k],
    set: async (k, v, s) => { varStore[s || 'chat'][k] = v; return v; },
    list: async (s) => varStore[s || 'chat'],
  },
  input: {
    get: async () => composerText,
    set: async (t) => { composerText = t; },
    append: async (t) => { composerText += t; },
    send: async () => { toasts.push('SENT:' + composerText); },
  },
  text: { generate: async (p) => `GEN:${p.slice(0, 30)}` },
  utils: { toast: (m) => toasts.push(String(m)) },
  file: { save: async () => 'files/global/a', load: async () => 'ok', delete: async () => true },
  app: { version: async () => '1.17' },
};

const listeners = {};
const mockWindow = {
  addEventListener: (t, fn) => { (listeners[t] = listeners[t] || []).push(fn); },
  removeEventListener: () => {},
  matchMedia: () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }),
  localStorage: { _m: {}, getItem(k) { return this._m[k] || null; }, setItem(k, v) { this._m[k] = v; } },
  requestAnimationFrame: (fn) => setTimeout(fn, 0),
  confirm: () => true,
  prompt: () => 'typed',
  innerHeight: 900,
  Audio: function () { this.pause = () => {}; this.play = async () => {}; this.addEventListener = () => {}; },
};
const mockDoc = {
  readyState: 'complete',
  body: { appendChild: () => {}, children: [], getBoundingClientRect: () => ({ top: 0, height: 100 }), querySelectorAll: () => [] },
  documentElement: { dataset: {}, style: { setProperty: () => {} } },
  head: { appendChild: () => {} },
  getElementById: () => null,
  querySelector: () => null,
  querySelectorAll: () => [],
  createElement: () => ({ setAttribute: () => {}, getAttribute: () => null, hasAttribute: () => false, style: { setProperty: () => {} }, dataset: {}, addEventListener: () => {}, appendChild: () => {}, remove: () => {}, contentDocument: null }),
  addEventListener: () => {},
};

const ctx = vm.createContext({
  window: mockWindow,
  document: mockDoc,
  tavo: mockTavo,
  console,
  setTimeout,
  clearTimeout,
  setInterval: () => 0,
  navigator: { onLine: true },
  getComputedStyle: () => ({ backgroundColor: 'rgba(255,255,255,1)' }),
  MutationObserver: function () { this.observe = () => {}; this.disconnect = () => {}; },
  ResizeObserver: function () { this.observe = () => {}; this.disconnect = () => {}; },
  Audio: mockWindow.Audio,
});

(async () => {
  vm.runInContext(entryCode, ctx);
  await new Promise((r) => setTimeout(r, 80));

  const host = mockWindow.__tavoJSR_v1;
  assert(host, 'window.__tavoJSR_v1 should exist');
  const TH = host.createTavernHelper({ owner: 'test', iframeName: 'TH-message--1--0', messageId: 1, isMessageIframe: true });

  // 1. Check API surface parity against upstream jsr_repo/src/function/index.ts if present
  const idxPath = path.join(__dirname, '..', 'jsr_repo', 'src', 'function', 'index.ts');
  if (fs.existsSync(idxPath)) {
    const idxTs = fs.readFileSync(idxPath, 'utf8');
    const block = idxTs.slice(idxTs.indexOf('return {'), idxTs.indexOf('};\n}'));
    const missing = [];
    for (const m of block.matchAll(/^\s{4}([a-zA-Z_][\w]*)[,:]?/gm)) {
      const key = m[1];
      if (key === '_bind' || key === '_th_impl' || key === 'eventOn') continue;
      if (!(key in TH)) missing.push(key);
    }
    console.log('Missing top-level TavernHelper keys:', missing);
    assert.strictEqual(missing.length, 0, 'All TavernHelper keys should exist: ' + missing.join(','));
  } else {
    console.log('Upstream jsr_repo not present locally; skipping diff parity check.');
  }

  // 2. Variables tests
  const norm = (x) => JSON.parse(JSON.stringify(x));
  TH.replaceVariables({ hp: 100, arr: [1, 2], nested: { a: 1, b: 2 } }, { type: 'chat' });
  TH.insertOrAssignVariables({ arr: [3], nested: { b: 9 } }, { type: 'chat' });
  assert.deepStrictEqual(norm(TH.getVariables({ type: 'chat' })), { hp: 100, arr: [3], nested: { a: 1, b: 9 } });
  const delRes = TH.deleteVariable('nested.a', { type: 'chat' });
  assert.strictEqual(delRes.delete_occurred, true);
  assert.deepStrictEqual(norm(delRes.variables.nested), { b: 9 });

  TH.replaceVariables({ gflag: 'yes' }, { type: 'global' });
  TH.replaceVariables({ mflag: 42 }, { type: 'message', message_id: 0 });
  const all = TH.getAllVariables();
  assert.strictEqual(all.gflag, 'yes');
  assert.strictEqual(all.hp, 100);
  assert.strictEqual(all.mflag, 42);

  // 3. Events order test
  const order = [];
  const fn1 = () => order.push(1);
  const fn2 = () => order.push(2);
  const fn3 = () => order.push(3);
  TH.eventOn('test_evt', fn1);
  TH.eventMakeLast('test_evt', fn2);
  TH.eventMakeFirst('test_evt', fn3);
  await TH.eventEmit('test_evt');
  assert.deepStrictEqual(order, [3, 1, 2]);
  TH.eventClearAll();

  // 4. Messages
  assert.strictEqual(TH.getLastMessageId(), 1);
  const msgs = TH.getChatMessages('0--1');
  assert.strictEqual(msgs.length, 2);
  assert.strictEqual(msgs[0].role, 'assistant');

  // 5. Entities
  assert.strictEqual(TH.getCurrentCharacterName(), 'Elara');
  assert.strictEqual(TH.getCurrentPersonaName(), 'Ding');
  assert.strictEqual(TH.getLoadedPresetName(), 'Default');
  assert.deepStrictEqual(norm(TH.getWorldbookNames()), ['ForestLore']);
  const wbEntries = await TH.getWorldbook('ForestLore');
  assert.strictEqual(wbEntries[0].content, 'Old ditch');

  // 6. Tavern Regex named capture ($<tag>)!
  const regOut = TH.formatAsTavernRegexedString('before <w>ok</w> after', 'ai_output', 'display', { depth: 0 });
  assert.strictEqual(regOut, 'before [w:ok] after');

  // 7. Macros & MacroLike
  assert.strictEqual(TH.substitudeMacros('Hi {{user}} & {{char}} hp={{getvar::hp}}'), 'Hi Ding & Elara hp=100');
  assert.strictEqual(TH.formatAsTavernRegexedString('{{get_chat_variable::hp}}', 'ai_output', 'display'), '100');

  // 8. STScript Slash pipeline
  const slashOut = await TH.triggerSlash('/setvar key=score 7 | /addvar key=score 5 | /trim | /echo score={{pipe}}');
  assert.strictEqual(slashOut, 'score=12');
  assert.strictEqual(TH.getVariables({ type: 'chat' }).score, 12);

  // 9. Test predefine.js inside simulated iframe
  const iframeWin = {
    name: 'TH-message--1--0',
    __TH_BOOT_CTX: { iframeName: 'TH-message--1--0', frameId: 'f1', messageId: 1, isMessageIframe: true },
    addEventListener: () => {},
    Event: function (t) { this.type = t; },
    console,
    setTimeout,
    setInterval: () => 0,
  };
  iframeWin.parent = { __tavoJSR_v1: host };
  iframeWin.top = { __tavoJSR_v1: host, innerHeight: 900, localStorage: mockWindow.localStorage };
  iframeWin.window = iframeWin;
  const iframeCtx = vm.createContext({
    window: iframeWin,
    document: { readyState: 'loading', documentElement: { dataset: {}, style: { setProperty: () => {} } }, addEventListener: () => {}, getElementById: () => null, querySelector: () => null },
    console, setTimeout, setInterval: () => 0,
  });
  vm.runInContext(predefineCode, iframeCtx);
  assert(iframeWin.TavernHelper && typeof iframeWin.getVariables === 'function', 'predefine should spread TavernHelper onto window');
  assert.strictEqual(iframeWin.z.object({ a: iframeWin.z.number() }).parse({ a: 3 }).a, 3, 'Zod shim should validate');
  assert.strictEqual(iframeWin.EjsTemplate.evalTemplate('hi <%= name %>', { name: 'cat' }), 'hi cat');
  // Test safe FakeHTMLTextAreaElement setter (used by Meowssiah R6 handleSelect!)
  const ta = iframeWin.parent.document.getElementById('send_textarea');
  Object.getOwnPropertyDescriptor(iframeWin.parent.HTMLTextAreaElement.prototype, 'value').set.call(ta, 'meow');
  assert.strictEqual(ta.value, 'meow');

  host.dispose();
  console.log('ALL UNIT TESTS PASSED!');
})().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});

'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const clientSource = fs.readFileSync(path.join(root, 'client.js'), 'utf8');
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

function assertCloseArray(actual, expected, epsilon = 0.01) {
  assert.equal(actual.length, expected.length, `length ${actual.length} != ${expected.length}`);
  for (let i = 0; i < expected.length; i++) {
    assert.ok(Math.abs(actual[i] - expected[i]) <= epsilon, `index ${i}: ${actual[i]} != ${expected[i]}`);
  }
}

function statusValue(value = {}) {
  return {
    running: value.running,
    pendingInteraction: value.pendingInteraction,
    completionUnread: value.completionUnread === true,
    completionFailed: value.completionFailed === true,
  };
}

function makeStatus(initial) {
  const snapshot = new Map();
  for (const [id, value] of Object.entries(initial || {})) snapshot.set(id, statusValue(value));
  return snapshot;
}

class Harness {
  constructor(options = {}) {
    this.options = options;
    this.focused = options.focused === true;
    this.visibility = options.visibility || 'visible';
    this.language = options.language || 'zh';
    this.rows = options.rows || {
      s1: { title: options.sessionTitle || '修复登录问题' },
    };
    this.subscribers = new Set();
    this.statusSnapshot = makeStatus(options.initial);
    this.windowListeners = new Map();
    this.warmups = [];
    this.dicts = {};
    this.effects = [];
    this.registrations = [];
    this.injectOwners = [];
    this.notifications = [];
    this.audioInstances = [];
    this.focusCalls = 0;
    this.permissionRequests = 0;
    this.openedSessions = [];
    this.fetchCalls = [];
    this.localeSubscribers = new Set();
    this.archivedSessionIds = options.archivedSessionIds || [];
    this.workspaceSubscribers = new Set();
    this.sessionListSubscribers = new Set();

    const harness = this;
    this.status = {
      getSnapshot() {
        return harness.statusSnapshot;
      },
      subscribe(listener) {
        harness.subscribers.add(listener);
        return () => { harness.subscribers.delete(listener); };
      },
    };

    this.React = {
      createElement(type, props, ...children) {
        return { type, props: props || {}, children };
      },
      useState(initial) {
        return [initial, () => {}];
      },
    };

    const audioMode = options.audio || 'running';
    class FakeAudioContext {
      constructor() {
        this.state = 'suspended';
        this.currentTime = 0;
        this.destination = {};
        this.notes = [];
        this.gainRamps = [];
        this.closed = false;
        this.resumeCalls = 0;
        harness.audioInstances.push(this);
      }
      resume() {
        this.resumeCalls += 1;
        if (audioMode === 'blocked') return new Promise(() => {});
        this.state = 'running';
        return Promise.resolve();
      }
      createOscillator() {
        const note = {
          frequency: undefined,
          frequencyEnd: undefined,
          type: undefined,
          startedAt: undefined,
          stoppedAt: undefined,
        };
        this.notes.push(note);
        return {
          get type() { return note.type; },
          set type(value) { note.type = value; },
          frequency: {
            setValueAtTime(value) { note.frequency = value; },
            exponentialRampToValueAtTime(value) { note.frequencyEnd = value; },
          },
          connect(destination) { return destination; },
          start(time) { note.startedAt = time; },
          stop(time) { note.stoppedAt = time; },
        };
      }
      createGain() {
        const audio = this;
        return {
          gain: {
            setValueAtTime() {},
            exponentialRampToValueAtTime(value) { audio.gainRamps.push(value); },
          },
          connect(destination) { return destination; },
        };
      }
      close() {
        this.closed = true;
        return Promise.resolve();
      }
    }

    class FakeNotification {
      static permission = options.permission || 'granted';
      static async requestPermission() {
        harness.permissionRequests += 1;
        if (FakeNotification.permission === 'granted') return 'granted';
        FakeNotification.permission = 'granted';
        return 'granted';
      }
      constructor(title, notificationOptions) {
        this.title = title;
        this.options = notificationOptions;
        this.closed = false;
        this.onclick = null;
        this.onclose = null;
        this.onerror = null;
        harness.notifications.push(this);
      }
      close() {
        this.closed = true;
        if (typeof this.onclose === 'function') this.onclose();
      }
    }

    const fakeWindow = {
      focus() { harness.focusCalls += 1; },
      fetch(url, init) {
        harness.fetchCalls.push({ url, init });
        if (options.fetch === 'fail') return Promise.resolve({ ok: false, status: 404 });
        return Promise.resolve({ ok: true, status: 200, json: async () => ({ ok: true }) });
      },
      addEventListener(type, listener) {
        if (!harness.windowListeners.has(type)) harness.windowListeners.set(type, new Set());
        harness.windowListeners.get(type).add(listener);
      },
      removeEventListener(type, listener) {
        const listeners = harness.windowListeners.get(type);
        if (listeners) listeners.delete(listener);
      },
      setTimeout(callback, ms) {
        if (ms === 1000) {
          const token = { kind: 'warmup', callback, ran: false, cleared: false };
          harness.warmups.push(token);
          return token;
        }
        return setTimeout(callback, ms);
      },
      clearTimeout(handle) {
        if (handle && handle.kind === 'warmup') {
          handle.cleared = true;
          return;
        }
        clearTimeout(handle);
      },
    };
    fakeWindow.AudioContext = audioMode === 'missing' ? undefined : FakeAudioContext;
    fakeWindow.Notification = FakeNotification;
    this.fakeWindow = fakeWindow;
    this.FakeNotification = FakeNotification;

    this.fakeDocument = {
      get visibilityState() { return harness.visibility; },
      hasFocus() { return harness.focused; },
    };

    let moduleDef;
    fakeWindow.__ModuleLoader__ = {
      load(definition) { moduleDef = definition; },
    };
    const sandbox = {
      window: fakeWindow,
      document: this.fakeDocument,
      console,
    };
    vm.createContext(sandbox);
    vm.runInContext(clientSource, sandbox, { filename: 'client.js' });
    this.moduleDef = moduleDef;
    this.plugin = moduleDef.factory((name) => {
      if (name === 'react') return harness.React;
      throw new Error(`Unexpected client module: ${name}`);
    });

    const locale = {
      register(ns, dicts) {
        harness.dicts[ns] = dicts;
        return () => {};
      },
      bind(ns) {
        return (key) => {
          const dictionaries = harness.dicts[ns] || {};
          const dictionary = dictionaries[harness.language] || dictionaries.en || {};
          return dictionary[key] === undefined ? key : dictionary[key];
        };
      },
      subscribe(listener) {
        harness.localeSubscribers.add(listener);
        return () => { harness.localeSubscribers.delete(listener); };
      },
    };
    const ctx = {
      effect(callback, label) {
        const cleanup = callback();
        harness.effects.push({ label, cleanup });
        return () => {
          if (typeof cleanup === 'function') cleanup();
        };
      },
      locale,
      uiSession: { sessionStatus: harness.status },
      sessions: {
        list: {
          getSnapshot() {
            return { byId: harness.rows };
          },
          subscribe(listener) {
            harness.sessionListSubscribers.add(listener);
            return () => { harness.sessionListSubscribers.delete(listener); };
          },
        },
      },
      slots: {
        inject(owner, callback) {
          harness.injectOwners.push(owner);
          return callback();
        },
        register(rowOptions, component) {
          harness.registrations.push({ options: rowOptions, component });
          return () => {};
        },
      },
      get(name) {
        if (name === 'uiWorkspace') {
          return { openSession(id) { harness.openedSessions.push(id); } };
        }
        if (name === 'workspaces') return harness.workspaces;
        return undefined;
      },
    };
    this.workspaces = {
      list: {
        getSnapshot() {
          return { archivedSessionIds: harness.archivedSessionIds };
        },
        subscribe(listener) {
          harness.workspaceSubscribers.add(listener);
          return () => { harness.workspaceSubscribers.delete(listener); };
        },
      },
    };
    this.ctx = ctx;
    this.plugin.apply(ctx);
    this.row = this.registrations.find(entry => entry.options.name === 'settings.general.group.notifications.item');
    this.sendTest = this.row ? this.row.options.inject().sendTest : undefined;
  }

  runWarmup() {
    for (const token of this.warmups) {
      if (!token.ran && !token.cleared) {
        token.ran = true;
        token.callback();
      }
    }
  }

  publish(entries) {
    this.statusSnapshot = makeStatus(entries);
    for (const listener of [...this.subscribers]) listener();
  }

  noteCount() {
    return this.audioInstances.reduce((count, audio) => count + audio.notes.length, 0);
  }

  gainPeaks() {
    return this.audioInstances.flatMap(audio => audio.gainRamps).filter(value => value > 0.001);
  }

  notes() {
    return this.audioInstances.flatMap(audio => audio.notes);
  }

  mainNotes() {
    return this.notes().filter(note => note.type === 'triangle');
  }

  harmonicNotes() {
    return this.notes().filter(note => note.type === 'sine');
  }

  badgeCalls() {
    return this.fetchCalls.filter(call => call.url === '/task-alerts/badge');
  }

  lastBadgePayload() {
    const calls = this.badgeCalls();
    if (calls.length === 0) return undefined;
    return JSON.parse(calls[calls.length - 1].init.body);
  }

  listenerCount() {
    let count = 0;
    for (const listeners of this.windowListeners.values()) count += listeners.size;
    return count;
  }

  teardown() {
    const effects = this.effects.splice(0);
    for (const effect of effects) {
      if (typeof effect.cleanup === 'function') effect.cleanup();
    }
  }
}

function collectText(node) {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (node === null || node === undefined || typeof node !== 'object') return '';
  const children = Array.isArray(node.children) ? node.children : [];
  return [collectText(node.props && node.props.children), ...children.map(collectText)]
    .filter(Boolean)
    .join(' ');
}

const tests = [];
function test(name, run) {
  tests.push({ name, run });
}

test('manifest and display resources are complete', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  assert.equal(pkg.name, '@local/task-alerts');
  assert.equal(pkg.private, true);
  assert.equal(pkg.engines.dsh, '^0.4.0-rc.2');
  assert.equal(pkg.dsh.bundle.patch, './cordis.patch.yml');
  assert.equal(pkg.dsh.client.platform, 'web');
  assert.equal(pkg.dsh.client.immediately, true);
  for (const file of [
    'index.js', 'client.js', 'taskbar-badge.ps1', 'cordis.patch.yml', 'icon.svg', 'README.md',
    'locale/en.json', 'locale/zh.json',
  ]) {
    assert.equal(fs.existsSync(path.join(root, file)), true, `${file} should exist`);
  }
  assert.ok(pkg.files.includes('taskbar-badge.ps1'), 'the helper script must be packaged');
  const icon = fs.readFileSync(path.join(root, 'icon.svg'), 'utf8');
  assert.ok(Buffer.byteLength(icon) < 256 * 1024, 'icon must stay below the 256 KiB limit');
  assert.match(icon, /^<svg[^>]*width="36"[^>]*height="36"[^>]*viewBox="0 0 36 36"/);
  assert.doesNotMatch(icon, /<(?:script|style|text|foreignObject|image)\b/i);
  for (const language of ['en', 'zh']) {
    const locale = JSON.parse(fs.readFileSync(path.join(root, 'locale', `${language}.json`), 'utf8'));
    assert.equal(typeof locale.meta.title, 'string');
    assert.ok(locale.meta.title.length > 0);
    assert.equal(typeof locale.meta.description, 'string');
    assert.ok(locale.meta.description.length > 0);
    assert.equal(locale.meta.detail, undefined);
  }
});

test('host badge payload validation accepts counts and rejects malformed values', async () => {
  const { normalizeBadgePayload } = await import(pathToFileURL(path.join(root, 'index.js')).href);
  assert.deepEqual(normalizeBadgePayload({ count: 3, description: '3 个会话需要处理' }), { count: 3, description: '3 个会话需要处理' });
  assert.deepEqual(normalizeBadgePayload({ count: 0 }), { count: 0, description: '' });
  assert.equal(normalizeBadgePayload({ count: -1 }), null);
  assert.equal(normalizeBadgePayload({ count: 1.5 }), null);
  assert.equal(normalizeBadgePayload({ count: '3' }), null);
  assert.equal(normalizeBadgePayload({ count: 10000 }), null);
  assert.equal(normalizeBadgePayload(null), null);
  assert.equal(normalizeBadgePayload([]), null);
  const long = normalizeBadgePayload({ count: 2, description: 'a\u0000b'.repeat(100) });
  assert.equal(long.description.length, 120);
  assert.ok(!long.description.includes('\u0000'));
});

test('client module injects the required services and registers a localized test row', () => {
  const harness = new Harness();
  try {
    assert.equal(harness.moduleDef.id, '@local/task-alerts');
    assert.deepEqual(Array.from(harness.plugin.inject), [
      'uiSession', 'uiSession:sessionStatus', 'sessions', 'locale', 'slots',
    ]);
    assert.equal(harness.registrations.length, 1);
    assert.equal(harness.registrations[0].options.name, 'settings.general.group.notifications.item');
    assert.equal(harness.registrations[0].options.id, 'task-alerts');
    assert.equal(harness.registrations[0].options.locale, 'task-alerts');
    assert.deepEqual(Array.from(harness.injectOwners), ['settings.general.group.notifications.item']);
    assert.equal(typeof harness.sendTest, 'function');
    const t = key => harness.ctx.locale.bind('task-alerts')(key);
    const tree = harness.row.component({ t, sendTest: harness.sendTest });
    const text = collectText(tree);
    assert.match(text, /桌面任务提醒/);
    assert.match(text, /发送测试提醒/);
    assert.match(text, /任务结束、失败或等待你批准/);
    const button = tree.children.find(child => child.type === 'button');
    assert.equal(button.type, 'button');
    assert.equal(button.props.type, 'button');
    assert.equal(typeof button.props.onClick, 'function');
    assert.equal(button.props.disabled, false);
  } finally {
    harness.teardown();
  }
});

test('startup baseline does not alert for existing pending work or unread completions', async () => {
  const harness = new Harness({
    initial: {
      s1: {
        running: true,
        pendingInteraction: { key: 'approval:1', kind: 'approval', sessionId: 's1' },
        completionUnread: true,
      },
    },
  });
  try {
    harness.runWarmup();
    harness.publish({
      s1: {
        running: true,
        pendingInteraction: { key: 'approval:1', kind: 'approval', sessionId: 's1' },
        completionUnread: true,
      },
    });
    await wait(50);
    assert.equal(harness.notifications.length, 0);
    assert.equal(harness.noteCount(), 0);
  } finally {
    harness.teardown();
  }
});

test('a background completion alerts once, chimes, and opens the session on click', async () => {
  const harness = new Harness();
  try {
    harness.runWarmup();
    harness.publish({ s1: { running: true } });
    harness.publish({ s1: { running: false, completionUnread: true } });
    await wait(450);
    assert.equal(harness.notifications.length, 1);
    assert.equal(harness.noteCount(), 8);
    assertCloseArray(harness.mainNotes().map(note => note.frequencyEnd), [783.99, 1046.5, 1318.51, 1567.98]);
    assertCloseArray(harness.harmonicNotes().map(note => note.frequencyEnd), [1567.98, 2093, 2637.02, 3135.96]);
    const notification = harness.notifications[0];
    assert.equal(notification.title, '任务已结束');
    assert.match(notification.options.body, /会话：修复登录问题/);
    assert.match(notification.options.body, /任务已经结束/);
    assert.equal(notification.options.silent, true);
    assert.equal(notification.options.renotify, true);
    assert.equal(notification.options.tag, 'dsh-task-alerts:s1:completion');

    harness.publish({ s1: { running: false, completionUnread: true } });
    await wait(60);
    assert.equal(harness.notifications.length, 1);

    notification.onclick({ preventDefault() {} });
    assert.equal(notification.closed, true);
    assert.equal(harness.focusCalls, 1);
    assert.deepEqual(harness.openedSessions, ['s1']);
  } finally {
    harness.teardown();
  }
});

test('a foreground completion is silent', async () => {
  const harness = new Harness({ focused: true });
  try {
    harness.runWarmup();
    harness.publish({ s1: { running: true } });
    harness.publish({ s1: { running: false, completionUnread: true } });
    await wait(450);
    assert.equal(harness.notifications.length, 0);
    assert.equal(harness.noteCount(), 0);
  } finally {
    harness.teardown();
  }
});

test('a failed background task gets its own title and lower chime', async () => {
  const harness = new Harness();
  try {
    harness.runWarmup();
    harness.publish({ s1: { running: true } });
    harness.publish({ s1: { running: false, completionUnread: true, completionFailed: true } });
    await wait(450);
    assert.equal(harness.notifications.length, 1);
    const notification = harness.notifications[0];
    assert.equal(notification.title, '任务执行失败');
    assert.match(notification.options.body, /任务以错误结束/);
    assert.equal(harness.noteCount(), 6);
    assertCloseArray(harness.mainNotes().map(note => note.frequencyEnd), [659.25, 523.25, 392]);
    assertCloseArray(harness.harmonicNotes().map(note => note.frequencyEnd), [1318.5, 1046.5, 784]);
    assert.equal(notification.options.silent, true);
    assert.equal(notification.options.tag, 'dsh-task-alerts:s1:failure');
  } finally {
    harness.teardown();
  }
});

test('chime melodies have rising or falling pitch, varied peaks, and an octave harmonic', async () => {
  const completion = new Harness();
  try {
    completion.runWarmup();
    completion.publish({ s1: { running: true } });
    completion.publish({ s1: { running: false, completionUnread: true } });
    await wait(450);
    assertCloseArray(completion.mainNotes().map(note => note.frequencyEnd), [783.99, 1046.5, 1318.51, 1567.98]);
    assert.deepEqual(completion.gainPeaks().filter(value => value > 0.2), [0.28, 0.34, 0.4, 0.46]);
    assert.equal(completion.gainPeaks().length, 8);
    assert.ok(completion.mainNotes()[0].frequency < completion.mainNotes()[0].frequencyEnd, 'notes should glide upward');
  } finally {
    completion.teardown();
  }

  const failure = new Harness();
  try {
    failure.runWarmup();
    failure.publish({ s1: { running: true } });
    failure.publish({ s1: { running: false, completionUnread: true, completionFailed: true } });
    await wait(450);
    assertCloseArray(failure.mainNotes().map(note => note.frequencyEnd), [659.25, 523.25, 392]);
    assert.deepEqual(failure.gainPeaks().filter(value => value > 0.2), [0.38, 0.34, 0.44]);
    assert.equal(failure.gainPeaks().length, 6);
  } finally {
    failure.teardown();
  }

  const attention = new Harness({ focused: true });
  try {
    const result = await attention.sendTest();
    assert.equal(result.sound, true);
    assertCloseArray(attention.mainNotes().map(note => note.frequencyEnd), [880, 1108.73, 1318.51]);
    assert.deepEqual(attention.gainPeaks().filter(value => value > 0.2), [0.32, 0.38, 0.46]);
    assert.equal(attention.gainPeaks().length, 6);
  } finally {
    attention.teardown();
  }
});

test('the taskbar badge counts pending and unread sessions and clears when handled', async () => {
  const harness = new Harness({
    rows: {
      s1: { title: '待审批' },
      s2: { title: '未读完成' },
      s3: { title: '运行中' },
      s4: { title: '待回答' },
    },
  });
  try {
    harness.runWarmup();
    await wait(250);
    harness.fetchCalls.length = 0;
    harness.publish({
      s1: { running: true, pendingInteraction: { key: 'approval:1', kind: 'approval', sessionId: 's1' } },
      s2: { running: false, completionUnread: true },
      s3: { running: true },
      s4: {
        running: true,
        pendingInteraction: { key: 'question:2', kind: 'question', sessionId: 's4' },
        completionUnread: true,
      },
    });
    await wait(300);
    assert.deepEqual(harness.lastBadgePayload(), { count: 3, description: '3 个会话需要处理' });
    assert.equal(harness.badgeCalls().length, 1);

    harness.publish({
      s1: { running: true },
      s2: { running: false },
      s3: { running: true },
      s4: { running: true },
    });
    await wait(300);
    assert.deepEqual(harness.lastBadgePayload(), { count: 0, description: '' });
    assert.equal(harness.badgeCalls().length, 2);
  } finally {
    harness.teardown();
  }
});

test('the taskbar badge ignores archived, subagent, side, blank, and unknown sessions', async () => {
  const harness = new Harness({
    rows: {
      visible: { title: '可见' },
      archived: { title: '已归档' },
      subagent: { title: '子代理', origin: 'subagent' },
      side: { title: '旁支', origin: 'side' },
      blank: { title: '空白', blank: true },
      rewind: { title: '回退', origin: 'rewind' },
    },
    archivedSessionIds: ['archived'],
  });
  try {
    harness.runWarmup();
    await wait(250);
    harness.fetchCalls.length = 0;
    harness.publish({
      visible: { running: false, completionUnread: true },
      archived: { running: false, completionUnread: true },
      subagent: { running: true, pendingInteraction: { key: 'a', kind: 'approval', sessionId: 'subagent' } },
      side: { running: false, completionUnread: true },
      blank: { running: false, completionUnread: true },
      rewind: { running: false, completionUnread: true },
      missing: { running: false, completionUnread: true },
    });
    await wait(300);
    assert.deepEqual(harness.lastBadgePayload(), { count: 2, description: '2 个会话需要处理' });

    harness.archivedSessionIds = ['archived', 'rewind'];
    for (const listener of [...harness.workspaceSubscribers]) listener();
    await wait(300);
    assert.deepEqual(harness.lastBadgePayload(), { count: 1, description: '1 个会话需要处理' });
  } finally {
    harness.teardown();
  }
});

test('pending approvals, questions, plan reviews, and unknown requests each alert once', async () => {
  const harness = new Harness();
  try {
    harness.runWarmup();
    harness.publish({ s1: { running: true, pendingInteraction: { key: 'approval:1', kind: 'approval', sessionId: 's1' } } });
    await wait(40);
    assert.equal(harness.notifications.length, 1);
    assert.equal(harness.notifications[0].title, '需要你批准操作');
    assert.match(harness.notifications[0].options.body, /会话：修复登录问题/);
    assert.equal(harness.notifications[0].options.tag, 'dsh-task-alerts:s1:pending:approval');
    assert.equal(harness.noteCount(), 6);

    harness.publish({ s1: { running: true, pendingInteraction: { key: 'approval:1', kind: 'approval', sessionId: 's1' } } });
    await wait(40);
    assert.equal(harness.notifications.length, 1, 'the same pending key must not alert twice');

    harness.publish({ s1: { running: true, pendingInteraction: { key: 'question:2', kind: 'question', sessionId: 's1' } } });
    await wait(40);
    assert.equal(harness.notifications.length, 2);
    assert.equal(harness.notifications[1].title, '需要你回答问题');
    assert.equal(harness.notifications[1].options.tag, 'dsh-task-alerts:s1:pending:question');

    harness.publish({ s1: { running: true, pendingInteraction: { key: 'plan:3', kind: 'plan-review', sessionId: 's1' } } });
    await wait(40);
    assert.equal(harness.notifications.length, 3);
    assert.equal(harness.notifications[2].title, '计划等待审阅');

    harness.publish({ s1: { running: true, pendingInteraction: { key: 'custom:4', kind: 'custom', sessionId: 's1' } } });
    await wait(40);
    assert.equal(harness.notifications.length, 4);
    assert.equal(harness.notifications[3].title, '需要你处理');
  } finally {
    harness.teardown();
  }
});

test('a task that restarts inside the settle window does not produce a premature completion', async () => {
  const harness = new Harness();
  try {
    harness.runWarmup();
    harness.publish({ s1: { running: true } });
    harness.publish({ s1: { running: false, completionUnread: true } });
    await wait(100);
    harness.publish({ s1: { running: true } });
    await wait(350);
    assert.equal(harness.notifications.length, 0);
    harness.publish({ s1: { running: false, completionUnread: true } });
    await wait(450);
    assert.equal(harness.notifications.length, 1);
    assert.equal(harness.notifications[0].title, '任务已结束');
  } finally {
    harness.teardown();
  }
});

test('the test button alerts even in the foreground and explains permission failure', async () => {
  const harness = new Harness({ focused: true, permission: 'default' });
  try {
    const result = await harness.sendTest();
    assert.deepEqual({ ...result }, { shown: true, sound: true });
    assert.equal(harness.permissionRequests, 1);
    assert.equal(harness.notifications.length, 1);
    assert.equal(harness.notifications[0].title, '桌面提醒测试');
    assert.equal(harness.notifications[0].options.tag, 'dsh-task-alerts:test:test');
    assert.equal(harness.notifications[0].options.silent, true);
    assert.equal(harness.noteCount(), 6);
  } finally {
    harness.teardown();
  }
});

test('blocked audio falls back to the operating system notification sound', async () => {
  const harness = new Harness({ audio: 'blocked' });
  try {
    harness.runWarmup();
    harness.publish({ s1: { running: true } });
    harness.publish({ s1: { running: false, completionUnread: true } });
    await wait(650);
    assert.equal(harness.notifications.length, 1);
    assert.equal(harness.notifications[0].options.silent, false);
    assert.equal(harness.noteCount(), 0);
  } finally {
    harness.teardown();
  }
});

test('the test button reports a sent notification separately from blocked audio', async () => {
  const harness = new Harness({ audio: 'blocked' });
  try {
    const result = await harness.sendTest();
    assert.equal(result.shown, true);
    assert.equal(result.sound, false);
    assert.equal(harness.notifications.length, 1);
    assert.equal(harness.notifications[0].options.silent, false);
  } finally {
    harness.teardown();
  }
});

test('localized dictionaries have matching keys and the new sound feedback copy', () => {
  const harness = new Harness();
  try {
    const dictionaries = harness.dicts['task-alerts'];
    assert.ok(dictionaries);
    const english = Object.keys(dictionaries.en).sort();
    for (const language of ['zh', 'ja', 'es', 'fr', 'de', 'ru', 'pt']) {
      assert.deepEqual(Object.keys(dictionaries[language]).sort(), english, `${language} keys should match en`);
    }
    assert.equal(typeof dictionaries.zh.rowTestNoSound, 'string');
    assert.ok(dictionaries.zh.rowTestNoSound.length > 0);
    assert.equal(typeof dictionaries.en.rowTestNoSound, 'string');
    assert.ok(dictionaries.en.rowTestNoSound.length > 0);
  } finally {
    harness.teardown();
  }
});

test('automatic alerts never request permission on their own', async () => {
  const harness = new Harness({ permission: 'default' });
  try {
    harness.runWarmup();
    harness.publish({ s1: { running: true } });
    harness.publish({ s1: { running: false, completionUnread: true } });
    await wait(450);
    assert.equal(harness.permissionRequests, 0);
    assert.equal(harness.notifications.length, 0);
    assert.equal(harness.noteCount(), 8, 'the local chime still plays when system notifications are unavailable');
  } finally {
    harness.teardown();
  }
});

test('English copy is used when the application language is English', async () => {
  const harness = new Harness({ language: 'en', sessionTitle: 'Long refactor task' });
  try {
    harness.runWarmup();
    harness.publish({ s1: { running: true } });
    harness.publish({ s1: { running: false, completionUnread: true } });
    await wait(450);
    assert.equal(harness.notifications.length, 1);
    assert.equal(harness.notifications[0].title, 'Task finished');
    assert.match(harness.notifications[0].options.body, /Session: Long refactor task/);
    assert.match(harness.notifications[0].options.body, /The task has ended/);
    assert.deepEqual(harness.lastBadgePayload(), { count: 1, description: '1 task(s) need attention' });
  } finally {
    harness.teardown();
  }
});

test('long session titles are truncated and missing titles use a localized fallback', async () => {
  const longTitle = '这是一个非常长的会话标题，用来确认通知正文不会因为极端长度而撑破系统通知。'.repeat(3);
  const harness = new Harness({ rows: { s1: { title: longTitle }, s2: { title: '   ' } } });
  try {
    harness.runWarmup();
    harness.publish({ s1: { running: true }, s2: { running: true } });
    harness.publish({ s1: { running: false, completionUnread: true }, s2: { running: false, completionUnread: true } });
    await wait(450);
    assert.equal(harness.notifications.length, 2);
    const bodies = harness.notifications.map(notification => notification.options.body);
    assert.ok(bodies.some(body => body.includes('…')), 'the long title should be truncated');
    assert.ok(bodies.some(body => body.includes('未命名会话')), 'the blank title should use the fallback');
  } finally {
    harness.teardown();
  }
});

test('unloading removes listeners, closes resources, and stops future alerts', async () => {
  const harness = new Harness({ focused: true });
  try {
    harness.runWarmup();
    assert.ok(harness.listenerCount() > 0, 'unlock listeners should be installed while audio is locked');
    const result = await harness.sendTest();
    assert.equal(result.shown, true);
    assert.equal(harness.notifications.length, 1);
    const notification = harness.notifications[0];
    const audio = harness.audioInstances[0];
    assert.ok(audio);
    // Once audio is running, the unlock listeners remove themselves.
    assert.equal(harness.listenerCount(), 0);

    harness.teardown();
    assert.equal(notification.closed, true);
    assert.equal(audio.closed, true);
    assert.equal(harness.listenerCount(), 0);
    assert.equal(harness.subscribers.size, 0);
    assert.equal(harness.localeSubscribers.size, 0);

    harness.publish({ s1: { running: true } });
    harness.publish({ s1: { running: false, completionUnread: true } });
    await wait(450);
    assert.equal(harness.notifications.length, 1);
  } finally {
    harness.teardown();
  }
});

(async () => {
  let failed = 0;
  for (const { name, run } of tests) {
    try {
      await run();
      console.log(`PASS ${name}`);
    } catch (error) {
      failed += 1;
      console.error(`FAIL ${name}`);
      console.error(error && error.stack ? error.stack : error);
    }
  }
  console.log(`\n${tests.length - failed}/${tests.length} tests passed`);
  process.exitCode = failed === 0 ? 0 : 1;
})();

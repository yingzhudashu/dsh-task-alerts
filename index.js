/** Host half of task-alerts: receives the attention count and drives the Windows taskbar badge helper. */
import { spawn } from 'node:child_process';
import { existsSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const BADGE_ROUTE = '/task-alerts/badge';
const BADGE_FILE = join(tmpdir(), 'dsh-task-alerts-badge.json');
const BADGE_LOG = join(tmpdir(), 'dsh-task-alerts-badge.log');
const HELPER_SCRIPT = join(dirname(fileURLToPath(import.meta.url)), 'taskbar-badge.ps1');
const MAX_BADGE_COUNT = 9999;
const MAX_DESCRIPTION_LENGTH = 120;
const MAX_BODY_BYTES = 4096;

/** Validate the JSON payload sent by the Client before it reaches the helper. */
export function normalizeBadgePayload(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return null;
  const count = value.count;
  if (typeof count !== 'number' || !Number.isInteger(count) || count < 0 || count > MAX_BADGE_COUNT) return null;
  let description = typeof value.description === 'string' ? value.description : '';
  description = description.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, MAX_DESCRIPTION_LENGTH);
  return { count, description };
}

function powershellPath() {
  const root = process.env.SystemRoot || 'C:\\Windows';
  const candidate = join(root, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  return existsSync(candidate) ? candidate : 'powershell.exe';
}

function sendJson(res, status, value) {
  const payload = JSON.stringify(value);
  res.statusCode = status;
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.setHeader('cache-control', 'no-store');
  res.setHeader('content-length', Buffer.byteLength(payload));
  res.end(payload);
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let text = '';
    let settled = false;
    const fail = (error) => {
      if (settled) return;
      settled = true;
      reject(error);
    };
    req.setEncoding('utf8');
    req.on('data', (chunk) => {
      if (settled) return;
      text += chunk;
      if (text.length > MAX_BODY_BYTES) fail(new Error('body too large'));
    });
    req.on('end', () => {
      if (settled) return;
      settled = true;
      try {
        resolve(JSON.parse(text === '' ? '{}' : text));
      } catch (error) {
        reject(error);
      }
    });
    req.on('error', fail);
  });
}

/**
 * Start the Windows taskbar badge bridge. On non-Windows hosts the route still answers,
 * but reports that the native badge is unsupported.
 * @param ctx - Host plugin context.
 */
export function apply(ctx) {
  const supported = process.platform === 'win32' && existsSync(HELPER_SCRIPT);
  let disposed = false;
  let child;
  let currentCount = 0;
  let currentDescription = '';

  const writeState = (state) => {
    const temp = `${BADGE_FILE}.${process.pid}.tmp`;
    try {
      writeFileSync(temp, JSON.stringify(state), 'utf8');
      try {
        renameSync(temp, BADGE_FILE);
      } catch {
        writeFileSync(BADGE_FILE, JSON.stringify(state), 'utf8');
        rmSync(temp, { force: true });
      }
    } catch (error) {
      console.warn('[task-alerts] Could not write taskbar badge state:', error);
      try { rmSync(temp, { force: true }); } catch { /* best effort */ }
    }
  };

  const ensureHelper = () => {
    if (!supported || disposed) return;
    if (child !== undefined && child.exitCode === null) return;
    const spawned = spawn(powershellPath(), [
      '-NoProfile',
      '-NonInteractive',
      '-ExecutionPolicy',
      'Bypass',
      '-WindowStyle',
      'Hidden',
      '-File',
      HELPER_SCRIPT,
      '-BadgeFile',
      BADGE_FILE,
      '-LogFile',
      BADGE_LOG,
      '-ParentPid',
      String(process.pid),
    ], { windowsHide: true, stdio: 'ignore' });
    child = spawned;
    spawned.on('error', (error) => {
      console.warn('[task-alerts] Could not start taskbar badge helper:', error);
      if (child === spawned) child = undefined;
    });
    spawned.on('exit', () => {
      if (child === spawned) child = undefined;
    });
  };

  ctx.effect(() => {
    if (!supported) return;
    writeState({ count: 0, description: '', stop: false });
    ensureHelper();
    return () => {
      disposed = true;
      writeState({ count: 0, description: '', stop: true });
      const proc = child;
      child = undefined;
      if (proc !== undefined && proc.exitCode === null) {
        const killTimer = setTimeout(() => {
          try { proc.kill(); } catch { /* already gone */ }
        }, 900);
        if (typeof killTimer.unref === 'function') killTimer.unref();
        proc.once('exit', () => clearTimeout(killTimer));
      }
      const cleanupTimer = setTimeout(() => {
        try { rmSync(BADGE_FILE, { force: true }); } catch { /* best effort */ }
      }, 1600);
      if (typeof cleanupTimer.unref === 'function') cleanupTimer.unref();
    };
  }, 'task-alerts: taskbar badge helper');

  ctx.inject(['webServer'], (scope) => {
    scope.effect(() => scope.webServer.register({
      kind: 'exact',
      path: BADGE_ROUTE,
      auth: 'required',
      handler: async (req, res, peer) => {
        if (peer?.principal?.kind !== 'owner') {
          sendJson(res, 403, { ok: false, error: 'forbidden' });
          return;
        }
        if (req.method !== 'POST') {
          res.setHeader('allow', 'POST');
          sendJson(res, 405, { ok: false, error: 'method-not-allowed' });
          return;
        }
        let body;
        try {
          body = await readJson(req);
        } catch {
          sendJson(res, 400, { ok: false, error: 'invalid-json' });
          return;
        }
        const normalized = normalizeBadgePayload(body);
        if (normalized === null) {
          sendJson(res, 400, { ok: false, error: 'invalid-count' });
          return;
        }
        currentCount = normalized.count;
        currentDescription = normalized.description;
        if (supported) {
          writeState({ count: currentCount, description: currentDescription, stop: false });
          ensureHelper();
        }
        sendJson(res, 200, { ok: true, supported, count: currentCount });
      },
    }), 'task-alerts: badge route');
  });
}

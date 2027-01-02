window.__ModuleLoader__.load({
  id: '@local/task-alerts',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const NS = 'task-alerts';
    const WARMUP_MS = 1000;
    const COMPLETION_SETTLE_MS = 350;
    const AUDIO_RESUME_WAIT_MS = 180;
    const MAX_SESSION_TITLE = 80;
    const BADGE_ROUTE = '/task-alerts/badge';
    const BADGE_DEBOUNCE_MS = 100;
    const BADGE_RETRY_MS = 2000;

    const en = {
      untitled: 'Untitled session',
      sessionLabel: 'Session: ',
      completionTitle: 'Task finished',
      completionDetail: 'The task has ended. Click this notification to return and review the result.',
      failureTitle: 'Task failed',
      failureDetail: 'The task ended with an error. Click this notification to return and inspect it.',
      approvalTitle: 'Approval needed',
      approvalDetail: 'An operation is waiting for your approval. Click this notification to return and handle it.',
      questionTitle: 'Your answer is needed',
      questionDetail: 'A question is waiting for your answer. Click this notification to return and handle it.',
      planTitle: 'Plan ready for review',
      planDetail: 'A plan is waiting for your review. Click this notification to return and handle it.',
      pendingTitle: 'Action needed',
      pendingDetail: 'Something is waiting for you. Click this notification to return and handle it.',
      testTitle: 'Desktop alert test',
      testBody: 'If you can see this notification and hear the chime, desktop alerts are working.',
      rowTitle: 'Desktop task alerts',
      rowDescription: 'When DeepSeek Harness is in the background, show a notification and play a chime when a task ends, fails, or needs your approval or answer, and show the number of sessions needing attention on the taskbar.',
      rowTest: 'Send test alert',
      rowTesting: 'Sending…',
      rowTestSent: 'Test alert sent. Check the notification at the bottom right. If you do not hear a sound, check system volume and notification sound settings.',
      rowTestNoSound: 'Test notification sent, but the chime was blocked. Click once inside the window to enable sound, then try again; also check system volume and notification sound settings.',
      rowTestFailed: 'Could not send a system notification. Check your Windows notification settings, allow notifications for DeepSeek Harness, then try again.',
      badgeDescription: 'task(s) need attention',
    };

    const zh = {
      untitled: '未命名会话',
      sessionLabel: '会话：',
      completionTitle: '任务已结束',
      completionDetail: '任务已经结束，点击通知返回查看结果。',
      failureTitle: '任务执行失败',
      failureDetail: '任务以错误结束，点击通知返回查看详情。',
      approvalTitle: '需要你批准操作',
      approvalDetail: '有操作正在等待你的批准，点击通知返回处理。',
      questionTitle: '需要你回答问题',
      questionDetail: '有一个问题正在等待你的回答，点击通知返回处理。',
      planTitle: '计划等待审阅',
      planDetail: '有一份计划正在等待你的审阅，点击通知返回处理。',
      pendingTitle: '需要你处理',
      pendingDetail: '有事项正在等待你处理，点击通知返回。',
      testTitle: '桌面提醒测试',
      testBody: '如果你看到这条通知并听到了提示音，说明桌面提醒工作正常。',
      rowTitle: '桌面任务提醒',
      rowDescription: 'DSH 窗口不在前台时，在任务结束、失败或等待你批准、回答、审阅时发送系统通知并播放提示音，并在任务栏显示需要处理的会话数。',
      rowTest: '发送测试提醒',
      rowTesting: '发送中…',
      rowTestSent: '已发送测试提醒，请查看右下角通知。若没有听到声音，请检查系统音量和通知声音设置。',
      rowTestNoSound: '测试通知已发送，但提示音被浏览器阻止。请先在窗口内点击一次以启用声音，再重试；同时检查系统音量和通知声音设置。',
      rowTestFailed: '未能发送系统通知。请检查 Windows 通知设置，并确认已允许 DeepSeek Harness 发送通知后重试。',
      badgeDescription: '个会话需要处理',
    };

    // Each chime is a short melody with a bright triangle fundamental, an octave harmonic,
    // a quick upward pitch glide, and different peaks per note so the volume rises and falls.
    const CHIMES = {
      completion: {
        harmonic: 0.18,
        glide: 0.88,
        notes: [
          { freq: 783.99, at: 0, dur: 0.22, peak: 0.28, wave: 'triangle' },
          { freq: 1046.5, at: 0.12, dur: 0.24, peak: 0.34, wave: 'triangle' },
          { freq: 1318.51, at: 0.24, dur: 0.26, peak: 0.4, wave: 'triangle' },
          { freq: 1567.98, at: 0.36, dur: 0.44, peak: 0.46, wave: 'triangle' },
        ],
      },
      failure: {
        harmonic: 0.16,
        glide: 0.9,
        notes: [
          { freq: 659.25, at: 0, dur: 0.24, peak: 0.38, wave: 'triangle' },
          { freq: 523.25, at: 0.16, dur: 0.28, peak: 0.34, wave: 'triangle' },
          { freq: 392, at: 0.34, dur: 0.52, peak: 0.44, wave: 'triangle' },
        ],
      },
      attention: {
        harmonic: 0.2,
        glide: 0.88,
        notes: [
          { freq: 880, at: 0, dur: 0.16, peak: 0.32, wave: 'triangle' },
          { freq: 1108.73, at: 0.14, dur: 0.16, peak: 0.38, wave: 'triangle' },
          { freq: 1318.51, at: 0.28, dur: 0.4, peak: 0.46, wave: 'triangle' },
        ],
      },
    };

    const PENDING_COPY = {
      approval: ['approvalTitle', 'approvalDetail'],
      question: ['questionTitle', 'questionDetail'],
      'plan-review': ['planTitle', 'planDetail'],
    };

    const rowStyle = {
      display: 'flex',
      alignItems: 'flex-start',
      justifyContent: 'space-between',
      flexWrap: 'wrap',
      gap: '12px 24px',
      padding: '16px 0',
      borderBottom: '0.5px solid var(--dsw-alias-border-l2)',
    };
    const rowTextStyle = { flex: '1 1 240px', minWidth: 0 };
    const rowTitleStyle = {
      fontSize: 14,
      lineHeight: '20px',
      color: 'var(--dsw-alias-label-primary)',
    };
    const rowDescriptionStyle = {
      marginTop: 4,
      fontSize: 12,
      lineHeight: '18px',
      color: 'var(--dsw-alias-label-secondary)',
    };
    const rowButtonStyle = {
      flex: 'none',
      height: 36,
      padding: '0 14px',
      border: '0.5px solid var(--dsw-alias-border-l2)',
      borderRadius: 8,
      background: 'var(--dsw-alias-bg-layer-2)',
      color: 'var(--dsw-alias-label-primary)',
      font: 'inherit',
      fontSize: 13,
      lineHeight: '20px',
      cursor: 'pointer',
      whiteSpace: 'nowrap',
    };
    const rowStatusStyle = {
      marginTop: 6,
      fontSize: 12,
      lineHeight: '18px',
      color: 'var(--dsw-alias-state-success-primary)',
    };
    const rowErrorStyle = {
      marginTop: 6,
      fontSize: 12,
      lineHeight: '18px',
      color: 'var(--dsw-alias-state-error-primary)',
    };

    /** Settings row that also provides an explicit user-gesture test path. */
    function TaskAlertsRow({ t, sendTest }) {
      const [state, setState] = React.useState('idle');
      const test = () => {
        if (state === 'sending') return;
        setState('sending');
        let pending;
        try {
          // Invoke synchronously inside the click so audio and permission requests retain the gesture.
          pending = sendTest();
        } catch (error) {
          setState('failed');
          return;
        }
        Promise.resolve(pending)
          .then(result => {
            if (result === null || result === undefined || !result.shown) {
              setState('failed');
            } else if (result.sound === false) {
              setState('sent-no-sound');
            } else {
              setState('sent');
            }
          })
          .catch(() => { setState('failed') });
      };
      const message = state === 'sent'
        ? t('rowTestSent')
        : state === 'sent-no-sound'
          ? t('rowTestNoSound')
          : state === 'failed'
            ? t('rowTestFailed')
            : '';
      const busy = state === 'sending';
      return h('div', { style: rowStyle },
        h('div', { style: rowTextStyle },
          h('div', { style: rowTitleStyle }, t('rowTitle')),
          h('div', { style: rowDescriptionStyle }, t('rowDescription')),
          message === ''
            ? null
            : h('div', {
              role: state === 'failed' ? 'alert' : 'status',
              style: state === 'failed' ? rowErrorStyle : rowStatusStyle,
            }, message),
        ),
        h('button', {
          type: 'button',
          onClick: test,
          disabled: busy,
          style: busy ? { ...rowButtonStyle, opacity: 0.6, cursor: 'default' } : rowButtonStyle,
        }, busy ? t('rowTesting') : t('rowTest')),
      );
    }

    return {
      inject: ['uiSession', 'uiSession:sessionStatus', 'sessions', 'locale', 'slots'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, {
          en, zh, ja: en, es: en, fr: en, de: en, ru: en, pt: en,
        }), 'task-alerts: locale dictionaries');

        const status = ctx.uiSession.sessionStatus;
        const activeNotifications = new Set();
        const completionTimers = new Map();
        let audioContext;
        let audioUnavailable = false;
        let disposed = false;
        let badgeTimer;
        let badgeRetryTimer;
        let badgeInFlight = false;
        let badgeQueued = false;
        let lastBadgeKey;

        function t(key) {
          return ctx.locale.bind(NS)(key);
        }

        function sessionTitle(sessionId) {
          try {
            const row = ctx.sessions.list.getSnapshot().byId[sessionId];
            const raw = row === undefined ? undefined : row.title;
            if (typeof raw === 'string') {
              const compact = raw.replace(/\s+/g, ' ').trim();
              if (compact !== '') {
                const characters = Array.from(compact);
                if (characters.length > MAX_SESSION_TITLE) {
                  return characters.slice(0, MAX_SESSION_TITLE - 1).join('') + '…';
                }
                return compact;
              }
            }
          } catch (error) {
            console.warn('[task-alerts] Could not read the session title:', error);
          }
          return t('untitled');
        }

        function describe(alert) {
          if (alert.kind === 'test') {
            return { title: t('testTitle'), body: t('testBody') };
          }
          let titleKey;
          let detailKey;
          if (alert.kind === 'failure') {
            titleKey = 'failureTitle';
            detailKey = 'failureDetail';
          } else if (alert.kind === 'completion') {
            titleKey = 'completionTitle';
            detailKey = 'completionDetail';
          } else {
            const copy = PENDING_COPY[alert.pendingKind] || ['pendingTitle', 'pendingDetail'];
            titleKey = copy[0];
            detailKey = copy[1];
          }
          return {
            title: t(titleKey),
            body: t('sessionLabel') + sessionTitle(alert.sessionId) + '\n' + t(detailKey),
          };
        }

        function isBackground() {
          return typeof document === 'undefined'
            || document.visibilityState !== 'visible'
            || !document.hasFocus();
        }

        function getAudioContext() {
          if (audioUnavailable) return undefined;
          if (audioContext !== undefined) return audioContext;
          const Ctor = window.AudioContext || window.webkitAudioContext;
          if (typeof Ctor !== 'function') {
            audioUnavailable = true;
            return undefined;
          }
          try {
            audioContext = new Ctor();
            return audioContext;
          } catch (error) {
            audioUnavailable = true;
            console.warn('[task-alerts] Could not create the audio context:', error);
            return undefined;
          }
        }

        function removeUnlockListeners() {
          window.removeEventListener('pointerdown', unlockAudio, true);
          window.removeEventListener('keydown', unlockAudio, true);
        }

        function unlockAudio() {
          const audio = getAudioContext();
          if (audio === undefined) {
            removeUnlockListeners();
            return;
          }
          if (audio.state === 'running') {
            removeUnlockListeners();
            return;
          }
          try {
            void audio.resume().then(() => {
              if (audio.state === 'running') removeUnlockListeners();
            }).catch(() => {});
          } catch (error) {
            console.warn('[task-alerts] Could not unlock audio:', error);
          }
        }

        /**
         * Play a short synthesized chime. Returns whether this plugin actually scheduled it;
         * when false the notification falls back to the operating system's default sound.
         */
        async function tryPlayChime(kind) {
          const audio = getAudioContext();
          if (audio === undefined) {
            removeUnlockListeners();
            return false;
          }
          if (audio.state !== 'running') {
            try {
              await Promise.race([
                audio.resume(),
                new Promise(resolve => { window.setTimeout(resolve, AUDIO_RESUME_WAIT_MS); }),
              ]);
            } catch (error) {
              console.warn('[task-alerts] Could not resume audio:', error);
            }
          }
          if (audio.state !== 'running') return false;
          removeUnlockListeners();
          try {
            const pattern = CHIMES[kind] || CHIMES.attention;
            const base = audio.currentTime + 0.03;
            for (const note of pattern.notes) {
              const start = base + note.at;
              const layers = [
                { wave: note.wave || 'triangle', mult: 1, level: 1 },
                { wave: 'sine', mult: 2, level: pattern.harmonic },
              ];
              for (const layer of layers) {
                if (!(layer.level > 0)) continue;
                const target = note.freq * layer.mult;
                const oscillator = audio.createOscillator();
                const gain = audio.createGain();
                oscillator.type = layer.wave;
                if (pattern.glide !== undefined && pattern.glide !== 1) {
                  oscillator.frequency.setValueAtTime(target * pattern.glide, start);
                  oscillator.frequency.exponentialRampToValueAtTime(target, start + 0.06);
                } else {
                  oscillator.frequency.setValueAtTime(target, start);
                }
                const peak = note.peak * layer.level;
                gain.gain.setValueAtTime(0.0001, start);
                gain.gain.exponentialRampToValueAtTime(peak, start + 0.015);
                gain.gain.exponentialRampToValueAtTime(0.0001, start + note.dur);
                oscillator.connect(gain).connect(audio.destination);
                oscillator.start(start);
                oscillator.stop(start + note.dur + 0.05);
              }
            }
            return true;
          } catch (error) {
            console.warn('[task-alerts] Could not play the chime:', error);
            return false;
          }
        }

        async function ensurePermission(request) {
          const Ctor = window.Notification;
          if (typeof Ctor !== 'function') return false;
          if (Ctor.permission === 'granted') return true;
          if (Ctor.permission === 'denied' || !request) return false;
          try {
            return await Ctor.requestPermission() === 'granted';
          } catch (error) {
            console.warn('[task-alerts] Could not request notification permission:', error);
            return false;
          }
        }

        function showToast(title, body, tag, sessionId, silent) {
          const Ctor = window.Notification;
          if (typeof Ctor !== 'function' || Ctor.permission !== 'granted') return null;
          try {
            const notification = new Ctor(title, { body, tag, silent, renotify: true });
            activeNotifications.add(notification);
            const release = () => { activeNotifications.delete(notification); };
            notification.onclick = (event) => {
              if (event !== undefined && typeof event.preventDefault === 'function') event.preventDefault();
              try {
                window.focus();
              } catch (error) {
                console.warn('[task-alerts] Could not focus the window:', error);
              }
              if (sessionId !== undefined) {
                try {
                  const workspace = ctx.get('uiWorkspace');
                  if (workspace !== undefined && typeof workspace.openSession === 'function') {
                    workspace.openSession(sessionId);
                  }
                } catch (error) {
                  console.warn('[task-alerts] Could not open the session:', error);
                }
              }
              try {
                notification.close();
              } catch (error) {
                console.warn('[task-alerts] Could not close the notification:', error);
              }
              release();
            };
            notification.onclose = release;
            notification.onerror = release;
            return notification;
          } catch (error) {
            console.warn('[task-alerts] Could not show the notification:', error);
            return null;
          }
        }

        async function dispatch(alert, options = {}) {
          if (disposed) return { shown: false, sound: false, skipped: true };
          if (options.force !== true && !isBackground()) {
            return { shown: false, sound: false, skipped: true };
          }
          const message = describe(alert);
          const chimeKind = alert.kind === 'failure' ? 'failure' : alert.kind === 'completion' ? 'completion' : 'attention';
          // Start audio preparation inside the caller's user gesture, before awaiting permission.
          const soundPromise = tryPlayChime(chimeKind);
          const permitted = await ensurePermission(options.requestPermission === true);
          const sound = await soundPromise;
          if (disposed) return { shown: false, sound, skipped: false };
          let shown = false;
          if (permitted) {
            const eventKey = alert.kind === 'pending'
              ? `pending:${alert.pendingKind === undefined ? 'generic' : alert.pendingKind}`
              : alert.kind;
            const tag = `dsh-task-alerts:${alert.sessionId === undefined ? 'test' : alert.sessionId}:${eventKey}`;
            shown = showToast(message.title, message.body, tag, alert.sessionId, sound) !== null;
          }
          return { shown, sound, skipped: false };
        }

        async function sendTest() {
          const result = await dispatch({ kind: 'test' }, { force: true, requestPermission: true });
          return { shown: result.shown, sound: result.sound };
        }

        function attentionCount() {
          // Match the sidebar's visible-session rules: archived, subagent, side, blank,
          // and unknown rows are not actionable and must not keep the badge stuck.
          const rows = ctx.sessions.list.getSnapshot().byId;
          const workspaces = ctx.get('workspaces');
          const archived = workspaces !== undefined && workspaces.list !== undefined
            ? workspaces.list.getSnapshot().archivedSessionIds
            : undefined;
          let count = 0;
          for (const [sessionId, state] of status.getSnapshot()) {
            if (state.pendingInteraction === undefined && state.completionUnread !== true) continue;
            const row = rows[sessionId];
            if (row === undefined) continue;
            if (row.origin === 'subagent' || row.origin === 'side') continue;
            if (row.blank === true) continue;
            if (Array.isArray(archived) && archived.includes(sessionId)) continue;
            count += 1;
          }
          return count;
        }

        function clearBadgeTimers() {
          if (badgeTimer !== undefined) {
            window.clearTimeout(badgeTimer);
            badgeTimer = undefined;
          }
          if (badgeRetryTimer !== undefined) {
            window.clearTimeout(badgeRetryTimer);
            badgeRetryTimer = undefined;
          }
        }

        function scheduleBadgeSync(delay = BADGE_DEBOUNCE_MS) {
          if (disposed || badgeTimer !== undefined) return;
          badgeTimer = window.setTimeout(() => {
            badgeTimer = undefined;
            void syncBadge();
          }, delay);
        }

        async function syncBadge() {
          if (disposed) return;
          if (badgeInFlight) {
            badgeQueued = true;
            return;
          }
          const count = attentionCount();
          const description = count > 0 ? `${count} ${t('badgeDescription')}` : '';
          const key = `${count}|${description}`;
          if (key === lastBadgeKey) return;
          const fetchImpl = window.fetch;
          if (typeof fetchImpl !== 'function') return;
          badgeInFlight = true;
          try {
            const response = await fetchImpl(BADGE_ROUTE, {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ count, description }),
              credentials: 'same-origin',
            });
            if (response === undefined || response.ok !== true) {
              throw new Error(`HTTP ${response === undefined ? 'unavailable' : response.status}`);
            }
            lastBadgeKey = key;
            if (badgeRetryTimer !== undefined) {
              window.clearTimeout(badgeRetryTimer);
              badgeRetryTimer = undefined;
            }
          } catch (error) {
            lastBadgeKey = undefined;
            if (count > 0 && badgeRetryTimer === undefined && !disposed) {
              badgeRetryTimer = window.setTimeout(() => {
                badgeRetryTimer = undefined;
                scheduleBadgeSync(0);
              }, BADGE_RETRY_MS);
            }
          } finally {
            badgeInFlight = false;
            if (badgeQueued && !disposed) {
              badgeQueued = false;
              scheduleBadgeSync(0);
            }
          }
        }

        ctx.effect(() => {
          let previous = new Map();
          let stabilized = false;
          let warmupTimer;

          const seed = () => {
            const next = new Map();
            for (const [sessionId, state] of status.getSnapshot()) {
              next.set(sessionId, {
                running: state.running,
                pendingKey: state.pendingInteraction === undefined ? undefined : state.pendingInteraction.key,
              });
            }
            previous = next;
          };

          const onChange = () => {
            scheduleBadgeSync();
            const snapshot = status.getSnapshot();
            if (!stabilized) {
              seed();
              return;
            }
            const next = new Map();
            for (const [sessionId, state] of snapshot) {
              const old = previous.get(sessionId);
              if (old !== undefined && old.running === true && state.running === false) {
                const existing = completionTimers.get(sessionId);
                if (existing !== undefined) window.clearTimeout(existing);
                const timer = window.setTimeout(() => {
                  completionTimers.delete(sessionId);
                  if (disposed) return;
                  const latest = status.getSnapshot().get(sessionId);
                  if (latest === undefined || latest.running !== false) return;
                  const alert = latest.completionFailed === true
                    ? { kind: 'failure', sessionId }
                    : { kind: 'completion', sessionId };
                  void dispatch(alert).catch(error => {
                    console.warn('[task-alerts] Could not deliver the completion alert:', error);
                  });
                }, COMPLETION_SETTLE_MS);
                completionTimers.set(sessionId, timer);
              }
              const pending = state.pendingInteraction;
              if (pending !== undefined && (old === undefined || pending.key !== old.pendingKey)) {
                void dispatch({
                  kind: 'pending',
                  pendingKind: pending.kind,
                  sessionId,
                }).catch(error => {
                  console.warn('[task-alerts] Could not deliver the pending-action alert:', error);
                });
              }
              next.set(sessionId, {
                running: state.running,
                pendingKey: pending === undefined ? undefined : pending.key,
              });
            }
            previous = next;
          };

          window.addEventListener('pointerdown', unlockAudio, true);
          window.addEventListener('keydown', unlockAudio, true);
          const unsubscribe = status.subscribe(onChange);
          const unsubscribeLocale = ctx.locale.subscribe(() => { scheduleBadgeSync(); });
          const unsubscribeSessions = typeof ctx.sessions.list.subscribe === 'function'
            ? ctx.sessions.list.subscribe(() => { scheduleBadgeSync(); })
            : () => {};
          const workspaces = ctx.get('workspaces');
          const unsubscribeWorkspaces = workspaces !== undefined && workspaces.list !== undefined
            && typeof workspaces.list.subscribe === 'function'
            ? workspaces.list.subscribe(() => { scheduleBadgeSync(); })
            : () => {};
          seed();
          scheduleBadgeSync();
          warmupTimer = window.setTimeout(() => {
            warmupTimer = undefined;
            seed();
            stabilized = true;
            scheduleBadgeSync();
          }, WARMUP_MS);

          return () => {
            disposed = true;
            clearBadgeTimers();
            badgeQueued = false;
            if (warmupTimer !== undefined) window.clearTimeout(warmupTimer);
            for (const timer of completionTimers.values()) window.clearTimeout(timer);
            completionTimers.clear();
            unsubscribe();
            unsubscribeLocale();
            unsubscribeSessions();
            unsubscribeWorkspaces();
            removeUnlockListeners();
            for (const notification of activeNotifications) {
              try {
                notification.close();
              } catch (error) {
                console.warn('[task-alerts] Could not close a notification while unloading:', error);
              }
            }
            activeNotifications.clear();
            const closing = audioContext;
            audioContext = undefined;
            if (closing !== undefined) {
              try {
                void Promise.resolve(closing.close()).catch(() => {});
              } catch (error) {
                console.warn('[task-alerts] Could not close the audio context:', error);
              }
            }
          };
        }, 'task-alerts: monitoring and audio');

        ctx.slots.inject('settings.general.group.notifications.item', () => ctx.slots.register({
          name: 'settings.general.group.notifications.item',
          id: 'task-alerts',
          order: 10,
          locale: NS,
          inject: () => ({ sendTest }),
        }, TaskAlertsRow));
      },
    };
  },
});

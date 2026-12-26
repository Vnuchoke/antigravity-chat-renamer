import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables,
} from '@modelcontextprotocol/ext-apps';
import type { PluginState, RenameRecord } from '../types.js';

type Locale = 'ru' | 'en';

interface Strings {
  connecting: string;
  openInChatHint: string;
  refreshTitle: string;
  badgeUndo: string;
  badgeLatest: string;
  wasLabel: (prev: string) => string;
  autoSummary: string;
  intro: string;
  hintPlaceholder: string;
  renameBtn: string;
  renamingBtn: string;
  regenBtn: string;
  undoBtn: string;
  undoTitle: (prev: string) => string;
  noUndoTitle: string;
  editBtn: string;
  editPlaceholder: string;
  saveBtn: string;
  cancelBtn: string;
  pendingRename: string;
  pendingRegen: string;
  pendingUndo: string;
  pendingSave: string;
  pollTimeout: string;
  statusUpdated: (label: string) => string;
  statusUndone: (label: string) => string;
  sendError: (msg: string) => string;
  recentHistory: string;
  regenPrompt: (prev: string | null, hint: string) => string;
  justNow: string;
  minsAgo: (n: number) => string;
  hoursAgo: (n: number) => string;
  daysAgo: (n: number) => string;
  dateLocale: string;
  undoPrefix: string;
}

const I18N: Record<Locale, Strings> = {
  ru: {
    connecting: 'Подключение к Antigravity…',
    openInChatHint:
      'Откройте панель через «+» → Rename Chat внутри нужного чата или выполните команду /rename-ai прямо в диалоге.',
    refreshTitle: 'Обновить состояние',
    badgeUndo: 'Откат',
    badgeLatest: 'Последнее',
    wasLabel: (prev) => `Было: ${prev}`,
    autoSummary: '(авто-summary)',
    intro:
      'Переименует текущий открытый чат по его содержанию — коротко и по сути, без отдельного API-ключа.',
    hintPlaceholder: 'Подсказка / стиль (необязательно), напр. «на английском»',
    renameBtn: 'Rename with AI',
    renamingBtn: 'Обновляю название…',
    regenBtn: '↻ Ещё раз',
    undoBtn: '↩ Отменить',
    undoTitle: (prev) => `Вернуть: ${prev}`,
    noUndoTitle: 'Нет сохранённого прошлого названия',
    editBtn: '✎ Править',
    editPlaceholder: 'Новое название (пусто = авто-summary)',
    saveBtn: 'Сохранить',
    cancelBtn: 'Отмена',
    pendingRename: 'Обновляю название в чате…',
    pendingRegen: 'Подбираю другой вариант…',
    pendingUndo: 'Возвращаю прошлое название…',
    pendingSave: 'Сохраняю название…',
    pollTimeout: 'Запрос отправлен в чат — результат появится в заголовке диалога.',
    statusUpdated: (label) => `Название обновлено: ${label}`,
    statusUndone: (label) => `Возвращено: ${label}`,
    sendError: (msg) => `Не удалось отправить команду в чат: ${msg}`,
    recentHistory: 'Недавние переименования',
    regenPrompt: (prev, hint) => {
      const base = prev ? `Предложи другой вариант, отличный от «${prev}».` : 'Предложи другой вариант.';
      return `/rename-ai ${base}${hint ? ` ${hint}` : ''}`;
    },
    justNow: 'только что',
    minsAgo: (n) => `${n} мин. назад`,
    hoursAgo: (n) => `${n} ч. назад`,
    daysAgo: (n) => `${n} дн. назад`,
    dateLocale: 'ru-RU',
    undoPrefix: 'Откат · ',
  },
  en: {
    connecting: 'Connecting to Antigravity…',
    openInChatHint:
      'Open this panel via "+" → Rename Chat inside a conversation, or run /rename-ai directly in chat.',
    refreshTitle: 'Refresh state',
    badgeUndo: 'Undone',
    badgeLatest: 'Latest',
    wasLabel: (prev) => `Previous: ${prev}`,
    autoSummary: '(auto summary)',
    intro:
      'Rename the current conversation based on its content — concise and to the point, with no extra API key.',
    hintPlaceholder: 'Optional hint / style, e.g. "in Spanish"',
    renameBtn: 'Rename with AI',
    renamingBtn: 'Updating title…',
    regenBtn: '↻ Regenerate',
    undoBtn: '↩ Undo',
    undoTitle: (prev) => `Restore: ${prev}`,
    noUndoTitle: 'No previous title to restore',
    editBtn: '✎ Edit',
    editPlaceholder: 'New title (empty = auto summary)',
    saveBtn: 'Save',
    cancelBtn: 'Cancel',
    pendingRename: 'Updating conversation title…',
    pendingRegen: 'Generating another option…',
    pendingUndo: 'Restoring previous title…',
    pendingSave: 'Saving title…',
    pollTimeout: 'Request sent to chat — the updated title will appear shortly.',
    statusUpdated: (label) => `Title updated: ${label}`,
    statusUndone: (label) => `Restored: ${label}`,
    sendError: (msg) => `Failed to send command to chat: ${msg}`,
    recentHistory: 'Recent renames',
    regenPrompt: (prev, hint) => {
      const base = prev ? `Suggest a different phrasing from "${prev}".` : 'Suggest a different phrasing.';
      return `/rename-ai ${base}${hint ? ` ${hint}` : ''}`;
    },
    justNow: 'just now',
    minsAgo: (n) => `${n}m ago`,
    hoursAgo: (n) => `${n}h ago`,
    daysAgo: (n) => `${n}d ago`,
    dateLocale: 'en-US',
    undoPrefix: 'Undo · ',
  },
};

function resolveLocale(raw?: string): Locale {
  const candidate = (raw || navigator.language || 'en').trim();
  return /^ru\b/i.test(candidate) ? 'ru' : 'en';
}

interface State {
  connected: boolean;
  canMessage: boolean;
  locale: Locale;
  lastRename: RenameRecord | null;
  history: RenameRecord[];
  hint: string;
  pending: boolean;
  editing: boolean;
  editDraft: string;
  statusMsg: string | null;
  errorMsg: string | null;
  historyOpen: boolean;
}

const POLL_INTERVAL_MS = 1200;
const POLL_TIMEOUT_MS = 35000;

const state: State = {
  connected: false,
  canMessage: true,
  locale: resolveLocale(),
  lastRename: null,
  history: [],
  hint: '',
  pending: false,
  editing: false,
  editDraft: '',
  statusMsg: null,
  errorMsg: null,
  historyOpen: false,
};

let pollTimer: number | null = null;
let pollDeadline = 0;
let expectedAfterIso = '';

const app = new App({ name: 'Rename Chat', version: '1.0.0' }, {});
const root = document.getElementById('root')!;

function t(): Strings {
  return I18N[state.locale];
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | boolean | undefined> = {},
  children: (Node | string | null | undefined | false)[] = [],
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === false) continue;
    if (k === 'class') node.className = String(v);
    else if (k === 'text') node.textContent = String(v);
    else if (v === true) node.setAttribute(k, '');
    else node.setAttribute(k, String(v));
  }
  for (const child of children) {
    if (!child) continue;
    node.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
  }
  return node;
}

function formatRelativeTime(iso: string): string {
  if (!iso) return '';
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return '';
  const s = t();
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return s.justNow;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return s.minsAgo(diffMin);
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return s.hoursAgo(diffHours);
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 30) return s.daysAgo(diffDays);
  return new Date(ts).toLocaleDateString(s.dateLocale);
}

function applyThemeAndLocale(ctx?: {
  theme?: 'light' | 'dark';
  locale?: string;
  styles?: { variables?: Parameters<typeof applyHostStyleVariables>[0] };
}): void {
  const hostCtx = ctx ?? app.getHostContext();
  if (hostCtx?.theme) {
    applyDocumentTheme(hostCtx.theme);
    document.documentElement.setAttribute('data-theme', hostCtx.theme);
  }
  if (hostCtx?.styles?.variables) {
    applyHostStyleVariables(hostCtx.styles.variables);
  }
  if (hostCtx?.locale) {
    state.locale = resolveLocale(hostCtx.locale);
    document.documentElement.setAttribute('lang', state.locale);
  }
}

function formatQuote(title: string): string {
  const s = t();
  if (!title) return s.autoSummary;
  return state.locale === 'ru' ? `«${title}»` : `"${title}"`;
}

function applyPluginState(payload: Partial<PluginState> | undefined): void {
  if (!payload) return;
  if ('lastRename' in payload) {
    state.lastRename = payload.lastRename ?? null;
  }
  if (Array.isArray(payload.history)) {
    state.history = payload.history;
  }
}

function stopPolling(): void {
  if (pollTimer !== null) {
    window.clearTimeout(pollTimer);
    pollTimer = null;
  }
}

async function fetchState(): Promise<PluginState | null> {
  try {
    const res = await app.callServerTool({ name: 'get_rename_state', arguments: {} });
    const sc = res.structuredContent as Partial<PluginState> | undefined;
    if (sc) {
      applyPluginState(sc);
      return {
        lastRename: sc.lastRename ?? null,
        history: Array.isArray(sc.history) ? sc.history : [],
      };
    }
  } catch (err) {
    state.errorMsg = err instanceof Error ? err.message : String(err);
  }
  return null;
}

function scheduleNextPoll(): void {
  stopPolling();
  if (!state.pending) return;
  if (Date.now() > pollDeadline) {
    state.pending = false;
    state.statusMsg = t().pollTimeout;
    render();
    return;
  }

  pollTimer = window.setTimeout(async () => {
    const next = await fetchState();
    const updatedAt = next?.lastRename?.updatedAt || '';
    if (updatedAt && updatedAt !== expectedAfterIso) {
      stopPolling();
      state.pending = false;
      const lr = next!.lastRename!;
      const label = formatQuote(lr.title);
      state.statusMsg = lr.isUndo ? t().statusUndone(label) : t().statusUpdated(label);
      state.errorMsg = null;
      render();
      return;
    }
    scheduleNextPoll();
  }, POLL_INTERVAL_MS);
}

async function sendRenameCommand(commandText: string, optimisticMsg: string): Promise<void> {
  const s = t();
  if (!state.canMessage) {
    state.errorMsg = s.openInChatHint;
    render();
    return;
  }

  stopPolling();
  state.errorMsg = null;
  state.statusMsg = optimisticMsg;
  state.pending = true;
  state.editing = false;
  expectedAfterIso = state.lastRename?.updatedAt || '';
  pollDeadline = Date.now() + POLL_TIMEOUT_MS;
  render();

  try {
    await app.sendMessage({
      role: 'user',
      content: [{ type: 'text', text: commandText }],
    });
    scheduleNextPoll();
  } catch (err) {
    stopPolling();
    state.pending = false;
    state.statusMsg = null;
    state.errorMsg = s.sendError(err instanceof Error ? err.message : String(err));
    render();
  }
}

async function handleManualRefresh(): Promise<void> {
  state.errorMsg = null;
  await fetchState();
  render();
}

function renderInlineEditor(): HTMLElement {
  const s = t();
  const input = el('input', {
    class: 'input',
    type: 'text',
    placeholder: s.editPlaceholder,
  }) as HTMLInputElement;
  input.value = state.editDraft;
  input.addEventListener('input', () => {
    state.editDraft = input.value;
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      const val = state.editDraft.trim();
      void sendRenameCommand(`/rename-ai --set-exact ${JSON.stringify(val)}`, s.pendingSave);
    } else if (e.key === 'Escape') {
      state.editing = false;
      render();
    }
  });

  const saveBtn = el('button', { class: 'btn btn-primary btn-sm', text: s.saveBtn });
  saveBtn.addEventListener('click', () => {
    const val = state.editDraft.trim();
    void sendRenameCommand(`/rename-ai --set-exact ${JSON.stringify(val)}`, s.pendingSave);
  });

  const cancelBtn = el('button', { class: 'btn btn-sm', text: s.cancelBtn });
  cancelBtn.addEventListener('click', () => {
    state.editing = false;
    render();
  });

  queueMicrotask(() => {
    input.focus();
    input.select();
  });

  return el('div', { class: 'inline-edit-row' }, [input, saveBtn, cancelBtn]);
}

function render(): void {
  const s = t();
  const activeEl = document.activeElement;
  const keepHintFocus = activeEl instanceof HTMLInputElement && activeEl.dataset.role === 'hint';
  const selStart = activeEl instanceof HTMLInputElement ? activeEl.selectionStart : null;

  root.innerHTML = '';
  const wrap = el('div', { class: 'app' });

  const refreshBtn = el('button', {
    class: 'btn btn-sm btn-icon',
    title: s.refreshTitle,
    disabled: !state.connected,
    text: '↻',
  });
  refreshBtn.addEventListener('click', () => void handleManualRefresh());

  wrap.appendChild(
    el('div', { class: 'header' }, [
      el('div', { class: 'header-left' }, [
        el('span', { class: 'brand-dot', text: '✦' }),
        el('h1', { class: 'header-title', text: 'Rename Chat' }),
      ]),
      el('div', { class: 'header-actions' }, [refreshBtn]),
    ]),
  );

  if (!state.connected) {
    wrap.appendChild(el('div', { class: 'banner banner-info', text: s.connecting }));
    root.appendChild(wrap);
    return;
  }

  if (!state.canMessage) {
    wrap.appendChild(el('div', { class: 'banner banner-info', text: s.openInChatHint }));
  }

  if (state.errorMsg) {
    wrap.appendChild(el('div', { class: 'banner banner-error', text: state.errorMsg }));
  }

  const card = el('div', { class: 'card' });
  const lr = state.lastRename;

  if (state.editing) {
    card.appendChild(renderInlineEditor());
  } else if (lr) {
    const meta = el('div', { class: 'meta-row' }, [
      el('span', {
        class: `badge ${lr.isUndo ? 'badge-auto' : 'badge-manual'}`,
        text: lr.isUndo ? s.badgeUndo : s.badgeLatest,
      }),
      el('span', { text: formatRelativeTime(lr.updatedAt) }),
      el('span', { text: `ID ${lr.conversationId.slice(0, 8)}` }),
    ]);
    card.appendChild(meta);
    card.appendChild(el('div', { class: 'target-title', text: lr.title || s.autoSummary }));
    if (lr.previousTitle || lr.isUndo) {
      card.appendChild(
        el('div', {
          class: 'target-prev',
          text: s.wasLabel(lr.previousTitle || s.autoSummary),
        }),
      );
    }
  } else {
    card.appendChild(el('div', { class: 'target-intro', text: s.intro }));
  }

  const hintInput = el('input', {
    class: 'input',
    type: 'text',
    'data-role': 'hint',
    placeholder: s.hintPlaceholder,
  }) as HTMLInputElement;
  hintInput.value = state.hint;
  hintInput.disabled = state.pending;
  hintInput.addEventListener('input', () => {
    state.hint = hintInput.value;
  });
  hintInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !state.pending && state.canMessage) {
      e.preventDefault();
      const h = state.hint.trim();
      void sendRenameCommand(h ? `/rename-ai ${h}` : '/rename-ai', s.pendingRename);
    }
  });

  const primaryBtn = el(
    'button',
    { class: 'btn btn-primary btn-lg', disabled: state.pending || !state.canMessage },
    [
      state.pending ? el('span', { class: 'spinner' }) : el('span', { text: '✨' }),
      el('span', { text: state.pending ? s.renamingBtn : s.renameBtn }),
    ],
  );
  primaryBtn.addEventListener('click', () => {
    const h = state.hint.trim();
    void sendRenameCommand(h ? `/rename-ai ${h}` : '/rename-ai', s.pendingRename);
  });

  const regenBtn = el('button', {
    class: 'btn btn-sm',
    disabled: state.pending || !state.canMessage,
    text: s.regenBtn,
  });
  regenBtn.addEventListener('click', () => {
    const h = state.hint.trim();
    void sendRenameCommand(s.regenPrompt(lr?.title || null, h), s.pendingRegen);
  });

  const canUndo = Boolean(lr && !lr.isUndo);
  const undoBtn = el('button', {
    class: 'btn btn-sm',
    disabled: state.pending || !state.canMessage || !canUndo,
    title: canUndo ? s.undoTitle(lr!.previousTitle || s.autoSummary) : s.noUndoTitle,
    text: s.undoBtn,
  });
  undoBtn.addEventListener('click', () => {
    if (!canUndo || !lr) return;
    void sendRenameCommand(
      `/rename-ai --set-exact ${JSON.stringify(lr.previousTitle)} --undo`,
      s.pendingUndo,
    );
  });

  const editBtn = el('button', {
    class: 'btn btn-sm',
    disabled: state.pending || !state.canMessage,
    text: s.editBtn,
  });
  editBtn.addEventListener('click', () => {
    state.editing = !state.editing;
    state.editDraft = lr?.title || '';
    render();
  });

  card.appendChild(hintInput);
  card.appendChild(primaryBtn);
  card.appendChild(el('div', { class: 'btn-row' }, [regenBtn, undoBtn, editBtn]));
  wrap.appendChild(card);

  if (state.statusMsg) {
    wrap.appendChild(
      el('div', {
        class: `banner ${state.pending ? 'banner-info' : 'banner-ok'}`,
        text: state.statusMsg,
      }),
    );
  }

  if (state.history.length > 0) {
    const details = el('details', { class: 'history', open: state.historyOpen }) as HTMLDetailsElement;
    details.addEventListener('toggle', () => {
      state.historyOpen = details.open;
    });
    details.appendChild(
      el('summary', {}, [
        el('span', { text: s.recentHistory }),
        el('span', { class: 'muted', text: `${Math.min(state.history.length, 5)}` }),
      ]),
    );
    const list = el('div', { class: 'history-list' });
    for (const item of state.history.slice(0, 5)) {
      list.appendChild(
        el('div', { class: 'history-item' }, [
          el('div', { class: 'history-title', text: item.title || s.autoSummary }),
          el('div', {
            class: 'muted',
            text: `${item.isUndo ? s.undoPrefix : ''}${formatRelativeTime(item.updatedAt)} · ${item.conversationId.slice(0, 8)}`,
          }),
        ]),
      );
    }
    details.appendChild(list);
    wrap.appendChild(details);
  }

  root.appendChild(wrap);

  if (keepHintFocus) {
    const next = root.querySelector('input[data-role="hint"]');
    if (next instanceof HTMLInputElement) {
      next.focus();
      if (selStart !== null) next.setSelectionRange(selStart, selStart);
    }
  }
}

app.ontoolresult = (result) => {
  applyPluginState(result.structuredContent as Partial<PluginState> | undefined);
  render();
};

app.onhostcontextchanged = (ctx) => {
  applyThemeAndLocale(ctx);
  render();
};

async function init(): Promise<void> {
  render();
  await app.connect();
  state.connected = true;
  state.canMessage = Boolean(app.getHostCapabilities()?.message);
  applyThemeAndLocale();
  await fetchState();
  render();
}

void init();

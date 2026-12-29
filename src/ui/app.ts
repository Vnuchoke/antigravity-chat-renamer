import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables,
} from '@modelcontextprotocol/ext-apps';
import {
  DEFAULT_CONFIG,
  MAX_TITLE_LENGTH,
} from '../types.js';
import type {
  AppViewSnapshot,
  AutoRenameMode,
  ConversationRenameState,
  LanguagePref,
  PluginConfig,
  PluginState,
  RenameRecord,
  RenameSource,
  StylePreset,
} from '../types.js';
import {
  MAX_HINT_LENGTH,
  buildExactCommand,
  buildRenameCommand,
  exportHistoryToCsv,
  exportHistoryToJson,
  filterHistory,
  formatAbsoluteTime,
  formatRelativeTime,
  resolveLocale,
  sanitizeHint,
  sanitizeInputTitle,
} from './helpers.js';
import type { LocalePref, UiLocale } from './helpers.js';
import { getMessages } from './i18n.js';
import type { MessageMap } from './i18n.js';

declare const __PLUGIN_VERSION__: string;
const PLUGIN_VERSION =
  typeof __PLUGIN_VERSION__ === 'string' && __PLUGIN_VERSION__ ? __PLUGIN_VERSION__ : '2.0.0';

const POLL_INTERVAL_MS = 1200;
const POLL_TIMEOUT_MS = 35000;
const REL_TIME_TICK_MS = 30000;
const FOCUS_REFRESH_DEBOUNCE_MS = 500;
const HISTORY_COLLAPSED_LIMIT = 5;

type BannerKind = 'info' | 'ok' | 'warn' | 'error';

interface StyleChipState {
  preset: StylePreset | null;
  language: 'en' | 'ru' | null;
}

interface UiState {
  connected: boolean;
  connecting: boolean;
  connectError: string | null;
  canServerTools: boolean;
  canMessage: boolean;
  canUpdateContext: boolean;
  hostLocale: string;
  locale: UiLocale;
  view: 'aux_pane' | 'global';
  pluginState: PluginState;
  config: PluginConfig;
  workspaceConfigActive: boolean;
  activeConversationId: string | null;
  pinnedConversationId: string | null;
  activeConversation: ConversationRenameState | null;
  hint: string;
  chips: StyleChipState;
  pending: boolean;
  pollTimedOut: boolean;
  refreshing: boolean;
  editing: boolean;
  editDraft: string;
  confirmResetTitle: boolean;
  focusEditOnNextRender: boolean;
  statusMsg: string | null;
  statusKind: BannerKind;
  errorMsg: string | null;
  copiedKey: string | null;
  historyOpen: boolean;
  historyShowAll: boolean;
  historyQuery: string;
  historySource: string;
  confirmClearHistory: boolean;
  settingsOpen: boolean;
  settingsDraft: PluginConfig;
  settingsDraftDirty: boolean;
  settingsSaving: boolean;
  settingsMsg: string | null;
  settingsMsgKind: BannerKind;
  inventoryQuery: string;
}

const emptyPluginState = (): PluginState => ({
  schemaVersion: 2,
  lastRename: null,
  conversations: {},
  history: [],
  candidates: null,
  inventory: null,
});

const cloneConfig = (cfg: PluginConfig): PluginConfig => ({
  schemaVersion: 1,
  autoRename: { ...cfg.autoRename },
  style: { ...cfg.style },
  autoTag: { ...cfg.autoTag, taxonomy: [...cfg.autoTag.taxonomy] },
  ui: { ...cfg.ui },
});

const state: UiState = {
  connected: false,
  connecting: true,
  connectError: null,
  canServerTools: true,
  canMessage: true,
  canUpdateContext: false,
  hostLocale: typeof navigator !== 'undefined' ? navigator.language || 'en' : 'en',
  locale: resolveLocale(typeof navigator !== 'undefined' ? navigator.language : 'en', 'auto'),
  view: 'aux_pane',
  pluginState: emptyPluginState(),
  config: cloneConfig(DEFAULT_CONFIG),
  workspaceConfigActive: false,
  activeConversationId: null,
  pinnedConversationId: null,
  activeConversation: null,
  hint: '',
  chips: { preset: null, language: null },
  pending: false,
  pollTimedOut: false,
  refreshing: false,
  editing: false,
  editDraft: '',
  confirmResetTitle: false,
  focusEditOnNextRender: false,
  statusMsg: null,
  statusKind: 'info',
  errorMsg: null,
  copiedKey: null,
  historyOpen: false,
  historyShowAll: false,
  historyQuery: '',
  historySource: 'all',
  confirmClearHistory: false,
  settingsOpen: false,
  settingsDraft: cloneConfig(DEFAULT_CONFIG),
  settingsDraftDirty: false,
  settingsSaving: false,
  settingsMsg: null,
  settingsMsgKind: 'info',
  inventoryQuery: '',
};

let pollTimer: number | null = null;
let pollDeadline = 0;
let expectedAfterIso = '';
let expectedConvId: string | null = null;
let fetchGen = 0;
let lastFocusRefreshAt = 0;
let copyResetTimer: number | null = null;
let clearConfirmTimer: number | null = null;
let relTimeTimer: number | null = null;
let suppressBackgroundRender = false;
let deferredRenderAfterBlur = false;

const app = new App({ name: 'Rename Chat', version: PLUGIN_VERSION }, {});
const root = document.getElementById('root')!;

function t(): MessageMap {
  return getMessages(state.locale);
}

function isGlobalView(): boolean {
  return state.view === 'global' || !state.canMessage;
}

function syncDocumentLocale(): void {
  state.locale = resolveLocale(state.hostLocale, state.config.ui.locale);
  document.documentElement.setAttribute('lang', state.locale);
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number | boolean | undefined> = {},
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

function makeBdi(text: string): HTMLElement {
  return el('bdi', { dir: 'auto', text });
}

function makeRelTimeSpan(iso: string, className = ''): HTMLElement {
  return el('span', {
    class: className || undefined,
    'data-rel-time': iso,
    title: formatAbsoluteTime(iso, state.locale),
    text: formatRelativeTime(iso, state.locale),
  });
}

function updateRelativeTimestampsInPlace(): void {
  const nodes = root.querySelectorAll<HTMLElement>('[data-rel-time]');
  for (const node of nodes) {
    const iso = node.dataset.relTime || '';
    if (!iso) continue;
    node.textContent = formatRelativeTime(iso, state.locale);
    node.title = formatAbsoluteTime(iso, state.locale);
  }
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
    state.hostLocale = hostCtx.locale;
    syncDocumentLocale();
  }
}

function extractToolErrorText(result: {
  content?: Array<{ type?: string; text?: string }>;
}): string {
  const parts = (result.content ?? [])
    .filter((block) => block?.type === 'text' && typeof block.text === 'string')
    .map((block) => block.text!.trim())
    .filter(Boolean);
  return parts.join(' ') || 'Unknown error';
}

function isFullSnapshot(raw: unknown): raw is Partial<AppViewSnapshot> {
  if (!raw || typeof raw !== 'object') return false;
  const obj = raw as Record<string, unknown>;
  return 'state' in obj || 'config' in obj || 'view' in obj || 'activeConversationId' in obj;
}

function applyConfig(cfg: Partial<PluginConfig> | undefined): void {
  if (!cfg) return;
  const merged: PluginConfig = {
    schemaVersion: 1,
    autoRename: { ...DEFAULT_CONFIG.autoRename, ...(cfg.autoRename ?? {}) },
    style: { ...DEFAULT_CONFIG.style, ...(cfg.style ?? {}) },
    autoTag: {
      ...DEFAULT_CONFIG.autoTag,
      ...(cfg.autoTag ?? {}),
      taxonomy: Array.isArray(cfg.autoTag?.taxonomy)
        ? [...cfg.autoTag.taxonomy]
        : [...DEFAULT_CONFIG.autoTag.taxonomy],
    },
    ui: { ...DEFAULT_CONFIG.ui, ...(cfg.ui ?? {}) },
  };
  state.config = merged;
  if (!state.settingsDraftDirty) {
    state.settingsDraft = cloneConfig(merged);
  }
  syncDocumentLocale();
}

function applyPluginState(raw: Partial<PluginState> | undefined): void {
  if (!raw) return;
  const next: PluginState = {
    schemaVersion: 2,
    lastRename: 'lastRename' in raw ? (raw.lastRename ?? null) : state.pluginState.lastRename,
    conversations:
      raw.conversations && typeof raw.conversations === 'object'
        ? raw.conversations
        : state.pluginState.conversations,
    history: Array.isArray(raw.history) ? raw.history : state.pluginState.history,
    candidates: 'candidates' in raw ? (raw.candidates ?? null) : state.pluginState.candidates,
    inventory: 'inventory' in raw ? (raw.inventory ?? null) : state.pluginState.inventory,
  };
  state.pluginState = next;
  if (state.activeConversationId) {
    state.activeConversation = next.conversations[state.activeConversationId] ?? null;
  }
}

function applySnapshot(raw: unknown): boolean {
  if (!raw || typeof raw !== 'object') return false;
  if (isFullSnapshot(raw)) {
    if (raw.view === 'aux_pane' || raw.view === 'global') {
      state.view = raw.view;
    }
    if (raw.state) {
      applyPluginState(raw.state);
    }
    if (raw.config) {
      applyConfig(raw.config);
    }
    if (typeof raw.workspaceConfigActive === 'boolean') {
      state.workspaceConfigActive = raw.workspaceConfigActive;
    }
    if ('activeConversationId' in raw) {
      state.activeConversationId = raw.activeConversationId ?? null;
    }
    if ('activeConversation' in raw) {
      state.activeConversation = raw.activeConversation ?? null;
    } else if (state.activeConversationId) {
      state.activeConversation =
        state.pluginState.conversations[state.activeConversationId] ?? null;
    }
    return true;
  }

  // Fallback compatibility if a tool returned raw PluginState fields
  applyPluginState(raw as Partial<PluginState>);
  return true;
}

function isUserTyping(): boolean {
  const active = document.activeElement;
  return (
    active instanceof HTMLInputElement ||
    active instanceof HTMLTextAreaElement ||
    active instanceof HTMLSelectElement
  );
}

function safeRender(isBackground = false): void {
  if (isBackground && (suppressBackgroundRender || isUserTyping())) {
    deferredRenderAfterBlur = true;
    updateRelativeTimestampsInPlace();
    return;
  }
  deferredRenderAfterBlur = false;
  render();
}

function stopPolling(): void {
  if (pollTimer !== null) {
    window.clearTimeout(pollTimer);
    pollTimer = null;
  }
}

async function callToolSafe(
  name: string,
  args: Record<string, unknown>,
): Promise<{ ok: boolean; structuredContent?: unknown; error?: string }> {
  if (!state.canServerTools) {
    return { ok: false, error: 'Host does not expose server tool calls.' };
  }
  try {
    const res = await app.callServerTool({ name, arguments: args });
    if (res.isError) {
      return {
        ok: false,
        error: extractToolErrorText(
          res as { content?: Array<{ type?: string; text?: string }> },
        ),
      };
    }
    return { ok: true, structuredContent: res.structuredContent };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

async function fetchState(opts: { showSpinner?: boolean; isBackground?: boolean } = {}): Promise<boolean> {
  if (!state.connected || !state.canServerTools) return false;

  const gen = ++fetchGen;
  if (opts.showSpinner) {
    state.refreshing = true;
    safeRender(false);
  }

  const res = await callToolSafe('get_rename_state', {
    view: state.view,
    ...(state.pinnedConversationId ? { conversationId: state.pinnedConversationId } : {}),
  });

  if (gen !== fetchGen) {
    return false;
  }

  state.refreshing = false;
  if (!res.ok) {
    if (!opts.isBackground) {
      state.errorMsg = t().toolError(res.error ?? 'Unknown error');
    }
    safeRender(Boolean(opts.isBackground));
    return false;
  }

  applySnapshot(res.structuredContent);
  safeRender(Boolean(opts.isBackground));
  return true;
}

function findPollMatch(): RenameRecord | null {
  const lr = state.pluginState.lastRename;
  if (lr && lr.updatedAt && lr.updatedAt !== expectedAfterIso) {
    if (!expectedConvId || lr.conversationId === expectedConvId) {
      return lr;
    }
  }
  if (expectedConvId) {
    const conv = state.pluginState.conversations[expectedConvId];
    if (conv && conv.updatedAt && conv.updatedAt !== expectedAfterIso) {
      const match = state.pluginState.history.find(
        (h) => h.conversationId === expectedConvId && h.updatedAt !== expectedAfterIso,
      );
      if (match) return match;
    }
  }
  const cand = state.pluginState.candidates;
  if (
    cand &&
    cand.createdAt &&
    cand.createdAt !== expectedAfterIso &&
    (!expectedConvId || cand.conversationId === expectedConvId)
  ) {
    return {
      id: '__candidates__',
      conversationId: cand.conversationId,
      title: '',
      previousTitle: '',
      isUndo: false,
      source: 'pick',
      updatedAt: cand.createdAt,
    };
  }
  return null;
}

function scheduleNextPoll(): void {
  stopPolling();
  if (!state.pending) return;

  if (Date.now() > pollDeadline) {
    state.pending = false;
    state.pollTimedOut = true;
    state.statusKind = 'warn';
    state.statusMsg = t().pollTimeout;
    safeRender(false);
    return;
  }

  pollTimer = window.setTimeout(async () => {
    await fetchState({ isBackground: true });
    if (!state.pending) return;

    const match = findPollMatch();
    if (match) {
      stopPolling();
      state.pending = false;
      state.pollTimedOut = false;
      state.errorMsg = null;
      const s = t();
      if (match.id === '__candidates__') {
        state.statusKind = 'info';
        state.statusMsg = s.candidatesSubtitle;
      } else {
        const label = s.quote(match.title);
        state.statusKind = 'ok';
        if (match.source === 'redo') {
          state.statusMsg = s.statusRedone(label);
        } else if (match.isUndo || match.source === 'undo') {
          state.statusMsg = s.statusUndone(label);
        } else {
          state.statusMsg = s.statusUpdated(label);
        }
      }
      safeRender(false);
      return;
    }

    scheduleNextPoll();
  }, POLL_INTERVAL_MS);
}

async function sendRenameCommand(commandText: string, optimisticMsg: string): Promise<void> {
  const s = t();
  if (!state.canMessage) {
    state.errorMsg = s.openInChatHint;
    safeRender(false);
    return;
  }

  stopPolling();
  state.errorMsg = null;
  state.pollTimedOut = false;
  state.statusKind = 'info';
  state.statusMsg = optimisticMsg;
  state.pending = true;
  state.editing = false;
  state.confirmResetTitle = false;
  expectedConvId = state.activeConversationId ?? state.pluginState.lastRename?.conversationId ?? null;
  const activeUpdatedAt =
    (expectedConvId ? state.pluginState.conversations[expectedConvId]?.updatedAt : '') || '';
  const lrUpdatedAt =
    state.pluginState.lastRename?.conversationId === expectedConvId
      ? state.pluginState.lastRename?.updatedAt || ''
      : '';
  expectedAfterIso = activeUpdatedAt || lrUpdatedAt || state.pluginState.candidates?.createdAt || '';
  pollDeadline = Date.now() + POLL_TIMEOUT_MS;
  safeRender(false);

  try {
    const res = await app.sendMessage({
      role: 'user',
      content: [{ type: 'text', text: commandText }],
    });
    if (res && res.isError) {
      stopPolling();
      state.pending = false;
      state.statusMsg = null;
      state.errorMsg = s.sendError('Host rejected message');
      safeRender(false);
      return;
    }
    scheduleNextPoll();
  } catch (err) {
    stopPolling();
    state.pending = false;
    state.statusMsg = null;
    state.errorMsg = s.sendError(err instanceof Error ? err.message : String(err));
    safeRender(false);
  }
}

async function attachHintToContext(): Promise<void> {
  if (!state.canUpdateContext) return;
  const s = t();
  const cmd = buildRenameCommand({
    hint: state.hint,
    preset: state.chips.preset ?? undefined,
    language: state.chips.language ?? undefined,
  });
  const description = sanitizeHint(state.hint) || state.chips.preset || 'Style preference';

  try {
    // Antigravity reads UI context labels from _meta['com.google.antigravity/ui'] on the text block.
    const textBlock = {
      type: 'text' as const,
      text: `Chat title preference for this conversation: ${cmd}`,
      _meta: {
        'com.google.antigravity/ui': {
          label: 'Rename Chat Hint',
          description,
        },
      },
    };
    const contextParams = {
      content: [textBlock],
    } as Parameters<App['updateModelContext']>[0];
    await app.updateModelContext(contextParams);
    state.errorMsg = null;
    state.pollTimedOut = false;
    state.statusKind = 'ok';
    state.statusMsg = s.contextAttached;
    safeRender(false);
  } catch (err) {
    state.errorMsg = s.contextAttachError(err instanceof Error ? err.message : String(err));
    safeRender(false);
  }
}

async function toggleConversationLock(): Promise<void> {
  const convId = state.activeConversationId;
  if (!convId || !state.canServerTools) return;

  const nextLocked = !(state.activeConversation?.lockedByManualEdit ?? false);
  const res = await callToolSafe('set_conversation_lock', {
    conversationId: convId,
    locked: nextLocked,
  });
  if (!res.ok) {
    state.errorMsg = t().toolError(res.error ?? 'Failed to toggle lock');
    safeRender(false);
    return;
  }
  applySnapshot(res.structuredContent);
  safeRender(false);
}

async function deleteHistoryEntry(id: string): Promise<void> {
  if (!state.canServerTools) return;
  const res = await callToolSafe('delete_history_entry', { id });
  if (!res.ok) {
    state.errorMsg = t().toolError(res.error ?? 'Failed to delete entry');
    safeRender(false);
    return;
  }
  applySnapshot(res.structuredContent);
  safeRender(false);
}

async function clearHistory(conversationId?: string): Promise<void> {
  if (!state.canServerTools) return;
  const args: Record<string, unknown> = {};
  if (conversationId) args.conversationId = conversationId;
  const res = await callToolSafe('clear_history', args);
  if (!res.ok) {
    state.errorMsg = t().toolError(res.error ?? 'Failed to clear history');
    safeRender(false);
    return;
  }
  state.confirmClearHistory = false;
  applySnapshot(res.structuredContent);
  safeRender(false);
}

async function saveSettings(): Promise<void> {
  if (!state.canServerTools) return;
  const s = t();
  state.settingsSaving = true;
  state.settingsMsg = s.settingsSaving;
  state.settingsMsgKind = 'info';
  safeRender(false);

  const d = state.settingsDraft;
  const cleanCadence = Math.max(1, Math.min(50, Math.round(Number(d.autoRename.cadence) || 4)));
  const rawMinLen = Number(d.autoRename.minSubstantiveLen);
  const cleanMinSubstantiveLen = Math.max(
    0,
    Math.min(500, Math.round(Number.isFinite(rawMinLen) ? rawMinLen : 25)),
  );
  const cleanMaxWords = Math.max(2, Math.min(15, Math.round(Number(d.style.maxWords) || 6)));
  const cleanTaxonomy = Array.from(
    new Set(
      d.autoTag.taxonomy
        .map((item) => item.trim().toLowerCase())
        .filter(Boolean),
    ),
  ).slice(0, 20);

  const res = await callToolSafe('save_config', {
    autoRename: {
      enabled: d.autoRename.enabled,
      mode: d.autoRename.mode,
      cadence: cleanCadence,
      minSubstantiveLen: cleanMinSubstantiveLen,
      respectManualTitle: d.autoRename.respectManualTitle,
    },
    style: {
      preset: d.style.preset,
      language: d.style.language,
      maxWords: cleanMaxWords,
      customTemplate: d.style.customTemplate.trim(),
      stickyHint: d.style.stickyHint,
    },
    autoTag: {
      enabled: d.autoTag.enabled,
      taxonomy: cleanTaxonomy,
    },
    ui: {
      locale: d.ui.locale,
    },
  });

  state.settingsSaving = false;
  if (!res.ok) {
    state.settingsMsgKind = 'error';
    state.settingsMsg = s.settingsSaveError(res.error ?? 'Unknown error');
    safeRender(false);
    return;
  }

  state.settingsDraftDirty = false;
  applySnapshot(res.structuredContent);
  state.settingsDraft = cloneConfig(state.config);
  state.settingsMsgKind = 'ok';
  state.settingsMsg = s.settingsSaved;
  safeRender(false);
}

async function copyText(text: string, key: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand('copy');
    } catch {
      // Ignore clipboard failure in restricted iframes.
    }
    document.body.removeChild(ta);
  }

  state.copiedKey = key;
  if (copyResetTimer !== null) window.clearTimeout(copyResetTimer);
  copyResetTimer = window.setTimeout(() => {
    state.copiedKey = null;
    safeRender(true);
  }, 1600);
  safeRender(false);
}

function downloadFile(content: string, filename: string, mime: string): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function buildActiveRenameCommand(extra: {
  pick?: boolean;
  organize?: boolean;
  regenerateFrom?: string;
} = {}): string {
  return buildRenameCommand({
    hint: state.hint,
    preset: state.chips.preset ?? undefined,
    language: state.chips.language ?? undefined,
    pick: extra.pick,
    organize: extra.organize,
    regenerateFrom: extra.regenerateFrom,
  });
}

function handleInlineEditSubmit(currentTitle: string): void {
  const s = t();
  const sanitized = sanitizeInputTitle(state.editDraft);

  if (sanitized === sanitizeInputTitle(currentTitle)) {
    state.editing = false;
    state.confirmResetTitle = false;
    state.statusKind = 'info';
    state.statusMsg = s.noOpTitleStatus;
    safeRender(false);
    return;
  }

  if (!sanitized && !state.confirmResetTitle) {
    state.confirmResetTitle = true;
    safeRender(false);
    return;
  }

  const cmd = buildExactCommand(sanitized, {
    expectedConvId: state.activeConversationId ?? undefined,
  });
  void sendRenameCommand(cmd, s.pendingSave);
}

function getActiveConversationRecord(): ConversationRenameState | null {
  if (state.activeConversation) return state.activeConversation;
  if (state.activeConversationId) {
    return state.pluginState.conversations[state.activeConversationId] ?? null;
  }
  return null;
}

function getActiveTitleAndMeta(): {
  convId: string | null;
  title: string;
  previousTitle: string;
  source: RenameSource | null;
  updatedAt: string;
  locked: boolean;
  tags: string[];
  undoStack: RenameRecord[];
  redoStack: RenameRecord[];
  scopeMismatch: boolean;
  unverifiedScope: boolean;
} {
  const activeConv = getActiveConversationRecord();
  const lr = state.pluginState.lastRename;
  const activeId = state.activeConversationId;
  const scopeMismatch = Boolean(activeId && lr && lr.conversationId && lr.conversationId !== activeId);
  const unverifiedScope = Boolean(!activeId && lr);

  if (activeConv) {
    const latestUndo = activeConv.undoStack[activeConv.undoStack.length - 1];
    const matchingHistory = state.pluginState.history.find(
      (h) => h.conversationId === activeConv.conversationId,
    );
    return {
      convId: activeConv.conversationId,
      title: activeConv.currentTitle,
      previousTitle: latestUndo?.previousTitle ?? matchingHistory?.previousTitle ?? '',
      source: matchingHistory?.source ?? (lr?.conversationId === activeConv.conversationId ? lr.source : null),
      updatedAt: activeConv.updatedAt,
      locked: activeConv.lockedByManualEdit,
      tags: activeConv.tags ?? [],
      undoStack: activeConv.undoStack ?? [],
      redoStack: activeConv.redoStack ?? [],
      scopeMismatch,
      unverifiedScope: false,
    };
  }

  if (activeId) {
    return {
      convId: activeId,
      title: '',
      previousTitle: '',
      source: null,
      updatedAt: '',
      locked: false,
      tags: [],
      undoStack: [],
      redoStack: [],
      scopeMismatch,
      unverifiedScope: false,
    };
  }

  if (lr) {
    return {
      convId: null,
      title: lr.title,
      previousTitle: lr.previousTitle,
      source: lr.source,
      updatedAt: lr.updatedAt,
      locked: false,
      tags: lr.tags ?? [],
      undoStack: [],
      redoStack: [],
      scopeMismatch: false,
      unverifiedScope,
    };
  }

  return {
    convId: null,
    title: '',
    previousTitle: '',
    source: null,
    updatedAt: '',
    locked: false,
    tags: [],
    undoStack: [],
    redoStack: [],
    scopeMismatch: false,
    unverifiedScope: false,
  };
}

/* ---------- UI Sections ---------- */

function renderHeader(): HTMLElement {
  const s = t();
  const refreshBtn = el(
    'button',
    {
      class: 'btn btn-icon',
      title: s.refreshTitle,
      'aria-label': s.refreshAria,
      disabled: !state.connected || !state.canServerTools || state.refreshing,
    },
    [
      el('span', {
        class: state.refreshing ? 'is-spinning' : undefined,
        'aria-hidden': 'true',
        text: '↻',
      }),
    ],
  );
  refreshBtn.addEventListener('click', () => {
    state.errorMsg = null;
    void fetchState({ showSpinner: true });
  });

  const actions: HTMLElement[] = [];
  if (!isGlobalView()) {
    const settingsBtn = el(
      'button',
      {
        class: `btn btn-icon${state.settingsOpen ? ' btn-icon-active' : ''}`,
        title: s.settingsBtnTitle,
        'aria-label': s.settingsBtnTitle,
        'aria-expanded': state.settingsOpen ? 'true' : 'false',
        disabled: !state.connected,
        text: '⚙',
      },
    );
    settingsBtn.addEventListener('click', () => {
      state.settingsOpen = !state.settingsOpen;
      state.settingsMsg = null;
      safeRender(false);
    });
    actions.push(settingsBtn);
  }
  actions.push(refreshBtn);

  return el('header', { class: 'header' }, [
    el('div', { class: 'header-left' }, [
      el('span', { class: 'brand-dot', 'aria-hidden': 'true', text: '✦' }),
      el('div', { class: 'header-title-group' }, [
        el('h1', { class: 'header-title', text: s.appName }),
        el('span', { class: 'version-pill', text: `v${PLUGIN_VERSION}` }),
      ]),
    ]),
    el('div', { class: 'header-actions' }, actions),
  ]);
}

function renderStatusBanner(): HTMLElement | null {
  const s = t();
  if (!state.statusMsg) return null;

  const kindClass =
    state.statusKind === 'ok'
      ? 'banner-ok'
      : state.statusKind === 'warn'
        ? 'banner-warn'
        : state.statusKind === 'error'
          ? 'banner-error'
          : 'banner-info';

  const children: (Node | string | false)[] = [
    el('div', { class: 'banner-row' }, [
      el('span', { text: state.statusMsg }),
      !state.pollTimedOut && !state.pending
        ? (() => {
            const dismiss = el('button', {
              class: 'btn btn-xs',
              text: s.dismissBtn,
              'aria-label': s.dismissBtn,
            });
            dismiss.addEventListener('click', () => {
              state.statusMsg = null;
              safeRender(false);
            });
            return dismiss;
          })()
        : false,
    ]),
  ];

  if (state.pollTimedOut) {
    const keepBtn = el('button', { class: 'btn btn-xs', text: s.keepCheckingBtn });
    keepBtn.addEventListener('click', () => {
      state.pollTimedOut = false;
      state.pending = true;
      state.statusKind = 'info';
      state.statusMsg = s.pendingRename;
      pollDeadline = Date.now() + POLL_TIMEOUT_MS;
      safeRender(false);
      scheduleNextPoll();
    });
    const dismissBtn = el('button', { class: 'btn btn-xs', text: s.dismissBtn });
    dismissBtn.addEventListener('click', () => {
      state.pollTimedOut = false;
      state.statusMsg = null;
      safeRender(false);
    });
    children.push(el('div', { class: 'banner-actions' }, [keepBtn, dismissBtn]));
  }

  return el('div', { class: `banner ${kindClass}`, role: 'status', 'aria-live': 'polite' }, children);
}

function renderInlineEditor(currentTitle: string): HTMLElement {
  const s = t();
  const sanitizedLen = sanitizeInputTitle(state.editDraft).length;
  const isNearLimit = sanitizedLen >= MAX_TITLE_LENGTH - 15;

  const input = el('input', {
    class: 'input',
    type: 'text',
    dir: 'auto',
    maxlength: MAX_TITLE_LENGTH,
    'data-focus-key': 'inline-edit',
    'aria-label': s.editAria,
    placeholder: s.editPlaceholder,
  }) as HTMLInputElement;
  input.value = state.editDraft;
  input.addEventListener('input', () => {
    state.editDraft = input.value;
    state.confirmResetTitle = false;
    const countNode = root.querySelector('[data-role="edit-count"]');
    if (countNode) {
      const len = input.value.length;
      countNode.textContent = s.charCount(len, MAX_TITLE_LENGTH);
      countNode.className = len >= MAX_TITLE_LENGTH - 15 ? 'char-count-near' : '';
    }
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      handleInlineEditSubmit(currentTitle);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      state.editing = false;
      state.confirmResetTitle = false;
      safeRender(false);
    }
  });

  const saveBtn = el('button', {
    class: 'btn btn-primary btn-sm',
    type: 'button',
    text: state.confirmResetTitle ? s.confirmResetBtn : s.saveBtn,
  });
  saveBtn.addEventListener('click', () => handleInlineEditSubmit(currentTitle));

  const cancelBtn = el('button', {
    class: 'btn btn-sm',
    type: 'button',
    text: s.cancelBtn,
  });
  cancelBtn.addEventListener('click', () => {
    state.editing = false;
    state.confirmResetTitle = false;
    safeRender(false);
  });

  if (state.focusEditOnNextRender) {
    state.focusEditOnNextRender = false;
    queueMicrotask(() => {
      const target = root.querySelector<HTMLInputElement>('input[data-focus-key="inline-edit"]');
      if (target) {
        target.focus();
        const end = target.value.length;
        target.setSelectionRange(end, end);
      }
    });
  }

  return el('div', { class: 'inline-editor' }, [
    el('div', { class: 'inline-edit-row' }, [
      input,
      el('div', { class: 'inline-edit-actions' }, [saveBtn, cancelBtn]),
    ]),
    el('div', { class: 'editor-meta' }, [
      el('span', {
        text: state.confirmResetTitle ? s.resetAutoConfirm : s.editPlaceholder,
      }),
      el('span', {
        'data-role': 'edit-count',
        class: isNearLimit ? 'char-count-near' : undefined,
        text: s.charCount(state.editDraft.length, MAX_TITLE_LENGTH),
      }),
    ]),
  ]);
}

function renderCandidatesCard(): HTMLElement | null {
  const s = t();
  const cand = state.pluginState.candidates;
  if (!cand || !Array.isArray(cand.options) || cand.options.length === 0) return null;
  if (state.activeConversationId && cand.conversationId !== state.activeConversationId) {
    return null;
  }

  const list = el('div', { class: 'candidate-list' });
  for (const opt of cand.options.slice(0, 4)) {
    const btn = el(
      'button',
      {
        class: 'candidate-btn',
        type: 'button',
        disabled: state.pending || !state.canMessage,
        title: s.candidateApplyTitle(opt.title),
      },
      [
        el('div', { class: 'candidate-top' }, [
          el('span', { class: 'candidate-label', text: opt.label }),
          opt.style ? el('span', { class: 'badge', text: opt.style }) : false,
        ]),
        el('span', { class: 'candidate-title' }, [makeBdi(opt.title)]),
      ],
    );
    btn.addEventListener('click', () => {
      const cmd = buildExactCommand(opt.title, {
        expectedConvId: cand.conversationId || state.activeConversationId || undefined,
      });
      void sendRenameCommand(cmd, s.pendingSave);
    });
    list.appendChild(btn);
  }

  return el('section', { class: 'card candidates-card', 'aria-label': s.candidatesTitle }, [
    el('div', { class: 'section-header' }, [
      el('h2', { class: 'section-title', text: `🎯 ${s.candidatesTitle}` }),
      makeRelTimeSpan(cand.createdAt, 'muted'),
    ]),
    el('div', { class: 'muted', text: s.candidatesSubtitle }),
    list,
  ]);
}

function renderStyleChips(): HTMLElement {
  const s = t();
  const presetDefs: Array<{ id: StylePreset; label: string }> = [
    { id: 'concise', label: s.chipShort },
    { id: 'conventional', label: s.chipConventional },
    { id: 'emoji', label: s.chipEmoji },
    { id: 'ticket', label: s.chipTicket },
  ];
  const langDefs: Array<{ id: 'en' | 'ru'; label: string }> = [
    { id: 'en', label: s.chipEn },
    { id: 'ru', label: s.chipRu },
  ];

  const row = el('div', { class: 'chip-row', role: 'group', 'aria-label': s.quickStyleLabel });

  for (const def of presetDefs) {
    const active = state.chips.preset === def.id;
    const chip = el('button', {
      class: `chip${active ? ' chip-active' : ''}`,
      type: 'button',
      'aria-pressed': active ? 'true' : 'false',
      disabled: state.pending,
      text: def.label,
    });
    chip.addEventListener('click', () => {
      state.chips.preset = active ? null : def.id;
      safeRender(false);
    });
    row.appendChild(chip);
  }

  for (const def of langDefs) {
    const active = state.chips.language === def.id;
    const chip = el('button', {
      class: `chip${active ? ' chip-active' : ''}`,
      type: 'button',
      'aria-pressed': active ? 'true' : 'false',
      disabled: state.pending,
      text: def.label,
    });
    chip.addEventListener('click', () => {
      state.chips.language = active ? null : def.id;
      safeRender(false);
    });
    row.appendChild(chip);
  }

  return row;
}

function renderHistorySection(opts: { scopeConvId?: string | null; defaultOpen?: boolean; showExport?: boolean }): HTMLElement {
  const s = t();
  const baseRecords = opts.scopeConvId
    ? state.pluginState.history.filter((r) => r.conversationId === opts.scopeConvId)
    : state.pluginState.history;

  const filtered = filterHistory(baseRecords, state.historyQuery, state.historySource);
  const visible = state.historyShowAll ? filtered : filtered.slice(0, HISTORY_COLLAPSED_LIMIT);

  const searchInput = el('input', {
    class: 'input input-has-clear',
    type: 'text',
    'data-focus-key': 'history-search',
    'aria-label': s.historySearchAria,
    placeholder: s.historySearchPlaceholder,
  }) as HTMLInputElement;
  searchInput.value = state.historyQuery;
  searchInput.addEventListener('input', () => {
    state.historyQuery = searchInput.value;
    safeRender(false);
  });

  const searchClearBtn = state.historyQuery
    ? (() => {
        const b = el('button', {
          class: 'input-clear-btn',
          type: 'button',
          'aria-label': s.clearHintAria,
          text: '×',
        });
        b.addEventListener('click', () => {
          state.historyQuery = '';
          safeRender(false);
        });
        return b;
      })()
    : false;

  const sourceSelect = el('select', {
    class: 'select',
    'data-focus-key': 'history-source',
    'aria-label': s.historySourceAll,
  }) as HTMLSelectElement;
  const sourceOptions: Array<{ value: string; label: string }> = [
    { value: 'all', label: s.historySourceAll },
    { value: 'manual', label: s.sourceLabels.manual },
    { value: 'auto', label: s.sourceLabels.auto },
    { value: 'pick', label: s.sourceLabels.pick },
    { value: 'undo', label: s.sourceLabels.undo },
    { value: 'redo', label: s.sourceLabels.redo },
    { value: 'batch', label: s.sourceLabels.batch },
    { value: 'organize', label: s.sourceLabels.organize },
  ];
  for (const so of sourceOptions) {
    const opt = el('option', { value: so.value, text: so.label }) as HTMLOptionElement;
    if (so.value === state.historySource) opt.selected = true;
    sourceSelect.appendChild(opt);
  }
  sourceSelect.addEventListener('change', () => {
    state.historySource = sourceSelect.value;
    safeRender(false);
  });

  const toolbarChildren: HTMLElement[] = [
    el('div', { class: 'input-group' }, [searchInput, searchClearBtn]),
    sourceSelect,
  ];

  const list = el('div', { class: 'history-list' });
  if (visible.length === 0) {
    list.appendChild(el('div', { class: 'muted', text: s.historyEmpty }));
  } else {
    for (const item of visible) {
      const srcLabel = s.sourceLabels[item.source] ?? item.source;
      const canRestore = state.canMessage && !state.pending && !isGlobalView();
      const rowActions: HTMLElement[] = [];

      if (canRestore) {
        const restoreBtn = el('button', {
          class: 'btn btn-xs',
          type: 'button',
          title: s.historyRestoreTitle,
          text: s.historyRestoreBtn,
        });
        restoreBtn.addEventListener('click', () => {
          const cmd = buildExactCommand(item.title, {
            expectedConvId: opts.scopeConvId ?? state.activeConversationId ?? undefined,
          });
          void sendRenameCommand(cmd, s.pendingSave);
        });
        rowActions.push(restoreBtn);
      }

      if (state.canServerTools) {
        const delBtn = el('button', {
          class: 'btn btn-xs',
          type: 'button',
          title: s.historyDeleteTitle,
          'aria-label': s.historyDeleteTitle,
          text: '×',
        });
        delBtn.addEventListener('click', () => void deleteHistoryEntry(item.id));
        rowActions.push(delBtn);
      }

      list.appendChild(
        el('div', { class: 'history-item' }, [
          el('div', { class: 'history-item-top' }, [
            el('div', { class: 'history-title' }, [
              item.title ? makeBdi(item.title) : s.autoSummary,
            ]),
            el('div', { class: 'history-actions' }, rowActions),
          ]),
          el('div', { class: 'history-meta' }, [
            el('span', { class: 'badge', text: srcLabel }),
            makeRelTimeSpan(item.updatedAt),
            el('span', {
              title: item.conversationId,
              text: item.conversationId.slice(0, 8),
            }),
            item.tags && item.tags.length > 0
              ? el('span', { text: item.tags.map((tg) => `#${tg}`).join(' ') })
              : false,
          ]),
        ]),
      );
    }
  }

  const footerLeft: HTMLElement[] = [];
  if (filtered.length > HISTORY_COLLAPSED_LIMIT) {
    const toggleAllBtn = el('button', {
      class: 'btn btn-xs',
      type: 'button',
      text: state.historyShowAll ? s.historyShowLess : s.historyShowAll(filtered.length),
    });
    toggleAllBtn.addEventListener('click', () => {
      state.historyShowAll = !state.historyShowAll;
      safeRender(false);
    });
    footerLeft.push(toggleAllBtn);
  }

  if (opts.showExport && baseRecords.length > 0) {
    const jsonBtn = el('button', {
      class: 'btn btn-xs',
      type: 'button',
      text: s.historyExportJson,
    });
    jsonBtn.addEventListener('click', () => {
      downloadFile(
        exportHistoryToJson(filtered),
        'chat-renamer-history.json',
        'application/json;charset=utf-8',
      );
    });
    const csvBtn = el('button', {
      class: 'btn btn-xs',
      type: 'button',
      text: s.historyExportCsv,
    });
    csvBtn.addEventListener('click', () => {
      downloadFile(
        exportHistoryToCsv(filtered, true),
        'chat-renamer-history.csv',
        'text/csv;charset=utf-8',
      );
    });
    footerLeft.push(jsonBtn, csvBtn);
  }

  const footerRight: HTMLElement[] = [];
  if (state.canServerTools && baseRecords.length > 0) {
    const clearBtn = el('button', {
      class: `btn btn-xs${state.confirmClearHistory ? ' btn-danger' : ''}`,
      type: 'button',
      text: state.confirmClearHistory
        ? s.historyClearConfirm
        : opts.scopeConvId
          ? s.historyClearChatBtn
          : s.historyClearBtn,
    });
    clearBtn.addEventListener('click', () => {
      if (!state.confirmClearHistory) {
        state.confirmClearHistory = true;
        if (clearConfirmTimer !== null) window.clearTimeout(clearConfirmTimer);
        clearConfirmTimer = window.setTimeout(() => {
          state.confirmClearHistory = false;
          safeRender(true);
        }, 4000);
        safeRender(false);
        return;
      }
      if (clearConfirmTimer !== null) window.clearTimeout(clearConfirmTimer);
      void clearHistory(opts.scopeConvId ?? undefined);
    });
    footerRight.push(clearBtn);
  }

  const body = el('div', { class: 'disclosure-body' }, [
    el('div', { class: 'history-toolbar' }, toolbarChildren),
    list,
    footerLeft.length > 0 || footerRight.length > 0
      ? el('div', { class: 'history-footer' }, [
          el('div', { class: 'banner-actions' }, footerLeft),
          el('div', { class: 'banner-actions' }, footerRight),
        ])
      : false,
  ]);

  if (opts.defaultOpen) {
    return el('section', { class: 'card', 'aria-label': s.recentHistory }, [
      el('div', { class: 'section-header' }, [
        el('h2', { class: 'section-title', text: s.recentHistory }),
        el('span', { class: 'badge', text: String(baseRecords.length) }),
      ]),
      el('div', { class: 'history-toolbar', style: 'padding-top:0' }, toolbarChildren),
      list,
      footerLeft.length > 0 || footerRight.length > 0
        ? el('div', { class: 'history-footer' }, [
            el('div', { class: 'banner-actions' }, footerLeft),
            el('div', { class: 'banner-actions' }, footerRight),
          ])
        : false,
    ]);
  }

  const details = el('details', {
    class: 'disclosure',
    open: state.historyOpen,
  }) as HTMLDetailsElement;
  details.addEventListener('toggle', () => {
    state.historyOpen = details.open;
  });
  details.appendChild(
    el('summary', {}, [
      el('span', { class: 'summary-left' }, [
        el('span', { class: 'chevron', 'aria-hidden': 'true', text: '▸' }),
        el('span', { text: s.recentHistory }),
      ]),
      el('span', { class: 'badge', text: String(baseRecords.length) }),
    ]),
  );
  details.appendChild(body);
  return details;
}

function renderSettingsForm(opts: { showWorkspaceBanner?: boolean } = {}): HTMLElement {
  const s = t();
  const d = state.settingsDraft;

  const markDirty = (): void => {
    state.settingsDraftDirty = true;
    state.settingsMsg = null;
  };

  const makeToggle = (
    title: string,
    hint: string | undefined,
    checked: boolean,
    focusKey: string,
    onChange: (val: boolean) => void,
  ): HTMLElement => {
    const cb = el('input', {
      type: 'checkbox',
      class: 'checkbox',
      'data-focus-key': focusKey,
      checked,
    }) as HTMLInputElement;
    cb.addEventListener('change', () => {
      markDirty();
      onChange(cb.checked);
    });
    return el('label', { class: 'toggle-row' }, [
      el('span', { class: 'toggle-text' }, [
        el('span', { class: 'toggle-title', text: title }),
        hint ? el('span', { class: 'toggle-hint', text: hint }) : false,
      ]),
      cb,
    ]);
  };

  const modeSelect = el('select', {
    class: 'select',
    'data-focus-key': 'set-mode',
  }) as HTMLSelectElement;
  const modes: Array<{ value: AutoRenameMode; label: string }> = [
    { value: 'topic_pivot', label: s.modeTopicPivot },
    { value: 'first_turn_only', label: s.modeFirstTurn },
    { value: 'periodic', label: s.modePeriodic },
  ];
  for (const m of modes) {
    const opt = el('option', { value: m.value, text: m.label }) as HTMLOptionElement;
    if (d.autoRename.mode === m.value) opt.selected = true;
    modeSelect.appendChild(opt);
  }
  modeSelect.addEventListener('change', () => {
    markDirty();
    d.autoRename.mode = modeSelect.value as AutoRenameMode;
  });

  const cadenceInput = el('input', {
    class: 'input',
    type: 'number',
    min: 1,
    max: 50,
    'data-focus-key': 'set-cadence',
  }) as HTMLInputElement;
  cadenceInput.value = String(d.autoRename.cadence);
  cadenceInput.addEventListener('input', () => {
    markDirty();
    d.autoRename.cadence = Number(cadenceInput.value) || 4;
  });

  const presetSelect = el('select', {
    class: 'select',
    'data-focus-key': 'set-preset',
  }) as HTMLSelectElement;
  const presets: Array<{ value: StylePreset; label: string }> = [
    { value: 'concise', label: s.presetConcise },
    { value: 'conventional', label: s.presetConventional },
    { value: 'emoji', label: s.presetEmoji },
    { value: 'ticket', label: s.presetTicket },
    { value: 'custom', label: s.presetCustom },
  ];
  for (const p of presets) {
    const opt = el('option', { value: p.value, text: p.label }) as HTMLOptionElement;
    if (d.style.preset === p.value) opt.selected = true;
    presetSelect.appendChild(opt);
  }
  presetSelect.addEventListener('change', () => {
    markDirty();
    d.style.preset = presetSelect.value as StylePreset;
  });

  const langSelect = el('select', {
    class: 'select',
    'data-focus-key': 'set-lang',
  }) as HTMLSelectElement;
  const langs: Array<{ value: LanguagePref; label: string }> = [
    { value: 'auto', label: s.langAuto },
    { value: 'en', label: 'EN' },
    { value: 'ru', label: 'RU' },
    { value: 'de', label: 'DE' },
    { value: 'fr', label: 'FR' },
    { value: 'es', label: 'ES' },
    { value: 'zh', label: 'ZH' },
    { value: 'ja', label: 'JA' },
  ];
  for (const l of langs) {
    const opt = el('option', { value: l.value, text: l.label }) as HTMLOptionElement;
    if (d.style.language === l.value) opt.selected = true;
    langSelect.appendChild(opt);
  }
  langSelect.addEventListener('change', () => {
    markDirty();
    d.style.language = langSelect.value as LanguagePref;
  });

  const maxWordsInput = el('input', {
    class: 'input',
    type: 'number',
    min: 2,
    max: 15,
    'data-focus-key': 'set-max-words',
  }) as HTMLInputElement;
  maxWordsInput.value = String(d.style.maxWords);
  maxWordsInput.addEventListener('input', () => {
    markDirty();
    d.style.maxWords = Number(maxWordsInput.value) || 6;
  });

  const tplInput = el('input', {
    class: 'input',
    type: 'text',
    'data-focus-key': 'set-template',
    placeholder: s.settingsCustomTemplatePlaceholder,
  }) as HTMLInputElement;
  tplInput.value = d.style.customTemplate;
  tplInput.addEventListener('input', () => {
    markDirty();
    d.style.customTemplate = tplInput.value;
  });

  const taxonomyInput = el('input', {
    class: 'input',
    type: 'text',
    'data-focus-key': 'set-taxonomy',
    placeholder: s.settingsTaxonomyPlaceholder,
  }) as HTMLInputElement;
  taxonomyInput.value = d.autoTag.taxonomy.join(', ');
  taxonomyInput.addEventListener('input', () => {
    markDirty();
    d.autoTag.taxonomy = taxonomyInput.value.split(',').map((item) => item.trim());
  });

  const uiLocaleSelect = el('select', {
    class: 'select',
    'data-focus-key': 'set-ui-locale',
  }) as HTMLSelectElement;
  const uiLocales: Array<{ value: LocalePref; label: string }> = [
    { value: 'auto', label: s.langAuto },
    { value: 'en', label: 'English (EN)' },
    { value: 'ru', label: 'Русский (RU)' },
  ];
  for (const ul of uiLocales) {
    const opt = el('option', { value: ul.value, text: ul.label }) as HTMLOptionElement;
    if (d.ui.locale === ul.value) opt.selected = true;
    uiLocaleSelect.appendChild(opt);
  }
  uiLocaleSelect.addEventListener('change', () => {
    markDirty();
    d.ui.locale = uiLocaleSelect.value as LocalePref;
  });

  const saveBtn = el('button', {
    class: 'btn btn-primary btn-sm',
    type: 'button',
    disabled: state.settingsSaving || !state.canServerTools,
    text: state.settingsSaving ? s.settingsSaving : s.settingsSaveBtn,
  });
  saveBtn.addEventListener('click', () => void saveSettings());

  const msgNode = state.settingsMsg
    ? el('div', {
        class: `banner ${
          state.settingsMsgKind === 'ok'
            ? 'banner-ok'
            : state.settingsMsgKind === 'error'
              ? 'banner-error'
              : 'banner-info'
        }`,
        role: 'status',
        text: state.settingsMsg,
      })
    : false;

  return el('div', { class: 'settings-grid' }, [
    opts.showWorkspaceBanner !== false && state.workspaceConfigActive
      ? el('div', { class: 'banner banner-info', text: s.workspaceOverrideBadge })
      : false,
    makeToggle(
      s.settingsAutoRename,
      s.settingsAutoRenameHint,
      d.autoRename.enabled,
      'set-auto-enabled',
      (val) => {
        d.autoRename.enabled = val;
      },
    ),
    el('div', { class: 'settings-row-2' }, [
      el('label', { class: 'field' }, [
        el('span', { class: 'field-label', text: s.settingsMode }),
        modeSelect,
      ]),
      el('label', { class: 'field' }, [
        el('span', { class: 'field-label', text: s.settingsCadence }),
        cadenceInput,
      ]),
    ]),
    makeToggle(
      s.settingsRespectManual,
      undefined,
      d.autoRename.respectManualTitle,
      'set-respect-manual',
      (val) => {
        d.autoRename.respectManualTitle = val;
      },
    ),
    el('div', { class: 'settings-row-2' }, [
      el('label', { class: 'field' }, [
        el('span', { class: 'field-label', text: s.settingsPreset }),
        presetSelect,
      ]),
      el('label', { class: 'field' }, [
        el('span', { class: 'field-label', text: s.settingsLanguage }),
        langSelect,
      ]),
      el('label', { class: 'field' }, [
        el('span', { class: 'field-label', text: s.settingsMaxWords }),
        maxWordsInput,
      ]),
    ]),
    el('label', { class: 'field' }, [
      el('span', { class: 'field-label', text: s.settingsCustomTemplate }),
      tplInput,
    ]),
    makeToggle(s.settingsAutoTag, undefined, d.autoTag.enabled, 'set-autotag', (val) => {
      d.autoTag.enabled = val;
    }),
    el('label', { class: 'field' }, [
      el('span', { class: 'field-label', text: s.settingsTaxonomy }),
      taxonomyInput,
    ]),
    el('label', { class: 'field' }, [
      el('span', { class: 'field-label', text: s.settingsUiLocale }),
      uiLocaleSelect,
    ]),
    msgNode,
    el('div', { class: 'banner-actions' }, [saveBtn]),
  ]);
}

function renderAuxPane(): HTMLElement[] {
  const s = t();
  const nodes: HTMLElement[] = [];
  const info = getActiveTitleAndMeta();

  if (info.scopeMismatch && state.pluginState.lastRename) {
    nodes.push(
      el('div', {
        class: 'banner banner-warn',
        role: 'alert',
        text: s.scopeMismatchWarning(
          info.convId!.slice(0, 8),
          state.pluginState.lastRename.conversationId.slice(0, 8),
        ),
      }),
    );
  } else if (info.unverifiedScope) {
    nodes.push(
      el('div', {
        class: 'banner banner-warn',
        role: 'alert',
        text: s.unverifiedScopeWarning,
      }),
    );
  }

  const card = el('section', { class: 'card' });

  // Active Chat Scope Row
  if (info.convId || info.title) {
    const metaLeft: (Node | false)[] = [];
    if (info.source) {
      metaLeft.push(
        el('span', {
          class: `badge${info.source === 'manual' || info.source === 'pick' ? ' badge-accent' : ''}`,
          text: s.sourceLabels[info.source] ?? info.source,
        }),
      );
    }
    if (info.locked) {
      metaLeft.push(el('span', { class: 'badge badge-warn', text: `🔒 ${s.lockedBadge}` }));
    }
    if (info.updatedAt) {
      metaLeft.push(makeRelTimeSpan(info.updatedAt));
    }

    const metaRight: (Node | false)[] = [];
    if (info.convId) {
      const idKey = `id-${info.convId}`;
      const idBtn = el('button', {
        class: 'id-chip',
        type: 'button',
        title: s.copyIdTitle,
        text: state.copiedKey === idKey ? s.copiedLabel : info.convId.slice(0, 8),
      });
      idBtn.addEventListener('click', () => void copyText(info.convId!, idKey));
      metaRight.push(idBtn);

      if (state.canServerTools) {
        const lockBtn = el('button', {
          class: `btn btn-icon btn-xs${info.locked ? ' btn-icon-active' : ''}`,
          type: 'button',
          title: info.locked ? s.unlockTitle : s.lockTitle,
          'aria-label': s.lockAria(info.locked),
          'aria-pressed': info.locked ? 'true' : 'false',
          text: info.locked ? '🔒' : '🔓',
        });
        lockBtn.addEventListener('click', () => void toggleConversationLock());
        metaRight.push(lockBtn);
      }
    }

    card.appendChild(
      el('div', { class: 'meta-row' }, [
        el('div', { class: 'meta-left' }, metaLeft),
        el('div', { class: 'meta-right' }, metaRight),
      ]),
    );
  }

  if (state.editing) {
    card.appendChild(renderInlineEditor(info.title));
  } else if (info.title) {
    card.appendChild(el('div', { class: 'target-title' }, [makeBdi(info.title)]));
    if (info.previousTitle) {
      card.appendChild(
        el('div', { class: 'target-prev' }, [
          el('span', { text: s.wasLabel('') }),
          makeBdi(info.previousTitle),
        ]),
      );
    }
    if (info.tags.length > 0) {
      card.appendChild(
        el(
          'div',
          { class: 'tag-row' },
          info.tags.map((tg) => el('span', { class: 'tag-pill', text: `#${tg}` })),
        ),
      );
    }
  } else {
    card.appendChild(el('div', { class: 'target-intro', text: s.intro }));
  }

  // Style chips
  card.appendChild(renderStyleChips());

  // Hint input with clear button
  const hintInput = el('input', {
    class: 'input input-has-clear',
    type: 'text',
    dir: 'auto',
    maxlength: MAX_HINT_LENGTH,
    'data-focus-key': 'hint',
    'aria-label': s.hintLabel,
    placeholder: s.hintPlaceholder,
  }) as HTMLInputElement;
  hintInput.value = state.hint;
  hintInput.disabled = state.pending;
  hintInput.addEventListener('input', () => {
    state.hint = hintInput.value;
    const clearNode = root.querySelector<HTMLButtonElement>('button[data-role="hint-clear"]');
    if (clearNode) clearNode.hidden = !state.hint;
  });
  hintInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !state.pending && state.canMessage) {
      e.preventDefault();
      void sendRenameCommand(buildActiveRenameCommand(), s.pendingRename);
    }
  });

  const hintClear = el('button', {
    class: 'input-clear-btn',
    type: 'button',
    'data-role': 'hint-clear',
    'aria-label': s.clearHintAria,
    hidden: !state.hint,
    text: '×',
  });
  hintClear.addEventListener('click', () => {
    state.hint = '';
    safeRender(false);
  });

  card.appendChild(el('div', { class: 'input-group' }, [hintInput, hintClear]));

  // Primary actions
  const renameBtn = el(
    'button',
    {
      class: 'btn btn-primary btn-lg',
      type: 'button',
      disabled: state.pending || !state.canMessage,
    },
    [
      state.pending ? el('span', { class: 'spinner', 'aria-hidden': 'true' }) : el('span', { 'aria-hidden': 'true', text: '✨' }),
      el('span', { text: state.pending ? s.renamingBtn : s.renameBtn }),
    ],
  );
  renameBtn.addEventListener('click', () => {
    void sendRenameCommand(buildActiveRenameCommand(), s.pendingRename);
  });

  const pickBtn = el('button', {
    class: 'btn btn-lg',
    type: 'button',
    title: s.pickTitle,
    disabled: state.pending || !state.canMessage,
    text: `🎯 ${s.pickBtn}`,
  });
  pickBtn.addEventListener('click', () => {
    void sendRenameCommand(buildActiveRenameCommand({ pick: true }), s.pendingPick);
  });

  card.appendChild(el('div', { class: 'primary-actions' }, [renameBtn, pickBtn]));

  if (state.canUpdateContext) {
    const attachBtn = el('button', {
      class: 'btn btn-sm',
      type: 'button',
      title: s.attachContextTitle,
      disabled: state.pending,
      text: `📎 ${s.attachContextBtn}`,
    });
    attachBtn.addEventListener('click', () => void attachHintToContext());
    card.appendChild(attachBtn);
  }

  // Secondary actions
  const canUndo = info.undoStack.length > 0 && !info.unverifiedScope;
  const canRedo = info.redoStack.length > 0 && !info.unverifiedScope;
  const latestUndo = info.undoStack[info.undoStack.length - 1];
  const latestRedo = info.redoStack[info.redoStack.length - 1];

  const regenBtn = el('button', {
    class: 'btn btn-sm',
    type: 'button',
    disabled: state.pending || !state.canMessage,
    text: s.regenBtn,
  });
  regenBtn.addEventListener('click', () => {
    void sendRenameCommand(
      buildActiveRenameCommand({ regenerateFrom: info.title || undefined }),
      s.pendingRegen,
    );
  });

  const undoBtn = el('button', {
    class: 'btn btn-sm',
    type: 'button',
    disabled: state.pending || !state.canMessage || !canUndo,
    title: canUndo
      ? s.undoTitle(latestUndo?.previousTitle || s.autoSummary)
      : s.noUndoTitle,
    text: canRedo ? `${s.undoBtn} (${info.undoStack.length})` : s.undoBtn,
  });
  undoBtn.addEventListener('click', () => {
    if (!canUndo || !latestUndo) return;
    const cmd = buildExactCommand(latestUndo.previousTitle, {
      undo: true,
      expectedConvId: info.convId ?? undefined,
    });
    void sendRenameCommand(cmd, s.pendingUndo);
  });

  const redoBtn = el('button', {
    class: 'btn btn-sm',
    type: 'button',
    disabled: state.pending || !state.canMessage || !canRedo,
    title: canRedo ? s.redoTitle(latestRedo?.title || s.autoSummary) : s.noRedoTitle,
    text: s.redoBtn,
  });
  redoBtn.addEventListener('click', () => {
    if (!canRedo || !latestRedo) return;
    const cmd = buildExactCommand(latestRedo.title, {
      redo: true,
      expectedConvId: info.convId ?? undefined,
    });
    void sendRenameCommand(cmd, s.pendingRedo);
  });

  const editBtn = el('button', {
    class: 'btn btn-sm',
    type: 'button',
    disabled: state.pending || !state.canMessage || info.unverifiedScope,
    text: s.editBtn,
  });
  editBtn.addEventListener('click', () => {
    state.editing = !state.editing;
    state.confirmResetTitle = false;
    if (state.editing) {
      state.editDraft = info.title || '';
      state.focusEditOnNextRender = true;
    }
    safeRender(false);
  });

  const organizeBtn = el('button', {
    class: 'btn btn-sm',
    type: 'button',
    title: s.organizeTitle,
    disabled: state.pending || !state.canMessage,
    text: s.organizeBtn,
  });
  organizeBtn.addEventListener('click', () => {
    void sendRenameCommand(buildActiveRenameCommand({ organize: true }), s.pendingOrganize);
  });

  card.appendChild(
    el('div', { class: 'btn-row' }, [regenBtn, undoBtn, redoBtn, editBtn, organizeBtn]),
  );

  nodes.push(card);

  const candCard = renderCandidatesCard();
  if (candCard) nodes.push(candCard);

  const statusBanner = renderStatusBanner();
  if (statusBanner) nodes.push(statusBanner);

  if (state.settingsOpen) {
    const settingsCard = el('section', { class: 'card', 'aria-label': s.settingsHeading }, [
      el('div', { class: 'section-header' }, [
        el('h2', { class: 'section-title', text: `⚙ ${s.settingsHeading}` }),
        state.workspaceConfigActive
          ? el('span', { class: 'badge badge-info', text: s.workspaceOverrideBadge })
          : false,
      ]),
      renderSettingsForm({ showWorkspaceBanner: false }),
    ]);
    nodes.push(settingsCard);
  }

  nodes.push(
    renderHistorySection({
      scopeConvId: state.activeConversationId ?? null,
      defaultOpen: false,
      showExport: false,
    }),
  );

  nodes.push(el('div', { class: 'shortcuts-hint', text: s.shortcutsHint }));

  return nodes;
}

function renderInventoryCard(): HTMLElement {
  const s = t();
  const inv = state.pluginState.inventory;

  if (!inv) {
    return el('section', { class: 'card', 'aria-label': s.inventoryHeading }, [
      el('h2', { class: 'section-title', text: s.inventoryHeading }),
      el('div', { class: 'muted', text: s.inventoryEmpty }),
    ]);
  }

  const taggedCount = inv.conversations.filter((c) => c.tags && c.tags.length > 0).length;
  const pinnedCount = inv.conversations.filter((c) => c.pinned).length;
  const archivedCount = inv.conversations.filter((c) => c.archived).length;

  const q = state.inventoryQuery.trim().toLowerCase();
  const filtered = q
    ? inv.conversations.filter((c) => {
        const hay = `${c.title} ${c.conversationId} ${c.summary ?? ''} ${(c.tags ?? []).join(' ')}`.toLowerCase();
        return hay.includes(q);
      })
    : inv.conversations;

  const search = el('input', {
    class: 'input',
    type: 'text',
    'data-focus-key': 'inventory-search',
    'aria-label': s.inventorySearchPlaceholder,
    placeholder: s.inventorySearchPlaceholder,
  }) as HTMLInputElement;
  search.value = state.inventoryQuery;
  search.addEventListener('input', () => {
    state.inventoryQuery = search.value;
    safeRender(false);
  });

  const list = el('div', { class: 'inventory-list' });
  for (const item of filtered.slice(0, 60)) {
    const flags: HTMLElement[] = [];
    if (item.pinned) flags.push(el('span', { class: 'badge badge-accent', text: s.inventoryFlagPinned }));
    if (item.starred) flags.push(el('span', { class: 'badge badge-warn', text: s.inventoryFlagStarred }));
    if (item.archived) flags.push(el('span', { class: 'badge', text: s.inventoryFlagArchived }));

    list.appendChild(
      el('div', { class: 'inventory-item' }, [
        el('div', { class: 'inventory-title' }, [
          item.title ? makeBdi(item.title) : s.autoSummary,
        ]),
        el('div', { class: 'history-meta' }, [
          el('span', { title: item.conversationId, text: item.conversationId.slice(0, 8) }),
          ...flags,
          item.updateTime ? makeRelTimeSpan(item.updateTime) : false,
        ]),
        item.tags && item.tags.length > 0
          ? el(
              'div',
              { class: 'tag-row' },
              item.tags.map((tg) => el('span', { class: 'tag-pill', text: `#${tg}` })),
            )
          : false,
      ]),
    );
  }

  return el('section', { class: 'card', 'aria-label': s.inventoryHeading }, [
    el('div', { class: 'section-header' }, [
      el('h2', { class: 'section-title', text: s.inventoryHeading }),
      el('span', { class: 'muted' }, [
        el('span', { text: s.inventoryLastSynced('') }),
        makeRelTimeSpan(inv.syncedAt),
      ]),
    ]),
    el('div', { class: 'kpi-grid' }, [
      el('div', { class: 'kpi-card' }, [
        el('span', { class: 'kpi-value', text: String(inv.totalCount) }),
        el('span', { class: 'kpi-label', text: s.inventoryStatTotal }),
      ]),
      el('div', { class: 'kpi-card' }, [
        el('span', { class: 'kpi-value', text: String(inv.untitledCount) }),
        el('span', { class: 'kpi-label', text: s.inventoryStatUntitled }),
      ]),
      el('div', { class: 'kpi-card' }, [
        el('span', { class: 'kpi-value', text: String(taggedCount) }),
        el('span', { class: 'kpi-label', text: s.inventoryStatTagged }),
      ]),
      el('div', { class: 'kpi-card' }, [
        el('span', { class: 'kpi-value', text: String(pinnedCount) }),
        el('span', { class: 'kpi-label', text: s.inventoryStatPinned }),
      ]),
      el('div', { class: 'kpi-card' }, [
        el('span', { class: 'kpi-value', text: String(archivedCount) }),
        el('span', { class: 'kpi-label', text: s.inventoryStatArchived }),
      ]),
    ]),
    search,
    list,
  ]);
}

function renderGlobalHub(): HTMLElement[] {
  const s = t();

  const copyTidyBtn = el('button', {
    class: 'btn btn-sm',
    type: 'button',
    text: state.copiedKey === 'cmd-tidy' ? s.copiedLabel : `${s.copyBtn} /tidy-chats`,
  });
  copyTidyBtn.addEventListener('click', () => void copyText('/tidy-chats', 'cmd-tidy'));

  const copyRenameBtn = el('button', {
    class: 'btn btn-sm',
    type: 'button',
    text: state.copiedKey === 'cmd-rename' ? s.copiedLabel : `${s.copyBtn} /rename-ai`,
  });
  copyRenameBtn.addEventListener('click', () => void copyText('/rename-ai', 'cmd-rename'));

  const notice = el('div', { class: 'banner banner-info' }, [
    el('strong', { text: s.globalModeTitle }),
    el('span', { text: s.globalModeBody }),
    el('div', { class: 'banner-actions' }, [copyTidyBtn, copyRenameBtn]),
  ]);

  const leftCol = el('div', { class: 'hub-col' }, [
    renderInventoryCard(),
    renderHistorySection({
      scopeConvId: null,
      defaultOpen: true,
      showExport: true,
    }),
  ]);

  const rightCol = el('div', { class: 'hub-col' }, [
    el('section', { class: 'card', 'aria-label': s.settingsHeading }, [
      el('div', { class: 'section-header' }, [
        el('h2', { class: 'section-title', text: `⚙ ${s.settingsHeading}` }),
        state.workspaceConfigActive
          ? el('span', { class: 'badge badge-info', text: s.workspaceOverrideBadge })
          : false,
      ]),
      renderSettingsForm({ showWorkspaceBanner: false }),
    ]),
  ]);

  const grid = el('div', { class: 'hub-grid' }, [leftCol, rightCol]);
  return [notice, grid];
}

function render(): void {
  const s = t();

  // Capture focus, selection, and scroll before replacing DOM.
  const active = document.activeElement;
  const focusKey = active instanceof HTMLElement ? active.dataset.focusKey : undefined;
  let selStart: number | null = null;
  let selEnd: number | null = null;
  let selDir: 'forward' | 'backward' | 'none' = 'none';
  if (active instanceof HTMLInputElement && active.type === 'text') {
    selStart = active.selectionStart;
    selEnd = active.selectionEnd;
    selDir = active.selectionDirection ?? 'none';
  }
  const scrollY = window.scrollY;

  const globalMode = isGlobalView();
  const wrap = el('div', { class: `app${globalMode ? ' app-global' : ''}` });

  wrap.appendChild(renderHeader());

  if (state.connectError) {
    const retryBtn = el('button', {
      class: 'btn btn-primary btn-sm',
      type: 'button',
      text: s.retryBtn,
    });
    retryBtn.addEventListener('click', () => void initConnection());

    wrap.appendChild(
      el('div', { class: 'banner banner-error', role: 'alert' }, [
        el('strong', { text: s.connectErrorTitle }),
        el('span', { text: state.connectError }),
        el('div', { class: 'banner-actions' }, [retryBtn]),
      ]),
    );
    root.replaceChildren(wrap);
    return;
  }

  if (!state.connected) {
    wrap.appendChild(
      el('div', { class: 'banner banner-info', role: 'status', 'aria-live': 'polite', text: s.connecting }),
    );
    root.replaceChildren(wrap);
    return;
  }

  if (state.errorMsg) {
    const dismissErr = el('button', {
      class: 'btn btn-xs',
      type: 'button',
      text: s.dismissBtn,
    });
    dismissErr.addEventListener('click', () => {
      state.errorMsg = null;
      safeRender(false);
    });
    wrap.appendChild(
      el('div', { class: 'banner banner-error', role: 'alert' }, [
        el('div', { class: 'banner-row' }, [
          el('span', { text: state.errorMsg }),
          dismissErr,
        ]),
      ]),
    );
  }

  const content = globalMode ? renderGlobalHub() : renderAuxPane();
  for (const node of content) {
    wrap.appendChild(node);
  }

  root.replaceChildren(wrap);

  // Restore focus & selection without triggering select().
  if (focusKey) {
    const next = root.querySelector<HTMLElement>(`[data-focus-key="${focusKey}"]`);
    if (next) {
      suppressBackgroundRender = true;
      next.focus({ preventScroll: true });
      if (next instanceof HTMLInputElement && next.type === 'text' && selStart !== null && selEnd !== null) {
        try {
          next.setSelectionRange(selStart, selEnd, selDir);
        } catch {
          // Ignore selection errors for unsupported input states.
        }
      }
      suppressBackgroundRender = false;
    }
  }
  if (scrollY > 0) {
    window.scrollTo(0, scrollY);
  }
}

/* ---------- Events & Lifecycle ---------- */

document.addEventListener('focusout', () => {
  queueMicrotask(() => {
    if (deferredRenderAfterBlur && !isUserTyping()) {
      deferredRenderAfterBlur = false;
      render();
    }
  });
});

document.addEventListener('keydown', (e) => {
  const typing = isUserTyping();

  if (e.key === 'Escape') {
    if (state.editing) {
      e.preventDefault();
      state.editing = false;
      state.confirmResetTitle = false;
      safeRender(false);
      return;
    }
    if (state.settingsOpen && !isGlobalView()) {
      e.preventDefault();
      state.settingsOpen = false;
      safeRender(false);
    }
    return;
  }

  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && !isGlobalView() && state.canMessage && !state.pending) {
    e.preventDefault();
    void sendRenameCommand(buildActiveRenameCommand(), t().pendingRename);
    return;
  }

  if (typing || e.ctrlKey || e.metaKey || e.altKey) return;

  if ((e.key === 'e' || e.key === 'E') && !isGlobalView() && state.canMessage && !state.pending) {
    const info = getActiveTitleAndMeta();
    if (!info.unverifiedScope) {
      e.preventDefault();
      state.editing = true;
      state.confirmResetTitle = false;
      state.editDraft = info.title || '';
      state.focusEditOnNextRender = true;
      safeRender(false);
    }
  } else if ((e.key === 'r' || e.key === 'R') && state.connected && state.canServerTools && !state.refreshing) {
    e.preventDefault();
    void fetchState({ showSpinner: true });
  }
});

function handleVisibilityOrFocusRefresh(): void {
  if (!state.connected || !state.canServerTools) return;
  const now = Date.now();
  if (now - lastFocusRefreshAt < FOCUS_REFRESH_DEBOUNCE_MS) return;
  lastFocusRefreshAt = now;
  void fetchState({ isBackground: true });
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    handleVisibilityOrFocusRefresh();
  }
});

window.addEventListener('focus', handleVisibilityOrFocusRefresh);

// Register MCP App handlers BEFORE app.connect().
app.ontoolinput = (params) => {
  const args = params.arguments as Record<string, unknown> | undefined;
  if (!args) return;
  if (args.view === 'aux_pane' || args.view === 'global') {
    state.view = args.view;
  }
  if (typeof args.conversationId === 'string' && args.conversationId.trim()) {
    const convId = args.conversationId.trim();
    state.pinnedConversationId = convId;
    state.activeConversationId = convId;
  }
};

app.ontoolresult = (result) => {
  if (result.isError) {
    state.errorMsg = t().toolError(
      extractToolErrorText(result as { content?: Array<{ type?: string; text?: string }> }),
    );
    safeRender(false);
    return;
  }
  if (applySnapshot(result.structuredContent)) {
    safeRender(true);
  }
};

app.ontoolcancelled = () => {
  stopPolling();
  state.pending = false;
  state.pollTimedOut = false;
  state.statusKind = 'warn';
  state.statusMsg = t().toolCancelled;
  safeRender(false);
};

app.onhostcontextchanged = (ctx) => {
  applyThemeAndLocale(ctx);
  safeRender(true);
};

async function initConnection(): Promise<void> {
  state.connecting = true;
  state.connectError = null;
  render();

  try {
    await app.connect();
    const caps = app.getHostCapabilities();
    state.connected = true;
    state.connecting = false;
    state.canServerTools = Boolean(caps?.serverTools);
    state.canMessage = Boolean(caps?.message);
    if (!state.canMessage) {
      state.view = 'global';
    }
    state.canUpdateContext = Boolean(caps?.updateModelContext);
    applyThemeAndLocale();

    if (relTimeTimer === null) {
      relTimeTimer = window.setInterval(() => updateRelativeTimestampsInPlace(), REL_TIME_TICK_MS);
    }

    if (state.canServerTools) {
      await fetchState({ showSpinner: false });
    }
    render();
  } catch (err) {
    state.connected = false;
    state.connecting = false;
    state.connectError = err instanceof Error ? err.message : String(err);
    render();
  }
}

void initConnection();

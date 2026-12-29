import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import {
  atomicWriteJson,
  backupCorruptFile,
  getConfigFilePath,
  getHookStateFilePath,
  getStateFilePath,
  resolveDataDir,
} from './paths.js';
import {
  DEFAULT_CONFIG,
  MAX_CONVERSATIONS,
  MAX_HISTORY,
  MAX_TITLE_LENGTH,
  MAX_UNDO_DEPTH,
  type AppViewSnapshot,
  type AutoRenameMode,
  type CandidateSet,
  type ConversationRenameState,
  type HookState,
  type HookStateEntry,
  type InventoryItem,
  type InventorySnapshot,
  type LanguagePref,
  type PluginConfig,
  type PluginState,
  type RenameRecord,
  type RenameSource,
  type StylePreset,
  type TitleCandidate,
  type WorkspaceConfigOverride,
} from './types.js';

const CONTROL_CHARS_RE = /[\x00-\x1F\x7F]/g;
const LINE_BREAK_OR_TAB_RE = /[\r\n\t]+/g;
const BIDI_OVERRIDE_RE = /[\u202A-\u202E\u2066-\u2069]/g;
const CONSECUTIVE_SPACES_RE = / {2,}/g;

const MAX_ID_LENGTH = 128;
const MAX_TAGS = 20;
const MAX_TAG_LENGTH = 40;
const MAX_CANDIDATES = 6;
const MAX_CANDIDATE_LABEL_LENGTH = 40;
const MAX_STYLE_LABEL_LENGTH = 40;
const MAX_INVENTORY_ITEMS = 500;
const MAX_SUMMARY_LENGTH = 300;
const MAX_RUN_STATE_LENGTH = 40;
const MAX_UPDATE_TIME_LENGTH = 64;
const MAX_CUSTOM_TEMPLATE_LENGTH = 200;

const VALID_RENAME_SOURCES = new Set<RenameSource>([
  'auto',
  'manual',
  'undo',
  'redo',
  'pick',
  'batch',
  'organize',
]);

const VALID_AUTO_RENAME_MODES = new Set<AutoRenameMode>([
  'first_turn_only',
  'topic_pivot',
  'periodic',
]);

const VALID_STYLE_PRESETS = new Set<StylePreset>([
  'concise',
  'conventional',
  'emoji',
  'ticket',
  'custom',
]);

const VALID_LANGUAGES = new Set<LanguagePref>([
  'auto',
  'en',
  'ru',
  'de',
  'fr',
  'es',
  'zh',
  'ja',
]);

const VALID_UI_LOCALES = new Set<'auto' | 'en' | 'ru'>(['auto', 'en', 'ru']);

const UNTITLED_PATTERNS = /^(untitled|new chat|new conversation)$/i;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function getEffectiveDataDir(overrideDataDir?: string): string {
  return overrideDataDir ?? resolveDataDir(process.argv.slice(2), process.env);
}

export function getResolvedDataDir(): string {
  return resolveDataDir(process.argv.slice(2), process.env);
}

export function sanitizeId(raw: string): string {
  if (typeof raw !== 'string') {
    throw new Error('ID must be a non-empty string.');
  }
  const cleaned = raw
    .replace(CONTROL_CHARS_RE, '')
    .replace(BIDI_OVERRIDE_RE, '')
    .trim()
    .slice(0, MAX_ID_LENGTH);
  if (!cleaned) {
    throw new Error('ID must not be empty.');
  }
  return cleaned;
}

export function sanitizeTitle(raw: string): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(LINE_BREAK_OR_TAB_RE, ' ')
    .replace(CONTROL_CHARS_RE, '')
    .replace(BIDI_OVERRIDE_RE, '')
    .replace(CONSECUTIVE_SPACES_RE, ' ')
    .trim()
    .slice(0, MAX_TITLE_LENGTH);
}

export function sanitizeTags(tags?: string[]): string[] {
  if (!Array.isArray(tags)) return [];
  const seen = new Set<string>();
  const result: string[] = [];

  for (const rawTag of tags) {
    if (typeof rawTag !== 'string') continue;
    const cleaned = rawTag
      .replace(LINE_BREAK_OR_TAB_RE, ' ')
      .replace(CONTROL_CHARS_RE, '')
      .replace(BIDI_OVERRIDE_RE, '')
      .replace(CONSECUTIVE_SPACES_RE, ' ')
      .trim()
      .toLowerCase()
      .slice(0, MAX_TAG_LENGTH);
    if (!cleaned || seen.has(cleaned)) continue;
    seen.add(cleaned);
    result.push(cleaned);
    if (result.length >= MAX_TAGS) break;
  }

  return result;
}

function sanitizeShortText(raw: unknown, maxLen: number): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const cleaned = raw
    .replace(LINE_BREAK_OR_TAB_RE, ' ')
    .replace(CONTROL_CHARS_RE, '')
    .replace(BIDI_OVERRIDE_RE, '')
    .replace(CONSECUTIVE_SPACES_RE, ' ')
    .trim()
    .slice(0, maxLen);
  return cleaned.length > 0 ? cleaned : undefined;
}

function sanitizeOptionalId(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const cleaned = raw
    .replace(CONTROL_CHARS_RE, '')
    .replace(BIDI_OVERRIDE_RE, '')
    .trim()
    .slice(0, MAX_ID_LENGTH);
  return cleaned.length > 0 ? cleaned : undefined;
}

function emptyState(): PluginState {
  return {
    schemaVersion: 2,
    lastRename: null,
    conversations: {},
    history: [],
    candidates: null,
    inventory: null,
  };
}

function cloneDefaultConfig(): PluginConfig {
  return {
    schemaVersion: 1,
    autoRename: { ...DEFAULT_CONFIG.autoRename },
    style: { ...DEFAULT_CONFIG.style },
    autoTag: {
      enabled: DEFAULT_CONFIG.autoTag.enabled,
      taxonomy: [...DEFAULT_CONFIG.autoTag.taxonomy],
    },
    ui: { ...DEFAULT_CONFIG.ui },
  };
}

function normalizeSource(raw: unknown, isUndo: boolean): RenameSource {
  if (typeof raw === 'string' && VALID_RENAME_SOURCES.has(raw as RenameSource)) {
    return raw as RenameSource;
  }
  return isUndo ? 'undo' : 'manual';
}

function normalizeRecord(raw: unknown): RenameRecord | null {
  if (!isPlainObject(raw)) return null;
  if (typeof raw.conversationId !== 'string') return null;

  let conversationId: string;
  try {
    conversationId = sanitizeId(raw.conversationId);
  } catch {
    return null;
  }

  const title = typeof raw.title === 'string' ? sanitizeTitle(raw.title) : '';
  const previousTitle =
    typeof raw.previousTitle === 'string' ? sanitizeTitle(raw.previousTitle) : '';
  const rawIsUndo = Boolean(raw.isUndo);
  const source = normalizeSource(raw.source, rawIsUndo);
  const isUndo = source === 'undo' ? true : source === 'redo' ? false : rawIsUndo;

  let id: string;
  if (typeof raw.id === 'string') {
    try {
      id = sanitizeId(raw.id);
    } catch {
      id = randomUUID();
    }
  } else {
    id = randomUUID();
  }

  const updatedAt =
    typeof raw.updatedAt === 'string' && raw.updatedAt.trim().length > 0
      ? raw.updatedAt.trim()
      : new Date().toISOString();

  const record: RenameRecord = {
    id,
    conversationId,
    title,
    previousTitle,
    isUndo,
    source,
    updatedAt,
  };

  if (Array.isArray(raw.tags)) {
    record.tags = sanitizeTags(raw.tags);
  }

  return record;
}

function parseTimestamp(iso: string): number {
  const ts = Date.parse(iso);
  return Number.isFinite(ts) ? ts : 0;
}

function pruneConversations(
  conversations: Record<string, ConversationRenameState>,
  pinnedKeepId?: string,
): Record<string, ConversationRenameState> {
  const entries = Object.entries(conversations);
  if (entries.length <= MAX_CONVERSATIONS) return conversations;

  entries.sort(([idA, stateA], [idB, stateB]) => {
    if (pinnedKeepId) {
      if (idA === pinnedKeepId && idB !== pinnedKeepId) return -1;
      if (idB === pinnedKeepId && idA !== pinnedKeepId) return 1;
    }
    return parseTimestamp(stateB.updatedAt) - parseTimestamp(stateA.updatedAt);
  });

  const pruned: Record<string, ConversationRenameState> = {};
  for (const [id, conv] of entries.slice(0, MAX_CONVERSATIONS)) {
    pruned[id] = conv;
  }
  return pruned;
}

function migrateV1ToV2(parsed: Record<string, unknown>): PluginState {
  const rawHistory = Array.isArray(parsed.history) ? parsed.history : [];
  const history: RenameRecord[] = [];
  for (const item of rawHistory) {
    const rec = normalizeRecord(item);
    if (rec) history.push(rec);
    if (history.length >= MAX_HISTORY) break;
  }

  let lastRename = normalizeRecord(parsed.lastRename);
  if (lastRename && history.length > 0) {
    const head = history[0];
    if (
      head &&
      head.conversationId === lastRename.conversationId &&
      head.title === lastRename.title &&
      head.updatedAt === lastRename.updatedAt
    ) {
      lastRename = head;
    }
  } else if (!lastRename) {
    lastRename = history[0] ?? null;
  }

  const chronological: RenameRecord[] = [...history].reverse();
  if (lastRename && !history.some((h) => h.id === lastRename.id)) {
    chronological.push(lastRename);
  }

  const conversations: Record<string, ConversationRenameState> = {};
  for (const rec of chronological) {
    const existing = conversations[rec.conversationId];
    const conv: ConversationRenameState = existing ?? {
      conversationId: rec.conversationId,
      currentTitle: rec.title,
      undoStack: [],
      redoStack: [],
      lockedByManualEdit: false,
      tags: [],
      updatedAt: rec.updatedAt,
    };

    conv.currentTitle = rec.title;
    conv.updatedAt = rec.updatedAt;
    if (rec.tags) {
      conv.tags = [...rec.tags];
    }
    if (!rec.isUndo) {
      conv.undoStack = [...conv.undoStack, rec].slice(-MAX_UNDO_DEPTH);
    }

    conversations[rec.conversationId] = conv;
  }

  return {
    schemaVersion: 2,
    lastRename,
    conversations: pruneConversations(conversations, lastRename?.conversationId),
    history,
    candidates: null,
    inventory: null,
  };
}

function normalizeCandidateSet(raw: unknown): CandidateSet | null {
  if (!isPlainObject(raw) || typeof raw.conversationId !== 'string') return null;

  let conversationId: string;
  try {
    conversationId = sanitizeId(raw.conversationId);
  } catch {
    return null;
  }

  if (!Array.isArray(raw.options)) return null;
  const options: TitleCandidate[] = [];
  for (const item of raw.options) {
    if (!isPlainObject(item)) continue;
    const label = sanitizeShortText(item.label, MAX_CANDIDATE_LABEL_LENGTH);
    const title = typeof item.title === 'string' ? sanitizeTitle(item.title) : '';
    if (!label || !title) continue;
    const style = sanitizeShortText(item.style, MAX_STYLE_LABEL_LENGTH);
    options.push(style ? { label, title, style } : { label, title });
    if (options.length >= MAX_CANDIDATES) break;
  }

  if (options.length === 0) return null;
  const createdAt =
    typeof raw.createdAt === 'string' && raw.createdAt.trim().length > 0
      ? raw.createdAt.trim()
      : new Date().toISOString();

  return { conversationId, options, createdAt };
}

function normalizeInventoryItem(raw: unknown): InventoryItem | null {
  if (!isPlainObject(raw) || typeof raw.conversationId !== 'string') return null;

  let conversationId: string;
  try {
    conversationId = sanitizeId(raw.conversationId);
  } catch {
    return null;
  }

  const title = typeof raw.title === 'string' ? sanitizeTitle(raw.title) : '';
  const summary = sanitizeShortText(raw.summary, MAX_SUMMARY_LENGTH);
  const tags = sanitizeTags(raw.tags as string[] | undefined);
  const conversationGroupId = sanitizeOptionalId(raw.conversationGroupId);
  const runState = sanitizeShortText(raw.runState, MAX_RUN_STATE_LENGTH);
  const updateTime = sanitizeShortText(raw.updateTime, MAX_UPDATE_TIME_LENGTH);

  const item: InventoryItem = {
    conversationId,
    title,
    tags,
    pinned: Boolean(raw.pinned),
    starred: Boolean(raw.starred),
    archived: Boolean(raw.archived),
  };

  if (summary !== undefined) item.summary = summary;
  if (conversationGroupId !== undefined) item.conversationGroupId = conversationGroupId;
  if (runState !== undefined) item.runState = runState;
  if (updateTime !== undefined) item.updateTime = updateTime;

  return item;
}

function isUntitledTitle(title: string): boolean {
  const trimmed = title.trim();
  return trimmed.length === 0 || UNTITLED_PATTERNS.test(trimmed);
}

function normalizeInventory(raw: unknown): InventorySnapshot | null {
  if (!isPlainObject(raw) || !Array.isArray(raw.conversations)) return null;

  const conversations: InventoryItem[] = [];
  for (const entry of raw.conversations) {
    const item = normalizeInventoryItem(entry);
    if (item) conversations.push(item);
    if (conversations.length >= MAX_INVENTORY_ITEMS) break;
  }

  const syncedAt =
    typeof raw.syncedAt === 'string' && raw.syncedAt.trim().length > 0
      ? raw.syncedAt.trim()
      : new Date().toISOString();

  return {
    syncedAt,
    totalCount: conversations.length,
    untitledCount: conversations.filter((item) => isUntitledTitle(item.title)).length,
    conversations,
  };
}

function normalizeConversationState(
  rawKey: string,
  raw: unknown,
): ConversationRenameState | null {
  if (!isPlainObject(raw)) return null;

  let conversationId: string;
  try {
    conversationId = sanitizeId(
      typeof raw.conversationId === 'string' ? raw.conversationId : rawKey,
    );
  } catch {
    return null;
  }

  const undoStack: RenameRecord[] = [];
  if (Array.isArray(raw.undoStack)) {
    for (const item of raw.undoStack) {
      const rec = normalizeRecord(item);
      if (rec) undoStack.push(rec);
    }
  }

  const redoStack: RenameRecord[] = [];
  if (Array.isArray(raw.redoStack)) {
    for (const item of raw.redoStack) {
      const rec = normalizeRecord(item);
      if (rec) redoStack.push(rec);
    }
  }

  const conv: ConversationRenameState = {
    conversationId,
    currentTitle: typeof raw.currentTitle === 'string' ? sanitizeTitle(raw.currentTitle) : '',
    undoStack: undoStack.slice(-MAX_UNDO_DEPTH),
    redoStack: redoStack.slice(-MAX_UNDO_DEPTH),
    lockedByManualEdit: Boolean(raw.lockedByManualEdit),
    tags: sanitizeTags(raw.tags as string[] | undefined),
    updatedAt:
      typeof raw.updatedAt === 'string' && raw.updatedAt.trim().length > 0
        ? raw.updatedAt.trim()
        : new Date().toISOString(),
  };

  if (typeof raw.pinned === 'boolean') conv.pinned = raw.pinned;
  if (typeof raw.starred === 'boolean') conv.starred = raw.starred;
  if (typeof raw.archived === 'boolean') conv.archived = raw.archived;
  const groupId = sanitizeOptionalId(raw.conversationGroupId);
  if (groupId !== undefined) conv.conversationGroupId = groupId;

  return conv;
}

function normalizeV2State(parsed: Record<string, unknown>): PluginState {
  const history: RenameRecord[] = [];
  if (Array.isArray(parsed.history)) {
    for (const item of parsed.history) {
      const rec = normalizeRecord(item);
      if (rec) history.push(rec);
      if (history.length >= MAX_HISTORY) break;
    }
  }

  const lastRename = normalizeRecord(parsed.lastRename) ?? history[0] ?? null;

  const conversations: Record<string, ConversationRenameState> = {};
  if (isPlainObject(parsed.conversations)) {
    for (const [key, value] of Object.entries(parsed.conversations)) {
      const conv = normalizeConversationState(key, value);
      if (conv) {
        conversations[conv.conversationId] = conv;
      }
    }
  }

  return {
    schemaVersion: 2,
    lastRename,
    conversations: pruneConversations(conversations, lastRename?.conversationId),
    history,
    candidates: normalizeCandidateSet(parsed.candidates),
    inventory: normalizeInventory(parsed.inventory),
  };
}

export function loadState(overrideDataDir?: string): PluginState {
  const filePath = getStateFilePath(getEffectiveDataDir(overrideDataDir));
  if (!existsSync(filePath)) return emptyState();

  try {
    const raw = readFileSync(filePath, 'utf-8');
    const parsed: unknown = JSON.parse(raw);
    if (!isPlainObject(parsed)) {
      console.error('[chat-renamer] Corrupt state.json root (expected object); backing up.');
      backupCorruptFile(filePath);
      return emptyState();
    }

    if (parsed.schemaVersion !== 2) {
      return migrateV1ToV2(parsed);
    }

    return normalizeV2State(parsed);
  } catch (err) {
    console.error('[chat-renamer] Failed to load state.json; backing up:', err);
    backupCorruptFile(filePath);
    return emptyState();
  }
}

let inProcessWriteDepth = 0;

function withSerializedWrite<T>(fn: () => T): T {
  // All file operations are synchronous, so single-threaded execution already
  // serializes mutations within one event-loop turn; this counter explicitly
  // guards against unexpected re-entrant writes.
  if (inProcessWriteDepth > 0) {
    throw new Error('Concurrent re-entrant state write is not allowed.');
  }
  inProcessWriteDepth += 1;
  try {
    return fn();
  } finally {
    inProcessWriteDepth -= 1;
  }
}

function writeState(state: PluginState, overrideDataDir?: string): void {
  const filePath = getStateFilePath(getEffectiveDataDir(overrideDataDir));
  atomicWriteJson(filePath, state);
}

export interface RecordRenameInput {
  conversationId: string;
  title: string;
  previousTitle?: string;
  isUndo?: boolean;
  source?: RenameSource;
  tags?: string[];
  pinned?: boolean;
  starred?: boolean;
  archived?: boolean;
  conversationGroupId?: string;
}

export function recordRename(
  input: RecordRenameInput,
  overrideDataDir?: string,
): PluginState {
  return withSerializedWrite(() => {
    const conversationId = sanitizeId(input.conversationId);
    const title = sanitizeTitle(input.title);
    const state = loadState(overrideDataDir);
    const existing = state.conversations[conversationId];

    const previousTitle =
      input.previousTitle !== undefined
        ? sanitizeTitle(input.previousTitle)
        : (existing?.currentTitle ?? '');

    const hasMetadataFields =
      input.tags !== undefined ||
      input.pinned !== undefined ||
      input.starred !== undefined ||
      input.archived !== undefined ||
      input.conversationGroupId !== undefined;

    if (title === previousTitle && !hasMetadataFields) {
      if (state.candidates && state.candidates.conversationId === conversationId) {
        state.candidates = null;
        writeState(state, overrideDataDir);
      }
      return state;
    }

    const rawIsUndo = Boolean(input.isUndo);
    const source = normalizeSource(input.source, rawIsUndo);
    const isUndo = source === 'undo' ? true : source === 'redo' ? false : rawIsUndo;
    const now = new Date().toISOString();
    const sanitizedTags = input.tags !== undefined ? sanitizeTags(input.tags) : undefined;

    const record: RenameRecord = {
      id: randomUUID(),
      conversationId,
      title,
      previousTitle,
      isUndo,
      source,
      ...(sanitizedTags !== undefined ? { tags: sanitizedTags } : {}),
      updatedAt: now,
    };

    let undoStack = [...(existing?.undoStack ?? [])];
    let redoStack = [...(existing?.redoStack ?? [])];

    if (source === 'undo') {
      const popped = undoStack.pop();
      const redoEntry: RenameRecord =
        popped ??
        {
          id: randomUUID(),
          conversationId,
          title: previousTitle,
          previousTitle: title,
          isUndo: false,
          source: 'manual',
          ...(existing?.tags ? { tags: [...existing.tags] } : {}),
          updatedAt: now,
        };
      if (popped || previousTitle !== title) {
        redoStack = [...redoStack, redoEntry].slice(-MAX_UNDO_DEPTH);
      }
    } else if (source === 'redo') {
      const popped = redoStack.pop();
      const undoEntry: RenameRecord = popped ?? record;
      if (popped || title !== previousTitle) {
        undoStack = [...undoStack, undoEntry].slice(-MAX_UNDO_DEPTH);
      }
    } else if (title !== previousTitle) {
      undoStack = [...undoStack, record].slice(-MAX_UNDO_DEPTH);
      redoStack = [];
    }

    const conv: ConversationRenameState = {
      conversationId,
      currentTitle: title,
      undoStack,
      redoStack,
      lockedByManualEdit:
        source === 'manual' ? true : (existing?.lockedByManualEdit ?? false),
      tags: sanitizedTags !== undefined ? sanitizedTags : [...(existing?.tags ?? [])],
      updatedAt: now,
    };

    const pinned = input.pinned !== undefined ? input.pinned : existing?.pinned;
    if (pinned !== undefined) conv.pinned = pinned;

    const starred = input.starred !== undefined ? input.starred : existing?.starred;
    if (starred !== undefined) conv.starred = starred;

    const archived = input.archived !== undefined ? input.archived : existing?.archived;
    if (archived !== undefined) conv.archived = archived;

    if (input.conversationGroupId !== undefined) {
      const cleanedGroup = sanitizeOptionalId(input.conversationGroupId);
      if (cleanedGroup !== undefined) {
        conv.conversationGroupId = cleanedGroup;
      }
    } else if (existing?.conversationGroupId !== undefined) {
      conv.conversationGroupId = existing.conversationGroupId;
    }

    const nextConversations = pruneConversations(
      { ...state.conversations, [conversationId]: conv },
      conversationId,
    );

    const nextCandidates =
      state.candidates?.conversationId === conversationId ? null : state.candidates;

    const nextState: PluginState = {
      schemaVersion: 2,
      lastRename: record,
      conversations: nextConversations,
      history: [record, ...state.history].slice(0, MAX_HISTORY),
      candidates: nextCandidates,
      inventory: state.inventory,
    };

    writeState(nextState, overrideDataDir);
    return nextState;
  });
}

export function saveCandidates(
  conversationId: string,
  options: TitleCandidate[],
  overrideDataDir?: string,
): PluginState {
  return withSerializedWrite(() => {
    const cleanConvId = sanitizeId(conversationId);
    if (!Array.isArray(options)) {
      throw new Error('Candidate options must be an array.');
    }

    const cleanOptions: TitleCandidate[] = [];
    for (const opt of options) {
      if (!isPlainObject(opt)) continue;
      const label = sanitizeShortText(opt.label, MAX_CANDIDATE_LABEL_LENGTH);
      const title = typeof opt.title === 'string' ? sanitizeTitle(opt.title) : '';
      if (!label || !title) continue;
      const style = sanitizeShortText(opt.style, MAX_STYLE_LABEL_LENGTH);
      cleanOptions.push(style ? { label, title, style } : { label, title });
      if (cleanOptions.length >= MAX_CANDIDATES) break;
    }

    if (cleanOptions.length === 0) {
      throw new Error('At least one valid title candidate is required.');
    }

    const state = loadState(overrideDataDir);
    const nextState: PluginState = {
      ...state,
      candidates: {
        conversationId: cleanConvId,
        options: cleanOptions,
        createdAt: new Date().toISOString(),
      },
    };

    writeState(nextState, overrideDataDir);
    return nextState;
  });
}

export interface SyncInventoryInputItem {
  conversationId: string;
  title?: string;
  summary?: string;
  tags?: string[];
  pinned?: boolean;
  starred?: boolean;
  archived?: boolean;
  conversationGroupId?: string;
  runState?: string;
  updateTime?: string;
}

export function syncInventory(
  conversations: SyncInventoryInputItem[],
  overrideDataDir?: string,
): PluginState {
  return withSerializedWrite(() => {
    if (!Array.isArray(conversations)) {
      throw new Error('Inventory conversations must be an array.');
    }

    const state = loadState(overrideDataDir);
    const nextConversations: Record<string, ConversationRenameState> = {
      ...state.conversations,
    };

    const items: InventoryItem[] = [];
    for (const rawItem of conversations.slice(0, MAX_INVENTORY_ITEMS)) {
      const normalized = normalizeInventoryItem(rawItem);
      if (!normalized) continue;
      items.push(normalized);

      const tracked = nextConversations[normalized.conversationId];
      if (tracked) {
        const updated: ConversationRenameState = { ...tracked };
        if (rawItem.pinned !== undefined) updated.pinned = normalized.pinned;
        if (rawItem.starred !== undefined) updated.starred = normalized.starred;
        if (rawItem.archived !== undefined) updated.archived = normalized.archived;
        if (Array.isArray(rawItem.tags)) {
          updated.tags = normalized.tags;
        }
        if (rawItem.conversationGroupId !== undefined) {
          if (normalized.conversationGroupId !== undefined) {
            updated.conversationGroupId = normalized.conversationGroupId;
          } else {
            delete updated.conversationGroupId;
          }
        }
        nextConversations[normalized.conversationId] = updated;
      }
    }

    const inventory: InventorySnapshot = {
      syncedAt: new Date().toISOString(),
      totalCount: items.length,
      untitledCount: items.filter((item) => isUntitledTitle(item.title)).length,
      conversations: items,
    };

    const nextState: PluginState = {
      ...state,
      conversations: nextConversations,
      inventory,
    };

    writeState(nextState, overrideDataDir);
    return nextState;
  });
}

export function setConversationLock(
  conversationId: string,
  locked: boolean,
  overrideDataDir?: string,
): PluginState {
  return withSerializedWrite(() => {
    const cleanConvId = sanitizeId(conversationId);
    const state = loadState(overrideDataDir);
    const existing = state.conversations[cleanConvId];
    const now = new Date().toISOString();

    const updated: ConversationRenameState = existing
      ? { ...existing, lockedByManualEdit: Boolean(locked), updatedAt: now }
      : {
          conversationId: cleanConvId,
          currentTitle: '',
          undoStack: [],
          redoStack: [],
          lockedByManualEdit: Boolean(locked),
          tags: [],
          updatedAt: now,
        };

    const nextState: PluginState = {
      ...state,
      conversations: pruneConversations(
        { ...state.conversations, [cleanConvId]: updated },
        cleanConvId,
      ),
    };

    writeState(nextState, overrideDataDir);
    return nextState;
  });
}

export function deleteHistoryEntry(id: string, overrideDataDir?: string): PluginState {
  return withSerializedWrite(() => {
    const cleanId = sanitizeId(id);
    const state = loadState(overrideDataDir);
    const nextHistory = state.history.filter((entry) => entry.id !== cleanId);
    const nextLastRename =
      state.lastRename?.id === cleanId ? (nextHistory[0] ?? null) : state.lastRename;

    const nextState: PluginState = {
      ...state,
      history: nextHistory,
      lastRename: nextLastRename,
    };

    writeState(nextState, overrideDataDir);
    return nextState;
  });
}

export function clearHistory(conversationId?: string, overrideDataDir?: string): PluginState {
  return withSerializedWrite(() => {
    const state = loadState(overrideDataDir);
    const trimmed = typeof conversationId === 'string' ? conversationId.trim() : '';

    let nextHistory: RenameRecord[];
    let nextLastRename: RenameRecord | null;

    if (trimmed.length > 0) {
      const cleanConvId = sanitizeId(trimmed);
      nextHistory = state.history.filter((entry) => entry.conversationId !== cleanConvId);
      nextLastRename =
        state.lastRename?.conversationId === cleanConvId
          ? (nextHistory[0] ?? null)
          : state.lastRename;
    } else {
      nextHistory = [];
      nextLastRename = null;
    }

    const nextState: PluginState = {
      ...state,
      history: nextHistory,
      lastRename: nextLastRename,
    };

    writeState(nextState, overrideDataDir);
    return nextState;
  });
}

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.round(value)));
}

function mergeConfig(base: PluginConfig, patch: unknown): PluginConfig {
  const next: PluginConfig = {
    schemaVersion: 1,
    autoRename: { ...base.autoRename },
    style: { ...base.style },
    autoTag: {
      enabled: base.autoTag.enabled,
      taxonomy: [...base.autoTag.taxonomy],
    },
    ui: { ...base.ui },
  };

  if (!isPlainObject(patch)) return next;

  if (isPlainObject(patch.autoRename)) {
    const ar = patch.autoRename;
    if (typeof ar.enabled === 'boolean') next.autoRename.enabled = ar.enabled;
    if (typeof ar.mode === 'string' && VALID_AUTO_RENAME_MODES.has(ar.mode as AutoRenameMode)) {
      next.autoRename.mode = ar.mode as AutoRenameMode;
    }
    if (ar.cadence !== undefined) {
      next.autoRename.cadence = clampInt(ar.cadence, 1, 50, next.autoRename.cadence);
    }
    if (ar.minSubstantiveLen !== undefined) {
      next.autoRename.minSubstantiveLen = clampInt(
        ar.minSubstantiveLen,
        0,
        500,
        next.autoRename.minSubstantiveLen,
      );
    }
    if (typeof ar.respectManualTitle === 'boolean') {
      next.autoRename.respectManualTitle = ar.respectManualTitle;
    }
  }

  if (isPlainObject(patch.style)) {
    const st = patch.style;
    if (typeof st.preset === 'string' && VALID_STYLE_PRESETS.has(st.preset as StylePreset)) {
      next.style.preset = st.preset as StylePreset;
    }
    if (typeof st.language === 'string' && VALID_LANGUAGES.has(st.language as LanguagePref)) {
      next.style.language = st.language as LanguagePref;
    }
    if (st.maxWords !== undefined) {
      next.style.maxWords = clampInt(st.maxWords, 2, 15, next.style.maxWords);
    }
    if (typeof st.customTemplate === 'string') {
      next.style.customTemplate = st.customTemplate
        .replace(LINE_BREAK_OR_TAB_RE, ' ')
        .replace(CONTROL_CHARS_RE, '')
        .replace(BIDI_OVERRIDE_RE, '')
        .trim()
        .slice(0, MAX_CUSTOM_TEMPLATE_LENGTH);
    }
    if (typeof st.stickyHint === 'boolean') {
      next.style.stickyHint = st.stickyHint;
    }
  }

  if (isPlainObject(patch.autoTag)) {
    const at = patch.autoTag;
    if (typeof at.enabled === 'boolean') {
      next.autoTag.enabled = at.enabled;
    }
    if (Array.isArray(at.taxonomy)) {
      next.autoTag.taxonomy = sanitizeTags(at.taxonomy as string[]);
    }
  }

  if (isPlainObject(patch.ui)) {
    const ui = patch.ui;
    if (typeof ui.locale === 'string' && VALID_UI_LOCALES.has(ui.locale as 'auto' | 'en' | 'ru')) {
      next.ui.locale = ui.locale as 'auto' | 'en' | 'ru';
    }
  }

  return next;
}

function loadGlobalConfig(overrideDataDir?: string): PluginConfig {
  const configPath = getConfigFilePath(getEffectiveDataDir(overrideDataDir));
  if (!existsSync(configPath)) return cloneDefaultConfig();

  try {
    const raw = readFileSync(configPath, 'utf-8');
    const parsed: unknown = JSON.parse(raw);
    if (!isPlainObject(parsed)) {
      console.error('[chat-renamer] Corrupt config.json root (expected object); backing up.');
      backupCorruptFile(configPath);
      return cloneDefaultConfig();
    }
    return mergeConfig(cloneDefaultConfig(), parsed);
  } catch (err) {
    console.error('[chat-renamer] Failed to load config.json; backing up:', err);
    backupCorruptFile(configPath);
    return cloneDefaultConfig();
  }
}

function loadWorkspaceOverride(cwd: string): Record<string, unknown> | null {
  const overridePath = join(cwd, '.agents', 'chat-renamer.json');
  if (!existsSync(overridePath)) return null;

  try {
    if (!statSync(overridePath).isFile()) return null;
    const raw = readFileSync(overridePath, 'utf-8');
    const parsed: unknown = JSON.parse(raw);
    if (!isPlainObject(parsed)) {
      console.error('[chat-renamer] Ignoring invalid workspace config override (not an object).');
      return null;
    }
    return parsed;
  } catch (err) {
    console.error('[chat-renamer] Ignoring invalid workspace config override:', err);
    return null;
  }
}

export function loadConfig(
  overrideDataDir?: string,
  cwd: string = process.cwd(),
): { config: PluginConfig; workspaceConfigActive: boolean } {
  const globalConfig = loadGlobalConfig(overrideDataDir);
  const workspaceOverride = loadWorkspaceOverride(cwd);
  if (!workspaceOverride) {
    return { config: globalConfig, workspaceConfigActive: false };
  }
  return {
    config: mergeConfig(globalConfig, workspaceOverride),
    workspaceConfigActive: true,
  };
}

export function saveConfig(
  patch: WorkspaceConfigOverride,
  overrideDataDir?: string,
  cwd: string = process.cwd(),
): { config: PluginConfig; workspaceConfigActive: boolean } {
  return withSerializedWrite(() => {
    const configPath = getConfigFilePath(getEffectiveDataDir(overrideDataDir));
    const currentGlobal = loadGlobalConfig(overrideDataDir);
    const nextGlobal = mergeConfig(currentGlobal, patch);
    atomicWriteJson(configPath, nextGlobal);

    const workspaceOverride = loadWorkspaceOverride(cwd);
    if (!workspaceOverride) {
      return { config: nextGlobal, workspaceConfigActive: false };
    }
    return {
      config: mergeConfig(nextGlobal, workspaceOverride),
      workspaceConfigActive: true,
    };
  });
}

export function readHookState(overrideDataDir?: string): HookState | null {
  const hookStatePath = getHookStateFilePath(getEffectiveDataDir(overrideDataDir));
  if (!existsSync(hookStatePath)) return null;

  try {
    const raw = readFileSync(hookStatePath, 'utf-8');
    const parsed: unknown = JSON.parse(raw);
    if (!isPlainObject(parsed) || parsed.schemaVersion !== 2) {
      return null;
    }

    const lastActiveConversationId =
      typeof parsed.lastActiveConversationId === 'string'
        ? (sanitizeOptionalId(parsed.lastActiveConversationId) ?? null)
        : null;

    const entries: Record<string, HookStateEntry> = {};
    if (isPlainObject(parsed.entries)) {
      for (const [key, val] of Object.entries(parsed.entries)) {
        if (!isPlainObject(val)) continue;
        const entryId = sanitizeOptionalId(key);
        if (!entryId) continue;
        entries[entryId] = {
          hasRenamed: Boolean(val.hasRenamed),
          substantiveSinceRename:
            typeof val.substantiveSinceRename === 'number' &&
            Number.isFinite(val.substantiveSinceRename)
              ? Math.max(0, Math.round(val.substantiveSinceRename))
              : 0,
          lastPromptHash: typeof val.lastPromptHash === 'string' ? val.lastPromptHash : '',
          updatedAt: typeof val.updatedAt === 'string' ? val.updatedAt : '',
        };
      }
    }

    return {
      schemaVersion: 2,
      lastActiveConversationId,
      entries,
    };
  } catch {
    return null;
  }
}

export function buildAppViewSnapshot(
  view: 'aux_pane' | 'global',
  version: string,
  explicitConversationId?: string,
  overrideDataDir?: string,
  cwd: string = process.cwd(),
): AppViewSnapshot {
  const state = loadState(overrideDataDir);
  const { config, workspaceConfigActive } = loadConfig(overrideDataDir, cwd);
  const hookState = readHookState(overrideDataDir);

  const explicitId = sanitizeOptionalId(explicitConversationId);
  const activeConversationId =
    explicitId ?? hookState?.lastActiveConversationId ?? state.lastRename?.conversationId ?? null;
  const activeConversation = activeConversationId
    ? (state.conversations[activeConversationId] ?? null)
    : null;

  return {
    version,
    view,
    state,
    config,
    workspaceConfigActive,
    activeConversationId,
    activeConversation,
  };
}

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import type { PluginState, RenameRecord } from './types.js';

const MAX_HISTORY = 20;

function parseDataDir(): string {
  for (const arg of process.argv.slice(2)) {
    if (arg.startsWith('--data-dir=')) {
      const val = arg.slice('--data-dir='.length).trim();
      if (val && !val.includes('${PLUGIN_DATA}')) {
        return val;
      }
    }
  }
  return join(homedir(), '.gemini', 'antigravity', 'chat-renamer-data');
}

const DATA_DIR = parseDataDir();
const STATE_PATH = join(DATA_DIR, 'state.json');

export function getDataDir(): string {
  return DATA_DIR;
}

function emptyState(): PluginState {
  return { lastRename: null, history: [] };
}

export function loadState(): PluginState {
  try {
    if (!existsSync(STATE_PATH)) return emptyState();
    const raw = readFileSync(STATE_PATH, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<PluginState>;
    const history = Array.isArray(parsed.history) ? parsed.history.slice(0, MAX_HISTORY) : [];
    const lastRename =
      parsed.lastRename && typeof parsed.lastRename === 'object' ? parsed.lastRename : history[0] || null;
    return { lastRename, history };
  } catch (err) {
    console.error('[chat-renamer] Failed to load state:', err);
    return emptyState();
  }
}

export function saveState(state: PluginState): void {
  mkdirSync(dirname(STATE_PATH), { recursive: true });
  const tmpPath = `${STATE_PATH}.${process.pid}.tmp`;
  writeFileSync(tmpPath, JSON.stringify(state, null, 2), 'utf-8');
  renameSync(tmpPath, STATE_PATH);
}

export function recordRename(input: {
  conversationId: string;
  title: string;
  previousTitle?: string;
  isUndo?: boolean;
}): PluginState {
  const state = loadState();
  const record: RenameRecord = {
    conversationId: input.conversationId.trim(),
    title: input.title.trim(),
    previousTitle: (input.previousTitle ?? '').trim(),
    isUndo: Boolean(input.isUndo),
    updatedAt: new Date().toISOString(),
  };

  const nextState: PluginState = {
    lastRename: record,
    history: [record, ...state.history].slice(0, MAX_HISTORY),
  };
  saveState(nextState);
  return nextState;
}

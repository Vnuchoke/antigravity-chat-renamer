import assert from 'node:assert/strict';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, it } from 'node:test';
import { loadTsModule } from './_load-ts.mjs';

const paths = await loadTsModule('src/paths.ts');
const store = await loadTsModule('src/store.ts');
const types = await loadTsModule('src/types.ts');

const tempDirs = [];

function makeTempDir(prefix = 'chat-renamer-store-') {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
      // Ignore cleanup errors on Windows.
    }
  }
});

describe('paths', () => {
  it('resolveDataDir obeys precedence and ignores literal ${PLUGIN_DATA}', () => {
    const envDir = makeTempDir('env-');
    const argDir = makeTempDir('arg-');
    const defaultDir = join(homedir(), '.gemini', 'antigravity', 'chat-renamer-data');

    assert.equal(paths.resolveDataDir(['--data-dir', argDir], { PLUGIN_DATA: envDir }), resolve(envDir));
    assert.equal(paths.resolveDataDir([`--data-dir=${argDir}`], {}), resolve(argDir));
    assert.equal(paths.resolveDataDir(['--data-dir', argDir], {}), resolve(argDir));
    assert.equal(
      paths.resolveDataDir(['--data-dir=${PLUGIN_DATA}'], { PLUGIN_DATA: '${PLUGIN_DATA}' }),
      defaultDir,
    );
    assert.equal(
      paths.resolveDataDir(['--data-dir', argDir], { PLUGIN_DATA: '${PLUGIN_DATA}' }),
      resolve(argDir),
    );
    assert.equal(paths.resolveDataDir([], {}), defaultDir);
  });

  it('atomicWriteJson writes valid JSON without leaving temp files', () => {
    const dir = makeTempDir();
    const target = join(dir, 'nested', 'state.json');
    paths.atomicWriteJson(target, { ok: true, count: 42 });

    assert.equal(existsSync(target), true);
    const parsed = JSON.parse(readFileSync(target, 'utf8'));
    assert.deepEqual(parsed, { ok: true, count: 42 });
    assert.deepEqual(readdirSync(join(dir, 'nested')), ['state.json']);
  });

  it('backupCorruptFile moves corrupt file and returns backup path', () => {
    const dir = makeTempDir();
    const target = join(dir, 'state.json');
    writeFileSync(target, '{not valid json', 'utf8');

    const backupPath = paths.backupCorruptFile(target);
    assert.ok(backupPath && backupPath.startsWith(`${target}.corrupt.`));
    assert.equal(existsSync(backupPath), true);
    assert.equal(existsSync(target), false);
    assert.equal(paths.backupCorruptFile(join(dir, 'missing.json')), null);
  });
});

describe('sanitizers', () => {
  it('sanitizeId trims, strips control/BiDi chars, and rejects empty', () => {
    assert.equal(paths ? store.sanitizeId('  abc\x00\u202E123  ') : '', 'abc123');
    assert.throws(() => store.sanitizeId('   \x07\u2066   '));
    assert.throws(() => store.sanitizeId(123));
    assert.equal(store.sanitizeId('a'.repeat(200)).length, 128);
  });

  it('sanitizeTitle strips control/BiDi, collapses whitespace, and caps at MAX_TITLE_LENGTH', () => {
    const dirty = '  Fix\r\n\tauth\x00\u202E   bug   ';
    assert.equal(store.sanitizeTitle(dirty), 'Fix auth bug');
    assert.equal(store.sanitizeTitle('x'.repeat(200)).length, types.MAX_TITLE_LENGTH);
    assert.equal(store.sanitizeTitle(null), '');
  });

  it('sanitizeTags lowercases, deduplicates, strips junk, and enforces limits', () => {
    const raw = [
      ' Bug ',
      'bug',
      '  ',
      'Feature\nArea',
      'tag\x00\u202E1',
      'x'.repeat(60),
      ...Array.from({ length: 25 }, (_, i) => `t${i}`),
    ];
    const clean = store.sanitizeTags(raw);
    assert.equal(clean[0], 'bug');
    assert.equal(clean[1], 'feature area');
    assert.equal(clean[2], 'tag1');
    assert.equal(clean[3].length, 40);
    assert.equal(clean.length, 20);
    assert.deepEqual(store.sanitizeTags(undefined), []);
  });
});

describe('state migration & corruption handling', () => {
  it('migrates v1 state.json to v2 preserving history and per-chat undoStack', () => {
    const dir = makeTempDir();
    const stateFile = paths.getStateFilePath(dir);
    const v1 = {
      lastRename: {
        id: 'r2',
        conversationId: 'conv-a',
        title: 'Second Title',
        previousTitle: 'First Title',
        isUndo: false,
        updatedAt: '2026-01-02T00:00:00.000Z',
      },
      history: [
        {
          id: 'r2',
          conversationId: 'conv-a',
          title: 'Second Title',
          previousTitle: 'First Title',
          isUndo: false,
          updatedAt: '2026-01-02T00:00:00.000Z',
        },
        {
          id: 'r1',
          conversationId: 'conv-a',
          title: 'First Title',
          previousTitle: '',
          isUndo: false,
          updatedAt: '2026-01-01T00:00:00.000Z',
        },
        {
          id: 'r0',
          conversationId: 'conv-b',
          title: 'Other Chat',
          previousTitle: '',
          isUndo: false,
          updatedAt: '2026-01-01T12:00:00.000Z',
        },
      ],
    };
    writeFileSync(stateFile, JSON.stringify(v1), 'utf8');

    const loaded = store.loadState(dir);
    assert.equal(loaded.schemaVersion, 2);
    assert.equal(loaded.lastRename?.id, 'r2');
    assert.equal(loaded.history.length, 3);
    assert.equal(loaded.conversations['conv-a'].currentTitle, 'Second Title');
    assert.equal(loaded.conversations['conv-a'].undoStack.length, 2);
    assert.equal(loaded.conversations['conv-a'].undoStack[0].title, 'First Title');
    assert.equal(loaded.conversations['conv-a'].undoStack[1].title, 'Second Title');
    assert.equal(loaded.conversations['conv-b'].currentTitle, 'Other Chat');
    assert.equal(loaded.conversations['conv-a'].lockedByManualEdit, false);
  });

  it('backs up corrupt state.json and returns empty v2 state', () => {
    const dir = makeTempDir();
    const stateFile = paths.getStateFilePath(dir);
    writeFileSync(stateFile, 'not-json{{{', 'utf8');

    const loaded = store.loadState(dir);
    assert.equal(loaded.schemaVersion, 2);
    assert.equal(loaded.lastRename, null);
    assert.deepEqual(loaded.history, []);
    const backups = readdirSync(dir).filter((f) => f.startsWith('state.json.corrupt.'));
    assert.equal(backups.length, 1);
  });
});

describe('recordRename, undo/redo, locks, candidates, inventory, history & LRU', () => {
  it('supports per-chat multi-step undo/redo and caps depth at MAX_UNDO_DEPTH', () => {
    const dir = makeTempDir();
    const total = types.MAX_UNDO_DEPTH + 4;
    for (let i = 1; i <= total; i += 1) {
      store.recordRename(
        { conversationId: 'c1', title: `Title ${i}`, source: 'auto' },
        dir,
      );
    }

    let state = store.loadState(dir);
    assert.equal(state.conversations.c1.undoStack.length, types.MAX_UNDO_DEPTH);
    assert.equal(state.conversations.c1.undoStack.at(-1).title, `Title ${total}`);
    assert.equal(state.conversations.c1.redoStack.length, 0);

    // Separate chat stays isolated.
    store.recordRename({ conversationId: 'c2', title: 'Other', source: 'auto' }, dir);

    // Undo two steps on c1.
    store.recordRename(
      { conversationId: 'c1', title: `Title ${total - 1}`, previousTitle: `Title ${total}`, source: 'undo' },
      dir,
    );
    store.recordRename(
      { conversationId: 'c1', title: `Title ${total - 2}`, previousTitle: `Title ${total - 1}`, source: 'undo' },
      dir,
    );
    state = store.loadState(dir);
    assert.equal(state.conversations.c1.undoStack.length, types.MAX_UNDO_DEPTH - 2);
    assert.equal(state.conversations.c1.redoStack.length, 2);
    assert.equal(state.conversations.c2.undoStack.length, 1);

    // Redo one step.
    store.recordRename(
      { conversationId: 'c1', title: `Title ${total - 1}`, previousTitle: `Title ${total - 2}`, source: 'redo' },
      dir,
    );
    state = store.loadState(dir);
    assert.equal(state.conversations.c1.undoStack.length, types.MAX_UNDO_DEPTH - 1);
    assert.equal(state.conversations.c1.redoStack.length, 1);

    // New rename clears redoStack.
    store.recordRename(
      { conversationId: 'c1', title: 'Fresh Title', source: 'auto' },
      dir,
    );
    state = store.loadState(dir);
    assert.equal(state.conversations.c1.redoStack.length, 0);
  });

  it('skips no-op rename without metadata fields and still clears matching candidates', () => {
    const dir = makeTempDir();
    store.recordRename({ conversationId: 'c1', title: 'Same', source: 'auto' }, dir);
    store.saveCandidates('c1', [{ label: 'Same', title: 'Same', style: 'concise' }], dir);
    const before = store.loadState(dir);
    const after = store.recordRename(
      { conversationId: 'c1', title: 'Same', previousTitle: 'Same', source: 'auto' },
      dir,
    );
    assert.equal(after.history.length, before.history.length);
    assert.equal(after.lastRename.id, before.lastRename.id);
    assert.equal(after.candidates, null);
    assert.equal(store.loadState(dir).candidates, null);
  });

  it('sets lockedByManualEdit on manual rename and toggles via setConversationLock', () => {
    const dir = makeTempDir();
    store.recordRename({ conversationId: 'c1', title: 'Auto Title', source: 'auto' }, dir);
    assert.equal(store.loadState(dir).conversations.c1.lockedByManualEdit, false);

    store.recordRename({ conversationId: 'c1', title: 'Hand Edited', source: 'manual' }, dir);
    assert.equal(store.loadState(dir).conversations.c1.lockedByManualEdit, true);

    store.setConversationLock('c1', false, dir);
    assert.equal(store.loadState(dir).conversations.c1.lockedByManualEdit, false);

    store.setConversationLock('new-conv', true, dir);
    assert.equal(store.loadState(dir).conversations['new-conv'].lockedByManualEdit, true);
  });

  it('saves candidates and auto-clears them when that conversation is renamed', () => {
    const dir = makeTempDir();
    store.saveCandidates(
      'c1',
      [
        { label: 'Concise', title: 'Fix Auth Bug', style: 'concise' },
        { label: 'Conv', title: 'fix(auth): handle token expiry', style: 'conventional' },
      ],
      dir,
    );
    assert.equal(store.loadState(dir).candidates?.options.length, 2);

    // Renaming a different conversation leaves c1 candidates intact.
    store.recordRename({ conversationId: 'c2', title: 'Unrelated', source: 'auto' }, dir);
    assert.equal(store.loadState(dir).candidates?.conversationId, 'c1');

    // Renaming c1 clears candidates.
    store.recordRename({ conversationId: 'c1', title: 'Fix Auth Bug', source: 'pick' }, dir);
    assert.equal(store.loadState(dir).candidates, null);
  });

  it('syncs inventory, counts untitled chats, and updates tracked metadata', () => {
    const dir = makeTempDir();
    store.recordRename({ conversationId: 'c1', title: 'Tracked', source: 'auto' }, dir);

    const state = store.syncInventory(
      [
        {
          conversationId: 'c1',
          title: 'Tracked',
          tags: ['Bug', 'Auth'],
          pinned: true,
          starred: true,
          archived: false,
          conversationGroupId: 'grp-1',
        },
        { conversationId: 'c2', title: 'Untitled' },
        { conversationId: 'c3', title: '   ' },
      ],
      dir,
    );

    assert.equal(state.inventory?.totalCount, 3);
    assert.equal(state.inventory?.untitledCount, 2);
    assert.deepEqual(state.conversations.c1.tags, ['bug', 'auth']);
    assert.equal(state.conversations.c1.pinned, true);
    assert.equal(state.conversations.c1.starred, true);
    assert.equal(state.conversations.c1.archived, false);
    assert.equal(state.conversations.c1.conversationGroupId, 'grp-1');
  });

  it('deletes single history entries and clears history per-chat or globally', () => {
    const dir = makeTempDir();
    store.recordRename({ conversationId: 'c1', title: 'A1', source: 'auto' }, dir);
    store.recordRename({ conversationId: 'c2', title: 'B1', source: 'auto' }, dir);
    store.recordRename({ conversationId: 'c1', title: 'A2', source: 'auto' }, dir);

    const latestId = store.loadState(dir).lastRename.id;
    let state = store.deleteHistoryEntry(latestId, dir);
    assert.equal(state.history.length, 2);
    assert.equal(state.lastRename.title, 'B1');

    state = store.clearHistory('c2', dir);
    assert.equal(state.history.length, 1);
    assert.equal(state.lastRename.conversationId, 'c1');

    state = store.clearHistory(undefined, dir);
    assert.equal(state.history.length, 0);
    assert.equal(state.lastRename, null);
  });

  it('prunes conversations with LRU eviction keeping MAX_CONVERSATIONS', () => {
    const dir = makeTempDir();
    const stateFile = paths.getStateFilePath(dir);
    const conversations = {};
    const baseMs = Date.parse('2026-01-01T00:00:00.000Z');
    for (let i = 0; i < types.MAX_CONVERSATIONS + 5; i += 1) {
      const id = `conv-${i}`;
      conversations[id] = {
        conversationId: id,
        currentTitle: `Title ${i}`,
        undoStack: [],
        redoStack: [],
        lockedByManualEdit: false,
        tags: [],
        updatedAt: new Date(baseMs + i * 1000).toISOString(),
      };
    }

    paths.atomicWriteJson(stateFile, {
      schemaVersion: 2,
      lastRename: null,
      conversations,
      history: [],
      candidates: null,
      inventory: null,
    });

    const loaded = store.loadState(dir);
    assert.equal(Object.keys(loaded.conversations).length, types.MAX_CONVERSATIONS);
    assert.equal('conv-0' in loaded.conversations, false);
    assert.equal('conv-4' in loaded.conversations, false);
    assert.equal('conv-5' in loaded.conversations, true);
    assert.equal(`conv-${types.MAX_CONVERSATIONS + 4}` in loaded.conversations, true);
  });
});

describe('config clamping & workspace override', () => {
  it('clamps out-of-range values on saveConfig and merges .agents/chat-renamer.json', () => {
    const dir = makeTempDir('data-');
    const ws = makeTempDir('ws-');

    const saved = store.saveConfig(
      {
        autoRename: {
          mode: 'periodic',
          cadence: 999,
          minSubstantiveLen: -10,
        },
        style: {
          preset: 'emoji',
          maxWords: 99,
          customTemplate: '  hello\nworld  ',
        },
        autoTag: {
          enabled: true,
          taxonomy: ['BUG', 'bug', 'Docs'],
        },
        ui: {
          locale: 'ru',
        },
      },
      dir,
      ws,
    );

    assert.equal(saved.workspaceConfigActive, false);
    assert.equal(saved.config.autoRename.mode, 'periodic');
    assert.equal(saved.config.autoRename.cadence, 50);
    assert.equal(saved.config.autoRename.minSubstantiveLen, 0);
    assert.equal(saved.config.style.preset, 'emoji');
    assert.equal(saved.config.style.maxWords, 15);
    assert.equal(saved.config.style.customTemplate, 'hello world');
    assert.deepEqual(saved.config.autoTag.taxonomy, ['bug', 'docs']);
    assert.equal(saved.config.ui.locale, 'ru');

    // Add workspace override.
    mkdirSync(join(ws, '.agents'), { recursive: true });
    writeFileSync(
      join(ws, '.agents', 'chat-renamer.json'),
      JSON.stringify({
        autoRename: { mode: 'first_turn_only', cadence: 0 },
        style: { language: 'en' },
      }),
      'utf8',
    );

    const loaded = store.loadConfig(dir, ws);
    assert.equal(loaded.workspaceConfigActive, true);
    assert.equal(loaded.config.autoRename.mode, 'first_turn_only');
    assert.equal(loaded.config.autoRename.cadence, 1);
    assert.equal(loaded.config.style.language, 'en');
    // Non-overridden fields persist from global config.
    assert.equal(loaded.config.style.preset, 'emoji');
    assert.equal(loaded.config.ui.locale, 'ru');
  });
});

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const HOOK_PATH = join(REPO_ROOT, 'hooks', 'auto-rename.mjs');

const tempDirs = [];

function makeTempDir(prefix = 'chat-renamer-hook-') {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function runHook(payload, { dataDir, workspaceDir, extraEnv = {} }) {
  const rawInput = typeof payload === 'string' ? payload : JSON.stringify(payload);
  const env = {
    ...process.env,
    PLUGIN_DATA: dataDir,
    CHAT_RENAMER_DISABLE_AUTO: '',
    ...extraEnv,
  };
  const result = spawnSync(process.execPath, [HOOK_PATH], {
    input: rawInput,
    encoding: 'utf8',
    cwd: workspaceDir ?? dataDir,
    env,
    timeout: 10_000,
  });
  assert.equal(result.status, 0, `Hook exited with ${result.status}: ${result.stderr}`);
  const stdout = result.stdout.trim();
  return JSON.parse(stdout);
}

function readHookState(dataDir) {
  const filePath = join(dataDir, 'hook-state.json');
  assert.equal(existsSync(filePath), true, 'Expected hook-state.json to exist');
  return JSON.parse(readFileSync(filePath, 'utf8'));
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

describe('hooks/auto-rename.mjs', () => {
  it('skips Turn-1 trivial greetings and short prompts, accepts CJK 3x weight', () => {
    const dataDir = makeTempDir();
    assert.deepEqual(
      runHook({ invocationNum: 0, conversationId: 'c1', lastUserInput: 'hi' }, { dataDir }),
      {},
    );
    assert.deepEqual(
      runHook({ invocationNum: 0, conversationId: 'c1', lastUserInput: 'Привет!' }, { dataDir }),
      {},
    );
    assert.deepEqual(
      runHook({ invocationNum: 0, conversationId: 'c1', lastUserInput: 'too short here' }, { dataDir }),
      {},
    );

    // 9 CJK chars * 3 = 27 >= default minSubstantiveLen (25).
    const cjkPrompt = '请帮我优化数据库查询';
    const out = runHook(
      { invocationNum: 0, conversationId: 'c1', lastUserInput: cjkPrompt },
      { dataDir },
    );
    assert.ok(Array.isArray(out.injectSteps) && out.injectSteps.length === 1);
    assert.match(out.injectSteps[0].systemMessage.systemMessage, /rename-ai/);

    // Verify SHA-256 hash stored and raw prompt text NOT stored in hook-state.json.
    const rawFile = readFileSync(join(dataDir, 'hook-state.json'), 'utf8');
    assert.equal(rawFile.includes(cjkPrompt), false);
    const hookState = JSON.parse(rawFile);
    assert.match(hookState.entries.c1.lastPromptHash, /^[0-9a-f]{64}$/);
  });

  it('deduplicates repeated identical prompt hash', () => {
    const dataDir = makeTempDir();
    const prompt = 'Investigate the intermittent OAuth refresh failure in production logs';
    const first = runHook({ invocationNum: 0, conversationId: 'c1', lastUserInput: prompt }, { dataDir });
    assert.ok(first.injectSteps);

    const second = runHook({ invocationNum: 0, conversationId: 'c1', lastUserInput: prompt }, { dataDir });
    assert.deepEqual(second, {});
  });

  it('skips invocationNum !== 0 and subagent conversations', () => {
    const dataDir = makeTempDir();
    const prompt = 'Refactor the caching layer to avoid thundering herd on key expiry';
    assert.deepEqual(
      runHook({ invocationNum: 1, conversationId: 'c1', lastUserInput: prompt }, { dataDir }),
      {},
    );
    assert.deepEqual(
      runHook({ invocationNum: 0, conversationId: 'c1', isSubagent: true, lastUserInput: prompt }, { dataDir }),
      {},
    );
    assert.deepEqual(
      runHook(
        { invocationNum: 0, conversationId: 'c1', parentConversationId: 'parent-1', lastUserInput: prompt },
        { dataDir },
      ),
      {},
    );
    assert.equal(existsSync(join(dataDir, 'hook-state.json')), false);
  });

  it('skips anchored /rename-ai and /tidy-chats commands but NOT mid-sentence mentions', () => {
    const dataDir = makeTempDir();
    assert.deepEqual(
      runHook({ invocationNum: 0, conversationId: 'c1', lastUserInput: '  /rename-ai --pick' }, { dataDir }),
      {},
    );
    assert.deepEqual(
      runHook({ invocationNum: 0, conversationId: 'c2', lastUserInput: '/tidy-chats' }, { dataDir }),
      {},
    );

    const midSentence = runHook(
      {
        invocationNum: 0,
        conversationId: 'c3',
        lastUserInput: 'Can you explain how the /rename-ai command parses flags safely?',
      },
      { dataDir },
    );
    assert.ok(midSentence.injectSteps);
  });

  it('respects CHAT_RENAMER_DISABLE_AUTO=1 and config autoRename.enabled=false while updating lastActiveConversationId', () => {
    const dataDir = makeTempDir();
    const prompt = 'Build a retry queue with exponential backoff and dead-letter storage';

    assert.deepEqual(
      runHook(
        { invocationNum: 0, conversationId: 'env-off', lastUserInput: prompt },
        { dataDir, extraEnv: { CHAT_RENAMER_DISABLE_AUTO: '1' } },
      ),
      {},
    );
    assert.equal(readHookState(dataDir).lastActiveConversationId, 'env-off');

    writeFileSync(
      join(dataDir, 'config.json'),
      JSON.stringify({ schemaVersion: 1, autoRename: { enabled: false } }),
      'utf8',
    );
    assert.deepEqual(
      runHook({ invocationNum: 0, conversationId: 'cfg-off', lastUserInput: prompt }, { dataDir }),
      {},
    );
    assert.equal(readHookState(dataDir).lastActiveConversationId, 'cfg-off');
  });

  it('respects lockedByManualEdit when respectManualTitle is true', () => {
    const dataDir = makeTempDir();
    writeFileSync(
      join(dataDir, 'state.json'),
      JSON.stringify({
        schemaVersion: 2,
        conversations: {
          c1: { currentTitle: 'Keep Me', lockedByManualEdit: true },
        },
      }),
      'utf8',
    );

    const prompt = 'Completely different topic about migrating Kubernetes ingress rules';
    assert.deepEqual(
      runHook({ invocationNum: 0, conversationId: 'c1', lastUserInput: prompt }, { dataDir }),
      {},
    );

    // Disable respectManualTitle -> should inject.
    writeFileSync(
      join(dataDir, 'config.json'),
      JSON.stringify({ schemaVersion: 1, autoRename: { respectManualTitle: false } }),
      'utf8',
    );
    const out = runHook(
      { invocationNum: 0, conversationId: 'c1', lastUserInput: `${prompt} v2` },
      { dataDir },
    );
    assert.ok(out.injectSteps);
  });

  it('handles first_turn_only, topic_pivot (with diff-gate currentTitle), and periodic modes', () => {
    // 1. first_turn_only
    const d1 = makeTempDir();
    writeFileSync(
      join(d1, 'config.json'),
      JSON.stringify({ schemaVersion: 1, autoRename: { mode: 'first_turn_only', cadence: 1 } }),
      'utf8',
    );
    assert.ok(
      runHook(
        { invocationNum: 0, conversationId: 'c1', lastUserInput: 'First substantive prompt about database indexes' },
        { dataDir: d1 },
      ).injectSteps,
    );
    assert.deepEqual(
      runHook(
        { invocationNum: 0, conversationId: 'c1', lastUserInput: 'Second substantive prompt about GraphQL caching' },
        { dataDir: d1 },
      ),
      {},
    );

    // 2. topic_pivot includes diff-gate currentTitle
    const d2 = makeTempDir();
    writeFileSync(
      join(d2, 'config.json'),
      JSON.stringify({ schemaVersion: 1, autoRename: { mode: 'topic_pivot', cadence: 2 } }),
      'utf8',
    );
    writeFileSync(
      join(d2, 'state.json'),
      JSON.stringify({
        schemaVersion: 2,
        conversations: { c2: { currentTitle: 'Initial DB Setup', lockedByManualEdit: false } },
      }),
      'utf8',
    );
    assert.ok(
      runHook(
        { invocationNum: 0, conversationId: 'c2', lastUserInput: 'First substantive turn setting up postgres schema' },
        { dataDir: d2 },
      ).injectSteps,
    );
    assert.deepEqual(
      runHook(
        { invocationNum: 0, conversationId: 'c2', lastUserInput: 'Second substantive turn adding migration scripts' },
        { dataDir: d2 },
      ),
      {},
    );
    const pivotOut = runHook(
      { invocationNum: 0, conversationId: 'c2', lastUserInput: 'Third substantive turn switching to Stripe webhooks' },
      { dataDir: d2 },
    );
    assert.ok(pivotOut.injectSteps);
    assert.match(pivotOut.injectSteps[0].systemMessage.systemMessage, /Initial DB Setup/);
    assert.match(pivotOut.injectSteps[0].systemMessage.systemMessage, /shifted significantly/);

    // 3. periodic omits diff-gate currentTitle
    const d3 = makeTempDir();
    writeFileSync(
      join(d3, 'config.json'),
      JSON.stringify({ schemaVersion: 1, autoRename: { mode: 'periodic', cadence: 1 } }),
      'utf8',
    );
    writeFileSync(
      join(d3, 'state.json'),
      JSON.stringify({
        schemaVersion: 2,
        conversations: { c3: { currentTitle: 'Old Title', lockedByManualEdit: false } },
      }),
      'utf8',
    );
    assert.ok(
      runHook(
        { invocationNum: 0, conversationId: 'c3', lastUserInput: 'First substantive turn exploring API design options' },
        { dataDir: d3 },
      ).injectSteps,
    );
    const periodicOut = runHook(
      { invocationNum: 0, conversationId: 'c3', lastUserInput: 'Second substantive turn implementing endpoint handlers' },
      { dataDir: d3 },
    );
    assert.ok(periodicOut.injectSteps);
    assert.equal(periodicOut.injectSteps[0].systemMessage.systemMessage.includes('Old Title'), false);
  });

  it('applies workspace .agents/chat-renamer.json override', () => {
    const dataDir = makeTempDir('data-');
    const ws = makeTempDir('ws-');
    mkdirSync(join(ws, '.agents'), { recursive: true });
    writeFileSync(
      join(ws, '.agents', 'chat-renamer.json'),
      JSON.stringify({
        style: { preset: 'conventional', language: 'ru', maxWords: 5 },
        autoTag: { enabled: true, taxonomy: ['bug', 'security'] },
      }),
      'utf8',
    );

    const out = runHook(
      {
        invocationNum: 0,
        conversationId: 'ws-c1',
        workspaceDir: ws,
        lastUserInput: 'Fix the CSRF token validation bypass in the login route',
      },
      { dataDir, workspaceDir: ws },
    );
    const msg = out.injectSteps[0].systemMessage.systemMessage;
    assert.match(msg, /preset=conventional/);
    assert.match(msg, /language=ru/);
    assert.match(msg, /maxWords=5/);
    assert.match(msg, /bug, security/);
  });

  it('resolves workspacePaths[0] when cwd is a nested subfolder and enforces aligned config bounds', () => {
    const dataDir = makeTempDir('data-');
    const ws = makeTempDir('ws-');
    const nested = join(ws, 'packages', 'sub');
    mkdirSync(join(ws, '.agents'), { recursive: true });
    mkdirSync(nested, { recursive: true });

    const bigTaxonomy = Array.from({ length: 25 }, (_, i) => `tag${i}`);
    writeFileSync(
      join(ws, '.agents', 'chat-renamer.json'),
      JSON.stringify({
        autoRename: { minSubstantiveLen: 0 },
        style: { maxWords: 20 },
        autoTag: { enabled: true, taxonomy: bigTaxonomy },
      }),
      'utf8',
    );

    const out = runHook(
      {
        invocationNum: 0,
        conversationId: 'ws-paths-1',
        workspacePaths: [ws],
        cwd: nested,
        lastUserInput: 'q1',
      },
      { dataDir, workspaceDir: nested },
    );
    assert.ok(out.injectSteps, 'minSubstantiveLen=0 should allow short non-trivial prompts');
    const msg = out.injectSteps[0].systemMessage.systemMessage;
    assert.match(msg, /maxWords=15/);
    const taxMatch = msg.match(/taxonomy \[([^\]]+)\]/);
    assert.ok(taxMatch, 'Expected taxonomy list in injected prompt');
    const emittedTags = taxMatch[1].split(',').map((t) => t.trim()).filter(Boolean);
    assert.equal(emittedTags.length, 20);
  });

  it('fails open on malformed stdin and empty input', () => {
    const dataDir = makeTempDir();
    assert.deepEqual(runHook('{broken json', { dataDir }), {});
    assert.deepEqual(runHook('', { dataDir }), {});
    assert.deepEqual(runHook('[]', { dataDir }), {});
  });
});

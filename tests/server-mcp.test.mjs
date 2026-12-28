import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const REPO_ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const SERVER_PATH = join(REPO_ROOT, 'dist', 'server.mjs');

let dataDir;
let client;
let transport;

before(async () => {
  dataDir = mkdtempSync(join(tmpdir(), 'chat-renamer-mcp-'));
  transport = new StdioClientTransport({
    command: process.execPath,
    args: [SERVER_PATH, `--data-dir=${dataDir}`],
    env: { ...process.env, PLUGIN_DATA: '' },
    stderr: 'pipe',
  });
  client = new Client({ name: 'test-client', version: '1.0.0' });
  await client.connect(transport);
});

after(async () => {
  try {
    await client?.close();
  } finally {
    if (dataDir) {
      rmSync(dataDir, { recursive: true, force: true });
    }
  }
});

describe('dist/server.mjs MCP integration', () => {
  it('lists all 11 tools with expected _meta and annotations', async () => {
    const res = await client.listTools();
    const byName = new Map(res.tools.map((t) => [t.name, t]));
    const expected = [
      'open_chat_renamer',
      'open_chat_hygiene',
      'record_rename_state',
      'record_candidates',
      'sync_inventory',
      'get_rename_state',
      'get_config',
      'save_config',
      'set_conversation_lock',
      'delete_history_entry',
      'clear_history',
    ];
    assert.equal(res.tools.length, expected.length);
    for (const name of expected) {
      assert.ok(byName.has(name), `Missing tool ${name}`);
    }

    const openRenamer = byName.get('open_chat_renamer');
    assert.equal(openRenamer.annotations?.readOnlyHint, true);
    assert.deepEqual(
      openRenamer._meta?.['com.google.antigravity/ui']?.entrypoints,
      [{ type: 'aux_pane', title: 'Rename Chat', hideFloatingComposer: true }],
    );

    const openHygiene = byName.get('open_chat_hygiene');
    assert.equal(openHygiene.annotations?.readOnlyHint, true);
    assert.deepEqual(
      openHygiene._meta?.['com.google.antigravity/ui']?.entrypoints,
      [{ type: 'global', title: 'Chat Hygiene' }],
    );

    assert.equal(byName.get('delete_history_entry').annotations?.destructiveHint, true);
    assert.equal(byName.get('clear_history').annotations?.destructiveHint, true);
  });

  it('serves ui://chat-renamer/app.html with no leftover inline markers', async () => {
    const res = await client.readResource({ uri: 'ui://chat-renamer/app.html' });
    assert.ok(res.contents.length >= 1);
    const html = res.contents[0].text;
    assert.ok(typeof html === 'string' && html.length > 10_000);
    assert.match(html, /<!doctype html>/i);
    assert.equal(html.includes('/*__INLINE_CSS__*/'), false);
    assert.equal(html.includes('/*__INLINE_JS__*/'), false);
  });

  it('exercises all 11 tools end-to-end and handles invalid args cleanly', async () => {
    // 1. open_chat_renamer
    const openR = await client.callTool({ name: 'open_chat_renamer', arguments: {} });
    assert.equal(openR.isError, undefined);
    assert.equal(openR.structuredContent.view, 'aux_pane');

    // 2. open_chat_hygiene
    const openH = await client.callTool({ name: 'open_chat_hygiene', arguments: {} });
    assert.equal(openH.isError, undefined);
    assert.equal(openH.structuredContent.view, 'global');

    // 3. record_candidates
    const cand = await client.callTool({
      name: 'record_candidates',
      arguments: {
        conversationId: 'conv-1',
        options: [
          { label: 'Short', title: 'Fix Auth' },
          { label: 'Conv', title: 'fix(auth): token expiry', style: 'conventional' },
        ],
      },
    });
    assert.equal(cand.structuredContent.candidates.options.length, 2);

    // 4. record_rename_state (clears candidates for conv-1)
    const rec = await client.callTool({
      name: 'record_rename_state',
      arguments: {
        conversationId: 'conv-1',
        title: 'Fix Auth',
        source: 'pick',
        tags: ['bug', 'auth'],
      },
    });
    assert.equal(rec.structuredContent.lastRename.title, 'Fix Auth');
    assert.equal(rec.structuredContent.candidates, null);
    const entryId = rec.structuredContent.lastRename.id;

    // 5. sync_inventory
    const inv = await client.callTool({
      name: 'sync_inventory',
      arguments: {
        conversations: [
          { conversationId: 'conv-1', title: 'Fix Auth', pinned: true, tags: ['bug'] },
          { conversationId: 'conv-2', title: 'Untitled' },
        ],
      },
    });
    assert.equal(inv.structuredContent.inventory.totalCount, 2);
    assert.equal(inv.structuredContent.inventory.untitledCount, 1);

    // 6. get_rename_state
    const got = await client.callTool({
      name: 'get_rename_state',
      arguments: { view: 'aux_pane', conversationId: 'conv-1' },
    });
    assert.equal(got.structuredContent.activeConversation.currentTitle, 'Fix Auth');
    assert.equal(got.structuredContent.activeConversation.pinned, true);

    // 7. get_config & 8. save_config
    const cfg0 = await client.callTool({ name: 'get_config', arguments: {} });
    assert.equal(cfg0.structuredContent.config.autoRename.enabled, true);

    const cfg1 = await client.callTool({
      name: 'save_config',
      arguments: {
        autoRename: { mode: 'periodic', cadence: 3 },
        ui: { locale: 'ru' },
      },
    });
    assert.equal(cfg1.structuredContent.config.autoRename.mode, 'periodic');
    assert.equal(cfg1.structuredContent.config.autoRename.cadence, 3);
    assert.equal(cfg1.structuredContent.config.ui.locale, 'ru');

    // 9. set_conversation_lock
    const locked = await client.callTool({
      name: 'set_conversation_lock',
      arguments: { conversationId: 'conv-1', locked: true },
    });
    assert.equal(locked.structuredContent.conversations['conv-1'].lockedByManualEdit, true);

    // 10. delete_history_entry
    const del = await client.callTool({
      name: 'delete_history_entry',
      arguments: { id: entryId },
    });
    assert.equal(del.structuredContent.history.length, 0);

    // 11. clear_history
    await client.callTool({
      name: 'record_rename_state',
      arguments: { conversationId: 'conv-2', title: 'Keep Me', source: 'auto' },
    });
    await client.callTool({
      name: 'record_rename_state',
      arguments: { conversationId: 'conv-3', title: 'Drop Me', source: 'auto' },
    });
    const clrOne = await client.callTool({
      name: 'clear_history',
      arguments: { conversationId: 'conv-3' },
    });
    assert.equal(clrOne.structuredContent.history.length, 1);
    const clrAll = await client.callTool({ name: 'clear_history', arguments: {} });
    assert.equal(clrAll.structuredContent.history.length, 0);

    // Invalid args must return an error result rather than crashing the server.
    const bad = await client.callTool({
      name: 'record_candidates',
      arguments: { conversationId: 'conv-1', options: [] },
    });
    assert.equal(bad.isError, true);
  });

  it('tracks hook-state.json lastActiveConversationId when get_rename_state omits conversationId and toggles lock consistently', async () => {
    await client.callTool({
      name: 'record_rename_state',
      arguments: { conversationId: 'chat-a', title: 'Chat A Title', source: 'auto' },
    });
    await client.callTool({
      name: 'record_rename_state',
      arguments: { conversationId: 'chat-b', title: 'Chat B Title', source: 'auto' },
    });

    // Point hook-state.json to Chat A.
    writeFileSync(
      join(dataDir, 'hook-state.json'),
      JSON.stringify({ schemaVersion: 2, lastActiveConversationId: 'chat-a', entries: {} }),
      'utf8',
    );
    const snapA = await client.callTool({ name: 'get_rename_state', arguments: {} });
    assert.equal(snapA.structuredContent.activeConversationId, 'chat-a');
    assert.equal(snapA.structuredContent.activeConversation.currentTitle, 'Chat A Title');

    // Switch hook-state.json to Chat B without passing conversationId.
    writeFileSync(
      join(dataDir, 'hook-state.json'),
      JSON.stringify({ schemaVersion: 2, lastActiveConversationId: 'chat-b', entries: {} }),
      'utf8',
    );
    const snapB = await client.callTool({ name: 'get_rename_state', arguments: {} });
    assert.equal(snapB.structuredContent.activeConversationId, 'chat-b');
    assert.equal(snapB.structuredContent.activeConversation.currentTitle, 'Chat B Title');

    // Lock and unlock Chat B and verify conversations map stays consistent.
    const lockRes = await client.callTool({
      name: 'set_conversation_lock',
      arguments: { conversationId: 'chat-b', locked: true },
    });
    assert.equal(lockRes.structuredContent.conversations['chat-b'].lockedByManualEdit, true);
    const unlockRes = await client.callTool({
      name: 'set_conversation_lock',
      arguments: { conversationId: 'chat-b', locked: false },
    });
    assert.equal(unlockRes.structuredContent.conversations['chat-b'].lockedByManualEdit, false);
  });
});

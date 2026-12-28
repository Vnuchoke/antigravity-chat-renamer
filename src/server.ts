import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  RESOURCE_MIME_TYPE,
  registerAppResource,
  registerAppTool,
} from '@modelcontextprotocol/ext-apps/server';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import {
  buildAppViewSnapshot,
  clearHistory,
  deleteHistoryEntry,
  loadConfig,
  recordRename,
  saveCandidates,
  saveConfig,
  setConversationLock,
  syncInventory,
} from './store.js';

declare const __PLUGIN_VERSION__: string;
const PLUGIN_VERSION =
  typeof __PLUGIN_VERSION__ === 'string' && __PLUGIN_VERSION__.trim().length > 0
    ? __PLUGIN_VERSION__
    : '2.0.0';

const __dirname = dirname(fileURLToPath(import.meta.url));
const APP_URI = 'ui://chat-renamer/app.html';
const APP_HTML_PATH = resolve(__dirname, 'app.html');
const MAX_APP_HTML_BYTES = 10 * 1024 * 1024;

function isReadableHtmlFile(filePath: string): boolean {
  try {
    if (!existsSync(filePath)) return false;
    const stats = statSync(filePath);
    return stats.isFile() && stats.size > 0 && stats.size < MAX_APP_HTML_BYTES;
  } catch {
    return false;
  }
}

function readAppHtml(): string {
  const overridePath = (process.env.CHAT_RENAMER_APP_HTML ?? '').trim();
  const useOverride =
    overridePath.length > 0 &&
    overridePath.toLowerCase().endsWith('.html') &&
    isReadableHtmlFile(overridePath);

  const target = useOverride ? overridePath : APP_HTML_PATH;
  if (!isReadableHtmlFile(target)) {
    throw new Error('UI bundle is missing or invalid. Run "npm run build" in the plugin directory.');
  }
  return readFileSync(target, 'utf-8');
}

function sanitizeErrorMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  const cleaned = raw
    .replace(/[A-Za-z]:[\\/][^\s"'`,;)]*/g, '[path]')
    .replace(/(^|[\s"'`(])\/(?:[^\s/"'`,;)]+\/)+[^\s/"'`,;)]*/g, '$1[path]')
    .trim();
  return cleaned || 'Unexpected error.';
}

function toErrorResult(err: unknown) {
  return {
    isError: true as const,
    content: [{ type: 'text' as const, text: sanitizeErrorMessage(err) }],
  };
}

const server = new McpServer({
  name: 'chat-renamer',
  version: PLUGIN_VERSION,
});

registerAppResource(
  server,
  'Rename Chat UI',
  APP_URI,
  {
    description:
      'Interactive UI for AI conversation renaming, organization, settings, and chat hygiene.',
    _meta: {
      ui: {
        prefersBorder: false,
      },
    },
  },
  async () => ({
    contents: [
      {
        uri: APP_URI,
        mimeType: RESOURCE_MIME_TYPE,
        text: readAppHtml(),
        _meta: {
          ui: {
            prefersBorder: false,
          },
        },
      },
    ],
  }),
);

registerAppTool(
  server,
  'open_chat_renamer',
  {
    title: 'Rename Chat',
    description: 'Open the Rename Chat side panel for the current conversation.',
    annotations: { readOnlyHint: true },
    inputSchema: {
      note: z.string().max(500).optional().describe('Optional note or hint context.'),
      conversationId: z
        .string()
        .max(128)
        .optional()
        .describe('Optional explicit conversation ID to display.'),
    },
    _meta: {
      ui: {
        resourceUri: APP_URI,
      },
      'com.google.antigravity/ui': {
        entrypoints: [{ type: 'aux_pane', title: 'Rename Chat', hideFloatingComposer: true }],
      },
    },
  },
  async ({ conversationId }) => {
    try {
      const snapshot = buildAppViewSnapshot('aux_pane', PLUGIN_VERSION, conversationId);
      const lastTitle = snapshot.activeConversation?.currentTitle || snapshot.state.lastRename?.title;
      const text = lastTitle
        ? `Rename Chat ready. Current title: "${lastTitle}".`
        : 'Rename Chat side panel ready. Use the controls or /rename-ai to rename the current chat.';
      return {
        content: [{ type: 'text', text }],
        structuredContent: { ...snapshot },
      };
    } catch (err) {
      return toErrorResult(err);
    }
  },
);

registerAppTool(
  server,
  'open_chat_hygiene',
  {
    title: 'Chat Hygiene',
    description: 'Open the global Chat Hygiene view for inventory cleanup and batch organization.',
    annotations: { readOnlyHint: true },
    inputSchema: {},
    _meta: {
      ui: {
        resourceUri: APP_URI,
      },
      'com.google.antigravity/ui': {
        entrypoints: [{ type: 'global', title: 'Chat Hygiene' }],
      },
    },
  },
  async () => {
    try {
      const snapshot = buildAppViewSnapshot('global', PLUGIN_VERSION);
      const total = snapshot.state.inventory?.totalCount ?? 0;
      const untitled = snapshot.state.inventory?.untitledCount ?? 0;
      const text = snapshot.state.inventory
        ? `Chat Hygiene ready. Synced conversations: ${total} (${untitled} untitled).`
        : 'Chat Hygiene ready. Sync inventory or run /tidy-chats to inspect conversations.';
      return {
        content: [{ type: 'text', text }],
        structuredContent: { ...snapshot },
      };
    } catch (err) {
      return toErrorResult(err);
    }
  },
);

registerAppTool(
  server,
  'record_rename_state',
  {
    title: 'Record Rename State',
    description:
      'Record a conversation rename or organization update so the UI stays in sync with per-chat Undo/Redo.',
    annotations: { idempotentHint: false },
    inputSchema: {
      conversationId: z.string().trim().min(1).max(128),
      title: z.string().max(120),
      previousTitle: z.string().max(120).optional(),
      isUndo: z.boolean().optional(),
      source: z.enum(['auto', 'manual', 'undo', 'redo', 'pick', 'batch', 'organize']).optional(),
      tags: z.array(z.string().max(40)).max(20).optional(),
      pinned: z.boolean().optional(),
      starred: z.boolean().optional(),
      archived: z.boolean().optional(),
      conversationGroupId: z.string().max(128).optional(),
    },
    _meta: {
      ui: {
        visibility: ['model', 'app'],
      },
    },
  },
  async (input) => {
    try {
      const state = recordRename(input);
      return {
        content: [{ type: 'text', text: `Recorded rename state: "${input.title || '(auto)'}".` }],
        structuredContent: { ...state },
      };
    } catch (err) {
      return toErrorResult(err);
    }
  },
);

registerAppTool(
  server,
  'record_candidates',
  {
    title: 'Record Title Candidates',
    description: 'Store candidate titles for interactive picking in the Rename Chat UI.',
    annotations: { idempotentHint: true },
    inputSchema: {
      conversationId: z.string().trim().min(1).max(128),
      options: z
        .array(
          z.object({
            label: z.string().trim().min(1).max(40),
            title: z.string().trim().min(1).max(120),
            style: z.string().max(40).optional(),
          }),
        )
        .min(1)
        .max(6),
    },
    _meta: {
      ui: {
        visibility: ['model', 'app'],
      },
    },
  },
  async ({ conversationId, options }) => {
    try {
      const state = saveCandidates(conversationId, options);
      return {
        content: [
          {
            type: 'text',
            text: `Recorded ${state.candidates?.options.length ?? 0} title candidates.`,
          },
        ],
        structuredContent: { ...state },
      };
    } catch (err) {
      return toErrorResult(err);
    }
  },
);

registerAppTool(
  server,
  'sync_inventory',
  {
    title: 'Sync Conversation Inventory',
    description: 'Persist a snapshot of workspace conversations for the Chat Hygiene view.',
    annotations: { idempotentHint: true },
    inputSchema: {
      conversations: z
        .array(
          z.object({
            conversationId: z.string().trim().min(1).max(128),
            title: z.string().max(200).optional(),
            summary: z.string().max(300).optional(),
            tags: z.array(z.string().max(40)).max(20).optional(),
            pinned: z.boolean().optional(),
            starred: z.boolean().optional(),
            archived: z.boolean().optional(),
            conversationGroupId: z.string().max(128).optional(),
            runState: z.string().max(40).optional(),
            updateTime: z.string().max(64).optional(),
          }),
        )
        .max(500),
    },
    _meta: {
      ui: {
        visibility: ['model', 'app'],
      },
    },
  },
  async ({ conversations }) => {
    try {
      const state = syncInventory(conversations);
      const count = state.inventory?.totalCount ?? 0;
      const untitled = state.inventory?.untitledCount ?? 0;
      return {
        content: [{ type: 'text', text: `Synced ${count} conversations (${untitled} untitled).` }],
        structuredContent: { ...state },
      };
    } catch (err) {
      return toErrorResult(err);
    }
  },
);

registerAppTool(
  server,
  'get_rename_state',
  {
    title: 'Get Rename State',
    description: 'Return the full UI snapshot including state, config, and active conversation.',
    annotations: { readOnlyHint: true },
    inputSchema: {
      view: z.enum(['aux_pane', 'global']).optional(),
      conversationId: z.string().max(128).optional(),
    },
    _meta: {
      ui: {
        visibility: ['app'],
      },
    },
  },
  async ({ view, conversationId }) => {
    try {
      const snapshot = buildAppViewSnapshot(view ?? 'aux_pane', PLUGIN_VERSION, conversationId);
      const label = snapshot.activeConversation?.currentTitle || snapshot.state.lastRename?.title;
      return {
        content: [{ type: 'text', text: label ? `"${label}"` : '(none)' }],
        structuredContent: { ...snapshot },
      };
    } catch (err) {
      return toErrorResult(err);
    }
  },
);

registerAppTool(
  server,
  'get_config',
  {
    title: 'Get Config',
    description: 'Return the effective plugin configuration and workspace override status.',
    annotations: { readOnlyHint: true },
    inputSchema: {},
    _meta: {
      ui: {
        visibility: ['app'],
      },
    },
  },
  async () => {
    try {
      const result = loadConfig();
      return {
        content: [
          {
            type: 'text',
            text: result.workspaceConfigActive
              ? 'Loaded config (workspace override active).'
              : 'Loaded config.',
          },
        ],
        structuredContent: { ...result },
      };
    } catch (err) {
      return toErrorResult(err);
    }
  },
);

registerAppTool(
  server,
  'save_config',
  {
    title: 'Save Config',
    description: 'Persist updates to global plugin settings and return effective config.',
    annotations: { idempotentHint: true },
    inputSchema: {
      autoRename: z
        .object({
          enabled: z.boolean().optional(),
          mode: z.enum(['first_turn_only', 'topic_pivot', 'periodic']).optional(),
          cadence: z.number().int().min(1).max(50).optional(),
          minSubstantiveLen: z.number().int().min(0).max(500).optional(),
          respectManualTitle: z.boolean().optional(),
        })
        .optional(),
      style: z
        .object({
          preset: z.enum(['concise', 'conventional', 'emoji', 'ticket', 'custom']).optional(),
          language: z.enum(['auto', 'en', 'ru', 'de', 'fr', 'es', 'zh', 'ja']).optional(),
          maxWords: z.number().int().min(2).max(15).optional(),
          customTemplate: z.string().max(200).optional(),
          stickyHint: z.boolean().optional(),
        })
        .optional(),
      autoTag: z
        .object({
          enabled: z.boolean().optional(),
          taxonomy: z.array(z.string().max(40)).max(20).optional(),
        })
        .optional(),
      ui: z
        .object({
          locale: z.enum(['auto', 'en', 'ru']).optional(),
        })
        .optional(),
    },
    _meta: {
      ui: {
        visibility: ['app'],
      },
    },
  },
  async ({ autoRename, style, autoTag, ui }) => {
    try {
      const result = saveConfig({ autoRename, style, autoTag, ui });
      return {
        content: [{ type: 'text', text: 'Saved config.' }],
        structuredContent: { ...result },
      };
    } catch (err) {
      return toErrorResult(err);
    }
  },
);

registerAppTool(
  server,
  'set_conversation_lock',
  {
    title: 'Set Conversation Lock',
    description: 'Lock or unlock a conversation against automatic renaming.',
    annotations: { idempotentHint: true },
    inputSchema: {
      conversationId: z.string().trim().min(1).max(128),
      locked: z.boolean(),
    },
    _meta: {
      ui: {
        visibility: ['app'],
      },
    },
  },
  async ({ conversationId, locked }) => {
    try {
      const state = setConversationLock(conversationId, locked);
      return {
        content: [
          {
            type: 'text',
            text: locked
              ? `Locked conversation "${conversationId}" against auto-rename.`
              : `Unlocked conversation "${conversationId}" for auto-rename.`,
          },
        ],
        structuredContent: { ...state },
      };
    } catch (err) {
      return toErrorResult(err);
    }
  },
);

registerAppTool(
  server,
  'delete_history_entry',
  {
    title: 'Delete History Entry',
    description: 'Remove a single record from rename history by ID.',
    annotations: { destructiveHint: true },
    inputSchema: {
      id: z.string().trim().min(1).max(128),
    },
    _meta: {
      ui: {
        visibility: ['app'],
      },
    },
  },
  async ({ id }) => {
    try {
      const state = deleteHistoryEntry(id);
      return {
        content: [{ type: 'text', text: `Deleted history entry "${id}".` }],
        structuredContent: { ...state },
      };
    } catch (err) {
      return toErrorResult(err);
    }
  },
);

registerAppTool(
  server,
  'clear_history',
  {
    title: 'Clear History',
    description: 'Clear rename history globally or for a specific conversation.',
    annotations: { destructiveHint: true },
    inputSchema: {
      conversationId: z.string().max(128).optional(),
    },
    _meta: {
      ui: {
        visibility: ['app'],
      },
    },
  },
  async ({ conversationId }) => {
    try {
      const state = clearHistory(conversationId);
      const text =
        conversationId && conversationId.trim().length > 0
          ? `Cleared history for conversation "${conversationId.trim()}".`
          : 'Cleared all rename history.';
      return {
        content: [{ type: 'text', text }],
        structuredContent: { ...state },
      };
    } catch (err) {
      return toErrorResult(err);
    }
  },
);

let shuttingDown = false;

async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  console.error(`[chat-renamer] Received ${signal}, shutting down MCP server.`);
  try {
    await server.close();
  } catch (err) {
    console.error('[chat-renamer] Error during shutdown:', err);
  }
  process.exit(0);
}

process.on('SIGINT', () => {
  void shutdown('SIGINT');
});
process.on('SIGTERM', () => {
  void shutdown('SIGTERM');
});

const transport = new StdioServerTransport();
server
  .connect(transport)
  .then(() => {
    console.error(`[chat-renamer] MCP server v${PLUGIN_VERSION} connected via stdio.`);
  })
  .catch((err: unknown) => {
    console.error('[chat-renamer] Failed to start MCP server:', err);
    process.exit(1);
  });

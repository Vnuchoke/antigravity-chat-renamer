import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  RESOURCE_MIME_TYPE,
  registerAppResource,
  registerAppTool,
} from '@modelcontextprotocol/ext-apps/server';
import { z } from 'zod';
import { loadState, recordRename } from './store.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const APP_URI = 'ui://chat-renamer/app.html';
const APP_HTML_PATH = resolve(__dirname, 'app.html');

function readAppHtml(): string {
  const overridePath = (process.env.CHAT_RENAMER_APP_HTML || '').trim();
  const target = overridePath && existsSync(overridePath) ? overridePath : APP_HTML_PATH;
  if (!existsSync(target)) {
    throw new Error(`UI bundle not found at ${target}. Run "npm run build" in the plugin directory.`);
  }
  return readFileSync(target, 'utf-8');
}

const server = new McpServer({
  name: 'chat-renamer',
  version: '1.0.0',
});

registerAppResource(
  server,
  'Rename Chat UI',
  APP_URI,
  {
    description: 'Compact side-panel UI for renaming the current Antigravity conversation with AI.',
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
    inputSchema: {
      note: z.string().optional().describe('Optional note or hint context.'),
    },
    _meta: {
      ui: {
        resourceUri: APP_URI,
      },
      'com.google.antigravity/ui': {
        entrypoints: [{ type: 'aux_pane', title: 'Rename Chat' }],
      },
    },
  },
  async () => {
    const state = loadState();
    const text = state.lastRename
      ? `Rename Chat ready. Last renamed: «${state.lastRename.title || '(auto)'}».`
      : 'Rename Chat side panel ready. Use the button or /rename-ai to rename the current chat.';
    return {
      content: [{ type: 'text', text }],
      structuredContent: { ...state },
    };
  },
);

registerAppTool(
  server,
  'record_rename_state',
  {
    title: 'Record Rename State',
    description: 'Record the latest conversation rename result so the Rename Chat side panel stays in sync and enables Undo.',
    inputSchema: {
      conversationId: z.string().min(1).describe('Conversation ID that was renamed.'),
      title: z.string().max(120).describe('New title applied (empty string restores auto summary).'),
      previousTitle: z.string().max(120).optional().describe('Previous title before rename.'),
      isUndo: z.boolean().optional().describe('True if this update restored a previous title.'),
    },
    _meta: {
      ui: {
        visibility: ['model', 'app'],
      },
    },
  },
  async ({ conversationId, title, previousTitle, isUndo }) => {
    const state = recordRename({ conversationId, title, previousTitle, isUndo });
    return {
      content: [{ type: 'text', text: `Recorded rename state: «${title || '(auto)'}».` }],
      structuredContent: { ...state },
    };
  },
);

registerAppTool(
  server,
  'get_rename_state',
  {
    title: 'Get Rename State',
    description: 'Return the latest rename record and recent history for the Rename Chat UI.',
    inputSchema: {},
    _meta: {
      ui: {
        visibility: ['app'],
      },
    },
  },
  async () => {
    const state = loadState();
    return {
      content: [{ type: 'text', text: state.lastRename ? state.lastRename.title : '(none)' }],
      structuredContent: { ...state },
    };
  },
);

const transport = new StdioServerTransport();
await server.connect(transport);
console.error('[chat-renamer] MCP server connected via stdio.');

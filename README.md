# Chat Renamer for Antigravity

**Language:** **English** · [Русский](README.ru.md)

An Antigravity plugin that brings AI-powered chat renaming, organization, and
conversation hygiene to Google Antigravity — with a **Rename Chat** side panel,
a global **Chat Hygiene** hub, an automatic `PreInvocation` rename hook, and
`/rename-ai` + `/tidy-chats` slash commands. **No extra LLM API key required.**

## Prerequisites

- **Node.js `>= 20.0.0`** available on `PATH` (used by the MCP server, the
  auto-rename hook, and the bundled `dist/conv-cli.mjs` CLI — **`python3` is no
  longer required**).

## Features

- **Rename Chat side panel (`aux_pane`):**
  - 1-click **Rename with AI** (`✨`) for the active conversation
  - **3 Options** (`🎯`) — generates 3–4 clickable A/B title candidate chips
  - **Attach to next prompt** (`📎`) via `app.updateModelContext()` when supported by the host
  - **Style preset quick chips** (`Short`, `Conventional`, `Emoji`, `EN`, `RU`, `Ticket`) and custom hint input with clear button
  - **Regenerate** (`↻`) to ask for a noticeably different phrasing
  - **Multi-step Undo / Redo** (`↩` / `↪`, up to 10 steps per chat) with `--expected-conv-id` guard
  - **Per-chat Lock** (`🔒`) to protect a manually chosen title from auto-rename
  - Hardened inline **Edit** (`✎`) with 120-char counter and confirmation before clearing to auto-summary
  - **Organize** (`🏷️`) to rename and apply tags in one step
  - Expandable, searchable rename history with per-row restore/delete and clear
  - Collapsible **Settings** drawer synced to `config.json`
  - Keyboard shortcuts: `Ctrl/Cmd+Enter` (Rename), `E` (Edit), `R` (Refresh), `Esc` (Cancel/Close)
  - Light/dark theme tokens (WCAG AA contrast) and automatic EN/RU localization
- **Chat Hygiene Global Hub (`global` sidebar):**
  - Wide dashboard view when no single chat is active
  - Global settings and default style presets
  - Searchable, source-filterable cross-chat history with **Export JSON** and **Export CSV**
  - Workspace inventory KPI cards (total, untitled, tagged, pinned, archived) synced by `/tidy-chats`
  - 1-click copy buttons for `/tidy-chats` and `/rename-ai`
- **Slash commands:**
  - `/rename-ai [hint]` — rename the active conversation
  - `/rename-ai --set-exact "<title>" [--undo] [--expected-conv-id <id>]` — exact manual rename, undo, or clear (`""`)
  - `/rename-ai --pick [hint]` — generate 3–4 candidates into the side-panel picker
  - `/rename-ai --organize [hint]` — rename and apply tags (plus optional `--pin`, `--star`, `--archive`, `--group`)
  - `/tidy-chats [--yes]` — audit chats, sync inventory, propose a batch plan, and apply approved updates
- **Auto-rename hook (`PreInvocation`):**
  - Smart modes: `topic_pivot` (default diff-gate), `first_turn_only`, and `periodic`
  - Respects manual title locks, trivial/short-prompt gating (with 3× CJK weighting), and per-workspace `.agents/chat-renamer.json` overrides
- **Cross-OS UTF-8 CLI (`dist/conv-cli.mjs`):** Zero-dependency Node 20+ CLI using Base64 `--title-b64` / `--stdin` so Cyrillic, CJK, emoji, quotes, and apostrophes never break shell quoting
- **No extra API key:** Uses your active Antigravity conversation model and local `ConversationService` API
- **Ready out of the box:** Prebuilt `dist/` bundles are committed so installing is a single `git clone`

## Installation

### Recommended: Antigravity CLI

```bash
agy plugin install https://github.com/Vnuchoke/antigravity-chat-renamer
```

Or inside an interactive `agy` session:

```text
/plugin install https://github.com/Vnuchoke/antigravity-chat-renamer
```

Manage the plugin with `agy plugin list`, `agy plugin enable chat-renamer`,
`agy plugin disable chat-renamer`, or `agy plugin uninstall chat-renamer`.

### Alternative methods

#### Manual `git clone`

```bash
# macOS / Linux
git clone https://github.com/Vnuchoke/antigravity-chat-renamer.git ~/.gemini/config/plugins/chat-renamer
```

```powershell
# Windows (PowerShell)
git clone https://github.com/Vnuchoke/antigravity-chat-renamer.git "$env:USERPROFILE\.gemini\config\plugins\chat-renamer"
```

#### Download ZIP (no `git` or `npm` required)

Download the archive (**Code → Download ZIP**) from GitHub and extract it into:

- **macOS / Linux:** `~/.gemini/config/plugins/chat-renamer`
- **Windows:** `%USERPROFILE%\.gemini\config\plugins\chat-renamer`

#### Workspace-level (single project)

Place the folder (or add it as a git submodule) at `.agents/plugins/chat-renamer/`
in the root of your repository so it activates only for that workspace.

#### Custom directory via `plugins.json`

Clone the repo anywhere on disk and reference it in `~/.gemini/config/plugins.json`
(global) or `.agents/plugins.json` (workspace):

```json
{
  "entries": [
    {
      "path": "~/dev",
      "include_only": ["antigravity-chat-renamer"]
    }
  ]
}
```

If **Rename Chat** or **Chat Hygiene** does not appear immediately, reload or
restart the Antigravity App.

## Usage

### Side panel & global hub

1. Open any conversation and click **`+`** in the right-hand side panel → **Rename Chat**.
2. Use **Rename with AI**, **3 Options**, style preset chips, **Regenerate**, **Undo/Redo**, **Edit**, **Lock**, or **Organize**.
3. Open **Chat Hygiene** from the global sidebar to inspect synced inventory, search/export cross-chat history, and adjust global defaults.

### Slash commands

```text
/rename-ai
/rename-ai in English
/rename-ai --pick concise or emoji
/rename-ai --organize mention Docker and Postgres
/rename-ai --set-exact "Fix OAuth refresh race"
/tidy-chats
/tidy-chats --yes
```

## Auto-Rename Hook & Configuration

`hooks.json` registers a lightweight `PreInvocation` hook (`node hooks/auto-rename.mjs`,
5 s timeout) that automatically keeps conversation titles accurate without user
prompts:

| Setting | Default | Description |
| ------- | ------- | ----------- |
| `autoRename.enabled` | `true` | Enable or disable automatic renaming |
| `autoRename.mode` | `"topic_pivot"` | `"topic_pivot"` (update only on significant topic shift), `"first_turn_only"` (rename once), or `"periodic"` (every `cadence` substantive turns) |
| `autoRename.cadence` | `4` | Substantive turns between checks in `topic_pivot` / `periodic` modes (`1`–`50`) |
| `autoRename.minSubstantiveLen` | `25` | Minimum prompt length (CJK/kana/hangul weighted 3×) before triggering (`0`–`500`) |
| `autoRename.respectManualTitle` | `true` | Skip auto-rename when a chat was manually renamed or locked (`🔒`) |
| `style.preset` | `"concise"` | `"concise"`, `"conventional"`, `"emoji"`, `"ticket"`, or `"custom"` |
| `style.language` | `"auto"` | `"auto"`, `"en"`, `"ru"`, `"de"`, `"fr"`, `"es"`, `"zh"`, `"ja"` |
| `style.maxWords` | `6` | Target word limit (`2`–`15`) |
| `autoTag.enabled` | `false` | Suggest/apply tags during auto/organize workflows |
| `autoTag.taxonomy` | `["bug","feature","refactor","docs","devops","research","testing"]` | Preferred lowercase tag taxonomy |
| `ui.locale` | `"auto"` | Panel UI language override (`"auto"`, `"en"`, `"ru"`) |

### Disable auto-rename quickly

- Toggle **Auto-Rename** off in the **Settings** drawer, **or**
- Set environment variable `CHAT_RENAMER_DISABLE_AUTO=1` (the hook still tracks
  `lastActiveConversationId` so the side panel knows which chat is open).

### Workspace overrides (`.agents/chat-renamer.json`)

Place an optional `.agents/chat-renamer.json` file in any repository to override
global settings for that project (the panel shows a badge when active):

```json
{
  "autoRename": {
    "mode": "first_turn_only",
    "respectManualTitle": true
  },
  "style": {
    "preset": "conventional",
    "language": "en",
    "maxWords": 5
  },
  "autoTag": {
    "enabled": true,
    "taxonomy": ["api", "ui", "infra", "docs"]
  }
}
```

## Architecture

Antigravity intentionally isolates `stdio` MCP server processes from
`ANTIGRAVITY_LS_ADDRESS` and `ANTIGRAVITY_CSRF_TOKEN`. Chat Renamer respects
that boundary with a single-writer-per-file design:

```mermaid
flowchart LR
  UI["MCP App UI (dist/app.html)"] <-->|"MCP App RPC"| MCP["MCP Server (dist/server.mjs)"]
  MCP <-->|"Read/Write state.json & config.json"| DATA["PLUGIN_DATA"]
  MCP -->|"Read-only hook-state.json"| DATA
  HOOK["PreInvocation Hook (hooks/auto-rename.mjs)"] -->|"Read-only config.json & state.json"| DATA
  HOOK -->|"Write-only hook-state.json"| DATA
  HOOK -.->|"Silent /rename-ai injection"| AGENT["Active Agent"]
  UI -.->|"sendMessage / updateModelContext"| AGENT
  AGENT -->|"node dist/conv-cli.mjs"| CLI["Conversation CLI (dist/conv-cli.mjs)"]
  CLI <-->|"Local HTTP+JSON + CSRF"| LS["product.v1.ConversationService"]
  AGENT -->|"record_rename_state / record_candidates / sync_inventory"| MCP
```

## Privacy & Storage

All persistent plugin data lives in `${PLUGIN_DATA}` (falling back to
`~/.gemini/antigravity/chat-renamer-data` when unset):

- `config.json` — global user preferences (written by `server.mjs`).
- `state.json` — rename history, per-chat undo/redo stacks, locks, candidates, and synced inventory snapshot (written by `server.mjs`).
- `hook-state.json` — active conversation ID, turn counters, and **SHA-256 prompt hashes only** (written by `hooks/auto-rename.mjs`). **No plaintext user prompt text is ever written to disk.**

All files are written atomically with mode `0o600` (owner read/write only) and
never leave the local machine. `dist/conv-cli.mjs` communicates strictly with
the local `ANTIGRAVITY_LS_ADDRESS` endpoint.

## Troubleshooting

- **Sandbox HTTP block (exit code `2` / `SANDBOX_BLOCKED`):** Inside the agent
  sandbox, local HTTP ports may return `403` / `Port ... not allowed for HTTP`.
  The skills instruct the agent to retry only that single `conv-cli.mjs` call
  outside the sandbox. Exit codes `3` (`MISSING_ENV`) and `4` (`CONV_MISMATCH`)
  are never escalated.
- **`node` not found on `PATH` (mise / nvm / fnm):** Antigravity launches MCP
  servers and hooks using the shell's default `PATH`. Ensure Node.js `>= 20` is
  exposed globally (for example, add your `mise` shims or `nvm` default bin
  directory to your user `PATH`).
- **Side panel doesn't show the latest change:** Click **Refresh** (`R`), switch
  focus back to the panel, or reopen **Rename Chat** after updating the plugin.
- **Corrupt JSON state file:** Corrupt `state.json` or `config.json` files are
  automatically backed up as `*.corrupt.<timestamp>` and cleanly reinitialized.

## Development

```bash
npm ci
npm run typecheck
npm run check:scripts
npm run build
npm test
agy plugin validate .
```

`scripts/build.mjs` checks that `package.json` and `plugin.json` versions match
and produces 3 committed bundles under `dist/`:

- `dist/server.mjs` — Node.js ESM MCP server (`src/server.ts`)
- `dist/conv-cli.mjs` — Node.js ESM zero-dependency CLI (`src/conv-cli.ts`)
- `dist/app.html` — self-contained MCP App HTML (`src/ui/*`)

For UI iteration without restarting the host, set `CHAT_RENAMER_APP_HTML` to an
alternate `.html` bundle path.

## License

[MIT](LICENSE)

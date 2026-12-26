# Chat Renamer for Antigravity

**Language:** **English** · [Русский](README.ru.md)

An Antigravity plugin that brings an OpenChamber-style **Rename with AI** action to Google Antigravity — as a compact side-panel button (**Rename Chat**) and a `/rename-ai` slash command — with **no extra LLM API key** required.

## Features

- **Rename Chat side panel (`aux_pane`):**
  - 1-click **Rename with AI** button for the active conversation
  - Optional hint / style input (e.g. `in English`, `mention Docker`)
  - **Regenerate** (`↻`) to request a noticeably different phrasing
  - **Undo** (`↩`) to restore the previous title
  - Inline manual **Edit** (`✎`)
  - Recent rename history
  - Follows Antigravity's light/dark theme tokens and auto-selects English or Russian UI based on host locale
- **`/rename-ai` slash command:** Works in any chat on **Windows (PowerShell)** and **macOS / Linux (`bash` + `python3`)**
- **No extra API key:** Uses your active Antigravity conversation model and local `ConversationService` API
- **Ready out of the box:** Prebuilt `dist/` bundles are committed so installing is a single `git clone`

## Installation

### Recommended: Antigravity CLI

Install directly from GitHub in one command (works across macOS, Linux, and Windows):

```bash
agy plugin install https://github.com/Vnuchoke/antigravity-chat-renamer
```

Or inside an interactive `agy` session:

```text
/plugin install https://github.com/Vnuchoke/antigravity-chat-renamer
```

Manage the plugin with `agy plugin list`, `agy plugin enable chat-renamer`, `agy plugin disable chat-renamer`, or `agy plugin uninstall chat-renamer`.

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

Because prebuilt `dist/` bundles are committed, you can download the repository archive (**Code → Download ZIP**) from GitHub and extract it into:

- **macOS / Linux:** `~/.gemini/config/plugins/chat-renamer`
- **Windows:** `%USERPROFILE%\.gemini\config\plugins\chat-renamer`

#### Workspace-level (single project)

Place the folder (or add it as a git submodule) at `.agents/plugins/chat-renamer/` in the root of your repository so it activates only for that workspace.

#### Custom directory via `plugins.json`

Clone the repo anywhere on disk (for example `~/dev/antigravity-chat-renamer`) and reference it in `~/.gemini/config/plugins.json` (global) or `.agents/plugins.json` (workspace):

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

Antigravity automatically discovers global plugins. If the **Rename Chat** item does not appear right away in the UI cache, reload or restart the Antigravity App.

## Usage

### Side panel button

1. Open any conversation in the Antigravity App.
2. Click **`+`** in the right-hand side panel and select **Rename Chat**.
3. Optionally enter a hint/style and click **Rename with AI**.
4. Use **Regenerate**, **Undo**, or **Edit** right from the card.

### Slash command

Type `/rename-ai` directly in a conversation:

```text
/rename-ai
/rename-ai in English
/rename-ai mention Docker and Postgres
```

## How It Works

Antigravity isolates `stdio` MCP server processes from `ANTIGRAVITY_LS_ADDRESS` / `ANTIGRAVITY_CSRF_TOKEN` credentials by design. To respect that security boundary cleanly without hacks, hooks, or sidecars:

1. The **Rename Chat** MCP App (`ui://chat-renamer/app.html`) sends `/rename-ai` into the active conversation via `app.sendMessage()`.
2. The agent generates a concise 3–6 word title from the conversation already in context and updates it via the local `product.v1.ConversationService/UpdateConversation` endpoint (UTF-8 safe).
3. The agent calls `record_rename_state` on `chat-renamer_renamer` so the open side panel refreshes immediately and enables **Undo**.

## Development

```bash
npm ci
npm run typecheck
npm run build
```

`scripts/build.mjs` bundles:

- `src/server.ts` → `dist/server.mjs` (Node.js ESM MCP server)
- `src/ui/app.ts` + `src/ui/styles.css` + `src/ui/index.html` → `dist/app.html` (single self-contained HTML document for the MCP App iframe CSP)

## License

[MIT](LICENSE)

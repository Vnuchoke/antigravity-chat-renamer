# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [2.0.1] - 2026-12-29

### Fixed
- **Cross-version test runner (Node 20/22/26 CI):** Replaced `node --test tests` with `scripts/run-tests.mjs` so `npm test` discovers `tests/*.test.mjs` reliably on Node 22 (fixing `MODULE_NOT_FOUND` on Ubuntu and Windows CI).
- **`/tidy-chats` running-chat guard:** Updated `skills/tidy-chats/SKILL.md` to exclude `runState === "RUN_STATE_RUNNING"` (the real `ConversationService` enum) in addition to `"RUNNING"`.
- **No-op rename candidate cleanup:** `recordRename()` now clears matching `state.candidates` even when `title === previousTitle` without creating a duplicate history record.
- **Global Hub initial fetch view:** `initConnection()` now sets `state.view = 'global'` when `hostCapabilities.message` is absent before calling `fetchState()`.

### Changed
- **Russian UI polish:** Localized the primary button label (`Переименовать с ИИ`) and shortened the hint placeholder (`Подсказка / стиль (напр. «баг auth»)`) to prevent clipping at 300px width.
- **Global Settings banner:** Suppressed the duplicate workspace-override banner inside `renderGlobalHub()` where the header badge already displays it.

## [2.0.0] - 2026-12-29

### Breaking
- Replaced inline PowerShell and `python3` skill scripts with the bundled zero-dependency Node.js `>= 20.0.0` CLI (`dist/conv-cli.mjs`). `Node.js >= 20` on `PATH` is now required; `python3` is no longer needed.
- Upgraded `state.json` and `hook-state.json` to `schemaVersion: 2`. Legacy v1 `state.json` files are migrated automatically on load.

### Added
- **Zero-dependency CLI (`dist/conv-cli.mjs`):** Subcommands `get`, `rename` (`--title`, `--title-b64`, `--stdin`, `--clear`, `--expected-conv-id`), `organize` (`--tags`, `--pin`/`--unpin`, `--star`/`--unstar`, `--archive`/`--unarchive`, `--group`/`--clear-group`), `list` (`--root-only`, `--all`, `--include-archived`, `--tag`, `--project-id`), and `batch-update --stdin`, with structured JSON output and classified exit codes (`2` `SANDBOX_BLOCKED`, `3` `MISSING_ENV`, `4` `CONV_MISMATCH`).
- **Chat Hygiene Global Hub (`open_chat_hygiene` / `global` view):** Cross-chat history with search, source filtering, JSON/CSV export, global settings/presets, and workspace inventory KPIs synced via `sync_inventory`.
- **A/B Candidate Picker (`/rename-ai --pick`):** Generates 3–4 clickable title options via `record_candidates` and displays 1-click picker chips in the side panel.
- **Organize & Batch Hygiene (`/rename-ai --organize`, `/tidy-chats`):** Tagging, pinning, starring, archiving, and safe batch updates with confirmation table and `RUNNING`-chat exclusion.
- **Per-chat controls:** Multi-step Undo/Redo stacks (up to 10 steps each), per-chat manual Lock (`🔒`), `--expected-conv-id` overwrite guard, and `app.updateModelContext()` ("Attach to next prompt") support.
- **Auto-rename configuration & workspace overrides:** Persistent `config.json` with `topic_pivot` (default diff-gate), `first_turn_only`, and `periodic` modes, `respectManualTitle`, `CHAT_RENAMER_DISABLE_AUTO=1` opt-out, style presets (`concise`, `conventional`, `emoji`, `ticket`, `custom`), auto-tagging taxonomy, and `.agents/chat-renamer.json` overrides.
- **Settings drawer & UX polish:** Collapsible settings, style preset quick chips, expandable/searchable history, per-row restore/delete, keyboard shortcuts (`Ctrl/Cmd+Enter`, `E`, `R`, `Esc`), non-destructive DOM updates preserving focus/selection, and WCAG AA light/dark theme tokens.
- **Automated testing & cross-OS CI:** `npm test` (`node --test`), `npm run check:scripts`, and GitHub Actions matrix (`ubuntu-latest`/`windows-latest` × Node `20`/`22`) enforcing version parity, bundle presence, and up-to-date committed `dist/`.

### Changed
- Shared `${PLUGIN_DATA}` storage layout with single-writer-per-file separation: `server.mjs` writes `config.json` and `state.json`; `hooks/auto-rename.mjs` writes only `hook-state.json`.
- `skills/rename-ai/SKILL.md` updated to use Base64 `--title-b64` with explicit sandbox-retry rules (escalate only on exit code `2`).
- `rules/chat-renamer.md` updated to cover `/rename-ai` flags, `/tidy-chats`, silent hook mode, and negative scope for file/branch/symbol renames.
- `README.md` and `README.ru.md` rewritten in parity covering Prerequisites, Auto-Rename Hook & Configuration, Architecture, Privacy & Storage, and Troubleshooting.
- `.gitignore` cleaned up to remove unrelated language/IDE templates while keeping all 3 `dist/` bundles tracked.
- `plugin.json` `suggestedPrompts` trimmed to 3 entries (`["/rename-ai", "/rename-ai --pick", "/tidy-chats"]`) for clean `agy plugin validate`.
- `hooks.json` keeps cross-OS relative `node hooks/auto-rename.mjs` command with 5 s timeout.

### Fixed
- Eliminated Turn-1 short/trivial prompt auto-renames and added 3× CJK/kana/hangul character weighting.
- Prevented cross-chat overwrites and stale poll resolutions via `expectedConvId` and monotonic fetch-generation counters.
- Fixed poll timeout UX to show a neutral warning banner with **Keep checking** / **Dismiss** instead of a green success state.
- Fixed `app.connect()` error handling to display an error banner with a working **Retry** button.
- Fixed `state.json` / `config.json` corruption recovery via automatic `*.corrupt.<timestamp>` backup.
- Prevented Windows `EPERM`/`EBUSY` race failures with atomic UUID-suffixed writes and retries.

### Security
- Replaced plaintext `lastPromptText` storage in `hook-state.json` with SHA-256 prompt hashes only; enforced `0o600` file permissions.
- Capped hook `stdin` reads at 1 MiB and guarded map lookups against prototype pollution.
- Sanitized control characters and BiDi overrides in titles/IDs/tags and stripped absolute filesystem paths from MCP error messages.
- Documented untrusted-data prompt-injection rules and secrets/PII exclusion in `rename-ai` and `tidy-chats` skills.

## [1.0.0] - 2026-12-27

### Added
- Initial **Rename Chat** side panel (`aux_pane`) MCP App with 1-click AI rename, hint input, regenerate, single-step undo, inline edit, history, and EN/RU localization.
- `/rename-ai` slash command with PowerShell and `python3` snippets against `product.v1.ConversationService`.
- Prebuilt `dist/server.mjs` and `dist/app.html` bundles committed for zero-build installation.

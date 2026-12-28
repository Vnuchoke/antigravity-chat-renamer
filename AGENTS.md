# Contributor & Agent Guidelines

This root `AGENTS.md` is for contributors and coding agents working inside this
repository. It is ignored by Antigravity for end users (end-user plugin rules
live under `rules/`).

## Before Making Changes

- Run `git pull --ff-only` before editing so this clone stays in sync with
  `origin/main` and any secondary clones on other machines or environments.

## Build & Verification

- After editing anything under `src/` or `scripts/build.mjs`:
  ```bash
  npm run typecheck
  npm run check:scripts
  npm run build
  npm test
  ```
- Edits solely under `hooks/`, `skills/`, `rules/`, or docs do **not** require
  rebuilding `dist/` (still run `npm run check:scripts` and `npm test` after
  editing `hooks/auto-rename.mjs`).
- Always commit all 3 regenerated `dist/` bundles:
  - `dist/server.mjs`
  - `dist/conv-cli.mjs`
  - `dist/app.html`
  Prebuilt `dist/` artifacts are tracked so the plugin works immediately after
  `git clone`, ZIP extraction, or `agy plugin install`.
- Validate the plugin manifest and components before committing:
  ```bash
  agy plugin validate .
  ```
  Note: `agy plugin validate --strict` emits an expected non-fatal warning for
  this root `AGENTS.md` contributor file (zero errors).

## Cross-OS Workflow (Windows & WSL)

- Keep separate `node_modules` directories per OS. Never run `npm` or `node`
  builds from WSL against a Windows mount (`/mnt/c/...`), because native
  `esbuild` binaries are platform-specific.
- Keep LF line endings as enforced by `.gitattributes`.
- After `git push`, fast-forward (`git pull --ff-only`) any secondary clone
  (for example, the mirrored copy in Windows or WSL). No rebuild is needed on
  the pulled side because `dist/` is committed — restart the plugin's MCP
  server or reopen the **Rename Chat** side panel to pick up changes.

## Commits

- Use Conventional Commits (`feat:`, `fix:`, `docs:`, `chore:`, etc.),
  imperative mood, no trailing period, subject ≤ 72 characters.
- Do not add AI attribution or `Co-authored-by` trailers for AI agents.

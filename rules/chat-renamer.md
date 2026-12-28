---
trigger: model_decision
description: "Use rename-ai or tidy-chats when the user sends /rename-ai (including --set-exact, --undo, --pick, --organize, or silent hook prompts), sends /tidy-chats, or asks to rename/organize Antigravity conversations. Do not trigger for renaming files, folders, branches, or code symbols."
---

# Chat Renamer

## When to apply

- The user invokes `/rename-ai` (including `--set-exact`, `--undo`, `--redo`, `--pick`, `--organize`), or asks to rename, retitle, or regenerate the title of the current Antigravity conversation:
  1. Read and follow `skills/rename-ai/SKILL.md`.
  2. Apply updates via UTF-8 safe `dist/conv-cli.mjs` (Base64 `--title-b64` or `--stdin`, retry outside sandbox only on exit code `2`).
  3. When `chat-renamer_renamer` is available, call `record_rename_state` (or `record_candidates` for `--pick`) so the **Rename Chat** side panel stays in sync.
- The `PreInvocation` auto-rename hook requests a silent rename:
  1. Follow the silent mode rules in `skills/rename-ai/SKILL.md` (`source: "auto"`).
  2. Do not mention the rename in the assistant reply.
- The user invokes `/tidy-chats` or asks to audit, tag, archive, or batch-rename multiple conversations:
  1. Read and follow `skills/tidy-chats/SKILL.md`.
  2. Use `dist/conv-cli.mjs list` / `batch-update --stdin` and confirm changes before mutating (unless `--yes` / `--apply` is given).
  3. When `chat-renamer_renamer` is available, call `sync_inventory` to refresh the **Chat Hygiene** global hub.

## When NOT to apply

Do **not** trigger this rule or these skills when the user asks to rename:
- files or directories,
- git branches, tags, commits, or repositories, or
- code symbols (variables, functions, classes, types, packages).

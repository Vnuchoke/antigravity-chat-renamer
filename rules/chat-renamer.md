---
trigger: model_decision
description: "Use the rename-ai skill and sync the Rename Chat side panel when the user sends /rename-ai (including from the side panel button) or asks to rename/retitle the current conversation."
---

# Chat Renamer

When the user asks to rename, retitle, or regenerate the title of the current
conversation — or sends `/rename-ai` as plain text from the **Rename Chat** side
panel:

1. Read and follow the `rename-ai` skill (`skills/rename-ai/SKILL.md`).
2. Update the title via UTF-8 safe `product.v1.ConversationService/UpdateConversation`.
3. Always call `chat-renamer_renamer/record_rename_state` afterward so the
   **Rename Chat** side panel history and **Undo** button stay in sync.

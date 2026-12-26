---
name: rename-ai
description: >-
  Regenerate a short, meaningful title for the current Antigravity conversation
  using AI (via the chat-renamer plugin) or open the Rename Chat side panel.
  Use when the user invokes /rename-ai or asks to rename/regenerate the title
  of the current chat.
---

# Rename Chat with AI (`/rename-ai`)

Rename the current Antigravity conversation immediately using the local
`product.v1.ConversationService` HTTP+JSON API and keep the **Rename Chat**
side panel in sync via `chat-renamer_renamer/record_rename_state`.

## 1. Choose the new title

- **Manual or Undo mode** (`/rename-ai --set-exact "<title>"` with optional `--undo`):
  Use the **exact** string given (including `""` when restoring auto-summary on `--undo`). Do NOT reword it.
- **Default AI mode** (`/rename-ai` or `/rename-ai <hint>`):
  Based on the conversation already in your context, pick ONE short, specific title:
  - **Length:** 3–6 words.
  - **Language:** same language as the conversation, unless `<hint>` specifies another language.
  - **Style:** concrete summary of the task/outcome; no quotes, no trailing period, no generic filler ("Help with…", "Question about…", "Помощь с…", "Вопрос о…").
  - If the user asked for a different variant (e.g. `Suggest a different phrasing from "…"` or `Предложи другой вариант, отличный от «…»`), pick a noticeably different phrasing.

## 2. Apply via `ConversationService` (UTF-8 safe)

Run the snippet for your platform inside `run_command` (works inside the sandbox; do NOT bypass unless it fails).

### Windows (PowerShell 5.1+)

```powershell
$ProgressPreference = 'SilentlyContinue'
$newTitle = '<NEW_TITLE>' # escape single quotes as ''
$convId = $env:ANTIGRAVITY_CONVERSATION_ID
$baseUrl = "http://$env:ANTIGRAVITY_LS_ADDRESS/product.v1.ConversationService"
$headers = @{
  'Connect-Protocol-Version' = '1'
  'x-antigravity-csrf-token' = $env:ANTIGRAVITY_CSRF_TOKEN
}

$getBody = [System.Text.Encoding]::UTF8.GetBytes((@{ conversationId = $convId } | ConvertTo-Json -Compress))
$getResp = Invoke-WebRequest -Method Post -Uri "$baseUrl/GetConversation" -Headers $headers -ContentType 'application/json; charset=utf-8' -Body $getBody -UseBasicParsing
$prevJson = [System.Text.Encoding]::UTF8.GetString($getResp.RawContentStream.ToArray()) | ConvertFrom-Json
$oldTitle = if ($prevJson.annotations -and $prevJson.annotations.title) { $prevJson.annotations.title } else { '' }

$updBody = [System.Text.Encoding]::UTF8.GetBytes((@{ conversationId = $convId; annotations = @{ title = $newTitle } } | ConvertTo-Json -Compress))
$updResp = Invoke-WebRequest -Method Post -Uri "$baseUrl/UpdateConversation" -Headers $headers -ContentType 'application/json; charset=utf-8' -Body $updBody -UseBasicParsing
$updJson = [System.Text.Encoding]::UTF8.GetString($updResp.RawContentStream.ToArray()) | ConvertFrom-Json

[pscustomobject]@{
  conversationId = $convId
  previousTitle  = $oldTitle
  newTitle       = $updJson.annotations.title
} | ConvertTo-Json -Compress
```

### macOS / Linux (`python3`)

```bash
NEW_TITLE='<NEW_TITLE>' \
python3 - <<'PY'
import json, os, urllib.request

conv_id = os.environ["ANTIGRAVITY_CONVERSATION_ID"]
base_url = f"http://{os.environ['ANTIGRAVITY_LS_ADDRESS']}/product.v1.ConversationService"
headers = {
    "Content-Type": "application/json; charset=utf-8",
    "Connect-Protocol-Version": "1",
    "x-antigravity-csrf-token": os.environ["ANTIGRAVITY_CSRF_TOKEN"],
}

def call(method, payload):
    req = urllib.request.Request(
        f"{base_url}/{method}",
        data=json.dumps(payload, ensure_ascii=False).encode("utf-8"),
        headers=headers,
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=15) as resp:
        return json.loads(resp.read().decode("utf-8") or "{}")

prev = call("GetConversation", {"conversationId": conv_id})
old_title = (prev.get("annotations") or {}).get("title") or ""
new_title = os.environ["NEW_TITLE"]
upd = call("UpdateConversation", {"conversationId": conv_id, "annotations": {"title": new_title}})

print(json.dumps({
    "conversationId": conv_id,
    "previousTitle": old_title,
    "newTitle": (upd.get("annotations") or {}).get("title") or "",
}, ensure_ascii=False))
PY
```

## 3. Sync the Rename Chat side panel

Call `call_mcp_tool` with:
- `ServerName`: `"chat-renamer_renamer"`
- `ToolName`: `"record_rename_state"`
- `Arguments`: `{ "conversationId": "<convId>", "title": "<newTitle>", "previousTitle": "<oldTitle>", "isUndo": <true|false> }`

If `chat-renamer_renamer` is not available in the current turn, skip this step silently — the conversation title is already updated.

## 4. Reply concisely

Reply with one short line showing the new title in the conversation's language (e.g. `Title updated: "<title>"` or `Название обновлено: «<title>»`).

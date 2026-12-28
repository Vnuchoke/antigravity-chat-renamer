import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const MIN_SUBSTANTIVE_LEN = 25;
const RENAME_EVERY_N_SUBSTANTIVE = 4;

async function readStdin() {
  process.stdin.setEncoding('utf8');
  let data = '';
  for await (const chunk of process.stdin) {
    data += chunk;
  }
  return data;
}

function respond(obj) {
  process.stdout.write(`${JSON.stringify(obj)}\n`);
}

function getStatePath(artifactDirectoryPath) {
  if (typeof artifactDirectoryPath !== 'string' || !artifactDirectoryPath.trim()) {
    return null;
  }
  return join(artifactDirectoryPath, 'scratch', '.chat_renamer_hook_state.json');
}

function loadState(statePath) {
  if (!statePath || !existsSync(statePath)) return {};
  try {
    const parsed = JSON.parse(readFileSync(statePath, 'utf8'));
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function saveState(statePath, state) {
  if (!statePath) return;
  try {
    mkdirSync(dirname(statePath), { recursive: true });
    const tmpPath = `${statePath}.${process.pid}.tmp`;
    writeFileSync(tmpPath, `${JSON.stringify(state, null, 2)}\n`, 'utf8');
    renameSync(tmpPath, statePath);
  } catch {
    // Fail open: state persistence failure must never break a turn.
  }
}

function buildInjectResponse() {
  return {
    injectSteps: [
      {
        systemMessage: {
          systemMessage:
            '[chat-renamer auto-rename] Before writing your final response to the user in this turn, silently update the current conversation title using the `rename-ai` skill (`skills/rename-ai/SKILL.md`): run `ConversationService/UpdateConversation` (UTF-8 safe) with a concise 3-6 word title in the conversation\'s language reflecting the task, and call `chat-renamer_renamer/record_rename_state` if available. Do NOT output a separate "Title updated" / "Название обновлено" confirmation line — proceed directly with your normal, full response so the user sees your answer unobstructed.',
        },
      },
    ],
  };
}

async function main() {
  let raw = '';
  try {
    raw = (await readStdin()).trim();
  } catch {
    respond({});
    return;
  }

  if (!raw) {
    respond({});
    return;
  }

  let payload;
  try {
    payload = JSON.parse(raw);
  } catch {
    respond({});
    return;
  }

  if (!payload || typeof payload !== 'object') {
    respond({});
    return;
  }

  // Only inspect at the very beginning of a turn (not on follow-up tool rounds).
  if (payload.invocationNum !== 0) {
    respond({});
    return;
  }

  const convId =
    typeof payload.conversationId === 'string' && payload.conversationId.trim()
      ? payload.conversationId.trim()
      : 'default';
  const lastUserInput = typeof payload.lastUserInput === 'string' ? payload.lastUserInput : '';
  const trimmedInput = lastUserInput.trim();

  const statePath = getStatePath(payload.artifactDirectoryPath);
  const allState = loadState(statePath);
  const entry =
    allState[convId] && typeof allState[convId] === 'object'
      ? {
          hasRenamed: Boolean(allState[convId].hasRenamed),
          substantiveSinceRename: Number(allState[convId].substantiveSinceRename) || 0,
          lastPromptText:
            typeof allState[convId].lastPromptText === 'string'
              ? allState[convId].lastPromptText
              : '',
        }
      : {
          hasRenamed: false,
          substantiveSinceRename: 0,
          lastPromptText: '',
        };

  // Deduplicate repeated invocationNum === 0 for the exact same prompt (e.g. Plan -> Execute handoff).
  if (trimmedInput && entry.lastPromptText === trimmedInput) {
    respond({});
    return;
  }

  // Skip when the user prompt explicitly mentions the rename-ai skill, and reset counter.
  if (/rename-ai/i.test(lastUserInput)) {
    entry.hasRenamed = true;
    entry.substantiveSinceRename = 0;
    entry.lastPromptText = trimmedInput;
    allState[convId] = entry;
    saveState(statePath, allState);
    respond({});
    return;
  }

  entry.lastPromptText = trimmedInput;

  // Always rename on the first turn of a conversation.
  if (!entry.hasRenamed) {
    entry.hasRenamed = true;
    entry.substantiveSinceRename = 0;
    allState[convId] = entry;
    saveState(statePath, allState);
    respond(buildInjectResponse());
    return;
  }

  // Skip short/trivial follow-ups ("ок", "да сделай это", etc.).
  if (trimmedInput.length < MIN_SUBSTANTIVE_LEN) {
    allState[convId] = entry;
    saveState(statePath, allState);
    respond({});
    return;
  }

  entry.substantiveSinceRename += 1;
  if (entry.substantiveSinceRename >= RENAME_EVERY_N_SUBSTANTIVE) {
    entry.substantiveSinceRename = 0;
    allState[convId] = entry;
    saveState(statePath, allState);
    respond(buildInjectResponse());
    return;
  }

  allState[convId] = entry;
  saveState(statePath, allState);
  respond({});
}

main().catch(() => respond({}));

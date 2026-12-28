import { createHash, randomUUID } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const MAX_STDIN_BYTES = 1024 * 1024; // 1 MiB
const MAX_ENTRIES = 200;
const MAX_RENAME_ATTEMPTS = 5;
const RETRYABLE_RENAME_CODES = new Set(['EPERM', 'EBUSY', 'EACCES']);
const CJK_CHAR_RE = /[\u3040-\u30FF\u3400-\u4DBF\u4E00-\u9FFF\uAC00-\uD7AF\uF900-\uFAFF]/u;
const COMMAND_SKIP_RE = /^\s*\/(rename-ai|tidy-chats)\b/i;

const TRIVIAL_PROMPT_SET = new Set([
  // English
  'hi',
  'hello',
  'hey',
  'yo',
  'sup',
  'ok',
  'okay',
  'k',
  'kk',
  'yes',
  'yep',
  'yeah',
  'no',
  'nope',
  'sure',
  'thanks',
  'thank you',
  'thx',
  'ty',
  'continue',
  'go',
  'go on',
  'next',
  'done',
  'good',
  'great',
  'cool',
  'nice',
  'fine',
  'bye',
  'test',
  'ping',
  'proceed',
  // Russian
  'привет',
  'здравствуйте',
  'здарова',
  'хай',
  'ку',
  'да',
  'нет',
  'ок',
  'окей',
  'ага',
  'угу',
  'спасибо',
  'спс',
  'благодарю',
  'продолжай',
  'продолжи',
  'дальше',
  'давай',
  'хорошо',
  'ладно',
  'ясно',
  'понятно',
  'отлично',
  'супер',
  'тест',
  'пока',
  // CJK
  '你好',
  '嗨',
  '谢谢',
  '好的',
  '好',
  '嗯',
  '是',
  '不是',
  '继续',
  'こんにちは',
  'はい',
  'いいえ',
  'ありがとう',
  '続けて',
  '안녕',
  '안녕하세요',
  '네',
  '아니오',
  '고마워',
  '계속',
]);

const VALID_MODES = new Set(['first_turn_only', 'topic_pivot', 'periodic']);
const VALID_PRESETS = new Set(['concise', 'conventional', 'emoji', 'ticket', 'custom']);
const VALID_LANGS = new Set(['auto', 'en', 'ru', 'de', 'fr', 'es', 'zh', 'ja']);

const DEFAULT_CONFIG = {
  schemaVersion: 1,
  autoRename: {
    enabled: true,
    mode: 'topic_pivot',
    cadence: 4,
    minSubstantiveLen: 25,
    respectManualTitle: true,
  },
  style: {
    preset: 'concise',
    language: 'auto',
    maxWords: 6,
    customTemplate: '',
    stickyHint: false,
  },
  autoTag: {
    enabled: false,
    taxonomy: ['bug', 'feature', 'refactor', 'docs', 'devops', 'research', 'testing'],
  },
  ui: {
    locale: 'auto',
  },
};

function hasOwn(obj, key) {
  return obj !== null && typeof obj === 'object' && Object.prototype.hasOwnProperty.call(obj, key);
}

function isSafeKey(key) {
  return key !== '__proto__' && key !== 'constructor' && key !== 'prototype';
}

function isUsablePathValue(val) {
  if (typeof val !== 'string') return false;
  const trimmed = val.trim();
  return trimmed.length > 0 && !trimmed.includes('${PLUGIN_DATA}');
}

function resolveDataDir(env = process.env) {
  if (isUsablePathValue(env.PLUGIN_DATA)) {
    return resolve(env.PLUGIN_DATA.trim());
  }
  return join(homedir(), '.gemini', 'antigravity', 'chat-renamer-data');
}

function sleepSync(ms) {
  if (ms <= 0) return;
  try {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
  } catch {
    const deadline = Date.now() + ms;
    while (Date.now() < deadline) {
      // Fallback busy wait if SharedArrayBuffer is unavailable.
    }
  }
}

function atomicWriteJson(filePath, data) {
  mkdirSync(dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.${randomUUID()}.tmp`;
  const serialized = `${JSON.stringify(data, null, 2)}\n`;

  try {
    writeFileSync(tmpPath, serialized, { encoding: 'utf8', mode: 0o600 });
    let lastErr = null;
    for (let attempt = 1; attempt <= MAX_RENAME_ATTEMPTS; attempt += 1) {
      try {
        renameSync(tmpPath, filePath);
        return;
      } catch (err) {
        lastErr = err;
        const code = err && typeof err === 'object' && 'code' in err ? String(err.code) : '';
        if (!RETRYABLE_RENAME_CODES.has(code) || attempt === MAX_RENAME_ATTEMPTS) {
          throw err;
        }
        sleepSync(10 * attempt);
      }
    }
    throw lastErr;
  } catch (err) {
    try {
      if (existsSync(tmpPath)) {
        unlinkSync(tmpPath);
      }
    } catch {
      // Best-effort cleanup of temp file.
    }
    throw err;
  }
}

function readJsonSafe(filePath) {
  if (!filePath || !existsSync(filePath)) return null;
  try {
    const parsed = JSON.parse(readFileSync(filePath, 'utf8'));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function mergeConfigSection(base, override) {
  if (!override || typeof override !== 'object' || Array.isArray(override)) {
    return base;
  }
  const out = { ...base };
  if (hasOwn(override, 'autoRename') && override.autoRename && typeof override.autoRename === 'object') {
    const ar = override.autoRename;
    if (typeof ar.enabled === 'boolean') out.autoRename = { ...out.autoRename, enabled: ar.enabled };
    if (typeof ar.mode === 'string' && VALID_MODES.has(ar.mode)) {
      out.autoRename = { ...out.autoRename, mode: ar.mode };
    }
    if (typeof ar.cadence === 'number' && Number.isFinite(ar.cadence)) {
      out.autoRename = { ...out.autoRename, cadence: Math.max(1, Math.min(50, Math.round(ar.cadence))) };
    }
    if (typeof ar.minSubstantiveLen === 'number' && Number.isFinite(ar.minSubstantiveLen)) {
      out.autoRename = {
        ...out.autoRename,
        minSubstantiveLen: Math.max(0, Math.min(500, Math.round(ar.minSubstantiveLen))),
      };
    }
    if (typeof ar.respectManualTitle === 'boolean') {
      out.autoRename = { ...out.autoRename, respectManualTitle: ar.respectManualTitle };
    }
  }
  if (hasOwn(override, 'style') && override.style && typeof override.style === 'object') {
    const st = override.style;
    if (typeof st.preset === 'string' && VALID_PRESETS.has(st.preset)) {
      out.style = { ...out.style, preset: st.preset };
    }
    if (typeof st.language === 'string' && VALID_LANGS.has(st.language)) {
      out.style = { ...out.style, language: st.language };
    }
    if (typeof st.maxWords === 'number' && Number.isFinite(st.maxWords)) {
      out.style = { ...out.style, maxWords: Math.max(2, Math.min(15, Math.round(st.maxWords))) };
    }
    if (typeof st.customTemplate === 'string') {
      out.style = { ...out.style, customTemplate: st.customTemplate.trim().slice(0, 200) };
    }
    if (typeof st.stickyHint === 'boolean') {
      out.style = { ...out.style, stickyHint: st.stickyHint };
    }
  }
  if (hasOwn(override, 'autoTag') && override.autoTag && typeof override.autoTag === 'object') {
    const at = override.autoTag;
    if (typeof at.enabled === 'boolean') {
      out.autoTag = { ...out.autoTag, enabled: at.enabled };
    }
    if (Array.isArray(at.taxonomy)) {
      const cleaned = at.taxonomy
        .filter((item) => typeof item === 'string')
        .map((item) => item.trim())
        .filter(Boolean);
      out.autoTag = { ...out.autoTag, taxonomy: Array.from(new Set(cleaned)).slice(0, 20) };
    }
  }
  if (hasOwn(override, 'ui') && override.ui && typeof override.ui === 'object') {
    const ui = override.ui;
    if (ui.locale === 'auto' || ui.locale === 'en' || ui.locale === 'ru') {
      out.ui = { ...out.ui, locale: ui.locale };
    }
  }
  return out;
}

function loadEffectiveConfig(dataDir, workspaceDir) {
  let config = {
    schemaVersion: 1,
    autoRename: { ...DEFAULT_CONFIG.autoRename },
    style: { ...DEFAULT_CONFIG.style },
    autoTag: { ...DEFAULT_CONFIG.autoTag, taxonomy: [...DEFAULT_CONFIG.autoTag.taxonomy] },
    ui: { ...DEFAULT_CONFIG.ui },
  };
  const globalCfg = readJsonSafe(join(dataDir, 'config.json'));
  if (globalCfg) {
    config = mergeConfigSection(config, globalCfg);
  }
  if (workspaceDir && typeof workspaceDir === 'string' && workspaceDir.trim()) {
    const wsCfg = readJsonSafe(join(workspaceDir.trim(), '.agents', 'chat-renamer.json'));
    if (wsCfg) {
      config = mergeConfigSection(config, wsCfg);
    }
  }
  return config;
}

function loadHookState(hookStatePath) {
  const empty = {
    schemaVersion: 2,
    lastActiveConversationId: null,
    entries: Object.create(null),
  };
  const parsed = readJsonSafe(hookStatePath);
  if (!parsed) return empty;

  const entries = Object.create(null);
  const rawEntries = hasOwn(parsed, 'entries') && parsed.entries && typeof parsed.entries === 'object'
    ? parsed.entries
    : null;
  if (rawEntries) {
    for (const key of Object.keys(rawEntries)) {
      if (!isSafeKey(key)) continue;
      const val = rawEntries[key];
      if (!val || typeof val !== 'object') continue;
      entries[key] = {
        hasRenamed: Boolean(val.hasRenamed),
        substantiveSinceRename: Math.max(0, Number(val.substantiveSinceRename) || 0),
        lastPromptHash: typeof val.lastPromptHash === 'string' ? val.lastPromptHash : '',
        updatedAt: typeof val.updatedAt === 'string' ? val.updatedAt : '',
      };
    }
  }

  return {
    schemaVersion: 2,
    lastActiveConversationId:
      typeof parsed.lastActiveConversationId === 'string' && parsed.lastActiveConversationId.trim()
        ? parsed.lastActiveConversationId.trim()
        : null,
    entries,
  };
}

function pruneEntries(entries, maxCount = MAX_ENTRIES) {
  const keys = Object.keys(entries);
  if (keys.length <= maxCount) return entries;
  keys.sort((a, b) => {
    const ta = Date.parse(entries[a]?.updatedAt || '') || 0;
    const tb = Date.parse(entries[b]?.updatedAt || '') || 0;
    return tb - ta;
  });
  const pruned = Object.create(null);
  for (let i = 0; i < maxCount && i < keys.length; i += 1) {
    const k = keys[i];
    if (isSafeKey(k)) {
      pruned[k] = entries[k];
    }
  }
  return pruned;
}

function saveHookState(hookStatePath, state) {
  try {
    state.schemaVersion = 2;
    state.entries = pruneEntries(state.entries, MAX_ENTRIES);
    atomicWriteJson(hookStatePath, state);
  } catch {
    // Fail open: persistence failure must never break a turn.
  }
}

function hashPrompt(text) {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function effectivePromptLength(text) {
  let len = 0;
  for (const ch of text) {
    len += CJK_CHAR_RE.test(ch) ? 3 : 1;
  }
  return len;
}

function isTrivialPrompt(trimmed, minSubstantiveLen) {
  if (!trimmed) return true;
  const normalized = trimmed
    .toLowerCase()
    .replace(/^[.!?,;:…—–\-~*`"'«»„“()\[\]{}\s]+|[.!?,;:…—–\-~*`"'«»„“()\[\]{}\s]+$/g, '')
    .replace(/\s+/g, ' ');
  if (!normalized) return true;
  if (TRIVIAL_PROMPT_SET.has(normalized)) return true;
  return effectivePromptLength(normalized) < minSubstantiveLen;
}

function sanitizeInlineText(text) {
  return String(text || '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[\u0000-\u001F\u007F-\u009F\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);
}

function resolveCliPath() {
  try {
    const scriptDir = dirname(fileURLToPath(import.meta.url));
    const pluginRoot = resolve(scriptDir, '..');
    const cliPath = join(pluginRoot, 'dist', 'conv-cli.mjs');
    return existsSync(cliPath) ? cliPath : null;
  } catch {
    return null;
  }
}

function buildInjectResponse(config, options) {
  const { diffGateCurrentTitle } = options;
  const cliPath = resolveCliPath();
  const parts = [];

  parts.push(
    '[chat-renamer auto-rename] Before writing your final response in this turn, silently run the `rename-ai` skill in `--silent` mode (`source: "auto"`).',
  );

  if (diffGateCurrentTitle) {
    const safeTitle = sanitizeInlineText(diffGateCurrentTitle);
    parts.push(
      `Current title is "${safeTitle}". Only update it if the conversation's main topic has shifted significantly; otherwise skip.`,
    );
  }

  const styleHints = [
    `preset=${config.style.preset}`,
    `language=${config.style.language === 'auto' ? 'same as conversation' : config.style.language}`,
    `maxWords=${config.style.maxWords}`,
  ];
  if (config.style.customTemplate) {
    styleHints.push(`template="${sanitizeInlineText(config.style.customTemplate)}"`);
  }
  parts.push(`Style: ${styleHints.join(', ')}.`);

  if (config.autoTag.enabled && config.autoTag.taxonomy.length > 0) {
    const allowedTags = config.autoTag.taxonomy.map((t) => sanitizeInlineText(t)).filter(Boolean);
    if (allowedTags.length > 0) {
      parts.push(`Auto-tag from taxonomy [${allowedTags.join(', ')}] if clearly applicable.`);
    }
  }

  if (cliPath) {
    parts.push(
      `Use \`node "${cliPath}" rename --title-b64 <utf8-base64>\` (UTF-8 safe across all platforms) and pass \`source: "auto"\` to \`chat-renamer_renamer/record_rename_state\` if available.`,
    );
  } else {
    parts.push(
      'Update the title via `ConversationService/UpdateConversation` (UTF-8 safe) and pass `source: "auto"` to `chat-renamer_renamer/record_rename_state` if available.',
    );
  }

  parts.push(
    'Do NOT output a "Title updated" / "Название обновлено" confirmation line — proceed directly with your normal response.',
  );

  return {
    injectSteps: [
      {
        systemMessage: {
          systemMessage: parts.join(' '),
        },
      },
    ],
  };
}

async function readStdin(maxBytes = MAX_STDIN_BYTES) {
  const chunks = [];
  let total = 0;
  for await (const chunk of process.stdin) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), 'utf8');
    total += buf.length;
    if (total > maxBytes) {
      return '';
    }
    chunks.push(buf);
  }
  return Buffer.concat(chunks).toString('utf8');
}

function respond(obj) {
  process.stdout.write(`${JSON.stringify(obj)}\n`);
}

function getConversationState(dataDir, convId) {
  if (!convId || !isSafeKey(convId)) return null;
  const pluginState = readJsonSafe(join(dataDir, 'state.json'));
  if (!pluginState || !hasOwn(pluginState, 'conversations')) return null;
  const conversations = pluginState.conversations;
  if (!conversations || typeof conversations !== 'object' || !hasOwn(conversations, convId)) {
    return null;
  }
  const conv = conversations[convId];
  return conv && typeof conv === 'object' ? conv : null;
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

  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    respond({});
    return;
  }

  // Only inspect at the start of a turn (not on follow-up tool rounds).
  if (payload.invocationNum !== 0) {
    respond({});
    return;
  }

  // Skip subagent/child conversations.
  if (
    payload.isSubagent === true ||
    (typeof payload.parentConversationId === 'string' && payload.parentConversationId.trim() !== '')
  ) {
    respond({});
    return;
  }

  const rawConvId =
    typeof payload.conversationId === 'string' && payload.conversationId.trim()
      ? payload.conversationId.trim()
      : '';
  const convId = rawConvId && isSafeKey(rawConvId) ? rawConvId : '';

  const firstWorkspacePath =
    Array.isArray(payload.workspacePaths) &&
    typeof payload.workspacePaths[0] === 'string' &&
    payload.workspacePaths[0].trim()
      ? payload.workspacePaths[0].trim()
      : '';
  const workspaceDir =
    typeof payload.workspaceDir === 'string' && payload.workspaceDir.trim()
      ? payload.workspaceDir.trim()
      : firstWorkspacePath
        ? firstWorkspacePath
        : typeof payload.cwd === 'string' && payload.cwd.trim()
          ? payload.cwd.trim()
          : process.cwd();

  const dataDir = resolveDataDir(process.env);
  const hookStatePath = join(dataDir, 'hook-state.json');
  const hookState = loadHookState(hookStatePath);
  const nowIso = new Date().toISOString();

  if (convId) {
    hookState.lastActiveConversationId = convId;
  }

  const config = loadEffectiveConfig(dataDir, workspaceDir);

  // Respect explicit disable via env or config, while still updating lastActiveConversationId.
  if (process.env.CHAT_RENAMER_DISABLE_AUTO === '1' || config.autoRename.enabled === false) {
    if (convId) {
      saveHookState(hookStatePath, hookState);
    }
    respond({});
    return;
  }

  if (!convId) {
    respond({});
    return;
  }

  const lastUserInput = typeof payload.lastUserInput === 'string' ? payload.lastUserInput : '';
  const trimmedInput = lastUserInput.trim();
  const promptHash = trimmedInput ? hashPrompt(trimmedInput) : '';

  const existing = hasOwn(hookState.entries, convId) ? hookState.entries[convId] : null;
  const entry = existing
    ? {
        hasRenamed: Boolean(existing.hasRenamed),
        substantiveSinceRename: Math.max(0, Number(existing.substantiveSinceRename) || 0),
        lastPromptHash: typeof existing.lastPromptHash === 'string' ? existing.lastPromptHash : '',
        updatedAt: nowIso,
      }
    : {
        hasRenamed: false,
        substantiveSinceRename: 0,
        lastPromptHash: '',
        updatedAt: nowIso,
      };

  // Deduplicate repeated invocationNum === 0 for the exact same prompt hash.
  if (promptHash && entry.lastPromptHash === promptHash) {
    hookState.entries[convId] = entry;
    saveHookState(hookStatePath, hookState);
    respond({});
    return;
  }

  // Skip when the user explicitly invokes /rename-ai or /tidy-chats, and reset counter.
  if (COMMAND_SKIP_RE.test(lastUserInput)) {
    entry.hasRenamed = true;
    entry.substantiveSinceRename = 0;
    entry.lastPromptHash = promptHash;
    hookState.entries[convId] = entry;
    saveHookState(hookStatePath, hookState);
    respond({});
    return;
  }

  entry.lastPromptHash = promptHash;

  // Gate empty, trivial greeting/ack, or overly short prompts EVEN on Turn 1 (CJK weighted 3x).
  if (isTrivialPrompt(trimmedInput, config.autoRename.minSubstantiveLen)) {
    hookState.entries[convId] = entry;
    saveHookState(hookStatePath, hookState);
    respond({});
    return;
  }

  const convState = getConversationState(dataDir, convId);

  // Respect manual title edits if enabled.
  if (config.autoRename.respectManualTitle && convState && convState.lockedByManualEdit === true) {
    hookState.entries[convId] = entry;
    saveHookState(hookStatePath, hookState);
    respond({});
    return;
  }

  // Always rename on the first substantive turn of a conversation.
  if (!entry.hasRenamed) {
    entry.hasRenamed = true;
    entry.substantiveSinceRename = 0;
    hookState.entries[convId] = entry;
    saveHookState(hookStatePath, hookState);
    respond(buildInjectResponse(config, { diffGateCurrentTitle: '' }));
    return;
  }

  const mode = config.autoRename.mode;
  if (mode === 'first_turn_only') {
    hookState.entries[convId] = entry;
    saveHookState(hookStatePath, hookState);
    respond({});
    return;
  }

  entry.substantiveSinceRename += 1;
  if (entry.substantiveSinceRename >= config.autoRename.cadence) {
    entry.substantiveSinceRename = 0;
    hookState.entries[convId] = entry;
    saveHookState(hookStatePath, hookState);
    const currentTitle =
      mode === 'topic_pivot' && convState && typeof convState.currentTitle === 'string'
        ? convState.currentTitle.trim()
        : '';
    respond(buildInjectResponse(config, { diffGateCurrentTitle: currentTitle }));
    return;
  }

  hookState.entries[convId] = entry;
  saveHookState(hookStatePath, hookState);
  respond({});
}

main().catch(() => respond({}));

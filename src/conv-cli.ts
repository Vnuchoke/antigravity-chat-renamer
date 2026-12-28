import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MAX_TITLE_LENGTH } from './types.js';

declare const __PLUGIN_VERSION__: string | undefined;

const REQUEST_TIMEOUT_MS = 15_000;
const MAX_STDIN_BYTES = 2 * 1024 * 1024; // 2 MiB (plenty for 100-item batch-update)
const MAX_ALL_ITEMS = 500;
const MAX_BATCH_ITEMS = 100;
const DEFAULT_PAGE_SIZE = 50;

export const EXIT_CODES = {
  OK: 0,
  ERROR: 1,
  SANDBOX_BLOCKED: 2,
  MISSING_ENV: 3,
  CONV_MISMATCH: 4,
} as const;

export type ErrorCode =
  | 'INVALID_ARGS'
  | 'HTTP_ERROR'
  | 'NETWORK_ERROR'
  | 'SANDBOX_BLOCKED'
  | 'MISSING_ENV'
  | 'CONV_MISMATCH';

export class CliError extends Error {
  readonly code: ErrorCode;
  readonly exitCode: number;
  readonly status?: number;

  constructor(code: ErrorCode, message: string, exitCode: number, status?: number) {
    super(message);
    this.name = 'CliError';
    this.code = code;
    this.exitCode = exitCode;
    this.status = status;
  }
}

export interface NormalizedConversation {
  conversationId: string;
  title: string;
  summary: string;
  tags: string[];
  pinned: boolean;
  starred: boolean;
  archived: boolean;
  conversationGroupId: string;
  runState: string;
  parentConversationId: string;
  updateTime?: string;
}

export interface ConversationAnnotations {
  title?: string;
  tags?: string[];
  pinned?: boolean;
  starred?: boolean;
  archived?: boolean;
  conversationGroupId?: string;
}

export interface BatchUpdateItem {
  conversationId?: unknown;
  title?: unknown;
  tags?: unknown;
  pinned?: unknown;
  starred?: unknown;
  archived?: unknown;
  conversationGroupId?: unknown;
}

interface EnvConfig {
  baseUrl: string;
  csrfToken: string;
  defaultConversationId: string;
}

interface RawConversation {
  id?: unknown;
  metadata?: {
    parentConversationId?: unknown;
    tags?: unknown;
  };
  annotations?: {
    title?: unknown;
    tags?: unknown;
    pinned?: unknown;
    starred?: unknown;
    archived?: unknown;
    conversationGroupId?: unknown;
  };
  state?: {
    summary?: unknown;
    runState?: unknown;
    updateTime?: unknown;
  };
}

interface RawListResponse {
  conversations?: unknown;
  nextPageToken?: unknown;
}

const SANDBOX_PATTERN = /not allowed|ECONNREFUSED|EACCES|EPERM|fetch failed/i;
const SANDBOX_BODY_PATTERN = /not allowed for HTTP/i;

function getVersion(): string {
  return typeof __PLUGIN_VERSION__ === 'string' && __PLUGIN_VERSION__.length > 0
    ? __PLUGIN_VERSION__
    : '2.0.0';
}

export function resolveBaseUrl(rawAddress: string): string {
  const trimmed = rawAddress.trim().replace(/\/+$/, '');
  if (!trimmed) {
    throw new CliError(
      'MISSING_ENV',
      'ANTIGRAVITY_LS_ADDRESS is empty or missing.',
      EXIT_CODES.MISSING_ENV,
    );
  }
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;
  return `${withScheme}/product.v1.ConversationService`;
}

function readEnvConfig(env: NodeJS.ProcessEnv = process.env): EnvConfig {
  const rawAddress = env.ANTIGRAVITY_LS_ADDRESS?.trim() ?? '';
  const csrfToken = env.ANTIGRAVITY_CSRF_TOKEN?.trim() ?? '';
  const defaultConversationId = env.ANTIGRAVITY_CONVERSATION_ID?.trim() ?? '';

  if (!rawAddress) {
    throw new CliError(
      'MISSING_ENV',
      'ANTIGRAVITY_LS_ADDRESS environment variable is missing or empty.',
      EXIT_CODES.MISSING_ENV,
    );
  }
  if (!csrfToken) {
    throw new CliError(
      'MISSING_ENV',
      'ANTIGRAVITY_CSRF_TOKEN environment variable is missing or empty.',
      EXIT_CODES.MISSING_ENV,
    );
  }

  return {
    baseUrl: resolveBaseUrl(rawAddress),
    csrfToken,
    defaultConversationId,
  };
}

function resolveTargetConversationId(
  explicitConvId: string | undefined,
  expectedConvId: string | undefined,
  defaultConversationId: string,
): string {
  const convId = (explicitConvId ?? defaultConversationId).trim();
  if (!convId) {
    throw new CliError(
      'MISSING_ENV',
      'Target conversationId is missing. Pass --conv-id <id> or set ANTIGRAVITY_CONVERSATION_ID.',
      EXIT_CODES.MISSING_ENV,
    );
  }
  if (expectedConvId !== undefined && expectedConvId.trim() !== convId) {
    throw new CliError(
      'CONV_MISMATCH',
      `Conversation ID mismatch: expected "${expectedConvId.trim()}", got "${convId}".`,
      EXIT_CODES.CONV_MISMATCH,
    );
  }
  return convId;
}

export function sanitizeTitle(raw: string): string {
  // Replace line breaks and tabs with spaces so words never glue together.
  let cleaned = raw.replace(/[\r\n\t]+/g, ' ');
  // Strip C0/C1 control characters and BiDi override/isolate marks (keep ZWJ \u200D for emoji).
  cleaned = cleaned.replace(
    /[\u0000-\u001F\u007F-\u009F\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g,
    '',
  );
  cleaned = cleaned.replace(/\s+/g, ' ').trim();
  const codePoints = Array.from(cleaned);
  if (codePoints.length > MAX_TITLE_LENGTH) {
    return codePoints.slice(0, MAX_TITLE_LENGTH).join('').trim();
  }
  return cleaned;
}

function parseTagsCsv(raw: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of raw.split(',')) {
    const tag = part.trim();
    if (!tag || seen.has(tag)) continue;
    seen.add(tag);
    out.push(tag);
  }
  return out;
}

function normalizeTagArray(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const tag = item.trim();
    if (!tag || seen.has(tag)) continue;
    seen.add(tag);
    out.push(tag);
  }
  return out;
}

export function normalizeConversation(raw: RawConversation, fallbackId = ''): NormalizedConversation {
  const metadata = raw.metadata && typeof raw.metadata === 'object' ? raw.metadata : {};
  const annotations = raw.annotations && typeof raw.annotations === 'object' ? raw.annotations : {};
  const state = raw.state && typeof raw.state === 'object' ? raw.state : {};

  const annotationTags = normalizeTagArray(annotations.tags);
  const metadataTags = normalizeTagArray(metadata.tags);
  const tags = annotationTags.length > 0 ? annotationTags : metadataTags;

  const result: NormalizedConversation = {
    conversationId: typeof raw.id === 'string' && raw.id ? raw.id : fallbackId,
    title: typeof annotations.title === 'string' ? annotations.title : '',
    summary: typeof state.summary === 'string' ? state.summary : '',
    tags,
    pinned: Boolean(annotations.pinned),
    starred: Boolean(annotations.starred),
    archived: Boolean(annotations.archived),
    conversationGroupId:
      typeof annotations.conversationGroupId === 'string' ? annotations.conversationGroupId : '',
    runState: typeof state.runState === 'string' ? state.runState : '',
    parentConversationId:
      typeof metadata.parentConversationId === 'string' ? metadata.parentConversationId : '',
  };

  if (typeof state.updateTime === 'string' && state.updateTime) {
    result.updateTime = state.updateTime;
  }

  return result;
}

function extractErrorDetails(err: unknown): string {
  const parts: string[] = [];
  let current: unknown = err;
  let depth = 0;
  while (current && depth < 4) {
    depth += 1;
    if (current instanceof Error) {
      parts.push(current.message);
      const record = current as Error & { code?: unknown; cause?: unknown };
      if (typeof record.code === 'string' || typeof record.code === 'number') {
        parts.push(String(record.code));
      }
      current = record.cause;
    } else if (typeof current === 'object') {
      const record = current as { message?: unknown; code?: unknown; cause?: unknown };
      if (typeof record.message === 'string') parts.push(record.message);
      if (typeof record.code === 'string' || typeof record.code === 'number') {
        parts.push(String(record.code));
      }
      current = record.cause;
    } else {
      parts.push(String(current));
      break;
    }
  }
  return parts.filter(Boolean).join(': ');
}

export async function callRpc<T>(
  config: EnvConfig,
  method: string,
  payload: Record<string, unknown>,
  fetchImpl: typeof fetch = fetch,
): Promise<T> {
  const url = `${config.baseUrl}/${method}`;
  let response: Response;

  try {
    response = await fetchImpl(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Connect-Protocol-Version': '1',
        'x-antigravity-csrf-token': config.csrfToken,
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (err) {
    const detail = extractErrorDetails(err) || 'Unknown network error';
    if (SANDBOX_PATTERN.test(detail)) {
      throw new CliError(
        'SANDBOX_BLOCKED',
        `Request to ${method} was blocked or refused: ${detail}`,
        EXIT_CODES.SANDBOX_BLOCKED,
      );
    }
    throw new CliError(
      'NETWORK_ERROR',
      `Network error calling ${method}: ${detail}`,
      EXIT_CODES.ERROR,
    );
  }

  const rawText = await response.text();
  if (!response.ok) {
    const snippet = rawText.trim().slice(0, 500);
    if (response.status === 403 || SANDBOX_BODY_PATTERN.test(rawText)) {
      throw new CliError(
        'SANDBOX_BLOCKED',
        `HTTP ${response.status} calling ${method}${snippet ? `: ${snippet}` : ''}`,
        EXIT_CODES.SANDBOX_BLOCKED,
        response.status,
      );
    }
    throw new CliError(
      'HTTP_ERROR',
      `HTTP ${response.status} calling ${method}${snippet ? `: ${snippet}` : ''}`,
      EXIT_CODES.ERROR,
      response.status,
    );
  }

  if (!rawText.trim()) {
    return {} as T;
  }

  try {
    return JSON.parse(rawText) as T;
  } catch {
    throw new CliError(
      'HTTP_ERROR',
      `Invalid JSON response from ${method}.`,
      EXIT_CODES.ERROR,
      response.status,
    );
  }
}

async function readStdinUtf8(maxBytes = MAX_STDIN_BYTES): Promise<string> {
  const chunks: Buffer[] = [];
  let total = 0;

  for await (const chunk of process.stdin) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), 'utf8');
    total += buf.length;
    if (total > maxBytes) {
      throw new CliError(
        'INVALID_ARGS',
        `stdin exceeds maximum allowed size (${maxBytes} bytes).`,
        EXIT_CODES.ERROR,
      );
    }
    chunks.push(buf);
  }

  return Buffer.concat(chunks).toString('utf8');
}

function decodeBase64Utf8(raw: string): string {
  const compact = raw.replace(/\s+/g, '');
  if (!compact) return '';
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(compact) || compact.length % 4 === 1) {
    throw new CliError('INVALID_ARGS', 'Invalid base64 value for --title-b64.', EXIT_CODES.ERROR);
  }
  return Buffer.from(compact, 'base64').toString('utf8');
}

function consumeOptionValue(args: readonly string[], index: number, flag: string): string {
  const val = args[index + 1];
  if (val === undefined) {
    throw new CliError('INVALID_ARGS', `Missing value for ${flag}.`, EXIT_CODES.ERROR);
  }
  return val;
}

function parseOptionalFlag(
  arg: string,
  args: readonly string[],
  index: number,
  name: string,
): { matched: boolean; value?: string; nextIndex: number } {
  if (arg === name) {
    return {
      matched: true,
      value: consumeOptionValue(args, index, name),
      nextIndex: index + 1,
    };
  }
  const prefix = `${name}=`;
  if (arg.startsWith(prefix)) {
    return {
      matched: true,
      value: arg.slice(prefix.length),
      nextIndex: index,
    };
  }
  return { matched: false, nextIndex: index };
}

async function handleGet(args: readonly string[], config: EnvConfig): Promise<Record<string, unknown>> {
  let convIdArg: string | undefined;
  let expectedConvIdArg: string | undefined;

  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i] ?? '';
    const convMatch = parseOptionalFlag(arg, args, i, '--conv-id');
    if (convMatch.matched) {
      convIdArg = convMatch.value;
      i = convMatch.nextIndex;
      continue;
    }
    const expMatch = parseOptionalFlag(arg, args, i, '--expected-conv-id');
    if (expMatch.matched) {
      expectedConvIdArg = expMatch.value;
      i = expMatch.nextIndex;
      continue;
    }
    throw new CliError('INVALID_ARGS', `Unknown flag for get: ${arg}`, EXIT_CODES.ERROR);
  }

  const conversationId = resolveTargetConversationId(
    convIdArg,
    expectedConvIdArg,
    config.defaultConversationId,
  );
  const raw = await callRpc<RawConversation>(config, 'GetConversation', { conversationId });
  const normalized = normalizeConversation(raw, conversationId);
  return { ok: true, ...normalized };
}

async function handleRename(
  args: readonly string[],
  config: EnvConfig,
): Promise<Record<string, unknown>> {
  let convIdArg: string | undefined;
  let expectedConvIdArg: string | undefined;
  let titleArg: string | undefined;
  let titleB64Arg: string | undefined;
  let useStdin = false;
  let useClear = false;

  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i] ?? '';
    if (arg === '--stdin') {
      useStdin = true;
      continue;
    }
    if (arg === '--clear') {
      useClear = true;
      continue;
    }
    const convMatch = parseOptionalFlag(arg, args, i, '--conv-id');
    if (convMatch.matched) {
      convIdArg = convMatch.value;
      i = convMatch.nextIndex;
      continue;
    }
    const expMatch = parseOptionalFlag(arg, args, i, '--expected-conv-id');
    if (expMatch.matched) {
      expectedConvIdArg = expMatch.value;
      i = expMatch.nextIndex;
      continue;
    }
    const titleMatch = parseOptionalFlag(arg, args, i, '--title');
    if (titleMatch.matched) {
      titleArg = titleMatch.value;
      i = titleMatch.nextIndex;
      continue;
    }
    const b64Match = parseOptionalFlag(arg, args, i, '--title-b64');
    if (b64Match.matched) {
      titleB64Arg = b64Match.value;
      i = b64Match.nextIndex;
      continue;
    }
    throw new CliError('INVALID_ARGS', `Unknown flag for rename: ${arg}`, EXIT_CODES.ERROR);
  }

  const sourceCount =
    Number(titleArg !== undefined) +
    Number(titleB64Arg !== undefined) +
    Number(useStdin) +
    Number(useClear);

  if (sourceCount !== 1) {
    throw new CliError(
      'INVALID_ARGS',
      'Specify exactly one of --title, --title-b64, --stdin, or --clear.',
      EXIT_CODES.ERROR,
    );
  }

  const conversationId = resolveTargetConversationId(
    convIdArg,
    expectedConvIdArg,
    config.defaultConversationId,
  );

  let rawTitle = '';
  if (useClear) {
    rawTitle = '';
  } else if (titleArg !== undefined) {
    rawTitle = titleArg;
  } else if (titleB64Arg !== undefined) {
    rawTitle = decodeBase64Utf8(titleB64Arg);
  } else if (useStdin) {
    const stdinText = await readStdinUtf8();
    rawTitle = stdinText.replace(/\r?\n$/, '');
  }

  const title = useClear ? '' : sanitizeTitle(rawTitle);

  const prev = await callRpc<RawConversation>(config, 'GetConversation', { conversationId });
  const previousTitle =
    prev.annotations && typeof prev.annotations.title === 'string' ? prev.annotations.title : '';

  const updated = await callRpc<RawConversation>(config, 'UpdateConversation', {
    conversationId,
    annotations: { title },
  });
  const newTitle =
    updated.annotations && typeof updated.annotations.title === 'string'
      ? updated.annotations.title
      : title;

  return {
    ok: true,
    conversationId,
    previousTitle,
    newTitle,
  };
}

async function handleOrganize(
  args: readonly string[],
  config: EnvConfig,
): Promise<Record<string, unknown>> {
  let convIdArg: string | undefined;
  let expectedConvIdArg: string | undefined;
  let tagsArg: string | undefined;
  let pin: boolean | undefined;
  let star: boolean | undefined;
  let archive: boolean | undefined;
  let groupArg: string | undefined;
  let clearGroup = false;

  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i] ?? '';
    if (arg === '--pin') {
      if (pin === false) {
        throw new CliError('INVALID_ARGS', 'Cannot pass both --pin and --unpin.', EXIT_CODES.ERROR);
      }
      pin = true;
      continue;
    }
    if (arg === '--unpin') {
      if (pin === true) {
        throw new CliError('INVALID_ARGS', 'Cannot pass both --pin and --unpin.', EXIT_CODES.ERROR);
      }
      pin = false;
      continue;
    }
    if (arg === '--star') {
      if (star === false) {
        throw new CliError(
          'INVALID_ARGS',
          'Cannot pass both --star and --unstar.',
          EXIT_CODES.ERROR,
        );
      }
      star = true;
      continue;
    }
    if (arg === '--unstar') {
      if (star === true) {
        throw new CliError(
          'INVALID_ARGS',
          'Cannot pass both --star and --unstar.',
          EXIT_CODES.ERROR,
        );
      }
      star = false;
      continue;
    }
    if (arg === '--archive') {
      if (archive === false) {
        throw new CliError(
          'INVALID_ARGS',
          'Cannot pass both --archive and --unarchive.',
          EXIT_CODES.ERROR,
        );
      }
      archive = true;
      continue;
    }
    if (arg === '--unarchive') {
      if (archive === true) {
        throw new CliError(
          'INVALID_ARGS',
          'Cannot pass both --archive and --unarchive.',
          EXIT_CODES.ERROR,
        );
      }
      archive = false;
      continue;
    }
    if (arg === '--clear-group') {
      if (groupArg !== undefined) {
        throw new CliError(
          'INVALID_ARGS',
          'Cannot pass both --group and --clear-group.',
          EXIT_CODES.ERROR,
        );
      }
      clearGroup = true;
      continue;
    }

    const convMatch = parseOptionalFlag(arg, args, i, '--conv-id');
    if (convMatch.matched) {
      convIdArg = convMatch.value;
      i = convMatch.nextIndex;
      continue;
    }
    const expMatch = parseOptionalFlag(arg, args, i, '--expected-conv-id');
    if (expMatch.matched) {
      expectedConvIdArg = expMatch.value;
      i = expMatch.nextIndex;
      continue;
    }
    const tagsMatch = parseOptionalFlag(arg, args, i, '--tags');
    if (tagsMatch.matched) {
      tagsArg = tagsMatch.value;
      i = tagsMatch.nextIndex;
      continue;
    }
    const groupMatch = parseOptionalFlag(arg, args, i, '--group');
    if (groupMatch.matched) {
      if (clearGroup) {
        throw new CliError(
          'INVALID_ARGS',
          'Cannot pass both --group and --clear-group.',
          EXIT_CODES.ERROR,
        );
      }
      groupArg = groupMatch.value;
      i = groupMatch.nextIndex;
      continue;
    }

    throw new CliError('INVALID_ARGS', `Unknown flag for organize: ${arg}`, EXIT_CODES.ERROR);
  }

  const annotations: ConversationAnnotations = {};
  if (tagsArg !== undefined) {
    annotations.tags = parseTagsCsv(tagsArg);
  }
  if (pin !== undefined) {
    annotations.pinned = pin;
  }
  if (star !== undefined) {
    annotations.starred = star;
  }
  if (archive !== undefined) {
    annotations.archived = archive;
  }
  if (clearGroup) {
    annotations.conversationGroupId = '';
  } else if (groupArg !== undefined) {
    annotations.conversationGroupId = groupArg.trim();
  }

  if (Object.keys(annotations).length === 0) {
    throw new CliError(
      'INVALID_ARGS',
      'Specify at least one change (--tags, --pin/--unpin, --star/--unstar, --archive/--unarchive, --group/--clear-group).',
      EXIT_CODES.ERROR,
    );
  }

  const conversationId = resolveTargetConversationId(
    convIdArg,
    expectedConvIdArg,
    config.defaultConversationId,
  );

  await callRpc<RawConversation>(config, 'UpdateConversation', {
    conversationId,
    annotations,
  });

  return {
    ok: true,
    conversationId,
    annotations,
  };
}

async function handleList(args: readonly string[], config: EnvConfig): Promise<Record<string, unknown>> {
  let pageSize: number | undefined;
  let pageToken: string | undefined;
  let projectId: string | undefined;
  let rootOnly = false;
  let includeArchived = false;
  let all = false;
  const tags: string[] = [];

  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i] ?? '';
    if (arg === '--root-only') {
      rootOnly = true;
      continue;
    }
    if (arg === '--include-archived') {
      includeArchived = true;
      continue;
    }
    if (arg === '--all') {
      all = true;
      continue;
    }
    const sizeMatch = parseOptionalFlag(arg, args, i, '--page-size');
    if (sizeMatch.matched) {
      const parsed = Number(sizeMatch.value);
      if (!Number.isInteger(parsed) || parsed < 1 || parsed > 100) {
        throw new CliError(
          'INVALID_ARGS',
          '--page-size must be an integer between 1 and 100.',
          EXIT_CODES.ERROR,
        );
      }
      pageSize = parsed;
      i = sizeMatch.nextIndex;
      continue;
    }
    const tokenMatch = parseOptionalFlag(arg, args, i, '--page-token');
    if (tokenMatch.matched) {
      pageToken = tokenMatch.value;
      i = tokenMatch.nextIndex;
      continue;
    }
    const projMatch = parseOptionalFlag(arg, args, i, '--project-id');
    if (projMatch.matched) {
      projectId = projMatch.value;
      i = projMatch.nextIndex;
      continue;
    }
    const tagMatch = parseOptionalFlag(arg, args, i, '--tag');
    if (tagMatch.matched) {
      const tag = (tagMatch.value ?? '').trim();
      if (tag && !tags.includes(tag)) {
        tags.push(tag);
      }
      i = tagMatch.nextIndex;
      continue;
    }
    throw new CliError('INVALID_ARGS', `Unknown flag for list: ${arg}`, EXIT_CODES.ERROR);
  }

  const effectivePageSize = pageSize ?? (all ? 100 : DEFAULT_PAGE_SIZE);
  const baseRequest: Record<string, unknown> = {
    pageSize: effectivePageSize,
    includeArchived,
  };
  if (projectId !== undefined && projectId.trim()) {
    baseRequest.projectId = projectId.trim();
  }
  if (rootOnly) {
    baseRequest.parentConversationId = '';
  }
  if (tags.length > 0) {
    baseRequest.tags = tags;
  }

  const collected: NormalizedConversation[] = [];
  let cursor = pageToken?.trim() || '';
  let nextPageToken = '';

  const maxPages = all ? Math.ceil(MAX_ALL_ITEMS / effectivePageSize) + 2 : 1;
  for (let page = 0; page < maxPages; page += 1) {
    const request: Record<string, unknown> = { ...baseRequest };
    if (cursor) {
      request.pageToken = cursor;
    }

    const resp = await callRpc<RawListResponse>(config, 'ListConversations', request);
    const items = Array.isArray(resp.conversations) ? resp.conversations : [];
    for (const item of items) {
      if (item && typeof item === 'object') {
        collected.push(normalizeConversation(item as RawConversation));
      }
      if (all && collected.length >= MAX_ALL_ITEMS) {
        break;
      }
    }

    const returnedToken = typeof resp.nextPageToken === 'string' ? resp.nextPageToken.trim() : '';
    nextPageToken = returnedToken;

    if (!all || collected.length >= MAX_ALL_ITEMS || !returnedToken || returnedToken === cursor) {
      break;
    }
    cursor = returnedToken;
  }

  return {
    ok: true,
    count: collected.length,
    nextPageToken,
    conversations: collected,
  };
}

function buildBatchAnnotations(item: BatchUpdateItem): ConversationAnnotations {
  const annotations: ConversationAnnotations = {};

  if (item.title !== undefined) {
    if (typeof item.title !== 'string') {
      throw new CliError('INVALID_ARGS', 'Item "title" must be a string.', EXIT_CODES.ERROR);
    }
    annotations.title = sanitizeTitle(item.title);
  }
  if (item.tags !== undefined) {
    if (!Array.isArray(item.tags)) {
      throw new CliError('INVALID_ARGS', 'Item "tags" must be an array of strings.', EXIT_CODES.ERROR);
    }
    annotations.tags = normalizeTagArray(item.tags);
  }
  if (item.pinned !== undefined) {
    if (typeof item.pinned !== 'boolean') {
      throw new CliError('INVALID_ARGS', 'Item "pinned" must be a boolean.', EXIT_CODES.ERROR);
    }
    annotations.pinned = item.pinned;
  }
  if (item.starred !== undefined) {
    if (typeof item.starred !== 'boolean') {
      throw new CliError('INVALID_ARGS', 'Item "starred" must be a boolean.', EXIT_CODES.ERROR);
    }
    annotations.starred = item.starred;
  }
  if (item.archived !== undefined) {
    if (typeof item.archived !== 'boolean') {
      throw new CliError('INVALID_ARGS', 'Item "archived" must be a boolean.', EXIT_CODES.ERROR);
    }
    annotations.archived = item.archived;
  }
  if (item.conversationGroupId !== undefined) {
    if (typeof item.conversationGroupId !== 'string') {
      throw new CliError(
        'INVALID_ARGS',
        'Item "conversationGroupId" must be a string.',
        EXIT_CODES.ERROR,
      );
    }
    annotations.conversationGroupId = item.conversationGroupId.trim();
  }

  if (Object.keys(annotations).length === 0) {
    throw new CliError(
      'INVALID_ARGS',
      'Item must include at least one annotation field to update.',
      EXIT_CODES.ERROR,
    );
  }

  return annotations;
}

async function handleBatchUpdate(
  args: readonly string[],
  config: EnvConfig,
): Promise<Record<string, unknown>> {
  let useStdin = false;
  for (const arg of args) {
    if (arg === '--stdin') {
      useStdin = true;
    } else {
      throw new CliError('INVALID_ARGS', `Unknown flag for batch-update: ${arg}`, EXIT_CODES.ERROR);
    }
  }

  if (!useStdin) {
    throw new CliError(
      'INVALID_ARGS',
      'batch-update requires --stdin with a JSON array of update items.',
      EXIT_CODES.ERROR,
    );
  }

  const rawText = (await readStdinUtf8()).trim();
  if (!rawText) {
    throw new CliError('INVALID_ARGS', 'stdin is empty; expected JSON array.', EXIT_CODES.ERROR);
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new CliError('INVALID_ARGS', 'Invalid JSON provided to batch-update.', EXIT_CODES.ERROR);
  }

  if (!Array.isArray(parsed)) {
    throw new CliError(
      'INVALID_ARGS',
      'batch-update expects a JSON array of update items.',
      EXIT_CODES.ERROR,
    );
  }

  if (parsed.length > MAX_BATCH_ITEMS) {
    throw new CliError(
      'INVALID_ARGS',
      `batch-update accepts at most ${MAX_BATCH_ITEMS} items (received ${parsed.length}).`,
      EXIT_CODES.ERROR,
    );
  }

  const results: Array<Record<string, unknown>> = [];
  let succeeded = 0;
  let failed = 0;

  for (let i = 0; i < parsed.length; i += 1) {
    const rawItem = parsed[i];
    if (!rawItem || typeof rawItem !== 'object' || Array.isArray(rawItem)) {
      failed += 1;
      results.push({
        index: i,
        conversationId: '',
        ok: false,
        code: 'INVALID_ARGS',
        message: 'Batch item must be a JSON object.',
      });
      continue;
    }

    const item = rawItem as BatchUpdateItem;
    const conversationId = typeof item.conversationId === 'string' ? item.conversationId.trim() : '';
    if (!conversationId) {
      failed += 1;
      results.push({
        index: i,
        conversationId: '',
        ok: false,
        code: 'INVALID_ARGS',
        message: 'Batch item is missing a non-empty "conversationId".',
      });
      continue;
    }

    try {
      const annotations = buildBatchAnnotations(item);
      await callRpc<RawConversation>(config, 'UpdateConversation', {
        conversationId,
        annotations,
      });
      succeeded += 1;
      results.push({
        index: i,
        conversationId,
        ok: true,
        annotations,
      });
    } catch (err) {
      failed += 1;
      if (err instanceof CliError) {
        const entry: Record<string, unknown> = {
          index: i,
          conversationId,
          ok: false,
          code: err.code,
          message: err.message,
        };
        if (err.status !== undefined) {
          entry.status = err.status;
        }
        results.push(entry);
      } else {
        results.push({
          index: i,
          conversationId,
          ok: false,
          code: 'ERROR',
          message: err instanceof Error ? err.message : String(err),
        });
      }
    }
  }

  return {
    ok: true,
    total: parsed.length,
    succeeded,
    failed,
    results,
  };
}

function getUsageText(): string {
  return [
    `chat-renamer conv-cli v${getVersion()}`,
    '',
    'Usage:',
    '  node dist/conv-cli.mjs get [--conv-id <id>] [--expected-conv-id <id>]',
    '  node dist/conv-cli.mjs rename (--title <str> | --title-b64 <b64> | --stdin | --clear) [--conv-id <id>] [--expected-conv-id <id>]',
    '  node dist/conv-cli.mjs organize [--conv-id <id>] [--tags a,b,c] [--pin|--unpin] [--star|--unstar] [--archive|--unarchive] [--group <id>|--clear-group]',
    '  node dist/conv-cli.mjs list [--page-size <1..100>] [--page-token <tok>] [--project-id <id>] [--root-only] [--include-archived] [--tag <tag>] [--all]',
    '  node dist/conv-cli.mjs batch-update --stdin',
  ].join('\n');
}

export async function runCli(
  argv: readonly string[] = process.argv.slice(2),
  env: NodeJS.ProcessEnv = process.env,
): Promise<Record<string, unknown>> {
  const [command, ...rest] = argv;
  if (!command || command === '--help' || command === '-h') {
    throw new CliError('INVALID_ARGS', getUsageText(), EXIT_CODES.ERROR);
  }
  if (command === '--version' || command === '-v') {
    return { ok: true, version: getVersion() };
  }

  const config = readEnvConfig(env);

  switch (command) {
    case 'get':
      return handleGet(rest, config);
    case 'rename':
      return handleRename(rest, config);
    case 'organize':
      return handleOrganize(rest, config);
    case 'list':
      return handleList(rest, config);
    case 'batch-update':
      return handleBatchUpdate(rest, config);
    default:
      throw new CliError(
        'INVALID_ARGS',
        `Unknown subcommand "${command}".\n${getUsageText()}`,
        EXIT_CODES.ERROR,
      );
  }
}

const isMainModule =
  typeof process.argv[1] === 'string' &&
  fileURLToPath(import.meta.url) === resolve(process.argv[1]);

if (isMainModule) {
  runCli()
    .then((result) => {
      process.stdout.write(`${JSON.stringify(result)}\n`);
    })
    .catch((err: unknown) => {
      if (err instanceof CliError) {
        const payload: Record<string, unknown> = {
          ok: false,
          code: err.code,
          message: err.message,
        };
        if (err.status !== undefined) {
          payload.status = err.status;
        }
        process.stderr.write(`${JSON.stringify(payload)}\n`);
        process.exitCode = err.exitCode;
      } else {
        const message = err instanceof Error ? err.message : String(err);
        process.stderr.write(
          `${JSON.stringify({ ok: false, code: 'NETWORK_ERROR', message })}\n`,
        );
        process.exitCode = EXIT_CODES.ERROR;
      }
    });
}

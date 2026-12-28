import { MAX_TITLE_LENGTH } from '../types.js';
import type { RenameRecord } from '../types.js';

export type UiLocale = 'en' | 'ru';
export type LocalePref = 'auto' | UiLocale;

export interface RenameCommandOptions {
  hint?: string;
  preset?: string;
  language?: string;
  maxWords?: number;
  template?: string;
  regenerateFrom?: string;
  pick?: boolean;
  organize?: boolean;
}

export interface ExactCommandOptions {
  undo?: boolean;
  redo?: boolean;
  expectedConvId?: string;
}

export const MAX_HINT_LENGTH = 200;
export const MAX_TEMPLATE_LENGTH = 160;

// C0/C1 control chars plus Unicode BiDi override/isolate and invisible markers.
const CONTROL_AND_BIDI_RE =
  /[\u0000-\u001F\u007F-\u009F\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g;

const DANGEROUS_FLAG_RE =
  /(^|\s)--(set-exact|undo|redo|expected-conv-id|pick|organize|preset|lang|max-words|template|regenerate-from)\b/gi;

const SAFE_TOKEN_RE = /^[a-zA-Z0-9._-]+$/;

function sliceWithoutLoneSurrogate(value: string, maxLen: number): string {
  if (value.length <= maxLen) return value;
  let sliced = value.slice(0, maxLen);
  const lastCode = sliced.charCodeAt(sliced.length - 1);
  if (lastCode >= 0xd800 && lastCode <= 0xdbff) {
    sliced = sliced.slice(0, -1);
  }
  return sliced;
}

export function resolveLocale(hostLocale?: string, prefLocale?: LocalePref): UiLocale {
  if (prefLocale === 'en' || prefLocale === 'ru') {
    return prefLocale;
  }
  const candidate = (hostLocale ?? '').trim();
  return /^ru\b/i.test(candidate) ? 'ru' : 'en';
}

export function sanitizeInputTitle(raw: string): string {
  const cleaned = raw
    .replace(/[\r\n\t]+/g, ' ')
    .replace(CONTROL_AND_BIDI_RE, '')
    .replace(/\s+/g, ' ')
    .trim();
  return sliceWithoutLoneSurrogate(cleaned, MAX_TITLE_LENGTH).trimEnd();
}

export function sanitizeHint(raw: string): string {
  let cleaned = raw
    .replace(/[\r\n\t]+/g, ' ')
    .replace(CONTROL_AND_BIDI_RE, '')
    .replace(/\s+/g, ' ')
    .trim();

  while (cleaned.startsWith('--')) {
    cleaned = cleaned.replace(/^--+/, '').trim();
  }

  cleaned = cleaned.replace(DANGEROUS_FLAG_RE, '$1$2').replace(/\s+/g, ' ').trim();
  return sliceWithoutLoneSurrogate(cleaned, MAX_HINT_LENGTH).trimEnd();
}

export function buildRenameCommand(opts: RenameCommandOptions = {}): string {
  const parts: string[] = ['/rename-ai'];

  if (opts.pick) {
    parts.push('--pick');
  }

  if (opts.organize) {
    parts.push('--organize');
  }

  if (opts.preset) {
    const preset = opts.preset.trim().toLowerCase();
    if (SAFE_TOKEN_RE.test(preset)) {
      parts.push('--preset', preset);
    }
  }

  if (opts.language) {
    const lang = opts.language.trim().toLowerCase();
    if (lang && lang !== 'auto' && /^[a-z]{2,3}(?:-[a-z0-9]{2,8})?$/.test(lang)) {
      parts.push('--lang', lang);
    }
  }

  if (typeof opts.maxWords === 'number' && Number.isFinite(opts.maxWords)) {
    const clamped = Math.round(opts.maxWords);
    if (clamped >= 1 && clamped <= 50) {
      parts.push('--max-words', String(clamped));
    }
  }

  if (opts.template) {
    const cleanTpl = sliceWithoutLoneSurrogate(
      opts.template
        .replace(/[\r\n\t]+/g, ' ')
        .replace(CONTROL_AND_BIDI_RE, '')
        .replace(/\s+/g, ' ')
        .trim(),
      MAX_TEMPLATE_LENGTH,
    );
    if (cleanTpl) {
      parts.push('--template', JSON.stringify(cleanTpl));
    }
  }

  if (opts.regenerateFrom) {
    const cleanPrev = sanitizeInputTitle(opts.regenerateFrom);
    if (cleanPrev) {
      parts.push('--regenerate-from', JSON.stringify(cleanPrev));
    }
  }

  if (opts.hint) {
    const cleanHint = sanitizeHint(opts.hint);
    if (cleanHint) {
      parts.push(cleanHint);
    }
  }

  return parts.join(' ');
}

export function buildExactCommand(title: string, opts: ExactCommandOptions = {}): string {
  const cleanTitle = sanitizeInputTitle(title);
  const parts: string[] = ['/rename-ai', '--set-exact', JSON.stringify(cleanTitle)];

  if (opts.undo) {
    parts.push('--undo');
  } else if (opts.redo) {
    parts.push('--redo');
  }

  if (opts.expectedConvId) {
    const convId = opts.expectedConvId.trim();
    if (SAFE_TOKEN_RE.test(convId)) {
      parts.push('--expected-conv-id', convId);
    }
  }

  return parts.join(' ');
}

export function formatRelativeTime(iso: string, locale: UiLocale, nowMs: number = Date.now()): string {
  if (!iso) return '';
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return '';

  const diffSec = Math.max(0, Math.floor((nowMs - ts) / 1000));
  if (diffSec < 60) {
    return locale === 'ru' ? 'только что' : 'just now';
  }

  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) {
    return locale === 'ru' ? `${diffMin} мин. назад` : `${diffMin}m ago`;
  }

  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) {
    return locale === 'ru' ? `${diffHours} ч. назад` : `${diffHours}h ago`;
  }

  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 30) {
    return locale === 'ru' ? `${diffDays} дн. назад` : `${diffDays}d ago`;
  }

  return new Date(ts).toLocaleDateString(locale === 'ru' ? 'ru-RU' : 'en-US');
}

export function formatAbsoluteTime(iso: string, locale: UiLocale): string {
  if (!iso) return '';
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return '';

  return new Date(ts).toLocaleString(locale === 'ru' ? 'ru-RU' : 'en-US', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

export function exportHistoryToJson(records: RenameRecord[]): string {
  return JSON.stringify(records, null, 2);
}

function escapeCsvCell(value: string): string {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

export function exportHistoryToCsv(records: RenameRecord[], includeBom = true): string {
  const header = ['id', 'conversationId', 'title', 'previousTitle', 'source', 'isUndo', 'tags', 'updatedAt'];
  const lines = [header.join(',')];

  for (const record of records) {
    const row = [
      record.id ?? '',
      record.conversationId ?? '',
      record.title ?? '',
      record.previousTitle ?? '',
      record.source ?? 'manual',
      record.isUndo ? 'true' : 'false',
      Array.isArray(record.tags) ? record.tags.join('|') : '',
      record.updatedAt ?? '',
    ];
    lines.push(row.map((cell) => escapeCsvCell(String(cell))).join(','));
  }

  const csv = lines.join('\r\n');
  return includeBom ? `\uFEFF${csv}` : csv;
}

export function filterHistory(
  records: RenameRecord[],
  query: string,
  sourceFilter?: string,
): RenameRecord[] {
  const normalizedFilter = (sourceFilter ?? 'all').trim().toLowerCase();
  const normalizedQuery = query.trim().toLowerCase();

  return records.filter((record) => {
    if (normalizedFilter && normalizedFilter !== 'all') {
      if (normalizedFilter === 'undo') {
        if (!record.isUndo && record.source !== 'undo') return false;
      } else if ((record.source ?? '').toLowerCase() !== normalizedFilter) {
        return false;
      }
    }

    if (!normalizedQuery) return true;

    const haystack = [
      record.title,
      record.previousTitle,
      record.conversationId,
      record.source,
      Array.isArray(record.tags) ? record.tags.join(' ') : '',
    ]
      .join(' ')
      .toLowerCase();

    return haystack.includes(normalizedQuery);
  });
}

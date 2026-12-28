import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { loadTsModule } from './_load-ts.mjs';

const helpers = await loadTsModule('src/ui/helpers.ts');
const i18n = await loadTsModule('src/ui/i18n.ts');

describe('src/ui/helpers.ts', () => {
  it('resolveLocale honors explicit pref and falls back to host locale', () => {
    assert.equal(helpers.resolveLocale('en-US', 'ru'), 'ru');
    assert.equal(helpers.resolveLocale('ru-RU', 'en'), 'en');
    assert.equal(helpers.resolveLocale('ru-RU', 'auto'), 'ru');
    assert.equal(helpers.resolveLocale('ru', undefined), 'ru');
    assert.equal(helpers.resolveLocale('en-US', 'auto'), 'en');
    assert.equal(helpers.resolveLocale('de-DE', 'auto'), 'en');
    assert.equal(helpers.resolveLocale('', undefined), 'en');
  });

  it('sanitizeInputTitle strips control/BiDi chars, collapses spaces, and caps length cleanly', () => {
    assert.equal(helpers.sanitizeInputTitle('  Fix\r\n\tbug\x00\u202E  now  '), 'Fix bug now');
    const longEmoji = '🚀'.repeat(80); // 160 UTF-16 code units
    const trimmed = helpers.sanitizeInputTitle(longEmoji);
    assert.ok(trimmed.length <= 120);
    // Must not end with a lone high surrogate.
    const last = trimmed.charCodeAt(trimmed.length - 1);
    assert.equal(last >= 0xd800 && last <= 0xdbff, false);
  });

  it('sanitizeHint strips leading -- and neutralizes dangerous flags', () => {
    assert.equal(helpers.sanitizeHint('----focus on auth'), 'focus on auth');
    assert.equal(helpers.sanitizeHint('--set-exact "bad" --undo'), 'set-exact "bad" undo');
    assert.equal(helpers.sanitizeHint('keep --expected-conv-id abc'), 'keep expected-conv-id abc');
    assert.ok(helpers.sanitizeHint('a'.repeat(300)).length <= helpers.MAX_HINT_LENGTH);
  });

  it('buildRenameCommand constructs safe slash commands', () => {
    assert.equal(helpers.buildRenameCommand(), '/rename-ai');
    assert.equal(
      helpers.buildRenameCommand({
        pick: true,
        organize: true,
        preset: 'conventional',
        language: 'ru',
        maxWords: 5,
        template: '[area] title',
        regenerateFrom: 'Old Title',
        hint: 'focus on caching',
      }),
      '/rename-ai --pick --organize --preset conventional --lang ru --max-words 5 --template "[area] title" --regenerate-from "Old Title" focus on caching',
    );
    // Drops language: 'auto' and invalid preset tokens.
    assert.equal(
      helpers.buildRenameCommand({ preset: 'bad preset!', language: 'auto' }),
      '/rename-ai',
    );
  });

  it('buildExactCommand includes --undo, --redo, and --expected-conv-id', () => {
    assert.equal(
      helpers.buildExactCommand('My "Title"', { undo: true, expectedConvId: 'conv-123' }),
      '/rename-ai --set-exact "My \\"Title\\"" --undo --expected-conv-id conv-123',
    );
    assert.equal(
      helpers.buildExactCommand('Next', { redo: true, expectedConvId: 'bad id with spaces' }),
      '/rename-ai --set-exact "Next" --redo',
    );
  });

  it('formatRelativeTime and formatAbsoluteTime format valid ISO timestamps and guard invalid input', () => {
    const now = Date.parse('2026-06-01T12:00:00.000Z');
    assert.equal(helpers.formatRelativeTime('2026-06-01T11:59:30.000Z', 'en', now), 'just now');
    assert.equal(helpers.formatRelativeTime('2026-06-01T11:59:30.000Z', 'ru', now), 'только что');
    assert.equal(helpers.formatRelativeTime('2026-06-01T11:45:00.000Z', 'en', now), '15m ago');
    assert.equal(helpers.formatRelativeTime('2026-06-01T11:45:00.000Z', 'ru', now), '15 мин. назад');
    assert.equal(helpers.formatRelativeTime('2026-06-01T09:00:00.000Z', 'en', now), '3h ago');
    assert.equal(helpers.formatRelativeTime('2026-05-29T12:00:00.000Z', 'en', now), '3d ago');
    assert.equal(helpers.formatRelativeTime('not-a-date', 'en', now), '');
    assert.equal(helpers.formatAbsoluteTime('', 'en'), '');
    assert.ok(helpers.formatAbsoluteTime('2026-06-01T12:00:00.000Z', 'en').length > 0);
  });

  it('exportHistoryToJson and exportHistoryToCsv produce valid output (RFC 4180)', () => {
    const records = [
      {
        id: '1',
        conversationId: 'c1',
        title: 'Title, with "quotes"\nand newline',
        previousTitle: 'Old',
        source: 'manual',
        isUndo: false,
        tags: ['bug', 'auth'],
        updatedAt: '2026-06-01T12:00:00.000Z',
      },
    ];
    const json = helpers.exportHistoryToJson(records);
    assert.deepEqual(JSON.parse(json), records);

    const csv = helpers.exportHistoryToCsv(records, true);
    assert.equal(csv.startsWith('\uFEFF'), true);
    const csvNoBom = helpers.exportHistoryToCsv(records, false);
    assert.equal(csvNoBom.startsWith('id,conversationId,title,previousTitle,source,isUndo,tags,updatedAt\r\n'), true);
    assert.ok(csvNoBom.includes('"Title, with ""quotes""\nand newline"'));
    assert.ok(csvNoBom.includes('bug|auth'));
  });

  it('filterHistory filters by source (incl. undo flag) and free-text query', () => {
    const records = [
      { id: '1', conversationId: 'c1', title: 'Auth Fix', previousTitle: 'Old', source: 'auto', isUndo: false, tags: ['security'], updatedAt: 't1' },
      { id: '2', conversationId: 'c2', title: 'Docs Cleanup', previousTitle: 'Draft', source: 'manual', isUndo: false, tags: ['docs'], updatedAt: 't2' },
      { id: '3', conversationId: 'c1', title: 'Old', previousTitle: 'Auth Fix', source: 'undo', isUndo: true, updatedAt: 't3' },
    ];
    assert.equal(helpers.filterHistory(records, '').length, 3);
    assert.equal(helpers.filterHistory(records, '', 'manual').length, 1);
    assert.equal(helpers.filterHistory(records, '', 'undo').length, 1);
    assert.equal(helpers.filterHistory(records, 'security').length, 1);
    assert.equal(helpers.filterHistory(records, 'c1', 'all').length, 2);
    assert.equal(helpers.filterHistory(records, 'nonexistent').length, 0);
  });
});

describe('src/ui/i18n.ts', () => {
  it('has 100% key parity between en and ru and zero empty strings', () => {
    const en = i18n.MESSAGES.en;
    const ru = i18n.MESSAGES.ru;
    const enKeys = Object.keys(en).sort();
    const ruKeys = Object.keys(ru).sort();
    assert.deepEqual(ruKeys, enKeys);

    for (const key of enKeys) {
      const enVal = en[key];
      const ruVal = ru[key];
      assert.equal(typeof ruVal, typeof enVal, `Type mismatch for key "${key}"`);
      if (typeof enVal === 'string') {
        assert.ok(enVal.trim().length > 0, `Empty en string for key "${key}"`);
        assert.ok(ruVal.trim().length > 0, `Empty ru string for key "${key}"`);
      } else if (enVal && typeof enVal === 'object') {
        const subEn = Object.keys(enVal).sort();
        const subRu = Object.keys(ruVal).sort();
        assert.deepEqual(subRu, subEn, `Sub-key mismatch for "${key}"`);
        for (const sub of subEn) {
          assert.ok(String(enVal[sub]).trim().length > 0, `Empty en "${key}.${sub}"`);
          assert.ok(String(ruVal[sub]).trim().length > 0, `Empty ru "${key}.${sub}"`);
        }
      }
    }
  });
});

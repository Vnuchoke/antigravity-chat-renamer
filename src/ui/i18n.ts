import type { RenameSource } from '../types.js';
import type { UiLocale } from './helpers.js';

export interface MessageMap {
  appName: string;
  connecting: string;
  connectErrorTitle: string;
  retryBtn: string;
  dismissBtn: string;
  keepCheckingBtn: string;
  copyBtn: string;
  copiedLabel: string;
  refreshTitle: string;
  refreshAria: string;
  settingsBtnTitle: string;
  settingsHeading: string;
  workspaceOverrideBadge: string;
  openInChatHint: string;
  globalModeTitle: string;
  globalModeBody: string;
  noActiveChatTitle: string;
  noActiveChatBody: string;
  scopeMismatchWarning: (activeId: string, lastId: string) => string;
  unverifiedScopeWarning: string;
  activeChatLabel: string;
  copyIdTitle: string;
  lockTitle: string;
  unlockTitle: string;
  lockedBadge: string;
  unlockedLabel: string;
  lockAria: (locked: boolean) => string;
  sourceLabels: Record<RenameSource, string>;
  wasLabel: (prev: string) => string;
  autoSummary: string;
  intro: string;
  hintLabel: string;
  hintPlaceholder: string;
  clearHintAria: string;
  quickStyleLabel: string;
  chipShort: string;
  chipConventional: string;
  chipEmoji: string;
  chipEn: string;
  chipRu: string;
  chipTicket: string;
  renameBtn: string;
  renamingBtn: string;
  pickBtn: string;
  pickTitle: string;
  attachContextBtn: string;
  attachContextTitle: string;
  contextAttached: string;
  contextAttachError: (msg: string) => string;
  regenBtn: string;
  undoBtn: string;
  redoBtn: string;
  undoTitle: (prev: string) => string;
  redoTitle: (next: string) => string;
  noUndoTitle: string;
  noRedoTitle: string;
  editBtn: string;
  organizeBtn: string;
  organizeTitle: string;
  candidatesTitle: string;
  candidatesSubtitle: string;
  candidateApplyTitle: (title: string) => string;
  editPlaceholder: string;
  editAria: string;
  charCount: (len: number, max: number) => string;
  saveBtn: string;
  cancelBtn: string;
  resetAutoConfirm: string;
  confirmResetBtn: string;
  noOpTitleStatus: string;
  pendingRename: string;
  pendingPick: string;
  pendingRegen: string;
  pendingUndo: string;
  pendingRedo: string;
  pendingSave: string;
  pendingOrganize: string;
  pollTimeout: string;
  statusUpdated: (label: string) => string;
  statusUndone: (label: string) => string;
  statusRedone: (label: string) => string;
  sendError: (msg: string) => string;
  toolError: (msg: string) => string;
  toolCancelled: string;
  recentHistory: string;
  historyEmpty: string;
  historySearchPlaceholder: string;
  historySearchAria: string;
  historySourceAll: string;
  historyRestoreBtn: string;
  historyRestoreTitle: string;
  historyDeleteBtn: string;
  historyDeleteTitle: string;
  historyClearBtn: string;
  historyClearConfirm: string;
  historyClearChatBtn: string;
  historyShowAll: (count: number) => string;
  historyShowLess: string;
  historyExportJson: string;
  historyExportCsv: string;
  settingsAutoRename: string;
  settingsAutoRenameHint: string;
  settingsMode: string;
  modeTopicPivot: string;
  modeFirstTurn: string;
  modePeriodic: string;
  settingsCadence: string;
  settingsRespectManual: string;
  settingsPreset: string;
  presetConcise: string;
  presetConventional: string;
  presetEmoji: string;
  presetTicket: string;
  presetCustom: string;
  settingsLanguage: string;
  langAuto: string;
  settingsMaxWords: string;
  settingsCustomTemplate: string;
  settingsCustomTemplatePlaceholder: string;
  settingsAutoTag: string;
  settingsTaxonomy: string;
  settingsTaxonomyPlaceholder: string;
  settingsUiLocale: string;
  settingsSaveBtn: string;
  settingsSaving: string;
  settingsSaved: string;
  settingsSaveError: (msg: string) => string;
  inventoryHeading: string;
  inventoryEmpty: string;
  inventorySearchPlaceholder: string;
  inventoryLastSynced: (when: string) => string;
  inventoryStatTotal: string;
  inventoryStatUntitled: string;
  inventoryStatTagged: string;
  inventoryStatPinned: string;
  inventoryStatArchived: string;
  inventoryFlagPinned: string;
  inventoryFlagStarred: string;
  inventoryFlagArchived: string;
  shortcutsHint: string;
  dateLocale: string;
  quote: (title: string) => string;
}

const en: MessageMap = {
  appName: 'Rename Chat',
  connecting: 'Connecting to Antigravity…',
  connectErrorTitle: 'Could not connect to Antigravity host',
  retryBtn: 'Retry',
  dismissBtn: 'Dismiss',
  keepCheckingBtn: 'Keep checking',
  copyBtn: 'Copy',
  copiedLabel: 'Copied',
  refreshTitle: 'Refresh state (R)',
  refreshAria: 'Refresh conversation rename state',
  settingsBtnTitle: 'Settings',
  settingsHeading: 'Settings',
  workspaceOverrideBadge: 'Workspace override',
  openInChatHint:
    'Open this panel via "+" → Rename Chat inside a conversation, or run /rename-ai directly in chat.',
  globalModeTitle: 'Global Chat Hygiene Hub',
  globalModeBody:
    'No single conversation is bound to this view. Manage defaults, inspect cross-chat history, and run bulk cleanup with /tidy-chats inside any chat.',
  noActiveChatTitle: 'No active chat detected',
  noActiveChatBody:
    'Open this panel inside a conversation to rename, lock, undo, or inspect its title history.',
  scopeMismatchWarning: (activeId, lastId) =>
    `Active chat (${activeId}) differs from last rename (${lastId}). Undo and Edit will target the active chat only.`,
  unverifiedScopeWarning:
    'Conversation scope is not verified yet. Undo and Edit actions are guarded until state refreshes.',
  activeChatLabel: 'Active chat',
  copyIdTitle: 'Copy full conversation ID',
  lockTitle: 'Lock title from auto-rename',
  unlockTitle: 'Unlock title for auto-rename',
  lockedBadge: 'Locked',
  unlockedLabel: 'Lock',
  lockAria: (locked) => (locked ? 'Unlock conversation title' : 'Lock conversation title'),
  sourceLabels: {
    auto: 'auto',
    manual: 'manual',
    undo: 'undo',
    redo: 'redo',
    pick: 'pick',
    batch: 'batch',
    organize: 'organize',
  },
  wasLabel: (prev) => `Previous: ${prev}`,
  autoSummary: '(auto summary)',
  intro:
    'Rename the current conversation based on its content — concise and to the point, with no extra API key.',
  hintLabel: 'Optional hint or style instructions',
  hintPlaceholder: 'Hint / style (e.g. "focus on auth bug")',
  clearHintAria: 'Clear hint',
  quickStyleLabel: 'Style presets',
  chipShort: 'Short',
  chipConventional: 'Conventional',
  chipEmoji: 'Emoji',
  chipEn: 'EN',
  chipRu: 'RU',
  chipTicket: 'Ticket',
  renameBtn: 'Rename with AI',
  renamingBtn: 'Updating title…',
  pickBtn: '3 Options',
  pickTitle: 'Generate 3 candidate titles to choose from (/rename-ai --pick)',
  attachContextBtn: 'Attach to next prompt',
  attachContextTitle: 'Attach the active hint/style as context for your next message',
  contextAttached: 'Attached rename hint to next prompt context.',
  contextAttachError: (msg) => `Could not attach context: ${msg}`,
  regenBtn: '↻ Regenerate',
  undoBtn: '↩ Undo',
  redoBtn: '↪ Redo',
  undoTitle: (prev) => `Restore: ${prev}`,
  redoTitle: (next) => `Redo: ${next}`,
  noUndoTitle: 'No previous title in undo stack',
  noRedoTitle: 'No undone title to redo',
  editBtn: '✎ Edit',
  organizeBtn: '🏷️ Organize',
  organizeTitle: 'Suggest tags and organize this chat (/rename-ai --organize)',
  candidatesTitle: 'Pick a title option',
  candidatesSubtitle: 'Click any candidate to apply it immediately.',
  candidateApplyTitle: (title) => `Apply "${title}"`,
  editPlaceholder: 'New title (empty resets to auto summary)',
  editAria: 'Conversation title',
  charCount: (len, max) => `${len}/${max}`,
  saveBtn: 'Save',
  cancelBtn: 'Cancel',
  resetAutoConfirm: 'Clear the title and reset to auto-summary?',
  confirmResetBtn: 'Reset title',
  noOpTitleStatus: 'Title unchanged — nothing sent.',
  pendingRename: 'Updating conversation title…',
  pendingPick: 'Generating 3 title options…',
  pendingRegen: 'Generating another option…',
  pendingUndo: 'Restoring previous title…',
  pendingRedo: 'Reapplying undone title…',
  pendingSave: 'Saving title…',
  pendingOrganize: 'Organizing chat metadata…',
  pollTimeout: 'Still waiting for confirmation from chat. The title may update shortly.',
  statusUpdated: (label) => `Title updated: ${label}`,
  statusUndone: (label) => `Restored: ${label}`,
  statusRedone: (label) => `Reapplied: ${label}`,
  sendError: (msg) => `Failed to send command to chat: ${msg}`,
  toolError: (msg) => `Server error: ${msg}`,
  toolCancelled: 'The previous request was cancelled.',
  recentHistory: 'Rename history',
  historyEmpty: 'No matching rename records yet.',
  historySearchPlaceholder: 'Search titles, IDs, or tags…',
  historySearchAria: 'Search rename history',
  historySourceAll: 'All sources',
  historyRestoreBtn: 'Restore',
  historyRestoreTitle: 'Restore this title',
  historyDeleteBtn: 'Delete',
  historyDeleteTitle: 'Remove this record from history',
  historyClearBtn: 'Clear all',
  historyClearConfirm: 'Click again to clear all history',
  historyClearChatBtn: 'Clear chat',
  historyShowAll: (count) => `Show all (${count})`,
  historyShowLess: 'Show fewer',
  historyExportJson: 'Export JSON',
  historyExportCsv: 'Export CSV',
  settingsAutoRename: 'Auto-rename',
  settingsAutoRenameHint: 'Automatically rename chats during substantive turns',
  settingsMode: 'Trigger mode',
  modeTopicPivot: 'Topic pivot',
  modeFirstTurn: 'First turn only',
  modePeriodic: 'Periodic',
  settingsCadence: 'Cadence (turns)',
  settingsRespectManual: 'Protect manual titles',
  settingsPreset: 'Default style preset',
  presetConcise: 'Concise',
  presetConventional: 'Conventional',
  presetEmoji: 'Emoji',
  presetTicket: 'Ticket',
  presetCustom: 'Custom',
  settingsLanguage: 'Title language',
  langAuto: 'Auto',
  settingsMaxWords: 'Max words',
  settingsCustomTemplate: 'Custom template',
  settingsCustomTemplatePlaceholder: 'e.g. [area] short summary',
  settingsAutoTag: 'Auto-tagging',
  settingsTaxonomy: 'Tag taxonomy (comma-separated)',
  settingsTaxonomyPlaceholder: 'bug, feature, refactor, docs',
  settingsUiLocale: 'UI language',
  settingsSaveBtn: 'Save settings',
  settingsSaving: 'Saving…',
  settingsSaved: 'Settings saved.',
  settingsSaveError: (msg) => `Could not save settings: ${msg}`,
  inventoryHeading: 'Workspace inventory',
  inventoryEmpty: 'No inventory synced yet. Run /tidy-chats in a conversation to populate this overview.',
  inventorySearchPlaceholder: 'Filter synced conversations…',
  inventoryLastSynced: (when) => `Synced ${when}`,
  inventoryStatTotal: 'Total chats',
  inventoryStatUntitled: 'Untitled',
  inventoryStatTagged: 'Tagged',
  inventoryStatPinned: 'Pinned',
  inventoryStatArchived: 'Archived',
  inventoryFlagPinned: 'Pinned',
  inventoryFlagStarred: 'Starred',
  inventoryFlagArchived: 'Archived',
  shortcutsHint: 'Shortcuts: Ctrl/Cmd+Enter Rename · E Edit · R Refresh · Esc Cancel',
  dateLocale: 'en-US',
  quote: (title) => (title ? `"${title}"` : '(auto summary)'),
};

const ru: MessageMap = {
  appName: 'Rename Chat',
  connecting: 'Подключение к Antigravity…',
  connectErrorTitle: 'Не удалось подключиться к Antigravity',
  retryBtn: 'Повторить',
  dismissBtn: 'Скрыть',
  keepCheckingBtn: 'Проверять дальше',
  copyBtn: 'Копировать',
  copiedLabel: 'Скопировано',
  refreshTitle: 'Обновить состояние (R)',
  refreshAria: 'Обновить состояние переименования чата',
  settingsBtnTitle: 'Настройки',
  settingsHeading: 'Настройки',
  workspaceOverrideBadge: 'Переопределено проектом',
  openInChatHint:
    'Откройте панель через «+» → Rename Chat внутри нужного чата или выполните команду /rename-ai прямо в диалоге.',
  globalModeTitle: 'Глобальный центр гигиены чатов',
  globalModeBody:
    'К этой панели не привязан конкретный чат. Здесь можно менять настройки по умолчанию, искать и экспортировать историю, а массовую очистку запускать через /tidy-chats в любом чате.',
  noActiveChatTitle: 'Активный чат не определён',
  noActiveChatBody:
    'Откройте панель внутри диалога, чтобы переименовывать, блокировать, откатывать и смотреть историю этого чата.',
  scopeMismatchWarning: (activeId, lastId) =>
    `Активный чат (${activeId}) отличается от последнего переименования (${lastId}). Отмена и правка затронут только активный чат.`,
  unverifiedScopeWarning:
    'Привязка к текущему чату не подтверждена. Откат и правка ограничены до обновления состояния.',
  activeChatLabel: 'Активный чат',
  copyIdTitle: 'Скопировать полный ID чата',
  lockTitle: 'Запретить авто-переименование этого чата',
  unlockTitle: 'Разрешить авто-переименование этого чата',
  lockedBadge: 'Заблокирован',
  unlockedLabel: 'Замок',
  lockAria: (locked) => (locked ? 'Разблокировать название чата' : 'Заблокировать название чата'),
  sourceLabels: {
    auto: 'авто',
    manual: 'вручную',
    undo: 'откат',
    redo: 'повтор',
    pick: 'выбор',
    batch: 'пакет',
    organize: 'орг',
  },
  wasLabel: (prev) => `Было: ${prev}`,
  autoSummary: '(авто-summary)',
  intro:
    'Переименует текущий открытый чат по его содержанию — коротко и по сути, без отдельного API-ключа.',
  hintLabel: 'Подсказка или стиль переименования',
  hintPlaceholder: 'Подсказка / стиль (напр. «про баг авторизации»)',
  clearHintAria: 'Очистить подсказку',
  quickStyleLabel: 'Стили',
  chipShort: 'Коротко',
  chipConventional: 'Conventional',
  chipEmoji: 'Эмодзи',
  chipEn: 'EN',
  chipRu: 'RU',
  chipTicket: 'Тикет',
  renameBtn: 'Rename with AI',
  renamingBtn: 'Обновляю название…',
  pickBtn: '3 варианта',
  pickTitle: 'Сгенерировать 3 варианта названия на выбор (/rename-ai --pick)',
  attachContextBtn: 'Прикрепить к запросу',
  attachContextTitle: 'Добавить активную подсказку/стиль в контекст следующего сообщения',
  contextAttached: 'Подсказка прикреплена к контексту следующего запроса.',
  contextAttachError: (msg) => `Не удалось прикрепить контекст: ${msg}`,
  regenBtn: '↻ Ещё раз',
  undoBtn: '↩ Отменить',
  redoBtn: '↪ Вернуть',
  undoTitle: (prev) => `Вернуть: ${prev}`,
  redoTitle: (next) => `Повторить: ${next}`,
  noUndoTitle: 'Нет сохранённого прошлого названия',
  noRedoTitle: 'Нет отменённого названия для повтора',
  editBtn: '✎ Править',
  organizeBtn: '🏷️ Теги',
  organizeTitle: 'Подобрать теги и организовать чат (/rename-ai --organize)',
  candidatesTitle: 'Выберите вариант названия',
  candidatesSubtitle: 'Нажмите на вариант, чтобы сразу применить его.',
  candidateApplyTitle: (title) => `Применить «${title}»`,
  editPlaceholder: 'Новое название (пусто = авто-summary)',
  editAria: 'Название чата',
  charCount: (len, max) => `${len}/${max}`,
  saveBtn: 'Сохранить',
  cancelBtn: 'Отмена',
  resetAutoConfirm: 'Очистить название и сбросить к авто-summary?',
  confirmResetBtn: 'Сбросить',
  noOpTitleStatus: 'Название не изменилось — команда не отправлена.',
  pendingRename: 'Обновляю название в чате…',
  pendingPick: 'Готовлю 3 варианта названия…',
  pendingRegen: 'Подбираю другой вариант…',
  pendingUndo: 'Возвращаю прошлое название…',
  pendingRedo: 'Повторно применяю название…',
  pendingSave: 'Сохраняю название…',
  pendingOrganize: 'Организую метаданные чата…',
  pollTimeout: 'Ожидание подтверждения затянулось. Результат может появиться в заголовке чуть позже.',
  statusUpdated: (label) => `Название обновлено: ${label}`,
  statusUndone: (label) => `Возвращено: ${label}`,
  statusRedone: (label) => `Повторно применено: ${label}`,
  sendError: (msg) => `Не удалось отправить команду в чат: ${msg}`,
  toolError: (msg) => `Ошибка сервера: ${msg}`,
  toolCancelled: 'Предыдущий запрос был отменён.',
  recentHistory: 'История переименований',
  historyEmpty: 'Подходящих записей пока нет.',
  historySearchPlaceholder: 'Поиск по названиям, ID и тегам…',
  historySearchAria: 'Поиск по истории переименований',
  historySourceAll: 'Все источники',
  historyRestoreBtn: 'Вернуть',
  historyRestoreTitle: 'Восстановить это название',
  historyDeleteBtn: 'Удалить',
  historyDeleteTitle: 'Удалить запись из истории',
  historyClearBtn: 'Очистить всё',
  historyClearConfirm: 'Нажмите ещё раз для очистки',
  historyClearChatBtn: 'Очистить чат',
  historyShowAll: (count) => `Показать все (${count})`,
  historyShowLess: 'Свернуть',
  historyExportJson: 'Экспорт JSON',
  historyExportCsv: 'Экспорт CSV',
  settingsAutoRename: 'Авто-переименование',
  settingsAutoRenameHint: 'Автоматически обновлять название во время содержательных ходов',
  settingsMode: 'Режим запуска',
  modeTopicPivot: 'Смена темы',
  modeFirstTurn: 'Только первый ход',
  modePeriodic: 'Периодически',
  settingsCadence: 'Частота (ходов)',
  settingsRespectManual: 'Беречь ручные названия',
  settingsPreset: 'Стиль по умолчанию',
  presetConcise: 'Короткий',
  presetConventional: 'Conventional',
  presetEmoji: 'Эмодзи',
  presetTicket: 'Тикет',
  presetCustom: 'Свой',
  settingsLanguage: 'Язык названий',
  langAuto: 'Авто',
  settingsMaxWords: 'Макс. слов',
  settingsCustomTemplate: 'Свой шаблон',
  settingsCustomTemplatePlaceholder: 'напр. [area] краткая суть',
  settingsAutoTag: 'Авто-теги',
  settingsTaxonomy: 'Список тегов (через запятую)',
  settingsTaxonomyPlaceholder: 'bug, feature, refactor, docs',
  settingsUiLocale: 'Язык интерфейса',
  settingsSaveBtn: 'Сохранить настройки',
  settingsSaving: 'Сохранение…',
  settingsSaved: 'Настройки сохранены.',
  settingsSaveError: (msg) => `Не удалось сохранить настройки: ${msg}`,
  inventoryHeading: 'Инвентарь чатов',
  inventoryEmpty: 'Данные ещё не синхронизированы. Выполните /tidy-chats в любом чате, чтобы заполнить список.',
  inventorySearchPlaceholder: 'Фильтр по чатам…',
  inventoryLastSynced: (when) => `Синхронизировано ${when}`,
  inventoryStatTotal: 'Всего чатов',
  inventoryStatUntitled: 'Без названия',
  inventoryStatTagged: 'С тегами',
  inventoryStatPinned: 'Закреплено',
  inventoryStatArchived: 'В архиве',
  inventoryFlagPinned: 'Закреплён',
  inventoryFlagStarred: 'Избранный',
  inventoryFlagArchived: 'Архив',
  shortcutsHint: 'Клавиши: Ctrl/Cmd+Enter — Переименовать · E — Править · R — Обновить · Esc — Отмена',
  dateLocale: 'ru-RU',
  quote: (title) => (title ? `«${title}»` : '(авто-summary)'),
};

export const MESSAGES: Record<UiLocale, MessageMap> = { en, ru };

export function getMessages(locale: UiLocale): MessageMap {
  return MESSAGES[locale];
}

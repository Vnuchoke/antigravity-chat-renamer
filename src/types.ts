export type RenameSource =
  | 'auto'
  | 'manual'
  | 'undo'
  | 'redo'
  | 'pick'
  | 'batch'
  | 'organize';

export interface RenameRecord {
  id: string;
  conversationId: string;
  title: string;
  previousTitle: string;
  isUndo: boolean;
  source: RenameSource;
  tags?: string[];
  updatedAt: string;
}

export interface TitleCandidate {
  label: string;
  title: string;
  style?: string;
}

export interface CandidateSet {
  conversationId: string;
  options: TitleCandidate[];
  createdAt: string;
}

export interface InventoryItem {
  conversationId: string;
  title: string;
  summary?: string;
  tags: string[];
  pinned: boolean;
  starred: boolean;
  archived: boolean;
  conversationGroupId?: string;
  runState?: string;
  updateTime?: string;
}

export interface InventorySnapshot {
  syncedAt: string;
  totalCount: number;
  untitledCount: number;
  conversations: InventoryItem[];
}

export interface ConversationRenameState {
  conversationId: string;
  currentTitle: string;
  undoStack: RenameRecord[];
  redoStack: RenameRecord[];
  lockedByManualEdit: boolean;
  tags: string[];
  pinned?: boolean;
  starred?: boolean;
  archived?: boolean;
  conversationGroupId?: string;
  updatedAt: string;
}

export interface PluginState {
  schemaVersion: 2;
  lastRename: RenameRecord | null;
  conversations: Record<string, ConversationRenameState>;
  history: RenameRecord[];
  candidates: CandidateSet | null;
  inventory: InventorySnapshot | null;
}

export type AutoRenameMode = 'first_turn_only' | 'topic_pivot' | 'periodic';

export type StylePreset = 'concise' | 'conventional' | 'emoji' | 'ticket' | 'custom';

export type LanguagePref = 'auto' | 'en' | 'ru' | 'de' | 'fr' | 'es' | 'zh' | 'ja';

export interface AutoRenameConfig {
  enabled: boolean;
  mode: AutoRenameMode;
  cadence: number;
  minSubstantiveLen: number;
  respectManualTitle: boolean;
}

export interface StyleConfig {
  preset: StylePreset;
  language: LanguagePref;
  maxWords: number;
  customTemplate: string;
  stickyHint: boolean;
}

export interface AutoTagConfig {
  enabled: boolean;
  taxonomy: string[];
}

export interface UiConfig {
  locale: 'auto' | 'en' | 'ru';
}

export interface PluginConfig {
  schemaVersion: 1;
  autoRename: AutoRenameConfig;
  style: StyleConfig;
  autoTag: AutoTagConfig;
  ui: UiConfig;
}

export interface WorkspaceConfigOverride {
  autoRename?: Partial<AutoRenameConfig>;
  style?: Partial<StyleConfig>;
  autoTag?: Partial<AutoTagConfig>;
  ui?: Partial<UiConfig>;
}

export interface HookStateEntry {
  hasRenamed: boolean;
  substantiveSinceRename: number;
  lastPromptHash: string;
  updatedAt: string;
}

export interface HookState {
  schemaVersion: 2;
  lastActiveConversationId: string | null;
  entries: Record<string, HookStateEntry>;
}

export interface AppViewSnapshot {
  version: string;
  view: 'aux_pane' | 'global';
  state: PluginState;
  config: PluginConfig;
  workspaceConfigActive: boolean;
  activeConversationId: string | null;
  activeConversation: ConversationRenameState | null;
}

export const MAX_TITLE_LENGTH = 120;
export const MAX_HISTORY = 100;
export const MAX_CONVERSATIONS = 200;
export const MAX_UNDO_DEPTH = 10;

export const DEFAULT_CONFIG: PluginConfig = {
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

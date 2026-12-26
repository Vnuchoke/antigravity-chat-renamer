export interface RenameRecord {
  conversationId: string;
  title: string;
  previousTitle: string;
  isUndo: boolean;
  updatedAt: string;
}

export interface PluginState {
  lastRename: RenameRecord | null;
  history: RenameRecord[];
}

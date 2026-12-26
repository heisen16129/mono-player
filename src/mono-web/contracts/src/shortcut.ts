/** Presentation metadata for a locally registered shortcut action. */
export interface ShortcutDeclaration { id: string; label?: string; labelKey?: string; icon?: string; iconUrl?: string }
export interface ClientShortcutContract { input?: Record<string, unknown>; shortcut?: ShortcutDeclaration }

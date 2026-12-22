import type { McpExportMetadata } from './mcp';
export interface ShortcutDeclaration { id: string; label?: string; labelKey?: string; icon?: string; iconUrl?: string }
export interface RemoteMethodContract { input: Record<string, unknown>; output: Record<string, unknown>; shortcut?: ShortcutDeclaration }
/** An explicit remote surface; registering a local service does not create one. */
export interface RemoteExportDeclaration {
  namespace: string;
  service: string;
  version: string;
  methods: Record<string, RemoteMethodContract>;
  events?: Record<string, Record<string, unknown>>;
  mcp?: McpExportMetadata;
}
export interface RemoteExporter { expose(declaration: RemoteExportDeclaration): () => Promise<void> }

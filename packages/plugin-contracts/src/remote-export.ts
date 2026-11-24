import type { McpExportMetadata } from './mcp';
export interface RemoteMethodContract { input: Record<string, unknown>; output: Record<string, unknown> }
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

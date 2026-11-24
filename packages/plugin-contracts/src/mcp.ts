/** Explicit protocol projections of an existing Remote export; grants stay host-owned. */
export interface McpToolExport { name: string; title?: string; description: string; method: string }
export interface McpResourceExport { uri: string; name: string; description: string; mimeType: 'application/json'; method: string; params: Record<string, unknown> }
export interface McpExportMetadata { tools?: McpToolExport[]; resources?: McpResourceExport[] }

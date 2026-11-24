export type ReportingAttribute = string | number | boolean | null;
export interface ProductEvent { name: string; attributes: Record<string, ReportingAttribute> }
export interface ApplicationLog { severity: 'debug' | 'info' | 'warn' | 'error'; message: string; attributes: Record<string, ReportingAttribute> }
export interface RecordReceipt { recordId: string | null; local: 'written' | 'synced' | 'filtered' | 'disabled'; reporting: 'disabled' | 'queued' | 'dropped' }
export interface ReportingStatus { available: boolean; configurationError: boolean; recordingEnabled: boolean; reportingEnabled: boolean; pipeline: Record<string, unknown> | null }
export interface RecordingService<T> {
  record(record: T): Promise<RecordReceipt>;
  status(): Promise<ReportingStatus>;
  flush(): Promise<{ synced: boolean; networkDrained: boolean }>;
}
export type EventReporting = RecordingService<ProductEvent>;
export type LogReporting = RecordingService<ApplicationLog>;

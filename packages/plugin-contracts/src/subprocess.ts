/** Process primitives. References are owned by the authenticated plugin instance. */
export const SUBPROCESS_SERVICE = 'mono.subprocess' as const;
export const SUBPROCESS_VERSION = '1.0.0' as const;

export const SUBPROCESS_METHOD_PERMISSIONS = {
  resolveExecutable: 'subprocess.resolve',
  spawn: 'subprocess.spawn',
  claim: 'subprocess.spawn',
  write: 'subprocess.control',
  closeStdin: 'subprocess.control',
  readOutput: 'subprocess.read',
  getState: 'subprocess.read',
  wait: 'subprocess.read',
  waitForTree: 'subprocess.read',
  terminate: 'subprocess.control',
  release: 'subprocess.control',
} as const;

export interface ProcessRef { processId: string; generation?: number }
export type ProcessStream = 'stdout' | 'stderr';
export type OutputPolicy =
  | { mode: 'ignore' }
  | { mode: 'inherit' }
  | { mode: 'collect'; maxRetainedBytes: number };

export interface ProcessEnvironment {
  envMode: 'inherit' | 'empty';
  /** null deletes a variable; an empty string is a value. */
  env: Record<string, string | null>;
}
export interface SpawnSpec extends ProcessEnvironment {
  executable: string;
  args: string[];
  cwd: string;
  stdin: 'ignore' | 'pipe';
  stdout: OutputPolicy;
  stderr: OutputPolicy;
  graceMs: number;
}
export interface SpawnRequest {
  /** Stable business key, independent of each Remote call's request ID. */
  requestId: string;
  startupTimeoutMs: number;
  spec: SpawnSpec;
  restart?: RestartPolicy;
}
export interface RestartPolicy {
  mode: 'on-failure';
  maxRetries: number;
  initialDelayMs: number;
  maxDelayMs: number;
  resetAfterMs: number;
}
export interface RestartState {
  status: 'running' | 'waiting' | 'starting' | 'stopped' | 'exhausted';
  generation: number;
  attempts: number;
  retryInMs: number | null;
}
export interface StreamStats {
  mode: OutputPolicy['mode'];
  totalBytes: number;
  retainedFrom: number;
  eof: boolean;
}
export interface ProcessState extends ProcessRef {
  restart?: RestartState;
  pid: number;
  phase: 'running' | 'terminating' | 'exited';
  startedAt: number;
  exitedAt: number | null;
  /** Monotonic elapsed time of the direct child; fixed after its exit. */
  elapsedMs: number;
  exitCode: number | null;
  signal: string | null;
  terminationRequested: boolean;
  treeExited: boolean;
  treeStatus: 'active' | 'exited' | 'unknown';
  stdout: StreamStats;
  stderr: StreamStats;
}
export interface OutputChunk {
  generation?: number;
  stream: ProcessStream;
  offset: number;
  retainedFrom: number;
  nextOffset: number;
  totalBytes: number;
  lossy: boolean;
  eof: boolean;
  dataBase64: string;
}
export interface ReadOutputRequest extends ProcessRef {
  stream: ProcessStream;
  offset: number;
  maxReadBytes: number;
}
export interface ProcessEventMap {
  stateChanged: ProcessState;
  output: ProcessRef & OutputChunk;
}
export interface SubprocessMethods {
  resolveExecutable: { input: ProcessEnvironment & { command: string }; output: { executable: string } };
  spawn: { input: SpawnRequest; output: ProcessState };
  claim: { input: ProcessRef; output: ProcessState };
  write: { input: ProcessRef & { dataBase64: string }; output: { bytesWritten: number } };
  closeStdin: { input: ProcessRef; output: null };
  readOutput: { input: ReadOutputRequest; output: OutputChunk };
  getState: { input: ProcessRef; output: ProcessState };
  wait: { input: ProcessRef; output: ProcessState };
  waitForTree: { input: ProcessRef; output: ProcessState };
  terminate: { input: ProcessRef & { deadlineMs: number }; output: ProcessState };
  release: { input: ProcessRef; output: null };
}
export type SubprocessReason =
  | 'invalid-spec' | 'executable-not-found' | 'spawn-failed' | 'startup-timeout'
  | 'permission-denied' | 'process-not-found' | 'already-released' | 'request-conflict'
  | 'claim-expired' | 'stdin-closed' | 'tree-not-exited' | 'output-not-drained'
  | 'output-not-collected' | 'unknown-state' | 'quota-exceeded' | 'inherit-unavailable'
  | 'cleanup-timeout' | 'cancelled' | 'deadline-exceeded';

/** Budgets apply to this service only, not the general Node transport. */
export const SUBPROCESS_LIMITS = {
  minTimeoutMs: 100, maxTimeoutMs: 10_000, claimTimeoutMs: 30_000,
  resultTtlMs: 600_000, shutdownTimeoutMs: 2_000, killReserveMs: 100,
  maxStreamRetainedBytes: 4 * 1024 * 1024,
  maxProcessRetainedBytes: 8 * 1024 * 1024,
  maxGlobalRetainedBytes: 64 * 1024 * 1024,
  maxOwnerProcesses: 8, maxGlobalProcesses: 32,
  maxOwnerRecords: 1024, maxGlobalRecords: 8192,
  maxChunkBytes: 65_536, maxEventChunkBytes: 16_384,
  maxPendingInputBytes: 262_144, maxPendingInputChunks: 16,
  maxPendingEventBytes: 262_144, maxPendingEvents: 64,
  maxOwnerSubscriptions: 32, maxGlobalSubscriptions: 256,
  maxOwnerWaiters: 32, maxGlobalWaiters: 256,
  maxSpecBytes: 65_536, maxArgs: 256, maxEnv: 256,
} as const;

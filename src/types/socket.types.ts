import { PrintJob, PrintResult, RawJob, FileJob } from './print-job.types';
import { SystemInfo } from './device.types';

// ── Outbound (agent → backend) ──────────────────────────────────────────────

export interface ConnectedPayload {
  deviceId: string;
  printerId: string;
  branchId: string;
  systemInfo: SystemInfo;
  agentVersion: string;
  connectedAt: string;
}

export interface HeartbeatPayload {
  deviceId: string;
  printerId: string;
  branchId: string;
  timestamp: string;
  queueSize: number;
  isReady: boolean;
}

export interface PrintedPayload {
  jobId: string;
  deviceId: string;
  printerId: string;
  printedAt: string;
  copies: number;
}

export interface PrintErrorPayload {
  jobId: string;
  deviceId: string;
  printerId: string;
  errorCode: string;
  errorMessage: string;
  attempts: number;
  timestamp: string;
}

export interface DisconnectPayload {
  deviceId: string;
  reason: string;
  timestamp: string;
}

// ── Inbound (backend → agent) ────────────────────────────────────────────────

export interface PrintEventPayload {
  job: PrintJob;
}

export interface RawPrintEventPayload {
  job: RawJob;
}

export interface FilePrintEventPayload {
  job: FileJob;
}

export interface UpdateEventPayload {
  version: string;
  downloadUrl: string;
  checksum: string;
  checksumAlgorithm: 'sha256' | 'sha512';
  releaseNotes?: string;
  mandatory: boolean;
}

// ── Socket event name constants ──────────────────────────────────────────────

export const SOCKET_EVENTS = {
  // Outbound
  CONNECTED: 'printer:connected',
  HEARTBEAT: 'printer:heartbeat',
  PRINTED: 'printer:printed',
  ERROR: 'printer:error',
  DISCONNECT: 'printer:disconnect',

  // Inbound
  PRINT: 'printer:print',
  PRINT_RAW: 'printer:print-raw',
  PRINT_FILE: 'printer:print-file',
  UPDATE: 'printer:update',
} as const;

export type SocketEventName = (typeof SOCKET_EVENTS)[keyof typeof SOCKET_EVENTS];

// ── Socket auth handshake ────────────────────────────────────────────────────

export interface SocketAuthPayload {
  token: string;
  deviceId: string;
  printerId: string;
  branchId: string;
}

// ── Internal event bus types (agent-internal IPC) ───────────────────────────

export interface PrintResultEvent {
  result: PrintResult;
}

export interface SystemInfo {
  hostname: string;
  windowsUsername: string;
  windowsVersion: string;
  nodeVersion: string;
  appVersion: string;
  macAddress: string;
  localIp: string;
  printers: PrinterInfo[];
}

export interface PrinterInfo {
  name: string;
  isDefault: boolean;
  status: PrinterStatus;
  portName?: string;
  driverName?: string;
  isNetwork: boolean;
  isShared: boolean;
}

export enum PrinterStatus {
  READY = 'READY',
  OFFLINE = 'OFFLINE',
  ERROR = 'ERROR',
  PAPER_OUT = 'PAPER_OUT',
  UNKNOWN = 'UNKNOWN',
}

export interface DeviceConfig {
  deviceId: string;
  token: string;
  branchId: string;
  printerId: string;
  printerName: string;
  activatedAt: number;
  appVersion: string;
}

export interface RegistrationPayload {
  deviceId: string;
  systemInfo: SystemInfo;
}

export interface ActivationRequest {
  code: string;
}

/**
 * Real Hisob24 backend envelope for POST /activate.
 * branchId is not returned as a top-level field — it's embedded as a claim
 * inside the JWT itself and must be decoded from accessToken.
 */
export interface ActivationResponse {
  code: number;
  msg: string;
  data: {
    tokens: {
      accessToken: string;
    };
  };
}

export enum ActivationStatus {
  ACTIVATED = 'ACTIVATED',
  NOT_ACTIVATED = 'NOT_ACTIVATED',
  INVALID = 'INVALID',
}

export interface AgentStatus {
  activated: boolean;
  connected: boolean;
  deviceId: string;
  branchId?: string;
  printerId?: string;
  printerName?: string;
  appVersion: string;
  uptime: number;
  queueSize: number;
  lastHeartbeat?: number;
  systemInfo: Partial<SystemInfo>;
}

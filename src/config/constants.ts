import path from 'path';

export const APP_NAME = 'Printer Agent';
export const APP_VERSION = '1.0.0';
export const SERVICE_NAME = 'PrinterAgentService';
export const SERVICE_DESCRIPTION = 'XPrinter thermal receipt printer agent for POS system';

// Local HTTP API
export const DEFAULT_LOCAL_PORT = 4455;

// Filesystem paths
// In production the agent is installed under Program Files; use AppData for mutable state.
export const APP_DATA_DIR = path.join(
  process.env['APPDATA'] ?? path.join(process.env['USERPROFILE'] ?? 'C:\\Users\\Default', 'AppData', 'Roaming'),
  'PrinterAgent',
);

export const CONFIG_FILE_PATH = path.join(APP_DATA_DIR, 'config.dat');
export const DEVICE_ID_FILE_PATH = path.join(APP_DATA_DIR, 'device.id');

// Print queue
export const QUEUE_CONCURRENCY = 1;
export const DEFAULT_PRINT_RETRY_ATTEMPTS = 3;
export const DEFAULT_PRINT_TIMEOUT_MS = 30_000;

// Socket.IO
export const DEFAULT_SOCKET_RECONNECT_DELAY_MS = 5_000;
export const SOCKET_RECONNECT_ATTEMPTS = Infinity;

// Heartbeat
export const DEFAULT_HEARTBEAT_INTERVAL_MS = 20_000;

// Activation
export const ACTIVATION_CODE_LENGTH = 6;
export const ACTIVATION_PORT = 4455;

// Auto-update
export const UPDATE_DOWNLOAD_DIR = path.join(APP_DATA_DIR, 'updates');
export const UPDATE_INSTALLER_NAME = 'PrinterAgent-Setup.exe';

// Logging
export const LOG_DIR = path.join(
  process.env['APP_ROOT'] ?? process.cwd(),
  'logs',
);

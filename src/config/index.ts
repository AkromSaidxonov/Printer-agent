import 'dotenv/config';
import { z } from 'zod';
import {
  DEFAULT_HEARTBEAT_INTERVAL_MS,
  DEFAULT_LOCAL_PORT,
  DEFAULT_PRINT_RETRY_ATTEMPTS,
  DEFAULT_PRINT_TIMEOUT_MS,
  DEFAULT_SOCKET_RECONNECT_DELAY_MS,
} from './constants';

// ── Schema ────────────────────────────────────────────────────────────────────

const configSchema = z.object({
  apiUrl: z
    .string()
    .url('API_URL must be a valid URL')
    .transform((u) => u.replace(/\/$/, '')),

  socketUrl: z
    .string()
    .url('SOCKET_URL must be a valid URL')
    .transform((u) => u.replace(/\/$/, '')),

  localPort: z.coerce
    .number()
    .int()
    .min(1024)
    .max(65535)
    .default(DEFAULT_LOCAL_PORT),

  configEncryptionKey: z
    .string()
    .min(32, 'CONFIG_ENCRYPTION_KEY must be at least 32 characters'),

  logLevel: z
    .enum(['error', 'warn', 'info', 'debug'])
    .default('info'),

  logMaxSize: z.string().default('20m'),
  logMaxFiles: z.string().default('14d'),

  printRetryAttempts: z.coerce
    .number()
    .int()
    .min(1)
    .max(10)
    .default(DEFAULT_PRINT_RETRY_ATTEMPTS),

  printTimeoutMs: z.coerce
    .number()
    .int()
    .min(5_000)
    .max(120_000)
    .default(DEFAULT_PRINT_TIMEOUT_MS),

  socketReconnectDelayMs: z.coerce
    .number()
    .int()
    .min(1_000)
    .default(DEFAULT_SOCKET_RECONNECT_DELAY_MS),

  heartbeatIntervalMs: z.coerce
    .number()
    .int()
    .min(5_000)
    .default(DEFAULT_HEARTBEAT_INTERVAL_MS),

  nodeEnv: z
    .enum(['development', 'production', 'test'])
    .default('production'),

  // Optional: USB_VID_PID=1fc9:2016
  // When set, printing bypasses the Windows Spooler entirely via libusb.
  // Requires WinUSB driver installed for the printer via Zadig (zadig.akeo.ie).
  usbVidPid: z
    .string()
    .regex(/^[0-9a-fA-F]{1,4}:[0-9a-fA-F]{1,4}$/, 'USB_VID_PID must be "VVVV:PPPP" hex')
    .optional(),

  // Optional: BT_COM_PORT=COM4
  // Bluetooth SPP COM port for the printer. Used when USB is unavailable.
  // To find the right port: run the find-bt-port.js helper script.
  btComPort: z
    .string()
    .regex(/^COM\d+$/i, 'BT_COM_PORT must be "COMn" (e.g. COM4)')
    .transform((s) => s.toUpperCase())
    .optional(),
});

export type AppConfig = z.infer<typeof configSchema>;

// ── Parse & validate ──────────────────────────────────────────────────────────

function loadConfig(): AppConfig {
  const raw = {
    apiUrl: process.env['API_URL'],
    socketUrl: process.env['SOCKET_URL'],
    localPort: process.env['LOCAL_PORT'],
    configEncryptionKey: process.env['CONFIG_ENCRYPTION_KEY'],
    logLevel: process.env['LOG_LEVEL'],
    logMaxSize: process.env['LOG_MAX_SIZE'],
    logMaxFiles: process.env['LOG_MAX_FILES'],
    printRetryAttempts: process.env['PRINT_RETRY_ATTEMPTS'],
    printTimeoutMs: process.env['PRINT_TIMEOUT_MS'],
    socketReconnectDelayMs: process.env['SOCKET_RECONNECT_DELAY_MS'],
    heartbeatIntervalMs: process.env['HEARTBEAT_INTERVAL_MS'],
    nodeEnv: process.env['NODE_ENV'],
    usbVidPid: process.env['USB_VID_PID'],
    btComPort: process.env['BT_COM_PORT'],
  };

  const result = configSchema.safeParse(raw);

  if (!result.success) {
    const issues = result.error.issues
      .map((i) => `  • ${i.path.join('.')}: ${i.message}`)
      .join('\n');

    // Use console here intentionally — logger is not yet initialized when config loads
    // eslint-disable-next-line no-console
    console.error(`[Config] Environment validation failed:\n${issues}`);
    process.exit(1);
  }

  return result.data;
}

// Singleton — parsed once at startup
export const config: AppConfig = loadConfig();

export { APP_VERSION, APP_NAME, SERVICE_NAME, SERVICE_DESCRIPTION } from './constants';
export * from './constants';

import path from 'path';
import { createLogger, format, transports, Logger } from 'winston';
import DailyRotateFile from 'winston-daily-rotate-file';

const { combine, timestamp, errors, json, colorize, printf, splat } = format;

// ── Resolve log directory ─────────────────────────────────────────────────────
// In production (Windows Service) process.cwd() may be System32.
// Always write logs beside the executable / project root.
const LOG_DIR = path.join(process.env.APP_ROOT ?? process.cwd(), 'logs');

const LOG_LEVEL = process.env.LOG_LEVEL ?? 'info';
const LOG_MAX_SIZE = process.env.LOG_MAX_SIZE ?? '20m';
const LOG_MAX_FILES = process.env.LOG_MAX_FILES ?? '14d';
const IS_DEV = process.env.NODE_ENV !== 'production';

// ── Console format (human-readable in dev) ────────────────────────────────────
const devConsoleFormat = combine(
  colorize({ all: true }),
  timestamp({ format: 'HH:mm:ss' }),
  errors({ stack: true }),
  splat(),
  printf(({ level, message, timestamp: ts, stack, ...meta }) => {
    const metaStr = Object.keys(meta).length ? ` ${JSON.stringify(meta)}` : '';
    return stack
      ? `${String(ts)} [${level}] ${String(message)}\n${String(stack)}${metaStr}`
      : `${String(ts)} [${level}] ${String(message)}${metaStr}`;
  }),
);

// ── File format (structured JSON in production) ───────────────────────────────
const fileFormat = combine(
  timestamp({ format: 'YYYY-MM-DD HH:mm:ss.SSS' }),
  errors({ stack: true }),
  splat(),
  json(),
);

// ── Shared daily-rotate transport factory ────────────────────────────────────
function makeDailyTransport(filename: string, level?: string): DailyRotateFile {
  return new DailyRotateFile({
    dirname: LOG_DIR,
    filename: `${filename}-%DATE%.log`,
    datePattern: 'YYYY-MM-DD',
    zippedArchive: true,
    maxSize: LOG_MAX_SIZE,
    maxFiles: LOG_MAX_FILES,
    level,
    format: fileFormat,
    handleExceptions: false,
    auditFile: path.join(LOG_DIR, `.${filename}-audit.json`),
  });
}

// ── Logger instance ───────────────────────────────────────────────────────────
const logger: Logger = createLogger({
  level: LOG_LEVEL,
  exitOnError: false,
  transports: [
    // All levels → combined log
    makeDailyTransport('combined'),
    // Errors only → separate error log
    makeDailyTransport('error', 'error'),
  ],
  exceptionHandlers: [makeDailyTransport('exceptions')],
  rejectionHandlers: [makeDailyTransport('rejections')],
});

// Add colored console transport in development
if (IS_DEV) {
  logger.add(
    new transports.Console({
      format: devConsoleFormat,
      handleExceptions: true,
    }),
  );
} else {
  // In production still write to console so Windows Service captures stdout
  logger.add(
    new transports.Console({
      format: fileFormat,
      handleExceptions: true,
      silent: false,
    }),
  );
}

// ── Typed child-logger factory ────────────────────────────────────────────────
// Usage: const log = createChildLogger('SocketClient')
export function createChildLogger(context: string): Logger {
  return logger.child({ context });
}

// ── Flush helper (use before process.exit) ───────────────────────────────────
export function flushLogs(): Promise<void> {
  return new Promise((resolve) => {
    let pending = 0;

    logger.transports.forEach((t) => {
      if (t instanceof DailyRotateFile) {
        pending++;
        t.on('finish', () => {
          pending--;
          if (pending === 0) resolve();
        });
        t.end();
      }
    });

    if (pending === 0) resolve();

    // Safety timeout — never block shutdown for more than 3 s
    setTimeout(resolve, 3000);
  });
}

export { logger };
export default logger;

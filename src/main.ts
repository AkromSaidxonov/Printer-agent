import 'dotenv/config';
import { flushLogs, createChildLogger } from './logger/logger';
import { APP_NAME, APP_VERSION } from './config';

const log = createChildLogger('Main');

// ── CLI command router ────────────────────────────────────────────────────────

async function runCli(command: string): Promise<void> {
  const { installService, uninstallService, startService, stopService } =
    await import('./windows-service/service-manager');

  switch (command) {
    case 'install':
      log.info('Installing Windows Service...');
      await installService();
      process.exit(0);
      break;

    case 'uninstall':
      log.info('Uninstalling Windows Service...');
      await uninstallService();
      process.exit(0);
      break;

    case 'start':
      log.info('Starting Windows Service...');
      await startService();
      process.exit(0);
      break;

    case 'stop':
      log.info('Stopping Windows Service...');
      await stopService();
      process.exit(0);
      break;

    case 'status': {
      const { getServiceStatus } = await import('./windows-service/service-manager');
      const status = await getServiceStatus();
      // eslint-disable-next-line no-console
      console.log(`Service status: ${status}`);
      process.exit(0);
      break;
    }

    case 'logs': {
      const fs = await import('fs');
      const path = await import('path');
      const { LOG_DIR } = await import('./config');
      const today = new Date().toISOString().slice(0, 10);
      const logFile = path.join(LOG_DIR, `combined-${today}.log`);
      if (fs.existsSync(logFile)) {
        const lines = fs.readFileSync(logFile, 'utf8').split('\n').slice(-100);
        // eslint-disable-next-line no-console
        console.log(lines.join('\n'));
      } else {
        // eslint-disable-next-line no-console
        console.log('No log file found for today.');
      }
      process.exit(0);
      break;
    }

    case 'test': {
      log.info('Running test print...');
      const { PrinterDetectionService } = await import('./services/printer-detection.service');
      const { ConfigStoreService } = await import('./services/config-store.service');
      const { PrinterService } = await import('./printer/printer.service');
      const detection = new PrinterDetectionService();
      const configStore = new ConfigStoreService();
      const printerService = new PrinterService(detection, configStore);
      const result = await printerService.printTestReceipt();
      if (result.success) {
        // eslint-disable-next-line no-console
        console.log('Test print successful');
      } else {
        // eslint-disable-next-line no-console
        console.error(`Test print failed: ${result.errorCode} — ${result.errorMessage}`);
        process.exit(1);
      }
      process.exit(0);
      break;
    }

    default:
      // eslint-disable-next-line no-console
      console.error(`Unknown command: ${command}`);
      printUsage();
      process.exit(1);
  }
}

function printUsage(): void {
  // eslint-disable-next-line no-console
  console.log(`
${APP_NAME} v${APP_VERSION}

Usage:
  printer-agent install      Install as Windows Service
  printer-agent uninstall    Remove Windows Service
  printer-agent start        Start the Windows Service
  printer-agent stop         Stop the Windows Service
  printer-agent status       Show service status
  printer-agent logs         Tail today's log file
  printer-agent test         Send a test receipt to the printer
  `);
}

// ── Application bootstrap ─────────────────────────────────────────────────────

async function bootstrap(): Promise<void> {
  log.info(`Starting ${APP_NAME} v${APP_VERSION}`);

  // ── Build dependency graph ────────────────────────────────────────────────
  const { ConfigStoreService } = await import('./services/config-store.service');
  const { DeviceService } = await import('./services/device.service');
  const { ActivationService } = await import('./services/activation.service');
  const { PrinterDetectionService } = await import('./services/printer-detection.service');
  const { UpdateService } = await import('./services/update.service');
  const { PrinterService } = await import('./printer/printer.service');
  const { PrintQueue } = await import('./queue/print.queue');
  const { SocketClient } = await import('./socket/socket.client');
  const { SocketHandlers } = await import('./socket/socket.handlers');
  const { ApiServer } = await import('./api/server');

  const configStore = new ConfigStoreService();
  const deviceService = new DeviceService();
  const printerDetection = new PrinterDetectionService();
  const activationService = new ActivationService(configStore, deviceService, printerDetection);
  const updateService = new UpdateService();
  const printerService = new PrinterService(printerDetection, configStore);
  const printQueue = new PrintQueue(printerService);
  const socketClient = new SocketClient(activationService, configStore, deviceService);
  const socketHandlers = new SocketHandlers(socketClient, printQueue, updateService, configStore, printerService);
  const apiServer = new ApiServer({
    activationService,
    configStore,
    deviceService,
    printerDetection,
    printerService,
    socketClient,
    socketHandlers,
    printQueue,
  });

  // ── Clean stale update files from previous runs ───────────────────────────
  updateService.cleanOldInstallers();

  // ── Collect device info (runs once, cached) ───────────────────────────────
  const deviceId = deviceService.getDeviceId();
  log.info('Device identity established', { deviceId });
  await deviceService.getSystemInfo();

  // ── Start local API server ────────────────────────────────────────────────
  await apiServer.start();

  // ── Connect to backend if already activated ───────────────────────────────
  if (activationService.isActivated()) {
    log.info('Agent is activated — connecting to backend socket');
    socketHandlers.register();
    await socketClient.connect();
  } else {
    log.info(
      `Agent is NOT activated — open http://127.0.0.1:${process.env['LOCAL_PORT'] ?? 4455} to activate`,
    );
  }

  // ── Poll for activation (when agent starts before user enters code) ───────
  // Once activated the socket connects automatically.
  const activationPoll = setInterval(async () => {
    if (activationService.isActivated() && !socketClient.isConnected()) {
      clearInterval(activationPoll);
      log.info('Activation detected — connecting socket...');
      socketHandlers.register();
      await socketClient.connect();
    }
  }, 5_000);

  // ── Socket connectivity logging ───────────────────────────────────────────
  socketClient.on('connected', () => {
    log.info('Socket connection established — agent is fully online');
  });

  socketClient.on('disconnected', (reason: string) => {
    log.warn('Socket disconnected', { reason });
  });

  socketClient.on('reconnecting', (attempt: number) => {
    log.info('Socket reconnecting...', { attempt });
  });

  // ── Graceful shutdown ─────────────────────────────────────────────────────
  async function shutdown(signal: string): Promise<void> {
    log.info(`Received ${signal} — shutting down gracefully`);

    clearInterval(activationPoll);

    try {
      await printQueue.waitForIdle();
    } catch {
      // best effort
    }

    socketClient.disconnect();
    await apiServer.stop();
    await flushLogs();

    log.info('Shutdown complete');
    process.exit(0);
  }

  process.on('SIGTERM', () => { void shutdown('SIGTERM'); });
  process.on('SIGINT',  () => { void shutdown('SIGINT'); });

  process.on('uncaughtException', (err) => {
    log.error('Uncaught exception', { error: err.message, stack: err.stack });
    void flushLogs().then(() => process.exit(1));
  });

  process.on('unhandledRejection', (reason) => {
    log.error('Unhandled promise rejection', { reason: String(reason) });
  });

  log.info(`${APP_NAME} is running`);
}

// ── Entry point ───────────────────────────────────────────────────────────────

const [, , command] = process.argv;

if (command && command !== 'run') {
  runCli(command).catch((err: unknown) => {
    log.error('CLI command failed', { error: String(err) });
    void flushLogs().then(() => process.exit(1));
  });
} else {
  bootstrap().catch((err: unknown) => {
    log.error('Bootstrap failed', { error: String(err) });
    void flushLogs().then(() => process.exit(1));
  });
}

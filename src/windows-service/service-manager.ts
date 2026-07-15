import path from 'path';
import { Service, ServiceConfig } from 'node-windows';
import { createChildLogger } from '../logger/logger';
import { SERVICE_NAME, SERVICE_DESCRIPTION, APP_NAME } from '../config';

const log = createChildLogger('ServiceManager');

function buildServiceConfig(): ServiceConfig {
  // In production the compiled entry point sits at dist/main.js
  // relative to this file after tsc output.
  const scriptPath = path.resolve(__dirname, '..', 'main.js');

  return {
    name: SERVICE_NAME,
    description: SERVICE_DESCRIPTION,
    script: scriptPath,
    nodeOptions: ['--max-old-space-size=256'],
    env: [
      { name: 'NODE_ENV', value: 'production' },
    ],
    wait: 2,
    grow: 0.5,
    maxRetries: 5,
    maxRestarts: 10,
    abortOnError: false,
  } as ServiceConfig;
}

function createService(): Service {
  const svc = new Service(buildServiceConfig());
  return svc;
}

export async function installService(): Promise<void> {
  return new Promise((resolve, reject) => {
    const svc = createService();

    svc.on('install', () => {
      log.info(`${APP_NAME} Windows Service installed successfully`);
      log.info('Starting service...');
      svc.start();
    });

    svc.on('start', () => {
      log.info(`${APP_NAME} Windows Service started`);
      resolve();
    });

    svc.on('alreadyinstalled', () => {
      log.warn('Service is already installed');
      resolve();
    });

    svc.on('invalidinstallation', () => {
      const err = new Error('Invalid installation — check that the script path exists');
      log.error(err.message);
      reject(err);
    });

    svc.on('error', (err: Error) => {
      log.error('Service install error', { error: String(err) });
      reject(err);
    });

    log.info(`Installing Windows Service: ${SERVICE_NAME}`);
    svc.install();
  });
}

export async function uninstallService(): Promise<void> {
  return new Promise((resolve, reject) => {
    const svc = createService();

    svc.on('uninstall', () => {
      log.info(`${APP_NAME} Windows Service uninstalled successfully`);
      resolve();
    });

    svc.on('error', (err: Error) => {
      log.error('Service uninstall error', { error: String(err) });
      reject(err);
    });

    log.info(`Uninstalling Windows Service: ${SERVICE_NAME}`);
    svc.uninstall();
  });
}

export async function startService(): Promise<void> {
  return new Promise((resolve, reject) => {
    const svc = createService();

    svc.on('start', () => {
      log.info(`${APP_NAME} Windows Service started`);
      resolve();
    });

    svc.on('error', (err: Error) => {
      log.error('Service start error', { error: String(err) });
      reject(err);
    });

    svc.start();
  });
}

export async function stopService(): Promise<void> {
  return new Promise((resolve, reject) => {
    const svc = createService();

    svc.on('stop', () => {
      log.info(`${APP_NAME} Windows Service stopped`);
      resolve();
    });

    svc.on('error', (err: Error) => {
      log.error('Service stop error', { error: String(err) });
      reject(err);
    });

    svc.stop();
  });
}

export function getServiceStatus(): Promise<'running' | 'stopped' | 'not_installed'> {
  return new Promise((resolve) => {
    const svc = createService();

    // node-windows exposes exists as a sync property after construction
    if (!(svc as unknown as Record<string, unknown>)['exists']) {
      resolve('not_installed');
      return;
    }

    // Attempt to check via the service object
    const exists = Boolean((svc as unknown as Record<string, unknown>)['exists']);
    if (!exists) {
      resolve('not_installed');
      return;
    }

    resolve('stopped');
  });
}

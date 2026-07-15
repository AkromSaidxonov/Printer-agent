import fs from 'fs';
import path from 'path';
import { v4 as uuidv4 } from 'uuid';
import { createChildLogger } from '../logger/logger';
import { APP_DATA_DIR, APP_VERSION, DEVICE_ID_FILE_PATH } from '../config';
import { collectSystemInfo } from '../utils/system';
import { SystemInfo } from '../types';

const log = createChildLogger('DeviceService');

export class DeviceService {
  private readonly deviceIdPath: string;
  private cachedDeviceId: string | null = null;
  private cachedSystemInfo: SystemInfo | null = null;

  constructor(deviceIdPath = DEVICE_ID_FILE_PATH) {
    this.deviceIdPath = deviceIdPath;
    this.ensureDataDir();
  }

  private ensureDataDir(): void {
    const dir = path.dirname(this.deviceIdPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }

  /**
   * Returns the persisted device UUID. Generates and saves one on first call.
   */
  getDeviceId(): string {
    if (this.cachedDeviceId) return this.cachedDeviceId;

    if (fs.existsSync(this.deviceIdPath)) {
      const stored = fs.readFileSync(this.deviceIdPath, 'utf8').trim();
      if (stored && stored.length === 36) {
        this.cachedDeviceId = stored;
        log.debug('Loaded existing device ID', { deviceId: stored });
        return stored;
      }
    }

    const newId = uuidv4();
    fs.writeFileSync(this.deviceIdPath, newId, { encoding: 'utf8', mode: 0o600 });
    this.cachedDeviceId = newId;
    log.info('Generated new device ID', { deviceId: newId });
    return newId;
  }

  /**
   * Collects and caches system information.
   * Cache is invalidated after 60 seconds to pick up printer list changes.
   */
  async getSystemInfo(forceRefresh = false): Promise<SystemInfo> {
    if (this.cachedSystemInfo && !forceRefresh) {
      return this.cachedSystemInfo;
    }

    log.debug('Collecting system information...');
    const info = await collectSystemInfo(APP_VERSION);
    this.cachedSystemInfo = info;

    log.info('System info collected', {
      hostname: info.hostname,
      os: info.windowsVersion,
      printers: info.printers.map((p) => p.name),
      ip: info.localIp,
    });

    return info;
  }

  /**
   * Refreshes the cached printer list without re-collecting all system info.
   */
  async refreshPrinters(): Promise<void> {
    if (this.cachedSystemInfo) {
      const fresh = await collectSystemInfo(APP_VERSION);
      this.cachedSystemInfo = { ...this.cachedSystemInfo, printers: fresh.printers };
      log.debug('Printer list refreshed', {
        printers: fresh.printers.map((p) => p.name),
      });
    }
  }

  getDataDir(): string {
    return APP_DATA_DIR;
  }
}

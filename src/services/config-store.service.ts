import fs from 'fs';
import path from 'path';
import { createChildLogger } from '../logger/logger';
import { encrypt, decrypt } from '../utils/crypto';
import { config, APP_DATA_DIR, CONFIG_FILE_PATH } from '../config';
import { DeviceConfig } from '../types';

const log = createChildLogger('ConfigStore');

export class ConfigStoreService {
  private readonly filePath: string;
  private readonly encryptionKey: string;
  private cache: DeviceConfig | null = null;

  constructor(filePath = CONFIG_FILE_PATH, encryptionKey = config.configEncryptionKey) {
    this.filePath = filePath;
    this.encryptionKey = encryptionKey;
    this.ensureDirectory();
  }

  private ensureDirectory(): void {
    const dir = path.dirname(this.filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
      log.info('Created app data directory', { dir });
    }
  }

  isActivated(): boolean {
    const cfg = this.load();
    return cfg !== null && Boolean(cfg.token) && Boolean(cfg.deviceId);
  }

  load(): DeviceConfig | null {
    if (this.cache) return this.cache;

    if (!fs.existsSync(this.filePath)) {
      return null;
    }

    try {
      const encrypted = fs.readFileSync(this.filePath, 'utf8').trim();
      if (!encrypted) return null;

      const json = decrypt(encrypted, this.encryptionKey);
      const parsed = JSON.parse(json) as DeviceConfig;
      this.cache = parsed;
      return parsed;
    } catch (err) {
      log.error('Failed to read config file — may be corrupted', { error: String(err) });
      return null;
    }
  }

  save(data: DeviceConfig): void {
    try {
      const json = JSON.stringify(data);
      const encrypted = encrypt(json, this.encryptionKey);
      fs.writeFileSync(this.filePath, encrypted, { encoding: 'utf8', mode: 0o600 });
      this.cache = data;
      log.debug('Config saved successfully');
    } catch (err) {
      log.error('Failed to write config file', { error: String(err) });
      throw new Error(`Config write failed: ${String(err)}`);
    }
  }

  update(partial: Partial<DeviceConfig>): void {
    const existing = this.load();
    if (!existing) {
      throw new Error('Cannot update config: no existing config found');
    }
    this.save({ ...existing, ...partial });
  }

  delete(): void {
    this.cache = null;
    if (fs.existsSync(this.filePath)) {
      fs.unlinkSync(this.filePath);
      log.info('Config file deleted');
    }
  }

  getToken(): string | null {
    return this.load()?.token ?? null;
  }

  getDataDir(): string {
    return APP_DATA_DIR;
  }
}

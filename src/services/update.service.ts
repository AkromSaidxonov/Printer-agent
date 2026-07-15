import fs from 'fs';
import path from 'path';
import { exec } from 'child_process';
import { promisify } from 'util';
import axios from 'axios';
import { createChildLogger } from '../logger/logger';
import { verifyFileChecksum } from '../utils/crypto';
import { UPDATE_DOWNLOAD_DIR, UPDATE_INSTALLER_NAME, APP_VERSION } from '../config';
import { UpdateEventPayload } from '../types';

const execAsync = promisify(exec);
const log = createChildLogger('UpdateService');

export class UpdateService {
  private isUpdating = false;

  /**
   * Entry point called when the backend emits `printer:update`.
   * Downloads, verifies, and launches the installer, then exits the service.
   */
  async handleUpdateEvent(payload: UpdateEventPayload): Promise<void> {
    if (this.isUpdating) {
      log.warn('Update already in progress, ignoring duplicate event');
      return;
    }

    log.info('Update event received', {
      version: payload.version,
      mandatory: payload.mandatory,
      currentVersion: APP_VERSION,
    });

    if (payload.version === APP_VERSION) {
      log.info('Already on the latest version, skipping update');
      return;
    }

    this.isUpdating = true;

    try {
      const installerPath = await this.download(payload.downloadUrl, payload.version);
      await this.verify(installerPath, payload.checksum, payload.checksumAlgorithm);
      await this.install(installerPath);
    } catch (err) {
      this.isUpdating = false;
      log.error('Update failed', { error: String(err) });
      throw err;
    }
  }

  private async download(url: string, version: string): Promise<string> {
    if (!fs.existsSync(UPDATE_DOWNLOAD_DIR)) {
      fs.mkdirSync(UPDATE_DOWNLOAD_DIR, { recursive: true });
    }

    const dest = path.join(UPDATE_DOWNLOAD_DIR, `PrinterAgent-${version}-Setup.exe`);
    log.info('Downloading update', { url, dest });

    const response = await axios.get<Buffer>(url, {
      responseType: 'arraybuffer',
      timeout: 300_000, // 5 minutes for large installers
      onDownloadProgress: (ev) => {
        if (ev.total) {
          const pct = Math.round((ev.loaded / ev.total) * 100);
          log.debug('Download progress', { pct });
        }
      },
    });

    fs.writeFileSync(dest, Buffer.from(response.data));
    log.info('Download complete', { dest, bytes: response.data.byteLength });
    return dest;
  }

  private async verify(
    filePath: string,
    expectedChecksum: string,
    algorithm: 'sha256' | 'sha512',
  ): Promise<void> {
    log.info('Verifying installer checksum', { algorithm });
    const buffer = fs.readFileSync(filePath);
    const isValid = verifyFileChecksum(buffer, expectedChecksum, algorithm);

    if (!isValid) {
      fs.unlinkSync(filePath);
      throw new Error('Installer checksum verification failed — file deleted');
    }

    log.info('Checksum verified successfully');
  }

  private async install(installerPath: string): Promise<void> {
    log.info('Launching installer — service will restart automatically', { installerPath });

    // /S = silent install, /RESTARTSERVICE = post-install service restart (custom NSIS flag)
    const cmd = `"${installerPath}" /S /RESTARTSERVICE`;

    // Detach the installer so it survives this process exiting
    const child = exec(cmd);
    child.unref();

    log.info('Installer launched, shutting down for update...');

    // Give the logger time to flush before exiting
    await new Promise((r) => setTimeout(r, 2000));
    process.exit(0);
  }

  /**
   * Cleans up any leftover installer files from a previous update attempt.
   */
  cleanOldInstallers(): void {
    if (!fs.existsSync(UPDATE_DOWNLOAD_DIR)) return;

    const files = fs.readdirSync(UPDATE_DOWNLOAD_DIR);
    for (const file of files) {
      if (file.endsWith('.exe')) {
        try {
          fs.unlinkSync(path.join(UPDATE_DOWNLOAD_DIR, file));
          log.debug('Cleaned old installer', { file });
        } catch {
          // Non-fatal — installer may still be running
        }
      }
    }
  }
}

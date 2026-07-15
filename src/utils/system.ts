import os from 'os';
import { execSync } from 'child_process';
import si from 'systeminformation';
import { createChildLogger } from '../logger/logger';
import { getNetworkDetails } from './network';
import { PrinterInfo, PrinterStatus, SystemInfo } from '../types';

const log = createChildLogger('SystemUtils');

/**
 * Returns the Windows OS display version (e.g. "Windows 11 Pro 22H2").
 * Falls back to os.release() on failure.
 */
function getWindowsVersion(): string {
  try {
    const caption = execSync(
      'wmic os get Caption /value',
      { encoding: 'utf8', timeout: 5000 },
    )
      .split('\n')
      .find((l) => l.startsWith('Caption='));

    if (caption) {
      return caption.replace('Caption=', '').trim();
    }
  } catch {
    // wmic may not be available on newer Windows builds — fall through
  }

  try {
    const ver = execSync('ver', { encoding: 'utf8', timeout: 3000 });
    return ver.trim();
  } catch {
    return os.release();
  }
}

/**
 * Returns the current Windows username.
 * Uses COMPUTERNAME + USERNAME env vars as primary source.
 */
function getWindowsUsername(): string {
  return process.env['USERNAME'] ?? os.userInfo().username ?? 'unknown';
}

/**
 * Enumerates all installed Windows printers via `wmic` and `systeminformation`.
 * Returns an empty array when running outside Windows or when wmic is unavailable.
 */
export async function detectInstalledPrinters(): Promise<PrinterInfo[]> {
  try {
    const siPrinters = await si.printer();

    return siPrinters.map((p) => {
      let status: PrinterStatus = PrinterStatus.UNKNOWN;

      const statusStr = (p.status ?? '').toString().toLowerCase();
      if (statusStr.includes('ready') || statusStr === '3' || statusStr === 'idle') {
        status = PrinterStatus.READY;
      } else if (statusStr.includes('offline') || statusStr === '4') {
        status = PrinterStatus.OFFLINE;
      } else if (statusStr.includes('paper') || statusStr === '5') {
        status = PrinterStatus.PAPER_OUT;
      } else if (statusStr.includes('error') || statusStr === '6') {
        status = PrinterStatus.ERROR;
      }

      const portName = (p as unknown as Record<string, unknown>)['portName'] as string | undefined;
      const driverName = (p as unknown as Record<string, unknown>)['driverName'] as string | undefined;

      const isNetwork =
        typeof portName === 'string' &&
        (portName.startsWith('IP_') ||
          portName.startsWith('LPT') ||
          portName.includes(':'));

      const isShared = Boolean(
        (p as unknown as Record<string, unknown>)['shared'],
      );

      return {
        name: p.name ?? 'Unknown Printer',
        isDefault: Boolean(p.default),
        status,
        portName: portName ?? undefined,
        driverName: driverName ?? undefined,
        isNetwork,
        isShared,
      } satisfies PrinterInfo;
    });
  } catch (err) {
    log.warn('Failed to detect printers via systeminformation', { error: String(err) });
    return [];
  }
}

/**
 * Collects all system metadata needed for device registration.
 */
export async function collectSystemInfo(appVersion: string): Promise<SystemInfo> {
  const { localIp, macAddress } = getNetworkDetails();
  const printers = await detectInstalledPrinters();

  return {
    hostname: os.hostname(),
    windowsUsername: getWindowsUsername(),
    windowsVersion: getWindowsVersion(),
    nodeVersion: process.version,
    appVersion,
    macAddress,
    localIp,
    printers,
  };
}

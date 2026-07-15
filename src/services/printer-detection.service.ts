import { createChildLogger } from '../logger/logger';
import { detectInstalledPrinters } from '../utils/system';
import { PrinterInfo, PrinterStatus } from '../types';

const log = createChildLogger('PrinterDetection');

const THERMAL_DRIVER_KEYWORDS = [
  'xprinter',
  'xp-',
  'thermal',
  'receipt',
  'esc/pos',
  'pos-',
  'pos58',
  'pos80',
  'bixolon',
  'epson tm',
  'star tsp',
  'citizen ct',
];

export class PrinterDetectionService {
  private printerList: PrinterInfo[] = [];
  private lastRefreshAt = 0;
  private readonly cacheTtlMs = 30_000;

  /**
   * Returns cached printer list, refreshing if the cache is stale.
   */
  async getPrinters(forceRefresh = false): Promise<PrinterInfo[]> {
    const now = Date.now();
    if (!forceRefresh && now - this.lastRefreshAt < this.cacheTtlMs) {
      return this.printerList;
    }

    this.printerList = await detectInstalledPrinters();
    this.lastRefreshAt = now;

    log.info('Printer list refreshed', {
      count: this.printerList.length,
      names: this.printerList.map((p) => p.name),
    });

    return this.printerList;
  }

  /**
   * Returns the default printer, or the first available printer if no default is set.
   */
  async getDefaultPrinter(): Promise<PrinterInfo | null> {
    const printers = await this.getPrinters();
    if (printers.length === 0) return null;

    const defaultPrinter = printers.find((p) => p.isDefault) ?? printers[0];
    return defaultPrinter ?? null;
  }

  /**
   * Looks up a printer by name (case-insensitive).
   */
  async findPrinterByName(name: string): Promise<PrinterInfo | null> {
    const printers = await this.getPrinters();
    const lower = name.toLowerCase();
    return printers.find((p) => p.name.toLowerCase() === lower) ?? null;
  }

  /**
   * Returns printers that are likely thermal / ESC-POS devices
   * based on driver name or printer name heuristics.
   */
  async getThermalPrinters(): Promise<PrinterInfo[]> {
    const printers = await this.getPrinters();
    return printers.filter((p) => {
      const haystack = `${p.name} ${p.driverName ?? ''}`.toLowerCase();
      return THERMAL_DRIVER_KEYWORDS.some((kw) => haystack.includes(kw));
    });
  }

  /**
   * Checks whether a named printer is currently online/ready.
   */
  async isPrinterReady(printerName: string): Promise<boolean> {
    const printer = await this.findPrinterByName(printerName);
    if (!printer) return false;
    return printer.status === PrinterStatus.READY || printer.status === PrinterStatus.UNKNOWN;
  }

  /**
   * Resolves the best printer name for a given job:
   * 1. If `requestedName` matches an installed printer → use it.
   * 2. If the system has exactly one printer → use it.
   * 3. If there's exactly one thermal printer → use it.
   * 4. Otherwise returns null (operator must configure).
   */
  async resolvePrinter(requestedName?: string): Promise<string | null> {
    const printers = await this.getPrinters(true);

    if (printers.length === 0) {
      log.warn('No printers installed on this machine');
      return null;
    }

    if (requestedName) {
      const match = await this.findPrinterByName(requestedName);
      if (match) return match.name;
      log.warn('Requested printer not found, falling back', { requestedName });
    }

    if (printers.length === 1) {
      return printers[0]!.name;
    }

    const thermals = await this.getThermalPrinters();
    if (thermals.length === 1) {
      log.info('Auto-selected single thermal printer', { name: thermals[0]!.name });
      return thermals[0]!.name;
    }

    const defaultPrinter = printers.find((p) => p.isDefault);
    if (defaultPrinter) {
      log.info('Using system default printer', { name: defaultPrinter.name });
      return defaultPrinter.name;
    }

    log.warn('Multiple printers found, could not auto-select', {
      printers: printers.map((p) => p.name),
    });
    return null;
  }
}

import { createChildLogger } from '../logger/logger';
import { PrinterDetectionService } from '../services/printer-detection.service';
import { ConfigStoreService } from '../services/config-store.service';
import { ReceiptBuilder } from './receipt.builder';
import { printRawToWindowsPrinter } from '../utils/windows-print';
import { printViaUsbDirect, isUsbDirectAvailable } from '../utils/usb-direct-print';
import { printRawViaUsbSys } from '../utils/usbsys-print';
import { printViaComPort } from '../utils/com-print';
import { downloadFile, printFileViaWindows } from '../utils/file-print';
import {
  PrintJob,
  RawJob,
  FileJob,
  RepairOrderJob,
  PrintResult,
  PrintErrorCode,
  ReceiptType,
  PrinterStatus,
  PaymentMethod,
} from '../types';
import { config } from '../config';

const log = createChildLogger('PrinterService');

export class PrinterService {
  constructor(
    private readonly printerDetection: PrinterDetectionService,
    private readonly configStore: ConfigStoreService,
  ) {}

  /**
   * Executes a single print job. Returns a structured result — never throws.
   *
   * Print path priority:
   *   1. USB direct via libusb (when USB_VID_PID is set and WinUSB is active)
   *   2. Windows Spooler fallback
   */
  async print(job: PrintJob): Promise<PrintResult> {
    const copies = Math.max(1, Math.min(job.copies, 5));
    return this.executeHardwareRouted(job.id, copies, () => this.buildPosBuffer(job));
  }

  /**
   * Prints a repair-shop order ("talon") — a distinct domain from the POS
   * sale receipt above. Reuses the same USB → Bluetooth → Spooler routing.
   */
  async printRepairOrder(job: RepairOrderJob): Promise<PrintResult> {
    const copies = Math.max(1, Math.min(job.copies ?? 1, 5));
    return this.executeHardwareRouted(job.id, copies, () => this.buildRepairBuffer(job));
  }

  private async buildPosBuffer(job: PrintJob): Promise<Buffer> {
    const builder = new ReceiptBuilder();
    await builder.build(job.receiptData, job.receiptType as ReceiptType);
    return builder.getBuffer();
  }

  private async buildRepairBuffer(job: RepairOrderJob): Promise<Buffer> {
    const builder = new ReceiptBuilder();
    await builder.buildRepairTalon(job);
    return builder.getBuffer();
  }

  /**
   * Direct hardware path — tries USB first, falls back to Bluetooth COM port,
   * then Windows Spooler. Bypasses Seagull language monitor / Dynamic Print
   * Monitor entirely when USB/BT is configured. Shared by every job domain
   * (POS receipts, repair talons, ...) so the fallback chain never diverges.
   */
  private async executeHardwareRouted(
    jobId: string,
    copies: number,
    buildBuffer: () => Promise<Buffer>,
  ): Promise<PrintResult> {
    const base = { jobId, attempts: 1 };

    if (config.usbVidPid || config.btComPort) {
      const [vidHex, pidHex] = (config.usbVidPid ?? ':').split(':');
      const usbReady = config.usbVidPid ? isUsbDirectAvailable(vidHex, pidHex) : false;

      if (usbReady) {
        try {
          await this.executeUsbSysPrint(vidHex, pidHex, jobId, copies, buildBuffer);
          log.info('Print job completed via USB/WinUSB', { jobId, usb: config.usbVidPid, copies });
          return { ...base, success: true, printedAt: new Date().toISOString() };
        } catch (err) {
          const { code, message } = this.classifyError(err);
          log.error('USB print failed', { jobId, errorCode: code, errorMessage: message });
          if (!config.btComPort) return { ...base, success: false, errorCode: code, errorMessage: message };
          log.warn('USB failed — falling back to Bluetooth COM port', { port: config.btComPort });
        }
      }

      if (config.btComPort) {
        try {
          await this.executeComPortPrint(config.btComPort, jobId, copies, buildBuffer);
          log.info('Print job completed via Bluetooth COM port', { jobId, port: config.btComPort, copies });
          return { ...base, success: true, printedAt: new Date().toISOString() };
        } catch (err) {
          const { code, message } = this.classifyError(err);
          log.error('Bluetooth COM print failed', { jobId, port: config.btComPort, errorCode: code, errorMessage: message });
          return { ...base, success: false, errorCode: code, errorMessage: message };
        }
      }

      return {
        ...base,
        success: false,
        errorCode: PrintErrorCode.NO_PRINTER,
        errorMessage: usbReady ? 'USB and COM print both failed' : 'USB device not found and no BT_COM_PORT configured',
      };
    }

    // Windows Spooler path
    const printerName = await this.resolvePrinterName(jobId);
    if (!printerName) {
      return {
        ...base,
        success: false,
        errorCode: PrintErrorCode.NO_PRINTER,
        errorMessage: 'No printer available for this job',
      };
    }

    const readyErr = await this.checkPrinterReady(printerName);
    if (readyErr) return { ...base, ...readyErr } as PrintResult;

    try {
      await this.executePrint(printerName, jobId, copies, buildBuffer);

      log.info('Print job completed', { jobId, printer: printerName, copies });

      return { ...base, success: true, printedAt: new Date().toISOString() };
    } catch (err) {
      const { code, message } = this.classifyError(err);

      log.error('Print job failed', {
        jobId,
        printer: printerName,
        errorCode: code,
        errorMessage: message,
      });

      return { ...base, success: false, errorCode: code, errorMessage: message };
    }
  }

  private async executeUsbSysPrint(
    vidHex: string,
    pidHex: string,
    jobId: string,
    copies: number,
    buildBuffer: () => Promise<Buffer>,
  ): Promise<void> {
    // After Zadig: WinUSB active → use libusb (direct bulk-OUT).
    // Before Zadig: usbprint.sys active → use usbsys PowerShell path.
    const useWinUsb = isUsbDirectAvailable(vidHex, pidHex);
    const via = useWinUsb ? 'WinUSB/libusb' : 'usbprint.sys';

    for (let copy = 1; copy <= copies; copy++) {
      log.debug('USB print copy', { jobId, copy, total: copies, via });
      const buffer = await buildBuffer();
      log.debug('ESC/POS buffer ready', { jobId, bytes: buffer.length, via });

      if (useWinUsb) {
        await printViaUsbDirect(vidHex, pidHex, buffer, config.printTimeoutMs);
      } else {
        await printRawViaUsbSys(vidHex, pidHex, buffer, config.printTimeoutMs);
      }
    }
  }

  private async executeComPortPrint(
    comPort: string,
    jobId: string,
    copies: number,
    buildBuffer: () => Promise<Buffer>,
  ): Promise<void> {
    for (let copy = 1; copy <= copies; copy++) {
      log.debug('COM port print copy', { jobId, copy, total: copies, port: comPort });
      const buffer = await buildBuffer();
      await printViaComPort(comPort, buffer, config.printTimeoutMs);
    }
  }

  private async executePrint(
    printerName: string,
    jobId: string,
    copies: number,
    buildBuffer: () => Promise<Buffer>,
  ): Promise<void> {
    for (let copy = 1; copy <= copies; copy++) {
      log.debug('Printing copy', { jobId, copy, total: copies });

      const buffer = await buildBuffer();

      log.debug('ESC/POS buffer ready', { jobId, bytes: buffer.length, printer: printerName });

      await printRawToWindowsPrinter(printerName, buffer, config.printTimeoutMs);
    }
  }

  private async resolvePrinterName(jobId: string): Promise<string | null> {
    const storedName = this.configStore.load()?.printerName;
    const name = await this.printerDetection.resolvePrinter(storedName);
    if (!name) log.warn('Could not resolve a printer for job', { jobId });
    return name;
  }

  private async checkPrinterReady(
    printerName: string,
  ): Promise<Partial<PrintResult> | null> {
    const info = await this.printerDetection.findPrinterByName(printerName);

    if (!info) {
      return {
        success: false,
        errorCode: PrintErrorCode.NO_PRINTER,
        errorMessage: `Printer "${printerName}" not found`,
      };
    }
    if (info.status === PrinterStatus.OFFLINE) {
      return {
        success: false,
        errorCode: PrintErrorCode.PRINTER_OFFLINE,
        errorMessage: `Printer "${printerName}" is offline`,
      };
    }
    if (info.status === PrinterStatus.PAPER_OUT) {
      return {
        success: false,
        errorCode: PrintErrorCode.PAPER_OUT,
        errorMessage: `Printer "${printerName}" is out of paper`,
      };
    }
    if (info.status === PrinterStatus.ERROR) {
      return {
        success: false,
        errorCode: PrintErrorCode.UNKNOWN,
        errorMessage: `Printer "${printerName}" is in an error state`,
      };
    }
    return null;
  }

  private classifyError(err: unknown): { code: PrintErrorCode; message: string } {
    const msg = err instanceof Error ? err.message : String(err);
    const lower = msg.toLowerCase();

    if (lower.includes('paper') || lower.includes('out of'))     return { code: PrintErrorCode.PAPER_OUT,         message: msg };
    if (lower.includes('offline') || lower.includes('not conn')) return { code: PrintErrorCode.PRINTER_OFFLINE,   message: msg };
    if (lower.includes('usb') || lower.includes('device not'))   return { code: PrintErrorCode.USB_DISCONNECTED,  message: msg };
    if (lower.includes('econnrefused') || lower.includes('etimedout') || lower.includes('network')) {
      return { code: PrintErrorCode.LAN_DISCONNECTED, message: msg };
    }
    if (lower.includes('timeout'))                               return { code: PrintErrorCode.TIMEOUT,           message: msg };
    if (lower.includes('openprinter') || lower.includes('win32error')) {
      return { code: PrintErrorCode.PRINTER_OFFLINE, message: msg };
    }

    return { code: PrintErrorCode.UNKNOWN, message: msg };
  }

  async printTestReceipt(printerName?: string): Promise<PrintResult> {
    const resolvedName = config.usbVidPid
      ? 'usb-direct'
      : config.btComPort
        ? config.btComPort
        : (printerName ?? await this.printerDetection.resolvePrinter());

    if (!resolvedName) {
      return {
        jobId: 'test',
        success: false,
        errorCode: PrintErrorCode.NO_PRINTER,
        errorMessage: 'No printer available',
        attempts: 1,
      };
    }

    const testJob: PrintJob = {
      id: `test-${Date.now()}`,
      branchId: 'test',
      printerId: 'test',
      receiptType: ReceiptType.TEST,
      copies: 1,
      priority: 10,
      createdAt: new Date().toISOString(),
      receiptData: {
        companyName: 'TEST CHEK',
        address: "Toshkent sh., Chilonzor t.",
        phone: '+998 90 000 00 00',
        website: 'www.company.uz',
        orderNumber: 'TEST-001',
        cashierName: 'Tizim',
        createdAt: new Date().toLocaleString('uz-UZ'),
        items: [
          { name: 'Burger', quantity: 2, unitPrice: 25000, totalPrice: 50000 },
          { name: 'Cola',   quantity: 1, unitPrice: 12000, totalPrice: 12000 },
        ],
        totals: { subtotal: 62000, discount: 0, vat: 0, total: 62000, paid: 70000, change: 8000 },
        paymentMethod: PaymentMethod.CASH,
        footerMessage: "Bu test cheki. Printer ishlayapti!",
        openCashDrawer: false,
      },
    };

    return this.print(testJob);
  }

  /**
   * Prints raw bytes directly to the hardware printer (USB or Bluetooth).
   * Use for TSPL labels, pre-built ESC/POS, or any raw printer language.
   * `job.data` must be base64-encoded bytes.
   */
  async printRaw(job: RawJob): Promise<PrintResult> {
    const base = { jobId: job.id, attempts: 1 };
    const copies = Math.max(1, Math.min(job.copies ?? 1, 10));

    let buffer: Buffer;
    try {
      buffer = Buffer.from(job.data, 'base64');
    } catch {
      return { ...base, success: false, errorCode: PrintErrorCode.INVALID_DATA, errorMessage: 'Invalid base64 data' };
    }

    try {
      for (let i = 0; i < copies; i++) {
        await this.sendRawBuffer(buffer);
      }
      log.info('Raw print job completed', { jobId: job.id, bytes: buffer.length, copies });
      return { ...base, success: true, printedAt: new Date().toISOString() };
    } catch (err) {
      const { code, message } = this.classifyError(err);
      log.error('Raw print failed', { jobId: job.id, errorCode: code, errorMessage: message });
      return { ...base, success: false, errorCode: code, errorMessage: message };
    }
  }

  /**
   * Downloads a file from URL and prints it via Windows (PDF, images, etc.).
   * Falls back to raw hardware path if the file is application/octet-stream.
   */
  async printFile(job: FileJob): Promise<PrintResult> {
    const base = { jobId: job.id, attempts: 1 };
    const copies = Math.max(1, Math.min(job.copies ?? 1, 10));

    let tmpPath: string | null = null;
    try {
      log.info('Downloading file for print', { jobId: job.id, url: job.url });
      tmpPath = await downloadFile(job.url, config.printTimeoutMs);

      const printerName = job.printerName ?? await this.printerDetection.resolvePrinter();
      await printFileViaWindows(tmpPath, printerName ?? undefined, copies, config.printTimeoutMs);

      log.info('File print job completed', { jobId: job.id, copies, printer: printerName });
      return { ...base, success: true, printedAt: new Date().toISOString() };
    } catch (err) {
      const { code, message } = this.classifyError(err);
      log.error('File print failed', { jobId: job.id, errorCode: code, errorMessage: message });
      return { ...base, success: false, errorCode: code, errorMessage: message };
    } finally {
      if (tmpPath) {
        try { require('fs').unlinkSync(tmpPath); } catch { /* non-fatal */ }
      }
    }
  }

  /** Sends a pre-built buffer to whichever hardware path is active (USB → BT → Spooler). */
  private async sendRawBuffer(buffer: Buffer): Promise<void> {
    if (config.usbVidPid) {
      const [vidHex, pidHex] = config.usbVidPid.split(':');
      if (isUsbDirectAvailable(vidHex, pidHex)) {
        await printViaUsbDirect(vidHex, pidHex, buffer, config.printTimeoutMs);
        return;
      }
    }
    if (config.btComPort) {
      await printViaComPort(config.btComPort, buffer, config.printTimeoutMs);
      return;
    }
    const printerName = await this.printerDetection.resolvePrinter();
    if (!printerName) throw new Error('No printer available');
    await printRawToWindowsPrinter(printerName, buffer, config.printTimeoutMs);
  }
}

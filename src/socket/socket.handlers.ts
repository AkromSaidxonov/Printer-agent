import { createChildLogger } from '../logger/logger';
import { SocketClient } from './socket.client';
import { PrintQueue } from '../queue/print.queue';
import { UpdateService } from '../services/update.service';
import { ConfigStoreService } from '../services/config-store.service';
import {
  SOCKET_EVENTS,
  PrintEventPayload,
  RawPrintEventPayload,
  FilePrintEventPayload,
  UpdateEventPayload,
  PrintedPayload,
  PrintErrorPayload,
  PrintResult,
  RepairOrderJob,
} from '../types';
import { PrinterService } from '../printer/printer.service';

const log = createChildLogger('SocketHandlers');

export class SocketHandlers {
  constructor(
    private readonly socketClient: SocketClient,
    private readonly printQueue: PrintQueue,
    private readonly updateService: UpdateService,
    private readonly configStore: ConfigStoreService,
    private readonly printerService: PrinterService,
  ) {}

  /**
   * Registers all inbound event handlers and wires queue result events
   * back to outbound socket emissions. Call once at startup.
   */
  register(): void {
    this.registerPrintHandler();
    this.registerRawPrintHandler();
    this.registerFilePrintHandler();
    this.registerUpdateHandler();
    this.registerQueueResultHandlers();
    log.info('Socket event handlers registered');
  }

  private registerPrintHandler(): void {
    this.socketClient.onEvent<PrintEventPayload | RepairOrderJob>(SOCKET_EVENTS.PRINT, (payload) => {
      if (this.isRepairOrderJob(payload)) {
        log.info('Received repair order talon', {
          jobId: payload.id,
          totalAmount: payload.totalAmount,
          services: payload.services.length,
        });

        void this.printerService.printRepairOrder(payload).then((result) => {
          this.emitResult(result);
        });
        return;
      }

      if (!payload?.job) {
        log.warn('Received malformed printer:print event', { payload });
        return;
      }

      const { job } = payload;

      log.info('Received print job', {
        jobId: job.id,
        orderNumber: job.receiptData?.orderNumber,
        copies: job.copies,
        type: job.receiptType,
      });

      this.printQueue.enqueue(job);
    });
  }

  /** Distinguishes the flat repair-order ("talon") payload from the {job: PrintJob} POS shape. */
  private isRepairOrderJob(payload: PrintEventPayload | RepairOrderJob): payload is RepairOrderJob {
    const p = payload as Partial<RepairOrderJob>;
    return !!p && typeof p.id === 'string' && !!p.client && Array.isArray(p.services);
  }

  private registerRawPrintHandler(): void {
    this.socketClient.onEvent<RawPrintEventPayload>(SOCKET_EVENTS.PRINT_RAW, (payload) => {
      if (!payload?.job?.data) {
        log.warn('Received malformed printer:print-raw event', { payload });
        return;
      }
      log.info('Received raw print job', { jobId: payload.job.id, copies: payload.job.copies });
      void this.printerService.printRaw(payload.job).then((result) => {
        this.emitResult(result);
      });
    });
  }

  private registerFilePrintHandler(): void {
    this.socketClient.onEvent<FilePrintEventPayload>(SOCKET_EVENTS.PRINT_FILE, (payload) => {
      if (!payload?.job?.url) {
        log.warn('Received malformed printer:print-file event', { payload });
        return;
      }
      log.info('Received file print job', { jobId: payload.job.id, url: payload.job.url });
      void this.printerService.printFile(payload.job).then((result) => {
        this.emitResult(result);
      });
    });
  }

  private emitResult(result: PrintResult): void {
    const cfg = this.configStore.load();
    if (!cfg) return;
    if (result.success) {
      const payload: PrintedPayload = {
        jobId: result.jobId,
        deviceId: cfg.deviceId,
        printerId: cfg.printerId,
        printedAt: result.printedAt ?? new Date().toISOString(),
        copies: 1,
      };
      this.socketClient.send(SOCKET_EVENTS.PRINTED, payload);
    } else {
      const payload: PrintErrorPayload = {
        jobId: result.jobId,
        deviceId: cfg.deviceId,
        printerId: cfg.printerId,
        errorCode: result.errorCode ?? 'UNKNOWN',
        errorMessage: result.errorMessage ?? 'Unknown error',
        attempts: result.attempts,
        timestamp: new Date().toISOString(),
      };
      this.socketClient.send(SOCKET_EVENTS.ERROR, payload);
    }
  }

  private registerUpdateHandler(): void {
    this.socketClient.onEvent<UpdateEventPayload>(SOCKET_EVENTS.UPDATE, (payload) => {
      if (!payload?.downloadUrl || !payload?.version) {
        log.warn('Received malformed printer:update event', { payload });
        return;
      }

      log.info('Received update event', {
        version: payload.version,
        mandatory: payload.mandatory,
      });

      void this.updateService.handleUpdateEvent(payload).catch((err: unknown) => {
        log.error('Failed to handle update event', { error: String(err) });
      });
    });
  }

  private registerQueueResultHandlers(): void {
    this.printQueue.on('printed', (result: PrintResult) => {
      const cfg = this.configStore.load();
      if (!cfg) return;

      const payload: PrintedPayload = {
        jobId: result.jobId,
        deviceId: cfg.deviceId,
        printerId: cfg.printerId,
        printedAt: result.printedAt ?? new Date().toISOString(),
        copies: 1,
      };

      this.socketClient.send(SOCKET_EVENTS.PRINTED, payload);

      log.info('Emitted printer:printed', { jobId: result.jobId });
    });

    this.printQueue.on('failed', (result: PrintResult) => {
      const cfg = this.configStore.load();
      if (!cfg) return;

      const payload: PrintErrorPayload = {
        jobId: result.jobId,
        deviceId: cfg.deviceId,
        printerId: cfg.printerId,
        errorCode: result.errorCode ?? 'UNKNOWN',
        errorMessage: result.errorMessage ?? 'Unknown error',
        attempts: result.attempts,
        timestamp: new Date().toISOString(),
      };

      this.socketClient.send(SOCKET_EVENTS.ERROR, payload);

      log.warn('Emitted printer:error', {
        jobId: result.jobId,
        errorCode: payload.errorCode,
      });
    });
  }
}

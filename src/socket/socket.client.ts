import { io, Socket } from 'socket.io-client';
import { EventEmitter } from 'events';
import { createChildLogger } from '../logger/logger';
import { config } from '../config';
import { ActivationService } from '../services/activation.service';
import { ConfigStoreService } from '../services/config-store.service';
import { DeviceService } from '../services/device.service';
import {
  SOCKET_EVENTS,
  ConnectedPayload,
  HeartbeatPayload,
  SocketAuthPayload,
} from '../types';

const log = createChildLogger('SocketClient');

export declare interface SocketClient {
  on(event: 'connected', listener: () => void): this;
  on(event: 'disconnected', listener: (reason: string) => void): this;
  on(event: 'reconnecting', listener: (attempt: number) => void): this;
  on(event: string, listener: (...args: unknown[]) => void): this;
  emit(event: 'connected'): boolean;
  emit(event: 'disconnected', reason: string): boolean;
  emit(event: 'reconnecting', attempt: number): boolean;
}

export class SocketClient extends EventEmitter {
  private socket: Socket | null = null;
  private heartbeatTimer: NodeJS.Timeout | null = null;
  private isShuttingDown = false;
  private reconnectAttempt = 0;

  constructor(
    private readonly activationService: ActivationService,
    private readonly configStore: ConfigStoreService,
    private readonly deviceService: DeviceService,
  ) {
    super();
  }

  async connect(): Promise<void> {
    if (this.socket?.connected) return;

    const token = this.activationService.getValidToken();
    if (!token) {
      log.warn('Cannot connect to socket: no valid token');
      return;
    }

    const cfg = this.configStore.load();
    if (!cfg) {
      log.warn('Cannot connect to socket: no device config');
      return;
    }

    const auth: SocketAuthPayload = {
      token,
      deviceId: cfg.deviceId,
      printerId: cfg.printerId,
      branchId: cfg.branchId,
    };

    log.info('Connecting to socket server', { url: config.socketUrl });

    if (config.nodeEnv === 'development') {
      // eslint-disable-next-line no-console
      console.log('[DEV] Socket auth payload:', auth);
    }

    this.socket = io(config.socketUrl, {
      auth,
      extraHeaders: { token },
      transports: ['websocket'],
      reconnection: true,
      reconnectionDelay: config.socketReconnectDelayMs,
      reconnectionDelayMax: 30_000,
      reconnectionAttempts: Infinity,
      timeout: 10_000,
      forceNew: true,
    });

    this.attachSocketListeners();
  }

  private attachSocketListeners(): void {
    const socket = this.socket!;

    socket.on('connect', () => {
      this.reconnectAttempt = 0;
      log.info('Socket connected', { id: socket.id });
      void this.onConnected();
    });

    socket.on('disconnect', (reason: string) => {
      log.warn('Socket disconnected', { reason });
      this.stopHeartbeat();
      this.emit('disconnected', reason);

      if (reason === 'io server disconnect') {
        // Server forcefully disconnected us (e.g. device deactivated)
        log.warn('Server forced disconnect — will attempt reconnect');
        void this.reconnectAfterServerDisconnect();
      }
    });

    socket.on('connect_error', (err: Error) => {
      this.reconnectAttempt++;
      log.warn('Socket connection error', {
        attempt: this.reconnectAttempt,
        error: err.message,
      });

      if (config.nodeEnv === 'development') {
        // eslint-disable-next-line no-console
        console.log('[DEV] Socket connect_error full details:', err);
      }

      this.emit('reconnecting', this.reconnectAttempt);
    });

    socket.on('reconnect', (attempt: number) => {
      log.info('Socket reconnected', { attempt });
      void this.onConnected();
    });
  }

  private async onConnected(): Promise<void> {
    const cfg = this.configStore.load();
    if (!cfg) return;

    const systemInfo = await this.deviceService.getSystemInfo();

    const payload: ConnectedPayload = {
      deviceId: cfg.deviceId,
      printerId: cfg.printerId,
      branchId: cfg.branchId,
      systemInfo,
      agentVersion: cfg.appVersion,
      connectedAt: new Date().toISOString(),
    };

    this.socket?.emit(SOCKET_EVENTS.CONNECTED, payload);
    this.startHeartbeat();
    this.emit('connected');

    log.info('Emitted printer:connected', {
      deviceId: cfg.deviceId,
      branchId: cfg.branchId,
    });
  }

  private startHeartbeat(): void {
    this.stopHeartbeat();

    this.heartbeatTimer = setInterval(() => {
      if (!this.socket?.connected) return;

      const cfg = this.configStore.load();
      if (!cfg) return;

      const payload: HeartbeatPayload = {
        deviceId: cfg.deviceId,
        printerId: cfg.printerId,
        branchId: cfg.branchId,
        timestamp: new Date().toISOString(),
        queueSize: 0, // updated by SocketHandlers via setQueueSizeGetter
        isReady: true,
      };

      this.socket.emit(SOCKET_EVENTS.HEARTBEAT, payload);
      log.debug('Heartbeat sent');
    }, config.heartbeatIntervalMs);
  }

  private stopHeartbeat(): void {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  private async reconnectAfterServerDisconnect(): Promise<void> {
    await delay(2000);
    this.disconnect();
    await delay(1000);
    await this.connect();
  }

  /**
   * Registers an inbound event handler on the underlying socket.
   * Called by SocketHandlers after the client is constructed.
   */
  onEvent<T>(event: string, handler: (data: T) => void): void {
    this.socket?.on(event, handler);

    // If socket reconnects, re-attach handler
    this.on('connected', () => {
      this.socket?.off(event);
      this.socket?.on(event, handler);
    });
  }

  /**
   * Emits an event to the backend. No-ops if the socket is not connected.
   */
  send<T>(event: string, data: T): void {
    if (!this.socket?.connected) {
      log.warn('Cannot send event: socket not connected', { event });
      return;
    }
    this.socket.emit(event, data);
  }

  isConnected(): boolean {
    return this.socket?.connected ?? false;
  }

  disconnect(): void {
    this.isShuttingDown = true;
    this.stopHeartbeat();
    this.socket?.disconnect();
    this.socket = null;
    log.info('Socket disconnected gracefully');
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

import { Router, Request, Response } from 'express';
import axios from 'axios';
import { ActivationService } from '../../services/activation.service';
import { ConfigStoreService } from '../../services/config-store.service';
import { DeviceService } from '../../services/device.service';
import { SocketClient } from '../../socket/socket.client';
import { PrintQueue } from '../../queue/print.queue';
import { AgentStatus } from '../../types';
import { APP_VERSION, config } from '../../config';

export function createStatusRouter(
  activationService: ActivationService,
  configStore: ConfigStoreService,
  deviceService: DeviceService,
  socketClient: SocketClient,
  printQueue: PrintQueue,
): Router {
  const router = Router();

  /**
   * GET /status
   * Returns the full agent status — used by installers, dashboards, and health checks.
   */
  router.get('/', async (_req: Request, res: Response) => {
    const cfg = configStore.load();
    const systemInfo = await deviceService.getSystemInfo();

    const status: AgentStatus = {
      activated: activationService.isActivated(),
      connected: socketClient.isConnected(),
      deviceId: deviceService.getDeviceId(),
      branchId: cfg?.branchId,
      printerId: cfg?.printerId,
      printerName: cfg?.printerName,
      appVersion: APP_VERSION,
      uptime: Math.floor(process.uptime()),
      queueSize: printQueue.size(),
      systemInfo: {
        hostname: systemInfo.hostname,
        windowsVersion: systemInfo.windowsVersion,
        localIp: systemInfo.localIp,
        printers: systemInfo.printers,
      },
    };

    res.json({ success: true, data: status });
  });

  /**
   * GET /status/health
   * Lightweight liveness probe — no heavy queries.
   */
  router.get('/health', (_req: Request, res: Response) => {
    res.json({
      success: true,
      status: 'ok',
      uptime: Math.floor(process.uptime()),
      version: APP_VERSION,
      timestamp: new Date().toISOString(),
    });
  });

  /**
   * GET /status/backend
   * Checks whether the configured backend API is reachable.
   * Useful during dev to verify mock backend is running.
   */
  router.get('/backend', async (_req: Request, res: Response) => {
    const url = config.apiUrl;
    try {
      await axios.get(`${url}/health`, { timeout: 4000 });
      res.json({ success: true, reachable: true, url });
    } catch (err) {
      const reachable = axios.isAxiosError(err) && !!err.response;
      const httpStatus = axios.isAxiosError(err) && err.response ? err.response.status : null;
      res.json({
        success: true,
        reachable,
        url,
        note: reachable
          ? `Backend javob berdi (HTTP ${httpStatus})`
          : `Backend ulanmayapti — mock backend ishga tushirilganmi? (node dev/mock-backend.js)`,
      });
    }
  });

  return router;
}

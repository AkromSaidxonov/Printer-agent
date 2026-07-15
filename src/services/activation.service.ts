import axios, { AxiosInstance } from 'axios';
import { createChildLogger } from '../logger/logger';
import { config, APP_VERSION } from '../config';
import { ConfigStoreService } from './config-store.service';
import { DeviceService } from './device.service';
import { PrinterDetectionService } from './printer-detection.service';
import {
  ActivationRequest,
  ActivationResponse,
  ActivationStatus,
  DeviceConfig,
} from '../types';

const log = createChildLogger('ActivationService');

/** Decodes a JWT's payload segment without verifying its signature. */
function decodeJwtPayload(token: string): Record<string, unknown> {
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new Error('Invalid JWT format');
  }
  const json = Buffer.from(parts[1]!, 'base64url').toString('utf8');
  return JSON.parse(json) as Record<string, unknown>;
}

export class ActivationService {
  private readonly http: AxiosInstance;

  constructor(
    private readonly configStore: ConfigStoreService,
    private readonly deviceService: DeviceService,
    private readonly printerDetection: PrinterDetectionService,
  ) {
    this.http = axios.create({
      baseURL: config.apiUrl,
      timeout: 15_000,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  getStatus(): ActivationStatus {
    return this.configStore.isActivated()
      ? ActivationStatus.ACTIVATED
      : ActivationStatus.NOT_ACTIVATED;
  }

  isActivated(): boolean {
    return this.getStatus() === ActivationStatus.ACTIVATED;
  }

  /**
   * Submits a 6-digit activation code to the backend.
   * On success, persists the returned JWT and device metadata.
   */
  async activate(code: string): Promise<{ success: boolean; message: string }> {
    const deviceId = this.deviceService.getDeviceId();

    const payload: ActivationRequest = { code };

    log.info('Submitting activation code', { deviceId, codeLength: code.length });

    try {
      const response = await this.http.post<ActivationResponse>('/api/activate', payload);
      const body = response.data;

      if (config.nodeEnv === 'development') {
        // eslint-disable-next-line no-console
        console.log('[DEV] Raw /activate response body:', JSON.stringify(body, null, 2));
      }

      const accessToken = body?.data?.tokens?.accessToken;

      if (body.code !== 200 || !accessToken) {
        log.warn('Activation rejected by backend', { code: body.code, msg: body.msg });
        return { success: false, message: body.msg ?? "Faollashtirishda xatolik yuz berdi" };
      }

      const claims = decodeJwtPayload(accessToken);
      const branchId = typeof claims['branchId'] === 'string' ? claims['branchId'] : deviceId;

      const defaultPrinter = await this.printerDetection.getDefaultPrinter();
      const printerName = defaultPrinter?.name ?? 'Unknown Printer';

      const deviceConfig: DeviceConfig = {
        deviceId,
        token: accessToken,
        branchId,
        printerId: branchId,
        printerName,
        activatedAt: Date.now(),
        appVersion: APP_VERSION,
      };

      this.configStore.save(deviceConfig);

      if (config.nodeEnv === 'development') {
        // eslint-disable-next-line no-console
        console.log('[DEV] Access token:', accessToken);
      }

      log.info('Activation successful', { branchId, printerName });

      return { success: true, message: 'Activated successfully' };
    } catch (err) {
      if (axios.isAxiosError(err)) {
        // Network-level failure: server unreachable, connection refused, DNS error, timeout
        if (!err.response) {
          log.error('Activation network error — backend unreachable', {
            url: config.apiUrl,
            errMsg: err.message,
            code: err.code,
          });
          return {
            success: false,
            message: `Server bilan bog'lanib bo'lmadi (${config.apiUrl}). Mock backend ishga tushirilganmi?`,
          };
        }

        const status = err.response.status;
        const responseData = err.response.data as Record<string, unknown>;
        const backendMsg = (responseData?.['message'] ?? responseData?.['msg']) as
          string | undefined;

        if (status === 404) {
          log.warn('Activation failed: code not found or expired', { codeLength: code.length });
          return { success: false, message: "Noto'g'ri yoki muddati o'tgan aktivatsiya kodi" };
        }
        if (status === 410) {
          log.warn('Activation failed: code already used');
          return { success: false, message: 'Bu aktivatsiya kodi allaqachon ishlatilgan' };
        }

        log.error('Activation rejected by backend', { httpStatus: status, backendMsg });
        return { success: false, message: backendMsg ?? `Server xatosi (HTTP ${status})` };
      }

      log.error('Activation unexpected error', { errMsg: String(err) });
      return { success: false, message: 'Kutilmagan xato. Loglarni tekshiring.' };
    }
  }

  /**
   * Returns the stored device token, or null if the agent is not activated.
   * The backend issues a persistent (non-expiring) token — there is no refresh flow.
   */
  getValidToken(): string | null {
    if (!this.configStore.isActivated()) return null;
    return this.configStore.getToken();
  }
}

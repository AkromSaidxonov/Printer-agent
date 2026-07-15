import express, { Express, Request, Response } from 'express';
import helmet from 'helmet';
import cors from 'cors';
import { createChildLogger } from '../logger/logger';
import { config } from '../config';
import { errorMiddleware, notFoundMiddleware } from './middleware/error.middleware';
import { createActivationRouter } from './routes/activation.routes';
import { createStatusRouter } from './routes/status.routes';
import { createPrinterRouter } from './routes/printer.routes';
import { createLogsRouter } from './routes/logs.routes';
import { ActivationService } from '../services/activation.service';
import { ConfigStoreService } from '../services/config-store.service';
import { DeviceService } from '../services/device.service';
import { PrinterDetectionService } from '../services/printer-detection.service';
import { PrinterService } from '../printer/printer.service';
import { SocketClient } from '../socket/socket.client';
import { SocketHandlers } from '../socket/socket.handlers';
import { PrintQueue } from '../queue/print.queue';

const log = createChildLogger('ApiServer');

export interface ApiServerDeps {
  activationService: ActivationService;
  configStore: ConfigStoreService;
  deviceService: DeviceService;
  printerDetection: PrinterDetectionService;
  printerService: PrinterService;
  socketClient: SocketClient;
  socketHandlers: SocketHandlers;
  printQueue: PrintQueue;
}

export class ApiServer {
  private readonly app: Express;
  private server: ReturnType<Express['listen']> | null = null;

  constructor(private readonly deps: ApiServerDeps) {
    this.app = this.buildApp();
  }

  private buildApp(): Express {
    const app = express();

    // ── Security headers ────────────────────────────────────────────────────
    app.use(
      helmet({
        contentSecurityPolicy: false, // activation page uses inline scripts
      }),
    );

    // ── CORS — allow localhost (agent's own activation page) and ngrok tunnels
    // (when the local port is tunneled for remote access/testing) ──────────
    app.use(
      cors({
        origin: (origin, callback) => {
          // No Origin header (curl/Postman, or same-origin navigation) — allow.
          if (!origin) return callback(null, true);

          try {
            const hostname = new URL(origin).hostname;
            const isAllowed =
              hostname === 'localhost' ||
              hostname === '127.0.0.1' ||
              /\.ngrok-free\.app$|\.ngrok\.io$|\.ngrok\.app$/.test(hostname);
            callback(null, isAllowed);
          } catch {
            callback(null, false);
          }
        },
        methods: ['GET', 'POST'],
        allowedHeaders: ['Content-Type'],
      }),
    );

    app.use(express.json({ limit: '512kb' }));
    app.use(express.urlencoded({ extended: false }));

    // ── Request logger ──────────────────────────────────────────────────────
    app.use((req: Request, _res, next) => {
      log.debug('Incoming request', { method: req.method, path: req.path });
      next();
    });

    // ── Activation UI (served at root when not yet activated) ───────────────
    app.get('/', (_req: Request, res: Response) => {
      const activated = this.deps.activationService.isActivated();
      if (activated) {
        res.json({
          name: 'Printer Agent',
          activated: true,
          message: 'Agent is activated and running.',
        });
        return;
      }
      res.send(buildActivationPage(config.localPort));
    });

    // ── Routes ──────────────────────────────────────────────────────────────
    app.use(
      '/status',
      createStatusRouter(
        this.deps.activationService,
        this.deps.configStore,
        this.deps.deviceService,
        this.deps.socketClient,
        this.deps.printQueue,
      ),
    );

    app.use(
      '/activate',
      createActivationRouter(this.deps.activationService, async () => {
        if (this.deps.socketClient.isConnected()) return;
        this.deps.socketHandlers.register();
        await this.deps.socketClient.connect();
      }),
    );

    app.use('/printers', createPrinterRouter(this.deps.printerDetection, this.deps.printerService));

    app.use('/logs', createLogsRouter());

    // ── 404 + global error handler ──────────────────────────────────────────
    app.use(notFoundMiddleware);
    app.use(errorMiddleware);

    return app;
  }

  start(): Promise<void> {
    return new Promise((resolve, reject) => {
      this.server = this.app.listen(config.localPort, '127.0.0.1', () => {
        log.info(`Local API server listening on http://127.0.0.1:${config.localPort}`);
        resolve();
      });

      this.server.on('error', (err: NodeJS.ErrnoException) => {
        if (err.code === 'EADDRINUSE') {
          log.error(`Port ${config.localPort} is already in use`);
        }
        reject(err);
      });
    });
  }

  stop(): Promise<void> {
    return new Promise((resolve) => {
      if (!this.server) {
        resolve();
        return;
      }
      this.server.close(() => {
        log.info('Local API server stopped');
        resolve();
      });
    });
  }
}

// ── Activation HTML page ────────────────────────────────────────────────────
function buildActivationPage(port: number): string {
  return `<!DOCTYPE html>
<html lang="uz">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Printer Agent — Faollashtirish</title>
  <style>
    *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
      background: #f0f2f5;
      display: flex;
      align-items: center;
      justify-content: center;
      min-height: 100vh;
    }
    .card {
      background: #fff;
      border-radius: 12px;
      box-shadow: 0 4px 24px rgba(0,0,0,0.10);
      padding: 40px 36px;
      width: 360px;
      text-align: center;
    }
    .logo { font-size: 40px; margin-bottom: 12px; }
    h1 { font-size: 20px; color: #1a1a2e; margin-bottom: 6px; }
    p  { font-size: 14px; color: #6b7280; margin-bottom: 28px; }
    input {
      width: 100%;
      padding: 12px 16px;
      font-size: 24px;
      letter-spacing: 8px;
      text-align: center;
      border: 2px solid #e5e7eb;
      border-radius: 8px;
      outline: none;
      transition: border-color .2s;
      margin-bottom: 16px;
    }
    input:focus { border-color: #4f46e5; }
    button {
      width: 100%;
      padding: 12px;
      background: #4f46e5;
      color: #fff;
      border: none;
      border-radius: 8px;
      font-size: 16px;
      font-weight: 600;
      cursor: pointer;
      transition: background .2s;
    }
    button:hover:not(:disabled) { background: #4338ca; }
    button:disabled { background: #a5b4fc; cursor: not-allowed; }
    .msg {
      margin-top: 16px;
      font-size: 14px;
      min-height: 20px;
      border-radius: 6px;
      padding: 8px 12px;
    }
    .msg.error   { background: #fef2f2; color: #dc2626; }
    .msg.success { background: #f0fdf4; color: #16a34a; }
  </style>
</head>
<body>
  <div class="card">
    <div class="logo">🖨️</div>
    <h1>Printer Agent</h1>
    <p>Faollashtirish kodini kiriting</p>
    <input
      id="code"
      type="text"
      inputmode="numeric"
      maxlength="6"
      placeholder="000000"
      autocomplete="off"
    />
    <button id="btn" onclick="activate()">Ulash</button>
    <div id="msg" class="msg"></div>
  </div>
  <script>
    const input = document.getElementById('code');
    const btn   = document.getElementById('btn');
    const msg   = document.getElementById('msg');

    input.addEventListener('input', () => {
      input.value = input.value.replace(/\\D/g, '').slice(0, 6);
    });

    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') activate();
    });

    async function activate() {
      const code = input.value.trim();
      if (code.length !== 6) {
        showMsg('Kod 6 raqamdan iborat bo\\u02BBlishi kerak', 'error');
        return;
      }

      btn.disabled = true;
      showMsg('Tekshirilmoqda...', '');

      try {
        const res = await fetch('http://127.0.0.1:${port}/activate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ code }),
        });
        const data = await res.json();

        if (data.success) {
          showMsg('Muvaffaqiyatli faollashtirildi! Sahifa yopiladi...', 'success');
          setTimeout(() => window.close(), 2000);
        } else {
          showMsg(data.error || 'Xatolik yuz berdi', 'error');
          btn.disabled = false;
        }
      } catch {
        showMsg('Server bilan aloqa yo\\u02BBq. Qayta urinib ko\\u02BBring.', 'error');
        btn.disabled = false;
      }
    }

    function showMsg(text, type) {
      msg.textContent = text;
      msg.className = 'msg' + (type ? ' ' + type : '');
    }
  </script>
</body>
</html>`;
}

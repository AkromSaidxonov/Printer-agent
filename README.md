# Printer Agent

Production-ready Windows service that receives print jobs from a POS backend over Socket.IO and prints thermal receipts on XPrinter (ESC/POS) printers.

---

## Table of Contents

1. [Architecture](#architecture)
2. [Requirements](#requirements)
3. [Project Structure](#project-structure)
4. [Quick Start (Development)](#quick-start-development)
5. [Production Build](#production-build)
6. [Installation on Client Machine](#installation-on-client-machine)
7. [Activation Flow](#activation-flow)
8. [Windows Service Management](#windows-service-management)
9. [CLI Reference](#cli-reference)
10. [Local API Reference](#local-api-reference)
11. [Socket Events](#socket-events)
12. [Printing Flow](#printing-flow)
13. [Configuration](#configuration)
14. [Auto-Update](#auto-update)
15. [Security](#security)
16. [Troubleshooting](#troubleshooting)
17. [Updating](#updating)

---

## Architecture

```
┌─────────────────────────────────────────────────────────────────┐
│                        Windows Machine                          │
│                                                                 │
│  ┌──────────────────────────────────────────────────────────┐   │
│  │                    Printer Agent                          │   │
│  │                  (Windows Service)                        │   │
│  │                                                           │   │
│  │  ┌─────────────┐   ┌──────────────┐   ┌───────────────┐  │   │
│  │  │  Socket.IO  │   │  Print Queue │   │  Local API    │  │   │
│  │  │  Client     │──▶│  (PQueue)    │──▶│  :4455        │  │   │
│  │  │  (JWT Auth) │   │  concurr=1   │   │  Express      │  │   │
│  │  └──────┬──────┘   └──────┬───────┘   └───────────────┘  │   │
│  │         │                 │                               │   │
│  │  ┌──────▼──────┐   ┌──────▼───────┐                      │   │
│  │  │  Config     │   │  Printer     │                      │   │
│  │  │  Store      │   │  Service     │                      │   │
│  │  │  (AES-256)  │   │  (ESC/POS)   │                      │   │
│  │  └─────────────┘   └──────┬───────┘                      │   │
│  │                           │                               │   │
│  └───────────────────────────┼───────────────────────────────┘   │
│                              │                                   │
│                    ┌─────────▼──────────┐                        │
│                    │   XPrinter / USB   │                        │
│                    │   LAN / Shared     │                        │
│                    └────────────────────┘                        │
└─────────────────────────────────────────────────────────────────┘
                              │ Socket.IO (WSS)
                              ▼
                  ┌───────────────────────┐
                  │   Backend API         │
                  │   api.company.uz      │
                  └───────────────────────┘
```

### Component Responsibilities

| Component | File | Role |
|---|---|---|
| `main.ts` | Entry point | CLI router, DI wiring, bootstrap, graceful shutdown |
| `ConfigStoreService` | `services/config-store.service.ts` | Encrypted local config (token, IDs) |
| `DeviceService` | `services/device.service.ts` | Device UUID generation, system info |
| `ActivationService` | `services/activation.service.ts` | 6-digit code activation, token refresh |
| `PrinterDetectionService` | `services/printer-detection.service.ts` | Windows printer enumeration, auto-select |
| `SocketClient` | `socket/socket.client.ts` | Socket.IO connection, JWT auth, heartbeat |
| `SocketHandlers` | `socket/socket.handlers.ts` | Event routing (print/update/results) |
| `PrintQueue` | `queue/print.queue.ts` | PQueue concurrency=1, retry, back-off |
| `PrinterService` | `printer/printer.service.ts` | Print job execution, error classification |
| `ReceiptBuilder` | `printer/receipt.builder.ts` | ESC/POS layout engine |
| `UpdateService` | `services/update.service.ts` | Download, verify, install updates |
| `ApiServer` | `api/server.ts` | Express local API + activation HTML page |

---

## Requirements

| Requirement | Version |
|---|---|
| Node.js | 22.x LTS or later |
| npm | 10.x or later |
| Windows | 10 / 11 (x64) |
| XPrinter / ESC-POS printer | USB or LAN |

> The agent runs as a Windows Service and requires **Administrator** privileges for service installation.

---

## Project Structure

```
printer-agent/
├── src/
│   ├── config/               # Env validation (zod) + constants
│   ├── types/                # Shared TypeScript interfaces + enums
│   ├── logger/               # Winston + daily-rotate-file
│   ├── utils/                # crypto, network, system helpers
│   ├── services/             # Business logic services
│   ├── printer/              # ESC/POS engine + printer wrapper
│   ├── queue/                # PQueue print job queue
│   ├── socket/               # Socket.IO client + event handlers
│   ├── api/                  # Express local API
│   │   ├── routes/
│   │   └── middleware/
│   ├── windows-service/      # node-windows install/uninstall
│   └── main.ts               # Entry point
├── electron/
│   └── main.js               # Headless Electron (installer only)
├── assets/
│   └── icon.ico              # App icon for installer
├── logs/                     # Log files (auto-created)
├── .env                      # Local environment (never commit)
├── .env.example              # Environment template
└── dist/                     # Compiled JS (gitignored)
```

---

## Quick Start (Development)

### 1. Clone and install

```bash
git clone https://github.com/your-org/printer-agent.git
cd printer-agent
npm install
```

### 2. Configure environment

```bash
cp .env.example .env
```

Edit `.env` and set at minimum:

```env
API_URL=https://api.company.uz
SOCKET_URL=https://api.company.uz
CONFIG_ENCRYPTION_KEY=<64-hex-char-key>
```

Generate a secure encryption key:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

### 3. Run in development mode

```bash
npm run dev
```

The agent starts and listens at `http://localhost:4455`.

### 4. Watch mode (auto-restart on file change)

```bash
npm run dev:watch
```

---

## Production Build

### Compile TypeScript

```bash
npm run build
```

Output goes to `dist/`.

### Build Windows Installer (.exe)

```bash
npm run build:installer
```

This runs `tsc` then `electron-builder` and produces:

```
installer/
└── Printer Agent Setup 1.0.0.exe   # NSIS installer (~80 MB, self-contained)
```

> **Prerequisite:** Place a valid `assets/icon.ico` before building the installer.
> Generate one at https://realfavicongenerator.net or use any 256×256 ICO file.

---

## Installation on Client Machine

### Option A — Installer (recommended for end users)

1. Copy `Printer Agent Setup 1.0.0.exe` to the client machine.
2. Right-click → **Run as Administrator**.
3. Follow the NSIS wizard — accept the default install path.
4. The installer automatically installs and starts the Windows Service.
5. Open `http://localhost:4455` in a browser to activate.

### Option B — Manual (developers / IT admins)

```bash
# 1. Copy the project folder to the target machine
# 2. Install Node.js 22 LTS
# 3. Install dependencies
npm install --omit=dev

# 4. Build
npm run build

# 5. Install the Windows Service (run as Administrator)
npm run install-service
# or
node dist/main.js install
```

---

## Activation Flow

```
Client Machine                     Browser                  Backend
     │                                │                        │
     │── Start service ──────────────▶│                        │
     │                                │                        │
     │   (no token stored)            │                        │
     │── Open http://localhost:4455 ─▶│                        │
     │                                │ Show activation page   │
     │                                │ [Enter 6-digit code]   │
     │                                │                        │
     │                                │── POST /activate ─────▶│
     │                                │                        │── Validate code
     │                                │                        │── Return JWT
     │                                │◀─ { token, branchId } ─│
     │◀─ Save encrypted config ───────│                        │
     │── Connect Socket.IO ──────────────────────────────────▶│
     │── Emit printer:connected ─────────────────────────────▶│
     │                                                         │
     │ (Never asks for activation again)                       │
```

**Activation Code:**
- 6 digits, numeric only (e.g., `582941`)
- Generated by the backend dashboard
- Expires in 10 minutes
- One-time use

**After activation, the agent stores:**
- JWT access token (encrypted)
- Refresh token (encrypted)
- Branch ID
- Printer ID + name
- Device UUID

All stored in `%APPDATA%\PrinterAgent\config.dat` (AES-256-GCM encrypted).

---

## Windows Service Management

### Install service

```bash
node dist/main.js install
# or
npm run install-service
```

### Remove service

```bash
node dist/main.js uninstall
# or
npm run uninstall-service
```

### Start / Stop / Status

```bash
node dist/main.js start
node dist/main.js stop
node dist/main.js status
```

### Via Windows Service Manager

Open **services.msc** and look for **PrinterAgentService**.

### Service properties

| Property | Value |
|---|---|
| Service name | `PrinterAgentService` |
| Display name | `Printer Agent` |
| Startup type | Automatic |
| Runs as | Local System |
| Restart on failure | Yes (up to 10 times) |
| Log files | `<install_dir>\logs\` |

---

## CLI Reference

```
printer-agent <command>

Commands:
  install      Install as Windows Service (requires Admin)
  uninstall    Remove Windows Service (requires Admin)
  start        Start the Windows Service
  stop         Stop the Windows Service
  status       Print current service status
  logs         Tail today's combined log (last 100 lines)
  test         Send a test receipt to the configured printer
```

Examples:

```bash
# Install service
node dist/main.js install

# Send a test receipt
node dist/main.js test

# View today's logs
node dist/main.js logs
```

---

## Local API Reference

Base URL: `http://127.0.0.1:4455`

> All responses follow `{ success: boolean, data?: any, error?: string }`.

### GET /

Returns the activation HTML page if not yet activated.
Returns `{ activated: true }` JSON if already activated.

---

### GET /status

Returns the full agent status.

**Response:**
```json
{
  "success": true,
  "data": {
    "activated": true,
    "connected": true,
    "deviceId": "550e8400-e29b-41d4-a716-446655440000",
    "branchId": "branch_01",
    "printerId": "printer_01",
    "printerName": "XPrinter XP-58",
    "appVersion": "1.0.0",
    "uptime": 3600,
    "queueSize": 0,
    "systemInfo": {
      "hostname": "CASHIER-PC-01",
      "windowsVersion": "Windows 11 Pro",
      "localIp": "192.168.1.50",
      "printers": [...]
    }
  }
}
```

---

### GET /status/health

Lightweight liveness probe.

**Response:**
```json
{
  "success": true,
  "status": "ok",
  "uptime": 3600,
  "version": "1.0.0",
  "timestamp": "2024-01-15T10:30:00.000Z"
}
```

---

### GET /activation/status

**Response:**
```json
{
  "success": true,
  "status": "ACTIVATED",
  "activated": true
}
```

Status values: `ACTIVATED` | `NOT_ACTIVATED` | `EXPIRED`

---

### POST /activate

Activates the agent with a 6-digit code.

**Request:**
```json
{ "code": "582941" }
```

**Response (success):**
```json
{ "success": true, "message": "Activated successfully" }
```

**Response (failure):**
```json
{ "success": false, "error": "Invalid or expired activation code", "code": "ACTIVATION_FAILED" }
```

---

### GET /printers

Lists all installed Windows printers.

**Response:**
```json
{
  "success": true,
  "data": [
    {
      "name": "XPrinter XP-58",
      "isDefault": true,
      "status": "READY",
      "portName": "USB001",
      "driverName": "XPrinter XP-58 Driver",
      "isNetwork": false,
      "isShared": false
    }
  ]
}
```

---

### GET /printers/default

Returns the printer that will be used for print jobs.

---

### POST /printers/test-print

Prints a test receipt.

**Request (optional):**
```json
{ "printerName": "XPrinter XP-58" }
```

**Response:**
```json
{ "success": true, "message": "Test receipt printed successfully" }
```

---

### GET /logs

Returns recent log lines.

**Query parameters:**

| Param | Type | Default | Description |
|---|---|---|---|
| `date` | `YYYY-MM-DD` | today | Log file date |
| `level` | `combined\|error` | `combined` | Log channel |
| `lines` | `1–5000` | `200` | Number of lines to return |

**Response:**
```json
{
  "success": true,
  "data": {
    "filename": "combined-2024-01-15.log",
    "totalLines": 1250,
    "returnedLines": 200,
    "lines": ["..."]
  }
}
```

---

### GET /logs/files

Lists all available log files sorted by modification time.

---

## Socket Events

### Outbound (Agent → Backend)

| Event | Payload | When |
|---|---|---|
| `printer:connected` | `ConnectedPayload` | On socket connect / reconnect |
| `printer:heartbeat` | `HeartbeatPayload` | Every 20 seconds |
| `printer:printed` | `PrintedPayload` | After successful print |
| `printer:error` | `PrintErrorPayload` | After all retries exhausted |
| `printer:disconnect` | `DisconnectPayload` | Before graceful shutdown |

### Inbound (Backend → Agent)

| Event | Payload | Action |
|---|---|---|
| `printer:print` | `{ job: PrintJob }` | Enqueue print job |
| `printer:update` | `UpdateEventPayload` | Download and install update |

### PrintJob Schema

```typescript
{
  id: string;           // UUID
  branchId: string;
  printerId: string;
  receiptType: 'SALE' | 'REFUND' | 'TEST' | 'SHIFT_OPEN' | 'SHIFT_CLOSE' | 'REPORT';
  receiptData: ReceiptData;
  copies: number;       // 1–5
  priority: number;     // Higher = runs sooner
  createdAt: string;    // ISO 8601
}
```

### ReceiptData Schema

```typescript
{
  companyName: string;
  address?: string;
  phone?: string;
  website?: string;

  orderNumber: string;
  cashierName: string;
  createdAt: string;

  items: Array<{
    name: string;
    quantity: number;
    unitPrice: number;
    totalPrice: number;
    discount?: number;
  }>;

  totals: {
    subtotal: number;
    discount: number;
    vat: number;
    total: number;
    paid?: number;
    change?: number;
  };

  customer?: { name?: string; phone?: string; loyaltyPoints?: number };
  paymentMethod: 'CASH' | 'CARD' | 'MIXED' | 'TRANSFER';

  qrCodeData?: string;
  barcode?: string;
  footerMessage?: string;
  openCashDrawer?: boolean;
}
```

---

## Printing Flow

```
Backend                     Printer Agent
   │                              │
   │── printer:print ────────────▶│
   │   { job: PrintJob }          │
   │                              │── enqueue(job)
   │                              │   PrintQueue (concurr=1)
   │                              │
   │                              │── resolvePrinterName()
   │                              │   1. stored printer name
   │                              │   2. single printer
   │                              │   3. single thermal printer
   │                              │   4. system default
   │                              │
   │                              │── checkPrinterReady()
   │                              │   OFFLINE / PAPER_OUT → fail fast
   │                              │
   │                              │── ReceiptBuilder.build()
   │                              │   Header → Items → Totals
   │                              │   Payment → Customer → Footer
   │                              │   QR → Cut → Cash Drawer
   │                              │
   │                              │── printer.execute()  ← ESC/POS
   │                              │
   │                         ┌────┴─────┐
   │                         │ Success? │
   │                         └────┬─────┘
   │                        yes   │   no (retry up to 3×)
   │◀─ printer:printed ───────────┘   │
   │                                  │ back-off: 1s, 2s, 4s
   │◀─ printer:error ─────────────────┘ (after max retries)
```

---

## Configuration

All configuration is provided via the `.env` file bundled into the installer.
End users never see or edit this file.

| Variable | Required | Default | Description |
|---|---|---|---|
| `API_URL` | ✅ | — | Backend REST API base URL |
| `SOCKET_URL` | ✅ | — | Backend Socket.IO URL |
| `CONFIG_ENCRYPTION_KEY` | ✅ | — | 32+ char key for AES-256 config encryption |
| `LOCAL_PORT` | | `4455` | Local Express API port |
| `LOG_LEVEL` | | `info` | `error\|warn\|info\|debug` |
| `LOG_MAX_SIZE` | | `20m` | Max log file size before rotation |
| `LOG_MAX_FILES` | | `14d` | Log retention period |
| `PRINT_RETRY_ATTEMPTS` | | `3` | Max retries per print job |
| `PRINT_TIMEOUT_MS` | | `30000` | Per-job timeout in ms |
| `SOCKET_RECONNECT_DELAY_MS` | | `5000` | Initial reconnect back-off |
| `HEARTBEAT_INTERVAL_MS` | | `20000` | Heartbeat frequency |
| `NODE_ENV` | | `production` | `production\|development` |

---

## Auto-Update

When the backend emits `printer:update`:

1. Agent downloads the new installer from `payload.downloadUrl`
2. Verifies SHA-256 / SHA-512 checksum — **rejects and deletes** if mismatch
3. Launches installer silently: `PrinterAgent-Setup.exe /S /RESTARTSERVICE`
4. Exits the current process
5. The NSIS installer replaces files and restarts the Windows Service

The update is **fully automatic** — no user interaction required.

To trigger an update from the backend:

```json
{
  "event": "printer:update",
  "payload": {
    "version": "1.1.0",
    "downloadUrl": "https://cdn.company.uz/releases/PrinterAgent-1.1.0-Setup.exe",
    "checksum": "abc123...",
    "checksumAlgorithm": "sha256",
    "mandatory": true
  }
}
```

---

## Security

| Concern | Mitigation |
|---|---|
| JWT storage | AES-256-GCM encrypted, PBKDF2-derived key, per-write random IV + salt |
| Config tampering | GCM auth tag detects any modification — throws on load |
| Activation code | 6-digit, backend-generated, 10-minute TTL, one-time use |
| Token expiry | Proactive refresh 5 minutes before expiry |
| Local API exposure | Bound to `127.0.0.1` only, CORS restricted to localhost |
| Update integrity | Checksum verified before execution; mismatch deletes the file |
| Installer privilege | NSIS built with `requestedExecutionLevel: requireAdministrator` |
| Log sanitization | Tokens and keys never appear in log output |

---

## Troubleshooting

### Agent won't activate

- Check that `API_URL` in `.env` is reachable from the machine
- Verify the activation code hasn't expired (10-minute window)
- Check `logs/combined-<today>.log` for the HTTP error response

### Printer not detected

```bash
node dist/main.js status
# check systemInfo.printers in the output

# or hit the API
curl http://localhost:4455/printers
```

- Ensure the printer driver is installed in Windows
- Try printing a test page from Windows **Devices and Printers**
- Restart the service after connecting the printer: `node dist/main.js stop && node dist/main.js start`

### Test print fails

```bash
node dist/main.js test
```

Common errors:

| Error | Cause | Fix |
|---|---|---|
| `NO_PRINTER` | No printer installed | Install XPrinter driver |
| `PRINTER_OFFLINE` | Printer powered off or USB unplugged | Check cables |
| `PAPER_OUT` | No paper in printer | Reload paper roll |
| `LAN_DISCONNECTED` | Network printer unreachable | Check IP/network |
| `TIMEOUT` | Printer too slow or jammed | Clear jam, restart printer |

### Socket won't connect

- Confirm `SOCKET_URL` is correct
- Check token expiry: `GET http://localhost:4455/activation/status`
- If status is `EXPIRED`, the agent will attempt a refresh automatically
- Check firewall — the agent needs outbound WSS (port 443)

### Service won't install

- Run the terminal as **Administrator**
- Check the Windows Event Log: **Event Viewer → Windows Logs → Application**

### View live logs

```bash
node dist/main.js logs

# or stream via API
curl "http://localhost:4455/logs?lines=500"
```

---

## Updating

### Automatic (via backend)

The backend emits `printer:update` → agent downloads and installs silently.

### Manual

1. Build the new installer: `npm run build:installer`
2. Copy to target machine
3. Run installer as Administrator — it stops the service, replaces files, restarts

### Development update

```bash
# Pull changes
git pull

# Rebuild
npm run build

# Restart the service
node dist/main.js stop
node dist/main.js start
```

---

## Development Scripts

```bash
npm run dev           # Run with ts-node (no build step)
npm run dev:watch     # Auto-restart on file change
npm run build         # Compile TypeScript → dist/
npm run build:installer  # Build NSIS installer
npm run type-check    # TypeScript type check (no emit)
npm run lint          # ESLint
npm run lint:fix      # ESLint with auto-fix
npm run format        # Prettier
npm run clean         # Delete dist/
```

---

## License

Proprietary — © 2024 Company. All rights reserved.
#   P r i n t e r - a g e n t  
 
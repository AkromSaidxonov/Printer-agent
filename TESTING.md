# Printer Agent — Test Qo'llanmasi

Backend tayyor bo'lmasa ham agentni to'liq test qilish mumkin.

---

## Tez Boshlash (2 terminal)

**Terminal 1 — Mock backend:**
```bash
copy .env.dev .env
node dev/mock-backend.js
```

**Terminal 2 — Agent:**
```bash
npm run dev
```

**Brauzer:** `http://localhost:4455` — faollashtirish sahifasi ochiladi.

Istalgan 6 raqam kiriting (masalan `123456`) → **Ulash** → agent ulanadi.

---

## 1. Dev Muhitini Sozlash

### `.env` faylini dev rejimga o'tkazish

```bash
# Windows CMD
copy .env.dev .env

# PowerShell
Copy-Item .env.dev .env

# Git Bash
cp .env.dev .env
```

### Tekshirish

```bash
# Node.js va npm versiyalari to'g'rimi?
node --version   # v22.x bo'lishi kerak
npm --version    # v10.x bo'lishi kerak

# Paketlar o'rnatilganmi?
ls node_modules  # bo'sh bo'lmasligi kerak
# Agar bo'sh bo'lsa:
npm install
```

---

## 2. Mock Backend

Mock backend haqiqiy backendning barcha funksiyalarini taqlid qiladi:
- `POST /api/printer-agent/activate` — faollashtirish
- `POST /api/printer-agent/refresh-token` — token yangilash
- Socket.IO server — `printer:print`, `printer:update` eventlari

### Ishga tushirish

```bash
node dev/mock-backend.js
```

```
╔═══════════════════════════════════════════════╗
║        Mock Backend Server — Dev Mode         ║
╠═══════════════════════════════════════════════╣
║  HTTP  : http://localhost:3001                ║
║  Socket: ws://localhost:3001                  ║
╚═══════════════════════════════════════════════╝
```

### Mock backend buyruqlari (terminal ichida)

| Tugma | Natija |
|-------|--------|
| `p` | Oddiy SALE cheki yuborish |
| `r` | REFUND (qaytarish) cheki yuborish |
| `2` | 2 nusxa chek yuborish |
| `u` | Update event yuborish |
| `s` | Ulangan agent'larni ko'rish |
| `h` | Yordam |
| `q` | Chiqish |

---

## 3. Agent'ni Dev Rejimda Ishga Tushirish

### Oddiy rejim

```bash
npm run dev
```

### Watch rejim (fayl o'zgarganda avtomatik qayta ishga tushadi)

```bash
npm run dev:watch
```

### Kutilayotgan chiqish (log)

```
HH:mm:ss [info] Starting Printer Agent v1.0.0 {context: 'Main'}
HH:mm:ss [info] Device identity established {deviceId: '...', context: 'Main'}
HH:mm:ss [info] System info collected {hostname: '...', printers: [...]}
HH:mm:ss [info] Local API server listening on http://127.0.0.1:4455
HH:mm:ss [info] Agent is NOT activated — open http://127.0.0.1:4455 to activate
```

---

## 4. Faollashtirish

### A) Brauzer orqali (tavsiya etiladi)

1. `http://localhost:4455` ni oching
2. Istalgan 6 raqam kiriting: `123456`
3. **Ulash** tugmasini bosing
4. Muvaffaqiyatli bo'lsa agent logda ko'rinadi:

```
[info] Activation successful {branchId: 'branch_001', printerName: 'XPrinter XP-58'}
[info] Activation detected — connecting socket...
[info] Socket connected {id: 'abc123'}
[info] Emitted printer:connected
```

### B) API orqali (PowerShell)

```powershell
Invoke-RestMethod -Uri "http://localhost:4455/activate" `
  -Method POST `
  -ContentType "application/json" `
  -Body '{"code":"123456"}'
```

### C) API orqali (curl)

```bash
curl -X POST http://localhost:4455/activate \
  -H "Content-Type: application/json" \
  -d "{\"code\":\"123456\"}"
```

**Javob:**
```json
{ "success": true, "message": "Activated successfully" }
```

### Faollashtirish holatini tekshirish

```powershell
Invoke-RestMethod http://localhost:4455/activate/status
```
```json
{ "success": true, "status": "ACTIVATED", "activated": true }
```

---

## 5. Barcha API Endpointlarni Test Qilish

### GET /status — To'liq holat

```powershell
Invoke-RestMethod http://localhost:4455/status | ConvertTo-Json -Depth 5
```

```bash
curl http://localhost:4455/status
```

**Kutilayotgan javob:**
```json
{
  "success": true,
  "data": {
    "activated": true,
    "connected": true,
    "deviceId": "550e8400-e29b-41d4-a716-446655440000",
    "branchId": "branch_001",
    "printerId": "printer_001",
    "printerName": "XPrinter XP-58",
    "appVersion": "1.0.0",
    "uptime": 120,
    "queueSize": 0,
    "systemInfo": {
      "hostname": "YOUR-PC",
      "windowsVersion": "Windows 11 Pro",
      "localIp": "192.168.1.50",
      "printers": [...]
    }
  }
}
```

---

### GET /status/health — Liveness probe

```powershell
Invoke-RestMethod http://localhost:4455/status/health
```

```bash
curl http://localhost:4455/status/health
```

```json
{
  "success": true,
  "status": "ok",
  "uptime": 120,
  "version": "1.0.0",
  "timestamp": "2024-01-15T10:30:00.000Z"
}
```

---

### GET /printers — O'rnatilgan printerlar

```powershell
Invoke-RestMethod http://localhost:4455/printers | ConvertTo-Json -Depth 5
```

```bash
curl http://localhost:4455/printers
```

```json
{
  "success": true,
  "data": [
    {
      "name": "XPrinter XP-58",
      "isDefault": true,
      "status": "READY",
      "portName": "USB001",
      "isNetwork": false,
      "isShared": false
    }
  ]
}
```

---

### GET /printers/default — Default printer

```powershell
Invoke-RestMethod http://localhost:4455/printers/default
```

```bash
curl http://localhost:4455/printers/default
```

---

### POST /printers/test-print — Test chek chiqarish

**Printer ko'rsatmasdan (default printer):**

```powershell
Invoke-RestMethod -Uri "http://localhost:4455/printers/test-print" `
  -Method POST `
  -ContentType "application/json" `
  -Body '{}'
```

```bash
curl -X POST http://localhost:4455/printers/test-print \
  -H "Content-Type: application/json" \
  -d "{}"
```

**Printer nomi bilan:**

```powershell
Invoke-RestMethod -Uri "http://localhost:4455/printers/test-print" `
  -Method POST `
  -ContentType "application/json" `
  -Body '{"printerName":"XPrinter XP-58"}'
```

```bash
curl -X POST http://localhost:4455/printers/test-print \
  -H "Content-Type: application/json" \
  -d "{\"printerName\":\"XPrinter XP-58\"}"
```

**Muvaffaqiyatli javob:**
```json
{ "success": true, "message": "Test receipt printed successfully" }
```

---

### GET /logs — Log fayllarni o'qish

**Bugungi loglar (oxirgi 200 qator):**

```powershell
Invoke-RestMethod "http://localhost:4455/logs"
```

```bash
curl "http://localhost:4455/logs"
```

**500 qator:**

```powershell
Invoke-RestMethod "http://localhost:4455/logs?lines=500"
```

```bash
curl "http://localhost:4455/logs?lines=500"
```

**Faqat xatolar:**

```powershell
Invoke-RestMethod "http://localhost:4455/logs?level=error"
```

```bash
curl "http://localhost:4455/logs?level=error"
```

**Ma'lum sana:**

```powershell
Invoke-RestMethod "http://localhost:4455/logs?date=2024-01-15&lines=100"
```

```bash
curl "http://localhost:4455/logs?date=2024-01-15&lines=100"
```

---

### GET /logs/files — Log fayllar ro'yxati

```powershell
Invoke-RestMethod "http://localhost:4455/logs/files" | ConvertTo-Json
```

```bash
curl "http://localhost:4455/logs/files"
```

```json
{
  "success": true,
  "data": [
    { "name": "combined-2024-01-15.log", "size": 45231, "sizeHuman": "44.2 KB", "modifiedAt": "..." },
    { "name": "error-2024-01-15.log",    "size": 1024,  "sizeHuman": "1.0 KB",  "modifiedAt": "..." }
  ]
}
```

---

## 6. Print Job Yuborish (Socket.IO orqali)

### A) Mock backend terminal orqali (eng oson)

Mock backend terminali ochiq bo'lganda `p` tugmasini bosing.
Agent logda ko'rinadi:

```
[info] Received print job {jobId: '...', orderNumber: '1234', copies: 1}
[info] Print job completed {jobId: '...', printer: 'XPrinter XP-58'}
```

Mock backend terminalida:
```
✅ printer:printed
   JobID     : abc-123
   PrintedAt : 2024-01-15T10:30:00.000Z
```

---

### B) Node.js skript orqali (manual test)

`dev/send-print.js` faylini yarating:

```javascript
const { io } = require('socket.io-client');

const socket = io('http://localhost:3001', {
  auth: {
    token: 'test-token',
    deviceId: 'test-device',
    printerId: 'printer_001',
    branchId: 'branch_001',
  },
});

socket.on('connect', () => {
  console.log('Ulandi:', socket.id);

  socket.emit('printer:print', {
    job: {
      id: crypto.randomUUID(),
      branchId: 'branch_001',
      printerId: 'printer_001',
      receiptType: 'SALE',
      copies: 1,
      priority: 5,
      createdAt: new Date().toISOString(),
      receiptData: {
        companyName: 'TEST DO\'KON',
        orderNumber: '9999',
        cashierName: 'Test Kassir',
        createdAt: new Date().toLocaleString('uz-UZ'),
        items: [
          { name: 'Mahsulot 1', quantity: 2, unitPrice: 10000, totalPrice: 20000 },
        ],
        totals: { subtotal: 20000, discount: 0, vat: 0, total: 20000 },
        paymentMethod: 'CASH',
      },
    },
  });
});

socket.on('printer:printed', (data) => {
  console.log('✅ Chek chiqdi:', data);
  socket.disconnect();
});

socket.on('printer:error', (data) => {
  console.error('❌ Xato:', data);
  socket.disconnect();
});
```

```bash
node dev/send-print.js
```

---

### C) To'liq ReceiptData namunasi (JSON)

Backend qanday ma'lumot yuborishi kerakligini ko'rsatuvchi to'liq namuna:

```json
{
  "job": {
    "id": "550e8400-e29b-41d4-a716-446655440000",
    "branchId": "branch_001",
    "printerId": "printer_001",
    "receiptType": "SALE",
    "copies": 1,
    "priority": 5,
    "createdAt": "2024-01-15T10:30:00.000Z",
    "receiptData": {
      "companyName": "MEGA FOOD",
      "address": "Toshkent sh., Chilonzor t., 5-uy",
      "phone": "+998 90 123 45 67",
      "website": "www.megafood.uz",

      "orderNumber": "1452",
      "cashierName": "Aziz Karimov",
      "createdAt": "15.01.2024 10:30:00",
      "shiftId": "SMENA-001",

      "items": [
        {
          "name": "Burger Classic",
          "quantity": 2,
          "unitPrice": 45000,
          "totalPrice": 90000,
          "discount": 0
        },
        {
          "name": "Kartoshka fri (katta)",
          "quantity": 1,
          "unitPrice": 22000,
          "totalPrice": 22000
        },
        {
          "name": "Cola 0.5L",
          "quantity": 3,
          "unitPrice": 8000,
          "totalPrice": 24000,
          "discount": 2000
        }
      ],

      "totals": {
        "subtotal": 136000,
        "discount": 2000,
        "vat": 0,
        "total": 134000,
        "paid": 150000,
        "change": 16000
      },

      "customer": {
        "name": "Bobur Toshmatov",
        "phone": "+998 91 234 56 78",
        "loyaltyPoints": 250
      },

      "paymentMethod": "CASH",

      "qrCodeData": "https://megafood.uz/receipt/550e8400",
      "barcode": "1234567890128",
      "footerMessage": "Xarid uchun rahmat! Yana keling!",
      "openCashDrawer": true
    }
  }
}
```

**`receiptType` qiymatlari:**

| Qiymat | Ma'no |
|--------|-------|
| `SALE` | Oddiy sotuv cheki |
| `REFUND` | Qaytarish cheki |
| `TEST` | Test cheki |
| `SHIFT_OPEN` | Smena ochilishi |
| `SHIFT_CLOSE` | Smena yopilishi |
| `REPORT` | Hisobot |

**`paymentMethod` qiymatlari:**

| Qiymat | Ma'no |
|--------|-------|
| `CASH` | Naqd pul |
| `CARD` | Bank kartasi |
| `MIXED` | Aralash (naqd + karta) |
| `TRANSFER` | Bank o'tkazmasi |

---

## 7. Socket.IO Eventlarini Monitoring Qilish

### Wscat orqali (terminal Socket.IO client)

```bash
npm install -g wscat
wscat -c "ws://localhost:3001/socket.io/?transport=websocket"
```

### Browser console orqali

Brauzerda `http://localhost:4455` ochib, Console'ga kiriting:

```javascript
// Agentning local API holati
fetch('http://localhost:4455/status').then(r => r.json()).then(console.log)

// Test print
fetch('http://localhost:4455/printers/test-print', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: '{}'
}).then(r => r.json()).then(console.log)
```

---

## 8. Xatolarni Test Qilish

### "Printer yo'q" holati

Kompyuterda printer o'rnatilmagan bo'lsa:

```bash
# Mock backend'dan print job yuborish: p
# Agent logda ko'rinadi:
# [warn] Could not resolve a printer for job
# [error] Print job permanently failed {errorCode: 'NO_PRINTER'}
```

### Agent faollashtirilmagan holda so'rov

```powershell
Invoke-RestMethod -Uri "http://localhost:4455/activate" `
  -Method POST `
  -ContentType "application/json" `
  -Body '{"code":"12345"}'  # 5 raqam — xato
```

```json
{
  "success": false,
  "error": "Activation code must be 6 digits",
  "details": [{ "field": "code", "message": "..." }]
}
```

### Noto'g'ri aktivatsiya kodi

```powershell
# Mock backend istalgan 6 raqamni qabul qiladi
# Haqiqiy backend esa ma'lumotlar bazasida tekshiradi
```

---

## 9. Log Fayllarni Kuzatish

### PowerShell (real-time)

```powershell
Get-Content "logs\combined-$(Get-Date -Format 'yyyy-MM-dd').log" -Wait -Tail 50
```

### Cmd

```cmd
type logs\combined-2024-01-15.log
```

### API orqali (brauzerda)

```
http://localhost:4455/logs?lines=100&level=combined
```

---

## 10. Dev → Production O'tish

Haqiqiy backend tayyor bo'lganda:

```bash
# 1. .env ni asl holga qaytaring
copy .env.example .env
# API_URL va SOCKET_URL ni haqiqiy backend manziliga o'zgartiring

# 2. Qayta build qiling
npm run build

# 3. Test qiling
node dist/main.js test

# 4. Service o'rnating
node dist/main.js install
```

---

## 11. Tez-tez Uchraydigan Muammolar

### `ts-node` topilmadi

```bash
npm install   # avval paketlarni o'rnating
npm run dev   # keyin ishga tushiring
```

### Port 4455 band

```powershell
# Kim ishlatayotganini ko'rish
netstat -ano | findstr :4455

# Portni bo'shatish (PID bilan)
taskkill /PID <pid> /F
```

### Agent faollashtirilmadi, socket ulanmayapti

```bash
# Faollashtirish holatini tekshiring
curl http://localhost:4455/activation/status

# Config.dat ni o'chirib qayta faollashtiring
# (faqat dev uchun)
del "%APPDATA%\PrinterAgent\config.dat"
```

### Mock backend bilan printer:connected kelmayapti

Mock backend terminalida `s` tugmasini bosib ulangan agentlarni tekshiring.
Agar bo'sh bo'lsa — agentning socket URL'ini tekshiring (`.env` dagi `SOCKET_URL=http://localhost:3001`).

### Log fayl ko'rinmayapti

```bash
# logs/ papkasi mavjudmi?
ls logs/

# Agar yo'q bo'lsa — agent hali ishga tushmagan
# yoki LOG_DIR noto'g'ri ko'rsatilgan
```

---

## 12. Foydali Buyruqlar Jadvali

```bash
# ── Agent boshqarish ───────────────────────────
npm run dev                  # Dev rejimda ishga tushirish
npm run dev:watch            # Watch rejim (auto-restart)
npm run build                # TypeScript compile qilish
node dist/main.js test       # Test chek chiqarish
node dist/main.js logs       # Bugungi loglarni ko'rish

# ── API test (PowerShell) ──────────────────────
Invoke-RestMethod http://localhost:4455/status
Invoke-RestMethod http://localhost:4455/status/health
Invoke-RestMethod http://localhost:4455/printers
Invoke-RestMethod http://localhost:4455/printers/default
Invoke-RestMethod http://localhost:4455/activate/status
Invoke-RestMethod "http://localhost:4455/logs?lines=50"

# ── API test (curl/bash) ───────────────────────
curl http://localhost:4455/status
curl http://localhost:4455/printers
curl -X POST http://localhost:4455/printers/test-print \
     -H "Content-Type: application/json" -d "{}"
curl -X POST http://localhost:4455/activate \
     -H "Content-Type: application/json" -d "{\"code\":\"123456\"}"

# ── Windows Service (build qilingandan keyin) ──
node dist/main.js install    # Service o'rnatish
node dist/main.js uninstall  # Service o'chirish
node dist/main.js start      # Service ishga tushirish
node dist/main.js stop       # Service to'xtatish
node dist/main.js status     # Service holati
```

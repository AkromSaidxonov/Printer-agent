/**
 * Mock Backend Server — faqat development uchun
 *
 * Haqiqiy backend tayyor bo'lmaguncha shu server orqali
 * Printer Agent'ni to'liq test qilish mumkin.
 *
 * Ishga tushirish:
 *   node dev/mock-backend.js
 *
 * Keyin agent .env faylida:
 *   API_URL=http://localhost:3001
 *   SOCKET_URL=http://localhost:3001
 */

'use strict';

const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const crypto = require('crypto');
const readline = require('readline');

const PORT = 3001;

// ── Express setup ─────────────────────────────────────────────────────────────
const app = express();
app.use(express.json());

// Barcha so'rovlarni log qilish
app.use((req, _res, next) => {
  console.log(`\n[HTTP] ${req.method} ${req.path}`, JSON.stringify(req.body, null, 2));
  next();
});

// ── Fake JWT generator ────────────────────────────────────────────────────────
function makeToken(payload) {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', 'mock-secret').update(`${header}.${body}`).digest('base64url');
  return `${header}.${body}.${sig}`;
}

// ── Activation endpoint ───────────────────────────────────────────────────────
// POST /api/printer-agent/activate
app.post('/api/printer-agent/activate', (req, res) => {
  const { code, deviceId, systemInfo } = req.body;

  console.log('\n✅ ACTIVATION REQUEST:');
  console.log('  Code     :', code);
  console.log('  DeviceID :', deviceId);
  console.log('  Hostname :', systemInfo?.hostname);
  console.log('  Printers :', systemInfo?.printers?.map(p => p.name).join(', ') || 'none');

  // Istalgan 6 raqamli kodni qabul qiladi
  if (!code || code.length !== 6) {
    return res.status(404).json({ message: 'Invalid or expired activation code' });
  }

  const expiresAt = Date.now() + 24 * 60 * 60 * 1000; // 24 soat

  const token = makeToken({ deviceId, branchId: 'branch_001', exp: Math.floor(expiresAt / 1000) });
  const refreshToken = makeToken({ deviceId, type: 'refresh', exp: Math.floor((Date.now() + 30 * 24 * 60 * 60 * 1000) / 1000) });

  res.json({
    token,
    refreshToken,
    tokenExpiresAt: expiresAt,
    branchId: 'branch_001',
    printerId: 'printer_001',
    printerName: systemInfo?.printers?.[0]?.name || 'XPrinter XP-58',
  });
});

// ── Token refresh endpoint ────────────────────────────────────────────────────
app.post('/api/printer-agent/refresh-token', (req, res) => {
  console.log('\n🔄 TOKEN REFRESH REQUEST');
  const expiresAt = Date.now() + 24 * 60 * 60 * 1000;
  const token = makeToken({ refreshed: true, exp: Math.floor(expiresAt / 1000) });
  const refreshToken = makeToken({ type: 'refresh', exp: Math.floor((Date.now() + 30 * 24 * 60 * 60 * 1000) / 1000) });
  res.json({ token, refreshToken, tokenExpiresAt: expiresAt });
});

// ── HTTP server + Socket.IO ───────────────────────────────────────────────────
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*', methods: ['GET', 'POST'] },
});

// Ulangan agent'lar ro'yxati
const connectedAgents = new Map();

io.on('connection', (socket) => {
  console.log('\n🔌 SOCKET CONNECTED:', socket.id);
  console.log('   Auth:', JSON.stringify(socket.handshake.auth));

  // ── Inbound events ──────────────────────────────────────────────────────────
  socket.on('printer:connected', (data) => {
    connectedAgents.set(socket.id, data);
    console.log('\n📡 printer:connected');
    console.log('   DeviceID   :', data.deviceId);
    console.log('   BranchID   :', data.branchId);
    console.log('   PrinterID  :', data.printerId);
    console.log('   AgentVer   :', data.agentVersion);
    console.log('   Printers   :', data.systemInfo?.printers?.map(p => p.name).join(', '));
  });

  socket.on('printer:heartbeat', (data) => {
    console.log(`💓 printer:heartbeat | queue=${data.queueSize} | ready=${data.isReady} | ${data.timestamp}`);
  });

  socket.on('printer:printed', (data) => {
    console.log('\n✅ printer:printed');
    console.log('   JobID     :', data.jobId);
    console.log('   PrintedAt :', data.printedAt);
  });

  socket.on('printer:error', (data) => {
    console.log('\n❌ printer:error');
    console.log('   JobID    :', data.jobId);
    console.log('   Code     :', data.errorCode);
    console.log('   Message  :', data.errorMessage);
    console.log('   Attempts :', data.attempts);
  });

  socket.on('disconnect', (reason) => {
    connectedAgents.delete(socket.id);
    console.log('\n🔴 SOCKET DISCONNECTED:', socket.id, '|', reason);
  });
});

// ── Interactive CLI ───────────────────────────────────────────────────────────
function sendPrintJob(overrides = {}) {
  const agents = [...connectedAgents.keys()];
  if (agents.length === 0) {
    console.log('⚠️  Hech qanday agent ulanmagan');
    return;
  }

  const jobId = crypto.randomUUID();
  const job = {
    id: jobId,
    branchId: 'branch_001',
    printerId: 'printer_001',
    receiptType: 'SALE',
    copies: 1,
    priority: 5,
    createdAt: new Date().toISOString(),
    receiptData: {
      companyName: 'MEGA FOOD',
      address: "Toshkent sh., Chilonzor t., 5-uy",
      phone: '+998 90 123 45 67',
      website: 'www.megafood.uz',
      orderNumber: String(Math.floor(Math.random() * 9000) + 1000),
      cashierName: 'Aziz Karimov',
      createdAt: new Date().toLocaleString('uz-UZ'),
      items: [
        { name: 'Burger Classic', quantity: 2, unitPrice: 45000, totalPrice: 90000 },
        { name: 'Kartoshka fri (katta)', quantity: 1, unitPrice: 22000, totalPrice: 22000 },
        { name: 'Cola 0.5L', quantity: 3, unitPrice: 8000, totalPrice: 24000, discount: 2000 },
      ],
      totals: {
        subtotal: 136000,
        discount: 2000,
        vat: 0,
        total: 134000,
        paid: 150000,
        change: 16000,
      },
      customer: { name: 'Bobur Toshmatov', phone: '+998 91 234 56 78' },
      paymentMethod: 'CASH',
      qrCodeData: `https://megafood.uz/receipt/${jobId}`,
      footerMessage: "Xarid uchun rahmat! Yana keling!",
      openCashDrawer: false,
    },
    ...overrides,
  };

  console.log(`\n📤 printer:print yuborilmoqda... (jobId: ${job.id})`);
  io.emit('printer:print', { job });
}

function sendUpdateEvent() {
  console.log('\n📤 printer:update yuborilmoqda...');
  io.emit('printer:update', {
    version: '1.1.0',
    downloadUrl: 'http://localhost:3001/fake-update.exe',
    checksum: 'aabbccdd00112233aabbccdd00112233aabbccdd00112233aabbccdd00112233',
    checksumAlgorithm: 'sha256',
    releaseNotes: 'Bug fixes and performance improvements',
    mandatory: false,
  });
}

// Terminal buyruqlari
const rl = readline.createInterface({ input: process.stdin, output: process.stdout });

function showHelp() {
  console.log(`
┌─────────────────────────────────────────────┐
│         Mock Backend Buyruqlari             │
├─────────────────────────────────────────────┤
│  p  — Oddiy print job yuborish              │
│  r  — Qaytarish (REFUND) cheki yuborish     │
│  2  — 2 nusxa print job yuborish            │
│  u  — Update event yuborish (test)          │
│  s  — Ulangan agent'larni ko'rish           │
│  h  — Yordam                                │
│  q  — Chiqish                               │
└─────────────────────────────────────────────┘
`);
}

console.log(`
╔═══════════════════════════════════════════════╗
║        Mock Backend Server — Dev Mode         ║
╠═══════════════════════════════════════════════╣
║  HTTP  : http://localhost:${PORT}                ║
║  Socket: ws://localhost:${PORT}                  ║
╠═══════════════════════════════════════════════╣
║  Agent .env ga yozing:                        ║
║  API_URL=http://localhost:${PORT}                ║
║  SOCKET_URL=http://localhost:${PORT}             ║
╚═══════════════════════════════════════════════╝
`);

server.listen(PORT, () => {
  console.log(`✅ Mock backend ishga tushdi: http://localhost:${PORT}`);
  showHelp();
});

rl.on('line', (input) => {
  const cmd = input.trim().toLowerCase();
  switch (cmd) {
    case 'p': sendPrintJob(); break;
    case 'r': sendPrintJob({ receiptType: 'REFUND', receiptData: { ...{}, companyName: 'MEGA FOOD', orderNumber: 'REF-001', cashierName: 'Aziz', createdAt: new Date().toLocaleString('uz-UZ'), items: [{ name: 'Burger Classic', quantity: 1, unitPrice: 45000, totalPrice: 45000 }], totals: { subtotal: 45000, discount: 0, vat: 0, total: 45000 }, paymentMethod: 'CASH' } }); break;
    case '2': sendPrintJob({ copies: 2 }); break;
    case 'u': sendUpdateEvent(); break;
    case 's':
      console.log('\n📋 Ulangan agent\'lar:', connectedAgents.size);
      connectedAgents.forEach((data, id) => {
        console.log(`  ${id}: device=${data.deviceId} branch=${data.branchId}`);
      });
      break;
    case 'h': showHelp(); break;
    case 'q':
      console.log('Chiqilmoqda...');
      process.exit(0);
      break;
    default:
      if (cmd) console.log(`Noma'lum buyruq: "${cmd}". Yordam uchun "h" bosing.`);
  }
});

rl.on('close', () => process.exit(0));

/**
 * Bluetooth COM port detector + tester for XPrinter
 * Usage: node find-bt-port.js
 *
 * Lists all Bluetooth COM ports and tries to send a test print to each one.
 * The one that prints is your printer's port — set it as BT_COM_PORT in .env
 */
const { execSync, execFile } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');

function getBtPorts() {
  try {
    const out = execSync(
      'powershell -NoProfile -NonInteractive -Command "' +
      'Get-PnpDevice -PresentOnly -Class Ports | ' +
      'Where-Object { $_.DeviceID -match \'^BTHENUM\' -and $_.Status -eq \'OK\' } | ' +
      'Select-Object FriendlyName, DeviceID | ConvertTo-Json"',
      { encoding: 'utf8', timeout: 15000 }
    ).trim();
    if (!out) return [];
    const arr = JSON.parse(out.startsWith('[') ? out : `[${out}]`);
    const ports = [];
    for (const item of arr) {
      const m = item.FriendlyName?.match(/\((COM\d+)\)/);
      if (m) ports.push({ name: m[1], friendly: item.FriendlyName, id: item.DeviceID });
    }
    return ports;
  } catch (e) {
    console.error('Port listing failed:', e.message);
    return [];
  }
}

const testScript = `
param([string]$Port, [string]$FilePath)
try {
    $sp = New-Object System.IO.Ports.SerialPort($Port, 9600, [System.IO.Ports.Parity]::None, 8, [System.IO.Ports.StopBits]::One)
    $sp.WriteTimeout = 8000
    $sp.ReadTimeout  = 500
    $sp.Open()
    $bytes = [System.IO.File]::ReadAllBytes($FilePath)
    $sp.Write($bytes, 0, $bytes.Length)
    $sp.BaseStream.Flush()
    $sp.Close()
    Write-Host "PRINT_OK"
} catch {
    Write-Host "ERROR: $_"
}
`;

function buildTestData() {
  const cmds = [];
  const push = (...b) => b.forEach(x => cmds.push(x));
  const text = s => s.split('').forEach(c => push(c.charCodeAt(0)));
  push(0x1B, 0x40);
  push(0x1B, 0x61, 0x01);
  push(0x1B, 0x21, 0x30);
  text('TEST CHEK\n');
  push(0x1B, 0x21, 0x00);
  text('========================\n');
  push(0x1B, 0x61, 0x00);
  text('Printer Bluetooth orqali\n');
  text('muvaffaqiyatli ishlayapti!\n');
  text('\n\n\n\n');
  push(0x1D, 0x56, 0x00);
  return Buffer.from(cmds);
}

async function tryPort(port) {
  return new Promise(resolve => {
    const tag = Date.now();
    const dataFile = path.join(os.tmpdir(), `bttest_${tag}.prn`);
    const scriptFile = path.join(os.tmpdir(), `bttest_${tag}.ps1`);
    fs.writeFileSync(dataFile, buildTestData());
    fs.writeFileSync(scriptFile, testScript, 'utf8');

    execFile('powershell.exe', [
      '-NonInteractive', '-NoProfile', '-ExecutionPolicy', 'Bypass',
      '-File', scriptFile,
      '-Port', port,
      '-FilePath', dataFile,
    ], { timeout: 12000 }, (err, stdout, stderr) => {
      try { fs.unlinkSync(dataFile); } catch {}
      try { fs.unlinkSync(scriptFile); } catch {}
      const out = (stdout || '') + (stderr || '');
      resolve({ ok: out.includes('PRINT_OK'), output: out.trim() });
    });
  });
}

(async () => {
  console.log('\n=== XPrinter Bluetooth COM Port Finder ===\n');

  const ports = getBtPorts();
  if (ports.length === 0) {
    console.log('Bluetooth COM portlar topilmadi!');
    console.log('\nNima qilish kerak:');
    console.log('  1. Printer yoqilganligiga ishonch hosil qiling');
    console.log('  2. Windows Bluetooth sozlamalarida printer bilan pair qiling');
    console.log('  3. Pair qilgandan so\'ng bu skriptni qayta ishga tushiring');
    return;
  }

  console.log(`Topilgan Bluetooth COM portlar (${ports.length} ta):\n`);
  for (const p of ports) {
    console.log(`  ${p.name}: ${p.friendly}`);
    console.log(`         ${p.id}`);
  }
  console.log('');

  // Only test outgoing ports (VID& prefix = remote device ports = printer-side)
  const outgoing = ports.filter(p => p.id.includes('VID&'));
  const toTest = outgoing.length > 0 ? outgoing : ports;

  console.log(`Test uchun ${toTest.length} ta port sinab ko'rilmoqda...\n`);

  let found = null;
  for (const p of toTest) {
    process.stdout.write(`  ${p.name} sinab ko'rilmoqda... `);
    const result = await tryPort(p.name);
    if (result.ok) {
      console.log('✓ PRINTER TOPILDI! Chek chiqdi!');
      found = p.name;
      break;
    } else {
      const reason = result.output.includes('timeout') || result.output.includes('semaphore')
        ? 'timeout (printer ulangan emas yoki yoqilmagan)'
        : result.output.split('\n')[0] || 'ulanmadi';
      console.log(`✗ ${reason}`);
    }
  }

  console.log('');
  if (found) {
    console.log(`=== .env fayliga qo'shing: BT_COM_PORT=${found} ===`);
    console.log('');
    console.log('Keyin service restart qiling: npm run dev');
  } else {
    console.log('Hech bir portdan chek chiqmadi.');
    console.log('\nMuammo sabablari:');
    console.log('  • Printer yoqilmagan');
    console.log('  • Printer Bluetooth orqali bu kompyuterga ulanmagan');
    console.log('  • Printer allaqachon boshqa qurilmaga ulangan');
    console.log('\nEchim:');
    console.log('  1. Printer yoqing va Bluetooth modiga o\'tkazing');
    console.log('  2. Windows Bluetooth sozlamalarida XPrinter ni tanlang va "Connect" bosing');
    console.log('  3. Bu skriptni qayta ishga tushiring');
  }
})();

/**
 * Standalone test: sends a real ESC/POS receipt to XPrinter via usbprint.sys.
 * Run with: node test-usb-print.js
 * No Zadig, no driver changes needed.
 */
const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');

const USBPRINT_GUID = '{28d78fad-5a12-11d1-ae5b-0000f803a8c2}';
const VID = '1FC9';
const PID = '2016';

// Build a real ESC/POS test receipt
function buildTestReceipt() {
  const cmds = [];
  const push = (...bytes) => bytes.forEach(b => cmds.push(b));
  const text = (str) => str.split('').forEach(c => push(c.charCodeAt(0)));

  push(0x1B, 0x40);              // ESC @ - init
  push(0x1B, 0x61, 0x01);       // ESC a 1 - center
  push(0x1B, 0x21, 0x30);       // ESC ! - double height+width
  text('TEST CHEK\n');
  push(0x1B, 0x21, 0x00);       // normal
  text('========================\n');
  push(0x1B, 0x61, 0x00);       // left
  text('Mahsulot: Burger x2\n');
  text('Narxi:    50,000 so\'m\n');
  text('------------------------\n');
  push(0x1B, 0x61, 0x01);       // center
  push(0x1B, 0x21, 0x10);       // bold
  text('JAMI: 50,000 so\'m\n');
  push(0x1B, 0x21, 0x00);       // normal
  text('\n');
  text('Printer ishlamoqda!\n');
  text('\n\n\n\n');
  push(0x1D, 0x56, 0x00);       // GS V 0 - full cut

  return Buffer.from(cmds);
}

const cs = [
  'using System;',
  'using System.Runtime.InteropServices;',
  'public static class UsbTest {',
  '    [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)]',
  '    static extern IntPtr CreateFileW(string n,uint acc,uint share,IntPtr sa,uint cd,uint fl,IntPtr t);',
  '    [DllImport("kernel32.dll", SetLastError=true)]',
  '    static extern bool WriteFile(IntPtr h,byte[] b,uint n,out uint w,IntPtr ov);',
  '    [DllImport("kernel32.dll", SetLastError=true)]',
  '    static extern bool CloseHandle(IntPtr h);',
  '    static readonly IntPtr BAD = new IntPtr(-1L);',
  '    public static void Write(string p, byte[] d) {',
  '        IntPtr h = CreateFileW(p,0x40000000u,3u,IntPtr.Zero,3u,0u,IntPtr.Zero);',
  '        if(h==BAD) throw new Exception("CreateFile err="+Marshal.GetLastWin32Error()+" path="+p);',
  '        try { uint w; if(!WriteFile(h,d,(uint)d.Length,out w,IntPtr.Zero)) throw new Exception("WriteFile err="+Marshal.GetLastWin32Error()); }',
  '        finally { CloseHandle(h); }',
  '    }',
  '}',
].join('\r\n');

const ps = [
  '$guid = "' + USBPRINT_GUID + '"',
  '$base = "HKLM:\\\\SYSTEM\\\\CurrentControlSet\\\\Control\\\\DeviceClasses\\\\$guid"',
  '$entry = Get-ChildItem $base -ErrorAction Stop | Where-Object { $_.PSChildName -match "VID_' + VID + '.*PID_' + PID + '" } | Select-Object -First 1',
  'if(-not $entry){ Write-Error "Device not found"; exit 1 }',
  '$devPath = "\\\\?\\\\" + $entry.PSChildName.Substring(4)',
  'Write-Host "Device path: $devPath"',
  'Add-Type -TypeDefinition @\'',
  cs,
  '\'@',
  '$bytes = [System.IO.File]::ReadAllBytes($args[0])',
  '[UsbTest]::Write($devPath,$bytes)',
  'Write-Host "PRINT_OK"',
].join('\r\n');

const tag = Date.now();
const dataFile = path.join(os.tmpdir(), `test_${tag}.prn`);
const scriptFile = path.join(os.tmpdir(), `test_${tag}.ps1`);

const data = buildTestReceipt();
fs.writeFileSync(dataFile, data);
fs.writeFileSync(scriptFile, ps, 'utf8');

console.log('Sending', data.length, 'bytes to XPrinter via usbprint.sys...');

execFile('powershell.exe', [
  '-NonInteractive', '-NoProfile', '-ExecutionPolicy', 'Bypass',
  '-File', scriptFile, dataFile,
], { timeout: 30000 }, (err, stdout, stderr) => {
  try { fs.unlinkSync(dataFile); } catch {}
  try { fs.unlinkSync(scriptFile); } catch {}

  if (err) { console.error('ERROR:', err.message); process.exit(1); }
  if (stderr && stderr.trim()) { console.error('STDERR:', stderr.trim()); process.exit(1); }
  console.log('STDOUT:', stdout.trim());
  if (stdout.includes('PRINT_OK')) {
    console.log('\n✓ Muvaffaqiyat! Agar printer kesmasa — tekshiring: qog\'oz bor, printer yoqiq.');
  } else {
    console.log('\n? Noma\'lum natija');
  }
});

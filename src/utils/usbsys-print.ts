import { execFile } from 'child_process';
import fs from 'fs';
import path from 'path';
import os from 'os';
import { promisify } from 'util';

const execFileAsync = promisify(execFile);

/**
 * Sends raw ESC/POS bytes directly to a USB printer through usbprint.sys.
 *
 * Strategy:
 *   1. Look up the Win32 device path from the registry using the printer's VID/PID.
 *      The USBPRINT device class GUID {28d78fad-5a12-11d1-ae5b-0000f803a8c2} exposes
 *      one entry per USB printer regardless of which Windows printer driver is installed.
 *   2. Open the device path with CreateFile (bypasses the Windows Spooler completely).
 *   3. Write raw bytes with WriteFile — usbprint.sys forwards them to the USB bulk-OUT
 *      endpoint without passing through any language monitor or port monitor.
 *
 * This is why it works even with Seagull V3 / Dynamic Print Monitor installed:
 * those components only intercept Spooler jobs; WriteFile on the device path never
 * enters the Spooler at all.
 *
 * Requirements: printer connected, Windows usbprint.sys active (default on Windows).
 * No driver changes, no Zadig, no WinUSB needed.
 */

const USBPRINT_GUID = '{28d78fad-5a12-11d1-ae5b-0000f803a8c2}';

function buildScript(): string {
  // C# code that opens the device path and writes raw bytes via kernel32.
  const cs = [
    'using System;',
    'using System.Runtime.InteropServices;',
    'public static class UsbSysPrint {',
    '    [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)]',
    '    static extern IntPtr CreateFileW(string n,uint acc,uint share,IntPtr sa,uint cd,uint fl,IntPtr t);',
    '    [DllImport("kernel32.dll", SetLastError=true)]',
    '    static extern bool WriteFile(IntPtr h,byte[] b,uint n,out uint w,IntPtr ov);',
    '    [DllImport("kernel32.dll", SetLastError=true)]',
    '    static extern bool CloseHandle(IntPtr h);',
    '    static readonly IntPtr BAD = new IntPtr(-1L);',
    '    public static void Write(string devPath, byte[] data) {',
    '        IntPtr h = CreateFileW(devPath, 0x40000000u, 3u, IntPtr.Zero, 3u, 0u, IntPtr.Zero);',
    '        if (h == BAD) throw new Exception("CreateFile err=" + Marshal.GetLastWin32Error() + " path=" + devPath);',
    '        try {',
    '            uint w;',
    '            if (!WriteFile(h, data, (uint)data.Length, out w, IntPtr.Zero))',
    '                throw new Exception("WriteFile err=" + Marshal.GetLastWin32Error());',
    '        } finally { CloseHandle(h); }',
    '    }',
    '}',
  ].join('\r\n');

  // PowerShell script: find device path from registry, then call the C# helper.
  // Registry key name encodes the Win32 path: ##?#USB#VID_...#SN#{GUID}
  //   -> replace leading ##?# with \\?\ to get the CreateFile-compatible path.
  const ps = [
    'param([string]$VidPid, [string]$FilePath)',
    '',
    '$guid = "' + USBPRINT_GUID + '"',
    '$base = "HKLM:\\SYSTEM\\CurrentControlSet\\Control\\DeviceClasses\\$guid"',
    '$entry = Get-ChildItem $base -ErrorAction Stop |',
    '         Where-Object { $_.PSChildName -match $VidPid } |',
    '         Select-Object -First 1',
    'if (-not $entry) {',
    '    Write-Error "USB device $VidPid not found in USBPRINT class registry"',
    '    exit 1',
    '}',
    // Registry key: ##?#USB#VID_...#SN#{GUID}  →  \\?\USB#VID_...#SN#{GUID}
    '$devPath = "\\\\?\\" + $entry.PSChildName.Substring(4)',
    '',
    'Add-Type -TypeDefinition @\'',
    cs,
    '\'@',
    '',
    '$bytes = [System.IO.File]::ReadAllBytes($FilePath)',
    'try {',
    '    [UsbSysPrint]::Write($devPath, $bytes)',
    '    Write-Host "PRINT_OK"',
    '} catch {',
    '    Write-Error $_.Exception.Message',
    '    exit 1',
    '}',
  ].join('\r\n');

  return ps;
}

export async function printRawViaUsbSys(
  vidHex: string,
  pidHex: string,
  data: Buffer,
  timeoutMs = 30_000,
): Promise<void> {
  // Search pattern for the registry key, e.g. "VID_1FC9&PID_2016"
  const vidPid = `VID_${vidHex.toUpperCase()}&PID_${pidHex.toUpperCase()}`;

  const tag = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const tmpDir = os.tmpdir();
  const dataFile = path.join(tmpDir, `receipt_${tag}.prn`);
  const scriptFile = path.join(tmpDir, `usbsys_${tag}.ps1`);

  try {
    fs.writeFileSync(dataFile, data);
    fs.writeFileSync(scriptFile, buildScript(), 'utf8');

    const { stdout, stderr } = await execFileAsync(
      'powershell.exe',
      [
        '-NonInteractive',
        '-NoProfile',
        '-ExecutionPolicy', 'Bypass',
        '-File', scriptFile,
        '-VidPid', vidPid,
        '-FilePath', dataFile,
      ],
      { timeout: timeoutMs },
    );

    if (stderr && stderr.trim()) throw new Error(stderr.trim());
    if (!stdout.includes('PRINT_OK')) throw new Error(`Unexpected output: ${stdout.trim()}`);
  } finally {
    for (const f of [dataFile, scriptFile]) {
      try { fs.unlinkSync(f); } catch { /* non-fatal */ }
    }
  }
}

import { execFile } from 'child_process';
import fs from 'fs';
import path from 'path';
import os from 'os';
import { promisify } from 'util';

const execFileAsync = promisify(execFile);

/**
 * Sends raw ESC/POS bytes to a COM port (Bluetooth SPP or serial USB).
 * Uses .NET System.IO.Ports.SerialPort — reliable on Windows for any baud rate.
 * Bluetooth SPP ignores baud rate (the BT stack handles it), so 9600 is fine.
 */

function buildComScript(): string {
  const ps = [
    'param([string]$Port, [string]$FilePath)',
    'try {',
    '    $sp = New-Object System.IO.Ports.SerialPort($Port, 9600, [System.IO.Ports.Parity]::None, 8, [System.IO.Ports.StopBits]::One)',
    '    $sp.WriteTimeout = 10000',
    '    $sp.ReadTimeout  = 500',
    '    $sp.Open()',
    '    $bytes = [System.IO.File]::ReadAllBytes($FilePath)',
    '    $sp.Write($bytes, 0, $bytes.Length)',
    '    $sp.BaseStream.Flush()',
    '    Start-Sleep -Milliseconds 2000',
    '    $sp.Close()',
    '    Write-Host "PRINT_OK"',
    '} catch {',
    '    Write-Error $_.Exception.Message',
    '    exit 1',
    '}',
  ].join('\r\n');
  return ps;
}

export async function printViaComPort(
  comPort: string,
  data: Buffer,
  timeoutMs = 30_000,
): Promise<void> {
  const tag = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const tmpDir = os.tmpdir();
  const dataFile = path.join(tmpDir, `receipt_${tag}.prn`);
  const scriptFile = path.join(tmpDir, `comportprint_${tag}.ps1`);

  try {
    fs.writeFileSync(dataFile, data);
    fs.writeFileSync(scriptFile, buildComScript(), 'utf8');

    const { stdout, stderr } = await execFileAsync(
      'powershell.exe',
      [
        '-NonInteractive', '-NoProfile', '-ExecutionPolicy', 'Bypass',
        '-File', scriptFile,
        '-Port', comPort,
        '-FilePath', dataFile,
      ],
      { timeout: timeoutMs },
    );

    if (stderr && stderr.trim()) throw new Error(stderr.trim());
    if (!stdout.includes('PRINT_OK')) throw new Error(`COM port output: ${stdout.trim()}`);
  } finally {
    for (const f of [dataFile, scriptFile]) {
      try { fs.unlinkSync(f); } catch { /* non-fatal */ }
    }
  }
}

/**
 * Returns all Bluetooth SPP COM port names currently registered in Windows.
 * These are candidates for a Bluetooth-connected printer.
 */
export function getBluetoothComPorts(): string[] {
  try {
    // Read from the registry: BTHENUM COM port entries
    const result = require('child_process').execSync(
      'powershell -NoProfile -NonInteractive -Command "' +
      'Get-PnpDevice -PresentOnly -Class Ports | ' +
      'Where-Object { $_.DeviceID -match \'^BTHENUM\' } | ' +
      'ForEach-Object { $_.FriendlyName } | ' +
      'ForEach-Object { if ($_ -match \'\\(COM(\\d+)\\)\') { $Matches[0].Trim(\'(\',\')\') } }"',
      { encoding: 'utf8', timeout: 10000 },
    ).trim();
    if (!result) return [];
    return result.split('\n').map((s: string) => s.trim()).filter(Boolean);
  } catch {
    return [];
  }
}

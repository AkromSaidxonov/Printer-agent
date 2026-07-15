import { execFile } from 'child_process';
import fs from 'fs';
import path from 'path';
import os from 'os';
import { promisify } from 'util';

const execFileAsync = promisify(execFile);

/**
 * Sends raw ESC/POS bytes to a Windows printer.
 *
 * Problem: GDI-based drivers (Seagull V3, XPrinter, etc.) install a language
 * monitor that intercepts every Spooler job and discards RAW bytes that were
 * not rendered by their own GDI pipeline.
 *
 * Solution: detect the language monitor, then auto-install a "Generic / Text
 * Only" printer on the same physical port.  That driver has NO language
 * monitor, so RAW bytes flow straight to the USB/LAN port monitor and reach
 * the printer unchanged.
 *
 *   With Seagull driver:
 *     Our code → Spooler → [Seagull monitor – discards RAW] → printer ✗
 *
 *   With Generic printer on same port:
 *     Our code → Spooler → (no monitor) → usbmon → printer ✓
 */

// ---------------------------------------------------------------------------
// Build the PowerShell script as a string array so the TypeScript compiler
// never sees backticks, ${...}, or other characters that would be mis-parsed
// inside a template literal.
// ---------------------------------------------------------------------------
function buildPrintScript(): string {
  const cs = [
    'using System;',
    'using System.Runtime.InteropServices;',
    '',
    'public class WinSpooler {',
    '    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Ansi)]',
    '    public class DOCINFOA {',
    '        [MarshalAs(UnmanagedType.LPStr)] public string pDocName;',
    '        [MarshalAs(UnmanagedType.LPStr)] public string pOutputFile;',
    '        [MarshalAs(UnmanagedType.LPStr)] public string pDataType;',
    '    }',
    '    [DllImport("winspool.drv", CharSet=CharSet.Ansi, SetLastError=true)]',
    '    public static extern bool OpenPrinter(string n, out IntPtr h, IntPtr d);',
    '    [DllImport("winspool.drv", SetLastError=true)]',
    '    public static extern bool ClosePrinter(IntPtr h);',
    '    [DllImport("winspool.drv", CharSet=CharSet.Ansi, SetLastError=true)]',
    '    public static extern int StartDocPrinter(IntPtr h, int lv,',
    '        [In, MarshalAs(UnmanagedType.LPStruct)] DOCINFOA di);',
    '    [DllImport("winspool.drv", SetLastError=true)]',
    '    public static extern bool EndDocPrinter(IntPtr h);',
    '    [DllImport("winspool.drv", SetLastError=true)]',
    '    public static extern bool StartPagePrinter(IntPtr h);',
    '    [DllImport("winspool.drv", SetLastError=true)]',
    '    public static extern bool EndPagePrinter(IntPtr h);',
    '    [DllImport("winspool.drv", SetLastError=true)]',
    '    public static extern bool WritePrinter(IntPtr h, IntPtr p, int n, out int w);',
    '',
    '    public static void PrintRaw(string name, byte[] data) {',
    '        IntPtr hp = IntPtr.Zero;',
    '        if (!OpenPrinter(name, out hp, IntPtr.Zero))',
    '            throw new Exception("OpenPrinter failed Win32Error=" + Marshal.GetLastWin32Error());',
    '        try {',
    '            var di = new DOCINFOA { pDocName = "ESC/POS Receipt", pDataType = "RAW" };',
    '            if (StartDocPrinter(hp, 1, di) == 0)',
    '                throw new Exception("StartDocPrinter failed Win32Error=" + Marshal.GetLastWin32Error());',
    '            try {',
    '                if (!StartPagePrinter(hp))',
    '                    throw new Exception("StartPagePrinter failed Win32Error=" + Marshal.GetLastWin32Error());',
    '                try {',
    '                    IntPtr ptr = Marshal.AllocCoTaskMem(data.Length);',
    '                    try {',
    '                        Marshal.Copy(data, 0, ptr, data.Length);',
    '                        int w = 0;',
    '                        if (!WritePrinter(hp, ptr, data.Length, out w))',
    '                            throw new Exception("WritePrinter failed Win32Error=" + Marshal.GetLastWin32Error());',
    '                    } finally { Marshal.FreeCoTaskMem(ptr); }',
    '                } finally { EndPagePrinter(hp); }',
    '            } finally { EndDocPrinter(hp); }',
    '        } finally { ClosePrinter(hp); }',
    '    }',
    '}',
  ].join('\n');

  const ps = [
    'param([string]$PrinterName, [string]$FilePath)',
    '',
    'Add-Type -TypeDefinition @"',
    cs,
    '"@',
    '',
    '# ------------------------------------------------------------------',
    '# Step 1: detect language monitor on the driver.',
    '# Drivers like Seagull V3 install a monitor that silently discards',
    '# RAW ESC/POS jobs.  We bypass this by printing through a Generic',
    '# printer that has no monitor, installed on the same physical port.',
    '# ------------------------------------------------------------------',
    '$targetPrinter = $PrinterName',
    '',
    'try {',
    '    # WMI driver name is "<PrinterName>,<version>,<env>"',
    '    $wmiDriver = Get-WmiObject Win32_PrinterDriver |',
    '        Where-Object { $_.Name -like ($PrinterName + ",*") } |',
    '        Select-Object -First 1',
    '',
    '    if ($wmiDriver -and $wmiDriver.MonitorName) {',
    '        $genericName = $PrinterName + " [RAW]"',
    '        $portName    = (Get-Printer -Name $PrinterName).PortName',
    '        # Get-Printer -Name treats [] as wildcards, so use Where-Object -eq for exact match',
    '        $existing    = Get-Printer | Where-Object { $_.Name -eq $genericName } | Select-Object -First 1',
    '',
    '        if ($existing) {',
    '            # Port can change after USB reconnect – keep it in sync',
    '            if ($existing.PortName -ne $portName) {',
    '                Set-Printer -Name $genericName -PortName $portName',
    '                Write-Host "INFO:port updated to $portName"',
    '            }',
    '        } else {',
    '            # Install the Generic driver from the Windows inbox store',
    '            if (-not (Get-PrinterDriver -Name "Generic / Text Only" -ErrorAction SilentlyContinue)) {',
    '                Add-PrinterDriver -Name "Generic / Text Only"',
    '            }',
    '            Add-Printer -Name $genericName -DriverName "Generic / Text Only" -PortName $portName',
    '            Write-Host "INFO:created $genericName on $portName"',
    '        }',
    '        $targetPrinter = $genericName',
    '    }',
    '} catch {',
    '    Write-Host "WARN:auto-setup failed ($($_.Exception.Message)) - falling back to $PrinterName"',
    '}',
    '',
    '# ------------------------------------------------------------------',
    '# Step 2: send ESC/POS bytes via Spooler RAW to $targetPrinter.',
    '# Generic/Text Only has no language monitor so bytes reach the port',
    '# monitor (usbmon.dll) unmodified.',
    '# ------------------------------------------------------------------',
    'try {',
    '    $bytes = [System.IO.File]::ReadAllBytes($FilePath)',
    '    [WinSpooler]::PrintRaw($targetPrinter, $bytes)',
    '    Write-Host "PRINT_OK"',
    '} catch {',
    '    Write-Error $_.Exception.Message',
    '    exit 1',
    '}',
  ];

  return ps.join('\r\n');
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------
export async function printRawToWindowsPrinter(
  printerName: string,
  data: Buffer,
  timeoutMs = 30_000,
): Promise<void> {
  const tag        = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const tmpDir     = os.tmpdir();
  const dataFile   = path.join(tmpDir, `receipt_${tag}.prn`);
  const scriptFile = path.join(tmpDir, `winprint_${tag}.ps1`);

  try {
    fs.writeFileSync(dataFile, data);
    fs.writeFileSync(scriptFile, buildPrintScript(), 'utf8');

    const { stdout, stderr } = await execFileAsync(
      'powershell.exe',
      [
        '-NonInteractive',
        '-NoProfile',
        '-ExecutionPolicy', 'Bypass',
        '-File', scriptFile,
        '-PrinterName', printerName,
        '-FilePath', dataFile,
      ],
      { timeout: timeoutMs },
    );

    if (stderr && stderr.trim()) {
      throw new Error(stderr.trim());
    }
    if (!stdout.includes('PRINT_OK')) {
      throw new Error(`Unexpected output: ${stdout.trim()}`);
    }
  } finally {
    for (const f of [dataFile, scriptFile]) {
      try { fs.unlinkSync(f); } catch { /* non-fatal */ }
    }
  }
}

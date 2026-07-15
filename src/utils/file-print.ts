import { execFile } from 'child_process';
import { promisify } from 'util';
import fs from 'fs';
import path from 'path';
import os from 'os';
import https from 'https';
import http from 'http';

const execFileAsync = promisify(execFile);

/** Downloads a file from URL to a temp path. Returns the local file path. */
export function downloadFile(url: string, timeoutMs = 30_000): Promise<string> {
  return new Promise((resolve, reject) => {
    const ext = path.extname(new URL(url).pathname) || '.bin';
    const tmpPath = path.join(os.tmpdir(), `printfile_${Date.now()}${ext}`);
    const file = fs.createWriteStream(tmpPath);

    const proto = url.startsWith('https') ? https : http;
    const req = proto.get(url, { timeout: timeoutMs }, (res) => {
      if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        file.close();
        fs.unlink(tmpPath, () => {});
        resolve(downloadFile(res.headers.location as string, timeoutMs));
        return;
      }
      if (res.statusCode && res.statusCode !== 200) {
        file.close();
        fs.unlink(tmpPath, () => {});
        reject(new Error(`HTTP ${res.statusCode} downloading file`));
        return;
      }
      res.pipe(file);
      file.on('finish', () => { file.close(); resolve(tmpPath); });
      file.on('error', (err) => { fs.unlink(tmpPath, () => {}); reject(err); });
    });

    req.on('error', (err) => { fs.unlink(tmpPath, () => {}); reject(err); });
    req.on('timeout', () => { req.destroy(); reject(new Error('Download timeout')); });
  });
}

/**
 * Prints a file via Windows ShellExecute.
 * Works for PDF, DOCX, images — anything with a registered "PrintTo" verb.
 * Uses the specified printer name, or the Windows default printer if omitted.
 */
export async function printFileViaWindows(
  filePath: string,
  printerName?: string,
  copies = 1,
  timeoutMs = 120_000,
): Promise<void> {
  const n = Math.max(1, Math.min(copies, 10));
  const escaped = filePath.replace(/'/g, "''");

  // PrintTo verb sends directly to named printer without dialog.
  // Print verb uses default printer but may show dialog on some apps.
  const printCmd = printerName
    ? `Start-Process -FilePath '${escaped}' -Verb PrintTo -ArgumentList '"${printerName}"' -Wait -WindowStyle Hidden`
    : `Start-Process -FilePath '${escaped}' -Verb Print -Wait -WindowStyle Hidden`;

  const loopCmd = n === 1 ? printCmd : `1..${n} | ForEach-Object { ${printCmd} }`;

  const { stderr } = await execFileAsync(
    'powershell.exe',
    ['-NonInteractive', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', loopCmd],
    { timeout: timeoutMs },
  );

  if (stderr && stderr.trim()) throw new Error(stderr.trim());
}

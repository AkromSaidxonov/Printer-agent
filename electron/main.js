'use strict';

const { app } = require('electron');
const path = require('path');
const { spawn, execSync } = require('child_process');
const fs = require('fs');

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
}

app.on('ready', () => {
  const args = process.argv.slice(2);

  if (args.includes('--uninstall-service')) {
    runInstall('uninstall', () => app.quit());
    return;
  }

  // Install Windows Service then quit — service runs on every boot automatically.
  runInstall('install', () => app.quit());
});

app.on('window-all-closed', () => {});

function findNode() {
  // 1. Try where.exe
  try {
    const p = execSync('where node', { encoding: 'utf8', timeout: 5000 })
      .trim().split('\n')[0].trim();
    if (p && fs.existsSync(p)) return p;
  } catch {}

  // 2. Known install locations
  const candidates = [
    'C:\\Program Files\\nodejs\\node.exe',
    'C:\\Program Files (x86)\\nodejs\\node.exe',
    process.env['ProgramFiles'] + '\\nodejs\\node.exe',
  ];
  for (const c of candidates) {
    try { if (fs.existsSync(c)) return c; } catch {}
  }

  return 'node';
}

function runInstall(command, onExit) {
  // With asar:false, app files are at resources/app/ (not inside an archive)
  // __dirname = <install>\resources\app\electron\
  const appRoot   = path.join(__dirname, '..');          // resources/app/
  const agentMain = path.join(appRoot, 'dist', 'main.js');
  const nodeExe   = findNode();

  if (!fs.existsSync(agentMain)) {
    console.error('[Electron] dist/main.js not found at:', agentMain);
    app.quit();
    return;
  }

  console.log('[Electron] node:', nodeExe);
  console.log('[Electron] script:', agentMain);
  console.log('[Electron] command:', command);

  const child = spawn(nodeExe, [agentMain, command], {
    stdio: 'inherit',
    windowsHide: true,
    cwd: appRoot,           // dotenv finds .env here
    env: { ...process.env, NODE_ENV: 'production' },
  });

  child.on('exit', code => {
    if (code !== 0) console.error(`[Electron] "${command}" exited ${code}`);
    onExit();
  });

  child.on('error', err => {
    console.error('[Electron] spawn error:', err.message);
    onExit();
  });
}

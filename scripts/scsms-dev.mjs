import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const npmBin = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const IS_WIN = process.platform === 'win32';

function prefixStream(stream, label, target) {
  let buffer = '';
  stream.setEncoding('utf8');
  stream.on('data', (chunk) => {
    buffer += chunk;
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? '';
    for (const line of lines) {
      if (line.length > 0) {
        target.write(`${line.startsWith(label) ? line : `${label} ${line}`}\n`);
      }
    }
  });
  stream.on('end', () => {
    if (buffer.length > 0) {
      target.write(`${buffer.startsWith(label) ? buffer : `${label} ${buffer}`}\n`);
      buffer = '';
    }
  });
}

function killProcessTree(pid) {
  if (!pid) return;
  try {
    if (IS_WIN) {
      execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' });
    } else {
      process.kill(pid, 'SIGTERM');
    }
  } catch {
    // Process already exited cleanly
  }
}

function reclaimPortsWin(ports) {
  try {
    const cmd = `Get-NetTCPConnection -LocalPort ${ports.join(',')} -State Listen -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess -Unique`;
    const out = execFileSync('powershell.exe', ['-NoProfile', '-Command', cmd], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    if (!out) return;
    const pids = out
      .split(/\r?\n/)
      .map((s) => Number(s.trim()))
      .filter((n) => Number.isInteger(n) && n > 0 && n !== process.pid);
    for (const pid of pids) {
      console.log(`[SC-SMS] Clearing stale process (PID ${pid}) on port ${ports.join('/')}...`);
      killProcessTree(pid);
    }
  } catch {
    // Ignore port probe errors cleanly
  }
}

async function waitForReady() {
  const deadline = Date.now() + 30_000;
  let backendInfo = null;
  let frontendOk = false;

  while (Date.now() < deadline && !shuttingDown) {
    if (!backendInfo) {
      try {
        const res = await fetch('http://127.0.0.1:5000/api/health');
        if (res.ok) backendInfo = await res.json();
      } catch {
        // Backend still booting
      }
    }
    if (!frontendOk) {
      try {
        const res = await fetch('http://127.0.0.1:5173/');
        if (res.ok) frontendOk = true;
      } catch {
        // Vite still booting
      }
    }
    if (backendInfo && frontendOk) {
      console.log('');
      console.log('===============================================================');
      console.log('  SC-SMS Running Cleanly (Client + Server Ready)');
      console.log('  Frontend : http://127.0.0.1:5173  (or http://localhost:5173)');
      console.log('  Backend  : http://127.0.0.1:5000/api/health');
      console.log(`  Database : ${backendInfo.database_connected ? 'Connected to Supabase PostgreSQL' : 'Configured (Check .env)'}`);
      console.log('===============================================================');
      console.log('');
      return;
    }
    await new Promise((r) => setTimeout(r, 600));
  }
}

if (!fs.existsSync(path.join(ROOT_DIR, '.env'))) {
  console.warn('[SC-SMS] Warning: .env file not found at repository root. Copy .env.example to .env and configure Supabase keys.');
}

if (IS_WIN) {
  reclaimPortsWin([5000, 5173]);
}

function startWorker(name, cwdRel) {
  const child = IS_WIN
    ? spawn(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', `${npmBin} run dev`], {
        cwd: path.join(ROOT_DIR, cwdRel),
        env: process.env,
        shell: false,
        stdio: ['ignore', 'pipe', 'pipe'],
      })
    : spawn(npmBin, ['run', 'dev'], {
        cwd: path.join(ROOT_DIR, cwdRel),
        env: process.env,
        shell: false,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
  prefixStream(child.stdout, `[${name}]`, process.stdout);
  prefixStream(child.stderr, `[${name}]`, process.stderr);
  return child;
}

console.log('[SC-SMS] Launching Express/TS backend (:5000) and Vite/React frontend (:5173)...');
const backendProc = startWorker('BACKEND', 'backend');
const frontendProc = startWorker('FRONTEND', 'frontend');
const children = [backendProc, frontendProc];

let shuttingDown = false;
function shutdown(code = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const child of children) {
    if (child.pid) killProcessTree(child.pid);
  }
  setTimeout(() => process.exit(code), 400).unref();
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));

for (const [label, proc] of [
  ['BACKEND', backendProc],
  ['FRONTEND', frontendProc],
]) {
  proc.on('exit', (code, signal) => {
    if (!shuttingDown) {
      console.error(`[SC-SMS] ${label} exited (code=${code}, signal=${signal}). Stopping...`);
      shutdown(code ?? 1);
    }
  });
}

void waitForReady();

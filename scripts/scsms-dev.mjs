import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const npmBin = process.platform === 'win32' ? 'npm.cmd' : 'npm';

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

function startWorker(name, cwdRel) {
  const child = spawn(npmBin, ['run', 'dev'], {
    cwd: path.join(ROOT_DIR, cwdRel),
    env: process.env,
    shell: process.platform === 'win32',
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
    if (!child.killed && child.exitCode === null) child.kill('SIGTERM');
  }
  setTimeout(() => {
    for (const child of children) {
      if (!child.killed && child.exitCode === null) child.kill('SIGKILL');
    }
    process.exit(code);
  }, 800).unref();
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

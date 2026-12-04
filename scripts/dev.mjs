import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

function prefixStream(stream, label, target) {
  let buffer = '';
  stream.setEncoding('utf8');
  stream.on('data', (chunk) => {
    buffer += chunk;
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? '';
    for (const line of lines) {
      if (line.length > 0) {
        const text = line.startsWith(`${label} `) ? line : `${label} ${line}`;
        target.write(`${text}\n`);
      }
    }
  });
  stream.on('end', () => {
    if (buffer.length > 0) {
      const text = buffer.startsWith(`${label} `) ? buffer : `${label} ${buffer}`;
      target.write(`${text}\n`);
      buffer = '';
    }
  });
}

function startWorker(name, scriptRelPath, cwdRelPath) {
  const child = spawn(process.execPath, [path.join(ROOT_DIR, scriptRelPath)], {
    cwd: path.join(ROOT_DIR, cwdRelPath),
    env: process.env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  prefixStream(child.stdout, `[${name}]`, process.stdout);
  prefixStream(child.stderr, `[${name}]`, process.stderr);
  return child;
}

console.log('[DEV] Launching Sports Management System (server + client)...');

const serverProc = startWorker('SERVER', path.join('server', 'dev.mjs'), 'server');
const clientProc = startWorker('CLIENT', path.join('client', 'dev.mjs'), 'client');
const children = [serverProc, clientProc];

let shuttingDown = false;
function shutdown(code = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const child of children) {
    if (!child.killed && child.exitCode === null) {
      child.kill('SIGTERM');
    }
  }
  setTimeout(() => {
    for (const child of children) {
      if (!child.killed && child.exitCode === null) {
        child.kill('SIGKILL');
      }
    }
    process.exit(code);
  }, 800).unref();
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));

for (const [label, proc] of [
  ['SERVER', serverProc],
  ['CLIENT', clientProc],
]) {
  proc.on('exit', (code, signal) => {
    if (!shuttingDown) {
      console.error(`[DEV] ${label} exited (code=${code}, signal=${signal}). Stopping remaining process...`);
      shutdown(code ?? 1);
    }
  });
}

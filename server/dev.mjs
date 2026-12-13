import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

function collectPythonPath() {
  const sep = process.platform === 'win32' ? ';' : ':';
  const candidates = [
    path.join(ROOT_DIR, '.pylibs'),
    path.join(__dirname, '.pylibs'),
    __dirname,
  ].filter((p) => fs.existsSync(p));

  const existing = process.env.PYTHONPATH ? process.env.PYTHONPATH.split(sep).filter(Boolean) : [];
  return [...new Set([...candidates, ...existing])].join(sep);
}

function listPythonCandidates() {
  const list = [];
  if (process.env.PYTHON_BIN) {
    list.push(process.env.PYTHON_BIN);
  }

  const localVenvPy =
    process.platform === 'win32'
      ? path.join(ROOT_DIR, '.venv', 'Scripts', 'python.exe')
      : path.join(ROOT_DIR, '.venv', 'bin', 'python');
  if (fs.existsSync(localVenvPy)) {
    list.push(localVenvPy);
  }

  if (process.platform === 'win32' && process.env.APPDATA) {
    const uvPyRoot = path.join(process.env.APPDATA, 'uv', 'python');
    if (fs.existsSync(uvPyRoot)) {
      const uvEntries = fs
        .readdirSync(uvPyRoot, { withFileTypes: true })
        .filter((e) => e.isDirectory() && !e.isSymbolicLink() && /^cpython-\d+\.\d+\.\d+/i.test(e.name))
        .sort((a, b) => {
          const a313 = a.name.startsWith('cpython-3.13.') ? 0 : 1;
          const b313 = b.name.startsWith('cpython-3.13.') ? 0 : 1;
          return a313 - b313 || b.name.localeCompare(a.name, undefined, { numeric: true });
        });
      for (const entry of uvEntries) {
        const candidate = path.join(uvPyRoot, entry.name, 'python.exe');
        if (fs.existsSync(candidate)) {
          list.push(candidate);
        }
      }
    }
  }

  list.push('python', 'python3', 'py');
  return [...new Set(list)];
}

function findWorkingPython(env) {
  const probeScript =
    'import importlib.util as u; raise SystemExit(0 if u.find_spec("fastapi") and u.find_spec("uvicorn") else 1)';
  for (const bin of listPythonCandidates()) {
    const probe = spawnSync(bin, ['-c', probeScript], {
      cwd: __dirname,
      env,
      stdio: 'pipe',
      encoding: 'utf-8',
      timeout: 30000,
    });
    if (!probe.error && probe.status === 0) {
      return bin;
    }
  }
  return null;
}

const port = process.env.PORT || '8000';
const host = process.env.HOST || '0.0.0.0';
const env = {
  ...process.env,
  PYTHONPATH: collectPythonPath(),
  PYTHONUNBUFFERED: '1',
};

const pythonBin = findWorkingPython(env);
if (!pythonBin) {
  console.error(
    '[SERVER] Could not locate a Python runtime with fastapi & uvicorn installed.\n' +
      'Set PYTHON_BIN or install dependencies with: pip install -r server/requirements.txt'
  );
  process.exit(1);
}

const args = ['-m', 'uvicorn', 'main:app', '--host', host, '--port', String(port), '--reload'];
console.log(`[SERVER] Starting FastAPI (${pythonBin}) on http://127.0.0.1:${port}`);

const child = spawn(pythonBin, args, {
  cwd: __dirname,
  env,
  stdio: 'inherit',
});

function shutdown(signal) {
  if (!child.killed) {
    child.kill(signal);
  }
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

child.on('exit', (code, signal) => {
  if (signal) {
    process.exit(0);
  }
  process.exit(code ?? 0);
});

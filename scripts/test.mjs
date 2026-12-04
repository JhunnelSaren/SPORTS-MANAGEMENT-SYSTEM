import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

function collectPythonPath() {
  const sep = process.platform === 'win32' ? ';' : ':';
  const candidates = [
    path.join(ROOT_DIR, '.pylibs'),
    path.join(ROOT_DIR, 'server', '.pylibs'),
    ROOT_DIR,
  ].filter((p) => fs.existsSync(p));
  const existing = process.env.PYTHONPATH ? process.env.PYTHONPATH.split(sep).filter(Boolean) : [];
  return [...new Set([...candidates, ...existing])].join(sep);
}

function listPythonCandidates() {
  const list = [];
  if (process.env.PYTHON_BIN) list.push(process.env.PYTHON_BIN);

  const localVenvPy =
    process.platform === 'win32'
      ? path.join(ROOT_DIR, '.venv', 'Scripts', 'python.exe')
      : path.join(ROOT_DIR, '.venv', 'bin', 'python');
  if (fs.existsSync(localVenvPy)) list.push(localVenvPy);

  if (process.platform === 'win32' && process.env.APPDATA) {
    const uvPyRoot = path.join(process.env.APPDATA, 'uv', 'python');
    if (fs.existsSync(uvPyRoot)) {
      for (const entry of fs.readdirSync(uvPyRoot, { withFileTypes: true })) {
        if (entry.isDirectory()) {
          const candidate = path.join(uvPyRoot, entry.name, 'python.exe');
          if (fs.existsSync(candidate)) list.push(candidate);
        }
      }
    }
  }

  list.push('python', 'python3', 'py');
  return [...new Set(list)];
}

const env = {
  ...process.env,
  PYTHONPATH: collectPythonPath(),
  PYTHONUNBUFFERED: '1',
};

let pythonBin = null;
for (const bin of listPythonCandidates()) {
  const probe = spawnSync(bin, ['-c', 'import pytest, fastapi, pydantic'], {
    cwd: ROOT_DIR,
    env,
    stdio: 'pipe',
    timeout: 8000,
  });
  if (!probe.error && probe.status === 0) {
    pythonBin = bin;
    break;
  }
}

if (!pythonBin) {
  console.error('[TEST] Could not locate a Python runtime with pytest & fastapi installed.');
  process.exit(1);
}

const result = spawnSync(pythonBin, ['-m', 'pytest', 'server/tests/test_system.py', '-v'], {
  cwd: ROOT_DIR,
  env,
  stdio: 'inherit',
});

process.exit(result.status ?? 1);

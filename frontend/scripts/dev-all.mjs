import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const frontendDir = path.resolve(__dirname, '..');
const projectRoot = path.resolve(frontendDir, '..');
const backendDir = path.join(projectRoot, 'backend');
const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';

function startProcess(label, args, cwd) {
  const child = spawn(npmCmd, args, {
    cwd,
    stdio: 'inherit',
    shell: true
  });

  child.on('error', (err) => {
    console.error(`[${label}] failed to start: ${err.message}`);
  });

  return child;
}

const frontend = startProcess('frontend', ['run', 'dev:frontend'], frontendDir);
const backend = startProcess('backend', ['run', 'dev'], backendDir);

let shuttingDown = false;

function stopAll(signal = 'SIGTERM') {
  if (shuttingDown) return;
  shuttingDown = true;

  if (frontend && !frontend.killed) frontend.kill(signal);
  if (backend && !backend.killed) backend.kill(signal);
}

function wireExit(name, proc) {
  proc.on('exit', (code, signal) => {
    if (!shuttingDown) {
      console.error(`[${name}] exited (${signal || code}). Stopping other process.`);
      stopAll();
      process.exitCode = typeof code === 'number' ? code : 1;
    }
  });
}

wireExit('frontend', frontend);
wireExit('backend', backend);

process.on('SIGINT', () => {
  stopAll('SIGINT');
});

process.on('SIGTERM', () => {
  stopAll('SIGTERM');
});

import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadDotEnv } from './jdk-env.mjs';
import { launchAndroidEmulator } from './launch-emulator.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const isWin = process.platform === 'win32';
const SPAWN_STATE_FILE = path.join(os.tmpdir(), 'capacitor-template-emu.json');
const CAP_ASSETS_CONFIG_PATH = path.join(
  ROOT_DIR,
  'android',
  'app',
  'src',
  'main',
  'assets',
  'capacitor.config.json',
);

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function runNodeScript(scriptPath, args, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [scriptPath, ...args], {
      cwd: ROOT_DIR,
      env,
      stdio: 'inherit',
      shell: false,
    });
    child.on('error', reject);
    child.on('exit', (code, signal) => {
      if (signal) {
        resolve(1);
      } else {
        resolve(code ?? 0);
      }
    });
  });
}

function checkHttpReady(url) {
  return new Promise((resolve) => {
    const req = http.get(url, (res) => {
      res.resume();
      resolve(res.statusCode === 200);
    });
    req.on('error', () => resolve(false));
    req.setTimeout(1500, () => {
      req.destroy();
      resolve(false);
    });
  });
}

function canConnect(host, port) {
  return new Promise((resolve) => {
    const socket = net.connect({ host, port });
    const done = (connected) => {
      socket.removeAllListeners();
      socket.destroy();
      resolve(connected);
    };
    socket.setTimeout(300);
    socket.once('connect', () => done(true));
    socket.once('timeout', () => done(false));
    socket.once('error', () => done(false));
  });
}

function getListeningPids(port) {
  const pids = new Set();
  if (isWin) {
    const res = spawnSync('netstat', ['-ano', '-p', 'TCP'], {
      encoding: 'utf8',
      windowsHide: true,
    });
    for (const line of (res.stdout || '').split(/\r?\n/)) {
      const m = line.match(/^\s*TCP\s+\S+:(\d+)\s+\S+\s+LISTENING\s+(\d+)\s*$/i);
      if (!m) continue;
      const linePort = Number.parseInt(m[1], 10);
      const pid = Number.parseInt(m[2], 10);
      if (linePort === port && pid > 4 && pid !== process.pid && pid !== process.ppid) {
        pids.add(pid);
      }
    }
  } else {
    const res = spawnSync('lsof', ['-ti', `tcp:${port}`, '-sTCP:LISTEN'], { encoding: 'utf8' });
    if (res.status === 0) {
      for (const raw of (res.stdout || '').split(/\r?\n/)) {
        const pid = Number.parseInt(raw.trim(), 10);
        if (pid > 1 && pid !== process.pid && pid !== process.ppid) {
          pids.add(pid);
        }
      }
    }
  }
  return [...pids];
}

async function freePort(port) {
  const pids = getListeningPids(port);
  for (const pid of pids) {
    console.log(`[dev] Killing existing process PID ${pid} on mobile port ${port}...`);
    if (isWin) {
      spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], {
        stdio: 'ignore',
        shell: false,
      });
    } else {
      try {
        process.kill(pid, 'SIGKILL');
      } catch {
        // Ignore already exited
      }
    }
  }

  const deadline = Date.now() + 3000;
  while (Date.now() < deadline) {
    const inUseV4 = await canConnect('127.0.0.1', port);
    const inUseV6 = await canConnect('::1', port);
    if (!inUseV4 && !inUseV6) {
      return;
    }
    await sleep(150);
  }

  throw new Error(
    `Port ${port} is still in use after attempting cleanup. Run with another port (e.g. PORT=8004 npm run dev).`,
  );
}

async function waitForDevServer(port, viteChild, timeoutMs = 30_000) {
  const urls = [`http://127.0.0.1:${port}/`, `http://localhost:${port}/`];
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (viteChild.exitCode !== null) {
      throw new Error(`Vite dev server exited prematurely with code ${viteChild.exitCode}.`);
    }
    for (const url of urls) {
      if ((await checkHttpReady(url)) && viteChild.exitCode === null) {
        return;
      }
    }
    await sleep(300);
  }
  throw new Error(`Timed out waiting for Vite dev server at http://127.0.0.1:${port}/`);
}

function recordSpawnedEmulator(serial, port) {
  try {
    fs.writeFileSync(SPAWN_STATE_FILE, JSON.stringify({ serial, port }), 'utf8');
  } catch {
    // non-fatal
  }
}

function clearSpawnedEmulatorRecord() {
  try {
    if (fs.existsSync(SPAWN_STATE_FILE)) {
      fs.unlinkSync(SPAWN_STATE_FILE);
    }
  } catch {
    // non-fatal
  }
}

function resolveCapacitorTarget(emu, jdkEnvScript, env) {
  const probe = () => {
    const res = spawnSync(
      process.execPath,
      [jdkEnvScript, '--', 'npx', 'native-run', 'android', '--list', '--json'],
      { cwd: ROOT_DIR, env, encoding: 'utf8', shell: false },
    );
    if (res.status !== 0) return null;
    const raw = (res.stdout || '').trim();
    const jsonStart = raw.indexOf('{');
    if (jsonStart === -1) return null;
    try {
      return JSON.parse(raw.slice(jsonStart));
    } catch {
      return null;
    }
  };

  let parsed = probe();
  const serial = emu?.serial || '';
  if (parsed && serial && !parsed.devices?.some((d) => d.id === serial)) {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1000);
    parsed = probe() || parsed;
  }

  if (parsed?.devices?.length) {
    const exact = serial ? parsed.devices.find((d) => d.id === serial) : null;
    return exact ? exact.id : parsed.devices[0].id;
  }

  if (parsed?.virtualDevices?.length) {
    if (serial && emu?.adbBin) {
      const avdRes = spawnSync(emu.adbBin, ['-s', serial, 'emu', 'avd', 'name'], {
        env: emu.sdkEnv,
        encoding: 'utf8',
      });
      const avdName = (avdRes.stdout || '').split(/\r?\n/)[0]?.trim();
      const matched = avdName ? parsed.virtualDevices.find((v) => v.id === avdName) : null;
      if (matched) return matched.id;
    }
    return parsed.virtualDevices[0].id;
  }

  return serial;
}

async function main() {
  const dotEnv = loadDotEnv(ROOT_DIR);
  const rawPort = process.env.PORT || dotEnv.PORT || '8000';
  const port = Number.parseInt(rawPort, 10) || 8000;
  const childEnv = { ...process.env, PORT: String(port) };

  const jdkEnvScript = path.join(__dirname, 'jdk-env.mjs');
  const viteBin = path.join(ROOT_DIR, 'node_modules', 'vite', 'bin', 'vite.js');

  if (!fs.existsSync(viteBin)) {
    console.error('[dev] ERROR: Vite binary not found. Run npm install first.');
    process.exit(1);
  }

  await freePort(port);

  console.log(`[dev] Ensuring Android emulator & adb reverse on port ${port}...`);
  const emu = await launchAndroidEmulator({ port });
  if (emu.didSpawn) {
    recordSpawnedEmulator(emu.serial, emu.port);
  }

  if (!fs.existsSync(path.join(ROOT_DIR, 'dist', 'index.html'))) {
    console.log('[dev] Initial dist/ missing — building web bundle before Capacitor sync...');
    const buildStatus = await runNodeScript(viteBin, ['build'], childEnv);
    if (buildStatus !== 0) {
      if (emu.didSpawn) {
        spawnSync(emu.adbBin, ['-s', emu.serial, 'emu', 'kill'], {
          env: emu.sdkEnv,
          stdio: 'ignore',
        });
        clearSpawnedEmulatorRecord();
      }
      process.exit(buildStatus);
    }
  }

  const originalCapConfig = fs.existsSync(CAP_ASSETS_CONFIG_PATH)
    ? fs.readFileSync(CAP_ASSETS_CONFIG_PATH, 'utf8')
    : null;

  console.log(`[dev] Starting Vite dev server on http://127.0.0.1:${port}/ ...`);
  const viteChild = spawn(
    process.execPath,
    [viteBin, '--port', String(port), '--strictPort', '--host'],
    {
      cwd: ROOT_DIR,
      env: childEnv,
      stdio: 'inherit',
      shell: false,
    },
  );

  let cleanedUp = false;
  const cleanup = (reason = 'exit') => {
    if (cleanedUp) return;
    cleanedUp = true;

    console.log(`\n[dev] Cleaning up dev session (${reason})...`);

    // 1. Kill Vite process tree
    if (viteChild.pid && viteChild.exitCode === null) {
      if (isWin) {
        spawnSync('taskkill', ['/PID', String(viteChild.pid), '/T', '/F'], {
          stdio: 'ignore',
          shell: false,
        });
      } else {
        try {
          viteChild.kill('SIGTERM');
        } catch {
          // already exited
        }
      }
    }

    // 2. Restore android/app/src/main/assets/capacitor.config.json (remove temporary server.url)
    if (originalCapConfig !== null && fs.existsSync(path.dirname(CAP_ASSETS_CONFIG_PATH))) {
      try {
        const parsed = JSON.parse(originalCapConfig);
        if (parsed && typeof parsed === 'object' && 'server' in parsed) {
          delete parsed.server;
          fs.writeFileSync(
            CAP_ASSETS_CONFIG_PATH,
            `${JSON.stringify(parsed, null, '\t')}\n`,
            'utf8',
          );
        } else {
          fs.writeFileSync(CAP_ASSETS_CONFIG_PATH, originalCapConfig, 'utf8');
        }
      } catch {
        // non-fatal
      }
    } else if (fs.existsSync(CAP_ASSETS_CONFIG_PATH)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(CAP_ASSETS_CONFIG_PATH, 'utf8'));
        if (parsed && typeof parsed === 'object' && 'server' in parsed) {
          delete parsed.server;
          fs.writeFileSync(
            CAP_ASSETS_CONFIG_PATH,
            `${JSON.stringify(parsed, null, '\t')}\n`,
            'utf8',
          );
        }
      } catch {
        // non-fatal
      }
    }

    // 3. Remove adb reverse tcp:<port>
    if (emu.adbBin && emu.serial) {
      spawnSync(emu.adbBin, ['-s', emu.serial, 'reverse', '--remove', `tcp:${emu.port}`], {
        env: emu.sdkEnv,
        stdio: 'ignore',
      });
    }

    // 4. Stop Gradle daemon (best-effort)
    const gradlewPath = path.join(ROOT_DIR, 'android', isWin ? 'gradlew.bat' : 'gradlew');
    if (fs.existsSync(gradlewPath)) {
      const gradlewRel = isWin ? 'android\\gradlew.bat' : './android/gradlew';
      spawnSync(process.execPath, [jdkEnvScript, '--', gradlewRel, '-p', 'android', '--stop'], {
        cwd: ROOT_DIR,
        env: childEnv,
        stdio: 'ignore',
        shell: false,
      });
    }

    // 5. Kill ONLY an emulator spawned by this session
    if (emu.didSpawn && emu.adbBin && emu.serial) {
      console.log(`[dev] Stopping spawned emulator ${emu.serial}...`);
      spawnSync(emu.adbBin, ['-s', emu.serial, 'emu', 'kill'], {
        env: emu.sdkEnv,
        stdio: 'ignore',
      });
      clearSpawnedEmulatorRecord();
    }
  };

  process.on('SIGINT', () => {
    cleanup('SIGINT');
    process.exit(130);
  });
  process.on('SIGTERM', () => {
    cleanup('SIGTERM');
    process.exit(143);
  });
  process.on('SIGHUP', () => {
    cleanup('SIGHUP');
    process.exit(129);
  });

  try {
    await waitForDevServer(port, viteChild);
    console.log(`[dev] Vite dev server ready at http://127.0.0.1:${port}/`);

    const liveEnv = {
      ...childEnv,
      CAP_LIVE_RELOAD: '1',
      APP_URL: `http://localhost:${port}`,
    };

    console.log('[dev] Syncing Android project with CAP_LIVE_RELOAD=1...');
    const syncStatus = await runNodeScript(
      jdkEnvScript,
      ['--', 'npx', 'cap', 'sync', 'android'],
      liveEnv,
    );
    if (syncStatus !== 0) {
      cleanup(`cap-sync-exit-${syncStatus}`);
      process.exit(syncStatus);
    }

    const targetId = resolveCapacitorTarget(emu, jdkEnvScript, liveEnv);
    console.log(
      `[dev] Launching Android app${targetId ? ` (${targetId})` : ''} with live reload...`,
    );
    const runStatus = await runNodeScript(
      jdkEnvScript,
      [
        '--',
        'npx',
        'cap',
        'run',
        'android',
        '--no-sync',
        ...(targetId ? ['--target', targetId] : []),
      ],
      liveEnv,
    );
    if (runStatus !== 0) {
      cleanup(`cap-run-exit-${runStatus}`);
      process.exit(runStatus);
    }

    console.log('[dev] App running on emulator with Vite HMR active. Press Ctrl+C to stop.');
    const viteCode = await new Promise((resolve) => {
      if (viteChild.exitCode !== null) {
        resolve(viteChild.exitCode);
      } else {
        viteChild.on('exit', (code) => resolve(code ?? 0));
      }
    });
    cleanup(`vite-exit-${viteCode}`);
    process.exit(viteCode);
  } catch (err) {
    cleanup('error');
    console.error('[dev] ERROR:', err instanceof Error ? err.message : err);
    process.exit(1);
  }
}

main();

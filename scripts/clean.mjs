import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { detectAndroidSdk, loadDotEnv } from './jdk-env.mjs';
import { buildSdkEnv, listRunningEmulators } from './launch-emulator.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const isWin = process.platform === 'win32';
const SPAWN_STATE_FILE = path.join(os.tmpdir(), 'capacitor-template-emu.json');

function main() {
  const dotEnv = loadDotEnv(ROOT_DIR);
  const rawPort = process.env.PORT || dotEnv.PORT || '8000';
  const port = Number.parseInt(rawPort, 10) || 8000;
  const jdkEnvScript = path.join(__dirname, 'jdk-env.mjs');
  const sdkPath = detectAndroidSdk(dotEnv);

  // 1. Kill only spawned emulator if recorded, and clean adb reverse
  if (sdkPath) {
    const adbBin = path.join(sdkPath, 'platform-tools', isWin ? 'adb.exe' : 'adb');
    if (fs.existsSync(adbBin)) {
      const sdkEnv = buildSdkEnv(sdkPath);
      if (fs.existsSync(SPAWN_STATE_FILE)) {
        try {
          const state = JSON.parse(fs.readFileSync(SPAWN_STATE_FILE, 'utf8'));
          if (state?.serial) {
            console.log(`[clean] Stopping spawned emulator ${state.serial}...`);
            spawnSync(adbBin, ['-s', state.serial, 'emu', 'kill'], {
              env: sdkEnv,
              stdio: 'ignore',
            });
          }
          fs.unlinkSync(SPAWN_STATE_FILE);
        } catch {
          // ignore malformed state file
        }
      }

      const running = listRunningEmulators(adbBin, sdkEnv);
      for (const dev of running) {
        spawnSync(adbBin, ['-s', dev.serial, 'reverse', '--remove', `tcp:${port}`], {
          env: sdkEnv,
          stdio: 'ignore',
        });
      }
    }
  }

  // 2. Stop Gradle daemon (best-effort)
  const gradlewPath = path.join(ROOT_DIR, 'android', isWin ? 'gradlew.bat' : 'gradlew');
  if (fs.existsSync(gradlewPath)) {
    console.log('[clean] Stopping Gradle daemon...');
    const gradlewRel = isWin ? 'android\\gradlew.bat' : './android/gradlew';
    spawnSync(process.execPath, [jdkEnvScript, '--', gradlewRel, '-p', 'android', '--stop'], {
      cwd: ROOT_DIR,
      stdio: 'inherit',
      shell: false,
    });
  }

  // 3. Restore clean cap sync without CAP_LIVE_RELOAD
  if (
    fs.existsSync(path.join(ROOT_DIR, 'android')) &&
    fs.existsSync(path.join(ROOT_DIR, 'dist', 'index.html'))
  ) {
    console.log('[clean] Restoring clean Capacitor Android config (CAP_LIVE_RELOAD=0)...');
    const cleanEnv = { ...process.env };
    delete cleanEnv.CAP_LIVE_RELOAD;
    const syncRes = spawnSync(
      process.execPath,
      [jdkEnvScript, '--', 'npx', 'cap', 'sync', 'android'],
      {
        cwd: ROOT_DIR,
        env: cleanEnv,
        stdio: 'inherit',
        shell: false,
      },
    );
    if ((syncRes.status ?? 0) !== 0) {
      process.exit(syncRes.status ?? 1);
    }
  }

  console.log('[clean] Done.');
}

main();

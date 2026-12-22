import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { detectAndroidSdk, loadDotEnv } from './jdk-env.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const isWin = process.platform === 'win32';

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function readMinSdkVersion() {
  const varsPath = path.join(ROOT_DIR, 'android', 'variables.gradle');
  if (!fs.existsSync(varsPath)) return 26;
  const content = fs.readFileSync(varsPath, 'utf8');
  const match = content.match(/minSdkVersion\s*=\s*(\d+)/);
  return match ? Number.parseInt(match[1], 10) : 26;
}

function parseAvdMetadata(avdName) {
  const avdHome = process.env.ANDROID_AVD_HOME || path.join(os.homedir(), '.android', 'avd');
  const rootIni = path.join(avdHome, `${avdName}.ini`);
  const configIni = path.join(avdHome, `${avdName}.avd`, 'config.ini');

  let targetApi = 0;
  let abi = '';
  let arch = '';

  for (const filePath of [rootIni, configIni]) {
    if (!fs.existsSync(filePath)) continue;
    const text = fs.readFileSync(filePath, 'utf8');
    const targetMatch = text.match(/^target=android-(\d+)/m);
    if (targetMatch) targetApi = Number.parseInt(targetMatch[1], 10);

    const sysdirMatch = text.match(/^image\.sysdir\.1=.*android-(\d+)/m);
    if (sysdirMatch && !targetApi) targetApi = Number.parseInt(sysdirMatch[1], 10);

    const abiMatch = text.match(/^abi\.type=([^\r\n]+)/m);
    if (abiMatch) abi = abiMatch[1].trim();

    const archMatch = text.match(/^hw\.cpu\.arch=([^\r\n]+)/m);
    if (archMatch) arch = archMatch[1].trim();
  }

  return { name: avdName, targetApi, abi, arch };
}

function getPreferredHostAbis() {
  if (process.arch === 'arm64') return ['arm64-v8a', 'arm64'];
  if (process.arch === 'x64') return ['x86_64', 'x86'];
  return ['x86_64', 'arm64-v8a'];
}

export function buildSdkEnv(sdkPath) {
  const sdkEnv = { ...process.env };
  sdkEnv.ANDROID_HOME = sdkPath;
  sdkEnv.ANDROID_SDK_ROOT = sdkPath;
  const sdkBins = [path.join(sdkPath, 'platform-tools'), path.join(sdkPath, 'emulator')];
  const existingPath = (sdkEnv.PATH || sdkEnv.Path || '').split(path.delimiter).filter(Boolean);
  const mergedPath = Array.from(new Set([...sdkBins, ...existingPath])).join(path.delimiter);
  sdkEnv.PATH = mergedPath;
  if (isWin) sdkEnv.Path = mergedPath;
  return sdkEnv;
}

export function listRunningEmulators(adbBin, sdkEnv = process.env) {
  const res = spawnSync(adbBin, ['devices', '-l'], { env: sdkEnv, encoding: 'utf8' });
  if (res.status !== 0) return [];
  const devices = [];
  for (const line of (res.stdout || '').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('List of devices')) continue;
    const parts = trimmed.split(/\s+/);
    const serial = parts[0];
    const state = parts[1];
    if (serial && state === 'device' && serial.startsWith('emulator-')) {
      const avdRes = spawnSync(adbBin, ['-s', serial, 'emu', 'avd', 'name'], {
        env: sdkEnv,
        encoding: 'utf8',
      });
      const avdName = (avdRes.stdout || '').split(/\r?\n/)[0]?.trim() || '';
      devices.push({ serial, avdName });
    }
  }
  return devices;
}

function selectAvd(emulatorBin, desiredAvd, minSdk, sdkEnv) {
  const listRes = spawnSync(emulatorBin, ['-list-avds'], { env: sdkEnv, encoding: 'utf8' });
  const avds = (listRes.stdout || '')
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);

  if (avds.length === 0) {
    throw new Error(
      'No Android Virtual Devices (AVDs) found. Create one in Android Studio Device Manager.',
    );
  }

  if (desiredAvd) {
    if (!avds.includes(desiredAvd)) {
      throw new Error(`ANDROID_AVD="${desiredAvd}" not found. Available AVDs: ${avds.join(', ')}`);
    }
    return desiredAvd;
  }

  const preferredAbis = getPreferredHostAbis();
  const parsed = avds.map(parseAvdMetadata);

  const scored = parsed.sort((a, b) => {
    const aArchMatch = preferredAbis.includes(a.abi) || preferredAbis.includes(a.arch) ? 1 : 0;
    const bArchMatch = preferredAbis.includes(b.abi) || preferredAbis.includes(b.arch) ? 1 : 0;
    if (bArchMatch !== aArchMatch) return bArchMatch - aArchMatch;

    const aSdkOk = a.targetApi === 0 || a.targetApi >= minSdk ? 1 : 0;
    const bSdkOk = b.targetApi === 0 || b.targetApi >= minSdk ? 1 : 0;
    if (bSdkOk !== aSdkOk) return bSdkOk - aSdkOk;

    return b.targetApi - a.targetApi;
  });

  return scored[0].name;
}

function checkAcceleration(emulatorBin, sdkEnv) {
  const res = spawnSync(emulatorBin, ['-accel-check'], { env: sdkEnv, encoding: 'utf8' });
  const output = `${res.stdout || ''}\n${res.stderr || ''}`.toLowerCase();
  if (res.status === 0 && !output.includes('not installed') && !output.includes('cannot')) {
    return { accelerated: true, detail: output.trim() };
  }
  return { accelerated: false, detail: output.trim() };
}

async function waitForBootCompleted(adbBin, serial, sdkEnv, timeoutMs = 180_000) {
  const deadline = Date.now() + timeoutMs;
  spawnSync(adbBin, ['-s', serial, 'wait-for-device'], { env: sdkEnv, stdio: 'ignore' });
  while (Date.now() < deadline) {
    const prop = spawnSync(adbBin, ['-s', serial, 'shell', 'getprop', 'sys.boot_completed'], {
      env: sdkEnv,
      encoding: 'utf8',
    });
    if ((prop.stdout || '').trim() === '1') {
      return true;
    }
    await sleep(2000);
  }
  return false;
}

export async function launchAndroidEmulator(options = {}) {
  const dotEnv = loadDotEnv(ROOT_DIR);
  const headless =
    options.headless ?? (process.env.EMULATOR_HEADLESS === '1' || dotEnv.EMULATOR_HEADLESS === '1');
  const killSpawned = Boolean(options.killSpawned);
  const desiredAvd = options.desiredAvd ?? (process.env.ANDROID_AVD || dotEnv.ANDROID_AVD || '');
  const port =
    options.port ?? (Number.parseInt(process.env.PORT || dotEnv.PORT || '8000', 10) || 8000);

  const sdkPath = detectAndroidSdk(dotEnv);
  if (!sdkPath) {
    throw new Error('Android SDK not found. Set ANDROID_HOME or ANDROID_SDK_ROOT.');
  }

  const adbBin = path.join(sdkPath, 'platform-tools', isWin ? 'adb.exe' : 'adb');
  const emulatorBin = path.join(sdkPath, 'emulator', isWin ? 'emulator.exe' : 'emulator');

  if (!fs.existsSync(adbBin) || !fs.existsSync(emulatorBin)) {
    throw new Error(`adb or emulator binary missing under ${sdkPath}`);
  }

  const sdkEnv = buildSdkEnv(sdkPath);
  spawnSync(adbBin, ['start-server'], { env: sdkEnv, stdio: 'ignore' });

  const running = listRunningEmulators(adbBin, sdkEnv);
  const reusable = desiredAvd ? running.find((d) => d.avdName === desiredAvd) : running[0];

  let activeSerial = reusable?.serial ?? null;
  let didSpawn = false;
  let spawnedChild = null;

  const cleanupSpawned = () => {
    if (killSpawned && didSpawn && spawnedChild && spawnedChild.pid) {
      console.log(`[emulator] --kill-spawned active: terminating emulator PID ${spawnedChild.pid}`);
      if (activeSerial) {
        spawnSync(adbBin, ['-s', activeSerial, 'emu', 'kill'], { env: sdkEnv, stdio: 'ignore' });
      }
      try {
        process.kill(spawnedChild.pid);
      } catch {
        // already exited
      }
    }
  };

  if (activeSerial) {
    console.log(
      `[emulator] Reusing already running emulator ${activeSerial} (${reusable.avdName || 'unknown AVD'}).`,
    );
  } else {
    const minSdk = readMinSdkVersion();
    const avdName = selectAvd(emulatorBin, desiredAvd, minSdk, sdkEnv);
    const accel = checkAcceleration(emulatorBin, sdkEnv);
    const gpuMode = accel.accelerated ? 'auto' : 'swiftshader_indirect';

    const emuArgs = ['-avd', avdName, '-gpu', gpuMode, '-no-snapshot-save'];
    if (headless) {
      emuArgs.push('-no-window', '-no-audio', '-no-boot-anim');
    }

    console.log(
      `[emulator] Launching AVD "${avdName}" (headless=${headless}, gpu=${gpuMode}, minSdk=${minSdk})...`,
    );

    const beforeSerials = new Set(listRunningEmulators(adbBin, sdkEnv).map((d) => d.serial));

    spawnedChild = spawn(emulatorBin, emuArgs, {
      env: sdkEnv,
      detached: !killSpawned,
      stdio: 'ignore',
    });
    if (!killSpawned) {
      spawnedChild.unref();
    }
    didSpawn = true;

    const discoverDeadline = Date.now() + 60_000;
    while (Date.now() < discoverDeadline && !activeSerial) {
      const current = listRunningEmulators(adbBin, sdkEnv);
      const found = current.find((d) => !beforeSerials.has(d.serial));
      if (found) {
        activeSerial = found.serial;
        break;
      }
      await sleep(1500);
    }

    if (!activeSerial) {
      cleanupSpawned();
      throw new Error('Emulator did not register with adb within 60s.');
    }
  }

  console.log(`[emulator] Waiting for ${activeSerial} sys.boot_completed=1...`);
  const booted = await waitForBootCompleted(adbBin, activeSerial, sdkEnv);
  if (!booted) {
    cleanupSpawned();
    throw new Error(`Timed out waiting for ${activeSerial} to finish booting.`);
  }

  const revRes = spawnSync(adbBin, ['-s', activeSerial, 'reverse', `tcp:${port}`, `tcp:${port}`], {
    env: sdkEnv,
    encoding: 'utf8',
  });
  if (revRes.status !== 0) {
    console.warn(`[emulator] Warning: adb reverse tcp:${port} failed: ${revRes.stderr}`);
  } else {
    console.log(`[emulator] Configured adb reverse tcp:${port} -> tcp:${port} on ${activeSerial}`);
  }

  console.log(`[emulator] Ready: ${activeSerial}`);
  cleanupSpawned();

  return {
    serial: activeSerial,
    didSpawn,
    port,
    adbBin,
    sdkEnv,
  };
}

async function main() {
  const args = process.argv.slice(2);
  const isIosFlag = args.includes('--ios');
  if (isIosFlag) {
    if (process.platform !== 'darwin') {
      console.log('[emulator] Skipping iOS Simulator (xcrun simctl is only available on macOS).');
      process.exit(0);
    }
    const simRes = spawnSync('xcrun', ['simctl', 'list', 'devices', 'available'], {
      stdio: 'inherit',
    });
    process.exit(simRes.status ?? 0);
  }

  const headless = args.includes('--headless') ? true : undefined;
  const killSpawned = args.includes('--kill-spawned');

  await launchAndroidEmulator({ headless, killSpawned });
}

const isEntrypoint =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isEntrypoint) {
  main().catch((err) => {
    console.error('[emulator] Fatal error:', err instanceof Error ? err.message : err);
    process.exit(1);
  });
}

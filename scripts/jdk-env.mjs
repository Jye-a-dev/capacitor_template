import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const isWin = process.platform === 'win32';

export function loadDotEnv(rootDir = ROOT_DIR) {
  const envPath = path.join(rootDir, '.env');
  const parsed = {};
  if (!fs.existsSync(envPath)) {
    return parsed;
  }
  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIndex = line.indexOf('=');
    if (eqIndex <= 0) continue;
    const key = line.slice(0, eqIndex).trim();
    let val = line.slice(eqIndex + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    parsed[key] = val;
  }
  return parsed;
}

export function detectAndroidSdk(dotEnv = {}) {
  const candidates = [
    process.env.ANDROID_HOME,
    process.env.ANDROID_SDK_ROOT,
    dotEnv.ANDROID_HOME,
    dotEnv.ANDROID_SDK_ROOT,
  ];

  if (isWin) {
    const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
    candidates.push(path.join(localAppData, 'Android', 'Sdk'));
  } else if (process.platform === 'darwin') {
    candidates.push(path.join(os.homedir(), 'Library', 'Android', 'sdk'));
  } else {
    candidates.push(path.join(os.homedir(), 'Android', 'Sdk'));
  }

  for (const candidate of candidates) {
    if (!candidate) continue;
    const resolved = path.resolve(candidate);
    if (
      fs.existsSync(resolved) &&
      (fs.existsSync(path.join(resolved, 'platform-tools')) ||
        fs.existsSync(path.join(resolved, 'platforms')))
    ) {
      return resolved;
    }
  }
  return null;
}

function listSubdirs(dirPath) {
  try {
    if (!fs.existsSync(dirPath)) return [];
    return fs
      .readdirSync(dirPath, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => path.join(dirPath, entry.name));
  } catch {
    return [];
  }
}

function parseMajorVersion(versionText) {
  if (!versionText) return null;
  const cleaned = versionText.trim().replace(/^"|"$/g, '');
  if (cleaned.startsWith('1.')) {
    const parts = cleaned.split('.');
    const minor = Number.parseInt(parts[1] ?? '', 10);
    return Number.isFinite(minor) ? minor : null;
  }
  const match = cleaned.match(/^(\d+)/);
  if (!match) return null;
  const major = Number.parseInt(match[1], 10);
  return Number.isFinite(major) ? major : null;
}

function inspectJdk(rawDir) {
  if (!rawDir) return null;
  const jdkDir = path.resolve(rawDir);
  const javaBin = path.join(jdkDir, 'bin', isWin ? 'java.exe' : 'java');
  if (!fs.existsSync(javaBin)) return null;

  let versionRaw = '';
  let implementor = '';
  const releaseFile = path.join(jdkDir, 'release');
  if (fs.existsSync(releaseFile)) {
    const content = fs.readFileSync(releaseFile, 'utf8');
    const verMatch = content.match(/^JAVA_VERSION="?([^"\r\n]+)"?/m);
    if (verMatch) versionRaw = verMatch[1];
    const impMatch = content.match(/^IMPLEMENTOR="?([^"\r\n]+)"?/m);
    if (impMatch) implementor = impMatch[1];
  }

  let major = parseMajorVersion(versionRaw);
  if (!major) {
    const probe = spawnSync(javaBin, ['-version'], { encoding: 'utf8' });
    const output = `${probe.stdout ?? ''}\n${probe.stderr ?? ''}`;
    const m = output.match(/version\s+"([^"]+)"/);
    if (m) {
      versionRaw = m[1];
      major = parseMajorVersion(versionRaw);
    }
  }

  if (!major) return null;

  const isJbr =
    jdkDir.toLowerCase().includes('jbr') || implementor.toLowerCase().includes('jetbrains');

  return {
    path: jdkDir,
    major,
    version: versionRaw || String(major),
    implementor: implementor || (isJbr ? 'JetBrains JBR' : 'Unknown'),
    isJbr,
  };
}

function collectCandidateJdkDirs() {
  const dirs = new Set();
  const add = (dirPath) => {
    if (dirPath && fs.existsSync(dirPath)) {
      dirs.add(path.resolve(dirPath));
    }
  };

  if (process.env.JAVA_HOME) add(process.env.JAVA_HOME);

  if (isWin) {
    for (const d of listSubdirs(path.join(os.homedir(), '.jdks'))) add(d);
    const programFiles = [
      process.env['ProgramFiles'] || 'C:\\Program Files',
      process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)',
    ];
    for (const pf of programFiles) {
      add(path.join(pf, 'Android', 'Android Studio', 'jbr'));
      for (const vendor of [
        'Eclipse Adoptium',
        'Java',
        'Microsoft',
        'Zulu',
        'BellSoft',
        'Amazon Corretto',
      ]) {
        for (const d of listSubdirs(path.join(pf, vendor))) add(d);
      }
    }
  } else if (process.platform === 'darwin') {
    add('/Applications/Android Studio.app/Contents/jbr/Contents/Home');
    for (const base of [
      '/Library/Java/JavaVirtualMachines',
      path.join(os.homedir(), 'Library', 'Java', 'JavaVirtualMachines'),
    ]) {
      for (const d of listSubdirs(base)) add(path.join(d, 'Contents', 'Home'));
    }
    for (const d of listSubdirs('/opt/homebrew/opt')) {
      if (path.basename(d).startsWith('openjdk')) {
        add(path.join(d, 'libexec', 'openjdk.jdk', 'Contents', 'Home'));
      }
    }
  } else {
    add('/opt/android-studio/jbr');
    for (const d of listSubdirs('/usr/lib/jvm')) add(d);
    for (const d of listSubdirs(path.join(os.homedir(), '.jdks'))) add(d);
  }

  return Array.from(dirs);
}

export function detectProjectGradleAndCapacitor(rootDir = ROOT_DIR) {
  let gradleVersion = null;
  const wrapperProps = path.join(
    rootDir,
    'android',
    'gradle',
    'wrapper',
    'gradle-wrapper.properties',
  );
  if (fs.existsSync(wrapperProps)) {
    const content = fs.readFileSync(wrapperProps, 'utf8');
    const match = content.match(/gradle-([0-9]+(?:\.[0-9]+)*)/);
    if (match) gradleVersion = match[1];
  }

  let capacitorMajor = null;
  const pkgPath = path.join(rootDir, 'package.json');
  if (fs.existsSync(pkgPath)) {
    try {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
      const rawCap =
        pkg.dependencies?.['@capacitor/core'] ?? pkg.devDependencies?.['@capacitor/android'];
      if (typeof rawCap === 'string') {
        const m = rawCap.match(/(\d+)/);
        if (m) capacitorMajor = Number.parseInt(m[1], 10);
      }
    } catch {
      // ignore invalid package.json
    }
  }

  return { gradleVersion, capacitorMajor };
}

function compareVersions(a, b) {
  const pa = a.split('.').map((n) => Number.parseInt(n, 10) || 0);
  const pb = b.split('.').map((n) => Number.parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

function scoreJdkForProject(jdk, { gradleVersion, capacitorMajor }) {
  // Modern Capacitor 8/9 and Gradle 9 require Java 21+ (preferring JDK 21 LTS over JBR 25)
  const isCapModern = (capacitorMajor ?? 0) >= 8;
  const isGradle9Plus = gradleVersion ? compareVersions(gradleVersion, '9.0') >= 0 : false;
  const isGradle85To814 =
    gradleVersion &&
    compareVersions(gradleVersion, '8.5') >= 0 &&
    compareVersions(gradleVersion, '8.15') < 0;

  if (jdk.major < 17) {
    // Java 8/11 incompatible with Capacitor 9 / AGP 8+
    return -1000 + jdk.major;
  }

  if (isCapModern || isGradle9Plus || !gradleVersion) {
    if (jdk.major === 21 && !jdk.isJbr) return 1000;
    if (jdk.major === 21 && jdk.isJbr) return 950;
    if (jdk.major >= 22 && jdk.major <= 25 && !jdk.isJbr) return 850;
    if (jdk.major >= 22 && jdk.major <= 25 && jdk.isJbr) return 800;
    if (jdk.major === 17) return 100; // Fallback only; Capacitor 9 targets Java 21
    return 50;
  }

  if (isGradle85To814) {
    // Gradle 8.5 - 8.14 matrix: 17 -> 21 -> JBR
    if (jdk.major === 17 && !jdk.isJbr) return 1000;
    if (jdk.major === 21 && !jdk.isJbr) return 900;
    if (jdk.isJbr && jdk.major >= 17 && jdk.major <= 25) return 800;
    if (jdk.major >= 17 && jdk.major <= 25) return 700;
    return 100;
  }

  // Older Gradle (< 8.5)
  if (jdk.major === 17) return 1000;
  return 200;
}

export function resolveJdkEnvironment(rootDir = ROOT_DIR) {
  const dotEnv = loadDotEnv(rootDir);
  const projectInfo = detectProjectGradleAndCapacitor(rootDir);
  const androidSdk = detectAndroidSdk(dotEnv);

  const overrideDir = process.env.ANDROID_JDK_DIR || dotEnv.ANDROID_JDK_DIR;
  if (overrideDir) {
    const inspected = inspectJdk(overrideDir);
    if (!inspected) {
      throw new Error(
        `ANDROID_JDK_DIR is set to "${overrideDir}", but no valid JDK was found there.`,
      );
    }
    return {
      selected: inspected,
      candidates: [inspected],
      source: 'ANDROID_JDK_DIR',
      androidSdk,
      ...projectInfo,
    };
  }

  const candidates = collectCandidateJdkDirs()
    .map(inspectJdk)
    .filter((entry) => entry !== null);

  if (candidates.length === 0) {
    return {
      selected: null,
      candidates: [],
      source: 'auto',
      androidSdk,
      ...projectInfo,
    };
  }

  const ranked = [...candidates].sort((a, b) => {
    const scoreDiff = scoreJdkForProject(b, projectInfo) - scoreJdkForProject(a, projectInfo);
    if (scoreDiff !== 0) return scoreDiff;
    return b.major - a.major;
  });

  const best = ranked[0];
  const validForCap = (projectInfo.capacitorMajor ?? 9) >= 8 ? best.major >= 21 : best.major >= 17;

  return {
    selected: validForCap ? best : null,
    bestFallback: best,
    candidates: ranked,
    source: 'auto',
    androidSdk,
    ...projectInfo,
  };
}

function shouldSkipJdkForCommand(args) {
  if (args.includes('--skip-jdk')) return true;
  const joined = args.join(' ').toLowerCase();
  if (!joined) return false;
  const mentionsAndroid = /\bandroid\b|gradlew|assemble|bundle|emulator/.test(joined);
  const mentionsWebOrIos = /\bios\b|\bvite\b|\bxcodebuild\b|\bpod\b|\bsimctl\b/.test(joined);
  return mentionsWebOrIos && !mentionsAndroid;
}

function buildChildEnv(resolution, skipJdk) {
  const nextEnv = { ...process.env };
  const pathParts = (nextEnv.PATH || nextEnv.Path || '').split(path.delimiter).filter(Boolean);

  if (resolution.androidSdk) {
    nextEnv.ANDROID_HOME = resolution.androidSdk;
    nextEnv.ANDROID_SDK_ROOT = resolution.androidSdk;
    const sdkBins = [
      path.join(resolution.androidSdk, 'platform-tools'),
      path.join(resolution.androidSdk, 'emulator'),
      path.join(resolution.androidSdk, 'cmdline-tools', 'latest', 'bin'),
    ].filter((p) => fs.existsSync(p));
    pathParts.unshift(...sdkBins);
  }

  if (!skipJdk && resolution.selected) {
    nextEnv.JAVA_HOME = resolution.selected.path;
    pathParts.unshift(path.join(resolution.selected.path, 'bin'));
    const normalizedJdkPath = resolution.selected.path.replace(/\\/g, '/');
    const existingGradleOpts = nextEnv.GRADLE_OPTS || '';
    if (!existingGradleOpts.includes('org.gradle.java.home')) {
      const propArg = `"-Dorg.gradle.java.home=${normalizedJdkPath}"`;
      nextEnv.GRADLE_OPTS = existingGradleOpts ? `${existingGradleOpts} ${propArg}` : propArg;
    }
  }

  const finalPath = Array.from(new Set(pathParts)).join(path.delimiter);
  nextEnv.PATH = finalPath;
  if (isWin) nextEnv.Path = finalPath;

  return nextEnv;
}

function runCli() {
  const rawArgs = process.argv.slice(2);
  const checkMode = rawArgs.includes('--check');
  const dashIndex = rawArgs.indexOf('--');
  const cmdArgs =
    dashIndex >= 0
      ? rawArgs.slice(dashIndex + 1)
      : rawArgs.filter((a) => a !== '--check' && a !== '--skip-jdk');

  const resolution = resolveJdkEnvironment(ROOT_DIR);

  if (checkMode || cmdArgs.length === 0) {
    console.log('=== JDK & Android Environment Check ===');
    console.log(`Platform       : ${process.platform} (${process.arch})`);
    console.log(`Capacitor Major: ${resolution.capacitorMajor ?? 'unknown'}`);
    console.log(`Gradle Version : ${resolution.gradleVersion ?? 'not initialized'}`);
    console.log(`Android SDK    : ${resolution.androidSdk ?? 'NOT FOUND'}`);
    console.log(`Current JAVA_HOME: ${process.env.JAVA_HOME ?? '(unset)'}`);
    console.log('Candidate JDKs :');
    if (resolution.candidates.length === 0) {
      console.log('  (none found)');
    } else {
      for (const jdk of resolution.candidates) {
        const tag = resolution.selected?.path === jdk.path ? '[SELECTED]' : '          ';
        console.log(
          `  ${tag} Java ${jdk.major} (${jdk.version}, ${jdk.implementor}) -> ${jdk.path}`,
        );
      }
    }

    if (!resolution.selected) {
      console.error(
        'ERROR: No compatible JDK (Java 21+ required for Capacitor 9) found. Install JDK 21 or set ANDROID_JDK_DIR in .env.',
      );
      process.exit(1);
    }
    process.exit(0);
  }

  const skipJdk = shouldSkipJdkForCommand(rawArgs);
  if (!skipJdk && !resolution.selected) {
    console.error(
      '[jdk-env] ERROR: No compatible JDK (Java 21+) found. Set ANDROID_JDK_DIR in .env or install JDK 21.',
    );
    process.exit(1);
  }

  if (skipJdk) {
    console.log('[jdk-env] Web/iOS command detected — skipping JDK override.');
  } else if (resolution.selected) {
    console.log(
      `[jdk-env] Using Java ${resolution.selected.major} (${resolution.selected.version}) at ${resolution.selected.path}`,
    );
  }

  const childEnv = buildChildEnv(resolution, skipJdk);
  const [command, ...args] = cmdArgs;

  const quoteWinArg = (arg) => {
    if (!/[\s"&|<>^()]/.test(arg)) return arg;
    return `"${arg.replace(/"/g, '\\"')}"`;
  };

  const child = isWin
    ? spawn([command, ...args.map(quoteWinArg)].join(' '), {
        cwd: ROOT_DIR,
        env: childEnv,
        stdio: 'inherit',
        shell: true,
      })
    : spawn(command, args, {
        cwd: ROOT_DIR,
        env: childEnv,
        stdio: 'inherit',
        shell: false,
      });

  child.on('exit', (code, signal) => {
    if (signal) {
      process.kill(process.pid, signal);
    } else {
      process.exit(code ?? 0);
    }
  });
}

const isEntrypoint =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isEntrypoint) {
  runCli();
}

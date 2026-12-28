import { randomUUID } from 'node:crypto';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

const RETRYABLE_RENAME_CODES = new Set(['EPERM', 'EBUSY', 'EACCES']);
const MAX_RENAME_ATTEMPTS = 5;

function sleepSync(ms: number): void {
  if (ms <= 0) return;
  try {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
  } catch {
    const deadline = Date.now() + ms;
    while (Date.now() < deadline) {
      // Fallback busy wait if SharedArrayBuffer is unavailable.
    }
  }
}

function isUsablePathValue(val: string | undefined): val is string {
  if (typeof val !== 'string') return false;
  const trimmed = val.trim();
  return trimmed.length > 0 && !trimmed.includes('${PLUGIN_DATA}');
}

export function resolveDataDir(
  argv: readonly string[] = process.argv.slice(2),
  env: NodeJS.ProcessEnv = process.env,
): string {
  if (isUsablePathValue(env.PLUGIN_DATA)) {
    return resolve(env.PLUGIN_DATA.trim());
  }

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (!arg) continue;
    if (arg.startsWith('--data-dir=')) {
      const val = arg.slice('--data-dir='.length);
      if (isUsablePathValue(val)) {
        return resolve(val.trim());
      }
    } else if (arg === '--data-dir') {
      const next = argv[i + 1];
      if (isUsablePathValue(next)) {
        return resolve(next.trim());
      }
    }
  }

  return join(homedir(), '.gemini', 'antigravity', 'chat-renamer-data');
}

export function getStateFilePath(dataDir: string): string {
  return join(dataDir, 'state.json');
}

export function getConfigFilePath(dataDir: string): string {
  return join(dataDir, 'config.json');
}

export function getHookStateFilePath(dataDir: string): string {
  return join(dataDir, 'hook-state.json');
}

export function atomicWriteJson(filePath: string, data: unknown): void {
  mkdirSync(dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.${randomUUID()}.tmp`;
  const serialized = `${JSON.stringify(data, null, 2)}\n`;

  try {
    writeFileSync(tmpPath, serialized, { encoding: 'utf-8', mode: 0o600 });

    let lastErr: unknown = null;
    for (let attempt = 1; attempt <= MAX_RENAME_ATTEMPTS; attempt += 1) {
      try {
        renameSync(tmpPath, filePath);
        return;
      } catch (err) {
        lastErr = err;
        const code =
          err && typeof err === 'object' && 'code' in err
            ? String((err as { code?: unknown }).code)
            : '';
        if (!RETRYABLE_RENAME_CODES.has(code) || attempt === MAX_RENAME_ATTEMPTS) {
          throw err;
        }
        sleepSync(10 * attempt);
      }
    }
    throw lastErr;
  } catch (err) {
    try {
      if (existsSync(tmpPath)) {
        unlinkSync(tmpPath);
      }
    } catch {
      // Best-effort cleanup of temp file.
    }
    throw err;
  }
}

export function backupCorruptFile(filePath: string): string | null {
  if (!existsSync(filePath)) return null;
  const backupPath = `${filePath}.corrupt.${Date.now()}`;
  try {
    renameSync(filePath, backupPath);
    return backupPath;
  } catch {
    try {
      copyFileSync(filePath, backupPath);
      return backupPath;
    } catch {
      return null;
    }
  }
}

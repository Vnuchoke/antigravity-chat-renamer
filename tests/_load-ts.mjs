import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import esbuild from 'esbuild';

const REPO_ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const cache = new Map();
let tempRoot = null;

function ensureTempRoot() {
  if (!tempRoot) {
    tempRoot = mkdtempSync(join(tmpdir(), 'chat-renamer-ts-loader-'));
    process.on('exit', () => {
      try {
        rmSync(tempRoot, { recursive: true, force: true });
      } catch {
        // Best-effort cleanup.
      }
    });
  }
  return tempRoot;
}

/**
 * Transpiles and bundles a TypeScript module under the repo root into a
 * temporary ESM file using esbuild, returning the dynamically imported module.
 * Compatible with Node 20, 22, and 26 with zero extra dependencies.
 */
export async function loadTsModule(relativePath) {
  const absPath = resolve(REPO_ROOT, relativePath);
  if (cache.has(absPath)) {
    return cache.get(absPath);
  }

  const outFile = join(ensureTempRoot(), `mod-${cache.size}-${Date.now()}.mjs`);
  await esbuild.build({
    entryPoints: [absPath],
    bundle: true,
    platform: 'node',
    target: 'node20',
    format: 'esm',
    outfile: outFile,
    sourcemap: false,
    logLevel: 'silent',
  });

  const mod = await import(pathToFileURL(outFile).href);
  cache.set(absPath, mod);
  return mod;
}

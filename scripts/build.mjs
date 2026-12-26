import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = resolve(__dirname, '..');
const distDir = resolve(root, 'dist');

mkdirSync(distDir, { recursive: true });

// 1. Bundle MCP server
await esbuild.build({
  entryPoints: [resolve(root, 'src/server.ts')],
  bundle: true,
  platform: 'node',
  target: 'node20',
  format: 'esm',
  outfile: resolve(distDir, 'server.mjs'),
  banner: {
    js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);",
  },
  sourcemap: false,
  minify: false,
});

// 2. Bundle browser UI into a single self-contained HTML file
const uiResult = await esbuild.build({
  entryPoints: [resolve(root, 'src/ui/app.ts')],
  bundle: true,
  platform: 'browser',
  target: 'es2022',
  format: 'iife',
  write: false,
  minify: true,
});

const jsCode = uiResult.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const cssCode = readFileSync(resolve(root, 'src/ui/styles.css'), 'utf-8').replace(/<\/style/gi, '<\\/style');
const template = readFileSync(resolve(root, 'src/ui/index.html'), 'utf-8');

const html = template
  .replace('/*__INLINE_CSS__*/', () => cssCode)
  .replace('/*__INLINE_JS__*/', () => jsCode);

writeFileSync(resolve(distDir, 'app.html'), html, 'utf-8');

const sizeKb = (Buffer.byteLength(html, 'utf-8') / 1024).toFixed(1);
console.log(`Built dist/server.mjs and dist/app.html (${sizeKb} KiB)`);

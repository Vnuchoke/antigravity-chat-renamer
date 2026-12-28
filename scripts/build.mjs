import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = resolve(__dirname, '..');
const distDir = resolve(root, 'dist');

const pkgJson = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf-8'));
const pluginJson = JSON.parse(readFileSync(resolve(root, 'plugin.json'), 'utf-8'));

const pkgVersion = typeof pkgJson.version === 'string' ? pkgJson.version.trim() : '';
const pluginVersion = typeof pluginJson.version === 'string' ? pluginJson.version.trim() : '';

if (!pkgVersion || !pluginVersion || pkgVersion !== pluginVersion) {
  throw new Error(
    `Version mismatch between package.json ("${pkgVersion}") and plugin.json ("${pluginVersion}").`,
  );
}

const versionDefine = {
  __PLUGIN_VERSION__: JSON.stringify(pkgVersion),
};

mkdirSync(distDir, { recursive: true });

// 1. Bundle MCP server
const serverOut = resolve(distDir, 'server.mjs');
await esbuild.build({
  entryPoints: [resolve(root, 'src/server.ts')],
  bundle: true,
  platform: 'node',
  target: 'node20',
  format: 'esm',
  outfile: serverOut,
  banner: {
    js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);",
  },
  define: versionDefine,
  sourcemap: false,
  minify: false,
});

// 2. Bundle zero-dep cross-OS ConversationService CLI
const cliOut = resolve(distDir, 'conv-cli.mjs');
await esbuild.build({
  entryPoints: [resolve(root, 'src/conv-cli.ts')],
  bundle: true,
  platform: 'node',
  target: 'node20',
  format: 'esm',
  outfile: cliOut,
  banner: {
    js: '#!/usr/bin/env node',
  },
  define: versionDefine,
  sourcemap: false,
  minify: false,
});

// 3. Bundle browser UI into a single self-contained HTML file
const uiResult = await esbuild.build({
  entryPoints: [resolve(root, 'src/ui/app.ts')],
  bundle: true,
  platform: 'browser',
  target: 'es2022',
  format: 'iife',
  write: false,
  minify: true,
  define: versionDefine,
});

const jsCode = uiResult.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const cssCode = readFileSync(resolve(root, 'src/ui/styles.css'), 'utf-8').replace(
  /<\/style/gi,
  '<\\/style',
);
const template = readFileSync(resolve(root, 'src/ui/index.html'), 'utf-8');

const CSS_MARKER = '/*__INLINE_CSS__*/';
const JS_MARKER = '/*__INLINE_JS__*/';

if (!template.includes(CSS_MARKER)) {
  throw new Error(`src/ui/index.html is missing required marker "${CSS_MARKER}".`);
}
if (!template.includes(JS_MARKER)) {
  throw new Error(`src/ui/index.html is missing required marker "${JS_MARKER}".`);
}

const html = template
  .replace(CSS_MARKER, () => cssCode)
  .replace(JS_MARKER, () => jsCode);

const appOut = resolve(distDir, 'app.html');
writeFileSync(appOut, html, 'utf-8');

const formatKiB = (bytes) => `${(bytes / 1024).toFixed(1)} KiB`;
const serverBytes = statSync(serverOut).size;
const cliBytes = statSync(cliOut).size;
const appBytes = Buffer.byteLength(html, 'utf-8');

console.log(
  [
    `Built v${pkgVersion}:`,
    `  dist/server.mjs   ${formatKiB(serverBytes)}`,
    `  dist/conv-cli.mjs ${formatKiB(cliBytes)}`,
    `  dist/app.html     ${formatKiB(appBytes)}`,
  ].join('\n'),
);

import { execFileSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function runVite(args) {
  const bin = resolve(root, 'node_modules', 'vite', 'bin', 'vite.js');
  execFileSync(process.execPath, [bin, ...args], { cwd: root, stdio: 'inherit' });
}

const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'));

// 1) Main build: background SW + options page + offscreen document.
runVite(['build']);

// 2) Content script build (classic script, IIFE, no shared chunks).
runVite(['build', '--config', 'vite.config.content.ts']);

// 3) Inject package.json version into the built manifest.
const distDir = resolve(root, 'dist');
if (!existsSync(distDir)) mkdirSync(distDir, { recursive: true });
const manifest = JSON.parse(readFileSync(resolve(root, 'manifest.json'), 'utf8'));
manifest.version = pkg.version;
writeFileSync(resolve(distDir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n', 'utf8');

// 4) PNG icons live in public/icons and are copied by Vite; verify they exist.
for (const size of [16, 32, 48, 128]) {
  const icon = resolve(distDir, 'icons', `icon${size}.png`);
  if (!existsSync(icon)) {
    console.warn(`[build] missing icon: ${icon} (run: npm run icons)`);
  }
}

// 4.5) Copy ONNX runtime wasm assets next to the bundle (offscreen local embedding).
//      transformers.js (web build) loads `ort-wasm-simd-threaded.asyncify.{mjs,wasm}`
//      relative to `env.backends.onnx.wasm.wasmPaths`, which offscreen/main.ts points
//      at `chrome-extension://<id>/ort/`.
const ortSrc = resolve(root, 'node_modules', 'onnxruntime-web', 'dist');
const ortOut = resolve(distDir, 'ort');
if (existsSync(ortSrc)) {
  mkdirSync(ortOut, { recursive: true });
  for (const f of ['ort-wasm-simd-threaded.asyncify.mjs', 'ort-wasm-simd-threaded.asyncify.wasm']) {
    copyFileSync(resolve(ortSrc, f), resolve(ortOut, f));
  }
}
// Vite also emits a hashed copy of the same wasm into assets/ (from import.meta.url
// handling inside onnxruntime-web). We serve the unhashed copy from ort/ instead,
// so drop the duplicate to keep the package small.
const assetsDir = resolve(distDir, 'assets');
if (existsSync(assetsDir)) {
  for (const f of readdirSync(assetsDir)) {
    if (/^ort-wasm-.*\.wasm$/.test(f)) {
      rmSync(resolve(assetsDir, f), { force: true });
    }
  }
}

console.log(`[build] SightChat v${pkg.version} built → dist/`);

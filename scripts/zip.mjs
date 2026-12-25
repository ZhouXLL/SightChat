import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'));
const dist = resolve(root, 'dist');
if (!existsSync(dist)) {
  console.error('dist/ not found. Run "npm run build" first.');
  process.exit(1);
}
const outDir = resolve(root, 'release');
if (!existsSync(outDir)) mkdirSync(outDir, { recursive: true });
const zipPath = resolve(outDir, `sightchat-v${pkg.version}.zip`);
if (existsSync(zipPath)) rmSync(zipPath);

if (process.platform === 'win32') {
  execFileSync(
    'powershell.exe',
    ['-NoProfile', '-Command', `Compress-Archive -Path "${dist}\\*" -DestinationPath "${zipPath}" -Force`],
    { stdio: 'inherit' },
  );
} else {
  execFileSync('zip', ['-r', zipPath, '.'], { cwd: dist, stdio: 'inherit' });
}
console.log(`[zip] ${zipPath}`);

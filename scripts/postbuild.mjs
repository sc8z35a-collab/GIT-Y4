import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmpDir = path.join(root, '.build_tmp');
const tmpHtml = path.join(tmpDir, 'dev.html');
const tmpAssets = path.join(tmpDir, 'assets');
const outHtml = path.join(root, 'index.html');
const outAssets = path.join(root, 'assets');
const swPath = path.join(root, 'sw.js');

try {
  if (!fs.existsSync(tmpHtml)) {
    throw new Error('Missing .build_tmp/dev.html');
  }
  if (!fs.existsSync(tmpAssets)) {
    throw new Error('Missing .build_tmp/assets');
  }

  // 1. Collect freshly built JS & CSS bundles deterministically before touching live root outputs
  const stagedNames = fs
    .readdirSync(tmpAssets)
    .filter((name) => !name.endsWith('.webmanifest') && !name.startsWith('icon-'))
    .sort((a, b) => a.localeCompare(b));
  if (stagedNames.length === 0) {
    throw new Error('No bundle assets found in .build_tmp/assets');
  }

  // 2. Normalize root index.html so PWA manifest & icons always resolve cleanly from repo root (./), never ./assets/
  let html = fs.readFileSync(tmpHtml, 'utf8');
  html = html.replace(/href="\.\/assets\/manifest-[^"]+\.webmanifest"/g, 'href="./manifest.webmanifest"');
  html = html.replace(/href="\.\/assets\/(icon-(?:192|512|maskable-512))-[^"]+\.png"/g, 'href="./icons/$1.png"');
  fs.writeFileSync(outHtml, html, 'utf8');

  // 3. Replace root ./assets/ cleanly with freshly hashed JS & CSS bundles only
  fs.rmSync(outAssets, { recursive: true, force: true });
  fs.mkdirSync(outAssets, { recursive: true });
  const builtFiles = [];
  for (const name of stagedNames) {
    fs.copyFileSync(path.join(tmpAssets, name), path.join(outAssets, name));
    builtFiles.push(`./assets/${name}`);
  }

  // 4. Inject exact built bundle paths + deterministic cache version hash into sw.js
  if (fs.existsSync(swPath)) {
    const buildHash = crypto.createHash('sha256').update(builtFiles.join('|')).digest('hex').slice(0, 16);
    const swOrig = fs.readFileSync(swPath, 'utf8');
    const cacheNameRe = /const CACHE_NAME = '[^']+';/;
    const assetsRe = /const BUILT_ASSETS = \[[\s\S]*?\];/;
    if (!cacheNameRe.test(swOrig) || !assetsRe.test(swOrig)) {
      throw new Error('sw.js is missing CACHE_NAME or BUILT_ASSETS declarations');
    }
    const assetsListStr = builtFiles.map((f) => `  '${f}',`).join('\n');
    const sw = swOrig
      .replace(cacheNameRe, `const CACHE_NAME = 'narrow50-tower-${buildHash}';`)
      .replace(assetsRe, `const BUILT_ASSETS = [\n${assetsListStr}\n];`);
    fs.writeFileSync(swPath, sw, 'utf8');
  }

  console.log(`[postbuild] Published root index.html + ${builtFiles.length} bundle assets for GitHub Pages & PWA.`);
} catch (err) {
  console.error(`[postbuild] ${err?.message || err}`);
  process.exitCode = 1;
} finally {
  // 5. Always remove temporary build folder even if an error occurred
  fs.rmSync(tmpDir, { recursive: true, force: true });
}

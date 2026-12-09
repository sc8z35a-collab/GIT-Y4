import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';
import { fileURLToPath } from 'url';
import { KTX2Encoder } from '@babylonjs/ktx2encoder';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const texDir = path.join(root, 'textures');
const ktxOutDir = path.join(texDir, 'ktx2');
const basisSrcDir = path.join(root, 'node_modules/three/examples/jsm/libs/basis');
const basisOutDir = path.join(root, 'basis');
const paletteOutPath = path.join(root, 'src/texturePalette.js');

// Exact NORMAL_STRENGTH table synced with src/textures.js
const NORMAL_STRENGTH = {
  wood_floor: 1.35,
  wood_walnut_floor: 1.45,
  parquet_oak: 1.50,
  wood_slats: 2.2,
  tile_caramel_brick: 2.4,
  brick_red_classic: 2.4,
  brick_aged_dark: 2.5,
  tatami: 1.75,
  tatami_ryukyu: 1.65,
  tatami_aged: 1.85,
  yakisugi_dark: 2.5,
  yakisugi_deep: 2.6,
  terrazzo_white: 0.9,
  terrazzo_emerald: 1.0,
  plaster_beige: 1.4,
  plaster_sage: 1.35,
  shikkui_white: 1.4,
  concrete_pcon: 1.7,
  concrete_cedar_form: 2.2,
  tile_blue_bath: 1.8,
  tile_emerald_gloss: 1.9,
  tile_cobalt_mosaic: 2.0,
  tile_white_small: 1.8,
  tile_beige_grid: 1.5,
  tile_grey_stone: 1.6,
  tile_checker_stone: 1.3,
  tile_mosaic_mint: 2.0,
  wainscot_wood: 1.6,
  wainscot_rustic: 2.1,
  wood_scratched_cedar: 1.9,
  plywood_attic: 1.5,
  wood_deck: 2.1,
  fabric_grey_sofa: 1.5,
  carpet_beige: 1.6,
  carpet_charcoal_tile: 1.8,
  cork_board: 1.7,
  pegboard_wood: 2.3,
  paver_red_brick: 2.3,
  paver_moss_stones: 2.5,
  paver_granite_grid: 2.2,
  stone_cistern_grey: 2.3,
  stone_moss_wall: 2.4,
  stone_wet_granite: 2.3,
  crate_wood: 2.2,
  timber_logs: 2.5,
  forest_mulch_ground: 2.0,
  green_wall: 2.0,
  wood_lattice_dark: 1.9,
};

function copyBasisTranscoder() {
  fs.mkdirSync(basisOutDir, { recursive: true });
  for (const fname of ['basis_transcoder.js', 'basis_transcoder.wasm']) {
    fs.copyFileSync(path.join(basisSrcDir, fname), path.join(basisOutDir, fname));
  }
  console.log('[ktx2] Synced Three.js Basis transcoder -> ./basis/');
}

function computeSobelNormalRGBA(rgba, size, strength) {
  const lum = new Float32Array(size * size);
  for (let i = 0; i < size * size; i++) {
    const o = i << 2;
    lum[i] = (0.299 * rgba[o] + 0.587 * rgba[o + 1] + 0.114 * rgba[o + 2]) * (1 / 255.0);
  }
  const out = new Uint8Array(size * size * 4);
  const mask = size - 1;
  for (let y = 0; y < size; y++) {
    const ym = (y - 1) & mask;
    const yp = (y + 1) & mask;
    const rowM = ym * size;
    const rowC = y * size;
    const rowP = yp * size;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1) & mask;
      const xp = (x + 1) & mask;
      const tl = lum[rowM + xm], tc = lum[rowM + x], tr = lum[rowM + xp];
      const ml = lum[rowC + xm],                      mr = lum[rowC + xp];
      const bl = lum[rowP + xm], bc = lum[rowP + x], br = lum[rowP + xp];
      const gx = (tr + 2 * mr + br) - (tl + 2 * ml + bl);
      const gy = (bl + 2 * bc + br) - (tl + 2 * tc + tr);
      let nx = -gx * strength;
      let ny = gy * strength;
      const invLen = 1.0 / Math.sqrt(nx * nx + ny * ny + 1.0);
      nx *= invLen;
      ny *= invLen;
      const nz = invLen;
      const idx = (rowC + x) << 2;
      out[idx] = ((nx * 0.5 + 0.5) * 255 + 0.5) | 0;
      out[idx + 1] = ((ny * 0.5 + 0.5) * 255 + 0.5) | 0;
      out[idx + 2] = ((nz * 0.5 + 0.5) * 255 + 0.5) | 0;
      out[idx + 3] = 255;
    }
  }
  return out;
}

async function main() {
  copyBasisTranscoder();
  fs.mkdirSync(ktxOutDir, { recursive: true });

  // Load local Basis encoder JS & WASM binary directly from @babylonjs/ktx2encoder/wasm (no network fetch!)
  const wasmDir = path.join(root, 'node_modules/@babylonjs/ktx2encoder/wasm');
  const wasmBuf = fs.readFileSync(path.join(wasmDir, 'basis_encoder.wasm'));
  const { createRequire } = await import('module');
  const req = createRequire(import.meta.url);
  const basisFactory = req(path.join(wasmDir, 'basis_encoder.js'));
  KTX2Encoder.JSModule = basisFactory;
  KTX2Encoder.WasmBinary = wasmBuf.buffer.slice(wasmBuf.byteOffset, wasmBuf.byteOffset + wasmBuf.byteLength);

  const encoder = new KTX2Encoder();
  await encoder._initializeAsync();

  const pngFiles = fs.readdirSync(texDir).filter((f) => f.endsWith('.png')).sort();
  console.log(`[ktx2] Processing ${pngFiles.length} PNG textures -> 256x256 KTX2 (ETC1S) + pre-baked Sobel normals (UASTC)...`);

  // Batch-decode & Lanczos-resize all PNGs into raw RGBA buffers via Python PIL in one fast pass
  const tmpRawDir = path.join(root, '.ktx2_raw_tmp');
  fs.rmSync(tmpRawDir, { recursive: true, force: true });
  fs.mkdirSync(tmpRawDir, { recursive: true });

  const pyScript = `
import json, os, sys
from PIL import Image

tex_dir, out_dir = sys.argv[1], sys.argv[2]
avg_colors = {}
files = sorted(f for f in os.listdir(tex_dir) if f.endswith('.png'))
for fn in files:
    name = fn[:-4]
    p = os.path.join(tex_dir, fn)
    with Image.open(p) as im:
        im = im.convert('RGBA')
        im256 = im.resize((256, 256), Image.Resampling.LANCZOS)
        with open(os.path.join(out_dir, name + '_256.rgba'), 'wb') as f:
            f.write(im256.tobytes())
        im64 = im.resize((64, 64), Image.Resampling.LANCZOS)
        with open(os.path.join(out_dir, name + '_64.rgba'), 'wb') as f:
            f.write(im64.tobytes())
        im1 = im.resize((1, 1), Image.Resampling.BOX)
        r, g, b, _ = im1.getpixel((0, 0))
        avg_colors[name] = [r, g, b]
with open(os.path.join(out_dir, 'avg_colors.json'), 'w') as f:
    json.dump(avg_colors, f)
`;
  execFileSync('python3', ['-c', pyScript, texDir, tmpRawDir], { stdio: 'inherit' });
  const avgColors = JSON.parse(fs.readFileSync(path.join(tmpRawDir, 'avg_colors.json'), 'utf8'));

  let totalPngBytes = 0;
  let totalKtxAlbedoBytes = 0;
  let totalKtxNormalBytes = 0;
  const prebakedNormals = [];

  try {
    for (let i = 0; i < pngFiles.length; i++) {
      const fn = pngFiles[i];
      const name = fn.slice(0, -4);
      totalPngBytes += fs.statSync(path.join(texDir, fn)).size;

      const raw256 = fs.readFileSync(path.join(tmpRawDir, `${name}_256.rgba`));
      const ktxAlbedo = await encoder.encode(
        new Uint8Array(raw256.buffer, raw256.byteOffset, raw256.byteLength),
        256,
        256,
        {
          usage: 'color',
          generateMipmaps: true,
          flipY: true,
          etc1sQualityLevel: 160,
          etc1sCompressionLevel: 2,
        },
      );
      fs.writeFileSync(path.join(ktxOutDir, `${name}.ktx2`), ktxAlbedo);
      totalKtxAlbedoBytes += ktxAlbedo.byteLength;

      if (NORMAL_STRENGTH[name]) {
        const raw64 = fs.readFileSync(path.join(tmpRawDir, `${name}_64.rgba`));
        const nRgba = computeSobelNormalRGBA(raw64, 64, NORMAL_STRENGTH[name]);
        const ktxNormal = await encoder.encode(
          nRgba,
          64,
          64,
          {
            usage: 'normal',
            generateMipmaps: true,
            flipY: true,
            uastcQualityLevel: 2,
            zstandard: true,
          },
        );
        fs.writeFileSync(path.join(ktxOutDir, `${name}_n.ktx2`), ktxNormal);
        totalKtxNormalBytes += ktxNormal.byteLength;
        prebakedNormals.push(name);
      }

      if ((i + 1) % 25 === 0 || i === pngFiles.length - 1) {
        console.log(`[ktx2] Encoded ${i + 1}/${pngFiles.length}...`);
      }
    }
  } finally {
    fs.rmSync(tmpRawDir, { recursive: true, force: true });
  }

  // Add procedural texture average colors for Dev Lite mode consistency
  const procAvg = {
    warehouse_corrugated_steel: [118, 122, 128],
    warehouse_epoxy_floor: [111, 117, 124],
    armor_steel_plate: [78, 89, 102],
    iron_shutter_slat: [84, 89, 95],
    container_corrugated: [58, 69, 60],
    secret_cedar_plank: [132, 92, 60],
    airship_composite_hull: [198, 204, 212],
    silo_blast_armor: [74, 82, 92],
    silo_hazard_deck: [92, 96, 98],
    airship_cabin_teak: [128, 86, 52],
  };
  Object.assign(avgColors, procAvg);

  const paletteSrc = `// Auto-generated by scripts/build_ktx2_textures.mjs — do not hand-edit.
// Pre-computed exact 1x1 average sRGB colors (for instant zero-pop placeholders & Dev Hyper-Lite mode)
// and catalog of pre-baked KTX2 albedo & Sobel normal maps.

export const TEXTURE_AVG_COLORS = ${JSON.stringify(avgColors, null, 2)};

export const KTX2_ALBEDO_SET = new Set(${JSON.stringify(pngFiles.map((f) => f.slice(0, -4)))});

export const KTX2_NORMAL_SET = new Set(${JSON.stringify(prebakedNormals)});
`;
  fs.writeFileSync(paletteOutPath, paletteSrc, 'utf8');

  const mb = (b) => (b / (1024 * 1024)).toFixed(2);
  console.log(`[ktx2] COMPLETE!`);
  console.log(`  Original 125 PNGs:         ${mb(totalPngBytes)} MB`);
  console.log(`  125 Albedo KTX2 (ETC1S):   ${mb(totalKtxAlbedoBytes)} MB (${(totalPngBytes / totalKtxAlbedoBytes).toFixed(1)}x smaller!)`);
  console.log(`  ${prebakedNormals.length} Normal KTX2 (UASTC+Zstd): ${mb(totalKtxNormalBytes)} MB`);
  console.log(`  Total KTX2 (Albedo+Norm):  ${mb(totalKtxAlbedoBytes + totalKtxNormalBytes)} MB`);
}

main().catch((err) => {
  console.error('[ktx2] FAILED:', err);
  process.exit(1);
});

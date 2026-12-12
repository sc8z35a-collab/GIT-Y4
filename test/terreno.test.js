import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { MOUNTAIN_PEAKS, NATURAL_FORDS, TERRENO_WORLD as world, evalMainRiver } from '../src/terreno/terrenoConfig.js';
import { buildTerrenoGeomorphology } from '../src/terreno/terrenoGeomorphology.js';

const terrain = buildTerrenoGeomorphology();
after(() => terrain.dispose());

test('elevations stay within the world limits, including between atlas cells', () => {
  const low = world.minSurfaceASL - world.baseElevationASL;
  const high = world.maxSurfaceASL - world.baseElevationASL;
  for (const h of terrain.heights) {
    assert.ok(h >= low - 0.001 && h <= high + 0.001);
  }
  for (let z = world.minZ; z <= world.maxZ; z += 710) {
    for (let x = world.minX; x <= world.maxX; x += 705) {
      const h = terrain.getTerrainHeightAt(x, z);
      assert.ok(h >= low && h <= high, `Invalid height ${h} at ${x}, ${z}`);
    }
  }
});

test('the home, village and southern facility remain level', () => {
  const south = world.southRect;
  const pads = [
    [world.compoundCenterX, world.compoundCenterZ, world.compoundGroundY],
    [world.villageCenterX, world.villageCenterZ, world.villageGroundY],
    [(south.minX + south.maxX) / 2, (south.minZ + south.maxZ) / 2, terrain.southRectY],
  ];
  for (const [x, z, y] of pads) {
    for (const offset of [-5, 0, 5]) {
      assert.equal(terrain.getTerrainHeightAt(x + offset, z - offset), y);
      assert.equal(terrain.getNormalAt(x + offset, z - offset).slope, 0);
    }
  }
});

test('the centre of every ford stays 42 cm below the water', () => {
  for (const ford of NATURAL_FORDS) {
    const { x, waterY } = evalMainRiver(ford.z);
    const depth = waterY - terrain.getTerrainHeightAt(x, ford.z);
    assert.ok(Math.abs(depth - 0.42) < 0.001, ford.nameJp);
  }
});

test('the northern summit retains relief within the snow belt', () => {
  const peak = MOUNTAIN_PEAKS.find(p => p.id === 'pk_hokushin_yari');
  const top = terrain.getTerrainHeightAt(peak.x, peak.z);
  assert.ok(Math.abs(top + world.baseElevationASL - peak.height) < 50);
  const slopes = [[400, 0], [-400, 0], [0, 400], [0, -400]];
  const drops = slopes.map(([dx, dz]) => top - terrain.getTerrainHeightAt(peak.x + dx, peak.z + dz));
  assert.ok(Math.max(...drops) > 100, 'Summit clipped to a plateau');
});

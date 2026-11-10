import { describe, expect, it } from "vitest";

import {
  createRadialGlazeDiscLookup,
  radialHybridUnwrapUvs,
} from "./kintsugi/glaze-disc-uv";
import { glazeDiscTilingScale } from "./kintsugi/glaze-library";
import { mugHandleCage } from "./kintsugi/handle-mesh";
import { createVesselSurfaces } from "./kintsugi/vessel-profile";

function meanAnisotropy(
  positions: Float32Array,
  uvs: Float32Array,
  mask?: Float32Array,
): number {
  let sum = 0;
  let count = 0;

  for (let triangle = 0; triangle < positions.length; triangle += 9) {
    const vertex = triangle / 3;

    if (
      mask &&
      (mask[vertex] <= 0.5 || mask[vertex + 1] <= 0.5 || mask[vertex + 2] <= 0.5)
    ) {
      continue;
    }

    const e1 = [
      positions[triangle + 3] - positions[triangle],
      positions[triangle + 4] - positions[triangle + 1],
      positions[triangle + 5] - positions[triangle + 2],
    ];
    const e2 = [
      positions[triangle + 6] - positions[triangle],
      positions[triangle + 7] - positions[triangle + 1],
      positions[triangle + 8] - positions[triangle + 2],
    ];
    const uv0 = vertex * 2;
    const du1 = [uvs[uv0 + 2] - uvs[uv0], uvs[uv0 + 3] - uvs[uv0 + 1]];
    const du2 = [uvs[uv0 + 4] - uvs[uv0], uvs[uv0 + 5] - uvs[uv0 + 1]];
    const length1 = Math.hypot(e1[0], e1[1], e1[2]);
    const length2 = Math.hypot(e2[0], e2[1], e2[2]);
    const map1 = Math.hypot(du1[0], du1[1]);
    const map2 = Math.hypot(du2[0], du2[1]);

    if (length1 < 1e-8 || length2 < 1e-8) {
      continue;
    }

    const ratio1 = map1 / length1;
    const ratio2 = map2 / length2;
    const anisotropy =
      Math.max(ratio1, ratio2) / Math.max(1e-8, Math.min(ratio1, ratio2));

    sum += anisotropy;
    count += 1;
  }

  return sum / Math.max(1, count);
}

describe("kintsugi mug handle glaze uv", () => {
  it("kintsugi acceptance: mug handle uses a tube chart instead of collapsing the strap", () => {
    const mug = createVesselSurfaces("mug");
    const cage = mugHandleCage();
    const soup = new Float32Array(cage.indices.length * 3);

    for (let index = 0; index < cage.indices.length; index += 1) {
      const vertex = cage.indices[index] * 3;

      soup[index * 3] = cage.positions[vertex];
      soup[index * 3 + 1] = cage.positions[vertex + 1];
      soup[index * 3 + 2] = cage.positions[vertex + 2];
    }

    const lookup = createRadialGlazeDiscLookup(mug, glazeDiscTilingScale);
    const hybrid = radialHybridUnwrapUvs(soup, lookup);
    let handleCount = 0;

    for (let vertex = 0; vertex < hybrid.handle.length; vertex += 1) {
      if (hybrid.handle[vertex] > 0.5) {
        handleCount += 1;
      }
    }

    // Fillet verts near the wall can still hit the lathe profile; the free
    // strap must use the tube chart.
    expect(handleCount / hybrid.handle.length).toBeGreaterThan(0.7);
    // Cylindrical body projection on the strap was ~1.9 mean anisotropy; the
    // tube chart should stay near isotropic so speckles stay round.
    expect(meanAnisotropy(soup, hybrid.strip, hybrid.handle)).toBeLessThan(1.45);

    const apex = lookup.uvAt(0.69, 0.42, 0.02);
    const side = lookup.uvAt(0.66, 0.42, 0.04);

    expect(apex.handle).toBeGreaterThan(0.5);
    expect(side.handle).toBeGreaterThan(0.5);
    expect(Math.abs(apex.stripU - side.stripU)).toBeGreaterThan(0.01);
  });
});

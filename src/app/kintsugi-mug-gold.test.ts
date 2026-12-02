import { describe, expect, it } from "vitest";

import { buildFracture } from "./kintsugi/fracture";
import { plateSeamFinLift } from "./kintsugi/plate-seam-finish";
import { buildSeamGeometry } from "./kintsugi/seams";
import { crackBranching, mugSeamScale, shardsPerStrike } from "./kintsugi/scene";
import { finishVaseSeam } from "./kintsugi/vase-seam-fins";
import { createVesselSurfaces } from "./kintsugi/vessel-profile";

// scene.ts scales the mug's gap, gold width, and relief by mugSeamScale; the mug lathe doubles its seam rows to keep the bowl's rows per bead.
function struckMug(impacts: { s: number; theta: number }[]) {
  const mug = createVesselSurfaces("mug");
  const scale = mugSeamScale;
  const relief = 0.0051 * scale;
  const fracture = buildFracture(mug, {
    branching: crackBranching,
    density: shardsPerStrike,
    gapHalf: 0.0055 * scale,
    impacts,
    seed: 21,
    width: 0.054 * scale,
  });
  const seams = buildSeamGeometry(mug, fracture.seamPaths, {
    gapHalf: 0.0055 * scale,
    relief,
    seed: 21,
    width: 0.054 * scale,
    widthModel: fracture.widthModel,
  });

  return { mug, relief, seams };
}

// Highest lift above the outer lathe skin of any crack-wall vertex (the tail
// the builder appends after both caps: coverage 0.03 and faces == uv.y).
function wallLift(
  seams: ReturnType<typeof struckMug>["seams"],
  mug: ReturnType<typeof struckMug>["mug"],
): number {
  const profile = Array.from({ length: 1025 }, (_, step) => mug.outerFast(0, step / 1024));
  let max = Number.NEGATIVE_INFINITY;

  for (let index = seams.totalVertexCount - 1; index >= 0; index -= 1) {
    if (
      Math.abs(seams.coverages[index] - 0.03) > 1e-4 ||
      seams.faces[index] !== seams.uvs[index * 2 + 1]
    ) {
      break;
    }

    const r = Math.hypot(seams.positions[index * 3], seams.positions[index * 3 + 2]);
    const y = seams.positions[index * 3 + 1];
    let best = Number.POSITIVE_INFINITY;
    let lift = 0;

    for (const skin of profile) {
      const distance = (skin.x - r) ** 2 + (skin.y - y) ** 2;

      if (distance < best) {
        best = distance;
        lift = (r - skin.x) * skin.nx + (y - skin.y) * skin.ny;
      }
    }

    if (best < 0.03 * 0.03) {
      max = Math.max(max, lift);
    }
  }

  return max;
}

describe("kintsugi mug gold", () => {
  it("kintsugi acceptance: mug gold sits between the body proportion and the bowl width", () => {
    const body = createVesselSurfaces("mug").metrics.uvRadius ?? 1;

    expect(body).toBeGreaterThan(0.4);
    expect(body).toBeLessThan(0.5);
    expect(mugSeamScale).toBeGreaterThan(body);
    expect(mugSeamScale).toBeLessThan(1);
    expect(createVesselSurfaces("mug").metrics.seamRowCount).toBe(448);
  });

  it("kintsugi acceptance: mug gold has no fins or crack wall standing proud of the clay", () => {
    for (const impacts of [
      [{ s: 0.6, theta: 1.2 }],
      [
        { s: 0.5, theta: 2.5 },
        { s: 0.3, theta: -2 },
      ],
    ]) {
      const { mug, relief, seams } = struckMug(impacts);

      expect(plateSeamFinLift(seams, mug, relief)).toBeGreaterThan(0.003);
      expect(wallLift(seams, mug)).toBeGreaterThan(0.003);

      finishVaseSeam(seams, mug, relief);

      expect(plateSeamFinLift(seams, mug, relief)).toBe(0);
      expect(wallLift(seams, mug)).toBeLessThan(0.0002);
    }
  });
});

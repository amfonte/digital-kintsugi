import { describe, expect, it } from "vitest";

import { buildFracture } from "./kintsugi/fracture";
import { plateSeamFinLift } from "./kintsugi/plate-seam-finish";
import { buildSeamGeometry } from "./kintsugi/seams";
import { crackBranching, shardsPerStrike } from "./kintsugi/scene";
import { finishVaseSeam, seatVaseShards } from "./kintsugi/vase-seam-fins";
import { createVesselSurfaces } from "./kintsugi/vessel-profile";

const relief = 0.0051;

function struckVase(impacts = [{ s: 0.75, theta: 0.4 }]) {
  const vase = createVesselSurfaces("vase");
  const fracture = buildFracture(vase, {
    branching: crackBranching,
    density: shardsPerStrike,
    gapHalf: 0.0055,
    impacts,
    seed: 21,
    width: 0.054,
  });
  const seams = buildSeamGeometry(vase, fracture.seamPaths, {
    gapHalf: 0.0055,
    relief,
    seed: 21,
    width: 0.054,
    widthModel: fracture.widthModel,
  });

  return { seams, vase };
}

// The crack walls are appended after both cap grids: a tail of vertices with
// coverage 0.03 and faces == uv.y (depth w). Deep cap gold also reads 0.03.
function wallTail(seams: ReturnType<typeof struckVase>["seams"]): Set<number> {
  const walls = new Set<number>();

  for (let index = seams.totalVertexCount - 1; index >= 0; index -= 1) {
    if (
      Math.abs(seams.coverages[index] - 0.03) > 1e-4 ||
      seams.faces[index] !== seams.uvs[index * 2 + 1]
    ) {
      break;
    }

    walls.add(index);
  }

  return walls;
}

// Highest lift above the outer clay of any crack-wall vertex (constant 0.03
// coverage). The wall belongs in the crack; above ~0 it shows beside the cap.
function wallLift(seams: ReturnType<typeof struckVase>["seams"], vase: ReturnType<typeof struckVase>["vase"]): number {
  let max = Number.NEGATIVE_INFINITY;

  for (const index of wallTail(seams)) {

    const x = seams.positions[index * 3];
    const y = seams.positions[index * 3 + 1];
    const z = seams.positions[index * 3 + 2];
    const r = Math.hypot(x, z);
    let best = Number.POSITIVE_INFINITY;
    let lift = 0;

    for (let step = 0; step <= 1024; step += 1) {
      const skin = vase.outerFast(0, step / 1024);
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

describe("kintsugi vase gold", () => {
  it("kintsugi acceptance: vase shoulder gold has no wall ridge beside or through the cap", () => {
    const { seams, vase } = struckVase();

    expect(plateSeamFinLift(seams, vase, relief)).toBeGreaterThan(0.012);
    expect(wallLift(seams, vase)).toBeGreaterThan(0.003);

    finishVaseSeam(seams, vase, relief);

    expect(plateSeamFinLift(seams, vase, relief)).toBe(0);
    expect(wallLift(seams, vase)).toBeLessThan(0.0002);
  });

  it("kintsugi acceptance: vase cap uv follows meridian arc length at bowl scale", () => {
    const { seams, vase } = struckVase();
    const before = Float32Array.from(seams.uvs);
    const walls = wallTail(seams);

    finishVaseSeam(seams, vase, relief);

    let checked = 0;

    for (let index = 0; index < seams.totalVertexCount; index += 1) {
      const coord = before[index * 2 + 1];

      if (walls.has(index) || coord < 0.3 || coord > 0.6) {
        continue;
      }

      // The vase body runs ~3.8 world per unit s against the bowl's 1.37.
      expect(seams.uvs[index * 2 + 1] / coord).toBeGreaterThan(2.2);
      checked += 1;
    }

    expect(checked).toBeGreaterThan(100);
  });

  it("kintsugi acceptance: vase junction pools stay solid gold after repeated strikes", () => {
    const { seams, vase } = struckVase([
      { s: 0.75, theta: 0.4 },
      { s: 0.5, theta: 0.9 },
      { s: 0.6, theta: -0.3 },
      { s: 0.35, theta: 0.5 },
    ]);
    // Cap coverage is the clamped field, so the widest gold (junction pools)
    // also reads 0.03, like the wall. Seating it opened holes at junctions.
    const walls = wallTail(seams);
    const before = Float32Array.from(seams.positions);
    let deep = 0;

    finishVaseSeam(seams, vase, relief);

    for (let index = 0; index < seams.totalVertexCount; index += 1) {
      if (walls.has(index) || Math.abs(seams.coverages[index] - 0.03) > 1e-4) {
        continue;
      }

      deep += 1;
      expect(seams.positions[index * 3]).toBe(before[index * 3]);
      expect(seams.positions[index * 3 + 1]).toBe(before[index * 3 + 1]);
    }

    expect(deep).toBeGreaterThan(500);
  });
  it("kintsugi acceptance: vase clay stays inside the foot when cracks cross it", () => {
    const vase = createVesselSurfaces("vase");
    const fracture = buildFracture(vase, {
      branching: crackBranching,
      density: shardsPerStrike,
      gapHalf: 0.0055,
      impacts: [
        { s: 0.15, theta: 0.4 },
        { s: 0.12, theta: 1.2 },
        { s: 0.18, theta: -0.4 },
        { s: 0.3, theta: 0.8 },
      ],
      seed: 21,
      width: 0.054,
    });
    const samples = 4096;
    const profile = Array.from({ length: samples + 1 }, (_, index) =>
      vase.outerFast(0, index / samples),
    );
    // Height above the outer skin of the clay vertex that stands furthest
    // outside it. The foot is a ~90 degree turn; edges retreated near it overshot.
    const worstLift = (): number => {
      let worst = 0;

      for (const shard of fracture.shards) {
        for (const positions of [shard.glazePositions, shard.bisquePositions]) {
          for (let vertex = 0; vertex < positions.length; vertex += 3) {
            const y = positions[vertex + 1];

            if (y > 0.1) {
              continue;
            }

            const r = Math.hypot(positions[vertex], positions[vertex + 2]);
            let best = Number.POSITIVE_INFINITY;
            let lift = 0;

            for (const sample of profile) {
              const distance = (sample.x - r) ** 2 + (sample.y - y) ** 2;

              if (distance < best) {
                best = distance;
                lift = (r - sample.x) * sample.nx + (y - sample.y) * sample.ny;
              }
            }

            worst = Math.max(worst, lift);
          }
        }
      }

      return worst;
    };

    expect(worstLift()).toBeGreaterThan(0.008);
    seatVaseShards(fracture.shards, vase);
    expect(worstLift()).toBeLessThan(0.0005);
  });
  it("kintsugi acceptance: vase wall gold seats under the clay across the foot ring", () => {
    const vase = createVesselSurfaces("vase");
    const strike = () =>
      buildFracture(vase, {
        branching: crackBranching,
        density: shardsPerStrike,
        gapHalf: 0.0055,
        impacts: [
          { s: 0.06, theta: 0.4 },
          { s: 0.11, theta: 1.4 },
          { s: 0.12, theta: -0.6 },
          { s: 0.09, theta: 2.4 },
          { s: 0.13, theta: 3.4 },
        ],
        seed: 21,
        width: 0.054,
      });
    const samples = 2048;
    const profile = Array.from({ length: samples + 1 }, (_, index) =>
      vase.outerFast(0, index / samples),
    );
    // Highest wall vertex above the clay as built, on the foot ring's slopes.
    // The shard mesh chords that bend ~5 mm inside the true profile, so wall
    // gold seated against the profile lay on top of the clay as flat flakes.
    const wallAboveClay = (claySag: Float32Array | undefined): number => {
      const fracture = strike();
      const sag = seatVaseShards(fracture.shards, vase);
      const seams = buildSeamGeometry(vase, fracture.seamPaths, {
        gapHalf: 0.0055,
        relief,
        seed: 21,
        width: 0.054,
        widthModel: fracture.widthModel,
      });
      const walls = wallTail(seams);

      finishVaseSeam(seams, vase, relief, claySag ? sag : undefined);

      let worst = Number.NEGATIVE_INFINITY;

      for (const index of walls) {
        const x = seams.positions[index * 3];
        const y = seams.positions[index * 3 + 1];
        const r = Math.hypot(x, seams.positions[index * 3 + 2]);
        let best = Number.POSITIVE_INFINITY;
        let nearest = 0;

        for (let sample = 0; sample <= samples; sample += 1) {
          const distance = (profile[sample].x - r) ** 2 + (profile[sample].y - y) ** 2;

          if (distance < best) {
            best = distance;
            nearest = sample;
          }
        }

        if (nearest < 0.1 * samples || nearest > 0.14 * samples || best > 0.03 * 0.03) {
          continue;
        }

        const point = profile[nearest];
        const lift = (r - point.x) * point.nx + (y - point.y) * point.ny;

        worst = Math.max(worst, lift - sag[nearest]);
      }

      return worst;
    };

    expect(wallAboveClay(undefined)).toBeGreaterThan(0.002);
    expect(wallAboveClay(new Float32Array(0))).toBeLessThan(0.0005);
  });
});

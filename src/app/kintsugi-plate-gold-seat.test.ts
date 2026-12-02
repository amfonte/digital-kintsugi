import { describe, expect, it } from "vitest";

import { buildFracture } from "./kintsugi/fracture";
import { finishPlateSeam, plateFootOuterTunnel } from "./kintsugi/plate-seam-finish";
import { buildSeamGeometry } from "./kintsugi/seams";
import { crackBranching, shardsPerStrike } from "./kintsugi/scene";
import { seatPlateWall, seatVaseShards } from "./kintsugi/vase-seam-fins";
import { createVesselSurfaces } from "./kintsugi/vessel-profile";

describe("kintsugi plate gold seat", () => {
  // Same order as scene.ts: shards seat before the gold is built, the gold
  // gets the plate foot pass, then the vase's whole-wall seat.
  it("kintsugi acceptance: plate clay and crack walls stay under the underside skin", () => {
    const plate = createVesselSurfaces("plate");
    const relief = 0.0051;
    const fracture = buildFracture(plate, {
      branching: crackBranching,
      density: shardsPerStrike,
      gapHalf: 0.0055,
      impacts: [
        { s: 0.5, theta: 0.4 },
        { s: 0.3, theta: 2.5 },
        { s: 0.85, theta: 4.4 },
      ],
      seed: 21,
      width: 0.054,
    });
    const samples = 2048;
    const profile = Array.from({ length: samples + 1 }, (_, index) => plate.outerFast(0, index / samples));
    const lift = (x: number, y: number, z: number): number | null => {
      const r = Math.hypot(x, z);
      let best = Number.POSITIVE_INFINITY;
      let value = 0;

      for (const sample of profile) {
        const distance = (sample.x - r) ** 2 + (sample.y - y) ** 2;

        if (distance < best) {
          best = distance;
          value = (r - sample.x) * sample.nx + (y - sample.y) * sample.ny;
        }
      }

      return best < 0.03 * 0.03 ? value : null;
    };
    const worstClay = (): number => {
      let worst = 0;

      for (const shard of fracture.shards) {
        for (const positions of [shard.glazePositions, shard.bisquePositions]) {
          for (let vertex = 0; vertex < positions.length; vertex += 3) {
            const value = lift(positions[vertex], positions[vertex + 1], positions[vertex + 2]);

            if (value !== null) {
              worst = Math.max(worst, value);
            }
          }
        }
      }

      return worst;
    };

    // Foot ring and the underside roll into the rim overshoot by up to ~0.01.
    expect(worstClay()).toBeGreaterThan(0.005);

    seatVaseShards(fracture.shards, plate);

    expect(worstClay()).toBeLessThan(0.0005);

    const seams = buildSeamGeometry(plate, fracture.seamPaths, {
      gapHalf: 0.0055,
      relief,
      seed: 21,
      width: 0.054,
      widthModel: fracture.widthModel,
    });

    finishPlateSeam(seams, plate, relief);

    let wallStart = seams.totalVertexCount;

    while (
      wallStart > 0 &&
      Math.abs(seams.coverages[wallStart - 1] - 0.03) <= 1e-4 &&
      seams.faces[wallStart - 1] === seams.uvs[(wallStart - 1) * 2 + 1]
    ) {
      wallStart -= 1;
    }

    const worstWall = (): number => {
      let worst = Number.NEGATIVE_INFINITY;

      for (let index = wallStart; index < seams.totalVertexCount; index += 1) {
        const value = lift(seams.positions[index * 3], seams.positions[index * 3 + 1], seams.positions[index * 3 + 2]);

        if (value !== null) {
          worst = Math.max(worst, value);
        }
      }

      return worst;
    };
    const cap = seams.positions.slice(0, wallStart * 3);

    // The foot pass seats only the outer row; deeper rows stood ~0.0045 proud.
    expect(worstWall()).toBeGreaterThan(0.003);

    const tunnel = plateFootOuterTunnel(seams, plate);

    seatPlateWall(seams, plate, relief);

    expect(worstWall()).toBeLessThan(0);
    expect(seams.positions.slice(0, wallStart * 3)).toEqual(cap);
    // The tuned foot seat is left alone: no deeper tunnel under the cap.
    expect(plateFootOuterTunnel(seams, plate)).toBe(tunnel);
  }, 30_000);
});

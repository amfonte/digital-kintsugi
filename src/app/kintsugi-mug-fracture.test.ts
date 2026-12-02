import { describe, expect, it } from "vitest";

import { buildFracture } from "./kintsugi/fracture";
import { crackBranching, mugSeamScale, shardsPerStrike } from "./kintsugi/scene";
import { createVesselSurfaces } from "./kintsugi/vessel-profile";

// Same scaled gap/width scene.ts uses for the mug (body radius 0.45).
function struckMug(impacts: { s: number; theta: number }[]) {
  const mug = createVesselSurfaces("mug");
  const scale = mugSeamScale;

  return buildFracture(mug, {
    branching: crackBranching,
    density: shardsPerStrike,
    gapHalf: 0.0055 * scale,
    impacts,
    seed: 21,
    width: 0.054 * scale,
  });
}

const nearHandle = [
  { s: 0.55, theta: 0.5 },
  { s: 0.4, theta: -0.45 },
];

describe("kintsugi mug fracture", () => {
  it("kintsugi acceptance: mug shards open a clean channel instead of meeting flush", () => {
    const fracture = struckMug([{ s: 0.6, theta: 1.2 }, ...nearHandle]);
    const cell = 0.01;
    const buckets = new Map<string, { shard: number; x: number; y: number; z: number }[]>();

    fracture.shards.forEach((shard, index) => {
      for (let corner = 0; corner < shard.glazePositions.length; corner += 3) {
        const x = shard.glazePositions[corner];
        const y = shard.glazePositions[corner + 1];
        const z = shard.glazePositions[corner + 2];
        const key = `${Math.floor(x / cell)}|${Math.floor(y / cell)}|${Math.floor(z / cell)}`;
        const list = buckets.get(key) ?? [];

        list.push({ shard: index, x, y, z });
        buckets.set(key, list);
      }
    });

    let closest = Number.POSITIVE_INFINITY;

    for (const [key, list] of buckets) {
      const [bx, by, bz] = key.split("|").map(Number);

      for (let dx = -1; dx <= 1; dx += 1) {
        for (let dy = -1; dy <= 1; dy += 1) {
          for (let dz = -1; dz <= 1; dz += 1) {
            const other = buckets.get(`${bx + dx}|${by + dy}|${bz + dz}`);

            if (!other) {
              continue;
            }

            for (const a of list) {
              for (const b of other) {
                if (a.shard !== b.shard) {
                  closest = Math.min(closest, Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z));
                }
              }
            }
          }
        }
      }
    }

    // The Blender shell dealt whole triangles to shards: shared vertices, 0 gap.
    expect(fracture.shards.length).toBeGreaterThan(3);
    expect(closest).toBeGreaterThan(0.002);
  });

  it("kintsugi acceptance: mug cracks route around the handle and the strap stays one shard", () => {
    const fracture = struckMug(nearHandle);

    for (const path of fracture.seamPaths) {
      for (const point of path.points) {
        const theta = point.theta - 2 * Math.PI * Math.round(point.theta / (2 * Math.PI));
        const outer = createVesselSurfaces("mug").outerPoint(0, point.s);

        // Roots and fillets sit at |theta| < 0.3, y 0.13-0.71.
        expect(Math.abs(theta) < 0.3 && outer.y > 0.13 && outer.y < 0.71).toBe(false);
      }
    }

    const strapOwners = new Set<number>();

    fracture.shards.forEach((shard, index) => {
      for (let corner = 0; corner < shard.glazePositions.length; corner += 3) {
        if (shard.glazePositions[corner] > 0.6) {
          strapOwners.add(index);
        }
      }
    });

    expect(strapOwners.size).toBe(1);
  });
});

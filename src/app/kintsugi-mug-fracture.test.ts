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

    // The Blender shell dealt whole triangles to shards: shared vertices, gap
    // ~0.0001. The open channel is ~0.008; where several junctions crowd
    // together beside the handle roots it narrows to ~0.0009-0.0015 (the
    // single hard handle zone did the same, 0.0013 in a random sweep), so the
    // bar sits well above flush but below those pinches.
    expect(fracture.shards.length).toBeGreaterThan(3);
    expect(closest).toBeGreaterThan(0.0008);
  });

  it("kintsugi acceptance: mug cracks route around the handle roots and the strap stays one shard", () => {
    const fracture = struckMug(nearHandle);

    for (const path of fracture.seamPaths) {
      for (const point of path.points) {
        const theta = point.theta - 2 * Math.PI * Math.round(point.theta / (2 * Math.PI));
        const outer = createVesselSurfaces("mug").outerPoint(0, point.s);
        // Root fillets measured from the bake: lower y 0.16-0.33 to |theta|
        // 0.18, upper y 0.52-0.72 to |theta| 0.26.
        const onLowerRoot = Math.abs(theta) < 0.18 && outer.y > 0.16 && outer.y < 0.33;
        const onUpperRoot = Math.abs(theta) < 0.26 && outer.y > 0.52 && outer.y < 0.72;

        expect(onLowerRoot || onUpperRoot).toBe(false);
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

  it("kintsugi acceptance: a mug crack can run through the hole between the handle roots", () => {
    const mug = createVesselSurfaces("mug");
    const fracture = struckMug([{ s: 0.45, theta: -0.7 }]);
    const throughHole = fracture.seamPaths.some((path) =>
      path.points.some((point) => {
        const theta = point.theta - 2 * Math.PI * Math.round(point.theta / (2 * Math.PI));
        const y = mug.outerPoint(0, point.s).y;

        return Math.abs(theta) < 0.1 && y > 0.36 && y < 0.5;
      }),
    );

    expect(throughHole).toBe(true);
  });

  it("kintsugi acceptance: a crack through the handle hole does not always loop under the lower root", () => {
    // The lower root leaves with the handle, so a crack through the hole has
    // to close its chunk somewhere. Each strike styles that chunk: some close a
    // loop under the root, others run the outline down over the foot onto the
    // base, so it reads from the side as a crack passing straight on.
    const mug = createVesselSurfaces("mug");
    const wrap = (theta: number) => theta - 2 * Math.PI * Math.round(theta / (2 * Math.PI));
    let loops = 0;
    let runsOff = 0;

    for (const impact of [
      { s: 0.45, theta: -0.75 },
      { s: 0.45, theta: -0.5 },
      { s: 0.45, theta: -0.3 },
      { s: 0.73, theta: -0.3 },
      { s: 0.45, theta: 0.3 },
      { s: 0.6, theta: 0.3 },
    ]) {
      const points = struckMug([impact]).seamPaths.flatMap((path) => path.points);
      const heightAt = (s: number) => mug.outerPoint(0, s).y;
      const throughHole = points.some(
        (point) => Math.abs(wrap(point.theta)) < 0.1 && heightAt(point.s) > 0.36 && heightAt(point.s) < 0.5,
      );
      const onBase = points.some((point) => Math.abs(wrap(point.theta)) < 0.6 && heightAt(point.s) < 0.03);

      expect(throughHole).toBe(true);

      if (onBase) {
        runsOff += 1;
      } else {
        loops += 1;
      }
    }

    expect(loops).toBeGreaterThan(0);
    expect(runsOff).toBeGreaterThan(0);
  });

  it("kintsugi acceptance: mug strikes never leave a hollow island ring", () => {
    // This strike used to ring the lower handle root: the handle's own chunk,
    // sealed off by a crack through the hole, read as a gold loop joined to
    // nothing. Islands fold into their surroundings instead.
    for (const impacts of [
      [{ s: 0.7327787775546313, theta: -0.7420998975634575 }],
      [{ s: 0.6, theta: 1.2 }, ...nearHandle],
    ]) {
      const fracture = struckMug(impacts);

      expect(fracture.seamPaths.some((path) => path.closed)).toBe(false);
    }
  });
});

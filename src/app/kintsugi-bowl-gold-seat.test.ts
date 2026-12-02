import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { seatBowlCap, seatBowlShards, seatBowlWall } from "./kintsugi/bowl-seam-seat";
import { buildFracture } from "./kintsugi/fracture";
import { buildSeamGeometry } from "./kintsugi/seams";
import { crackBranching, shardsPerStrike } from "./kintsugi/scene";
import { createVesselSurfaces } from "./kintsugi/vessel-profile";

const bowl = createVesselSurfaces("bowl");

// Independent of bowl-seam-seat.ts: brute-force the meridian at the vertex's
// own theta, then a fine local scan.
function lift(x: number, y: number, z: number): { lift: number; s: number } {
  const theta = Math.atan2(z, x);
  const distanceAt = (s: number): number => {
    const p = bowl.outerFast(theta, s);

    return (p.x - x) ** 2 + (p.y - y) ** 2 + (p.z - z) ** 2;
  };
  let bestS = 0;
  let best = Number.POSITIVE_INFINITY;

  for (let index = 0; index <= 400; index += 1) {
    const distance = distanceAt(index / 400);

    if (distance < best) {
      best = distance;
      bestS = index / 400;
    }
  }

  const coarse = bestS;

  for (let index = -100; index <= 100; index += 1) {
    const s = Math.min(1, Math.max(0, coarse + index / 40000));
    const distance = distanceAt(s);

    if (distance < best) {
      best = distance;
      bestS = s;
    }
  }

  const p = bowl.outerAt(theta, bestS);

  return { lift: (x - p.x) * p.nx + (y - p.y) * p.ny + (z - p.z) * p.nz, s: bestS };
}

describe("kintsugi bowl gold seat", () => {
  it("kintsugi acceptance: bowl foot-ring clay and crack walls stay under the skin", () => {
    const relief = 0.0051;
    const fracture = buildFracture(bowl, {
      branching: crackBranching,
      density: shardsPerStrike,
      gapHalf: 0.0055,
      impacts: [
        { s: 0.1, theta: 0.4 },
        { s: 0.25, theta: 2.5 },
        { s: 0.15, theta: 4.4 },
      ],
      seed: 21,
      width: 0.054,
    });
    // Only the base-rim band can flake; skip vertices plainly off the foot.
    const worstFootClay = (): number => {
      let worst = Number.NEGATIVE_INFINITY;

      for (const shard of fracture.shards) {
        for (const positions of [shard.glazePositions, shard.bisquePositions]) {
          for (let vertex = 0; vertex < positions.length; vertex += 3) {
            const x = positions[vertex];
            const y = positions[vertex + 1];
            const z = positions[vertex + 2];

            if (Math.hypot(x, z) > 0.42 || y > 0.12) {
              continue;
            }

            const hit = lift(x, y, z);

            if (hit.s >= 0.04 && hit.s <= 0.3) {
              worst = Math.max(worst, hit.lift);
            }
          }
        }
      }

      return worst;
    };

    expect(worstFootClay()).toBeGreaterThan(0.002);

    seatBowlShards(fracture.shards, bowl);

    expect(worstFootClay()).toBeLessThan(0.0002);

    const seams = buildSeamGeometry(bowl, fracture.seamPaths, {
      gapHalf: 0.0055,
      relief,
      seed: 21,
      width: 0.054,
      widthModel: fracture.widthModel,
    });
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
        const hit = lift(seams.positions[index * 3], seams.positions[index * 3 + 1], seams.positions[index * 3 + 2]);

        // The lip is out of scope: its rim crossing is tuned separately.
        if (hit.s <= 0.85) {
          worst = Math.max(worst, hit.lift);
        }
      }

      return worst;
    };
    const cap = seams.positions.slice(0, wallStart * 3);
    const lipWalls: number[] = [];

    for (let index = wallStart; index < seams.totalVertexCount; index += 1) {
      if (lift(seams.positions[index * 3], seams.positions[index * 3 + 1], seams.positions[index * 3 + 2]).s > 0.9) {
        lipWalls.push(index, ...seams.positions.slice(index * 3, index * 3 + 3));
      }
    }

    expect(worstWall()).toBeGreaterThan(0.001);

    seatBowlWall(seams, bowl, relief);

    expect(worstWall()).toBeLessThan(0);
    expect(seams.positions.slice(0, wallStart * 3)).toEqual(cap);

    // Lip walls are left exactly where the shared builder put them.
    for (let entry = 0; entry < lipWalls.length; entry += 4) {
      const index = lipWalls[entry];

      expect(Array.from(seams.positions.slice(index * 3, index * 3 + 3))).toEqual(lipWalls.slice(entry + 1, entry + 4));
    }

    expect(lipWalls.length).toBeGreaterThan(0);
  }, 60_000);

  it("kintsugi acceptance: bowl base cap follows the true skin and clears the foot-ring facets", () => {
    const relief = 0.0051;
    const baseSink = relief * 0.28;
    const build = () => {
      const fracture = buildFracture(bowl, {
        branching: crackBranching,
        density: shardsPerStrike,
        gapHalf: 0.0055,
        impacts: [
          { s: 0.1, theta: 0.4 },
          { s: 0.25, theta: 2.5 },
          { s: 0.15, theta: 4.4 },
        ],
        seed: 21,
        width: 0.054,
      });

      return buildSeamGeometry(bowl, fracture.seamPaths, {
        gapHalf: 0.0055,
        relief,
        seed: 21,
        width: 0.054,
        widthModel: fracture.widthModel,
      });
    };

    // The copied normal stencil must be the builder's: an ideal-normal, no-lift
    // pass reproduces every position and normal.
    const check = build();
    const checkPositions = check.positions.slice();
    const checkNormals = check.normals.slice();

    seatBowlCap(check, bowl, relief, true);

    for (let index = 0; index < checkPositions.length; index += 1) {
      expect(Math.abs(check.positions[index] - checkPositions[index])).toBeLessThan(1e-6);
      expect(Math.abs(check.normals[index] - checkNormals[index])).toBeLessThan(1e-5);
    }

    const seams = build();
    const before = seams.positions.slice();
    // Offset from the skin point under each grid vertex: direction vs the true
    // skin normal, and height along it.
    const measure = (positions: Float32Array, index: number) => {
      const skin = bowl.outerAt(seams.uvs[index * 2] * Math.PI * 2, seams.uvs[index * 2 + 1]);
      const dx = positions[index * 3] - skin.x;
      const dy = positions[index * 3 + 1] - skin.y;
      const dz = positions[index * 3 + 2] - skin.z;
      const length = Math.hypot(dx, dy, dz);
      const height = dx * skin.nx + dy * skin.ny + dz * skin.nz;

      return { angle: Math.acos(Math.min(1, Math.abs(height) / (length || 1))) * (180 / Math.PI), height, length };
    };
    const capEnd = (() => {
      let end = seams.totalVertexCount;

      while (
        end > 0 &&
        Math.abs(seams.coverages[end - 1] - 0.03) <= 1e-4 &&
        seams.faces[end - 1] === seams.uvs[(end - 1) * 2 + 1]
      ) {
        end -= 1;
      }

      return end;
    })();
    const inBand = (index: number, lo: number, hi: number): boolean =>
      seams.faces[index] === 0 && seams.uvs[index * 2 + 1] >= lo && seams.uvs[index * 2 + 1] <= hi;
    const creases = (index: number): boolean => inBand(index, 0.1, 0.12) || inBand(index, 0.17, 0.19);
    // Near-silhouette vertices: the sunken edge the clay facets cut through.
    const isEdge = (index: number): boolean => seams.coverages[index] > -0.004 && seams.coverages[index] < 0.004;
    let worstAngleBefore = 0;
    let highestEdgeBefore = Number.NEGATIVE_INFINITY;

    for (let index = 0; index < capEnd; index += 1) {
      if (inBand(index, 0.11, 0.18) && measure(before, index).length > 5e-4) {
        worstAngleBefore = Math.max(worstAngleBefore, measure(before, index).angle);
      }

      if (creases(index) && isEdge(index)) {
        highestEdgeBefore = Math.max(highestEdgeBefore, measure(before, index).height);
      }
    }

    expect(worstAngleBefore).toBeGreaterThan(25);
    expect(highestEdgeBefore).toBeLessThan(0);

    seatBowlCap(seams, bowl, relief);

    let worstAngle = 0;
    let lowestEdge = Number.POSITIVE_INFINITY;
    let crestDrift = 0;
    let crests = 0;
    let edges = 0;

    for (let index = 0; index < seams.totalVertexCount; index += 1) {
      const moved =
        seams.positions[index * 3] !== before[index * 3] ||
        seams.positions[index * 3 + 1] !== before[index * 3 + 1] ||
        seams.positions[index * 3 + 2] !== before[index * 3 + 2];

      // Walls, the inner face and everything above the base are untouched.
      if (index >= capEnd || !inBand(index, 0, 0.25)) {
        expect(moved).toBe(false);
        continue;
      }

      const after = measure(seams.positions, index);

      if (inBand(index, 0.11, 0.18) && after.length > 5e-4) {
        worstAngle = Math.max(worstAngle, after.angle);
      }

      if (creases(index) && isEdge(index)) {
        lowestEdge = Math.min(lowestEdge, after.height);
        edges += 1;
      }

      // The bead keeps its height: crests are re-aimed, not lifted.
      if (measure(before, index).length >= relief - baseSink - 1e-5) {
        crestDrift = Math.max(crestDrift, Math.abs(after.length - measure(before, index).length));
        crests += 1;
      }
    }

    // The smoothed true normal stays within a few degrees of the local one.
    expect(worstAngle).toBeLessThan(12);
    // The shards' facets on the creases stand up to 0.0023 proud of the skin;
    // the sunken edge sat at -0.0014. It now sits above the skin.
    expect(edges).toBeGreaterThan(200);
    expect(lowestEdge).toBeGreaterThan(5e-4);
    expect(crests).toBeGreaterThan(5);
    expect(crestDrift).toBeLessThan(2e-5);
  }, 60_000);

  it("kintsugi freeze: bowl seat runs only in the bowl branches of scene.ts", () => {
    const scene = readFileSync(
      join(dirname(fileURLToPath(import.meta.url)), "kintsugi", "scene.ts"),
      "utf8",
    );
    const calls = [...scene.matchAll(/seatBowl(Shards|Wall|Cap)\(/g)];

    expect(calls).toHaveLength(3);

    for (const call of calls) {
      const before = scene.slice(0, call.index);
      const branch = before.slice(before.lastIndexOf("if ("));

      expect(branch).toMatch(/^if \(this\.isDefaultOrBowl\(\)\)/);
    }

    // The default form is built by the constructor, so appliedVesselPreset is
    // null for it; the check falls back to the default id, which is the bowl.
    expect(scene).toMatch(
      /private isDefaultOrBowl\(\): boolean \{\s*return \(this\.appliedVesselPreset \?\? defaultVesselPresetId\) === "bowl";\s*\}/,
    );
  });
});

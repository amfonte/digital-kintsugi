import { describe, expect, it } from "vitest";

import { buildFracture, type FractureSettings, type ImpactPoint } from "./kintsugi/fracture";
import { buildSeamGeometry } from "./kintsugi/seams";
import { crackBranching, shardsPerStrike } from "./kintsugi/scene";
import { createVesselSurfaces, vaseVesselSSegments } from "./kintsugi/vessel-profile";

function struck(
  settings: Omit<FractureSettings, "impacts">,
  impacts: readonly ImpactPoint[],
): FractureSettings {
  return { ...settings, impacts };
}

describe("kintsugi vase profile", () => {
  it("kintsugi acceptance: vase silhouette matches the Blender lathe", () => {
    const vase = createVesselSurfaces("vase");
    const { height, maxRadius } = vase.metrics;

    expect(maxRadius).toBeCloseTo(1, 3);
    expect(height / maxRadius).toBeGreaterThan(2.85);
    expect(height / maxRadius).toBeLessThan(2.9);
    expect(vase.metrics.poleSampling).toBe("cap");
    expect(vase.metrics.unwrap).toBe("radial");
    expect(vase.metrics.sSegments).toBe(vaseVesselSSegments);
    expect(vase.metrics.wellFloorS).toBeGreaterThan(0.12);
    expect(vase.metrics.wellFloorS).toBeLessThan(0.22);

    let minY = Number.POSITIVE_INFINITY;
    let footRadius = 0;
    let maxOuterR = 0;
    let maxOuterY = 0;
    let neckRadius = Number.POSITIVE_INFINITY;
    let neckY = 0;
    let lipRadius = 0;

    for (let index = 0; index <= 240; index += 1) {
      const s = index / 240;
      const outer = vase.outerPoint(0, s);
      const inner = vase.innerPoint(0, s);
      const outerR = Math.hypot(outer.x, outer.z);
      const innerR = Math.hypot(inner.x, inner.z);

      expect(outer.y).toBeGreaterThan(-0.004);
      expect(outer.y).toBeLessThan(height + 0.01);
      expect(outerR).toBeLessThan(1.004);

      if (s >= 0.2 && s <= 0.98) {
        expect(Math.abs(outer.y - inner.y)).toBeLessThan(0.012);
        expect(outerR - innerR).toBeGreaterThan(0.03);
      }

      if (outer.y < minY) {
        minY = outer.y;
        footRadius = outerR;
      }

      if (outerR > maxOuterR) {
        maxOuterR = outerR;
        maxOuterY = outer.y;
      }

      if (outer.y > height * 0.9 && outer.y < height * 0.97 && outerR < neckRadius) {
        neckRadius = outerR;
        neckY = outer.y;
      }

      if (outer.y > height * 0.97) {
        lipRadius = Math.max(lipRadius, outerR);
      }
    }

    const floor = vase.innerPoint(0, 0.04);
    const underside = vase.outerPoint(0, 0);
    const recessFloor = vase.outerPoint(0, 0.08);
    let footWall = vase.outerPoint(0, 0.12);

    for (let index = 0; index <= 240; index += 1) {
      const outer = vase.outerPoint(0, index / 240);
      const outerR = Math.hypot(outer.x, outer.z);

      if (outerR >= 0.512 && outerR <= 0.522 && outer.y < 0.02) {
        footWall = outer;
      }
    }

    const rimOuter = vase.outerPoint(0, 1);
    const rimInner = vase.innerPoint(0, 1);

    expect(minY).toBeLessThan(0.004);
    expect(footRadius).toBeGreaterThan(0.52);
    expect(footRadius).toBeLessThan(0.57);
    expect(floor.y).toBeGreaterThan(0.04);
    expect(floor.y).toBeLessThan(0.05);
    expect(underside.y).toBeGreaterThan(0.02);
    expect(underside.y).toBeLessThan(floor.y);
    expect(Math.hypot(recessFloor.x, recessFloor.z)).toBeGreaterThan(0.28);
    expect(Math.hypot(recessFloor.x, recessFloor.z)).toBeLessThan(0.36);
    expect(recessFloor.y).toBeGreaterThan(0.024);
    expect(Math.hypot(footWall.x, footWall.z)).toBeGreaterThan(0.51);
    expect(Math.hypot(footWall.x, footWall.z)).toBeLessThan(0.53);
    expect(footWall.y).toBeGreaterThan(0.003);
    expect(footWall.y).toBeLessThan(0.012);
    expect(footWall.y).toBeLessThan(recessFloor.y - 0.012);
    expect(footRadius).toBeGreaterThan(Math.hypot(footWall.x, footWall.z));
    expect(minY).toBeLessThan(0.002);
    expect(maxOuterR).toBeGreaterThan(0.998);
    expect(maxOuterY).toBeGreaterThan(height * 0.6);
    expect(maxOuterY).toBeLessThan(height * 0.78);
    expect(neckRadius).toBeGreaterThan(0.37);
    expect(neckRadius).toBeLessThan(0.42);
    expect(neckY).toBeGreaterThan(height * 0.9);
    expect(lipRadius).toBeGreaterThan(neckRadius + 0.015);
    expect(lipRadius).toBeLessThan(0.44);
    expect(rimOuter.y).toBeGreaterThan(height - 0.002);
    expect(rimInner.y).toBeGreaterThan(rimOuter.y - 0.001);
    expect(Math.hypot(rimInner.x, rimInner.z)).toBeLessThan(Math.hypot(rimOuter.x, rimOuter.z));

    const floorNormal = vase.innerAt(0.4, 0.04);
    const wallNormal = vase.outerAt(0.2, 0.55);
    const recessNormal = vase.outerAt(0, 0.08);

    expect(floorNormal.ny).toBeGreaterThan(0.8);
    expect(Math.hypot(wallNormal.nx, wallNormal.nz)).toBeGreaterThan(0.7);
    expect(recessNormal.ny).toBeLessThan(-0.8);
  });

  it("kintsugi acceptance: vase meridian rings follow the foot and the lip", () => {
    const vase = createVesselSurfaces("vase");
    const meridian = vase.metrics.meridianFromGrid;
    const segments = vase.metrics.sSegments ?? vaseVesselSSegments;

    expect(meridian).toEqual(expect.any(Function));

    if (!meridian) {
      throw new Error("vase meridianFromGrid missing");
    }

    expect(meridian(0)).toBeCloseTo(0, 6);
    expect(meridian(1)).toBeCloseTo(1, 6);
    expect(meridian(0.5)).toBeGreaterThan(0.2);
    expect(meridian(0.5)).toBeLessThan(0.85);

    let previous = 0;
    let lipRings = 0;
    let bellyRings = 0;
    let footRings = 0;
    const lipPoints: Array<{ r: number; y: number }> = [];

    for (let index = 0; index <= segments; index += 1) {
      const s = meridian(index / segments);

      expect(s).toBeGreaterThanOrEqual(previous - 1e-6);

      if (s > 0.94) {
        lipRings += 1;
        const outer = vase.outerPoint(0, s);

        lipPoints.push({ r: Math.hypot(outer.x, outer.z), y: outer.y });
      }

      if (s > 0.1 && s < 0.18) {
        footRings += 1;
      }

      if (s > 0.45 && s < 0.7) {
        bellyRings += 1;
      }

      previous = s;
    }

    expect(lipRings).toBeGreaterThan(8);
    expect(footRings).toBeGreaterThan(7);
    expect(bellyRings).toBeGreaterThan(5);

    expect(lipPoints.length).toBeGreaterThan(8);

    const uniqueLip: Array<{ r: number; y: number }> = [];

    for (const point of lipPoints) {
      const previous = uniqueLip[uniqueLip.length - 1];

      if (
        previous &&
        Math.hypot(point.r - previous.r, point.y - previous.y) < 1e-6
      ) {
        continue;
      }

      uniqueLip.push(point);
    }

    let maxTurn = 0;

    for (let index = 1; index < uniqueLip.length - 1; index += 1) {
      const a = uniqueLip[index - 1];
      const b = uniqueLip[index];
      const c = uniqueLip[index + 1];
      const abx = b.r - a.r;
      const aby = b.y - a.y;
      const bcx = c.r - b.r;
      const bcy = c.y - b.y;
      const ab = Math.hypot(abx, aby);
      const bc = Math.hypot(bcx, bcy);

      if (ab < 1e-6 || bc < 1e-6) {
        continue;
      }

      const dot = Math.min(1, Math.max(-1, (abx * bcx + aby * bcy) / (ab * bc)));

      maxTurn = Math.max(maxTurn, Math.acos(dot));
    }

    expect(uniqueLip.length).toBeGreaterThan(10);
    expect(maxTurn).toBeLessThan(0.7);
  });

  it("kintsugi acceptance: vase well gold uses the bowl cap and skips floor walls", () => {
    const settings = {
      gapHalf: 0.0055,
      relief: 0.0051,
      seed: 21,
      width: 0.054,
    };
    const vase = createVesselSurfaces("vase");
    const bowl = createVesselSurfaces("bowl");
    const floorS = vase.metrics.wellFloorS ?? 0.16;
    const vaseFracture = buildFracture(
      vase,
      struck({ branching: crackBranching, density: shardsPerStrike, seed: 21 }, [
        { s: 0.06, theta: 0.4 },
        { s: 0.55, theta: 1.2 },
      ]),
    );
    const bowlFracture = buildFracture(
      bowl,
      struck({ branching: crackBranching, density: shardsPerStrike, seed: 21 }, [
        { s: 0.02, theta: 0.4 },
      ]),
    );
    const vaseSeams = buildSeamGeometry(vase, vaseFracture.seamPaths, {
      ...settings,
      widthModel: vaseFracture.widthModel,
    });
    const bowlSeams = buildSeamGeometry(bowl, bowlFracture.seamPaths, {
      ...settings,
      widthModel: bowlFracture.widthModel,
    });
    const floorY = vase.innerPoint(0, 0.04).y;
    const floorOffsets: number[] = [];
    let floorMidWall = 0;
    let wallMidWall = 0;
    let floorCovered = 0;
    let floorProud = 0;

    for (let index = 0; index < vaseSeams.totalVertexCount; index += 1) {
      const radius = Math.hypot(
        vaseSeams.positions[index * 3],
        vaseSeams.positions[index * 3 + 2],
      );
      const y = vaseSeams.positions[index * 3 + 1];
      const face = vaseSeams.faces[index];

      if (face > 0.15 && face < 0.85) {
        if (radius < 0.42 && y < floorY + 0.04) {
          floorMidWall += 1;
        }

        if (y > 0.4 && y < vase.metrics.height * 0.85) {
          wallMidWall += 1;
        }
      }

      if (vaseSeams.coverages[index] < 0 || face < 0.5) {
        continue;
      }

      if (radius > 0.42 || y > floorY + 0.05) {
        continue;
      }

      floorCovered += 1;
      floorOffsets.push(
        Math.hypot(
          vaseSeams.offsets[index * 3],
          vaseSeams.offsets[index * 3 + 1],
          vaseSeams.offsets[index * 3 + 2],
        ),
      );

      if (y > floorY - 0.004) {
        floorProud += 1;
      }
    }

    const bowlHeights: number[] = [];

    for (let index = 0; index < bowlSeams.totalVertexCount; index += 1) {
      if (bowlSeams.coverages[index] < 0 || bowlSeams.faces[index] < 0.5) {
        continue;
      }

      const radius = Math.hypot(
        bowlSeams.positions[index * 3],
        bowlSeams.positions[index * 3 + 2],
      );

      if (radius > 0.45) {
        continue;
      }

      bowlHeights.push(
        Math.hypot(
          bowlSeams.offsets[index * 3],
          bowlSeams.offsets[index * 3 + 1],
          bowlSeams.offsets[index * 3 + 2],
        ),
      );
    }

    floorOffsets.sort((a, b) => a - b);
    bowlHeights.sort((a, b) => a - b);
    const vaseHigh = floorOffsets[Math.floor(floorOffsets.length * 0.95)] ?? 0;
    const bowlHigh = bowlHeights[Math.floor(bowlHeights.length * 0.8)] ?? 0;

    expect(floorS).toBeLessThan(0.25);
    expect(vaseSeams.totalVertexCount).toBeLessThan(220_000);
    expect(vaseFracture.shardCount).toBeGreaterThan(1);
    expect(floorCovered).toBeGreaterThan(40);
    expect(floorProud / floorCovered).toBeGreaterThan(0.85);
    expect(floorOffsets.length).toBeGreaterThan(40);
    expect(bowlHeights.length).toBeGreaterThan(40);
    expect(bowlHigh).toBeGreaterThan(0.002);
    expect(vaseHigh).toBeGreaterThan(0.002);
    expect(vaseHigh).toBeGreaterThan(bowlHigh * 0.4);
    expect(vaseHigh).toBeLessThan(bowlHigh * 2.5);
    expect(floorMidWall).toBe(0);
    expect(wallMidWall).toBeGreaterThan(40);
  });
});

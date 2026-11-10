import { describe, expect, it } from "vitest";

import { buildFracture } from "./kintsugi/fracture";
import {
  mugHandleCage,
  mugHandleCoversWallPoint,
  tessellateMugHandle,
} from "./kintsugi/handle-mesh";
import { createVesselSurfaces, mugVesselSSegments } from "./kintsugi/vessel-profile";

describe("kintsugi mug profile", () => {
  it("kintsugi acceptance: mug silhouette matches the Blender lathe", () => {
    const mug = createVesselSurfaces("mug");
    const { height, maxRadius } = mug.metrics;

    expect(mug.metrics.poleSampling).toBe("cap");
    expect(mug.metrics.unwrap).toBe("radial");
    expect(mug.metrics.sSegments).toBe(mugVesselSSegments);
    expect(mug.metrics.wellFloorS).toBeGreaterThan(0.2);
    expect(mug.metrics.wellFloorS).toBeLessThan(0.32);
    expect(mug.handle).toBeDefined();
    expect(height).toBeGreaterThan(0.8);
    expect(height).toBeLessThan(0.82);
    expect(maxRadius).toBeGreaterThan(0.7);
    expect(maxRadius).toBeLessThan(0.85);
    // Handle padding is frame-only; glaze unwraps stay on the body radius.
    expect(mug.metrics.uvRadius).toBeGreaterThan(0.4);
    expect(mug.metrics.uvRadius).toBeLessThan(0.5);
    expect(mug.metrics.uvRadius!).toBeLessThan(maxRadius - 0.25);

    let minY = Number.POSITIVE_INFINITY;
    let footRadius = 0;
    let maxOuterR = 0;
    let maxOuterY = 0;

    for (let index = 0; index <= 240; index += 1) {
      const s = index / 240;
      const outer = mug.outerPoint(0, s);
      const outerR = Math.hypot(outer.x, outer.z);

      expect(outer.y).toBeGreaterThan(-0.004);
      expect(outer.y).toBeLessThan(height + 0.004);

      if (outer.y < minY) {
        minY = outer.y;
        footRadius = outerR;
      }

      if (outerR > maxOuterR) {
        maxOuterR = outerR;
        maxOuterY = outer.y;
      }
    }

    for (const y of [0.28, 0.45, 0.62]) {
      let outerR = 0;
      let innerR = 0;
      let outerDelta = Number.POSITIVE_INFINITY;
      let innerDelta = Number.POSITIVE_INFINITY;

      for (let index = 0; index <= 240; index += 1) {
        const s = index / 240;
        const outer = mug.outerPoint(0, s);
        const inner = mug.innerPoint(0, s);
        const outerGap = Math.abs(outer.y - y);
        const innerGap = Math.abs(inner.y - y);

        if (outerGap < outerDelta) {
          outerDelta = outerGap;
          outerR = Math.hypot(outer.x, outer.z);
        }

        if (innerGap < innerDelta) {
          innerDelta = innerGap;
          innerR = Math.hypot(inner.x, inner.z);
        }
      }

      expect(outerR - innerR).toBeGreaterThan(0.035);
    }

    const underside = mug.outerPoint(0, 0.02);
    const floor = mug.innerPoint(0, 0.04);
    const crest = mug.outerPoint(0, 1);
    const innerLip = mug.innerPoint(0, 1);

    expect(minY).toBeLessThan(0.003);
    expect(footRadius).toBeGreaterThan(0.24);
    expect(footRadius).toBeLessThan(0.27);
    expect(underside.y).toBeGreaterThan(0.012);
    expect(underside.y).toBeLessThan(0.02);
    expect(Math.hypot(underside.x, underside.z)).toBeLessThan(0.08);
    expect(floor.y).toBeGreaterThan(0.05);
    expect(floor.y).toBeLessThan(0.065);
    expect(Math.hypot(floor.x, floor.z)).toBeLessThan(0.08);
    expect(maxOuterR).toBeGreaterThan(0.44);
    expect(maxOuterR).toBeLessThan(0.46);
    expect(maxOuterY).toBeGreaterThan(height * 0.85);
    expect(maxOuterY).toBeLessThan(height - 0.01);
    expect(crest.y).toBeGreaterThan(height - 0.002);
    expect(Math.hypot(crest.x, crest.z)).toBeLessThan(maxOuterR - 0.01);
    expect(innerLip.y).toBeGreaterThan(crest.y - 0.006);
    expect(Math.hypot(innerLip.x, innerLip.z)).toBeLessThan(Math.hypot(crest.x, crest.z));

    const floorNormal = mug.innerAt(0.2, 0.04);
    const undersideNormal = mug.outerAt(0, 0.02);
    const wallNormal = mug.outerAt(0, 0.6);

    expect(floorNormal.ny).toBeGreaterThan(0.8);
    expect(undersideNormal.ny).toBeLessThan(-0.8);
    expect(Math.hypot(wallNormal.nx, wallNormal.nz)).toBeGreaterThan(0.7);
  });

  it("kintsugi acceptance: mug meridian rings follow the foot, well, wall, and lip", () => {
    const mug = createVesselSurfaces("mug");
    const meridian = mug.gridMeridian;
    const segments = mug.gridSegments ?? mugVesselSSegments;

    expect(meridian).toEqual(expect.any(Function));
    expect(meridian).toBe(mug.metrics.meridianFromGrid);
    expect(segments).toBe(mugVesselSSegments);

    if (!meridian) {
      throw new Error("mug grid meridian missing");
    }

    expect(meridian(0)).toBeCloseTo(0, 6);
    expect(meridian(1)).toBeCloseTo(1, 6);

    let previous = 0;
    let maxStep = 0;
    let maxStepAt = 0;
    let footRings = 0;
    let wellRings = 0;
    let wallRings = 0;
    let lipRings = 0;
    let maxTurn = 0;
    let maxTurnAt = "";
    let earlier: { r: number; y: number } | null = null;
    let previousPoint: { r: number; y: number } | null = null;

    for (let index = 0; index <= segments; index += 1) {
      const s = meridian(index / segments);

      expect(s).toBeGreaterThanOrEqual(previous - 1e-6);

      if (s - previous > maxStep) {
        maxStep = s - previous;
        maxStepAt = s;
      }

      previous = s;

      const outer = mug.outerPoint(0, s);
      const point = { r: Math.hypot(outer.x, outer.z), y: outer.y };

      if (s > 0.18 && s < 0.3) {
        footRings += 1;
      }

      if (s > 0.22 && s < 0.34) {
        wellRings += 1;
      }

      if (s > 0.4 && s < 0.88) {
        wallRings += 1;
      }

      if (s > 0.94) {
        lipRings += 1;
      }

      if (earlier && previousPoint) {
        const incoming = Math.hypot(previousPoint.r - earlier.r, previousPoint.y - earlier.y);
        const outgoing = Math.hypot(point.r - previousPoint.r, point.y - previousPoint.y);

        if (incoming > 0.003 && outgoing > 0.003) {
          const before = Math.atan2(previousPoint.y - earlier.y, previousPoint.r - earlier.r);
          const after = Math.atan2(point.y - previousPoint.y, point.r - previousPoint.r);
          let turn = Math.abs(after - before);

          if (turn > Math.PI) {
            turn = Math.PI * 2 - turn;
          }

          if (turn > maxTurn) {
            maxTurn = turn;
            maxTurnAt = `y ${earlier.y.toFixed(3)} -> ${previousPoint.y.toFixed(3)} -> ${point.y.toFixed(3)}`;
          }
        }
      }

      earlier = previousPoint;
      previousPoint = point;
    }

    expect(maxStep, `largest s step ends at ${maxStepAt}`).toBeLessThan(0.05);
    expect(footRings).toBeGreaterThan(8);
    expect(wellRings).toBeGreaterThan(6);
    expect(wallRings).toBeGreaterThan(18);
    expect(lipRings).toBeGreaterThan(6);
    expect(maxTurn, maxTurnAt).toBeLessThan(0.45);
  });

  it("kintsugi acceptance: mug handle is the Blender strap welded into the wall", () => {
    const mug = createVesselSurfaces("mug");
    const cage = mugHandleCage();
    const { indices, positions } = cage;

    expect(mug.handle).toBe(true);
    expect(positions.length / 3).toBeGreaterThan(500);
    expect(positions.length / 3).toBeLessThan(2500);
    expect(mugHandleCoversWallPoint(0, 0.24)).toBe(true);
    expect(mugHandleCoversWallPoint(0, 0.61)).toBe(true);
    expect(mugHandleCoversWallPoint(Math.PI, 0.45)).toBe(false);

    let minX = Number.POSITIVE_INFINITY;
    let maxX = 0;
    let gripMinY = Number.POSITIVE_INFINITY;
    let gripMaxY = 0;

    for (let index = 0; index < positions.length; index += 3) {
      const x = positions[index];
      const y = positions[index + 1];

      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);

      if (x > 0.62) {
        gripMinY = Math.min(gripMinY, y);
        gripMaxY = Math.max(gripMaxY, y);
      }
    }

    // The strap stays on the handle side and reaches the Blender outer apex.
    expect(minX).toBeGreaterThan(0.3);
    expect(maxX).toBeGreaterThan(0.69);
    expect(maxX).toBeLessThan(0.72);
    expect(gripMinY).toBeGreaterThan(0.18);
    expect(gripMaxY).toBeLessThan(0.7);

    const edgeUses = new Map<string, number>();

    for (let triangle = 0; triangle < indices.length; triangle += 3) {
      const corners = [indices[triangle], indices[triangle + 1], indices[triangle + 2]];

      for (let edge = 0; edge < 3; edge += 1) {
        const a = corners[edge];
        const b = corners[(edge + 1) % 3];
        const key = a < b ? `${a}:${b}` : `${b}:${a}`;

        edgeUses.set(key, (edgeUses.get(key) ?? 0) + 1);
      }
    }

    for (const uses of edgeUses.values()) {
      expect(uses).toBeLessThanOrEqual(2);
    }

    const geometry = tessellateMugHandle(mug);
    const soup = geometry.getAttribute("position");
    const normals = geometry.getAttribute("normal");
    let outward = 0;
    let outwardCount = 0;

    for (let index = 0; index < soup.count; index += 1) {
      if (soup.getX(index) > maxX - 0.012) {
        outward += normals.getX(index);
        outwardCount += 1;
      }
    }

    expect(outwardCount).toBeGreaterThan(0);
    expect(outward / outwardCount).toBeGreaterThan(0.2);
    geometry.dispose();

    const fracture = buildFracture(mug, {
      branching: 0.35,
      density: 8,
      impacts: [],
      seed: 11,
      width: 0.02,
    });

    expect(fracture.shardCount).toBe(1);

    const glaze = fracture.shards[0].glazePositions;
    let handleApex = 0;
    let fillet = 0;

    // Full Blender shell: body + handle as one glaze buffer.
    expect(glaze.length / 3).toBeGreaterThan(90000);

    for (let index = 0; index < glaze.length; index += 3) {
      const x = glaze[index];
      const y = glaze[index + 1];
      const z = glaze[index + 2];
      const radius = Math.hypot(x, z);

      if (x > 0.62) {
        handleApex += 1;
      }

      // Fillet verts sit proud of the revolved wall inside the root footprints.
      if (mugHandleCoversWallPoint(Math.atan2(z, x), y)) {
        const wall = mug.outerPoint(Math.atan2(z, x), Math.min(1, Math.max(0, y / mug.metrics.height)));
        const wallRadius = Math.hypot(wall.x, wall.z);

        if (radius > wallRadius + 0.01 && radius < wallRadius + 0.12) {
          fillet += 1;
        }
      }
    }

    expect(handleApex).toBeGreaterThan(40);
    expect(fillet).toBeGreaterThan(80);
  });
});

import { describe, expect, it } from "vitest";

import { buildFracture } from "./kintsugi/fracture";
import { crackBranching, shardsPerStrike } from "./kintsugi/scene";
import { createVesselSurfaces } from "./kintsugi/vessel-profile";
import { vesselPresetIds } from "./kintsugi/vessel-library";

describe("kintsugi vessel interior lighting", () => {
  it("kintsugi acceptance: looking into a vessel, inner glaze faces the ceiling lights", () => {
    for (const id of vesselPresetIds) {
      const fracture = buildFracture(createVesselSurfaces(id), {
        branching: crackBranching,
        density: shardsPerStrike,
        impacts: [],
        seed: 21,
      });

      let wellTriangles = 0;
      let wellFacingDown = 0;
      let wellDisagree = 0;

      for (const shard of fracture.shards) {
        const { glazeNormals: normals, glazePositions: positions } = shard;

        for (let index = 0; index + 8 < positions.length; index += 9) {
          const ax = positions[index];
          const ay = positions[index + 1];
          const az = positions[index + 2];
          const bx = positions[index + 3];
          const by = positions[index + 4];
          const bz = positions[index + 5];
          const cx = positions[index + 6];
          const cy = positions[index + 7];
          const cz = positions[index + 8];
          const e1x = bx - ax;
          const e1y = by - ay;
          const e1z = bz - az;
          const e2x = cx - ax;
          const e2y = cy - ay;
          const e2z = cz - az;
          const fx = e1y * e2z - e1z * e2y;
          const fy = e1z * e2x - e1x * e2z;
          const fz = e1x * e2y - e1y * e2x;
          const faceLen = Math.hypot(fx, fy, fz);

          if (faceLen < 1e-10) {
            continue;
          }

          const nx = (normals[index] + normals[index + 3] + normals[index + 6]) / 3;
          const ny = (normals[index + 1] + normals[index + 4] + normals[index + 7]) / 3;
          const nz = (normals[index + 2] + normals[index + 5] + normals[index + 8]) / 3;
          const nLen = Math.hypot(nx, ny, nz);

          if (nLen < 1e-10) {
            continue;
          }

          const agree = (fx * nx + fy * ny + fz * nz) / (faceLen * nLen);
          const radius = Math.hypot((ax + bx + cx) / 3, (az + bz + cz) / 3);

          if (radius >= 0.45 || ny / nLen <= 0.55) {
            continue;
          }

          wellTriangles += 1;
          wellFacingDown += fy / faceLen < 0 ? 1 : 0;
          wellDisagree += agree < 0 ? 1 : 0;
        }
      }

      expect(wellTriangles, id).toBeGreaterThan(20);
      expect(wellFacingDown, id).toBe(0);
      expect(wellDisagree, id).toBe(0);
    }
  });
});

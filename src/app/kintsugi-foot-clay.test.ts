import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

// Three.js ships the physical shader as a JS string module with no types.
// @ts-expect-error -- untyped ShaderLib JS
import { fragment as meshPhysicalFragment, vertex as meshPhysicalVertex } from "three/src/renderers/shaders/ShaderLib/meshphysical.glsl.js";
import { describe, expect, it } from "vitest";

import {
  footClayColorHex,
  footClayGateFromSurfaces,
  footClayGrainFrequency,
  footClayMask,
  footClayRingFrequency,
  footClayRoughness,
  footClayToothFrequency,
} from "./kintsugi/foot-clay";
import { applyGlazeIslandShaderPatches } from "./kintsugi/glaze-island-shader";
import { createVesselSurfaces } from "./kintsugi/vessel-profile";

const kintsugiDir = join(dirname(fileURLToPath(import.meta.url)), "kintsugi");

type FootPoint = {
  mask: number;
  ny: number;
  r: number;
  s: number;
  y: number;
};

function footPoints(id: string): FootPoint[] {
  const surfaces = createVesselSurfaces(id);
  const gate = footClayGateFromSurfaces(surfaces);
  const points: FootPoint[] = [];

  for (let index = 0; index <= 960; index += 1) {
    const s = (index / 960) * 0.7;
    const point = surfaces.outerAt(1.1, s);

    points.push({
      mask: footClayMask(gate, point, { y: point.ny }),
      ny: point.ny,
      r: Math.hypot(point.x, point.z),
      s,
      y: point.y,
    });
  }

  return points;
}

function meanRoughnessStep(x: number, z: number): number {
  const origin = { x, y: 0.01, z };
  const step = 0.012;
  let sum = 0;

  for (let index = 0; index < 8; index += 1) {
    const angle = (index / 8) * Math.PI * 2;
    const next = {
      x: origin.x + Math.cos(angle) * step,
      y: origin.y,
      z: origin.z + Math.sin(angle) * step,
    };

    sum += Math.abs(footClayRoughness(next) - footClayRoughness(origin));
  }

  return sum / 8;
}

describe("kintsugi foot clay", () => {
  it("kintsugi acceptance: unglazed foot fills the flat base and stops at its outer edge", () => {
    for (const id of ["bowl", "plate", "vase", "mug"] as const) {
      const surfaces = createVesselSurfaces(id);
      const gate = footClayGateFromSurfaces(surfaces);
      const points = footPoints(id);
      const recess = points[0];
      const contact = points.reduce((best, point) => (point.y < best.y ? point : best));
      const onFlat = points.filter(
        (point) => point.y <= contact.y + 0.0008 && point.ny < -0.96 && point.r >= contact.r - 0.002,
      );
      const pastEdge = points.filter(
        (point) => point.s > contact.s && point.y > contact.y + 0.004 && point.r > contact.r,
      );
      const interior = surfaces.innerAt(1.1, 0.02);
      const wall = surfaces.outerAt(1.1, 0.72);

      expect(recess.mask, `${id} recess`).toBeGreaterThan(0.95);
      expect(contact.mask, `${id} contact ring`).toBeGreaterThan(0.95);
      expect(onFlat.length, `${id} flat samples`).toBeGreaterThan(0);
      expect(Math.min(...onFlat.map((point) => point.mask)), `${id} flat face`).toBeGreaterThan(0.9);
      expect(pastEdge.length, `${id} fillet samples`).toBeGreaterThan(0);
      expect(Math.max(...pastEdge.map((point) => point.mask)), `${id} past the edge`).toBeLessThan(0.05);
      expect(footClayMask(gate, interior, { y: interior.ny }), `${id} interior`).toBeLessThan(0.02);
      expect(footClayMask(gate, wall, { y: wall.ny }), `${id} wall`).toBeLessThan(0.02);
    }
  });

  it("kintsugi acceptance: foot grain keeps its spacing from the center to the lip", () => {
    const center = meanRoughnessStep(0.02, 0.02);
    const lip = meanRoughnessStep(0.46, 0.03);

    expect(center).toBeGreaterThan(0.015);
    expect(lip).toBeGreaterThan(0.015);
    expect(lip / center).toBeGreaterThan(0.45);
    expect(lip / center).toBeLessThan(2.2);
    expect(footClayRoughness({ x: 0.2, y: 0.01, z: 0.1 })).toBeGreaterThan(0.6);
    expect(footClayRoughness({ x: 0.2, y: 0.01, z: 0.1 })).toBeLessThanOrEqual(0.98);
  });

  it("kintsugi acceptance: foot clay is object-space cream and leaves bowl gold sources alone", () => {
    const red = Number.parseInt(footClayColorHex.slice(1, 3), 16);
    const green = Number.parseInt(footClayColorHex.slice(3, 5), 16);
    const blue = Number.parseInt(footClayColorHex.slice(5, 7), 16);
    const patched = applyGlazeIslandShaderPatches(meshPhysicalVertex, meshPhysicalFragment);
    const footSource = readFileSync(join(kintsugiDir, "foot-clay.ts"), "utf8");

    expect(red).toBeGreaterThan(230);
    expect(red).toBeGreaterThan(green);
    expect(green).toBeGreaterThan(blue);

    expect(patched.fragmentShader).toContain("footClayAlbedo(vGlazeObjectPos)");
    expect(patched.fragmentShader).toContain(`* ${footClayRingFrequency}.0`);
    expect(patched.fragmentShader).toContain("sin(phase)");
    expect(patched.fragmentShader).toContain("footClayThrow");
    expect(patched.fragmentShader).toContain("rings * 0.05");
    expect(patched.fragmentShader).toContain("rings * 1.15");
    expect(patched.fragmentShader).not.toContain("footClayRingNormal");
    expect(patched.fragmentShader).not.toContain("vFootClayAxis");
    expect(patched.fragmentShader).toContain(`pos * ${footClayGrainFrequency}.0`);
    expect(patched.fragmentShader).toContain(`pos * ${footClayToothFrequency}.0`);
    expect(patched.fragmentShader).not.toContain("vec3(0.78, 0.72, 0.62)");
    expect(patched.fragmentShader).toContain("material.clearcoat *= 1.0 - footClay");
    expect(patched.fragmentShader).not.toContain("footClayAlbedo(vMapUv");
    expect(footSource).not.toMatch(/fracture|seams|goldMaterial/);
    expect(readFileSync(join(kintsugiDir, "fracture.ts"), "utf8")).not.toContain("footClay");
    expect(readFileSync(join(kintsugiDir, "seams.ts"), "utf8")).not.toContain("footClay");
    expect(readFileSync(join(kintsugiDir, "seam-width.ts"), "utf8")).not.toContain("footClay");
  });
});

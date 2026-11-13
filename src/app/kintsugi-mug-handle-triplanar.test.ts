import { describe, expect, it } from "vitest";
import { buildFracture } from "./kintsugi/fracture";
import {
  createRadialGlazeDiscLookup,
  radialHybridUnwrapUvs,
} from "./kintsugi/glaze-disc-uv";
import { applyGlazeIslandShaderPatches } from "./kintsugi/glaze-island-shader";
import {
  glazeDiscTilingScale,
  glazePresets,
  glazeUsesMugWallChart,
} from "./kintsugi/glaze-library";
import { vesselPresetIds } from "./kintsugi/vessel-library";
import { createVesselSurfaces } from "./kintsugi/vessel-profile";

const meshPhysicalVertex = `
#include <uv_pars_vertex>
#include <uv_vertex>
void main() {}
`;
const meshPhysicalFragment = `
#include <uv_pars_fragment>
#include <map_fragment>
#include <roughnessmap_fragment>
#include <normal_fragment_begin>
#include <normal_fragment_maps>
#include <clearcoat_normal_fragment_maps>
#include <lights_physical_fragment>
void main() {}
`;

describe("kintsugi mug handle triplanar", () => {
  it("marks strap verts and patches handle triplanar into the glaze shader", () => {
    const mug = createVesselSurfaces("mug");
    const lookup = createRadialGlazeDiscLookup(mug, glazeDiscTilingScale);
    const fracture = buildFracture(mug, {
      branching: 0.35,
      density: 8,
      impacts: [],
      seed: 11,
      width: 0.02,
    });
    const glaze = fracture.shards[0].glazePositions;
    const unwrap = radialHybridUnwrapUvs(glaze, lookup);
    let handle = 0;
    let apexHandle = 0;
    let apexTotal = 0;

    for (let vertex = 0; vertex < unwrap.handle.length; vertex += 1) {
      const offset = vertex * 3;
      const x = glaze[offset];
      const z = glaze[offset + 2];

      if (unwrap.handle[vertex] > 0.5) {
        handle += 1;
      }

      if (x > 0.62) {
        apexTotal += 1;
        if (unwrap.handle[vertex] > 0.5) {
          apexHandle += 1;
        }
      }

      void z;
    }

    expect(handle).toBeGreaterThan(2000);
    expect(apexTotal).toBeGreaterThan(40);
    expect(apexHandle / apexTotal).toBeGreaterThan(0.95);

    const patched = applyGlazeIslandShaderPatches(
      meshPhysicalVertex,
      meshPhysicalFragment,
    );

    expect(patched.fragmentShader).toContain("glazeHandleTriplanar");
    expect(patched.fragmentShader).toContain("mix(glazeBodyIslandTex");
    expect(patched.fragmentShader).toContain("handleMix");
    expect(patched.fragmentShader).toContain("glazeIslandEnabled");
    expect(patched.vertexShader).toContain("aGlazeHandle");
    expect(patched.vertexShader).toContain("aGlazeWallUv");
    expect(patched.fragmentShader).toContain("smoothstep(0.0, 0.35, clamp(vGlazeHandle, 0.0, 1.0))");
    expect(patched.fragmentShader).toContain("smoothstep(0.9, 1.0, clamp(vGlazeHandle, 0.0, 1.0))");
    expect(patched.fragmentShader).toContain("axisPower");
    expect(patched.fragmentShader).toContain("6.0");
    expect(patched.fragmentShader).toContain("24.0");
  });

  it("keeps the wall chart on mug glazed, marble, and terrazzo only", () => {
    const mug = createVesselSurfaces("mug");
    const lookup = createRadialGlazeDiscLookup(mug, glazeDiscTilingScale);
    const wall = mug.outerPoint(0, 0.7);
    const wallUv = lookup.uvAt(wall.x, wall.y, wall.z);

    expect(wallUv.handle).toBeGreaterThan(0.85);
    expect(wallUv.handle).toBeCloseTo(0.9, 5);

    const fracture = buildFracture(mug, {
      branching: 0.35,
      density: 8,
      impacts: [],
      seed: 11,
      width: 0.02,
    });
    const glaze = fracture.shards[0].glazePositions;
    const unwrap = radialHybridUnwrapUvs(glaze, lookup);
    let strap = 0;
    let filletBlend = 0;

    for (let vertex = 0; vertex < unwrap.handle.length; vertex += 1) {
      const x = glaze[vertex * 3];
      const weight = unwrap.handle[vertex];

      if (x > 0.7 && weight === 1) {
        strap += 1;
      }

      // Fillet leave ramp: between the capped wall and the free strap.
      if (x > 0.45 && x < 0.6 && weight > 0.9 && weight < 1) {
        filletBlend += 1;
      }
    }

    expect(strap).toBeGreaterThan(10);
    expect(filletBlend).toBeGreaterThan(100);

    for (const formId of vesselPresetIds) {
      for (const preset of glazePresets) {
        const wallChart = glazeUsesMugWallChart(formId, preset);
        const directionalMug =
          formId === "mug" &&
          (preset.id === "glazed-ceramic" ||
            preset.id === "marble" ||
            preset.id === "terrazzo");

        expect(wallChart, `${formId}/${preset.id}`).toBe(directionalMug);
      }
    }
  });
});

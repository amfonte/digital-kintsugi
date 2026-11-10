import { describe, expect, it } from "vitest";
import { buildFracture } from "./kintsugi/fracture";
import {
  createRadialGlazeDiscLookup,
  radialHybridUnwrapUvs,
} from "./kintsugi/glaze-disc-uv";
import { applyGlazeIslandShaderPatches } from "./kintsugi/glaze-island-shader";
import { glazeDiscTilingScale } from "./kintsugi/glaze-library";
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
  });
});

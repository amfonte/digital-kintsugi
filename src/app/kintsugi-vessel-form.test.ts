import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { createToolcraftState, type ToolcraftState } from "@/toolcraft/runtime";

import { appSchema } from "./app-schema";
import { buildFracture, type FractureSettings, type ImpactPoint } from "./kintsugi/fracture";
import { kintsugiTargets, readKintsugiSettings } from "./kintsugi/kintsugi-values";
import { crackBranching, shardsPerStrike } from "./kintsugi/scene";
import { buildSeamGeometry } from "./kintsugi/seams";
import {
  defaultVesselPresetId,
  getVesselPreset,
  vesselPickerItems,
} from "./kintsugi/vessel-library";
import { createVesselSurfaces } from "./kintsugi/vessel-profile";

function stateWithValues(values: Record<string, unknown>): ToolcraftState {
  const state = createToolcraftState(appSchema);

  return { ...state, values: { ...state.values, ...values } };
}

function struck(
  settings: Omit<FractureSettings, "impacts">,
  impacts: readonly ImpactPoint[] = [{ s: 0.55, theta: 0 }],
): FractureSettings {
  return { ...settings, impacts };
}

describe("kintsugi vessel form", () => {
  it("kintsugi acceptance: vessel form maps to a rebuilt profile", () => {
    const settings = readKintsugiSettings(
      stateWithValues({ [kintsugiTargets.vesselForm]: "vase" }),
    );

    expect(settings.vesselPreset).toBe("vase");
    expect(readKintsugiSettings(stateWithValues({})).vesselPreset).toBe(
      defaultVesselPresetId,
    );

    for (const item of vesselPickerItems) {
      expect(getVesselPreset(item.value).id).toBe(item.value);

      const presetSurfaces = createVesselSurfaces(item.value);
      const once = buildFracture(
        presetSurfaces,
        struck({ branching: crackBranching, density: shardsPerStrike, seed: 21 }),
      );

      expect(presetSurfaces.metrics.height).toBeGreaterThan(0.05);
      expect(once.shardCount).toBeGreaterThan(0);
    }

    const mug = createVesselSurfaces("mug");

    expect(mug.handle).toBeDefined();
  });

  it("kintsugi acceptance: bowl gold still reaches the pole as a wall bead", () => {
    const bowl = createVesselSurfaces("bowl");

    expect(bowl.metrics.poleSampling).toBe("cap");
    expect(bowl.metrics.unwrap).toBe("bowl-arc");
    expect(bowl.metrics.wellFloorS).toBeUndefined();
    expect(bowl.metrics.meridianFromGrid).toBeUndefined();

    const fracture = buildFracture(
      bowl,
      struck({ branching: crackBranching, density: shardsPerStrike, seed: 21 }, [
        { s: 0.02, theta: 0.4 },
      ]),
    );
    const seams = buildSeamGeometry(bowl, fracture.seamPaths, {
      gapHalf: 0.0055,
      relief: 0.0051,
      seed: 21,
      width: 0.054,
      widthModel: fracture.widthModel,
    });
    const minS = Math.min(
      ...fracture.seamPaths.flatMap((path) => path.points.map((point) => point.s)),
    );
    let midWall = 0;
    let nearPole = 0;

    for (let index = 0; index < seams.totalVertexCount; index += 1) {
      const face = seams.faces[index];

      if (face > 0.15 && face < 0.85) {
        midWall += 1;
      }

      if (seams.coverages[index] >= 0) {
        const radius = Math.hypot(
          seams.positions[index * 3],
          seams.positions[index * 3 + 2],
        );

        if (radius < 0.02) {
          nearPole += 1;
        }
      }
    }

    expect(fracture.shardCount).toBeGreaterThan(1);
    expect(minS).toBeLessThan(0.05);
    expect(midWall).toBeGreaterThan(40);
    expect(nearPole).toBeGreaterThan(8);
  });

  it("kintsugi acceptance: shared gold material does not polygon-offset depth", () => {
    const sceneSource = readFileSync(
      join(dirname(fileURLToPath(import.meta.url)), "kintsugi/scene.ts"),
      "utf8",
    );
    const goldConstructor = sceneSource.match(
      /this\.goldMaterial = new THREE\.MeshPhysicalMaterial\(\{[\s\S]*?\}\);/,
    )?.[0];

    expect(goldConstructor).toBeDefined();
    expect(goldConstructor).not.toMatch(/polygonOffset/);
  });
});

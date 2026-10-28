import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { buildFracture, type FractureSettings, type ImpactPoint } from "./kintsugi/fracture";
import { crackBranching, shardsPerStrike } from "./kintsugi/scene";
import { buildSeamGeometry } from "./kintsugi/seams";
import { createLatheVesselSurfaces } from "./kintsugi/vessel-lathe";
import { createVesselSurfaces } from "./kintsugi/vessel-profile";

const kintsugiDir = join(dirname(fileURLToPath(import.meta.url)), "kintsugi");

function readKintsugi(fileName: string): string {
  return readFileSync(join(kintsugiDir, fileName), "utf8");
}

function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
}

function struck(
  settings: Omit<FractureSettings, "impacts">,
  impacts: readonly ImpactPoint[],
): FractureSettings {
  return { ...settings, impacts };
}

function goldMaterialConstructor(sceneSource: string): string {
  const goldConstructor = sceneSource.match(
    /this\.goldMaterial = new THREE\.MeshPhysicalMaterial\(\{[\s\S]*?\}\);/,
  )?.[0];

  expect(goldConstructor).toBeDefined();

  return goldConstructor ?? "";
}

describe("kintsugi bowl gold freeze", () => {
  it("kintsugi freeze: shared gold material stays the bowl PBR", () => {
    const sceneSource = readKintsugi("scene.ts");
    const goldConstructor = goldMaterialConstructor(sceneSource);

    expect(goldConstructor).toContain('new THREE.Color(kintsugiGoldColor)');
    expect(goldConstructor).toMatch(/metalness:\s*1/);
    expect(goldConstructor).toMatch(/roughness:\s*0\.34/);
    expect(goldConstructor).toMatch(
      /normalScale:\s*new THREE\.Vector2\(\s*0\.08,\s*0\.08\s*\)/,
    );
    expect(goldConstructor).not.toMatch(/polygonOffset/);
    expect(sceneSource).toMatch(/const kintsugiGoldColor = "#D2B04B"/);
    expect(sceneSource).not.toMatch(/this\.goldMaterial\.polygonOffset/);
  });

  it("kintsugi freeze: fracture and seams have no other-vessel form branches", () => {
    const otherVessel = /["'](plate|vase|mug)["']/;
    const adapterReads = /\b(wellFloorS|poleSampling|meridianFromGrid)\b/;

    for (const fileName of ["fracture.ts", "seams.ts", "seam-width.ts"] as const) {
      const code = stripComments(readKintsugi(fileName));

      expect(code, fileName).not.toMatch(otherVessel);
      expect(code, fileName).not.toMatch(adapterReads);
    }

    expect(stripComments(readKintsugi("seams.ts"))).toMatch(/\bconst seamMinS = 0\b/);
  });

  it("kintsugi freeze: bowl adapter stays the handmade cap profile", () => {
    expect(createLatheVesselSurfaces("bowl")).toBeNull();

    const bowl = createVesselSurfaces("bowl");

    expect(bowl.metrics.poleSampling).toBe("cap");
    expect(bowl.metrics.unwrap).toBe("bowl-arc");
    expect(bowl.metrics.wellFloorS).toBeUndefined();
    expect(bowl.metrics.meridianFromGrid).toBeUndefined();
    expect(bowl.handle).toBeUndefined();

    const bowlMetrics = readKintsugi("vessel-profile.ts").match(
      /const bowlMetrics: VesselMetrics = \{[\s\S]*?\};/,
    )?.[0];

    expect(bowlMetrics).toBeDefined();
    expect(bowlMetrics).toMatch(/poleSampling:\s*"cap"/);
    expect(bowlMetrics).toMatch(/unwrap:\s*"bowl-arc"/);
    expect(bowlMetrics).not.toMatch(/wellFloorS|meridianFromGrid|"disc"|"radial"/);

    const latheSource = stripComments(readKintsugi("vessel-lathe.ts"));

    expect(latheSource).toMatch(/if\s*\(\s*id\s*===\s*"bowl"\s*\)\s*\{[\s\S]*?return null;/);
  });

  it("kintsugi freeze: struck bowl gold still reaches the pole as a wall bead", () => {
    const bowl = createVesselSurfaces("bowl");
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
      if (seams.faces[index] > 0.15 && seams.faces[index] < 0.85) {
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
});

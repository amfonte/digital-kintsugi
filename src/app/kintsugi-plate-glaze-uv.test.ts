import { describe, expect, it } from "vitest";

// Three.js ships the physical shader as a JS string module with no types.
// @ts-expect-error -- untyped ShaderLib JS
import { fragment as meshPhysicalFragment, vertex as meshPhysicalVertex } from "three/src/renderers/shaders/ShaderLib/meshphysical.glsl.js";

import {
  createRadialGlazeDiscLookup,
  glazeStripTileMultiple,
  radialHybridUnwrapUvs,
} from "./kintsugi/glaze-disc-uv";
import {
  applyGlazeIslandShaderPatches,
  glazeIslandShaderIncludes,
} from "./kintsugi/glaze-island-shader";
import {
  discGlazeStripTurns,
  glazeIslandFlags,
  glazePresets,
  glazeTilingForForm,
  glazeUnwrapOffsetForForm,
} from "./kintsugi/glaze-library";
import { cylindricalUnwrapUvs, glazeTilesAround, glazeUvTransform } from "./kintsugi/scene";
import { createVesselSurfaces } from "./kintsugi/vessel-profile";

describe("kintsugi plate glaze uv", () => {
  it("kintsugi acceptance: plate glaze keeps one polar chart from the well over the lip", () => {
    const bowl = createVesselSurfaces("bowl");
    const plate = createVesselSurfaces("plate");

    expect(bowl.metrics.unwrap).toBe("bowl-arc");
    expect(plate.metrics.unwrap).toBe("radial");

    const lookup = createRadialGlazeDiscLookup(plate, 3);

    expect(lookup.innerJoinS).toBeGreaterThan(0.85);
    expect(lookup.innerJoinS).toBeLessThan(0.95);
    expect(lookup.outerJoinS).toBeGreaterThan(0.35);
    expect(lookup.outerJoinS).toBeLessThan(0.6);
    expect(lookup.outerJoinS).toBeLessThan(lookup.innerJoinS);
    expect(lookup.outerLipJoinS).toBeGreaterThan(lookup.outerJoinS + 0.15);
    expect(lookup.outerLipJoinS).toBeGreaterThan(0.7);
    expect(lookup.outerLipJoinS).toBeLessThan(0.98);
    expect(lookup.stripChart).toBe("polar");
    expect(lookup.stripTiles % glazeStripTileMultiple).toBe(0);

    const wellA = plate.innerPoint(0.1, 0.12);
    const wellB = plate.innerPoint(0.4, 0.18);
    const wellC = plate.innerPoint(0.25, 0.08);
    const wellUvs = radialHybridUnwrapUvs(
      new Float32Array([
        wellA.x,
        wellA.y,
        wellA.z,
        wellB.x,
        wellB.y,
        wellB.z,
        wellC.x,
        wellC.y,
        wellC.z,
      ]),
      lookup,
    );
    const wellCenterDist = Math.hypot(wellUvs.disc[0] - 0.5, wellUvs.disc[1] - 0.5);
    const wellRho = Math.hypot(wellA.x, wellA.z);

    expect(lookup.uvAt(wellA.x, wellA.y, wellA.z).island).toBe("disc");
    expect(wellUvs.island[0]).toBe(0);
    expect(wellUvs.island[1]).toBe(0);
    expect(wellUvs.island[2]).toBe(0);
    expect(wellCenterDist).toBeCloseTo(wellRho * 3, 1);

    const brim = plate.innerPoint(0.2, 0.65);
    const wallA = plate.innerPoint(0.2, 0.93);
    const wallB = plate.innerPoint(0.2, 0.98);
    const wallC = plate.innerPoint(0.28, 0.96);
    const wallUvs = radialHybridUnwrapUvs(
      new Float32Array([
        wallA.x,
        wallA.y,
        wallA.z,
        wallB.x,
        wallB.y,
        wallB.z,
        wallC.x,
        wallC.y,
        wallC.z,
      ]),
      lookup,
    );

    expect(lookup.uvAt(brim.x, brim.y, brim.z).island).toBe("disc");
    expect(lookup.uvAt(wallA.x, wallA.y, wallA.z).island).toBe("disc");
    expect(wallUvs.island[0]).toBe(0);
    expect(wallUvs.island[1]).toBe(0);
    expect(wallUvs.island[2]).toBe(0);
    expect(
      Math.hypot(wallUvs.strip[2] - wallUvs.strip[0], wallUvs.strip[3] - wallUvs.strip[1]),
    ).toBeGreaterThan(0.04);

    const rimMid = plate.rimPoint(0.2, 0.5);

    expect(lookup.uvAt(rimMid.x, rimMid.y, rimMid.z).island).toBe("disc");

    const outerA = plate.outerPoint(0.15, 0.93);
    const outerB = plate.outerPoint(0.15, 0.99);
    const outerC = plate.outerPoint(0.22, 0.96);
    const outerRhoSpan = Math.abs(
      Math.hypot(outerA.x, outerA.z) - Math.hypot(outerB.x, outerB.z),
    );
    const outerUvs = radialHybridUnwrapUvs(
      new Float32Array([
        outerA.x,
        outerA.y,
        outerA.z,
        outerB.x,
        outerB.y,
        outerB.z,
        outerC.x,
        outerC.y,
        outerC.z,
      ]),
      lookup,
    );
    const polarSpan = outerRhoSpan * 3;
    const discSpan = Math.hypot(outerUvs.disc[2] - outerUvs.disc[0], outerUvs.disc[3] - outerUvs.disc[1]);

    expect(lookup.uvAt(outerA.x, outerA.y, outerA.z).island).toBe("disc");
    expect(outerUvs.island[0]).toBe(0);
    expect(outerUvs.island[1]).toBe(0);
    expect(discSpan).toBeGreaterThan(polarSpan * 3);

    const innerLip = plate.innerPoint(0.4, 0.97);
    const outerLip = plate.outerPoint(0.4, 0.97);
    const crown = plate.rimPoint(0.4, 0.5);
    const innerLipUv = lookup.uvAt(innerLip.x, innerLip.y, innerLip.z);
    const outerLipUv = lookup.uvAt(outerLip.x, outerLip.y, outerLip.z);
    const crownUv = lookup.uvAt(crown.x, crown.y, crown.z);
    const innerLipR = Math.hypot(innerLipUv.discU - 0.5, innerLipUv.discV - 0.5);
    const crownR = Math.hypot(crownUv.discU - 0.5, crownUv.discV - 0.5);
    const outerLipR = Math.hypot(outerLipUv.discU - 0.5, outerLipUv.discV - 0.5);

    expect(innerLipUv.island).toBe("disc");
    expect(crownUv.island).toBe("disc");
    expect(outerLipUv.island).toBe("disc");
    expect(innerLipUv.islandMix).toBe(0);
    expect(crownUv.islandMix).toBe(0);
    expect(outerLipUv.islandMix).toBe(0);
    expect(crownR).toBeGreaterThan(innerLipR);
    expect(outerLipR).toBeGreaterThan(crownR);
  });

  it("kintsugi acceptance: plate disc glaze join is a slope crease, not a well sawtooth", () => {
    const plate = createVesselSurfaces("plate");
    const lookup = createRadialGlazeDiscLookup(plate, 3);
    const well = plate.innerPoint(0.2, 0.2);
    const creaseLow = plate.innerPoint(0.25, lookup.innerJoinS - 0.04);
    const creaseHigh = plate.innerPoint(0.25, lookup.innerJoinS + 0.04);
    const mixed = radialHybridUnwrapUvs(
      new Float32Array([
        creaseLow.x,
        creaseLow.y,
        creaseLow.z,
        creaseHigh.x,
        creaseHigh.y,
        creaseHigh.z,
        well.x,
        well.y,
        well.z,
      ]),
      lookup,
    );
    const wallA = plate.innerPoint(0.31, 0.93);
    const wallB = plate.innerPoint(0.31, 0.97);
    const wallAUv = lookup.uvAt(wallA.x, wallA.y, wallA.z);
    const wallBUv = lookup.uvAt(wallB.x, wallB.y, wallB.z);
    const foot = plate.outerPoint(0.2, lookup.outerJoinS - 0.08);
    const footCorner = plate.outerPoint(0.2, lookup.outerJoinS + 0.05);
    const undersideS = (lookup.outerJoinS + lookup.outerLipJoinS) * 0.5;
    const underside = plate.outerPoint(0.2, undersideS);
    const outerLip = plate.outerPoint(0.2, Math.min(0.99, lookup.outerLipJoinS + 0.04));
    const lipJoin = plate.outerPoint(0.25, lookup.outerLipJoinS);
    const lipJoinUv = lookup.uvAt(lipJoin.x, lipJoin.y, lipJoin.z);
    const lipJoinChartGap = Math.hypot(
      lipJoinUv.stripU - lipJoinUv.discU,
      lipJoinUv.stripV - lipJoinUv.discV,
    );
    const undersideUv = lookup.uvAt(underside.x, underside.y, underside.z);
    const undersideRho = Math.hypot(underside.x, underside.z);
    const undersideRhoR = Math.hypot(undersideUv.stripU - 0.5, undersideUv.stripV - 0.5);

    const creaseLowUv = lookup.uvAt(creaseLow.x, creaseLow.y, creaseLow.z);
    const creaseHighUv = lookup.uvAt(creaseHigh.x, creaseHigh.y, creaseHigh.z);
    const joinPoint = plate.innerPoint(0.25, lookup.innerJoinS);
    const joinUv = lookup.uvAt(joinPoint.x, joinPoint.y, joinPoint.z);
    const lipJoinR = Math.hypot(lipJoinUv.discU - 0.5, lipJoinUv.discV - 0.5);
    const lipJoinRho = Math.hypot(lipJoin.x, lipJoin.z);

    expect(lookup.uvAt(well.x, well.y, well.z).island).toBe("disc");
    expect(creaseLowUv.island).toBe("disc");
    expect(creaseHighUv.island).toBe("disc");
    expect(mixed.island[0]).toBe(0);
    expect(mixed.island[1]).toBe(0);
    expect(joinUv.islandMix).toBe(0);
    expect(creaseLowUv.islandMix).toBe(0);
    expect(creaseHighUv.islandMix).toBe(0);
    expect(
      Math.hypot(wallBUv.stripU - wallAUv.stripU, wallBUv.stripV - wallAUv.stripV),
    ).toBeGreaterThan(0.004);
    expect(lookup.uvAt(foot.x, foot.y, foot.z).island).toBe("strip");
    expect(lookup.uvAt(footCorner.x, footCorner.y, footCorner.z).island).toBe("strip");
    expect(undersideUv.island).toBe("strip");
    expect(undersideRhoR).toBeCloseTo(lipJoinR * (undersideRho / lipJoinRho), 1);
    expect(lookup.uvAt(outerLip.x, outerLip.y, outerLip.z).island).toBe("disc");
    expect(lipJoinUv.islandMix).toBeGreaterThan(0.4);
    expect(lipJoinUv.islandMix).toBeLessThan(0.6);
    expect(lipJoinChartGap).toBeLessThan(0.04);
  });

  it("kintsugi acceptance: vase disc glaze keeps a polar floor and a wall strip", () => {
    const vase = createVesselSurfaces("vase");
    const lookup = createRadialGlazeDiscLookup(vase, 3);
    const floor = vase.innerPoint(0.2, 0.08);
    const wall = vase.innerPoint(0.2, 0.55);

    expect(vase.metrics.unwrap).toBe("radial");
    expect(lookup.stripChart).toBe("cylinder");
    expect(lookup.outerLipJoinS).toBeCloseTo(lookup.outerJoinS, 5);
    expect(lookup.uvAt(floor.x, floor.y, floor.z).island).toBe("disc");
    expect(lookup.uvAt(wall.x, wall.y, wall.z).island).toBe("strip");
    expect(lookup.stripTiles % glazeStripTileMultiple).toBe(0);

    const mug = createVesselSurfaces("mug");
    const mugLookup = createRadialGlazeDiscLookup(mug, 3);
    const mugFloor = mug.innerPoint(0.2, 0.08);
    const mugInnerWall = mug.innerPoint(0.2, 0.55);
    const mugOuterWall = mug.outerPoint(0.2, 0.55);
    const mugOuterFoot = mug.outerPoint(0.2, Math.max(0.02, mugLookup.outerJoinS - 0.08));
    const mugOuterAboveFoot = mug.outerPoint(
      0.2,
      Math.min(0.98, mugLookup.outerJoinS + 0.08),
    );

    expect(mugLookup.stripChart).toBe("cylinder");
    expect(mugLookup.stripTiles % glazeStripTileMultiple).toBe(0);
    // Mug rim crest can push outerLipJoinS to 1; cylinder walls must still
    // join at the foot steep or the outer body keeps the polar disc smear.
    expect(mugLookup.uvAt(mugFloor.x, mugFloor.y, mugFloor.z).island).toBe("disc");
    expect(mugLookup.uvAt(mugInnerWall.x, mugInnerWall.y, mugInnerWall.z).island).toBe(
      "strip",
    );
    expect(mugLookup.uvAt(mugOuterWall.x, mugOuterWall.y, mugOuterWall.z).island).toBe(
      "strip",
    );
    expect(mugLookup.uvAt(mugOuterFoot.x, mugOuterFoot.y, mugOuterFoot.z).island).toBe(
      "disc",
    );
    expect(
      mugLookup.uvAt(mugOuterAboveFoot.x, mugOuterAboveFoot.y, mugOuterAboveFoot.z).island,
    ).toBe("strip");
    expect(mugLookup.maxRadius).toBeCloseTo(mug.metrics.uvRadius ?? mug.metrics.maxRadius, 5);
    expect(mugLookup.maxRadius).toBeLessThan(mug.metrics.maxRadius - 0.2);

    for (const preset of glazePresets) {
      if (preset.unwrap === "cylindrical") {
        continue;
      }

      const bowlTiling = glazeTilingForForm(preset, "bowl");
      const vaseTurns = discGlazeStripTurns(
        glazeTilingForForm(preset, "vase"),
        lookup.stripTiles,
      );
      const mugTurns = discGlazeStripTurns(
        glazeTilingForForm(preset, "mug"),
        mugLookup.stripTiles,
      );

      expect(bowlTiling).toBe(preset.tiling);
      expect(vaseTurns).toBe(preset.id === "marble" ? 2 : 3);
      expect(mugTurns).toBe(2);

      // Mug walls sample conformal uv1 * stripRepeat, not aGlazeStripUv turns.
      const live = glazeUvTransform(preset, "mug");

      expect(live.stripRepeat).toBeCloseTo(mugTurns / glazeTilesAround, 5);

      // Plate underside strips are polar (same 0.5-centered space as disc) so
      // glazeStripOffset must match disc re-centering. Vase cylindrical strips
      // must stay at stripOffset 0 — disc re-centering slides theta/v.
      const plate = glazeUvTransform(preset, "plate");
      const vase = glazeUvTransform(preset, "vase");

      expect(plate.stripOffsetX).toBeCloseTo(plate.offsetX, 5);
      expect(plate.stripOffsetY).toBeCloseTo(plate.offsetY, 5);
      expect(plate.stripRepeat).toBeCloseTo(plate.repeat, 5);
      expect(vase.stripOffsetX).toBe(0);
      expect(vase.stripOffsetY).toBe(0);
      expect(plate.offsetX).toBeCloseTo(0.5 * (1 - plate.repeat), 5);
      expect(plate.offsetY).toBeCloseTo(0.5 * (1 - plate.repeat), 5);

      // After transform, lip-join disc and strip samples must still meet.
      const plateLookup = createRadialGlazeDiscLookup(
        createVesselSurfaces("plate"),
        3,
      );
      const lip = createVesselSurfaces("plate").outerPoint(0.25, plateLookup.outerLipJoinS);
      const lipUv = plateLookup.uvAt(lip.x, lip.y, lip.z);
      const discAfter = {
        u: lipUv.discU * plate.repeat + plate.offsetX,
        v: lipUv.discV * plate.repeat + plate.offsetY,
      };
      const stripAfter = {
        u: lipUv.stripU * (plate.stripRepeat ?? plate.repeat) + (plate.stripOffsetX ?? 0),
        v: lipUv.stripV * (plate.stripRepeat ?? plate.repeat) + (plate.stripOffsetY ?? 0),
      };

      expect(Math.hypot(stripAfter.u - discAfter.u, stripAfter.v - discAfter.v)).toBeLessThan(
        0.05,
      );
    }
  });

  it("kintsugi acceptance: vase glazed ceramic measures v along the meridian so the pour is not mirrored", () => {
    const vase = createVesselSurfaces("vase");
    const glazed = glazePresets.find((preset) => preset.id === "glazed-ceramic");
    const height = vase.metrics.height;
    const maxRadius = vase.metrics.maxRadius;
    const uvAt = (x: number, y: number, z: number, meridianHeight: number) => {
      const positions = new Float32Array([x, y, z, x, y, z, x, y, z]);
      const uvs = cylindricalUnwrapUvs(positions, "radial", maxRadius, meridianHeight);

      return { u: uvs[0], v: uvs[1] };
    };

    let belly = vase.outerPoint(0, 0.74);
    let bellyR = 0;
    let bellyS = 0.74;
    let shoulder = vase.outerPoint(0, 0.87);
    let lower = vase.outerPoint(0, 0.46);

    for (let index = 0; index <= 240; index += 1) {
      const s = index / 240;
      const point = vase.outerPoint(0, s);
      const radius = Math.hypot(point.x, point.z);

      if (radius > bellyR) {
        belly = point;
        bellyR = radius;
        bellyS = s;
      }
    }

    const above = vase.outerPoint(0, Math.min(1, bellyS + 0.04));
    const below = vase.outerPoint(0, Math.max(0, bellyS - 0.04));

    for (let index = 0; index <= 240; index += 1) {
      const point = vase.outerPoint(0, index / 240);
      const radius = Math.hypot(point.x, point.z);
      const onShoulder = point.y > belly.y + 0.2;
      const onLower = point.y < belly.y - 0.4 && point.y > height * 0.25;

      if (
        onShoulder &&
        Math.abs(radius - 0.8) < Math.abs(Math.hypot(shoulder.x, shoulder.z) - 0.8)
      ) {
        shoulder = point;
      }

      if (onLower && Math.abs(radius - 0.8) < Math.abs(Math.hypot(lower.x, lower.z) - 0.8)) {
        lower = point;
      }
    }

    const heightBelly = uvAt(belly.x, belly.y, belly.z, height);
    const heightAbove = uvAt(above.x, above.y, above.z, height);
    const heightBelow = uvAt(below.x, below.y, below.z, height);
    const heightShoulder = uvAt(shoulder.x, shoulder.y, shoulder.z, height);
    const heightLower = uvAt(lower.x, lower.y, lower.z, height);
    const rhoAbove = uvAt(above.x, above.y, above.z, 0);
    const rhoBelow = uvAt(below.x, below.y, below.z, 0);
    const rhoShoulder = uvAt(shoulder.x, shoulder.y, shoulder.z, 0);
    const rhoLower = uvAt(lower.x, lower.y, lower.z, 0);
    const lookup = createRadialGlazeDiscLookup(vase, 3);
    const conformalUvAt = (x: number, y: number, z: number) => {
      const positions = new Float32Array([x, y, z, x, y, z, x, y, z]);
      const uvs = cylindricalUnwrapUvs(
        positions,
        "radial",
        maxRadius,
        height,
        lookup.conformalFromRim,
      );

      return { u: uvs[0], v: uvs[1] };
    };
    const conformalBelly = conformalUvAt(belly.x, belly.y, belly.z);
    const conformalAbove = conformalUvAt(above.x, above.y, above.z);
    const conformalBelow = conformalUvAt(below.x, below.y, below.z);
    const conformalShoulder = conformalUvAt(shoulder.x, shoulder.y, shoulder.z);
    const conformalLower = conformalUvAt(lower.x, lower.y, lower.z);
    const neck = vase.outerPoint(0, 0.96);
    const conformalNeck = conformalUvAt(neck.x, neck.y, neck.z);
    const floor = vase.innerPoint(0.2, 0.08);
    const underside = vase.outerPoint(0.2, 0.04);
    const wall = vase.outerPoint(0.2, 0.74);
    const island = glazeIslandFlags("vase", glazed!);
    const mugIsland = glazeIslandFlags("mug", glazed!);
    const bowlIsland = glazeIslandFlags("bowl", glazed!);
    const uPerRadian = 6 / (2 * Math.PI);
    const pouredV = (v: number) => v / 6 + glazeUnwrapOffsetForForm(glazed!, "vase");

    expect(glazed).toBeDefined();
    expect(glazeTilingForForm(glazed!, "bowl")).toBeCloseTo(0.4167, 4);
    expect(glazeTilingForForm(glazed!, "vase")).toBeCloseTo(0.2083, 4);
    expect(glazeUnwrapOffsetForForm(glazed!, "bowl")).toBeCloseTo(-0.62, 4);
    expect(island.enabled).toBe(true);
    expect(island.cylindricalStrip).toBe(true);
    expect(mugIsland.enabled).toBe(true);
    expect(mugIsland.cylindricalStrip).toBe(true);
    expect(bowlIsland.enabled).toBe(false);
    expect(bowlIsland.cylindricalStrip).toBe(true);
    // Mug disc glazes also ride the conformal uv1 wall strip so speckles stay
    // square; vase disc glazes keep the arc-length aGlazeStripUv chart.
    const mugSpeckled = glazeIslandFlags(
      "mug",
      glazePresets.find((preset) => preset.id === "speckled-ceramic")!,
    );
    const vaseSpeckled = glazeIslandFlags(
      "vase",
      glazePresets.find((preset) => preset.id === "speckled-ceramic")!,
    );

    expect(mugSpeckled.cylindricalStrip).toBe(true);
    expect(vaseSpeckled.cylindricalStrip).toBe(false);
    expect(lookup.uvAt(floor.x, floor.y, floor.z).island).toBe("disc");
    expect(lookup.uvAt(underside.x, underside.y, underside.z).island).toBe("disc");
    expect(lookup.uvAt(wall.x, wall.y, wall.z).island).toBe("strip");
    expect(Math.hypot(shoulder.x, shoulder.z)).toBeCloseTo(Math.hypot(lower.x, lower.z), 1);
    expect(Math.abs(rhoShoulder.v - rhoLower.v)).toBeLessThan(0.08);
    expect(Math.abs(rhoAbove.v - rhoBelow.v)).toBeLessThan(0.06);
    expect(Math.abs(heightShoulder.v - heightLower.v)).toBeGreaterThan(0.3);
    expect(heightBelow.v).toBeLessThan(heightBelly.v);
    expect(heightBelly.v).toBeLessThan(heightAbove.v);
    expect(Math.abs(heightAbove.v - heightBelow.v)).toBeGreaterThan(0.2);
    expect(heightBelly.v).toBeCloseTo((belly.y - height) * uPerRadian / maxRadius, 5);
    expect(conformalBelow.v).toBeLessThan(conformalBelly.v);
    expect(conformalBelly.v).toBeLessThan(conformalAbove.v);
    expect(conformalLower.v).toBeLessThan(conformalBelly.v);
    expect(conformalBelly.v).toBeLessThan(conformalShoulder.v);
    expect(conformalShoulder.v).toBeLessThan(conformalNeck.v);
    expect(conformalNeck.v).toBeLessThan(0.02);
    expect(Math.abs(conformalShoulder.v - conformalLower.v)).toBeGreaterThan(
      Math.abs(heightShoulder.v - heightLower.v),
    );
    expect(glazeUnwrapOffsetForForm(glazed!, "vase")).toBeCloseTo(0.601, 4);
    expect(
      Math.abs(conformalAbove.v - conformalBelly.v - (heightAbove.v - heightBelly.v)),
    ).toBeLessThan(0.08);
    expect(pouredV(conformalBelly.v)).toBeGreaterThan(0.28);
    expect(pouredV(conformalBelly.v)).toBeLessThan(0.32);
    expect(pouredV(conformalNeck.v)).toBeGreaterThan(0.5);
    expect(pouredV(conformalLower.v)).toBeGreaterThan(0.1);
    expect(pouredV(conformalLower.v)).toBeLessThan(0.2);
  });

  it("kintsugi acceptance: plate glazed ceramic matches bowl cylindrical uv1, not polar disc", () => {
    const glazed = glazePresets.find((preset) => preset.id === "glazed-ceramic")!;
    const plate = glazeUvTransform(glazed, "plate");
    const bowl = glazeUvTransform(glazed, "bowl");
    const plateFlags = glazeIslandFlags("plate", glazed);
    const bowlFlags = glazeIslandFlags("bowl", glazed);
    const plateMarble = glazeIslandFlags(
      "plate",
      glazePresets.find((preset) => preset.id === "marble")!,
    );

    expect(glazed.unwrap).toBe("cylindrical");
    // Full-body uv1 like the bowl — polar island would starburst the pour grain
    // into the foot. Disc presets still keep plate polar island + mirror.
    expect(plateFlags.enabled).toBe(false);
    expect(plateFlags.cylindricalStrip).toBe(true);
    expect(plateMarble.enabled).toBe(true);
    expect(plateMarble.cylindricalStrip).toBe(false);
    expect(plate.channel).toBe(0);
    expect(bowl.channel).toBe(0);
    expect(bowlFlags.cylindricalStrip).toBe(true);
    expect(bowlFlags.enabled).toBe(false);
    expect(plate.stripOffsetY).toBeCloseTo(glazeUnwrapOffsetForForm(glazed, "plate"), 4);
    expect(bowl.stripOffsetY).toBeCloseTo(glazeUnwrapOffsetForForm(glazed, "bowl"), 4);
    expect(plate.stripRepeat).toBeCloseTo(bowl.stripRepeat ?? 0, 5);
    expect(plate.stripOffsetY).toBeCloseTo(bowl.stripOffsetY ?? 0, 4);
    expect(plate.stripRepeat).toBeCloseTo(0.3333333333333333, 5);
  });

  it("kintsugi acceptance: cylindrical forms never flip texture.channel across the catalog", () => {
    for (const formId of ["bowl", "plate", "vase", "mug"] as const) {
      for (const preset of glazePresets) {
        expect(glazeUvTransform(preset, formId).channel).toBe(0);
      }
    }
  });

  it("kintsugi acceptance: island-off cylindrical body samples strip Uv when strip flag is on", () => {
    const patched = applyGlazeIslandShaderPatches(meshPhysicalVertex, meshPhysicalFragment);

    expect(patched.fragmentShader).toContain("uniform float glazeCylindricalStrip");
    expect(patched.fragmentShader).toMatch(
      /glazeIslandEnabled < 0\.5[\s\S]*?glazeCylindricalStrip > 0\.5[\s\S]*?stripUv/,
    );
  });

  it("kintsugi acceptance: plate disc glaze shader patches Three includes before they expand", () => {
    for (const name of glazeIslandShaderIncludes) {
      const needle = `#include <${name}>`;

      expect(
        meshPhysicalVertex.includes(needle) || meshPhysicalFragment.includes(needle),
      ).toBe(true);
    }

    expect(meshPhysicalFragment).toContain("#include <map_fragment>");
    expect(meshPhysicalFragment).not.toContain(
      "vec4 sampledDiffuseColor = texture2D( map, vMapUv );",
    );

    const patched = applyGlazeIslandShaderPatches(meshPhysicalVertex, meshPhysicalFragment);

    expect(patched.fragmentShader).toContain(
      "glazeIslandTex( map, vMapUv, vGlazeStripMapUv )",
    );
    expect(patched.fragmentShader).not.toContain("#include <map_fragment>");
    expect(patched.vertexShader).toContain("aGlazeStripUv");
    expect(patched.vertexShader).toContain("glazeCylindricalStrip");
    expect(patched.vertexShader).toContain("glazeStripRepeat");
    expect(patched.vertexShader).toContain("glazeStripOffset");
    expect(patched.fragmentShader).toContain("#include <normal_fragment_begin>");
    expect(patched.fragmentShader).toContain("glazeIslandNormalUv");
    expect(patched.fragmentShader).toContain("fwidth(vGlazeIsland)");
    expect(patched.fragmentShader).toContain("clamp(vGlazeIsland, 0.0, 1.0)");
    expect(patched.fragmentShader).toContain("mix(stepMix, rampMix, useRamp)");
    expect(patched.fragmentShader).toContain("mix(discSample, stripSample, islandMix)");
    expect(patched.fragmentShader).toContain("glazeHandleTriplanar");
    expect(patched.vertexShader).toContain("aGlazeHandle");
  });
});

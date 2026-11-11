import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";
import type { MeshPhysicalMaterial } from "three";

import freezeMatrix from "./kintsugi-glaze-form-freeze.matrix.json";
import {
  setGlazeHandleScale,
  setGlazeIslandUv,
  setGlazeStripUvTransform,
} from "./kintsugi/glaze-island-shader";
import {
  getGlazePreset,
  glazeIslandFlags,
  glazePresets,
  glazeTilingForForm,
  glazeUnwrapOffsetForForm,
} from "./kintsugi/glaze-library";
import { glazeUvTransform } from "./kintsugi/scene";
import { vesselPresetIds, type VesselPresetId } from "./kintsugi/vessel-library";

const kintsugiDir = join(dirname(fileURLToPath(import.meta.url)), "kintsugi");

type FreezeEntry = {
  channel: number;
  cylindricalStrip: boolean;
  islandEnabled: boolean;
  offsetX: number;
  offsetY: number;
  repeat: number;
  stripOffsetX: number | null;
  stripOffsetY: number | null;
  stripRepeat: number | null;
  tiling: number;
  unwrap: string;
  unwrapOffset: number;
};

type FreezeMatrix = Record<VesselPresetId, Record<string, FreezeEntry>>;

const matrix = freezeMatrix as FreezeMatrix;

function readKintsugi(fileName: string): string {
  return readFileSync(join(kintsugiDir, fileName), "utf8");
}

function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
}

function snapshot(formId: VesselPresetId, presetId: string): FreezeEntry {
  const preset = getGlazePreset(presetId);
  const flags = glazeIslandFlags(formId, preset);
  const transform = glazeUvTransform(preset, formId);

  return {
    tiling: glazeTilingForForm(preset, formId),
    unwrapOffset: glazeUnwrapOffsetForForm(preset, formId),
    unwrap: preset.unwrap ?? "disc",
    cylindricalStrip: flags.cylindricalStrip,
    islandEnabled: flags.enabled,
    channel: transform.channel,
    offsetX: Number(transform.offsetX.toFixed(8)),
    offsetY: Number(transform.offsetY.toFixed(8)),
    repeat: Number(transform.repeat.toFixed(8)),
    stripOffsetX:
      transform.stripOffsetX == null
        ? null
        : Number(transform.stripOffsetX.toFixed(8)),
    stripOffsetY:
      transform.stripOffsetY == null
        ? null
        : Number(transform.stripOffsetY.toFixed(8)),
    stripRepeat:
      transform.stripRepeat == null
        ? null
        : Number(transform.stripRepeat.toFixed(8)),
  };
}

function writeSharedMaterial(
  material: MeshPhysicalMaterial,
  formId: VesselPresetId,
  presetId: string,
): void {
  const preset = getGlazePreset(presetId);
  const flags = glazeIslandFlags(formId, preset);
  const transform = glazeUvTransform(preset, formId);

  setGlazeIslandUv(material, flags.enabled, flags.cylindricalStrip);
  setGlazeStripUvTransform(
    material,
    {
      x: transform.stripRepeat ?? transform.repeat,
      y: transform.stripRepeat ?? transform.repeat,
    },
    {
      x: transform.stripOffsetX ?? 0,
      y: transform.stripOffsetY ?? 0,
    },
  );
  setGlazeHandleScale(material, transform.stripRepeat ?? transform.repeat);
}

function materialSnapshot(material: MeshPhysicalMaterial) {
  const userData = material.userData as {
    glazeCylindricalStrip?: boolean;
    glazeHandleScale?: number;
    glazeIslandUv?: boolean;
    glazeStripOffset?: { x: number; y: number };
    glazeStripRepeat?: { x: number; y: number };
  };

  return {
    cylindricalStrip: Boolean(userData.glazeCylindricalStrip),
    handleScale: userData.glazeHandleScale ?? null,
    islandEnabled: Boolean(userData.glazeIslandUv),
    stripOffsetX: userData.glazeStripOffset?.x ?? null,
    stripOffsetY: userData.glazeStripOffset?.y ?? null,
    stripRepeat: userData.glazeStripRepeat?.x ?? null,
  };
}

describe("kintsugi glaze form freeze", () => {
  it("kintsugi freeze: every form×glaze routing matches the golden matrix", () => {
    for (const formId of vesselPresetIds) {
      expect(matrix[formId], formId).toBeDefined();

      for (const preset of glazePresets) {
        expect(matrix[formId][preset.id], `${formId}/${preset.id}`).toEqual(
          snapshot(formId, preset.id),
        );
      }
    }
  });

  it("kintsugi freeze: form×glaze snapshots are order-independent", () => {
    const pairs = vesselPresetIds.flatMap((formId) =>
      glazePresets.map((preset) => ({ formId, presetId: preset.id })),
    );
    const reversed = [...pairs].reverse();
    const shuffled = [
      ...pairs.filter((_, index) => index % 2 === 1),
      ...pairs.filter((_, index) => index % 2 === 0),
    ];

    for (const order of [pairs, reversed, shuffled]) {
      for (const { formId, presetId } of order) {
        expect(snapshot(formId, presetId), `${formId}/${presetId}`).toEqual(
          matrix[formId][presetId],
        );
      }
    }
  });

  it("kintsugi freeze: shared material userData follows the live form, not the previous one", () => {
    const material = { userData: {} } as MeshPhysicalMaterial;
    const tour: Array<{ formId: VesselPresetId; presetId: string }> = [
      { formId: "mug", presetId: "marble" },
      { formId: "vase", presetId: "terrazzo" },
      { formId: "plate", presetId: "glazed-ceramic" },
      { formId: "bowl", presetId: "speckled-ceramic" },
      { formId: "plate", presetId: "marble" },
      { formId: "mug", presetId: "speckled-ceramic" },
      { formId: "vase", presetId: "glazed-ceramic" },
      { formId: "bowl", presetId: "glazed-ceramic" },
      { formId: "plate", presetId: "terrazzo" },
    ];

    for (const step of tour) {
      writeSharedMaterial(material, step.formId, step.presetId);

      const frozen = matrix[step.formId][step.presetId];
      const live = materialSnapshot(material);

      expect(live.islandEnabled, `${step.formId}/${step.presetId}`).toBe(
        frozen.islandEnabled,
      );
      expect(live.cylindricalStrip, `${step.formId}/${step.presetId}`).toBe(
        frozen.cylindricalStrip,
      );
      expect(live.stripRepeat, `${step.formId}/${step.presetId}`).toBeCloseTo(
        frozen.stripRepeat ?? frozen.repeat,
        5,
      );
      expect(live.stripOffsetX, `${step.formId}/${step.presetId}`).toBeCloseTo(
        frozen.stripOffsetX ?? 0,
        5,
      );
      expect(live.stripOffsetY, `${step.formId}/${step.presetId}`).toBeCloseTo(
        frozen.stripOffsetY ?? 0,
        5,
      );
    }
  });

  it("kintsugi freeze: form tiling and strip offsets cannot leak across vessels", () => {
    const glazed = getGlazePreset("glazed-ceramic");
    const marble = getGlazePreset("marble");
    const speckled = getGlazePreset("speckled-ceramic");
    const terrazzo = getGlazePreset("terrazzo");

    // Vase/mug disc overrides must stay smaller than bowl base tiling.
    expect(glazeTilingForForm(marble, "vase")).toBe(0.5);
    expect(glazeTilingForForm(marble, "mug")).toBe(0.5);
    expect(glazeTilingForForm(marble, "bowl")).toBe(1);
    expect(glazeTilingForForm(marble, "plate")).toBe(1);
    expect(glazeTilingForForm(speckled, "vase")).toBe(0.75);
    expect(glazeTilingForForm(speckled, "mug")).toBe(0.5);
    expect(glazeTilingForForm(speckled, "bowl")).toBe(1.25);
    expect(glazeTilingForForm(terrazzo, "vase")).toBe(0.75);
    expect(glazeTilingForForm(terrazzo, "mug")).toBe(0.5);

    // Plate poured ceramic matches bowl uv1; disc plate keeps polar re-center.
    expect(snapshot("plate", "glazed-ceramic")).toEqual(
      snapshot("bowl", "glazed-ceramic"),
    );
    expect(matrix.plate["glazed-ceramic"].islandEnabled).toBe(false);
    expect(matrix.plate.marble.islandEnabled).toBe(true);
    expect(matrix.plate.marble.stripOffsetX).toBeCloseTo(
      matrix.plate.marble.offsetX,
      5,
    );
    expect(matrix.vase.marble.stripOffsetX).toBe(0);
    expect(matrix.vase.marble.stripOffsetY).toBe(0);

    // Mug walls always cylindrical-strip; vase disc walls do not.
    expect(matrix.mug.marble.cylindricalStrip).toBe(true);
    expect(matrix.vase.marble.cylindricalStrip).toBe(false);
    expect(matrix.mug["glazed-ceramic"].islandEnabled).toBe(true);
    expect(glazeUnwrapOffsetForForm(glazed, "vase")).toBeCloseTo(0.601, 4);
    expect(glazeUnwrapOffsetForForm(glazed, "bowl")).toBeCloseTo(-0.426, 4);
  });

  it("kintsugi freeze: vessel switch and glaze apply always rewrite form uniforms", () => {
    const scene = readKintsugi("scene.ts");
    const stripped = stripComments(scene);

    expect(stripped).toMatch(
      /private\s+setVesselPreset\s*\([^)]*\)\s*:\s*void\s*\{[\s\S]*?this\.applyGlazeUvTransform\(/,
    );
    expect(stripped).toMatch(
      /private\s+applyGlazePreset\s*\([^)]*\)\s*:\s*void\s*\{[\s\S]*?this\.syncGlazeFormTransforms\(/,
    );
    expect(stripped).toMatch(
      /private\s+applyGlazeUvTransform\s*\([^)]*\)\s*:\s*void\s*\{[\s\S]*?this\.syncGlazeFormTransforms\(/,
    );
    expect(stripped).toMatch(
      /private\s+syncGlazeFormTransforms\s*\([^)]*\)\s*:\s*void\s*\{[\s\S]*?glazeIslandFlags\([\s\S]*?glazeUvTransform\(/,
    );
    expect(stripped).toMatch(
      /private\s+syncGlazeFormTransforms\s*\([^)]*\)\s*:\s*void\s*\{[\s\S]*?setGlazeMugWallChart\(\s*material\s*,\s*glazeUsesMugWallChart\(formId\s*,\s*preset\)\s*\)/,
    );
    // Never reintroduce texture.channel flipping — MAP_UV sticks across forms.
    expect(stripped).not.toMatch(/channel\s*=\s*1/);
    expect(stripped).toMatch(/channel:\s*0/);
  });

  it("kintsugi freeze: island shader cache key stays form-agnostic", () => {
    const shader = stripComments(readKintsugi("glaze-island-shader.ts"));

    expect(shader).toMatch(
      /customProgramCacheKey\s*=\s*\(\)\s*=>\s*glazeIslandProgramCacheKey/,
    );
    expect(shader).not.toMatch(
      /customProgramCacheKey\s*=\s*\(\)\s*=>[\s\S]{0,120}(island|cylindrical|formId|vessel)/,
    );
    expect(shader).toMatch(
      /uniforms\.glazeIslandEnabled\.value\s*=\s*enabled\s*\?\s*1\s*:\s*0/,
    );
    expect(shader).toMatch(
      /uniforms\.glazeCylindricalStrip\.value\s*=\s*cylindricalStrip\s*\?\s*1\s*:\s*0/,
    );
  });

  it("kintsugi freeze: island flags are explicit per-form switches, not shared boolean algebra", () => {
    const library = stripComments(readKintsugi("glaze-library.ts"));
    const flagsFn = library.match(
      /export\s+function\s+glazeIslandFlags\s*\([\s\S]*?\n\}/,
    )?.[0];

    expect(flagsFn).toBeDefined();
    expect(flagsFn).toMatch(/switch\s*\(\s*formId\s*\)/);
    expect(flagsFn).toMatch(/case\s+"bowl"/);
    expect(flagsFn).toMatch(/case\s+"plate"/);
    expect(flagsFn).toMatch(/case\s+"vase"/);
    expect(flagsFn).toMatch(/case\s+"mug"/);
    // Old leak vectors: plate carved out of a shared radial expression, or a
    // single `formId !== "plate"` cylindrical bypass that forced polar disc.
    expect(flagsFn).not.toMatch(/formId\s*!==\s*"plate"/);
    expect(flagsFn).not.toMatch(/const\s+radial\s*=/);
  });
});

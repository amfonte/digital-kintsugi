/**
 * Regenerates src/app/kintsugi-glaze-form-freeze.matrix.json from live routing.
 * Run after an intentional form×glaze dial-in, then keep the freeze tests green:
 *
 *   npx vite-node scripts/dump-glaze-form-freeze.mjs
 *   npx vitest run src/app/kintsugi-glaze-form-freeze.test.ts
 */
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import {
  glazeIslandFlags,
  glazePresets,
  glazeTilingForForm,
  glazeUnwrapOffsetForForm,
} from "../src/app/kintsugi/glaze-library.ts";
import { glazeUvTransform } from "../src/app/kintsugi/scene.ts";

const forms = ["bowl", "plate", "vase", "mug"];
const out = {};

for (const formId of forms) {
  out[formId] = {};

  for (const preset of glazePresets) {
    const flags = glazeIslandFlags(formId, preset);
    const transform = glazeUvTransform(preset, formId);

    out[formId][preset.id] = {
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
}

const target = join(
  dirname(fileURLToPath(import.meta.url)),
  "../src/app/kintsugi-glaze-form-freeze.matrix.json",
);

writeFileSync(target, `${JSON.stringify(out, null, 2)}\n`);
console.log(`wrote ${target}`);

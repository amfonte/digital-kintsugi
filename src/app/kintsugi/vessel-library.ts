import type { ToolcraftImagePickerItemSchema } from "@/toolcraft/runtime";

export const vesselPresetIds = ["bowl", "plate", "vase", "mug"] as const;

export type VesselPresetId = (typeof vesselPresetIds)[number];

export type VesselPreset = {
  id: VesselPresetId;
  label: string;
  swatch: string;
};

export const vesselPresets: readonly VesselPreset[] = [
  { id: "bowl", label: "Bowl", swatch: "/vessels/bowl.png" },
  { id: "plate", label: "Plate", swatch: "/vessels/plate.png" },
  { id: "vase", label: "Vase", swatch: "/vessels/vase.png" },
  { id: "mug", label: "Mug", swatch: "/vessels/mug.png" },
];

export const defaultVesselPresetId: VesselPresetId = "bowl";

export const vesselPickerItems: readonly ToolcraftImagePickerItemSchema[] =
  vesselPresets.map((preset) => ({
    alt: preset.label,
    src: preset.swatch,
    value: preset.id,
  }));

export function isVesselPresetId(value: string): value is VesselPresetId {
  return vesselPresetIds.some((id) => id === value);
}

export function getVesselPreset(id: string): VesselPreset {
  return (
    vesselPresets.find((preset) => preset.id === id) ??
    vesselPresets.find((preset) => preset.id === defaultVesselPresetId) ??
    vesselPresets[0]
  );
}

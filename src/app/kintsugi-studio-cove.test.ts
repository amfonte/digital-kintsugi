import { describe, expect, it } from "vitest";

import { studioCoveGradientStops } from "./kintsugi/stage";
import {
  studioFillLightPosition,
  studioKeyLightPosition,
  studioSoftboxLayout,
} from "./kintsugi/studio-rig";

function hexLuminance(hex: string): number {
  const value = Number.parseInt(hex.slice(1), 16);
  const red = (value >> 16) & 255;
  const green = (value >> 8) & 255;
  const blue = value & 255;

  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

function horizontalOffset(x: number, z: number): number {
  return Math.hypot(x, z);
}

function elevationDegrees(x: number, y: number, z: number): number {
  return (Math.atan2(y, Math.hypot(x, z)) * 180) / Math.PI;
}

describe("kintsugi studio cove", () => {
  it("paints a darker floor than zenith so vessels are lit from above", () => {
    const floor = studioCoveGradientStops[0];
    const zenith = studioCoveGradientStops[studioCoveGradientStops.length - 1];

    expect(floor?.[0]).toBe(0);
    expect(zenith?.[0]).toBe(1);
    expect(floor?.[1]).toMatch(/^#[0-9a-f]{6}$/i);
    expect(zenith?.[1]).toMatch(/^#[0-9a-f]{6}$/i);
    expect(hexLuminance(floor?.[1] ?? "#000000")).toBeLessThan(
      hexLuminance(zenith?.[1] ?? "#ffffff"),
    );
  });

  it("places key and fill overhead at the same height", () => {
    expect(studioKeyLightPosition.y).toBe(studioFillLightPosition.y);
    expect(studioKeyLightPosition.y).toBeGreaterThanOrEqual(5);
    expect(horizontalOffset(studioKeyLightPosition.x, studioKeyLightPosition.z)).toBeLessThan(
      1.5,
    );
    expect(horizontalOffset(studioFillLightPosition.x, studioFillLightPosition.z)).toBeLessThan(
      1.5,
    );
    expect(
      elevationDegrees(
        studioKeyLightPosition.x,
        studioKeyLightPosition.y,
        studioKeyLightPosition.z,
      ),
    ).toBeGreaterThan(70);
    expect(
      elevationDegrees(
        studioFillLightPosition.x,
        studioFillLightPosition.y,
        studioFillLightPosition.z,
      ),
    ).toBeGreaterThan(70);
  });

  it("places softboxes as ceiling panels over the vessel", () => {
    expect(studioSoftboxLayout.length).toBe(3);

    for (const panel of studioSoftboxLayout) {
      const [x, y, z] = panel.position;
      const [, sy] = panel.size;

      expect(y).toBeGreaterThanOrEqual(4.5);
      expect(horizontalOffset(x, z)).toBeLessThan(1.5);
      expect(sy).toBeLessThan(0.5);
    }

    const keyPanel = studioSoftboxLayout[0];

    expect(keyPanel).toBeDefined();
    expect(keyPanel?.scalesWithSoftbox).toBe(true);
    expect(keyPanel?.position[0]).toBeCloseTo(studioKeyLightPosition.x, 5);
    expect(keyPanel?.position[1]).toBeCloseTo(studioKeyLightPosition.y, 5);
    expect(keyPanel?.position[2]).toBeCloseTo(studioKeyLightPosition.z, 5);
    expect((keyPanel?.size[0] ?? 0) * (keyPanel?.size[2] ?? 0)).toBeLessThan(5);
  });
});

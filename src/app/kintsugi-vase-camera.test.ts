import { describe, expect, it } from "vitest";

import { createVesselSurfaces } from "./kintsugi/vessel-profile";
import {
  defaultCameraDistance,
  framedCameraScale,
  orbitMaxDistance,
  previousVaseOrbitClamp,
  vaseCameraDistance,
} from "./kintsugi/vessel-camera";

describe("kintsugi vase camera", () => {
  it("kintsugi acceptance: vase 100% framing is 50% larger than the orbit clamp", () => {
    const vase = createVesselSurfaces("vase");
    const scale = framedCameraScale("vase", vase.metrics.height, vase.metrics.maxRadius);
    const distance = defaultCameraDistance * scale;

    expect(vaseCameraDistance).toBeCloseTo(previousVaseOrbitClamp / 1.5, 8);
    expect(distance).toBeCloseTo(vaseCameraDistance, 8);
    expect(distance).toBeLessThan(orbitMaxDistance);
    expect(previousVaseOrbitClamp / distance).toBeCloseTo(1.5, 8);

    const bowl = createVesselSurfaces("bowl");
    const bowlDistance =
      defaultCameraDistance *
      framedCameraScale("bowl", bowl.metrics.height, bowl.metrics.maxRadius);

    expect(bowlDistance).toBeCloseTo(defaultCameraDistance, 5);
  });
});

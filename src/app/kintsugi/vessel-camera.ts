import { Vector3 } from "three";

// Camera offset from the orbit target at the default desktop framing (bowl).
export const defaultCameraOffset = new Vector3(2.15, 1.33, 2.3);
export const defaultCameraDistance = defaultCameraOffset.length();

export const orbitMinDistance = 1.4;
// Was 9. Height-fit for the vase wanted ~13, so OrbitControls silently pinned
// the live 100% size at that clamp and a 50% closer height-fit never landed.
export const orbitMaxDistance = 18;

export const bowlFrameHeight = 0.74;
export const previousVaseOrbitClamp = 9;
// 50% larger than the clamped 100% view the user actually sees.
export const vaseCameraDistance = previousVaseOrbitClamp / 1.5;

export function framedCameraScale(
  preset: string,
  height: number,
  maxRadius: number,
): number {
  if (preset === "vase") {
    return vaseCameraDistance / defaultCameraDistance;
  }

  return Math.max(height / bowlFrameHeight, maxRadius, 1);
}

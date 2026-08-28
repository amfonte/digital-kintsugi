import * as THREE from "three";

export const studioLightBaseIntensity = {
  fill: 0.7,
  hemisphere: 0.1,
  key: 2.2,
} as const;

export const studioKeyLightPosition = { x: 0.9, y: 5.2, z: 0.8 } as const;
export const studioFillLightPosition = { x: -0.9, y: 5.2, z: -0.7 } as const;

export const studioSoftboxLayout: ReadonlyArray<{
  hex: string;
  intensity: number;
  position: readonly [number, number, number];
  scalesWithSoftbox: boolean;
  size: readonly [number, number, number];
}> = [
  {
    hex: "#ffffff",
    intensity: 3.2,
    position: [0.9, 5.2, 0.8],
    scalesWithSoftbox: true,
    size: [2, 0.15, 1.8],
  },
  {
    hex: "#ebebeb",
    intensity: 1.15,
    position: [-0.9, 5, -0.7],
    scalesWithSoftbox: false,
    size: [1.6, 0.15, 1.4],
  },
  {
    hex: "#f7f7f7",
    intensity: 0.85,
    position: [0, 5, -1.1],
    scalesWithSoftbox: false,
    size: [1.8, 0.15, 1.4],
  },
];

export type StudioLights = {
  fillLight: THREE.DirectionalLight;
  hemisphereLight: THREE.HemisphereLight;
  keyLight: THREE.DirectionalLight;
};

export type StudioLightingPercents = {
  lightAmbientDome: number;
  lightExposure: number;
  lightFill: number;
  lightKey: number;
  lightSoftbox: number;
};

export type StudioLightingLevels = {
  domeScale: number;
  exposure: number;
  fillIntensity: number;
  keyIntensity: number;
  softboxScale: number;
};

export function resolveStudioLighting(
  percents: StudioLightingPercents,
): StudioLightingLevels {
  return {
    domeScale: percents.lightAmbientDome / 100,
    exposure: percents.lightExposure / 100,
    fillIntensity: studioLightBaseIntensity.fill * (percents.lightFill / 100),
    keyIntensity: studioLightBaseIntensity.key * (percents.lightKey / 100),
    softboxScale: percents.lightSoftbox / 100,
  };
}

export function addStudioLighting(scene: THREE.Scene): StudioLights {
  const keyLight = new THREE.DirectionalLight(0xffffff, studioLightBaseIntensity.key);

  keyLight.position.set(
    studioKeyLightPosition.x,
    studioKeyLightPosition.y,
    studioKeyLightPosition.z,
  );
  scene.add(keyLight);

  const fillLight = new THREE.DirectionalLight(0xe8e8e8, studioLightBaseIntensity.fill);

  fillLight.position.set(
    studioFillLightPosition.x,
    studioFillLightPosition.y,
    studioFillLightPosition.z,
  );
  scene.add(fillLight);

  const hemisphereLight = new THREE.HemisphereLight(
    0xffffff,
    0x858585,
    studioLightBaseIntensity.hemisphere,
  );

  scene.add(hemisphereLight);

  return { fillLight, hemisphereLight, keyLight };
}

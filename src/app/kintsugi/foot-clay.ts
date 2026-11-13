import type { VesselSurfaces } from "./vessel-profile";

// Wiped foot: off-white clay, not the fired glaze. Linear conversion happens
// when the color uniform is built; the hex stays the authoring source.
export const footClayColorHex = "#F3EBDD";

// Object-space frequencies. The same numbers are interpolated into the shader
// so the foot grain does not follow the disc chart (that chart pinches at the
// axis and stretches a fill across the base).
//
// The foot is a flat disc, so throwing rings are concentric in radius. Grain
// and tooth stay fine: a low-frequency pit reads as a blurry stain, not clay.
export const footClayRingFrequency = 148;
export const footClayGrainFrequency = 110;
export const footClayToothFrequency = 186;

export type FootClayGate = {
  contactY: number;
  fadeHeight: number;
  fadeRadius: number;
  fullHeight: number;
  fullRadius: number;
  normalFade: number;
  normalFull: number;
};

export const footClayNormalFade = 0.22;
export const footClayNormalFull = -0.05;

type FootSample = {
  ny: number;
  r: number;
  s: number;
  y: number;
};

const footSearchSteps = 720;
// The bearing face is still the foot. Past this rise, or once the normal
// leaves the floor, the surface is the fillet and the body.
const footFlatRise = 0.0012;
const footFlatNormal = -0.94;
// Antialias on the corner itself. Wider than this paints the wall.
const footEdgeFade = 0.0025;

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function smoothstep(edge0: number, edge1: number, value: number): number {
  const span = edge1 - edge0 || 1;
  const t = clamp01((value - edge0) / span);

  return t * t * (3 - 2 * t);
}

function sampleFoot(surfaces: VesselSurfaces, s: number): FootSample {
  const point = surfaces.outerAt(0, s);

  return {
    ny: point.ny,
    r: Math.hypot(point.x, point.z),
    s,
    y: point.y,
  };
}

// Radial, height, and facing gates. A radius-only disc paints the vase wall
// where it curls inside the foot, and a height-only band misses the raised
// recess. All three have to agree.
export function footClayMask(
  gate: FootClayGate,
  position: { x: number; y: number; z: number },
  normal: { y: number },
): number {
  const radius = Math.hypot(position.x, position.z);
  const radial = 1 - smoothstep(gate.fullRadius, gate.fadeRadius, radius);
  const height =
    1 -
    smoothstep(
      gate.contactY + gate.fullHeight,
      gate.contactY + gate.fadeHeight,
      position.y,
    );
  const facing = 1 - smoothstep(gate.normalFull, gate.normalFade, normal.y);

  return clamp01(radial * height * facing);
}

export function footClayGateFromSurfaces(surfaces: VesselSurfaces): FootClayGate {
  const samples: FootSample[] = [];

  for (let index = 0; index <= footSearchSteps; index += 1) {
    samples.push(sampleFoot(surfaces, (index / footSearchSteps) * 0.62));
  }

  let contact = samples[0];

  for (const sample of samples) {
    if (sample.y < contact.y - 1e-5) {
      contact = sample;
    }
  }

  const recess = samples[0];
  // The flat edge is where the bearing face leaves the floor. Lerp onto that
  // crossing so a coarse meridian step cannot stop inside the flat or land
  // up on the fillet.
  let edge = contact;

  for (const sample of samples) {
    if (sample.s <= contact.s) {
      continue;
    }

    const rise = sample.y - contact.y;
    const stillFlat = rise <= footFlatRise && sample.ny <= footFlatNormal;

    if (stillFlat) {
      if (sample.r >= edge.r) {
        edge = sample;
      }

      continue;
    }

    const riseSpan = rise - (edge.y - contact.y);
    const riseT = riseSpan > 1e-8 ? (footFlatRise - (edge.y - contact.y)) / riseSpan : 1;
    const normalSpan = sample.ny - edge.ny;
    const normalT = normalSpan > 1e-8 ? (footFlatNormal - edge.ny) / normalSpan : 1;
    const t = clamp01(Math.min(riseT, normalT));
    const radius = edge.r + (sample.r - edge.r) * t;

    if (radius > edge.r) {
      edge = {
        ny: edge.ny + (sample.ny - edge.ny) * t,
        r: radius,
        s: edge.s + (sample.s - edge.s) * t,
        y: edge.y + (sample.y - edge.y) * t,
      };
    }

    break;
  }

  const fullRadius = edge.r;
  const fadeRadius = fullRadius + footEdgeFade;
  const fullHeight = Math.max(0, recess.y - contact.y) + 0.005;
  const fadeHeight = fullHeight + 0.012;

  return {
    contactY: contact.y,
    fadeHeight,
    fadeRadius,
    fullHeight,
    fullRadius,
    normalFade: footClayNormalFade,
    normalFull: footClayNormalFull,
  };
}

function fract(value: number): number {
  return value - Math.floor(value);
}

function footHash(x: number, y: number, z: number): number {
  return fract(Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453);
}

function footNoise(x: number, y: number, z: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iz = Math.floor(z);
  const fx = smoothstep(0, 1, x - ix);
  const fy = smoothstep(0, 1, y - iy);
  const fz = smoothstep(0, 1, z - iz);
  const at = (dx: number, dy: number, dz: number) => footHash(ix + dx, iy + dy, iz + dz);
  const mixX = (dy: number, dz: number) => at(0, dy, dz) * (1 - fx) + at(1, dy, dz) * fx;
  const mixY = (dz: number) => mixX(0, dz) * (1 - fy) + mixX(1, dz) * fy;

  return mixY(0) * (1 - fz) + mixY(1) * fz;
}

// Same lattice as the shader. Used to prove the grain's spacing does not
// grow with radius the way a disc-UV fill would.
export function footClayRoughness(position: { x: number; y: number; z: number }): number {
  const grain = footNoise(
    position.x * footClayGrainFrequency + 4.2,
    position.y * footClayGrainFrequency + 4.2,
    position.z * footClayGrainFrequency + 4.2,
  );

  return 0.72 + 0.22 * grain;
}

export const footClayFragmentPrelude = /* glsl */ `
uniform vec4 footClayRadial;
uniform vec4 footClaySpan;
uniform vec3 footClayColor;

float footClayHash(vec3 p) {
  return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453);
}

float footClayNoise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float n000 = footClayHash(i);
  float n100 = footClayHash(i + vec3(1.0, 0.0, 0.0));
  float n010 = footClayHash(i + vec3(0.0, 1.0, 0.0));
  float n110 = footClayHash(i + vec3(1.0, 1.0, 0.0));
  float n001 = footClayHash(i + vec3(0.0, 0.0, 1.0));
  float n101 = footClayHash(i + vec3(1.0, 0.0, 1.0));
  float n011 = footClayHash(i + vec3(0.0, 1.0, 1.0));
  float n111 = footClayHash(i + vec3(1.0, 1.0, 1.0));
  float nx00 = mix(n000, n100, f.x);
  float nx10 = mix(n010, n110, f.x);
  float nx01 = mix(n001, n101, f.x);
  float nx11 = mix(n011, n111, f.x);

  return mix(mix(nx00, nx10, f.y), mix(nx01, nx11, f.y), f.z);
}

float footClayMask(vec3 pos, vec3 nrm) {
  float radius = length(pos.xz);
  float radial = 1.0 - smoothstep(footClayRadial.x, footClayRadial.y, radius);
  float height = 1.0 - smoothstep(footClayRadial.z + footClayRadial.w, footClayRadial.z + footClaySpan.x, pos.y);
  float facing = 1.0 - smoothstep(footClaySpan.y, footClaySpan.z, nrm.y);

  return clamp(radial * height * facing, 0.0, 1.0);
}

float footClayThrow(vec3 pos) {
  float radius = length(pos.xz);
  vec2 radial = radius > 1.0e-4 ? pos.xz / radius : vec2(1.0, 0.0);
  float wander = footClayNoise(vec3(radial * 1.2, radius * 2.2));
  float phase = radius * ${footClayRingFrequency}.0 + wander * 0.7;
  float cluster = footClayNoise(vec3(radius * 3.2, radial * 0.35));
  float clusterMask = mix(0.35, 1.0, smoothstep(0.25, 0.75, cluster));
  float wave = sin(phase) * 0.72 + sin(phase * 1.9 + 0.6) * 0.28;

  return wave * clusterMask;
}

float footClayRoughnessValue(vec3 pos) {
  float grain = footClayNoise(pos * ${footClayGrainFrequency}.0 + vec3(4.2));

  return mix(0.72, 0.94, grain);
}

vec3 footClayAlbedo(vec3 pos) {
  float grain = footClayNoise(pos * ${footClayGrainFrequency}.0 + vec3(4.2));
  float tooth = footClayNoise(pos * ${footClayToothFrequency}.0 + vec3(9.1));
  float speckle = grain * 0.65 + tooth * 0.35;
  float rings = footClayThrow(pos);
  vec3 cream = footClayColor * mix(0.93, 1.045, speckle);

  return cream * (1.0 + rings * 0.05);
}

float footClayHeight(vec3 pos) {
  float rings = footClayThrow(pos);
  float grain = footClayNoise(pos * ${footClayGrainFrequency}.0 + vec3(4.2));
  float tooth = footClayNoise(pos * ${footClayToothFrequency}.0 + vec3(9.1));
  float pits = smoothstep(0.8, 0.97, tooth);

  return rings * 1.15 + (grain - 0.5) * 1.05 + pits * 0.85;
}

vec3 footClayPerturb(vec3 surfPos, vec3 surfNorm, vec2 dHdxy, float faceDirection) {
  vec3 vSigmaX = normalize(dFdx(surfPos));
  vec3 vSigmaY = normalize(dFdy(surfPos));
  vec3 r1 = cross(vSigmaY, surfNorm);
  vec3 r2 = cross(surfNorm, vSigmaX);
  float fDet = dot(vSigmaX, r1) * faceDirection;
  vec3 vGrad = sign(fDet) * (dHdxy.x * r1 + dHdxy.y * r2);

  return normalize(abs(fDet) * surfNorm - vGrad);
}
`;

export const footClayRoughnessAssign = /* glsl */ `
float footClay = footClayMask(vGlazeObjectPos, vGlazeObjectNormal);
diffuseColor.rgb = mix(diffuseColor.rgb, footClayAlbedo(vGlazeObjectPos), footClay);
roughnessFactor = mix(roughnessFactor, footClayRoughnessValue(vGlazeObjectPos), footClay);
`;

export const footClayNormalAssign = /* glsl */ `
vec3 footGeomNormal = normalize(vNormal) * faceDirection;
float footHeight = footClayHeight(vGlazeObjectPos);
vec3 footDetailNormal = footClayPerturb(-vViewPosition, footGeomNormal, vec2(dFdx(footHeight), dFdy(footHeight)) * 4.0, faceDirection);
normal = normalize(mix(normal, footDetailNormal, footClay));
`;

export const footClayClearcoatAssign = /* glsl */ `
#ifdef USE_CLEARCOAT
material.clearcoat *= 1.0 - footClay;
#endif
`;

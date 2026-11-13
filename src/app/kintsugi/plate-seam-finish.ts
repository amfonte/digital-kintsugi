import type { SeamGeometrySource } from "./seams";
import type { SurfaceSample, VesselSurfaces } from "./vessel-profile";

// The shared bead crests at relief * (1 - 0.28). seams.ts sinks every sample by
// `baseSink = relief * 0.28` before the smoothstep, and the smoothstep tops out
// at 1. Plate wall corners that stand above this are fins, not the cap.
const capCrestFraction = 0.72;

type SkinHit = {
  gap: number;
  lift: number;
  nx: number;
  ny: number;
  nz: number;
};

function considerSkin(
  best: SkinHit | null,
  sample: SurfaceSample,
  x: number,
  y: number,
  z: number,
): SkinHit {
  const dx = x - sample.x;
  const dy = y - sample.y;
  const dz = z - sample.z;
  const gap = Math.hypot(dx, dy, dz);
  const lift = dx * sample.nx + dy * sample.ny + dz * sample.nz;

  if (best && gap >= best.gap) {
    return best;
  }

  return { gap, lift, nx: sample.nx, ny: sample.ny, nz: sample.nz };
}

function nearestSkin(
  surfaces: VesselSurfaces,
  x: number,
  y: number,
  z: number,
): SkinHit | null {
  if (Math.hypot(x, z) < 0.02) {
    return null;
  }

  const theta = Math.atan2(z, x);
  let best: SkinHit | null = null;
  const skins = [
    (s: number) => surfaces.innerFast(theta, s),
    (s: number) => surfaces.outerFast(theta, s),
    (s: number) => surfaces.rimAt(theta, s),
  ];

  for (const sampleAt of skins) {
    let bestS = 0;
    let bestDistance = Number.POSITIVE_INFINITY;
    const steps = 16;

    for (let index = 0; index <= steps; index += 1) {
      const s = index / steps;
      const sample = sampleAt(s);
      const distance = Math.hypot(x - sample.x, y - sample.y, z - sample.z);

      if (distance < bestDistance) {
        bestDistance = distance;
        bestS = s;
      }
    }

    let span = 1 / steps;

    for (let refine = 0; refine < 6; refine += 1) {
      span *= 0.5;
      const left = Math.max(0, bestS - span);
      const right = Math.min(1, bestS + span);
      const candidates = [left, bestS, right];

      for (const candidate of candidates) {
        const sample = sampleAt(candidate);
        const distance = Math.hypot(x - sample.x, y - sample.y, z - sample.z);

        if (distance < bestDistance) {
          bestDistance = distance;
          bestS = candidate;
        }
      }
    }

    best = considerSkin(best, sampleAt(bestS), x, y, z);
  }

  if (!best || best.gap > 0.04) {
    return null;
  }

  return best;
}

function skinHit(surfaces: VesselSurfaces, source: SeamGeometrySource, index: number): SkinHit | null {
  const vertex = index * 3;

  return nearestSkin(
    surfaces,
    source.positions[vertex],
    source.positions[vertex + 1],
    source.positions[vertex + 2],
  );
}

// Highest lift of a vertex sitting directly outside the plate skin, above the
// round cap. Zero means the visible gold is the cap.
export function plateSeamFinLift(
  source: SeamGeometrySource,
  surfaces: VesselSurfaces,
  relief: number,
): number {
  const crest = Math.max(0, relief) * capCrestFraction;
  const limit = crest + 0.0008;
  let maxLift = 0;

  for (let index = 0; index < source.totalVertexCount; index += 1) {
    const vertex = index * 3;
    const offset = Math.hypot(
      source.offsets[vertex],
      source.offsets[vertex + 1],
      source.offsets[vertex + 2],
    );

    // The cap's own displacement never exceeds the crest. Fins are wall
    // corners, and their offset includes the sideways reach, so it is longer.
    if (offset <= crest) {
      continue;
    }

    const hit = skinHit(surfaces, source, index);

    if (!hit || hit.lift <= limit || hit.gap > hit.lift + 0.003) {
      continue;
    }

    maxLift = Math.max(maxLift, hit.lift);
  }

  return maxLift;
}

// Pull plate wall corners that stab out of the skin back under the cap.
// The shared builder offsets those corners along T × (inner - outer). On the
// bowl that chord follows the surface normal, so the corner stays in the
// crack. On the plate the chord slants and the same corner stands up through
// the flat well as a ridge, and as a peak where seams meet. The cap mesh is
// left where the builder put it.
export function finishPlateSeam(
  source: SeamGeometrySource,
  surfaces: VesselSurfaces,
  relief: number,
): void {
  const crest = Math.max(0, relief) * capCrestFraction;
  const limit = crest + 0.0008;
  const bury = crest * 0.45;

  for (let index = 0; index < source.totalVertexCount; index += 1) {
    const vertex = index * 3;
    const offset = Math.hypot(
      source.offsets[vertex],
      source.offsets[vertex + 1],
      source.offsets[vertex + 2],
    );

    if (offset <= crest) {
      continue;
    }

    const hit = skinHit(surfaces, source, index);

    if (!hit || hit.lift <= limit || hit.gap > hit.lift + 0.003) {
      continue;
    }

    const delta = hit.lift - bury;

    source.positions[vertex] -= hit.nx * delta;
    source.positions[vertex + 1] -= hit.ny * delta;
    source.positions[vertex + 2] -= hit.nz * delta;
    source.offsets[vertex] -= hit.nx * delta;
    source.offsets[vertex + 1] -= hit.ny * delta;
    source.offsets[vertex + 2] -= hit.nz * delta;
    source.normals[vertex] = hit.nx;
    source.normals[vertex + 1] = hit.ny;
    source.normals[vertex + 2] = hit.nz;
  }
}

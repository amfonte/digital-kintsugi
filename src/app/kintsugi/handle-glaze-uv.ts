import { mugHandleCage } from "./handle-mesh";

// Mug handle is a welded Blender strap, not a lathe meridian. Projecting it with
// atan2/height (uv1) or a sagittal (z, y) plane collapses the tube wherever the
// surface turns parallel to that chart — the horizontal streaks on speckled,
// marble, and terrazzo. Unwrap as a tube: V along a medial C-curve in the
// handle's XY plane, U around the local cross-section at matching world scale.

export type MugHandleGlazeUv = {
  along: number;
  around: number;
};

export type MugHandleGlazeChart = {
  at: (
    x: number,
    y: number,
    z: number,
    options?: { referenceAround?: number },
  ) => MugHandleGlazeUv;
  tubeRadius: number;
};

type CenterlineSample = {
  arc: number;
  bx: number;
  by: number;
  bz: number;
  nx: number;
  ny: number;
  nz: number;
  tx: number;
  ty: number;
  tz: number;
  x: number;
  y: number;
  z: number;
};

const handlePivotX = 0.4;
const handlePivotY = 0.425;
const centerlineBins = 48;
// Keep the fillet/root noise out of the medial curve; the strap itself sits
// farther from the wall-attachment pivot than this.
const centerlineMinRadius = 0.08;

function wrapAround(value: number, reference: number): number {
  const delta = value - reference;

  return reference + delta - 2 * Math.PI * Math.round(delta / (2 * Math.PI));
}

function buildCenterline(positions: Float32Array): {
  samples: CenterlineSample[];
  tubeRadius: number;
} {
  const sums = Array.from({ length: centerlineBins }, () => ({
    n: 0,
    x: 0,
    y: 0,
    z: 0,
  }));

  for (let index = 0; index < positions.length; index += 3) {
    const x = positions[index];
    const y = positions[index + 1];
    const z = positions[index + 2];
    const dx = x - handlePivotX;
    const dy = y - handlePivotY;
    const radius = Math.hypot(dx, dy);

    if (radius < centerlineMinRadius) {
      continue;
    }

    const angle = Math.atan2(dy, dx);
    const bin =
      ((Math.round(((angle + Math.PI) / (2 * Math.PI)) * centerlineBins) %
        centerlineBins) +
        centerlineBins) %
      centerlineBins;
    const sum = sums[bin];

    sum.x += x;
    sum.y += y;
    sum.z += z;
    sum.n += 1;
  }

  const points: Array<{ x: number; y: number; z: number }> = [];

  for (let bin = 0; bin < centerlineBins; bin += 1) {
    const sum = sums[bin];

    if (sum.n < 3) {
      continue;
    }

    points.push({
      x: sum.x / sum.n,
      y: sum.y / sum.n,
      z: sum.z / sum.n,
    });
  }

  // Order along the C from the lower root, around the outer apex, to the upper
  // root. Angle from the wall pivot is monotonic on that path.
  points.sort(
    (a, b) =>
      Math.atan2(a.y - handlePivotY, a.x - handlePivotX) -
      Math.atan2(b.y - handlePivotY, b.x - handlePivotX),
  );

  const samples: CenterlineSample[] = [];
  let arc = 0;

  for (let index = 0; index < points.length; index += 1) {
    const point = points[index];
    const prev = points[Math.max(0, index - 1)];
    const next = points[Math.min(points.length - 1, index + 1)];

    if (index > 0) {
      arc += Math.hypot(point.x - prev.x, point.y - prev.y, point.z - prev.z);
    }

    let tx = next.x - prev.x;
    let ty = next.y - prev.y;
    let tz = next.z - prev.z;
    const tLen = Math.hypot(tx, ty, tz) || 1;

    tx /= tLen;
    ty /= tLen;
    tz /= tLen;

    // Handle lies in XY; world Z is a stable binormal hint for the tube frame.
    let nx = ty * 1 - tz * 0;
    let ny = tz * 0 - tx * 1;
    let nz = tx * 0 - ty * 0;
    const nLen = Math.hypot(nx, ny, nz);

    if (nLen < 1e-6) {
      nx = 1;
      ny = 0;
      nz = 0;
    } else {
      nx /= nLen;
      ny /= nLen;
      nz /= nLen;
    }

    const bx = ty * nz - tz * ny;
    const by = tz * nx - tx * nz;
    const bz = tx * ny - ty * nx;

    samples.push({
      arc,
      bx,
      by,
      bz,
      nx,
      ny,
      nz,
      tx,
      ty,
      tz,
      x: point.x,
      y: point.y,
      z: point.z,
    });
  }

  let radiusSum = 0;
  let radiusCount = 0;

  for (let index = 0; index < positions.length; index += 3) {
    const x = positions[index];
    const y = positions[index + 1];
    const z = positions[index + 2];

    if (x < 0.62) {
      continue;
    }

    let best = Number.POSITIVE_INFINITY;

    for (const sample of samples) {
      best = Math.min(best, Math.hypot(x - sample.x, y - sample.y, z - sample.z));
    }

    if (best < Number.POSITIVE_INFINITY) {
      radiusSum += best;
      radiusCount += 1;
    }
  }

  return {
    samples,
    tubeRadius: Math.max(0.02, radiusCount > 0 ? radiusSum / radiusCount : 0.038),
  };
}

let cachedChart: MugHandleGlazeChart | null = null;

export function createMugHandleGlazeChart(): MugHandleGlazeChart {
  if (cachedChart) {
    return cachedChart;
  }

  const { samples, tubeRadius } = buildCenterline(mugHandleCage().positions);

  const at: MugHandleGlazeChart["at"] = (x, y, z, options) => {
    let bestIndex = 0;
    let bestDist = Number.POSITIVE_INFINITY;

    for (let index = 0; index < samples.length; index += 1) {
      const sample = samples[index];
      const dist = Math.hypot(x - sample.x, y - sample.y, z - sample.z);

      if (dist < bestDist) {
        bestDist = dist;
        bestIndex = index;
      }
    }

    const sample = samples[bestIndex] ?? samples[0];
    const dx = x - sample.x;
    const dy = y - sample.y;
    const dz = z - sample.z;
    // Remove the tangent component so U measures only the tube cross-section.
    const alongDot = dx * sample.tx + dy * sample.ty + dz * sample.tz;
    const rx = dx - sample.tx * alongDot;
    const ry = dy - sample.ty * alongDot;
    const rz = dz - sample.tz * alongDot;
    const rawAround = Math.atan2(
      rx * sample.bx + ry * sample.by + rz * sample.bz,
      rx * sample.nx + ry * sample.ny + rz * sample.nz,
    );
    const around =
      options?.referenceAround === undefined
        ? rawAround
        : wrapAround(rawAround, options.referenceAround);

    return {
      along: sample.arc + alongDot,
      around: around * tubeRadius,
    };
  };

  cachedChart = { at, tubeRadius };

  return cachedChart;
}

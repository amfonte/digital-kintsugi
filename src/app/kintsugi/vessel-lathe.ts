import {
  discVesselSSegments,
  discVesselThetaSegments,
  vaseVesselSSegments,
} from "./vessel-grid";
import {
  mugInner,
  mugOuter,
  plateInner,
  plateOuter,
  vaseInner,
  vaseOuter,
  type LatheKnot as Knot,
} from "./vessel-lathe-knots";
import type { VesselPresetId } from "./vessel-library";
import { createMeridianFromGrid, createTurnMeridian } from "./vessel-meridian";
import type {
  HandleSurfaces, Point3, SurfaceSample, VesselMetrics, VesselSurfaces,
} from "./vessel-profile";

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const span = edge1 - edge0;

  if (Math.abs(span) < 1e-8) {
    return x >= edge1 ? 1 : 0;
  }

  const t = clamp01((x - edge0) / span);

  return t * t * (3 - 2 * t);
}

function interpolateKnots(knots: readonly Knot[], s: number): { r: number; y: number } {
  const clamped = clamp01(s);

  if (knots.length === 0) {
    return { r: 0, y: 0 };
  }

  if (clamped <= knots[0].s) {
    return { r: knots[0].r, y: knots[0].y };
  }

  const last = knots[knots.length - 1];

  if (clamped >= last.s) {
    return { r: last.r, y: last.y };
  }

  let index = 0;

  while (index < knots.length - 2 && knots[index + 1].s < clamped) {
    index += 1;
  }

  const a = knots[index];
  const b = knots[index + 1];
  const span = b.s - a.s || 1;
  const t = (clamped - a.s) / span;
  const t2 = t * t;
  const t3 = t2 * t;
  const prev = knots[Math.max(0, index - 1)];
  const next = knots[Math.min(knots.length - 1, index + 2)];
  const dt0 = b.s - a.s || 1e-6;
  const dtPrev = a.s - prev.s || dt0;
  const dtNext = next.s - b.s || dt0;
  const m0r = ((b.r - prev.r) / (dtPrev + dt0)) * dt0;
  const m0y = ((b.y - prev.y) / (dtPrev + dt0)) * dt0;
  const m1r = ((next.r - a.r) / (dt0 + dtNext)) * dt0;
  const m1y = ((next.y - a.y) / (dt0 + dtNext)) * dt0;
  const h00 = 2 * t3 - 3 * t2 + 1;
  const h10 = t3 - 2 * t2 + t;
  const h01 = -2 * t3 + 3 * t2;
  const h11 = t3 - t2;

  return {
    r: h00 * a.r + h10 * m0r + h01 * b.r + h11 * m1r,
    y: h00 * a.y + h10 * m0y + h01 * b.y + h11 * m1y,
  };
}

function maxRadiusOf(knots: readonly Knot[]): number {
  return knots.reduce((max, knot) => Math.max(max, knot.r), 0);
}

function heightOf(knots: readonly Knot[]): number {
  return knots.reduce((max, knot) => Math.max(max, knot.y), 0);
}

const wobbleHarmonics = [
  { k: 2, phase: 0.72, radial: 0.017, vertical: 0.0 },
  { k: 3, phase: 2.14, radial: 0.006, vertical: 0.011 },
  { k: 5, phase: 4.41, radial: 0.0034, vertical: 0.006 },
  { k: 7, phase: 1.19, radial: 0.0017, vertical: 0.0038 },
];

function wobbleWeight(s: number, rampStart: number): number {
  return smoothstep(rampStart, 1, s);
}

function radialWobble(theta: number, s: number, rampStart: number, scale: number): number {
  const weight = wobbleWeight(s, rampStart) * scale;

  if (weight <= 0) {
    return 0;
  }

  let sum = 0;

  for (const harmonic of wobbleHarmonics) {
    sum += harmonic.radial * Math.sin(harmonic.k * theta + harmonic.phase);
  }

  return sum * weight;
}

function verticalWobble(theta: number, s: number, rampStart: number, scale: number): number {
  const weight = wobbleWeight(s, rampStart) * scale;

  if (weight <= 0) {
    return 0;
  }

  let sum = 0;

  for (const harmonic of wobbleHarmonics) {
    sum += harmonic.vertical * Math.sin(harmonic.k * theta + harmonic.phase * 1.31);
  }

  return sum * weight;
}

function displaced(
  knots: readonly Knot[],
  theta: number,
  s: number,
  rampStart: number,
  wobbleScale: number,
): { r: number; y: number } {
  const base = interpolateKnots(knots, s);

  return {
    r: Math.max(0, base.r + radialWobble(theta, s, rampStart, wobbleScale)),
    y: base.y + verticalWobble(theta, s, rampStart, wobbleScale),
  };
}

function positionAt(
  knots: readonly Knot[],
  theta: number,
  s: number,
  rampStart: number,
  wobbleScale: number,
): Point3 {
  const { r, y } = displaced(knots, theta, s, rampStart, wobbleScale);

  return { x: r * Math.cos(theta), y, z: r * Math.sin(theta) };
}

function referenceNormal(
  knots: readonly Knot[],
  theta: number,
  s: number,
  normalSign: 1 | -1,
): Point3 {
  const here = interpolateKnots(knots, s);
  if (here.r < 4e-3) {
    const ny = normalSign > 0 ? -1 : 1;
    return { x: 0, y: ny, z: 0 };
  }
  const delta = 1e-3;
  let next = interpolateKnots(knots, Math.min(1, s + delta));
  let tr = next.r - here.r;
  let ty = next.y - here.y;
  if (Math.hypot(tr, ty) < 1e-8) {
    next = interpolateKnots(knots, Math.max(0, s - delta));
    tr = here.r - next.r;
    ty = here.y - next.y;
  }
  const tangentLength = Math.hypot(tr, ty) || 1;
  const nr = (ty / tangentLength) * normalSign;
  const ny = (-tr / tangentLength) * normalSign;
  return { x: nr * Math.cos(theta), y: ny, z: nr * Math.sin(theta) };
}

function profileSample(
  knots: readonly Knot[],
  theta: number,
  s: number,
  normalSign: 1 | -1,
  rampStart: number,
  wobbleScale: number,
): SurfaceSample {
  const clamped = clamp01(s);
  const point = positionAt(knots, theta, clamped, rampStart, wobbleScale);

  if (Math.hypot(point.x, point.z) < 4e-3) {
    const ny = normalSign > 0 ? -1 : 1;

    return { nx: 0, ny, nz: 0, x: point.x, y: point.y, z: point.z };
  }

  const dTheta = 1e-3;
  const dS = 1e-3;
  const sLow = Math.max(0, clamped - dS);
  const sHigh = Math.min(1, clamped + dS);
  const pThetaPlus = positionAt(knots, theta + dTheta, clamped, rampStart, wobbleScale);
  const pThetaMinus = positionAt(knots, theta - dTheta, clamped, rampStart, wobbleScale);
  const pSHigh = positionAt(knots, theta, sHigh, rampStart, wobbleScale);
  const pSLow = positionAt(knots, theta, sLow, rampStart, wobbleScale);
  const tThetaX = pThetaPlus.x - pThetaMinus.x;
  const tThetaY = pThetaPlus.y - pThetaMinus.y;
  const tThetaZ = pThetaPlus.z - pThetaMinus.z;
  const tSX = pSHigh.x - pSLow.x;
  const tSY = pSHigh.y - pSLow.y;
  const tSZ = pSHigh.z - pSLow.z;
  let nx = tSY * tThetaZ - tSZ * tThetaY;
  let ny = tSZ * tThetaX - tSX * tThetaZ;
  let nz = tSX * tThetaY - tSY * tThetaX;
  const length = Math.hypot(nx, ny, nz);
  const reference = referenceNormal(knots, theta, clamped, normalSign);

  if (length < 1e-10) {
    return { nx: reference.x, ny: reference.y, nz: reference.z, x: point.x, y: point.y, z: point.z };
  }

  nx /= length;
  ny /= length;
  nz /= length;

  if (nx * reference.x + ny * reference.y + nz * reference.z < 0) {
    nx = -nx;
    ny = -ny;
    nz = -nz;
  }

  return { nx, ny, nz, x: point.x, y: point.y, z: point.z };
}

function createRim(
  outerKnots: readonly Knot[],
  innerKnots: readonly Knot[],
  rampStart: number,
  wobbleScale: number,
): Pick<VesselSurfaces, "rimAt" | "rimPoint"> {
  const rimCurve = (
    theta: number,
    t: number,
  ): { px: number; py: number; pz: number; tx: number; ty: number; tz: number } => {
    const p0 = positionAt(outerKnots, theta, 1, rampStart, wobbleScale);
    const p1 = positionAt(innerKnots, theta, 1, rampStart, wobbleScale);
    const step = 4e-3;
    const q0 = positionAt(outerKnots, theta, 1 - step, rampStart, wobbleScale);
    const q1 = positionAt(innerKnots, theta, 1 - step, rampStart, wobbleScale);
    const span = Math.hypot(p1.x - p0.x, p1.y - p0.y, p1.z - p0.z) || 1e-6;
    const l0 = Math.hypot(p0.x - q0.x, p0.y - q0.y, p0.z - q0.z) || 1e-6;
    const l1 = Math.hypot(p1.x - q1.x, p1.y - q1.y, p1.z - q1.z) || 1e-6;
    const m0x = ((p0.x - q0.x) / l0) * span;
    const m0y = ((p0.y - q0.y) / l0) * span;
    const m0z = ((p0.z - q0.z) / l0) * span;
    const m1x = ((q1.x - p1.x) / l1) * span;
    const m1y = ((q1.y - p1.y) / l1) * span;
    const m1z = ((q1.z - p1.z) / l1) * span;
    const t2 = t * t;
    const t3 = t2 * t;
    const h00 = 2 * t3 - 3 * t2 + 1;
    const h10 = t3 - 2 * t2 + t;
    const h01 = -2 * t3 + 3 * t2;
    const h11 = t3 - t2;
    const d00 = 6 * t2 - 6 * t;
    const d10 = 3 * t2 - 4 * t + 1;
    const d01 = -6 * t2 + 6 * t;
    const d11 = 3 * t2 - 2 * t;

    return {
      px: h00 * p0.x + h10 * m0x + h01 * p1.x + h11 * m1x,
      py: h00 * p0.y + h10 * m0y + h01 * p1.y + h11 * m1y,
      pz: h00 * p0.z + h10 * m0z + h01 * p1.z + h11 * m1z,
      tx: d00 * p0.x + d10 * m0x + d01 * p1.x + d11 * m1x,
      ty: d00 * p0.y + d10 * m0y + d01 * p1.y + d11 * m1y,
      tz: d00 * p0.z + d10 * m0z + d01 * p1.z + d11 * m1z,
    };
  };

  const rimPoint = (theta: number, t: number): Point3 => {
    const curve = rimCurve(theta, t);

    return { x: curve.px, y: curve.py, z: curve.pz };
  };

  const rimAt = (theta: number, t: number): SurfaceSample => {
    const curve = rimCurve(theta, t);
    const cos = Math.cos(theta);
    const sin = Math.sin(theta);
    const tangentR = curve.tx * cos + curve.tz * sin;
    const length = Math.hypot(tangentR, curve.ty) || 1;
    const nr = curve.ty / length;
    const ny = -tangentR / length;

    return {
      nx: nr * cos,
      ny,
      nz: nr * sin,
      x: curve.px,
      y: curve.py,
      z: curve.pz,
    };
  };

  return { rimAt, rimPoint };
}

function createLatheSurfaces(
  outerKnots: readonly Knot[],
  innerKnots: readonly Knot[],
  metrics: VesselMetrics,
  wobbleScale: number,
  rampStart: number,
  handle?: HandleSurfaces,
): VesselSurfaces {
  const outerAt = (theta: number, s: number): SurfaceSample =>
    profileSample(outerKnots, theta, s, 1, rampStart, wobbleScale);
  const innerAt = (theta: number, s: number): SurfaceSample =>
    profileSample(innerKnots, theta, s, -1, rampStart, wobbleScale);
  const outerPoint = (theta: number, s: number): Point3 =>
    positionAt(outerKnots, theta, clamp01(s), rampStart, wobbleScale);
  const innerPoint = (theta: number, s: number): Point3 =>
    positionAt(innerKnots, theta, clamp01(s), rampStart, wobbleScale);
  const midpointAt = (theta: number, s: number): Point3 => {
    const outer = outerAt(theta, s);
    const inner = innerAt(theta, s);

    return {
      x: (outer.x + inner.x) / 2,
      y: (outer.y + inner.y) / 2,
      z: (outer.z + inner.z) / 2,
    };
  };
  const fastSample = (
    knots: readonly Knot[],
    theta: number,
    s: number,
    normalSign: 1 | -1,
  ): SurfaceSample => {
    const clamped = clamp01(s);
    const point = positionAt(knots, theta, clamped, rampStart, wobbleScale);
    const normal = referenceNormal(knots, theta, clamped, normalSign);

    return { nx: normal.x, ny: normal.y, nz: normal.z, x: point.x, y: point.y, z: point.z };
  };
  const { rimAt, rimPoint } = createRim(outerKnots, innerKnots, rampStart, wobbleScale);

  return {
    handle,
    innerAt,
    innerFast: (theta, s) => fastSample(innerKnots, theta, s, -1),
    innerPoint,
    metrics,
    midpointAt,
    outerAt,
    outerFast: (theta, s) => fastSample(outerKnots, theta, s, 1),
    outerPoint,
    rimAt,
    rimPoint,
  };
}

function bezierPoint(p0: Point3, p1: Point3, p2: Point3, p3: Point3, t: number): Point3 {
  const u = 1 - t;
  const uu = u * u;
  const tt = t * t;

  return {
    x: uu * u * p0.x + 3 * uu * t * p1.x + 3 * u * tt * p2.x + tt * t * p3.x,
    y: uu * u * p0.y + 3 * uu * t * p1.y + 3 * u * tt * p2.y + tt * t * p3.y,
    z: uu * u * p0.z + 3 * uu * t * p1.z + 3 * u * tt * p2.z + tt * t * p3.z,
  };
}

function bezierTangent(p0: Point3, p1: Point3, p2: Point3, p3: Point3, t: number): Point3 {
  const u = 1 - t;

  return {
    x: 3 * u * u * (p1.x - p0.x) + 6 * u * t * (p2.x - p1.x) + 3 * t * t * (p3.x - p2.x),
    y: 3 * u * u * (p1.y - p0.y) + 6 * u * t * (p2.y - p1.y) + 3 * t * t * (p3.y - p2.y),
    z: 3 * u * u * (p1.z - p0.z) + 6 * u * t * (p2.z - p1.z) + 3 * t * t * (p3.z - p2.z),
  };
}

function normalize(vector: Point3, fallback: Point3): Point3 {
  const length = Math.hypot(vector.x, vector.y, vector.z);

  return length < 1e-9
    ? fallback
    : { x: vector.x / length, y: vector.y / length, z: vector.z / length };
}

function createMugHandle(body: Omit<VesselSurfaces, "handle">): HandleSurfaces {
  const top = body.midpointAt(0, 0.86);
  const bottom = body.midpointAt(0, 0.38);
  const outerTop = body.outerPoint(0, 0.86);
  const reach = 0.26;
  const p0 = { x: outerTop.x, y: top.y, z: 0 };
  const p3 = { x: body.outerPoint(0, 0.38).x, y: bottom.y, z: 0 };
  const p1 = { x: p0.x + reach, y: p0.y - 0.04, z: 0 };
  const p2 = { x: p3.x + reach, y: p3.y + 0.06, z: 0 };
  const outerRadius = 0.055;
  const innerRadius = 0.028;

  const frameAt = (u: number): { binormal: Point3; center: Point3; normal: Point3 } => {
    const clamped = clamp01(u);
    const center = bezierPoint(p0, p1, p2, p3, clamped);
    const tangent = normalize(bezierTangent(p0, p1, p2, p3, clamped), { x: 0, y: -1, z: 0 });
    const sideways = normalize(
      {
        x: tangent.y * 0 - tangent.z * 1,
        y: tangent.z * 0 - tangent.x * 0,
        z: tangent.x * 1 - tangent.y * 0,
      },
      { x: 0, y: 0, z: 1 },
    );
    const normal = normalize(
      {
        x: sideways.y * tangent.z - sideways.z * tangent.y,
        y: sideways.z * tangent.x - sideways.x * tangent.z,
        z: sideways.x * tangent.y - sideways.y * tangent.x,
      },
      { x: 1, y: 0, z: 0 },
    );

    return { binormal: sideways, center, normal };
  };

  const tubePoint = (u: number, v: number, radius: number): Point3 => {
    const { binormal, center, normal } = frameAt(u);
    const cos = Math.cos(v);
    const sin = Math.sin(v);

    return {
      x: center.x + (normal.x * cos + binormal.x * sin) * radius,
      y: center.y + (normal.y * cos + binormal.y * sin) * radius,
      z: center.z + (normal.z * cos + binormal.z * sin) * radius,
    };
  };

  const tubeSample = (u: number, v: number, radius: number, sign: 1 | -1): SurfaceSample => {
    const point = tubePoint(u, v, radius);
    const { center } = frameAt(u);
    const nx = (point.x - center.x) * sign;
    const ny = (point.y - center.y) * sign;
    const nz = (point.z - center.z) * sign;
    const length = Math.hypot(nx, ny, nz) || 1;

    return {
      nx: nx / length,
      ny: ny / length,
      nz: nz / length,
      x: point.x,
      y: point.y,
      z: point.z,
    };
  };

  return {
    innerAt: (u, v) => tubeSample(u, v, innerRadius, -1),
    innerFast: (u, v) => tubeSample(u, v, innerRadius, -1),
    innerPoint: (u, v) => tubePoint(u, v, innerRadius),
    midpointAt: (u, v) => tubePoint(u, v, (outerRadius + innerRadius) * 0.5),
    outerAt: (u, v) => tubeSample(u, v, outerRadius, 1),
    outerFast: (u, v) => tubeSample(u, v, outerRadius, 1),
    outerPoint: (u, v) => tubePoint(u, v, outerRadius),
  };
}

// Same disc-slope cut glaze-disc-uv uses for the floor/wall crease. Gold skips
// crack-fill walls below this s so a shallow well does not grow lathe-rib sides.
const wellDiscSlopeLimit = 0.325;

function wellFloorSFromInner(inner: readonly Knot[]): number {
  for (let index = 0; index < inner.length - 1; index += 1) {
    const dr = inner[index + 1].r - inner[index].r;
    const dy = inner[index + 1].y - inner[index].y;

    if (Math.abs(dy) > Math.abs(dr) * wellDiscSlopeLimit + 1e-8) {
      return inner[index].s;
    }
  }

  return 0.82;
}

function metricsFrom(
  outer: readonly Knot[],
  inner: readonly Knot[],
  unwrap: VesselMetrics["unwrap"],
  poleSampling: VesselMetrics["poleSampling"] = "cap",
): VesselMetrics {
  const height = heightOf(outer);
  const maxRadius = maxRadiusOf(outer);

  return {
    centerY: height * 0.5,
    height,
    maxRadius,
    poleSampling,
    unwrap,
    wellFloorS: wellFloorSFromInner(inner),
  };
}

export function createLatheVesselSurfaces(id: VesselPresetId): VesselSurfaces | null {
  if (id === "bowl") {
    return null;
  }

  if (id === "plate") {
    const meridianFromGrid = createMeridianFromGrid(
      (s) => interpolateKnots(plateOuter, s),
      (s) => interpolateKnots(plateInner, s),
      discVesselSSegments,
    );

    return {
      ...createLatheSurfaces(
        plateOuter,
        plateInner,
        {
          ...metricsFrom(plateOuter, plateInner, "radial", "disc"),
          meridianFromGrid,
          thetaSegments: discVesselThetaSegments,
        },
        0,
        0.9,
      ),
      gridMeridian: meridianFromGrid,
      gridSegments: discVesselSSegments,
    };
  }

  if (id === "vase") {
    return createLatheSurfaces(
      vaseOuter,
      vaseInner,
      {
        ...metricsFrom(vaseOuter, vaseInner, "radial"),
        meridianFromGrid: createTurnMeridian(
          (s) => interpolateKnots(vaseOuter, s),
          (s) => interpolateKnots(vaseInner, s),
          vaseVesselSSegments,
        ),
        sSegments: vaseVesselSSegments,
      },
      0,
      0.22,
    );
  }

  const body = createLatheSurfaces(
    mugOuter,
    mugInner,
    metricsFrom(mugOuter, mugInner, "radial"),
    0.4,
    0.28,
  );

  return {
    ...body,
    handle: createMugHandle(body),
    metrics: {
      ...body.metrics,
      maxRadius: body.metrics.maxRadius + 0.32,
    },
  };
}

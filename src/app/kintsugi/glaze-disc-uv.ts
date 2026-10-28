import type { Point3, VesselSurfaces } from "./vessel-profile";

export type RadialGlazeDiscUv = {
  discU: number;
  discV: number;
  island: "disc" | "strip";
  islandMix: number;
  stripU: number;
  stripV: number;
  u: number;
  v: number;
};

export type RadialGlazeStripChart = "cylinder" | "polar";

export type RadialGlazeDiscLookup = {
  conformalFromRim: (x: number, y: number, z: number) => number;
  innerJoinS: number;
  maxRadius: number;
  outerJoinS: number;
  outerLipJoinS: number;
  stripChart: RadialGlazeStripChart;
  stripTiles: number;
  uvAt: (
    x: number,
    y: number,
    z: number,
    options?: { referenceTheta?: number },
  ) => RadialGlazeDiscUv;
};

export type RadialHybridGlazeUvs = {
  disc: Float32Array;
  island: Float32Array;
  strip: Float32Array;
};

const profileSamples = 192;
const rimSamples = 16;
const handleSkip = 0.08;
// Shallow cups stay polar; the strip starts where the meridian actually stands
// up. A small Y-epsilon join sat in the plate well and cut a sawtooth ring.
const discSlopeLimit = 0.325; // tan(18°)
// Disc presets scale channel 0 by tiling / 3. Snapping wrap count to 12 keeps
// that product integer so the strip still closes after texture.repeat.
export const glazeStripTileMultiple = 12;
// Same chart mix as the underside join: smooth island across a few meridian
// rings so glazeIslandTex can use that weight instead of a 0/1 cutoff.
const islandBlendS = 0.03;
// Freeze 1/r before the axis so conformal v stays finite on the foot disc.
const conformalPoleRadius = 0.03;

function hypot2(dr: number, dy: number): number {
  return dr * dr + dy * dy;
}

function wrapTheta(theta: number, reference: number): number {
  const delta = theta - reference;

  return reference + delta - 2 * Math.PI * Math.round(delta / (2 * Math.PI));
}

function isDiscSlope(dr: number, dy: number): boolean {
  return Math.abs(dy) <= Math.abs(dr) * discSlopeLimit + 1e-8;
}

function islandWeight(s: number, joinS: number): number {
  const span = islandBlendS * 2;
  const t = (s - (joinS - islandBlendS)) / span;

  if (t <= 0) {
    return 0;
  }

  if (t >= 1) {
    return 1;
  }

  return t * t * (3 - 2 * t);
}

function accumulateConformal(
  radius: Float64Array,
  y: Float64Array,
  out: Float64Array,
): void {
  const last = radius.length - 1;

  out[last] = 0;

  for (let index = last - 1; index >= 0; index -= 1) {
    const ds = Math.hypot(radius[index + 1] - radius[index], y[index + 1] - y[index]);
    const rMid = Math.max(
      conformalPoleRadius,
      0.5 * (radius[index] + radius[index + 1]),
    );

    out[index] = out[index + 1] - ds / rMid;
  }
}

function interpolateArc(s: number, sAt: Float64Array, arc: Float64Array): number {
  const last = sAt.length - 1;

  if (s <= sAt[0]) {
    return arc[0];
  }

  if (s >= sAt[last]) {
    return arc[last];
  }

  let lo = 0;
  let hi = last;

  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;

    if (sAt[mid] <= s) {
      lo = mid;
    } else {
      hi = mid;
    }
  }

  const span = sAt[hi] - sAt[lo] || 1;

  return arc[lo] + ((s - sAt[lo]) / span) * (arc[hi] - arc[lo]);
}

function firstSteepS(
  radius: Float64Array,
  y: Float64Array,
  sAt: Float64Array,
  start: number,
): number {
  const last = radius.length - 1;
  const from = Math.max(0, Math.min(start, last - 1));

  for (let index = from; index < last; index += 1) {
    if (!isDiscSlope(radius[index + 1] - radius[index], y[index + 1] - y[index])) {
      return sAt[index];
    }
  }

  return sAt[last];
}

function firstDiscS(
  radius: Float64Array,
  y: Float64Array,
  sAt: Float64Array,
  start: number,
): number {
  const last = radius.length - 1;
  const from = Math.max(0, Math.min(start, last - 1));

  for (let index = from; index < last; index += 1) {
    if (isDiscSlope(radius[index + 1] - radius[index], y[index + 1] - y[index])) {
      return sAt[index];
    }
  }

  return sAt[last];
}

function indexAtS(sAt: Float64Array, s: number): number {
  const last = sAt.length - 1;

  for (let index = 0; index < last; index += 1) {
    if (sAt[index] >= s) {
      return index;
    }
  }

  return last;
}

function findOuterLipJoinS(
  radius: Float64Array,
  y: Float64Array,
  sAt: Float64Array,
  footJoinS: number,
): number {
  const last = sAt.length - 1;
  const shelfS = firstDiscS(radius, y, sAt, indexAtS(sAt, footJoinS));

  if (shelfS >= sAt[last] - 1e-8) {
    return footJoinS;
  }

  return firstSteepS(radius, y, sAt, indexAtS(sAt, shelfS));
}

function outerFootIndex(outerY: Float64Array): number {
  let best = 0;
  let bestY = Number.POSITIVE_INFINITY;

  for (let index = 0; index < outerY.length; index += 1) {
    if (outerY[index] < bestY) {
      bestY = outerY[index];
      best = index;
    }
  }

  return best;
}

type ProfileHit = {
  arc: number;
  dist: number;
  dr: number;
  dy: number;
  kind: "inner" | "outer" | "rim";
  s: number;
};

function nearestOnChain(
  rho: number,
  y: number,
  radius: Float64Array,
  height: Float64Array,
  arc: Float64Array,
  sAt: Float64Array | null,
  kind: "inner" | "outer" | "rim",
  current: ProfileHit,
): void {
  const last = radius.length - 1;

  for (let index = 0; index < last; index += 1) {
    const ax = radius[index];
    const ay = height[index];
    const bx = radius[index + 1] - ax;
    const by = height[index + 1] - ay;
    const span = bx * bx + by * by || 1;
    const t = Math.max(0, Math.min(1, ((rho - ax) * bx + (y - ay) * by) / span));
    const dist = hypot2(rho - (ax + t * bx), y - (ay + t * by));

    if (dist < current.dist) {
      current.arc = arc[index] + t * (arc[index + 1] - arc[index]);
      current.dist = dist;
      current.dr = bx;
      current.dy = by;
      current.kind = kind;
      current.s = sAt
        ? sAt[index] + t * (sAt[index + 1] - sAt[index])
        : t;
    }
  }
}

function nearestProfile(
  rho: number,
  y: number,
  innerR: Float64Array,
  innerY: Float64Array,
  innerArc: Float64Array,
  outerR: Float64Array,
  outerY: Float64Array,
  outerArc: Float64Array,
  rimR: Float64Array,
  rimY: Float64Array,
  rimArc: Float64Array,
  sAt: Float64Array,
): ProfileHit {
  const hit: ProfileHit = {
    arc: 0,
    dist: Number.POSITIVE_INFINITY,
    dr: 1,
    dy: 0,
    kind: "inner",
    s: 0,
  };

  nearestOnChain(rho, y, innerR, innerY, innerArc, sAt, "inner", hit);
  nearestOnChain(rho, y, outerR, outerY, outerArc, sAt, "outer", hit);
  nearestOnChain(rho, y, rimR, rimY, rimArc, null, "rim", hit);

  return hit;
}

export function createRadialGlazeDiscLookup(
  surfaces: VesselSurfaces,
  discScale: number,
): RadialGlazeDiscLookup {
  const maxRadius = Math.max(surfaces.metrics.maxRadius, 1e-6);
  const last = profileSamples - 1;
  const sAt = new Float64Array(profileSamples);
  const innerR = new Float64Array(profileSamples);
  const innerY = new Float64Array(profileSamples);
  const outerR = new Float64Array(profileSamples);
  const outerY = new Float64Array(profileSamples);
  const innerArc = new Float64Array(profileSamples);
  const outerArc = new Float64Array(profileSamples);

  let prevInner: Point3 | null = null;
  let prevOuter: Point3 | null = null;

  for (let index = 0; index < profileSamples; index += 1) {
    const s = index / last;
    const inner = surfaces.innerPoint(0, s);
    const outer = surfaces.outerPoint(0, s);

    sAt[index] = s;
    innerR[index] = Math.hypot(inner.x, inner.z);
    innerY[index] = inner.y;
    outerR[index] = Math.hypot(outer.x, outer.z);
    outerY[index] = outer.y;

    if (prevInner) {
      innerArc[index] =
        innerArc[index - 1] +
        Math.hypot(inner.x - prevInner.x, inner.y - prevInner.y, inner.z - prevInner.z);
    }

    if (prevOuter) {
      outerArc[index] =
        outerArc[index - 1] +
        Math.hypot(outer.x - prevOuter.x, outer.y - prevOuter.y, outer.z - prevOuter.z);
    }

    prevInner = inner;
    prevOuter = outer;
  }

  const innerConformal = new Float64Array(profileSamples);
  const outerConformal = new Float64Array(profileSamples);

  accumulateConformal(innerR, innerY, innerConformal);
  accumulateConformal(outerR, outerY, outerConformal);

  const innerJoinS = firstSteepS(innerR, innerY, sAt, 0);
  const outerJoinS = firstSteepS(outerR, outerY, sAt, outerFootIndex(outerY));
  const outerLipJoin = findOuterLipJoinS(outerR, outerY, sAt, outerJoinS);
  const innerJoinArc = interpolateArc(innerJoinS, sAt, innerArc);
  const innerRimArc = innerArc[last] - innerJoinArc;

  const rimR = new Float64Array(rimSamples);
  const rimY = new Float64Array(rimSamples);
  const rimArc = new Float64Array(rimSamples);
  let prevRim: Point3 | null = null;

  for (let index = 0; index < rimSamples; index += 1) {
    // t = 1 inner edge -> t = 0 outer edge, matching the walk over the lip.
    const t = 1 - index / (rimSamples - 1);
    const rim = surfaces.rimPoint(0, t);

    rimR[index] = Math.hypot(rim.x, rim.z);
    rimY[index] = rim.y;

    if (prevRim) {
      rimArc[index] =
        rimArc[index - 1] +
        Math.hypot(rim.x - prevRim.x, rim.y - prevRim.y, rim.z - prevRim.z);
    }

    prevRim = rim;
  }

  const rimLength = rimArc[rimSamples - 1];
  const joinRho = interpolateArc(innerJoinS, sAt, innerR);
  const outerLipJoinArc = interpolateArc(outerLipJoin, sAt, outerArc);
  const outerLipJoinRho = Math.max(1e-6, interpolateArc(outerLipJoin, sAt, outerR));
  const stripTiles = Math.max(
    glazeStripTileMultiple,
    Math.round((2 * Math.PI * joinRho * discScale) / maxRadius / glazeStripTileMultiple) *
      glazeStripTileMultiple,
  );
  const vScale = discScale / maxRadius;
  const uPerRadian = stripTiles / (2 * Math.PI);
  // Plate wells are flat, so meridian arc from the pole equals xz radius until
  // the bullnose. Using that arc as the polar radius lets chips run the well,
  // over the lip, and down the outer fillet on one chart. At the underside
  // join the second chart is the same polar radius, then scaled by xz radius
  // so the foot still closes at the axis. That mirrors the pattern across the
  // seam with the same chips. Vase/mug keep a cylindrical belt on the wall.
  const stripChart: RadialGlazeStripChart =
    surfaces.metrics.poleSampling === "disc" ? "polar" : "cylinder";
  const pathRJoin =
    vScale * (innerArc[last] + rimLength + Math.max(0, outerArc[last] - outerLipJoinArc));

  const stripV = (kind: "inner" | "outer" | "rim", arcAlong: number): number => {
    if (kind === "inner") {
      return vScale * Math.max(0, arcAlong - innerJoinArc);
    }

    if (kind === "rim") {
      return vScale * (innerRimArc + arcAlong);
    }

    return vScale * (innerRimArc + rimLength + Math.max(0, outerArc[last] - arcAlong));
  };

  const uvAt: RadialGlazeDiscLookup["uvAt"] = (x, y, z, options) => {
    const rho = Math.hypot(x, z);
    const hit = nearestProfile(
      rho,
      y,
      innerR,
      innerY,
      innerArc,
      outerR,
      outerY,
      outerArc,
      rimR,
      rimY,
      rimArc,
      sAt,
    );
    const theta = Math.atan2(z, x);
    const r = Math.min(1, rho / maxRadius) * discScale;
    const wrapped =
      options?.referenceTheta === undefined
        ? theta
        : wrapTheta(theta, options.referenceTheta);
    const polarStrip = stripChart === "polar";
    const pathR =
      vScale *
      (hit.kind === "inner"
        ? hit.arc
        : hit.kind === "rim"
          ? innerArc[last] + hit.arc
          : innerArc[last] + rimLength + Math.max(0, outerArc[last] - hit.arc));
    const discU = polarStrip ? 0.5 + pathR * Math.cos(theta) : 0.5 + r * Math.cos(theta);
    const discV = polarStrip ? 0.5 + pathR * Math.sin(theta) : 0.5 + r * Math.sin(theta);
    const stripArc = stripV(hit.kind, hit.arc);
    const matchedR = pathRJoin * (rho / outerLipJoinRho);
    const stripU = polarStrip ? 0.5 + matchedR * Math.cos(theta) : wrapped * uPerRadian;
    const stripVValue = polarStrip ? 0.5 + matchedR * Math.sin(theta) : stripArc;
    const islandMix =
      hit.dist >= handleSkip * handleSkip
        ? 1
        : polarStrip
          ? hit.kind === "outer"
            ? 1 - islandWeight(hit.s, outerLipJoin)
            : 0
          : hit.kind === "inner"
            ? islandWeight(hit.s, innerJoinS)
            : hit.kind === "outer"
              ? islandWeight(hit.s, outerLipJoin)
              : 1;
    const disc = islandMix < 0.5;

    return {
      discU,
      discV,
      island: disc ? "disc" : "strip",
      islandMix,
      stripU,
      stripV: stripVValue,
      u: disc ? discU : stripU,
      v: disc ? discV : stripVValue,
    };
  };

  const conformalFromRim: RadialGlazeDiscLookup["conformalFromRim"] = (x, y, z) => {
    const rho = Math.hypot(x, z);
    const hit = nearestProfile(
      rho,
      y,
      innerR,
      innerY,
      innerArc,
      outerR,
      outerY,
      outerArc,
      rimR,
      rimY,
      rimArc,
      sAt,
    );

    if (hit.kind === "rim") {
      return 0;
    }

    return interpolateArc(
      hit.s,
      sAt,
      hit.kind === "inner" ? innerConformal : outerConformal,
    );
  };

  return {
    conformalFromRim,
    innerJoinS,
    maxRadius,
    outerJoinS,
    outerLipJoinS: outerLipJoin,
    stripChart,
    stripTiles,
    uvAt,
  };
}

export function radialHybridUnwrapUvs(
  positions: ArrayLike<number>,
  lookup: RadialGlazeDiscLookup,
): RadialHybridGlazeUvs {
  const vertexCount = positions.length / 3;
  const disc = new Float32Array(vertexCount * 2);
  const strip = new Float32Array(vertexCount * 2);
  const island = new Float32Array(vertexCount);

  for (let triangle = 0; triangle < positions.length; triangle += 9) {
    const reference = Math.atan2(positions[triangle + 2], positions[triangle]);

    for (let index = triangle; index < triangle + 9; index += 3) {
      const uv = lookup.uvAt(positions[index], positions[index + 1], positions[index + 2], {
        referenceTheta: reference,
      });
      const vertex = index / 3;
      const offset = vertex * 2;

      disc[offset] = uv.discU;
      disc[offset + 1] = uv.discV;
      strip[offset] = uv.stripU;
      strip[offset + 1] = uv.stripV;
      island[vertex] = uv.islandMix;
    }
  }

  return { disc, island, strip };
}

export function pickedHybridUnwrapUvs(
  positions: ArrayLike<number>,
  lookup: RadialGlazeDiscLookup,
): Float32Array {
  const baked = radialHybridUnwrapUvs(positions, lookup);
  const uvs = new Float32Array(baked.disc.length);

  for (let vertex = 0; vertex < baked.island.length; vertex += 1) {
    const offset = vertex * 2;
    const source = baked.island[vertex] > 0.5 ? baked.strip : baked.disc;

    uvs[offset] = source[offset];
    uvs[offset + 1] = source[offset + 1];
  }

  return uvs;
}

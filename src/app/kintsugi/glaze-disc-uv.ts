import { createMugHandleGlazeChart } from "./handle-glaze-uv";
import type { Point3, VesselSurfaces } from "./vessel-profile";
import { vesselUvRadius } from "./vessel-profile";

export type RadialGlazeDiscUv = {
  discU: number;
  discV: number;
  // 0 = body UV, 1 = full handle triplanar. Soft values feather the fillet ring.
  handle: number;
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
    options?: { referenceHandleAround?: number; referenceTheta?: number },
  ) => RadialGlazeDiscUv;
};

export type RadialHybridGlazeUvs = {
  disc: Float32Array;
  handle: Float32Array;
  island: Float32Array;
  strip: Float32Array;
};

// Must match scene.ts glazeTilesAround: mug walls sample conformal uv1 at that
// density, and the handle tube chart has to land in the same world texel size.
const glazeCylindricalTilesAround = 6;

const profileSamples = 192;
const rimSamples = 16;
const handleSkip = 0.08;
// Soft leave of the lathe inside the +X handle region. A hard cut at handleSkip
// left one fillet band on cylindrical wall UV (stretch) then a hard seam into
// strap triplanar — the circled body→handle segue. Plate underside mirrors its
// two charts across the lip join; here the mug-only weight ramps across that
// same kind of chart seam so the blend stays on the fillet, not the wall.
// Start at 0 (any proudness) and finish before handleSkip so the first fillet
// rings are already mostly triplanar; ending at handleSkip left mix ~0.07 at
// dist 0.02 and the smear survived.
const handleLeaveStart = 0;
const handleLeaveEnd = 0.035;
// Matches mugHandleCage: strap + fillet sit on +X proud of the revolved wall.
// Distance-to-profile alone misses the fillet (still near the lathe), which is
// where cylindrical uv1 smears chips into streaks at the strap roots. Thresholds
// sit slightly inside the weld so the soft feather covers the stretch band;
// the ring was a hard 0/1 mask at the old 0.34 / 0.46 cut.
const mugHandleMinX = 0.24;
const mugHandleMinRho = 0.32;
const mugHandleFeatherX = 0.1;
const mugHandleFeatherRho = 0.1;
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

function smoothstep(edge0: number, edge1: number, value: number): number {
  const t = Math.min(1, Math.max(0, (value - edge0) / Math.max(edge1 - edge0, 1e-6)));

  return t * t * (3 - 2 * t);
}

function mugHandleWeight(x: number, rho: number, profileDist: number): number {
  // Product of the two soft edges so only the +X fillet rises, not the whole wall.
  const region =
    smoothstep(mugHandleMinX - mugHandleFeatherX, mugHandleMinX + mugHandleFeatherX, x) *
    smoothstep(mugHandleMinRho - mugHandleFeatherRho, mugHandleMinRho + mugHandleFeatherRho, rho);

  if (region <= 0) {
    return 0;
  }

  // On the revolved wall (dist ~ 0) stay capped under 1 so directional mug glazes
  // keep sampling the wall chart. Cap at 0.9 (not 0.98) so the fillet leave ramp
  // has a real 0.9→1 band for soft body↔triplanar mixing; a 0.98 cap left the
  // weld at ~0.985 and the shader blend barely moved. Speckled's smoothstep(0,
  // 0.35) still saturates for any region above 0.35, so this does not retint
  // speckled or other vessels.
  const onWall = Math.min(region, 0.9);
  const leave = smoothstep(handleLeaveStart, handleLeaveEnd, profileDist);

  return onWall + (1 - onWall) * leave;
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
  const maxRadius = Math.max(vesselUvRadius(surfaces.metrics), 1e-6);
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
  // Mug walls sample conformal uv1 (tilesAround / 2π / radius). The handle tube
  // chart must use that same world density or chips change size at the weld.
  const handleUvPerWorld =
    surfaces.handle === true
      ? glazeCylindricalTilesAround / (2 * Math.PI) / maxRadius
      : uPerRadian / maxRadius;
  const handleChart = surfaces.handle === true ? createMugHandleGlazeChart() : null;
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
    const profileDist = Math.sqrt(hit.dist);
    const offProfile = profileDist >= handleSkip;
    const mugHandle =
      handleChart !== null ? mugHandleWeight(x, rho, profileDist) : 0;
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
    // Mug handle sits off the lathe: cylindrical (theta, height) and sagittal
    // (z, y) both collapse the tube on the outer crest. A medial tube chart
    // keeps U around the strap and V along it at body texel density.
    let stripU = polarStrip
      ? 0.5 + matchedR * Math.cos(theta)
      : wrapped * uPerRadian;
    let stripVValue = polarStrip ? 0.5 + matchedR * Math.sin(theta) : stripArc;

    if (mugHandle > 0.5 && handleChart) {
      const handleUv = handleChart.at(x, y, z, {
        referenceAround: options?.referenceHandleAround,
      });

      stripU = handleUv.around * handleUvPerWorld;
      stripVValue = handleUv.along * handleUvPerWorld;
    }
    // Cylinder walls (vase/mug) join at the foot steep, outerJoinS. outerLipJoin
    // is the plate underside chart seam: on a mug the rim crest flattens enough
    // to look like a disc shelf, so outerLipJoin lands at s=1 and the whole
    // outer wall would stay on the polar disc — the vertical smear in the
    // screenshots. Plate keeps the lip join on the polar path below.
    const islandMix =
      mugHandle > 0.5
        ? 1
        : offProfile
          ? 1
          : polarStrip
            ? hit.kind === "outer"
              ? 1 - islandWeight(hit.s, outerLipJoin)
              : 0
            : hit.kind === "inner"
              ? islandWeight(hit.s, innerJoinS)
              : hit.kind === "outer"
                ? islandWeight(hit.s, outerJoinS)
                : 1;
    const disc = islandMix < 0.5;

    return {
      discU,
      discV,
      handle: mugHandle,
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
  const handle = new Float32Array(vertexCount);

  for (let triangle = 0; triangle < positions.length; triangle += 9) {
    const reference = Math.atan2(positions[triangle + 2], positions[triangle]);
    const first = lookup.uvAt(
      positions[triangle],
      positions[triangle + 1],
      positions[triangle + 2],
      { referenceTheta: reference },
    );
    // Tube U has an atan2 branch cut around the strap. Re-anchor the other two
    // corners to the first corner's around-angle so a triangle never spans the
    // full texture the way the cylindrical wall unwrap avoids the seam.
    let handleAroundRef: number | undefined;

    if (first.handle > 0.5) {
      const handleChart = createMugHandleGlazeChart();

      handleAroundRef =
        handleChart.at(
          positions[triangle],
          positions[triangle + 1],
          positions[triangle + 2],
        ).around / handleChart.tubeRadius;
    }

    for (let index = triangle; index < triangle + 9; index += 3) {
      const uv = lookup.uvAt(positions[index], positions[index + 1], positions[index + 2], {
        referenceHandleAround: handleAroundRef,
        referenceTheta: reference,
      });
      const vertex = index / 3;
      const offset = vertex * 2;

      disc[offset] = uv.discU;
      disc[offset + 1] = uv.discV;
      strip[offset] = uv.stripU;
      strip[offset + 1] = uv.stripV;
      island[vertex] = uv.islandMix;
      handle[vertex] = uv.handle;
    }
  }

  return { disc, handle, island, strip };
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

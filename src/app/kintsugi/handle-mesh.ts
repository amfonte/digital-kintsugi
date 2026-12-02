import * as THREE from "three";

import mugShellBake from "./mug-full-bake.json";
import type { SurfaceSample, VesselSurfaces } from "./vessel-profile";

// Full evaluated Blender object "Mug" (Catmull-Clark viewport level 2). Body
// and handle are one manifold mesh — the same topology as the reference file —
// so glaze and normals stay continuous across the strap roots. Object space
// matches the mug knots: three (x, y, z) = blender (x, z + 0.4099, y). The bake
// already reverses triangle winding for that axis swap.

type MugShellBake = {
  indices: number[];
  positions: number[];
};

const bake = mugShellBake as MugShellBake;

let cachedSoup: {
  normals: Float32Array;
  positions: Float32Array;
} | null = null;

function mugShellSoup(): { normals: Float32Array; positions: Float32Array } {
  if (cachedSoup) {
    return cachedSoup;
  }

  const indexed = new THREE.BufferGeometry();
  const positions = Float32Array.from(bake.positions);
  const indices = Uint32Array.from(bake.indices);

  indexed.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  indexed.setIndex(new THREE.BufferAttribute(indices, 1));
  indexed.computeVertexNormals();

  const indexedNormals = indexed.getAttribute("normal");
  const count = indices.length;
  const soupPositions = new Float32Array(count * 3);
  const soupNormals = new Float32Array(count * 3);

  for (let corner = 0; corner < count; corner += 1) {
    const vertex = indices[corner];
    const source = vertex * 3;
    const target = corner * 3;

    soupPositions[target] = positions[source];
    soupPositions[target + 1] = positions[source + 1];
    soupPositions[target + 2] = positions[source + 2];
    soupNormals[target] = indexedNormals.getX(vertex);
    soupNormals[target + 1] = indexedNormals.getY(vertex);
    soupNormals[target + 2] = indexedNormals.getZ(vertex);
  }

  indexed.dispose();
  cachedSoup = { normals: soupNormals, positions: soupPositions };

  return cachedSoup;
}

export function mugHandleCage(): {
  indices: Uint32Array;
  loops: number[][];
  positions: Float32Array;
} {
  // Tests still want the strap region as an indexed cage. Keep the full shell
  // positions and recover the open strap by selecting faces that leave the wall.
  const positions = Float32Array.from(bake.positions);
  const selected: number[] = [];
  const used = new Map<number, number>();
  const remapped: number[] = [];

  for (let triangle = 0; triangle < bake.indices.length; triangle += 3) {
    const i0 = bake.indices[triangle];
    const i1 = bake.indices[triangle + 1];
    const i2 = bake.indices[triangle + 2];
    const x0 = positions[i0 * 3];
    const x1 = positions[i1 * 3];
    const x2 = positions[i2 * 3];
    const y0 = positions[i0 * 3 + 1];
    const y1 = positions[i1 * 3 + 1];
    const y2 = positions[i2 * 3 + 1];
    const z0 = positions[i0 * 3 + 2];
    const z1 = positions[i1 * 3 + 2];
    const z2 = positions[i2 * 3 + 2];
    const cx = (x0 + x1 + x2) / 3;
    const cy = (y0 + y1 + y2) / 3;
    const cz = (z0 + z1 + z2) / 3;
    const radius = Math.hypot(cx, cz);

    // Strap + fillet live on the +X side proud of the revolved wall.
    if (cx < 0.34 || radius < 0.46) {
      continue;
    }

    for (const vertex of [i0, i1, i2]) {
      let mapped = used.get(vertex);

      if (mapped === undefined) {
        mapped = remapped.length / 3;
        used.set(vertex, mapped);
        remapped.push(
          positions[vertex * 3],
          positions[vertex * 3 + 1],
          positions[vertex * 3 + 2],
        );
      }

      selected.push(mapped);
    }

    void cy;
  }

  return {
    indices: Uint32Array.from(selected),
    loops: [],
    positions: Float32Array.from(remapped),
  };
}

export function mugHandleCoversWallPoint(theta: number, y: number): boolean {
  // Approximate the two Blender root footprints for tests that assert the
  // revolved wall no longer carries a skin under the strap.
  let wrapped = theta;

  while (wrapped <= -Math.PI) {
    wrapped += Math.PI * 2;
  }

  while (wrapped > Math.PI) {
    wrapped -= Math.PI * 2;
  }

  const lower =
    Math.abs(wrapped) < 0.23 && y > 0.13 && y < 0.36;
  const upper =
    Math.abs(wrapped) < 0.24 && y > 0.51 && y < 0.71;

  return lower || upper;
}

export type MugHandleShardSink = {
  glazeNormals: number[];
  glazePositions: number[];
  positionSampleCount: number;
  positionSumX: number;
  positionSumY: number;
  positionSumZ: number;
};

// The mug body breaks like the other lathes: revolved skins cut along smooth
// crack curves and retreated to open the gold channel. The Blender shell only
// supplies what a lathe cannot: the strap and the fillets where it grows out
// of the wall. Cracks are kept out of a zone around the handle (one shard), and
// inside a grid-aligned patch well within that zone the shell replaces the
// outer lathe skin. Patch bounds are lathe grid lines, so the lathe cells that
// stop at the patch edge and the clipped shell meet on the same curve.
export type MugHandlePatch = {
  // Outer meridian arc length at sLow / sHigh. The keep-out is measured along
  // the profile, not in height: the base is a flat disc at y ~ 0, so a height
  // distance would reach under the foot to the base centre.
  arcHigh: number;
  arcLow: number;
  sHigh: number;
  sLow: number;
  thetaHalf: number;
  yHigh: number;
  yLow: number;
  // The upper root's zone runs on up through the rim (see keepOutRimReach).
  reachesRim: boolean;
};

// One patch per handle root. Shell fillet (1.5-15 mm proud of the lathe)
// measured from the bake: lower root y 0.16-0.33 out to |theta| 0.18, upper
// root y 0.52-0.72 out to |theta| 0.26. Each patch adds the blend band on
// every side. Between the roots (y 0.33-0.52) the shell IS the lathe wall and
// the strap stands clear of it, so that window stays ordinary lathe skin and
// cracks can run through the hole: the handle then leaves with two chunks of
// wall joined by the strap, the way a mug handle usually breaks off.
export const mugHandleRoots: readonly {
  reachesRim: boolean;
  thetaHalf: number;
  y: readonly [number, number];
}[] = [
  { reachesRim: false, thetaHalf: 0.27, y: [0.125, 0.365] },
  { reachesRim: true, thetaHalf: 0.34, y: [0.485, 0.77] },
];
// Clear ground between a patch and any crack: the edge retreat eases a few
// grid rings into a shard. The patch edge is already blended onto the lathe,
// so the gold bead may sit over it.
const keepOutMargin = 0.025;
const keepOutWobble = 0.005;
// Extra corner radius; at most margin / (sqrt 2 - 1) keeps the patch corner
// inside (0.04 leaves it 0.008 clear).
const keepOutRounding = 0.04;
// The zone runs on up through the rim, so the handle piece's outline meets the
// lip head-on: an outline slanting a few millimetres under a sharp profile
// corner pinches the crack gap shut. (Running it over the foot as well fans it
// into a wedge across the base, so the foot side fades the pull instead; see
// keepOutPull in fracture.ts.)
const keepOutRimReach = 0.2;
// Shell vertices this far proud of the outer lathe are strap, kept whole.
const strapStandoff = 0.015;
// Width over which the clipped shell settles onto the lathe at the patch edge.
const blendBand = 0.035;

function wrapAngle(theta: number): number {
  return theta - 2 * Math.PI * Math.round(theta / (2 * Math.PI));
}

// Signed distance (world, negative inside) to the patch inflated by the
// margin: a rounded rectangle in (arc length around the wall, arc length along
// the meridian), with a low wobble so the crack outlining it does not read as
// drawn.
export function mugHandleKeepOutDistance(
  patch: MugHandlePatch,
  theta: number,
  radius: number,
  arc: number,
): number {
  const wrapped = wrapAngle(theta);
  const y = arc;
  const high = patch.arcHigh + (patch.reachesRim ? keepOutRimReach : 0);
  const low = patch.arcLow;
  const halfY = (high - low) / 2;
  // Core shrunk by the corner rounding and grown back by it below: same
  // straight sides, round corners (radius margin + rounding) that still hold
  // the patch corner, so the outline has no tight bend for a crack to pinch.
  const qx = Math.abs(wrapped) * radius - (patch.thetaHalf * radius - keepOutRounding);
  const qy = Math.abs(arc - (high + low) / 2) - (halfY - keepOutRounding);
  const outside = Math.hypot(Math.max(qx, 0), Math.max(qy, 0));
  const inside = Math.min(Math.max(qx, qy), 0);
  const wobble =
    keepOutWobble *
    (0.6 * Math.sin(wrapped * 5 + y * 7 + 0.7) +
      0.4 * Math.sin(wrapped * 11 - y * 13 + 2.1));

  return outside + inside - keepOutMargin - keepOutRounding + wobble;
}

type ProfileTable = { r: Float64Array; s: Float64Array; y: Float64Array };

const profileSteps = 2048;

function profileTable(sample: (s: number) => { x: number; y: number }): ProfileTable {
  const r = new Float64Array(profileSteps + 1);
  const s = new Float64Array(profileSteps + 1);
  const y = new Float64Array(profileSteps + 1);

  for (let step = 0; step <= profileSteps; step += 1) {
    const point = sample(step / profileSteps);

    r[step] = point.x;
    s[step] = step / profileSteps;
    y[step] = point.y;
  }

  return { r, s, y };
}

// Signed distance from (radius, y) to a revolved profile, positive outward
// (away from the axis side the profile faces), plus the nearest s.
function profileDistance(table: ProfileTable, radius: number, y: number): number {
  let best = Number.POSITIVE_INFINITY;
  let bestIndex = 0;

  for (let step = 0; step <= profileSteps; step += 4) {
    const d = (table.r[step] - radius) ** 2 + (table.y[step] - y) ** 2;

    if (d < best) {
      best = d;
      bestIndex = step;
    }
  }

  const low = Math.max(0, bestIndex - 4);
  const high = Math.min(profileSteps, bestIndex + 4);

  for (let step = low; step <= high; step += 1) {
    const d = (table.r[step] - radius) ** 2 + (table.y[step] - y) ** 2;

    if (d < best) {
      best = d;
      bestIndex = step;
    }
  }

  return Math.sqrt(best) * (radius >= table.r[bestIndex] ? 1 : -1);
}

type PatchVertex = { n: [number, number, number]; p: [number, number, number] };

function clipPolygon(
  polygon: PatchVertex[],
  side: (p: [number, number, number]) => number,
): PatchVertex[] {
  const out: PatchVertex[] = [];

  for (let index = 0; index < polygon.length; index += 1) {
    const current = polygon[index];
    const next = polygon[(index + 1) % polygon.length];
    const a = side(current.p);
    const b = side(next.p);

    if (a >= 0) {
      out.push(current);
    }

    if ((a >= 0) !== (b >= 0)) {
      const t = a / (a - b);
      const lerp = (u: number[], v: number[]): [number, number, number] => [
        u[0] + (v[0] - u[0]) * t,
        u[1] + (v[1] - u[1]) * t,
        u[2] + (v[2] - u[2]) * t,
      ];

      out.push({ n: lerp(current.n, next.n), p: lerp(current.p, next.p) });
    }
  }

  return out;
}

let cachedPatch: { key: string; triangles: SurfaceSample[] } | null = null;

// Shell triangles for the handle patches: the strap whole, the outer wall and
// fillet clipped to each root's patch and blended onto the lathe at its edge,
// the interior dropped (the inner lathe skin covers it).
export function mugHandlePatchTriangles(
  surfaces: VesselSurfaces,
  patches: readonly MugHandlePatch[],
): SurfaceSample[] {
  const key = patches.map((patch) => `${patch.thetaHalf}|${patch.sLow}|${patch.sHigh}`).join(";");

  if (cachedPatch?.key === key) {
    return cachedPatch.triangles;
  }

  const outer = profileTable((s) => surfaces.outerPoint(0, s));
  const inner = profileTable((s) => surfaces.innerPoint(0, s));
  const positions = bake.positions;
  const vertexCount = positions.length / 3;
  const standoff = new Float64Array(vertexCount);
  const interior = new Uint8Array(vertexCount);

  for (let vertex = 0; vertex < vertexCount; vertex += 1) {
    const x = positions[vertex * 3];
    const y = positions[vertex * 3 + 1];
    const z = positions[vertex * 3 + 2];
    const radius = Math.hypot(x, z);
    const toOuter = profileDistance(outer, radius, y);
    const toInner = Math.abs(profileDistance(inner, radius, y));

    standoff[vertex] = toOuter;
    interior[vertex] = toInner < Math.abs(toOuter) ? 1 : 0;
  }

  // Outer profile inverted over a patch's height (the wall rises
  // monotonically there), so a patch-edge vertex settles onto the lathe at its
  // own height and lands exactly on the clip line the lathe cells end on.
  const sAtY = (patch: MugHandlePatch, y: number): number => {
    let low = patch.sLow;
    let high = patch.sHigh;

    for (let step = 0; step < 40; step += 1) {
      const mid = (low + high) / 2;

      if (surfaces.outerPoint(0, mid).y < y) {
        low = mid;
      } else {
        high = mid;
      }
    }

    return (low + high) / 2;
  };
  const settle = (patch: MugHandlePatch, vertex: PatchVertex): SurfaceSample => {
    const [x, y, z] = vertex.p;
    const theta = Math.atan2(z, x);
    const lathe = surfaces.outerAt(
      theta,
      sAtY(patch, Math.min(patch.yHigh, Math.max(patch.yLow, y))),
    );
    const radius = Math.hypot(lathe.x, lathe.z);
    const edge = Math.min(
      (patch.thetaHalf - Math.abs(theta)) * radius,
      y - patch.yLow,
      patch.yHigh - y,
    );
    const t = Math.min(1, Math.max(0, edge / blendBand));
    const w = t * t * (3 - 2 * t);
    let nx = lathe.nx + (vertex.n[0] - lathe.nx) * w;
    let ny = lathe.ny + (vertex.n[1] - lathe.ny) * w;
    let nz = lathe.nz + (vertex.n[2] - lathe.nz) * w;
    const length = Math.hypot(nx, ny, nz) || 1;

    nx /= length;
    ny /= length;
    nz /= length;

    return {
      nx,
      ny,
      nz,
      x: lathe.x + (x - lathe.x) * w,
      y: lathe.y + (y - lathe.y) * w,
      z: lathe.z + (z - lathe.z) * w,
    };
  };
  const { normals: soupNormals } = mugShellSoup();
  const indices = bake.indices;
  const triangles: SurfaceSample[] = [];

  for (let corner = 0; corner < indices.length; corner += 3) {
    const ids = [indices[corner], indices[corner + 1], indices[corner + 2]];
    const polygon: PatchVertex[] = ids.map((id, k) => ({
      n: [
        soupNormals[(corner + k) * 3],
        soupNormals[(corner + k) * 3 + 1],
        soupNormals[(corner + k) * 3 + 2],
      ],
      p: [positions[id * 3], positions[id * 3 + 1], positions[id * 3 + 2]],
    }));

    // Interior first: the shell's inner floor sits ~0.05 above the outer base,
    // so its standoff alone would read as strap.
    if (ids.every((id) => interior[id] === 1)) {
      continue;
    }

    if (ids.every((id) => standoff[id] > strapStandoff)) {
      for (const vertex of polygon) {
        triangles.push({
          nx: vertex.n[0],
          ny: vertex.n[1],
          nz: vertex.n[2],
          x: vertex.p[0],
          y: vertex.p[1],
          z: vertex.p[2],
        });
      }

      continue;
    }

    // Front half only (the handle sits on +X), then each patch's four sides.
    const front = clipPolygon(polygon, (p) => p[0]);

    for (const patch of patches) {
      const cosHalf = Math.cos(patch.thetaHalf);
      const sinHalf = Math.sin(patch.thetaHalf);
      let clipped = front;

      clipped = clipPolygon(clipped, (p) => p[0] * sinHalf - p[2] * cosHalf);
      clipped = clipPolygon(clipped, (p) => p[0] * sinHalf + p[2] * cosHalf);
      clipped = clipPolygon(clipped, (p) => p[1] - patch.yLow);
      clipped = clipPolygon(clipped, (p) => patch.yHigh - p[1]);

      if (clipped.length < 3) {
        continue;
      }

      const settled = clipped.map((vertex) => settle(patch, vertex));

      for (let index = 1; index < settled.length - 1; index += 1) {
        triangles.push(settled[0], settled[index], settled[index + 1]);
      }
    }
  }

  cachedPatch = { key, triangles };

  return triangles;
}

export function tessellateMugHandle(_surfaces?: VesselSurfaces): THREE.BufferGeometry {
  const cage = mugHandleCage();
  const indexed = new THREE.BufferGeometry();

  indexed.setAttribute("position", new THREE.BufferAttribute(cage.positions, 3));
  indexed.setIndex(new THREE.BufferAttribute(cage.indices, 1));
  indexed.computeVertexNormals();

  const indexedNormals = indexed.getAttribute("normal");
  const count = cage.indices.length;
  const positions = new Float32Array(count * 3);
  const normals = new Float32Array(count * 3);

  for (let corner = 0; corner < count; corner += 1) {
    const vertex = cage.indices[corner];
    const source = vertex * 3;
    const target = corner * 3;

    positions[target] = cage.positions[source];
    positions[target + 1] = cage.positions[source + 1];
    positions[target + 2] = cage.positions[source + 2];
    normals[target] = indexedNormals.getX(vertex);
    normals[target + 1] = indexedNormals.getY(vertex);
    normals[target + 2] = indexedNormals.getZ(vertex);
  }

  indexed.dispose();

  const geometry = new THREE.BufferGeometry();

  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();

  return geometry;
}

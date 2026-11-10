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

// Replace the lathe glaze with the Blender mug shell so body and handle share
// one continuous mesh, material, and normal field.
export function appendMugShellGlaze(
  surfaces: VesselSurfaces,
  ownerAt: (theta: number, s: number) => number,
  builderFor: (cellId: number) => MugHandleShardSink,
  pushTriangle: (
    positions: number[],
    normals: number[],
    a: SurfaceSample,
    b: SurfaceSample,
    c: SurfaceSample,
  ) => void,
): void {
  const soup = mugShellSoup();
  const { positions, normals } = soup;
  const height = Math.max(1e-6, surfaces.metrics.height);

  for (let corner = 0; corner < positions.length; corner += 9) {
    const a: SurfaceSample = {
      nx: normals[corner],
      ny: normals[corner + 1],
      nz: normals[corner + 2],
      x: positions[corner],
      y: positions[corner + 1],
      z: positions[corner + 2],
    };
    const b: SurfaceSample = {
      nx: normals[corner + 3],
      ny: normals[corner + 4],
      nz: normals[corner + 5],
      x: positions[corner + 3],
      y: positions[corner + 4],
      z: positions[corner + 5],
    };
    const c: SurfaceSample = {
      nx: normals[corner + 6],
      ny: normals[corner + 7],
      nz: normals[corner + 8],
      x: positions[corner + 6],
      y: positions[corner + 7],
      z: positions[corner + 8],
    };
    const cx = (a.x + b.x + c.x) / 3;
    const cy = (a.y + b.y + c.y) / 3;
    const cz = (a.z + b.z + c.z) / 3;
    const theta = Math.atan2(cz, cx);
    const s = Math.min(1, Math.max(0, cy / height));
    const owner = ownerAt(theta, s);
    const builder = builderFor(owner);

    pushTriangle(builder.glazePositions, builder.glazeNormals, a, b, c);
    builder.positionSumX += cx;
    builder.positionSumY += cy;
    builder.positionSumZ += cz;
    builder.positionSampleCount += 1;
  }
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

import * as THREE from "three";

import { glazeIslandAttribute, glazeStripUvAttribute } from "./glaze-island-shader";
import type { HandleSurfaces } from "./vessel-profile";

export function tessellateHandleGeometry(handle: HandleSurfaces): THREE.BufferGeometry {
  const uSegments = 28;
  const vSegments = 14;
  const glazeCount = uSegments * vSegments * 6;
  const positions = new Float32Array(glazeCount * 2 * 3);
  const normals = new Float32Array(positions.length);
  const uvs = new Float32Array((positions.length / 3) * 2);
  const island = new Float32Array(positions.length / 3);
  let write = 0;
  let uvWrite = 0;
  let islandWrite = 0;

  const push = (
    a: ReturnType<HandleSurfaces["outerAt"]>,
    b: ReturnType<HandleSurfaces["outerAt"]>,
    c: ReturnType<HandleSurfaces["outerAt"]>,
  ): void => {
    positions[write] = a.x;
    positions[write + 1] = a.y;
    positions[write + 2] = a.z;
    normals[write] = a.nx;
    normals[write + 1] = a.ny;
    normals[write + 2] = a.nz;
    write += 3;
    positions[write] = b.x;
    positions[write + 1] = b.y;
    positions[write + 2] = b.z;
    normals[write] = b.nx;
    normals[write + 1] = b.ny;
    normals[write + 2] = b.nz;
    write += 3;
    positions[write] = c.x;
    positions[write + 1] = c.y;
    positions[write + 2] = c.z;
    normals[write] = c.nx;
    normals[write + 1] = c.ny;
    normals[write + 2] = c.nz;
    write += 3;

    for (const point of [a, b, c]) {
      const theta = Math.atan2(point.z, point.x);
      uvs[uvWrite] = theta / (Math.PI * 2);
      uvs[uvWrite + 1] = point.y;
      uvWrite += 2;
      island[islandWrite] = 1;
      islandWrite += 1;
    }
  };

  for (let u = 0; u < uSegments; u += 1) {
    const u0 = u / uSegments;
    const u1 = (u + 1) / uSegments;

    for (let v = 0; v < vSegments; v += 1) {
      const v0 = (v / vSegments) * Math.PI * 2;
      const v1 = ((v + 1) / vSegments) * Math.PI * 2;
      const outer00 = handle.outerAt(u0, v0);
      const outer10 = handle.outerAt(u1, v0);
      const outer01 = handle.outerAt(u0, v1);
      const outer11 = handle.outerAt(u1, v1);
      const inner00 = handle.innerAt(u0, v0);
      const inner10 = handle.innerAt(u1, v0);
      const inner01 = handle.innerAt(u0, v1);
      const inner11 = handle.innerAt(u1, v1);

      push(outer00, outer10, outer11);
      push(outer00, outer11, outer01);
      push(inner00, inner11, inner10);
      push(inner00, inner01, inner11);
    }
  }

  const geometry = new THREE.BufferGeometry();

  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
  geometry.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  geometry.setAttribute("uv1", new THREE.BufferAttribute(uvs, 2));
  geometry.setAttribute(glazeStripUvAttribute, new THREE.BufferAttribute(uvs, 2));
  geometry.setAttribute(glazeIslandAttribute, new THREE.BufferAttribute(island, 1));
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();

  return geometry;
}

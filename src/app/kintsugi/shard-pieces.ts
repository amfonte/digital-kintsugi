import * as THREE from "three";

// A fracture shard is one cell of the crack network, but a cell is not always
// one solid piece. The crack bands are cut out of the wall, and where cracks
// zig-zag or meet a rim they can cut a cell into parts that do not touch: a
// shoulder crescent plus a sliver of lip, or a crumb beside a big piece. Drawn
// as one mesh and dropped as one rigid body, those parts fall locked together,
// and the small one hangs in mid-air beside its partner. Measured over 20
// random breaks, 17 of 143 vase shards were like this (some as two halves of
// equal size), and 21 of 144 mug shards. So each separate solid becomes its own
// mesh, and the fall gives each one its own body.
//
// A solid part has both faces (glaze and bisque). A part with only one kind is
// not a loose piece: glaze-only patches are skins not welded to their piece
// (the foot caps on the bowl and mug), and bisque-only ones are specks of crack
// wall (about 0.005 across on the plate rim) with no volume, which the physics
// gives no mass and so leaves hanging in the air. Both stay with the nearest
// solid part instead of falling on their own.

// Vertices closer than this are the same vertex. Counts did not change between
// 1e-4 and 2e-3, so the result does not depend on the exact value.
const weldTolerance = 1e-4;
// Points of a candidate piece checked when attaching a glaze-only patch.
const attachSampleLimit = 2000;

type Island = { glaze: number[]; bisque: number[] };

// Split a shard geometry (non-indexed triangles: glazeVertexCount glaze
// vertices, then bisque) into one geometry per solid piece. A shard that is
// already one piece comes back as the same geometry, untouched.
export function splitShardPieces(
  geometry: THREE.BufferGeometry,
  glazeVertexCount: number,
): THREE.BufferGeometry[] {
  const positions = geometry.getAttribute("position").array as ArrayLike<number>;
  const triangleCount = Math.floor(positions.length / 9);
  const glazeTriangles = Math.floor(glazeVertexCount / 3);
  const parent = new Int32Array(triangleCount);

  for (let t = 0; t < triangleCount; t += 1) {
    parent[t] = t;
  }

  const find = (t: number): number => {
    let root = t;

    while (parent[root] !== root) {
      root = parent[root];
    }

    while (parent[t] !== root) {
      const next = parent[t];

      parent[t] = root;
      t = next;
    }

    return root;
  };
  const owner = new Map<string, number>();

  for (let t = 0; t < triangleCount; t += 1) {
    for (let v = 0; v < 3; v += 1) {
      const o = t * 9 + v * 3;
      const key = `${Math.round(positions[o] / weldTolerance)},${Math.round(
        positions[o + 1] / weldTolerance,
      )},${Math.round(positions[o + 2] / weldTolerance)}`;
      const previous = owner.get(key);

      if (previous === undefined) {
        owner.set(key, t);
      } else {
        parent[find(t)] = find(previous);
      }
    }
  }

  const byRoot = new Map<number, Island>();

  for (let t = 0; t < triangleCount; t += 1) {
    const root = find(t);
    let island = byRoot.get(root);

    if (!island) {
      island = { bisque: [], glaze: [] };
      byRoot.set(root, island);
    }

    (t < glazeTriangles ? island.glaze : island.bisque).push(t);
  }

  if (byRoot.size < 2) {
    return [geometry];
  }

  const isSolid = (island: Island) => island.glaze.length > 0 && island.bisque.length > 0;
  const solids = [...byRoot.values()].filter(isSolid);

  if (solids.length < 2) {
    return [geometry];
  }

  for (const patch of byRoot.values()) {
    if (!isSolid(patch)) {
      const home = nearestSolid(positions, patch.glaze[0] ?? patch.bisque[0], solids);

      home.glaze.push(...patch.glaze);
      home.bisque.push(...patch.bisque);
    }
  }

  const pieces = solids.map((island) => buildPiece(geometry, island));

  geometry.dispose();

  return pieces;
}

function nearestSolid(positions: ArrayLike<number>, triangle: number, solids: Island[]): Island {
  const px = positions[triangle * 9];
  const py = positions[triangle * 9 + 1];
  const pz = positions[triangle * 9 + 2];
  let best = solids[0];
  let bestDistance = Number.POSITIVE_INFINITY;

  for (const island of solids) {
    const triangles = [...island.glaze, ...island.bisque];
    const stride = Math.max(1, Math.ceil(triangles.length / attachSampleLimit));

    for (let i = 0; i < triangles.length; i += stride) {
      const o = triangles[i] * 9;
      const d = (positions[o] - px) ** 2 + (positions[o + 1] - py) ** 2 + (positions[o + 2] - pz) ** 2;

      if (d < bestDistance) {
        bestDistance = d;
        best = island;
      }
    }
  }

  return best;
}

// Every attribute of the source, copied triangle by triangle: glaze first, then
// bisque, with the same two material groups the whole shard had.
function buildPiece(source: THREE.BufferGeometry, island: Island): THREE.BufferGeometry {
  const triangles = [...island.glaze.sort((a, b) => a - b), ...island.bisque.sort((a, b) => a - b)];
  const piece = new THREE.BufferGeometry();

  for (const [name, attribute] of Object.entries(source.attributes)) {
    const from = attribute.array as THREE.TypedArray;
    const size = attribute.itemSize;
    const stride = size * 3;
    const Typed = from.constructor as new (length: number) => THREE.TypedArray;
    const to = new Typed(triangles.length * stride);

    triangles.forEach((t, i) => {
      to.set(from.subarray(t * stride, (t + 1) * stride), i * stride);
    });
    piece.setAttribute(name, new THREE.BufferAttribute(to, size, attribute.normalized));
  }

  piece.addGroup(0, island.glaze.length * 3, 0);
  piece.addGroup(island.glaze.length * 3, island.bisque.length * 3, 1);
  piece.computeBoundingBox();
  piece.computeBoundingSphere();

  return piece;
}

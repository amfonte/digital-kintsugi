// Geometry measurements of a shard used by the rigid-body fall (shard-physics.ts):
// the collision patches it is built from, and the shape facts the propped-up
// check needs. Pure functions over body-space vertex arrays.

// Points sampled per shard to find its lowest point cheaply.
const supportSampleLimit = 320;

// A shard is a thin, curved shell, and one convex hull of it would fill its
// concave side: a bowl's base would wear an invisible lid that other pieces sit
// on. So each shard is split into small surface patches on a 3D grid, and each
// patch gets its own hull. A patch is small enough to be nearly flat, so the
// compound hugs the real surface; whole triangles are kept per patch, so
// neighbours overlap slightly and leave no gaps.
export function buildPatchHulls(positions: Float32Array, cellSize: number): Float32Array[] {
  const cells = new Map<string, number[]>();

  for (let t = 0; t + 8 < positions.length; t += 9) {
    const cx = (positions[t] + positions[t + 3] + positions[t + 6]) / 3;
    const cy = (positions[t + 1] + positions[t + 4] + positions[t + 7]) / 3;
    const cz = (positions[t + 2] + positions[t + 5] + positions[t + 8]) / 3;
    const key = `${Math.floor(cx / cellSize)},${Math.floor(cy / cellSize)},${Math.floor(cz / cellSize)}`;
    let list = cells.get(key);

    if (!list) {
      list = [];
      cells.set(key, list);
    }

    for (let k = 0; k < 9; k += 1) {
      list.push(positions[t + k]);
    }
  }

  return [...cells.values()].map((list) => new Float32Array(list));
}

// Unit eigenvector of the smallest eigenvalue of a symmetric 3x3 matrix (Jacobi
// rotations): the direction a point cloud is thinnest in.
function thinnestAxis(m: number[][]): [number, number, number] {
  const a = m.map((row) => [...row]);
  const v = [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ];

  for (let sweep = 0; sweep < 24; sweep += 1) {
    for (const [p, q] of [
      [0, 1],
      [0, 2],
      [1, 2],
    ] as const) {
      if (Math.abs(a[p][q]) < 1e-12) {
        continue;
      }

      const theta = (a[q][q] - a[p][p]) / (2 * a[p][q]);
      const t = Math.sign(theta || 1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
      const c = 1 / Math.sqrt(t * t + 1);
      const sn = t * c;

      for (let k = 0; k < 3; k += 1) {
        const akp = a[k][p];
        const akq = a[k][q];

        a[k][p] = c * akp - sn * akq;
        a[k][q] = sn * akp + c * akq;
      }

      for (let k = 0; k < 3; k += 1) {
        const apk = a[p][k];
        const aqk = a[q][k];

        a[p][k] = c * apk - sn * aqk;
        a[q][k] = sn * apk + c * aqk;
      }

      for (let k = 0; k < 3; k += 1) {
        const vkp = v[k][p];
        const vkq = v[k][q];

        v[k][p] = c * vkp - sn * vkq;
        v[k][q] = sn * vkp + c * vkq;
      }
    }
  }

  let smallest = 0;

  for (let i = 1; i < 3; i += 1) {
    if (a[i][i] < a[smallest][smallest]) {
      smallest = i;
    }
  }

  return [v[0][smallest], v[1][smallest], v[2][smallest]];
}

// A decimated point sample of the shard (to find its lowest point cheaply), its
// thinnest direction, and how thick it is along that direction -- all in body
// space.
export type ShardShape = {
  samples: Float32Array;
  thinAxis: [number, number, number];
  thickness: number;
};

export function measureShardShape(positions: Float32Array): ShardShape {
  const count = Math.floor(positions.length / 3);
  const stride = Math.max(1, Math.ceil(count / supportSampleLimit));
  const sampled: number[] = [];
  let mx = 0;
  let my = 0;
  let mz = 0;

  for (let i = 0; i < count; i += stride) {
    sampled.push(positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]);
    mx += positions[i * 3];
    my += positions[i * 3 + 1];
    mz += positions[i * 3 + 2];
  }

  const n = Math.max(1, sampled.length / 3);

  mx /= n;
  my /= n;
  mz /= n;

  const cov = [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
  ];

  for (let i = 0; i < sampled.length; i += 3) {
    const d = [sampled[i] - mx, sampled[i + 1] - my, sampled[i + 2] - mz];

    for (let r = 0; r < 3; r += 1) {
      for (let c = 0; c < 3; c += 1) {
        cov[r][c] += d[r] * d[c];
      }
    }
  }

  const thinAxis = thinnestAxis(cov);
  let lo = Number.POSITIVE_INFINITY;
  let hi = Number.NEGATIVE_INFINITY;

  for (let i = 0; i < sampled.length; i += 3) {
    const along =
      sampled[i] * thinAxis[0] + sampled[i + 1] * thinAxis[1] + sampled[i + 2] * thinAxis[2];

    lo = Math.min(lo, along);
    hi = Math.max(hi, along);
  }

  return { samples: new Float32Array(sampled), thinAxis, thickness: Math.max(1e-4, hi - lo) };
}

export function rotateByQuaternion(
  q: { w: number; x: number; y: number; z: number },
  x: number,
  y: number,
  z: number,
): [number, number, number] {
  // v' = v + 2w(q x v) + 2(q x (q x v))
  const tx = 2 * (q.y * z - q.z * y);
  const ty = 2 * (q.z * x - q.x * z);
  const tz = 2 * (q.x * y - q.y * x);

  return [
    x + q.w * tx + (q.y * tz - q.z * ty),
    y + q.w * ty + (q.z * tx - q.x * tz),
    z + q.w * tz + (q.x * ty - q.y * tx),
  ];
}

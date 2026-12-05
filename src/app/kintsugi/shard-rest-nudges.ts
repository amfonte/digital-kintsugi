import { rotateByQuaternion, type ShardShape } from "./shard-shape";

// Nudges for pieces the rigid-body fall (shard-physics.ts) would otherwise leave
// in a rest pose a real break almost never ends in: standing on an edge, or
// resting on top of another piece. The simulation decides when to ask (quiet
// pieces, cooldowns, how many times); these functions decide whether the piece
// is in such a pose and give it the push that ends it.
type RapierBody = InstanceType<typeof import("@dimforge/rapier3d-compat")["RigidBody"]>;

// Propped-up check. A thin curved piece can come to rest standing on an edge --
// an arc of the vase shoulder standing like an arch, a wall piece on its rim.
// Those poses are marginally stable, so a real piece is almost always knocked
// over, but the solver happily holds them. A quiet piece whose centre of mass
// sits this many times its own thickness above its lowest point is standing,
// and gets a small tip over its thin side (the way a standing card falls along
// its face normal). Lying pieces, and deep ones like the bowl's base, are never
// above this, so their real rest poses are left alone.
const proppedHeightFactor = 1.3;
const proppedTipRadPerSecond = 2.4;

// Stacked pieces (tall vessels only: vase, mug). A tall vessel breaks into upper
// pieces sitting on lower ones, and a crack that zig-zags or climbs cradles the
// upper piece so it never slides off: the user saw a mug rim and a vase shoulder
// ring stay where they were, floating on a hairline gap. A real strike shakes
// those apart, so a piece that is not falling while its lowest point is still
// this far above the floor (a fraction of the vessel's size) is resting on
// another shard, and gets knocked outward off it, with a small lift to unhook
// the crack and a tumble outward. The simulation asks from the first window so
// the knock reads as part of the break, not a late correction, and only a few
// times per piece: a piece that has fallen inside the mug may never get out,
// which is fine. Measured headless over 40 random one- and two-strike breaks
// (real fracture, the same simulation): breaks that left a piece stacked went
// 20 -> 1 on the vase and 7 -> 2 on the mug; bowl and plate are untouched.
const stackedHeightFraction = 0.06;
const stackedMaxTravelFraction = 0.02;
const stackedPushSpeed = 0.35;
const stackedLiftSpeed = 0.22;
const stackedTipRadPerSecond = 2.6;
export const stackedMaxKnocks = 4;
export const stackedUntilSeconds = 2.2;
// Glaze on glaze is slicker than glaze on the floor. Tall vessels give their
// shards this friction against each other (the floor keeps its own, by taking
// the larger of the two), so an upper piece slides off the one below.
export const stackedShardFriction = 0.3;

// Tip a piece standing on an edge over its thin side. Returns whether it did.
export function tipIfPropped(body: RapierBody, shape: ShardShape): boolean {
  const r = body.rotation();
  const t = body.translation();
  const com = body.worldCom();
  // Lowest point, and the middle of the points near it: roughly what the
  // piece is standing on.
  let minY = Number.POSITIVE_INFINITY;
  const world: number[] = [];

  for (let i = 0; i < shape.samples.length; i += 3) {
    const [x, y, z] = rotateByQuaternion(
      r,
      shape.samples[i],
      shape.samples[i + 1],
      shape.samples[i + 2],
    );

    world.push(x + t.x, y + t.y, z + t.z);
    minY = Math.min(minY, y + t.y);
  }

  if (com.y - minY <= proppedHeightFactor * shape.thickness) {
    return false;
  }

  const band = shape.thickness * 0.25;
  let sx = 0;
  let sz = 0;
  let sn = 0;

  for (let i = 0; i < world.length; i += 3) {
    if (world[i + 1] <= minY + band) {
      sx += world[i];
      sz += world[i + 2];
      sn += 1;
    }
  }

  const [nx, , nz] = rotateByQuaternion(r, ...shape.thinAxis);
  const horizontal = Math.hypot(nx, nz);

  if (horizontal < 0.2) {
    return false;
  }

  // Fall across the thin side, toward whichever way the weight already leans.
  let fx = nx / horizontal;
  let fz = nz / horizontal;
  const leanX = sn > 0 ? com.x - sx / sn : 0;
  const leanZ = sn > 0 ? com.z - sz / sn : 0;

  if (leanX * fx + leanZ * fz < 0) {
    fx = -fx;
    fz = -fz;
  }

  addTumble(body, fx, fz, proppedTipRadPerSecond);

  return true;
}

// Knock a piece off the piece it is resting on, if it is stuck up there.
// `travel` is how far it moved over the last rest window. Returns whether it did.
export function knockIfStacked(
  body: RapierBody,
  shape: ShardShape,
  index: number,
  vesselSize: number,
  travel: number,
): boolean {
  if (
    travel > stackedMaxTravelFraction * vesselSize ||
    lowestPoint(body, shape) <= stackedHeightFraction * vesselSize
  ) {
    return false;
  }

  // Outward from the vessel's axis: off whatever it is sitting on. A ring or cap
  // centred on the axis has no outward side, so it gets a fixed per-piece one.
  const com = body.worldCom();
  const angle =
    Math.hypot(com.x, com.z) < 0.05 * vesselSize ? index * 2.39996 : Math.atan2(com.z, com.x);
  const ox = Math.cos(angle);
  const oz = Math.sin(angle);
  const v = body.linvel();
  const push = stackedPushSpeed * vesselSize;

  body.setLinvel(
    {
      x: v.x + ox * push,
      y: Math.max(v.y, 0) + stackedLiftSpeed * vesselSize,
      z: v.z + oz * push,
    },
    true,
  );
  addTumble(body, ox, oz, stackedTipRadPerSecond);

  return true;
}

function lowestPoint(body: RapierBody, shape: ShardShape): number {
  const r = body.rotation();
  let minY = Number.POSITIVE_INFINITY;

  for (let i = 0; i < shape.samples.length; i += 3) {
    const [, y] = rotateByQuaternion(
      r,
      shape.samples[i],
      shape.samples[i + 1],
      shape.samples[i + 2],
    );

    minY = Math.min(minY, y);
  }

  return minY + body.translation().y;
}

// Spin about (up x f), which carries the top of the piece toward f.
function addTumble(body: RapierBody, fx: number, fz: number, radPerSecond: number): void {
  const w = body.angvel();

  body.setAngvel({ x: w.x + fz * radPerSecond, y: w.y, z: w.z - fx * radPerSecond }, true);
}

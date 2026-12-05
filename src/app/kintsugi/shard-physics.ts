import type * as THREE from "three";

import {
  buildPatchHulls,
  measureShardShape,
  rotateByQuaternion,
  type ShardShape,
} from "./shard-shape";

// Rigid-body fall for a struck vessel. The shards drop onto the floor plane the
// vessel stands on (world y = 0), knock into each other, and come to rest the way
// real pieces would: Rapier solves contacts, friction, and toppling, so a piece
// only stays on an edge when that edge is genuinely a stable rest.
//
// Rapier ships as WASM inside the JS (the -compat build), so it is loaded lazily
// on first use and stays out of the main bundle until the scene asks for it.
type Rapier = typeof import("@dimforge/rapier3d-compat");
type RapierBody = InstanceType<Rapier["RigidBody"]>;
type RapierCollider = InstanceType<Rapier["Collider"]>;

let rapier: Rapier | null = null;
let rapierLoading: Promise<Rapier> | null = null;

export function loadShardPhysics(): Promise<Rapier> {
  if (rapier) {
    return Promise.resolve(rapier);
  }

  if (!rapierLoading) {
    rapierLoading = import("@dimforge/rapier3d-compat").then(async (api) => {
      await api.init();
      rapier = api;

      return api;
    });
  }

  return rapierLoading;
}

export function isShardPhysicsReady(): boolean {
  return rapier !== null;
}

export type ShardBodyInput = {
  // Shard vertices (non-indexed triangle soup), already in BODY space: centred
  // on the body origin and in the body's orientation.
  bodyPositions: Float32Array;
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
  linearVelocity: THREE.Vector3;
  angularVelocity: THREE.Vector3;
};

// Upward launch every shard got from a low vessel's hop (see shardHopSpeed).
// The simulation needs it to let the hop through its rising-speed cap and to
// start its landing clocks only once the pieces come back down.
export type ShardFallOptions = {
  hopSpeed?: number;
};

export type ShardBodyPose = {
  position: { x: number; y: number; z: number };
  quaternion: { w: number; x: number; y: number; z: number };
};

// One world unit is simulated as one metre. The bowl is ~2 units across, so it
// reads as a large vessel falling a little slower than a teacup would; a touch
// more gravity than Earth's keeps the fall from feeling floaty.
const gravityY = -11;

// Launch speed that carries a piece up by `height` before gravity turns it.
export function shardHopSpeed(height: number): number {
  return height > 0 ? Math.sqrt(2 * -gravityY * height) : 0;
}
const fixedStepSeconds = 1 / 60;
const maxStepsPerTick = 10;
const friction = 0.75;
// Fired clay barely bounces.
const restitution = 0.05;
// Patch hulls are rounded by this fraction of the patch size. A sharp hull of a
// near-flat patch gives contact normals that flip between steps, which pumps
// energy into resting pieces and leaves them rocking; a rounded one has smooth
// normals. At the bowl this is ~0.01 units, invisible against a 2-unit vessel.
const hullRoundingFraction = 0.04;
// Damping starts light, so the fall and the first tumble stay lively, then
// firms up once the pieces are down to stand in for rolling friction, which the
// solver does not model: without it a curved shard on a flat floor is a nearly
// lossless pendulum. Viscous damping only ever slows motion, it never holds a
// piece against gravity, so it cannot leave a shard parked on an edge.
const linearDamping = 0.08;
const angularDamping = 0.45;
const landedLinearDamping = 0.9;
const landedAngularDamping = 2.6;
const landedDampingFromSeconds = 0.5;
const landedDampingFullSeconds = 1.1;
// "Down" = over restWindows consecutive windows, no piece moved further than
// these. Measured as net pose change, not instantaneous speed: resting contacts
// chatter step-to-step in a way that cancels out and is invisible, so speed
// never drops cleanly to zero even when nothing visibly moves. Deliberately
// lenient (a degree or two of residual rock passes): the simulation keeps
// running after "down", so this only starts the pause, it never freezes motion.
const restWindowSeconds = 0.2;
const restWindows = 2;
const restTravel = 0.012;
const restTurnRad = 0.04;
// Settling. Once everything has landed, a piece that has been nearly still for
// two windows running, and is not speeding up, is "settled": its damping goes
// up so the last of its rock dies out over a fraction of a second. If it starts
// speeding up again (it was tipping over an edge, or a neighbour shoved it) it
// goes back to the landed damping, so a real topple never plays in slow motion.
// It used to be slept outright at this point. That froze a gently rocking piece
// mid-swing, and when it touched a neighbour that was still moving Rapier woke
// it straight back up from rest, so it visibly stopped and started again every
// window -- worst in piles, where most pieces touch a moving one.
const sleepFromSeconds = 1.5;
// A piece resting on another curved piece creeps and rocks a little faster than
// one on the floor, so settling is a touch more lenient than "still".
const settleTravel = 0.035;
const settleTurnRad = 0.13;
const settledLinearDamping = 5;
const settledAngularDamping = 12;
// A settled piece is only slept once it is truly still (this is under a degree
// a window, invisible) and every piece it touches is asleep or going to sleep
// with it, so sleeping never freezes visible motion and is never undone by a
// neighbour still moving.
const sleepStillTravel = 0.004;
const sleepStillTurnRad = 0.015;
// Speed limits, in vessel-sizes per second. If a thin shard does end up wedged
// in another, the solver's penetration fix can fire it out like a spring.
// Nothing in a real break moves this fast sideways or upward, so these only bite
// on that failure; falling speed is left alone so drops stay true.
const maxHorizontalSpeed = 1.4;
const maxRisingSpeed = 0.6;
const maxSpinRadPerSecond = 9;
// Propped-up check. A thin curved piece can come to rest standing on an edge --
// an arc of the vase shoulder standing like an arch, a wall piece on its rim.
// Those poses are marginally stable, so a real piece is almost always knocked
// over, but the solver happily holds them. A quiet piece whose centre of mass
// sits this many times its own thickness above its lowest point is standing,
// and gets a small tip over its thin side (the way a standing card falls along
// its face normal). Lying pieces, and deep ones like the bowl's base, are never
// above this, so their real rest poses are left alone.
// Applies to any piece not actively tumbling -- a propped piece often wobbles
// in place rather than going still -- with a short cooldown between nudges.
const proppedFromSeconds = 1;
const proppedHeightFactor = 1.3;
const proppedTipRadPerSecond = 2.4;
const proppedMaxNudges = 3;
const proppedMaxTurnRad = 0.3;
const proppedCooldownWindows = 2;
const minFallSeconds = 0.6;
// The break is called "down" here even if a big curved piece is still rocking
// gently. The simulation keeps running after that, so nothing ever freezes
// mid-motion; this only decides when the pause before the repair starts.
const maxFallSeconds = 3;

type WindowPose = { qw: number; qx: number; qy: number; qz: number; x: number; y: number; z: number };

export class ShardFallSimulation {
  private readonly world: InstanceType<Rapier["World"]>;
  private readonly bodies: RapierBody[] = [];
  private readonly shapes: ShardShape[] = [];
  private readonly nudges: number[] = [];
  private readonly nudgeCooldown: number[] = [];
  private readonly settled: boolean[] = [];
  private readonly bodyColliders: RapierCollider[][] = [];
  // Rigid-body handle -> shard index, to find which shards touch which.
  private readonly bodyIndex = new Map<number, number>();
  // Collider pairs that start out interpenetrating (curvature can make two
  // neighbouring patch hulls overlap across a hairline crack). They pass through
  // each other until they separate, instead of being blasted apart on the
  // first step.
  private readonly ignoredPairs = new Set<string>();
  private readonly ignoredPairColliders: [RapierCollider, RapierCollider][] = [];
  private readonly hooks: import("@dimforge/rapier3d-compat").PhysicsHooks;
  // Thresholds that scale with the vessel (cellSize is 0.1x its size), so a mug
  // is held to the same on-screen standard as the bowl.
  private readonly restTravel: number;
  private readonly sleepStillTravel: number;
  private readonly settleTravel: number;
  private readonly speedScale: number;
  private accumulator = 0;
  private elapsed = 0;
  private dampingRamp = 0;
  private windowElapsed = 0;
  private quietWindows = 0;
  private readonly windowStart: WindowPose[] = [];
  private readonly lastWindowMotion: ([number, number] | undefined)[] = [];
  private readonly previousWindowMotion: ([number, number] | undefined)[] = [];
  private down = false;
  // A hop delays every landing-based clock by its airtime, and lifts the rising
  // cap while the pieces are still on the way up.
  private readonly hopSpeed: number;
  private readonly hopSeconds: number;
  private readonly hopRisingSeconds: number;

  constructor(
    shards: readonly ShardBodyInput[],
    cellSize: number,
    options: ShardFallOptions = {},
  ) {
    if (!rapier) {
      throw new Error("Shard physics used before loadShardPhysics() resolved.");
    }

    const api = rapier;
    const vesselScale = cellSize / 0.2;

    this.restTravel = restTravel * vesselScale;
    this.sleepStillTravel = sleepStillTravel * vesselScale;
    this.settleTravel = settleTravel * vesselScale;
    this.speedScale = cellSize * 10;
    this.hopSpeed = Math.max(0, options.hopSpeed ?? 0);
    this.hopRisingSeconds = this.hopSpeed / -gravityY;
    this.hopSeconds = 2 * this.hopRisingSeconds;

    this.world = new api.World({ x: 0, y: gravityY, z: 0 });
    this.world.timestep = fixedStepSeconds;
    this.world.integrationParameters.numSolverIterations = 8;

    // The floor: a wide slab whose top face is the plane the vessel stands on.
    const floor = this.world.createRigidBody(api.RigidBodyDesc.fixed().setTranslation(0, -0.5, 0));

    this.world.createCollider(
      api.ColliderDesc.cuboid(40, 0.5, 40).setFriction(friction).setRestitution(restitution),
      floor,
    );

    const shardColliders: RapierCollider[][] = [];

    for (const shard of shards) {
      const body = this.world.createRigidBody(
        api.RigidBodyDesc.dynamic()
          .setTranslation(shard.position.x, shard.position.y, shard.position.z)
          .setRotation({
            w: shard.quaternion.w,
            x: shard.quaternion.x,
            y: shard.quaternion.y,
            z: shard.quaternion.z,
          })
          .setLinvel(shard.linearVelocity.x, shard.linearVelocity.y, shard.linearVelocity.z)
          .setAngvel({
            x: shard.angularVelocity.x,
            y: shard.angularVelocity.y,
            z: shard.angularVelocity.z,
          })
          .setLinearDamping(linearDamping)
          .setAngularDamping(angularDamping)
          // Shards are thin; CCD keeps a fast edge from tunnelling the floor.
          .setCcdEnabled(true),
      );
      const colliders: RapierCollider[] = [];

      for (const patch of buildPatchHulls(shard.bodyPositions, cellSize)) {
        const desc = api.ColliderDesc.roundConvexHull(patch, hullRoundingFraction * cellSize);

        if (!desc) {
          continue;
        }

        desc
          .setFriction(friction)
          .setRestitution(restitution)
          .setDensity(1)
          .setActiveHooks(api.ActiveHooks.FILTER_CONTACT_PAIRS);
        colliders.push(this.world.createCollider(desc, body));
      }

      this.bodies.push(body);
      this.shapes.push(measureShardShape(shard.bodyPositions));
      this.nudges.push(0);
      this.nudgeCooldown.push(0);
      this.settled.push(false);
      this.bodyIndex.set(body.handle, this.bodies.length - 1);
      this.bodyColliders.push(colliders);
      shardColliders.push(colliders);
    }

    // Make sure every collider carries its body's starting pose before the
    // overlap queries below read it.
    this.world.propagateModifiedBodyPositionsToColliders();

    for (let a = 0; a < shardColliders.length; a += 1) {
      for (let b = a + 1; b < shardColliders.length; b += 1) {
        for (const ca of shardColliders[a]) {
          for (const cb of shardColliders[b]) {
            const contact = ca.contactCollider(cb, 0);

            if (contact && contact.distance < -0.002) {
              this.ignoredPairs.add(pairKey(ca.handle, cb.handle));
              this.ignoredPairColliders.push([ca, cb]);
            }
          }
        }
      }
    }

    this.hooks = {
      filterContactPair: (collider1, collider2) =>
        this.ignoredPairs.has(pairKey(collider1, collider2))
          ? null
          : api.SolverFlags.COMPUTE_IMPULSE,
      filterIntersectionPair: () => true,
    };
  }

  // The pieces are down: everything has come to rest, or the fall has run long
  // enough that any remaining motion is a gentle rock. The simulation still
  // runs after this; it only tells the scene the pause can begin.
  isDown(): boolean {
    return this.down;
  }

  // Advance by a wall-clock delta on a fixed step, so the fall plays out the
  // same whatever the frame rate.
  advance(deltaSeconds: number): void {
    this.accumulator += Math.max(0, deltaSeconds);

    let steps = 0;

    while (this.accumulator >= fixedStepSeconds && steps < maxStepsPerTick) {
      this.stepOnce();
      this.accumulator -= fixedStepSeconds;
      steps += 1;
    }

    // Too slow to keep up: drop the backlog rather than spiral.
    if (steps === maxStepsPerTick) {
      this.accumulator = 0;
    }
  }

  readPose(index: number, out: ShardBodyPose): ShardBodyPose {
    const body = this.bodies[index];
    const t = body.translation();
    const r = body.rotation();

    out.position.x = t.x;
    out.position.y = t.y;
    out.position.z = t.z;
    out.quaternion.w = r.w;
    out.quaternion.x = r.x;
    out.quaternion.y = r.y;
    out.quaternion.z = r.z;

    return out;
  }

  dispose(): void {
    this.world.free();
  }

  private stepOnce(): void {
    const ramp = Math.min(
      1,
      Math.max(
        0,
        (this.landedClock() - landedDampingFromSeconds) /
          (landedDampingFullSeconds - landedDampingFromSeconds),
      ),
    );

    if (ramp > this.dampingRamp) {
      this.dampingRamp = ramp;

      const linear = linearDamping + (landedLinearDamping - linearDamping) * ramp;
      const angular = angularDamping + (landedAngularDamping - angularDamping) * ramp;

      for (const body of this.bodies) {
        body.setLinearDamping(linear);
        body.setAngularDamping(angular);
      }
    }

    this.world.step(undefined, this.hooks);
    this.elapsed += fixedStepSeconds;
    this.clampVelocities();
    this.releaseSeparatedPairs();
    this.windowElapsed += fixedStepSeconds;

    if (this.windowElapsed >= restWindowSeconds) {
      this.windowElapsed = 0;
      this.closeWindow();
    }

    if (
      !this.down &&
      ((this.landedClock() >= minFallSeconds &&
        (this.quietWindows >= restWindows || this.bodies.every((body) => body.isSleeping()))) ||
        this.landedClock() >= maxFallSeconds)
    ) {
      this.down = true;
    }
  }

  // Seconds since the pieces would have landed from the hop (plain elapsed time
  // when there was no hop).
  private landedClock(): number {
    return this.elapsed - this.hopSeconds;
  }

  private clampVelocities(): void {
    const horizontalCap = maxHorizontalSpeed * this.speedScale;
    const baseRisingCap = maxRisingSpeed * this.speedScale;
    // Headroom over the hop for the extra pop pieces nearest the blow get.
    const risingCap =
      this.elapsed < this.hopRisingSeconds
        ? Math.max(baseRisingCap, this.hopSpeed * 1.5)
        : baseRisingCap;

    for (const body of this.bodies) {
      if (body.isSleeping()) {
        continue;
      }

      const v = body.linvel();
      const horizontal = Math.hypot(v.x, v.z);
      let changed = false;

      if (horizontal > horizontalCap) {
        const k = horizontalCap / horizontal;

        v.x *= k;
        v.z *= k;
        changed = true;
      }

      if (v.y > risingCap) {
        v.y = risingCap;
        changed = true;
      }

      if (changed) {
        body.setLinvel(v, false);
      }

      const w = body.angvel();
      const spin = Math.hypot(w.x, w.y, w.z);

      if (spin > maxSpinRadPerSecond) {
        const k = maxSpinRadPerSecond / spin;

        body.setAngvel({ x: w.x * k, y: w.y * k, z: w.z * k }, false);
      }
    }
  }

  private releaseSeparatedPairs(): void {
    for (let i = this.ignoredPairColliders.length - 1; i >= 0; i -= 1) {
      const [ca, cb] = this.ignoredPairColliders[i];
      const contact = ca.contactCollider(cb, 0);

      if (!contact || contact.distance >= 0) {
        this.ignoredPairs.delete(pairKey(ca.handle, cb.handle));
        this.ignoredPairColliders.splice(i, 1);
      }
    }
  }

  private tipProppedPieces(): void {
    this.bodies.forEach((body, index) => {
      const motion = this.lastWindowMotion[index];

      if (this.nudgeCooldown[index] > 0) {
        this.nudgeCooldown[index] -= 1;

        return;
      }

      if (this.nudges[index] >= proppedMaxNudges || !motion || motion[1] > proppedMaxTurnRad) {
        return;
      }

      const shape = this.shapes[index];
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
        return;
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
        return;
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

      // Rotating about up x f carries the top of the piece toward f.
      const w = body.angvel();

      body.setAngvel(
        {
          x: w.x + fz * proppedTipRadPerSecond,
          y: w.y,
          z: w.z - fx * proppedTipRadPerSecond,
        },
        true,
      );
      this.unsettle(index);
      this.nudges[index] += 1;
      this.nudgeCooldown[index] = proppedCooldownWindows;
    });
  }

  // Close one rest-measurement window: how far each piece moved and turned since
  // the last one, which drives both "everything is down" and per-piece sleep.
  private closeWindow(): void {
    let travel = 0;
    let turn = 0;

    this.bodies.forEach((body, index) => {
      const t = body.translation();
      const r = body.rotation();
      const start = this.windowStart[index];

      if (start) {
        const dot = Math.min(
          1,
          Math.abs(r.w * start.qw + r.x * start.qx + r.y * start.qy + r.z * start.qz),
        );
        const bodyTurn = 2 * Math.acos(dot);
        const bodyTravel = Math.hypot(t.x - start.x, t.y - start.y, t.z - start.z);

        travel = Math.max(travel, bodyTravel);
        turn = Math.max(turn, bodyTurn);
        this.previousWindowMotion[index] = this.lastWindowMotion[index];
        this.lastWindowMotion[index] = [bodyTravel, bodyTurn];
      }

      this.windowStart[index] = { qw: r.w, qx: r.x, qy: r.y, qz: r.z, x: t.x, y: t.y, z: t.z };
    });

    this.quietWindows =
      travel < this.restTravel && turn < restTurnRad ? this.quietWindows + 1 : 0;

    if (this.landedClock() >= proppedFromSeconds) {
      this.tipProppedPieces();
    }

    if (this.landedClock() < sleepFromSeconds) {
      return;
    }

    this.settlePieces();
    this.sleepStillGroups();
  }

  private settlePieces(): void {
    this.bodies.forEach((body, index) => {
      const motion = this.lastWindowMotion[index];
      const before = this.previousWindowMotion[index];

      if (!motion || !before || body.isSleeping()) {
        return;
      }

      const quiet =
        motion[0] < this.settleTravel &&
        motion[1] < settleTurnRad &&
        before[0] < this.settleTravel &&
        before[1] < settleTurnRad;
      // Gaining speed against gravity's pull: a roll or topple under way.
      const speedingUp = motion[1] > before[1] * 1.25 + 0.01 && motion[1] > 0.03;

      if (!this.settled[index] && quiet && !speedingUp) {
        this.settled[index] = true;
        body.setLinearDamping(settledLinearDamping);
        body.setAngularDamping(settledAngularDamping);
      } else if (
        this.settled[index] &&
        (speedingUp || motion[0] >= this.settleTravel || motion[1] >= settleTurnRad)
      ) {
        // Speeding up or moving clearly even against the settled damping: it is
        // rolling, toppling or was knocked, so let it go at full speed rather
        // than in slow motion.
        this.unsettle(index);
      }
    });
  }

  private unsettle(index: number): void {
    if (!this.settled[index]) {
      return;
    }

    const body = this.bodies[index];

    this.settled[index] = false;
    body.setLinearDamping(landedLinearDamping);
    body.setAngularDamping(landedAngularDamping);
  }

  private sleepStillGroups(): void {
    const still = this.bodies.map((body, index) => {
      const motion = this.lastWindowMotion[index];

      return (
        !body.isSleeping() &&
        this.settled[index] &&
        motion !== undefined &&
        motion[0] < this.sleepStillTravel &&
        motion[1] < sleepStillTurnRad
      );
    });

    // Rapier wakes every body in a touching group (an island) when any of them
    // moves, so sleep whole groups: a group is slept only when every awake
    // piece in it is still. Sleeping pieces link the group too; Rapier wakes
    // them along with the rest.
    const visited = new Array<boolean>(this.bodies.length).fill(false);

    for (let seed = 0; seed < this.bodies.length; seed += 1) {
      if (visited[seed] || this.bodies[seed].isSleeping()) {
        continue;
      }

      const group: number[] = [];
      const queue = [seed];
      let allStill = true;

      visited[seed] = true;

      while (queue.length > 0) {
        const index = queue.pop() as number;

        group.push(index);
        allStill &&= still[index] || this.bodies[index].isSleeping();

        for (const collider of this.bodyColliders[index]) {
          this.world.contactPairsWith(collider, (other) => {
            const owner = other.parent();
            const otherIndex = owner ? this.bodyIndex.get(owner.handle) : undefined;

            if (otherIndex !== undefined && !visited[otherIndex]) {
              visited[otherIndex] = true;
              queue.push(otherIndex);
            }
          });
        }
      }

      if (allStill) {
        for (const index of group) {
          if (!this.bodies[index].isSleeping()) {
            this.bodies[index].sleep();
          }
        }
      }
    }
  }
}

function pairKey(a: number, b: number): string {
  return a < b ? `${a}:${b}` : `${b}:${a}`;
}

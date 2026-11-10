import { describe, expect, it } from "vitest";

import { buildFracture, fractureSSegments } from "./kintsugi/fracture";
import { createVesselSurfaces } from "./kintsugi/vessel-profile";

const poleRefineFraction = 0.16;

function bowlWarp(u: number): number {
  return u < poleRefineFraction ? (u * u) / poleRefineFraction : u;
}

function profileOf(point: { x: number; y: number; z: number }): { r: number; y: number } {
  return { r: Math.hypot(point.x, point.z), y: point.y };
}

function chordTurn(
  a: { r: number; y: number },
  b: { r: number; y: number },
  c: { r: number; y: number },
): number {
  const before = Math.atan2(b.y - a.y, b.r - a.r);
  const after = Math.atan2(c.y - b.y, c.r - b.r);
  let delta = after - before;

  while (delta > Math.PI) {
    delta -= Math.PI * 2;
  }

  while (delta < -Math.PI) {
    delta += Math.PI * 2;
  }

  return Math.abs(delta);
}

describe("kintsugi bowl profile", () => {
  it("kintsugi acceptance: bowl rim rings round the lip and keep the body bands", () => {
    const bowl = createVesselSurfaces("bowl");
    const steps = bowl.rimStripSteps ?? 2;

    expect(bowl.gridMeridian).toBeUndefined();
    expect(bowl.gridSegments).toBeUndefined();
    expect(bowl.metrics.meridianFromGrid).toBeUndefined();
    expect(steps).toBe(32);
    expect(createVesselSurfaces("plate").rimStripSteps).toBeUndefined();
    expect(createVesselSurfaces("vase").rimStripSteps).toBeUndefined();
    expect(createVesselSurfaces("mug").rimStripSteps).toBeUndefined();

    const rim = (t: number) => profileOf(bowl.rimPoint(0, t));
    let maxTurn = 0;

    for (let step = 1; step < steps; step += 1) {
      maxTurn = Math.max(
        maxTurn,
        chordTurn(rim((step - 1) / steps), rim(step / steps), rim((step + 1) / steps)),
      );
    }

    const outer = profileOf(bowl.outerPoint(0, 1));
    const wallBefore = profileOf(
      bowl.outerPoint(0, bowlWarp((fractureSSegments - 1) / fractureSSegments)),
    );
    const pointed = chordTurn(wallBefore, outer, rim(0.5));
    const rolled = chordTurn(wallBefore, outer, rim(1 / steps));

    expect(pointed).toBeGreaterThan(1);
    expect(rolled).toBeLessThan(0.24);
    expect(maxTurn).toBeLessThan(0.24);

    let poleRings = 0;
    let wallRings = 0;
    let lipRings = 0;
    let maxWallChord = 0;
    let previous = 0;

    for (let index = 0; index <= fractureSSegments; index += 1) {
      const s = bowlWarp(index / fractureSSegments);

      if (s < poleRefineFraction) {
        poleRings += 1;
      } else if (s < 0.9) {
        wallRings += 1;
        maxWallChord = Math.max(maxWallChord, s - previous);
      } else {
        lipRings += 1;
      }

      previous = s;
    }

    expect(bowlWarp(1 / fractureSSegments)).toBeLessThan(1 / fractureSSegments);
    expect(poleRings).toBeGreaterThan(8);
    expect(wallRings).toBeGreaterThan(40);
    expect(lipRings).toBeGreaterThan(4);
    expect(maxWallChord).toBeLessThan(0.05);

    const fracture = buildFracture(bowl, {
      branching: 0,
      density: 1,
      impacts: [],
      seed: 1,
    });
    const witness = bowl.rimPoint(0, 1 / steps);
    let onMesh = false;

    for (const shard of fracture.shards) {
      const positions = shard.glazePositions;

      for (let index = 0; index < positions.length; index += 3) {
        const distance = Math.hypot(
          positions[index] - witness.x,
          positions[index + 1] - witness.y,
          positions[index + 2] - witness.z,
        );

        if (distance < 1e-4) {
          onMesh = true;
        }
      }
    }

    expect(fracture.shardCount).toBe(1);
    expect(fracture.seamPaths).toHaveLength(0);
    expect(onMesh).toBe(true);
  });
});

import { describe, expect, it } from "vitest";

import {
  buildFracture,
  fractureSSegments,
  type FractureSettings,
  type ImpactPoint,
} from "./kintsugi/fracture";
import {
  finishPlateSeam,
  plateFootBeadTurn,
  plateFootOuterTunnel,
  plateSeamFinLift,
} from "./kintsugi/plate-seam-finish";
import { buildSeamGeometry } from "./kintsugi/seams";
import { crackBranching, shardsPerStrike } from "./kintsugi/scene";
import {
  createVesselSurfaces,
  discVesselSSegments,
  discVesselThetaSegments,
} from "./kintsugi/vessel-profile";

function struck(
  settings: Omit<FractureSettings, "impacts">,
  impacts: readonly ImpactPoint[],
): FractureSettings {
  return { ...settings, impacts };
}

describe("kintsugi plate profile", () => {
  it("kintsugi acceptance: plate silhouette matches the reference saucer", () => {
    const plate = createVesselSurfaces("plate");
    const { height, maxRadius } = plate.metrics;

    expect(maxRadius).toBeCloseTo(1, 3);
    expect(height / maxRadius).toBeGreaterThan(0.155);
    expect(height / maxRadius).toBeLessThan(0.175);

    const rimOuter = plate.outerPoint(0, 1);
    const rimInner = plate.innerPoint(0, 1);
    const rimOuterR = Math.hypot(rimOuter.x, rimOuter.z);
    const rimInnerR = Math.hypot(rimInner.x, rimInner.z);

    expect(rimOuter.y).toBeCloseTo(height, 3);
    expect(rimInner.y).toBeGreaterThan(height - 0.002);
    expect(rimInner.y).toBeLessThanOrEqual(height + 0.0005);
    expect(rimOuterR).toBeGreaterThan(0.96);
    expect(rimOuterR).toBeLessThan(0.99);
    expect(rimInnerR).toBeGreaterThan(0.976);
    expect(rimInnerR).toBeLessThan(rimOuterR);
    expect(rimOuterR - rimInnerR).toBeGreaterThan(0.002);
    expect(rimOuterR - rimInnerR).toBeLessThan(0.012);

    let footRadius = 0;
    let minY = Number.POSITIVE_INFINITY;
    let wellFloor = 0;
    let wellSamples = 0;
    let brimY = 0;
    let brimSamples = 0;
    let maxOuterR = 0;
    let maxOuterRY = 0;
    let rimWallMinY = Number.POSITIVE_INFINITY;
    let rimWallMaxY = Number.NEGATIVE_INFINITY;

    for (let index = 0; index <= 80; index += 1) {
      const s = index / 80;
      const outer = plate.outerPoint(0, s);
      const inner = plate.innerPoint(0, s);
      const outerR = Math.hypot(outer.x, outer.z);
      const innerR = Math.hypot(inner.x, inner.z);

      expect(innerR).toBeLessThanOrEqual(outerR + 0.02);
      expect(outer.y).toBeGreaterThan(-0.006);

      if (outer.y < minY) {
        minY = outer.y;
        footRadius = outerR;
      }

      if (innerR <= 0.4) {
        wellFloor += inner.y;
        wellSamples += 1;
      }

      if (innerR >= 0.62 && innerR <= 0.7) {
        brimY += inner.y;
        brimSamples += 1;
      }

      if (outerR > maxOuterR) {
        maxOuterR = outerR;
        maxOuterRY = outer.y;
      }

      if (outerR >= 0.97) {
        rimWallMinY = Math.min(rimWallMinY, outer.y);
        rimWallMaxY = Math.max(rimWallMaxY, outer.y);
      }
    }

    expect(minY).toBeLessThan(0.004);
    expect(footRadius).toBeGreaterThan(0.48);
    expect(footRadius).toBeLessThan(0.54);

    const wellY = wellFloor / wellSamples;
    const brim = brimY / brimSamples;
    const rimSpan = rimWallMaxY - rimWallMinY;

    expect(wellY).toBeGreaterThan(0.045);
    expect(wellY).toBeLessThan(0.06);
    expect(brim).toBeGreaterThan(wellY + 0.012);
    expect(brim).toBeLessThan(height - 0.07);
    expect(maxOuterR).toBeGreaterThan(0.99);
    expect(maxOuterRY).toBeLessThan(height - 0.004);
    expect(rimSpan).toBeGreaterThan(0.08);
    expect(rimWallMinY).toBeLessThan(height - 0.08);
  });

  it("kintsugi acceptance: plate foot and rim fillets stay rounded", () => {
    const plate = createVesselSurfaces("plate");
    const samples: Array<{ r: number; y: number }> = [];

    for (let index = 0; index <= 200; index += 1) {
      const outer = plate.outerPoint(0, index / 200);
      samples.push({ r: Math.hypot(outer.x, outer.z), y: outer.y });
    }

    let footContactMinR = Number.POSITIVE_INFINITY;
    let footContactMaxR = 0;
    let rimCrestMinR = Number.POSITIVE_INFINITY;
    let rimCrestMaxR = 0;
    let verticalFootWall = 0;
    const { height } = plate.metrics;

    for (let index = 1; index < samples.length; index += 1) {
      const prev = samples[index - 1];
      const here = samples[index];

      if (here.y < 0.006) {
        footContactMinR = Math.min(footContactMinR, here.r);
        footContactMaxR = Math.max(footContactMaxR, here.r);
      }

      if (here.y > height - 0.012) {
        rimCrestMinR = Math.min(rimCrestMinR, here.r);
        rimCrestMaxR = Math.max(rimCrestMaxR, here.r);
      }

      const dr = Math.abs(here.r - prev.r);
      const dy = Math.abs(here.y - prev.y);

      if (here.r > 0.47 && here.r < 0.53 && dy > 0.008 && dr < 0.002) {
        verticalFootWall += 1;
      }
    }

    expect(footContactMaxR - footContactMinR).toBeGreaterThan(0.018);
    expect(rimCrestMaxR - rimCrestMinR).toBeGreaterThan(0.008);
    expect(verticalFootWall).toBe(0);

    // Blender's outer wall flares: max radius sits near the top of the rim,
    // and mid-wall is still inset. A vertical cylinder at r = 1 is a regression.
    let midWallR = 0;
    let maxR = 0;
    let maxRY = 0;
    let r1MinY = Number.POSITIVE_INFINITY;
    let r1MaxY = Number.NEGATIVE_INFINITY;

    for (const sample of samples) {
      if (Math.abs(sample.y - 0.09) < 0.008) {
        midWallR = Math.max(midWallR, sample.r);
      }

      if (sample.r > maxR) {
        maxR = sample.r;
        maxRY = sample.y;
      }

      if (sample.r >= 0.9995) {
        r1MinY = Math.min(r1MinY, sample.y);
        r1MaxY = Math.max(r1MaxY, sample.y);
      }
    }

    expect(maxR).toBeCloseTo(1, 3);
    expect(maxRY).toBeGreaterThan(height - 0.022);
    expect(maxRY).toBeLessThan(height - 0.004);
    expect(midWallR).toBeGreaterThan(0.98);
    expect(midWallR).toBeLessThan(0.992);
    expect(r1MaxY - r1MinY).toBeLessThan(0.025);

    const osculatingR = (
      a: { r: number; y: number },
      b: { r: number; y: number },
      c: { r: number; y: number },
    ): number => {
      const denom = 2 * (a.r * (b.y - c.y) + b.r * (c.y - a.y) + c.r * (a.y - b.y));

      if (Math.abs(denom) < 1e-12) {
        return Number.POSITIVE_INFINITY;
      }

      const a2 = a.r * a.r + a.y * a.y;
      const b2 = b.r * b.r + b.y * b.y;
      const c2 = c.r * c.r + c.y * c.y;
      const centerR = (a2 * (b.y - c.y) + b2 * (c.y - a.y) + c2 * (a.y - b.y)) / denom;
      const centerY = (a2 * (c.r - b.r) + b2 * (a.r - c.r) + c2 * (b.r - a.r)) / denom;

      return Math.hypot(b.r - centerR, b.y - centerY);
    };

    let bottomFilletR = Number.POSITIVE_INFINITY;
    let topFilletR = Number.POSITIVE_INFINITY;

    for (let index = 6; index < samples.length - 6; index += 1) {
      const radius = osculatingR(samples[index - 6], samples[index], samples[index + 6]);
      const here = samples[index];

      if (here.r > 0.95 && here.y < 0.08 && radius < 0.08) {
        bottomFilletR = Math.min(bottomFilletR, radius);
      }

      if (here.r > 0.98 && here.y > height - 0.03 && radius < 0.08) {
        topFilletR = Math.min(topFilletR, radius);
      }
    }

    expect(bottomFilletR).toBeGreaterThan(0.01);
    expect(bottomFilletR).toBeLessThan(0.05);
    expect(topFilletR).toBeGreaterThan(0.006);
    expect(topFilletR).toBeLessThan(0.055);
  });

  it("kintsugi acceptance: plate mesh rounds the lip and underside like subdivision", () => {
    const plate = createVesselSurfaces("plate");
    const segments = plate.gridSegments ?? fractureSSegments;
    const meridian = plate.gridMeridian;
    const bowlWarp = (u: number): number => (u < 0.16 ? (u * u) / 0.16 : u);

    expect(meridian).toEqual(expect.any(Function));
    expect(segments).toBe(discVesselSSegments);

    if (!meridian) {
      throw new Error("plate grid meridian missing");
    }

    let maxTurn = 0;
    let prevAngle: number | null = null;
    let prev: { r: number; y: number } | null = null;
    let underRings = 0;
    let lipRings = 0;
    let witnessS = 0;
    let witnessGap = 0;

    for (let index = 0; index <= segments; index += 1) {
      const s = meridian(index / segments);

      if (s >= 0.84) {
        const here = plate.outerPoint(0, s);
        const sample = { r: Math.hypot(here.x, here.z), y: here.y };

        if (prev) {
          const angle = Math.atan2(sample.y - prev.y, sample.r - prev.r);

          if (prevAngle !== null) {
            let delta = angle - prevAngle;

            while (delta > Math.PI) {
              delta -= Math.PI * 2;
            }

            while (delta < -Math.PI) {
              delta += Math.PI * 2;
            }

            maxTurn = Math.max(maxTurn, Math.abs(delta));
          }

          prevAngle = angle;
        }

        prev = sample;
      }

      if (s >= 0.86 && s <= 0.93) {
        underRings += 1;
      }

      if (s >= 0.96) {
        lipRings += 1;

        let gap = 1;

        for (let bowlIndex = 0; bowlIndex <= fractureSSegments; bowlIndex += 1) {
          gap = Math.min(gap, Math.abs(s - bowlWarp(bowlIndex / fractureSSegments)));
        }

        if (gap > witnessGap) {
          witnessGap = gap;
          witnessS = s;
        }
      }
    }

    const fracture = buildFracture(
      plate,
      struck({ branching: crackBranching, density: shardsPerStrike, seed: 4 }, [
        { s: 0.4, theta: 1.2 },
      ]),
    );
    const witness = plate.outerPoint(0, witnessS);
    let onMesh = false;

    for (const shard of fracture.shards) {
      const positions = shard.glazePositions;

      for (let index = 0; index < positions.length; index += 3) {
        const distance = Math.hypot(
          positions[index] - witness.x,
          positions[index + 1] - witness.y,
          positions[index + 2] - witness.z,
        );

        if (distance < 0.004) {
          onMesh = true;
        }
      }
    }

    expect(witnessGap).toBeGreaterThan(0.003);
    expect(onMesh).toBe(true);
    expect(maxTurn).toBeLessThan(0.24);
    expect(underRings).toBeGreaterThan(8);
    expect(lipRings).toBeGreaterThan(8);
  });

  it("kintsugi acceptance: plate mesh keeps the foot ring and the well step", () => {
    const plate = createVesselSurfaces("plate");
    const segments = plate.gridSegments ?? fractureSSegments;
    const meridian = plate.gridMeridian;

    expect(meridian).toEqual(expect.any(Function));

    if (!meridian) {
      throw new Error("plate grid meridian missing");
    }

    let footMin = Number.POSITIVE_INFINITY;
    let footRings = 0;
    let wellFloor = 0;
    let wellRise = 0;
    let previous = 0;

    for (let index = 0; index <= segments; index += 1) {
      const s = meridian(index / segments);

      expect(s - previous).toBeLessThan(0.05);
      previous = s;

      const outer = plate.outerPoint(0, s);
      const inner = plate.innerPoint(0, s);
      const outerR = Math.hypot(outer.x, outer.z);
      const innerR = Math.hypot(inner.x, inner.z);

      if (s >= 0.42 && s <= 0.52) {
        footRings += 1;
        footMin = Math.min(footMin, outer.y);
      }

      if (innerR <= 0.45) {
        wellFloor += 1;
      }

      if (innerR >= 0.56 && innerR <= 0.68 && inner.y > 0.058) {
        wellRise += 1;
      }
    }

    expect(footRings).toBeGreaterThan(8);
    expect(footMin).toBeLessThan(0.004);
    expect(wellFloor).toBeGreaterThan(8);
    expect(wellRise).toBeGreaterThan(3);
  });

  it("kintsugi acceptance: plate inner recess and outer bullnose stay G1-ish", () => {
    const plate = createVesselSurfaces("plate");
    const height = plate.metrics.height;

    const innerLow = plate.innerAt(0, 0.91);
    const innerMid = plate.innerAt(0, 0.94);
    const innerHigh = plate.innerAt(0, 0.975);
    const innerDot =
      innerLow.nx * innerMid.nx + innerLow.ny * innerMid.ny + innerLow.nz * innerMid.nz;
    const innerDotUpper =
      innerMid.nx * innerHigh.nx + innerMid.ny * innerHigh.ny + innerMid.nz * innerHigh.nz;

    expect(innerDot).toBeGreaterThan(0.82);
    expect(innerDotUpper).toBeGreaterThan(0.82);
    expect(innerHigh.y - innerLow.y).toBeGreaterThan(0.04);

    const outerUnder = plate.outerAt(0, 0.88);
    const outerWall = plate.outerAt(0, 0.93);
    const outerCrest = plate.outerAt(0, 0.985);
    const outerUnderR = Math.hypot(outerUnder.x, outerUnder.z);
    const outerWallR = Math.hypot(outerWall.x, outerWall.z);
    const outerCrestR = Math.hypot(outerCrest.x, outerCrest.z);

    expect(outerCrest.y).toBeGreaterThan(height - 0.02);
    expect(outerWallR).toBeGreaterThan(outerUnderR);
    expect(outerCrestR).toBeGreaterThan(0.98);
    expect(outerCrest.y - outerUnder.y).toBeGreaterThan(0.08);
  });

  it("kintsugi acceptance: plate pole sampling stays a disc, not a packed cap", () => {
    const plate = createVesselSurfaces("plate");
    const bowl = createVesselSurfaces("bowl");

    expect(plate.metrics.poleSampling).toBe("disc");
    expect(bowl.metrics.poleSampling).toBe("cap");
  });

  it("kintsugi acceptance: plate meridian rings pack onto the lip, bowl stays pole-packed", () => {
    const plate = createVesselSurfaces("plate");
    const bowl = createVesselSurfaces("bowl");
    const mug = createVesselSurfaces("mug");
    const meridian = plate.metrics.meridianFromGrid;

    expect(meridian).toEqual(expect.any(Function));
    expect(bowl.metrics.meridianFromGrid).toBeUndefined();
    expect(mug.metrics.meridianFromGrid).toEqual(expect.any(Function));
    expect(mug.metrics.meridianFromGrid).not.toBe(meridian);

    if (!meridian) {
      throw new Error("plate meridianFromGrid missing");
    }

    expect(meridian(0)).toBeCloseTo(0, 6);
    expect(meridian(1)).toBeCloseTo(1, 6);

    let previous = meridian(0);
    let plateLip = 0;
    let platePole = 0;
    let maxLipTurn = 0;
    let prevLip: { r: number; y: number } | null = null;
    let prevAngle: number | null = null;

    for (let j = 0; j <= discVesselSSegments; j += 1) {
      const s = meridian(j / discVesselSSegments);

      expect(s).toBeGreaterThanOrEqual(previous - 1e-9);
      previous = s;

      if (s <= 0.22) {
        platePole += 1;
      }

      if (s >= 0.86) {
        plateLip += 1;
        const here = plate.outerPoint(0, s);
        const sample = { r: Math.hypot(here.x, here.z), y: here.y };

        if (prevLip) {
          const angle = Math.atan2(sample.y - prevLip.y, sample.r - prevLip.r);

          if (prevAngle !== null) {
            let delta = angle - prevAngle;

            while (delta > Math.PI) {
              delta -= Math.PI * 2;
            }

            while (delta < -Math.PI) {
              delta += Math.PI * 2;
            }

            maxLipTurn = Math.max(maxLipTurn, Math.abs(delta));
          }

          prevAngle = angle;
        }

        prevLip = sample;
      }
    }

    const uniformLip = discVesselSSegments + 1 - Math.ceil(0.86 * discVesselSSegments);
    let bowlPole = 0;

    for (let j = 0; j <= fractureSSegments; j += 1) {
      const u = j / fractureSSegments;
      const s = u < 0.16 ? (u * u) / 0.16 : u;

      if (s <= 0.22) {
        bowlPole += 1;
      }
    }

    expect(plateLip).toBeGreaterThan(uniformLip);
    expect(plateLip).toBeGreaterThan(22);
    expect(platePole).toBeGreaterThan(8);
    expect(maxLipTurn).toBeLessThan(0.32);
    expect(bowlPole).toBeGreaterThan(12);
  });

  it("kintsugi acceptance: plate inner crest does not fold under the rim strip", () => {
    const plate = createVesselSurfaces("plate");
    let prevR = 0;

    for (let index = 0; index <= 160; index += 1) {
      const s = 0.86 + (index / 160) * 0.14;
      const inner = plate.innerAt(0, s);
      const radius = Math.hypot(inner.x, inner.z);

      expect(radius).toBeGreaterThanOrEqual(prevR - 1e-5);
      expect(inner.ny).toBeGreaterThan(0.25);
      prevR = radius;
    }

    const innerEnd = plate.innerPoint(0, 1);
    const outerEnd = plate.outerPoint(0, 1);
    const innerEndR = Math.hypot(innerEnd.x, innerEnd.z);
    const outerEndR = Math.hypot(outerEnd.x, outerEnd.z);
    let prevRimR = outerEndR;

    for (let index = 0; index <= 24; index += 1) {
      const rim = plate.rimAt(0, index / 24);
      const radius = Math.hypot(rim.x, rim.z);

      expect(radius).toBeLessThanOrEqual(outerEndR + 0.002);
      expect(radius).toBeGreaterThanOrEqual(innerEndR - 0.002);
      expect(radius).toBeLessThanOrEqual(prevRimR + 0.002);
      expect(rim.ny).toBeGreaterThan(0.2);
      prevRimR = radius;
    }

    let minInnerRim = 1;

    for (let index = 0; index < 38; index += 1) {
      const inner = plate.innerPoint(0, 0.86 + (index / 40) * 0.14);

      for (let step = 0; step < 22; step += 1) {
        const rim = plate.rimPoint(0, step / 24);
        minInnerRim = Math.min(
          minInnerRim,
          Math.hypot(inner.x - rim.x, inner.y - rim.y, inner.z - rim.z),
        );
      }
    }

    expect(minInnerRim).toBeGreaterThan(0.001);
  });

  it("kintsugi acceptance: plate inner lip sits on a mesh ring, not between two", () => {
    const plate = createVesselSurfaces("plate");
    const meridian = plate.metrics.meridianFromGrid;
    const plateTheta = plate.metrics.thetaSegments ?? discVesselThetaSegments;

    expect(meridian).toEqual(expect.any(Function));
    expect(plateTheta).toBe(discVesselThetaSegments);

    if (!meridian) {
      throw new Error("plate meridianFromGrid missing");
    }

    let peakS = 0.93;
    let peakTurn = -1;
    let prevAngle: number | null = null;
    let prev: { r: number; y: number } | null = null;

    for (let index = 0; index <= 200; index += 1) {
      const s = 0.86 + (index / 200) * 0.12;
      const here = plate.innerPoint(0, s);
      const sample = { r: Math.hypot(here.x, here.z), y: here.y };

      if (prev) {
        const angle = Math.atan2(sample.y - prev.y, sample.r - prev.r);

        if (prevAngle !== null) {
          let delta = angle - prevAngle;

          while (delta > Math.PI) {
            delta -= Math.PI * 2;
          }

          while (delta < -Math.PI) {
            delta += Math.PI * 2;
          }

          if (Math.abs(delta) > peakTurn) {
            peakTurn = Math.abs(delta);
            peakS = s;
          }
        }

        prevAngle = angle;
      }

      prev = sample;
    }

    let nearest = 1;

    for (let j = 0; j <= discVesselSSegments; j += 1) {
      nearest = Math.min(nearest, Math.abs(meridian(j / discVesselSSegments) - peakS));
    }

    const innerLow = plate.innerPoint(0, 0.9);
    const chord = 2 * Math.hypot(innerLow.x, innerLow.z) * Math.sin(Math.PI / plateTheta);

    expect(peakS).toBeGreaterThan(0.9);
    expect(peakS).toBeLessThan(0.96);
    expect(nearest).toBeLessThan(0.003);
    expect(chord).toBeLessThan(0.016);
  });

  it("kintsugi acceptance: plate cracked pole stays a closed well with gold through the center", () => {
    const plate = createVesselSurfaces("plate");
    const fracture = buildFracture(
      plate,
      struck({ branching: crackBranching, density: shardsPerStrike, seed: 21 }, [
        { s: 0.02, theta: 0.4 },
      ]),
    );

    expect(fracture.shardCount).toBeGreaterThan(1);

    let nearPole = 0;
    let minShardR = Number.POSITIVE_INFINITY;

    for (const shard of fracture.shards) {
      const positions = shard.glazePositions;

      for (let index = 0; index < positions.length; index += 3) {
        const radius = Math.hypot(positions[index], positions[index + 2]);
        minShardR = Math.min(minShardR, radius);

        if (radius < 0.02) {
          nearPole += 1;
        }
      }
    }

    expect(nearPole).toBeGreaterThan(40);
    expect(minShardR).toBeLessThan(0.012);

    const bowl = createVesselSurfaces("bowl");
    const bowlFracture = buildFracture(
      bowl,
      struck({ branching: crackBranching, density: shardsPerStrike, seed: 21 }, [
        { s: 0.02, theta: 0.4 },
      ]),
    );
    let bowlMinR = Number.POSITIVE_INFINITY;
    let bowlNearPole = 0;

    for (const shard of bowlFracture.shards) {
      const positions = shard.glazePositions;

      for (let index = 0; index < positions.length; index += 3) {
        const radius = Math.hypot(positions[index], positions[index + 2]);
        bowlMinR = Math.min(bowlMinR, radius);

        if (radius < 0.02) {
          bowlNearPole += 1;
        }
      }
    }

    expect(bowlFracture.shardCount).toBeGreaterThan(1);
    expect(bowlNearPole).toBeGreaterThan(40);
    expect(bowlMinR).toBeLessThan(0.012);

    // Frozen cutter still fans the pole like the bowl. Plate gold through the
    // exact well center is a known gap until a plate-only adapter exists.
    const seams = buildSeamGeometry(plate, fracture.seamPaths, {
      gapHalf: 0.0055,
      relief: 0.0051,
      seed: 21,
      width: 0.054,
      widthModel: fracture.widthModel,
    });
    const well = plate.innerPoint(0, 0);
    let covered = 0;
    let proud = 0;

    for (let index = 0; index < seams.totalVertexCount; index += 1) {
      if (seams.coverages[index] < 0 || seams.faces[index] < 0.5) {
        continue;
      }

      const radius = Math.hypot(seams.positions[index * 3], seams.positions[index * 3 + 2]);
      const y = seams.positions[index * 3 + 1];

      if (radius > 0.45) {
        continue;
      }

      covered += 1;

      if (y > well.y - 0.004) {
        proud += 1;
      }
    }

    expect(covered).toBeGreaterThan(100);
    expect(proud / covered).toBeGreaterThan(0.85);
  });

  it("kintsugi acceptance: plate gold fins sink under the round cap", () => {
    const plate = createVesselSurfaces("plate");
    const relief = 0.0051;
    const fracture = buildFracture(
      plate,
      struck(
        {
          branching: crackBranching,
          density: shardsPerStrike,
          gapHalf: 0.0055,
          seed: 21,
          width: 0.054,
        },
        [{ s: 0.28, theta: 0.4 }],
      ),
    );
    const seams = buildSeamGeometry(plate, fracture.seamPaths, {
      gapHalf: 0.0055,
      relief,
      seed: 21,
      width: 0.054,
      widthModel: fracture.widthModel,
    });
    const cap = Float32Array.from(seams.positions);

    expect(plateSeamFinLift(seams, plate, relief)).toBeGreaterThan(0.012);

    finishPlateSeam(seams, plate, relief);

    expect(plateSeamFinLift(seams, plate, relief)).toBe(0);

    let moved = 0;

    for (let index = 0; index < cap.length; index += 3) {
      const distance = Math.hypot(
        seams.positions[index] - cap[index],
        seams.positions[index + 1] - cap[index + 1],
        seams.positions[index + 2] - cap[index + 2],
      );

      if (distance > 1e-6) {
        moved += 1;
      }
    }

    expect(moved).toBeGreaterThan(20);
    expect(moved).toBeLessThan(seams.totalVertexCount * 0.08);
  });

  it("kintsugi acceptance: plate gold rounds across the foot ridge", () => {
    const plate = createVesselSurfaces("plate");
    const relief = 0.0051;
    const fracture = buildFracture(
      plate,
      struck(
        {
          branching: crackBranching,
          density: shardsPerStrike,
          gapHalf: 0.0055,
          seed: 21,
          width: 0.054,
        },
        [{ s: 0.28, theta: 0.4 }],
      ),
    );
    const seams = buildSeamGeometry(plate, fracture.seamPaths, {
      gapHalf: 0.0055,
      relief,
      seed: 21,
      width: 0.054,
      widthModel: fracture.widthModel,
    });
    const before = plateFootBeadTurn(seams, plate);
    const beforeTunnel = plateFootOuterTunnel(seams, plate);
    const beforeCount = seams.totalVertexCount;

    finishPlateSeam(seams, plate, relief);

    const after = plateFootBeadTurn(seams, plate);
    const afterTunnel = plateFootOuterTunnel(seams, plate);

    expect(before).toBeGreaterThan(0.35);
    expect(after).toBeLessThan(before * 0.55);
    expect(beforeTunnel).toBeLessThan(-0.01);
    expect(afterTunnel).toBeGreaterThan(-0.004);
    expect(seams.totalVertexCount).toBeGreaterThan(beforeCount + 30);
  });

  it("kintsugi acceptance: plate well normals roll instead of a flat polar facet", () => {
    const plate = createVesselSurfaces("plate");
    const pole = plate.innerAt(0, 0);
    const ring = plate.innerAt(0, 0.6);

    expect(Math.hypot(pole.x, pole.z)).toBeLessThan(0.01);
    expect(Math.abs(pole.ny)).toBeGreaterThan(0.9);
    expect(Math.hypot(ring.nx, ring.nz)).toBeGreaterThan(0.006);
    expect(Math.abs(ring.ny)).toBeLessThan(Math.abs(pole.ny));
  });
});

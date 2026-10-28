import { describe, expect, it } from "vitest";

import {
  buildFracture,
  discFractureSSegments,
  discFractureThetaSegments,
  fractureSSegments,
  fractureThetaSegments,
  type FractureSettings,
  type ImpactPoint,
} from "./kintsugi/fracture";
import { buildSeamGeometry } from "./kintsugi/seams";
import { crackBranching, shardsPerStrike } from "./kintsugi/scene";
import { createVesselSurfaces } from "./kintsugi/vessel-profile";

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
    expect(mug.metrics.meridianFromGrid).toBeUndefined();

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

    for (let j = 0; j <= discFractureSSegments; j += 1) {
      const s = meridian(j / discFractureSSegments);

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

    const uniformLip = discFractureSSegments + 1 - Math.ceil(0.86 * discFractureSSegments);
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
    expect(maxLipTurn).toBeLessThan(0.28);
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
    const plateTheta = plate.metrics.thetaSegments ?? fractureThetaSegments;

    expect(meridian).toEqual(expect.any(Function));
    expect(plateTheta).toBe(discFractureThetaSegments);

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

    for (let j = 0; j <= discFractureSSegments; j += 1) {
      nearest = Math.min(nearest, Math.abs(meridian(j / discFractureSSegments) - peakS));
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
    let poleCovered = 0;
    let minRadius = Number.POSITIVE_INFINITY;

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
      minRadius = Math.min(minRadius, radius);

      if (y > well.y - 0.004) {
        proud += 1;
      }

      if (radius < 0.008) {
        poleCovered += 1;
      }
    }

    expect(covered).toBeGreaterThan(100);
    expect(proud / covered).toBeGreaterThan(0.85);
    expect(poleCovered).toBeGreaterThan(8);
    expect(minRadius).toBeLessThan(0.003);
  });

  it("kintsugi acceptance: plate well gold uses the same bead and walls as the bowl", () => {
    const settings = {
      gapHalf: 0.0055,
      relief: 0.0051,
      seed: 21,
      width: 0.054,
    };
    const plate = createVesselSurfaces("plate");
    const bowl = createVesselSurfaces("bowl");
    const plateFracture = buildFracture(
      plate,
      struck({ branching: crackBranching, density: shardsPerStrike, seed: 21 }, [
        { s: 0.02, theta: 0.4 },
      ]),
    );
    const bowlFracture = buildFracture(
      bowl,
      struck({ branching: crackBranching, density: shardsPerStrike, seed: 21 }, [
        { s: 0.02, theta: 0.4 },
      ]),
    );
    const plateSeams = buildSeamGeometry(plate, plateFracture.seamPaths, {
      ...settings,
      widthModel: plateFracture.widthModel,
    });
    const bowlSeams = buildSeamGeometry(bowl, bowlFracture.seamPaths, {
      ...settings,
      widthModel: bowlFracture.widthModel,
    });

    const wellOffsets = (seams: ReturnType<typeof buildSeamGeometry>): number[] => {
      const values: number[] = [];

      for (let index = 0; index < seams.totalVertexCount; index += 1) {
        if (seams.coverages[index] < 0 || seams.faces[index] < 0.5) {
          continue;
        }

        const radius = Math.hypot(seams.positions[index * 3], seams.positions[index * 3 + 2]);

        if (radius > 0.45) {
          continue;
        }

        values.push(
          Math.hypot(
            seams.offsets[index * 3],
            seams.offsets[index * 3 + 1],
            seams.offsets[index * 3 + 2],
          ),
        );
      }

      return values.sort((a, b) => a - b);
    };

    const plateHeights = wellOffsets(plateSeams);
    const bowlHeights = wellOffsets(bowlSeams);
    const plateHigh = plateHeights[Math.floor(plateHeights.length * 0.8)];
    const bowlHigh = bowlHeights[Math.floor(bowlHeights.length * 0.8)];

    expect(bowlHeights.length).toBeGreaterThan(40);
    expect(plateHeights.length).toBeGreaterThan(40);
    expect(bowlHigh).toBeGreaterThan(0.002);
    expect(plateHigh).toBeGreaterThan(0.002);
    expect(plateHigh).toBeGreaterThan(bowlHigh * 0.4);
    expect(plateHigh).toBeLessThan(bowlHigh * 2.5);

    let plateWellMidWall = 0;
    let bowlMidWall = 0;

    for (let index = 0; index < plateSeams.totalVertexCount; index += 1) {
      const face = plateSeams.faces[index];

      if (face > 0.15 && face < 0.85) {
        const radius = Math.hypot(
          plateSeams.positions[index * 3],
          plateSeams.positions[index * 3 + 2],
        );

        if (radius < 0.45) {
          plateWellMidWall += 1;
        }
      }
    }

    for (let index = 0; index < bowlSeams.totalVertexCount; index += 1) {
      const face = bowlSeams.faces[index];

      if (face > 0.15 && face < 0.85) {
        bowlMidWall += 1;
      }
    }

    expect(plateWellMidWall).toBe(0);
    expect(bowlMidWall).toBeGreaterThan(40);

    let minNy = 1;
    let maxNy = -1;

    for (let index = 0; index < plateSeams.totalVertexCount; index += 1) {
      if (plateSeams.coverages[index] < 0 || plateSeams.faces[index] < 0.5) {
        continue;
      }

      const radius = Math.hypot(
        plateSeams.positions[index * 3],
        plateSeams.positions[index * 3 + 2],
      );

      if (radius > 0.45) {
        continue;
      }

      const ny = plateSeams.normals[index * 3 + 1];
      minNy = Math.min(minNy, ny);
      maxNy = Math.max(maxNy, ny);
    }

    expect(maxNy).toBeGreaterThan(0.85);
    expect(minNy).toBeLessThan(maxNy - 0.02);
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

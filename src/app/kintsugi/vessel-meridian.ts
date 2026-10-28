type ProfilePoint = { r: number; y: number };
type ProfileSample = (s: number) => ProfilePoint;

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function turningWeights(sample: ProfileSample, count: number): Float64Array {
  const last = count - 1;
  const angles = new Float64Array(count);

  for (let index = 0; index < count; index += 1) {
    const a = sample(Math.max(0, (index - 1) / last));
    const b = sample(Math.min(1, (index + 1) / last));
    angles[index] = Math.atan2(b.y - a.y, b.r - a.r);
  }

  const weights = new Float64Array(count);

  for (let index = 0; index < count; index += 1) {
    const before = angles[Math.max(0, index - 1)];
    const after = angles[Math.min(last, index + 1)];
    let delta = after - before;

    while (delta > Math.PI) {
      delta -= Math.PI * 2;
    }

    while (delta < -Math.PI) {
      delta += Math.PI * 2;
    }

    weights[index] = Math.abs(delta);
  }

  return weights;
}

function peakTurnS(weights: Float64Array, last: number, lo: number, hi: number): number {
  let bestS = (lo + hi) * 0.5;
  let best = -1;

  for (let index = 0; index <= last; index += 1) {
    const s = index / last;

    if (s < lo || s > hi || weights[index] <= best) {
      continue;
    }

    best = weights[index];
    bestS = s;
  }

  return bestS;
}

function pinWarp(raw: (u: number) => number, pins: readonly number[], gridCount: number): (u: number) => number {
  const values = new Float64Array(gridCount + 1);

  for (let j = 0; j <= gridCount; j += 1) {
    values[j] = raw(j / gridCount);
  }

  const used = new Set<number>();

  for (const pin of pins) {
    let best = 1;
    let bestDelta = Number.POSITIVE_INFINITY;

    for (let j = 1; j < gridCount; j += 1) {
      if (used.has(j)) {
        continue;
      }

      const delta = Math.abs(values[j] - pin);

      if (delta < bestDelta) {
        bestDelta = delta;
        best = j;
      }
    }

    values[best] = pin;
    used.add(best);
  }

  for (let j = 1; j <= gridCount; j += 1) {
    if (values[j] < values[j - 1]) {
      values[j] = values[j - 1];
    }
  }

  for (let j = gridCount - 1; j >= 0; j -= 1) {
    if (values[j] > values[j + 1]) {
      values[j] = values[j + 1];
    }
  }

  values[0] = 0;
  values[gridCount] = 1;

  return (u: number): number => {
    const x = clamp01(u) * gridCount;
    const index = Math.min(gridCount - 1, Math.floor(x));
    const mix = x - index;

    return values[index] * (1 - mix) + values[index + 1] * mix;
  };
}

// Inverse-CDF warp: keep a quadratic well/pole band, then spend the remaining
// rings where the inner/outer silhouette turns (foot, recess, bullnose).
export function createMeridianFromGrid(
  sampleOuter: ProfileSample,
  sampleInner: ProfileSample,
  gridCount: number,
): (u: number) => number {
  const poleU = 0.16;
  const poleS = 0.2;
  const samples = 257;
  const last = samples - 1;
  const outerTurn = turningWeights(sampleOuter, samples);
  const innerTurn = turningWeights(sampleInner, samples);
  const innerLipS = peakTurnS(innerTurn, last, 0.88, 0.96);
  const outerLipS = peakTurnS(outerTurn, last, 0.94, 1);
  const outerUnderS = peakTurnS(outerTurn, last, 0.86, 0.93);
  const footS = peakTurnS(outerTurn, last, 0.4, 0.52);
  const wellS = peakTurnS(innerTurn, last, 0.5, 0.66);
  const cdf: number[] = [];
  const sAt: number[] = [];
  let integral = 0;

  for (let index = 0; index <= last; index += 1) {
    const s = index / last;

    if (s < poleS) {
      continue;
    }

    const lip = s >= 0.86 ? 2.2 : 1;
    const recess = s >= 0.52 && s <= 0.64 ? 1.5 : 1;
    // Put a real edge loop on the inner lip so the intended corner is a clean
    // circle, not a zigzag of triangle hypotenuses between two rings.
    const innerLip = Math.abs(s - innerLipS) < 0.02 ? 5 : 1;
    // The outer lip-to-wall roll and the wall-to-underside roll are the tight
    // Catmull-Clark corners. Boost one feature at a time. Multiplying these
    // peaks spent every ring on the rim and chorded out the foot and the well.
    const outerLip = Math.abs(s - outerLipS) < 0.012 ? 8 : Math.abs(s - outerLipS) < 0.028 ? 3 : 1;
    const outerUnder = Math.abs(s - outerUnderS) < 0.012 ? 8 : Math.abs(s - outerUnderS) < 0.028 ? 3 : 1;
    const foot = Math.abs(s - footS) < 0.014 ? 7 : Math.abs(s - footS) < 0.032 ? 3 : 1;
    const well = Math.abs(s - wellS) < 0.016 ? 6 : Math.abs(s - wellS) < 0.034 ? 2.5 : 1;
    const feature = Math.max(innerLip, outerLip, outerUnder, foot, well);
    const weight = 0.55 + Math.max(outerTurn[index], innerTurn[index]) * lip * recess * feature;

    integral += weight;
    cdf.push(integral);
    sAt.push(s);
  }

  const total = cdf[cdf.length - 1] || 1;
  const lutSize = 256;
  const lut = new Float64Array(lutSize + 1);
  lut[0] = poleS;
  lut[lutSize] = 1;

  for (let slot = 1; slot < lutSize; slot += 1) {
    const target = (slot / lutSize) * total;
    let lo = 0;
    let hi = cdf.length - 1;

    while (lo < hi) {
      const mid = (lo + hi) >> 1;

      if (cdf[mid] < target) {
        lo = mid + 1;
      } else {
        hi = mid;
      }
    }

    const index = Math.max(1, lo);
    const prev = cdf[index - 1];
    const span = cdf[index] - prev || 1;
    const t = (target - prev) / span;
    lut[slot] = sAt[index - 1] * (1 - t) + sAt[index] * t;
  }

  const raw = (u: number): number => {
    const clamped = clamp01(u);

    if (clamped <= poleU) {
      const t = clamped / poleU;

      return poleS * t * t;
    }

    const x = ((clamped - poleU) / (1 - poleU)) * lutSize;
    const index = Math.min(lutSize - 1, Math.floor(x));
    const mix = x - index;

    return lut[index] * (1 - mix) + lut[index + 1] * mix;
  };

  return pinWarp(
    raw,
    [
      footS - 0.016,
      footS - 0.006,
      footS,
      footS + 0.006,
      footS + 0.016,
      wellS - 0.012,
      wellS,
      wellS + 0.012,
      innerLipS - 0.008,
      innerLipS,
      innerLipS + 0.008,
      outerUnderS - 0.01,
      outerUnderS - 0.004,
      outerUnderS,
      outerUnderS + 0.004,
      outerUnderS + 0.01,
      outerLipS - 0.01,
      outerLipS - 0.004,
      outerLipS,
      outerLipS + 0.004,
      outerLipS + 0.01,
    ],
    gridCount,
  );
}

// Inverse-CDF warp for a tall lathe. A short quadratic fan closes the flat
// underside disc; the remaining rings follow silhouette turning so the foot
// lip, shoulder, and bullnose are not a handful of long chords.
export function createTurnMeridian(
  sampleOuter: ProfileSample,
  sampleInner: ProfileSample,
  gridCount: number,
): (u: number) => number {
  const poleU = 0.11;
  const poleS = 0.095;
  const samples = 257;
  const last = samples - 1;
  const outerTurn = turningWeights(sampleOuter, samples);
  const innerTurn = turningWeights(sampleInner, samples);
  const footS = peakTurnS(outerTurn, last, 0.1, 0.22);
  const shoulderS = peakTurnS(outerTurn, last, 0.72, 0.92);
  const lipS = peakTurnS(outerTurn, last, 0.94, 1);
  const innerLipS = peakTurnS(innerTurn, last, 0.92, 1);
  const cdf: number[] = [];
  const sAt: number[] = [];
  let integral = 0;

  for (let index = 0; index <= last; index += 1) {
    const s = index / last;

    if (s < poleS) {
      continue;
    }

    const turn = Math.max(outerTurn[index], innerTurn[index]);
    const footBand = s >= footS - 0.04 && s <= footS + 0.03 ? 0.9 : 0;
    const lipBand = s >= 0.94 ? 1.6 : 0;
    const roll = s >= 0.985 ? 3.4 : 0;
    const footPeak = Math.abs(s - footS) < 0.012 ? 1.2 : 0;
    const lipPeak = Math.abs(s - lipS) < 0.012 || Math.abs(s - innerLipS) < 0.012 ? 1.4 : 0;
    // Standing wall has almost no turning, so a pure turn-weighted CDF starved
    // the belly. Fracture cracks then ran as long chords and the gold followed
    // those kinks. Keep a floor of rings on the wall; lip/foot peaks still win.
    const wall = s > 0.22 && s < 0.92 ? 0.5 : 0;
    const weight = 0.24 + turn * 2.4 + footBand + lipBand + roll + footPeak + lipPeak + wall;

    integral += weight;
    cdf.push(integral);
    sAt.push(s);
  }

  const total = cdf[cdf.length - 1] || 1;
  const lutSize = 256;
  const lut = new Float64Array(lutSize + 1);

  lut[0] = poleS;
  lut[lutSize] = 1;

  for (let slot = 1; slot < lutSize; slot += 1) {
    const target = (slot / lutSize) * total;
    let lo = 0;
    let hi = cdf.length - 1;

    while (lo < hi) {
      const mid = (lo + hi) >> 1;

      if (cdf[mid] < target) {
        lo = mid + 1;
      } else {
        hi = mid;
      }
    }

    const index = Math.max(1, lo);
    const prev = cdf[index - 1];
    const span = cdf[index] - prev || 1;
    const t = (target - prev) / span;

    lut[slot] = sAt[index - 1] * (1 - t) + sAt[index] * t;
  }

  const raw = (u: number): number => {
    const clamped = clamp01(u);

    if (clamped <= poleU) {
      const t = clamped / poleU;

      return poleS * t * t;
    }

    const x = ((clamped - poleU) / (1 - poleU)) * lutSize;
    const index = Math.min(lutSize - 1, Math.floor(x));
    const mix = x - index;

    return lut[index] * (1 - mix) + lut[index + 1] * mix;
  };

  return pinWarp(
    raw,
    [footS, shoulderS, innerLipS, 0.94, 0.97, 0.99, 0.997],
    gridCount,
  );
}

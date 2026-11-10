---
name: lathe-ring-budget
description: >-
  Allocates lathe mesh rings so smoothing one vessel corner keeps the foot,
  well, wall, shoulder, and lip. Use when a plate, vase, mug, or bowl corner
  looks faceted or hard-edged, when matching a Blender vessel cross-section,
  or when editing vessel-meridian.ts, vessel-lathe-knots.ts, vessel-profile.ts,
  or a vessel silhouette test.
---

# Lathe ring budget

Knots (or the analytic bowl profile) define the silhouette. The meridian warp decides whether those features survive as mesh. A faceted lip is often a ring-budget bug: the hottest corner took every sample, and some other feature became one long chord.

## Which sampler

| Vessel | Silhouette | Ring map |
| --- | --- | --- |
| Plate | `plateOuter` / `plateInner` in `vessel-lathe-knots.ts` | `createMeridianFromGrid` in `vessel-meridian.ts` (`discVesselSSegments`) |
| Vase | `vaseOuter` / `vaseInner` | `createTurnMeridian` |
| Mug | `mugOuter` / `mugInner`, the Blender "Mug" subdivision section with the handle cut away | `createMugMeridian` (`mugVesselSSegments`) |
| Bowl | Analytic arcs in `vessel-profile.ts`. The lip is the Hermite `rimCurve`. | No `meridianFromGrid`. Pole packing is `warpMeridian`. Lip rings are `rimStripSteps` on the bowl surfaces, read by `emitRimStrip`. Do not route the bowl through the plate warp. |

`createLatheVesselSurfaces` in `vessel-lathe.ts` is the switch.

## Fix a faceted corner

1. Name the corner you were asked to smooth, then name every other feature on that vessel: foot, well floor, well step, wall, shoulder, underside roll, lip.
2. Sample the silhouette against the reference section (live Blender cross-section, or the knot comments that record it). If the polyline already matches, leave the knots alone.
3. Walk `meridian(index / segments)` and count rings in each feature band, including bands you were not asked to touch. A missing feature is a jump in `s`. On the plate, no chord may be `>= 0.05` in `s`.
4. Edit only the warp for that vessel:
   - Keep a weight floor on flat spans (well floor, foot span, straight wall). Turn-only weights starve them.
   - Combine named-feature boosts with `Math.max` or by adding small terms. Multiplying two peaks lets one corner take the budget. That is what flattened the plate foot and well.
   - Find each feature with `peakTurnS` on that vessel's own samples. Plate `s` windows do not transfer to the vase.
   - Pass a tight neighborhood around each named turn to `pinWarp` (the peak, plus samples just before and after) so the inverse-CDF cannot skip it.
5. Extend the silhouette test for the bands you did not touch. Plate: `kintsugi-plate-profile.test.ts` (`footRings`, `wellFloor`, `wellRise`, `lipRings`, `underRings`). Vase: `kintsugi-vase-profile.test.ts` (`footRings`, `bellyRings`, `lipRings`). Mug: `kintsugi-mug-profile.test.ts` (`footRings`, `wellRings`, `wallRings`, `lipRings`). A smoother target corner is a regression when any untouched band loses rings.

## Plate failure

`createMeridianFromGrid` multiplied `outerLip * outerUnder * innerLip`. With `discVesselSSegments` at 104, that spent the rim (`s > 0.88`) and jumped from about `s = 0.38` to `s = 0.74` in one chord. The foot (`s ≈ 0.42–0.52`) and the well step (`s ≈ 0.52–0.66`) were still in the knots and gone from the mesh. The repair is `Math.max(innerLip, outerLip, outerUnder, foot, well)`, a `0.55` floor, and `pinWarp` anchors on the foot and the well.

The vase already has the same lesson: `createTurnMeridian` adds a wall floor because a pure turn-weighted CDF chorded the belly and the gold followed those kinks.

The mug knots are the subdivided Blender section, not a six-point sketch. `createMugMeridian` keeps a floor on the recess and the wall, and a wide boost across the foot fillet (`s ≈ 0.22–0.27`) and the rise into the wall. A peak only on the contact leaves that rise as one chord.

## Bowl lip

The pointed tips are not a knot problem. `rimCurve` is already a smooth roll; `emitRimStrip` was drawing it as two chords, and the outer one met the wall at about 1.35 rad. Leave `warpMeridian`, the analytic profile, and the gold sampler in `seams.ts` alone. Set `rimStripSteps` on the bowl surfaces until every chord turn is under 0.24 rad, and let the rim wall use those same `t` samples. Do not raise the shared default: plate, vase, and mug lips stay on two chords. Do not give the bowl `gridMeridian`.

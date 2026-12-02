export const discVesselThetaSegments = 400;
export const discVesselSSegments = 104;
export const vaseVesselSSegments = 96;
export const mugVesselSSegments = 96;
// The shared seam grid runs 224 rows over a bowl-length meridian (~1.3 world),
// ~0.006 per row. The vase meridian is ~3.8 and its s is not arc length: the
// body runs ~3.8 world per unit s but the shoulder into the neck runs ~7.2.
// At 224 rows a bead was ~1.5 rows wide and blurred flat; at 640 the body is
// fixed. 1280 (shoulder at the bowl's density) was tried and did not change the
// shoulder strip, so the extra cost is not spent.
export const vaseSeamRowCount = 640;
// The mug's gold is scaled by its body radius (0.45, see seamVesselScale in
// scene.ts), so a bead is ~0.45x the bowl's width. 224 rows over its 1.12
// meridian left ~3.4 rows across a bead against the bowl's ~6; double them to
// keep the bowl's rows-per-bead so the dome is not blurred flat.
export const mugSeamRowCount = 448;

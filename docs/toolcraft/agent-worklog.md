# Implementation Worklog

This file records product decisions and the evidence behind them.

## Status

Mode: product

The app is the Digital Kintsugi visualizer: a procedural 3D porcelain vessel that
shatters into Voronoi shards and is repaired with raised metallic gold seams,
rendered live in three.js WebGL with turntable playback and PNG/video export.

## Decisions

### Renderer

- Decision: Custom three.js WebGL renderer (explicit `webgl2` context) drawing a
  procedural lathe-generated bowl, per-shard fracture meshes with bisque fracture
  walls, and swept gold seam ribbons; PMREM RoomEnvironment reflections with ACES
  tone mapping and a baked contact-shadow disc instead of shadow maps.
- Reason: The request requires real mesh fracture (not textures), specular gold
  highlights, and an orbitable 3D object; only a WebGL scene renderer satisfies
  that, and baked shadows keep frame gaps inside budget on software WebGL.
- Evidence: src/app/kintsugi/scene.ts, src/app/kintsugi/stage.ts,
  src/app/kintsugi/fracture.ts, src/app/kintsugi/seams.ts,
  src/app/kintsugi/vessel-profile.ts, rendererPipeline in
  src/app/app-performance.ts.

### Timeline

- Decision: Enable playback timeline (8 s loop). Playback progress drives the
  turntable yaw (`turntableYaw(progress, easing)`), and video export derives its
  frame timestamps from the same timeline so the exported turntable matches the
  preview loop exactly.
- Reason: The product has a canonical looping animation (the turntable) and a
  turntable video export; a playback timeline is the contract surface for both.
- Evidence: appSchema.panels.timeline in src/app/app-schema.ts, turntableYaw in
  src/app/kintsugi/scene.ts, getKintsugiVideoFramePlan in
  src/app/kintsugi/video-export.ts, appTransferMode loop proof rows in
  src/app/app-acceptance-data.ts.

### Layers

- Decision: No layers panel.
- Reason: The product edits exactly one entity (the vessel); shards and seams are
  derived geometry states of that entity, not independently editable layers.
- Evidence: appSchema.panels.layers is omitted in src/app/app-schema.ts.

### Controls

- Decision: Group controls by product entity and workflow stage: Glaze,
  Fracture (with the Reset vessel action; breaking itself is a canvas click on
  the bowl, not a control), Gold Seam, Turntable,
  Orientation, Background, Image Export, Video Export, plus sticky export
  actions. Fracture density uses a discrete slider (24 markers) because each
  step is a distinct shard-count workload.
- Reason: Each section maps to a visible region of the output; fracture inputs
  rebuild geometry while glaze/seam/orientation inputs are material or transform
  updates, and the grouping keeps that cost boundary legible.
- Evidence: src/app/app-schema.ts sections, kintsugiTargets in
  src/app/kintsugi/kintsugi-values.ts, appControlSectionInventory in
  src/app/app-acceptance-data.ts.

### Export

- Decision: PNG/JPG still export renders an offline export session (separate
  renderer, own PMREM environment) at the selected export resolution; video
  export encodes timeline-timed frames through WebCodecs VideoEncoder into
  mp4-muxer/webm-muxer with a codec capability fallback chain.
- Reason: Render targets cannot cross WebGL contexts, so exports need their own
  environment map; WebCodecs is the only in-browser path that hits the 8 s
  export budget at 1080p while honoring timeline timing.
- Evidence: src/app/kintsugi/png-export.ts, src/app/kintsugi/video-export.ts,
  createExportSession in src/app/kintsugi/scene.ts, export scenarios in
  src/app/app-performance.ts.

### Performance

- Decision: Render-on-demand tick loop (render only on state, transition, or
  camera change), renderScale default 1, no shadow-map passes, no clearcoat,
  bounded fracture rebuild (≤28 shards, 144×64 param grid), and wall-clock
  anchored transitions so animations complete on time under slow rendering.
- Reason: The verification browser uses software WebGL (~70 ms per 1080p frame
  measured); staying inside the 120 ms frame-gap cap requires shedding every
  optional raster pass and keeping geometry rebuilds off the interaction path.
- Evidence: src/app/app-performance.ts budgets and workloadTargets,
  src/app/kintsugi-performance-product.test.ts rebuild timings, and Playwright
  frame-gap measurements against the dev server (83 ms median at 1080p on
  software WebGL).

## Decision Trail

### Iteration - Restore seams to the 9:41 pre-foot snapshot

- Request: The 5:22 well-gold restore was not far enough back. Wall
  seams were correct in the 9:41 AM thread (clay-body wipe plan, before
  any foot code). Revert to that point so foot work can start over.
- Task type: Renderer restore / visual mismatch rollback (Tier 3).
- User-visible result: Gold wall beads are the 9:41 `buildGrid` seams
  again. No wiped-foot material group, no `wipedFootS`, no foot-pad skip
  in gold. Glaze UV work from Oct 26 is kept. Bisque crack walls are
  cream `#e6dcc8`.
- Source/reference checked: Agent thread
  `724d06cc-da0a-4917-98e8-be30b459ee7f` (9:41 AM clay-body reply);
  Cursor checkpoints `6c4c12a8` (Oct 26 17:08 scene/glaze), `2ae1131b`
  (Oct 26 14:31 seams/lathe), `3ae7328f` files/seams.ts (17:00 start =
  untouched 9:41 seams), `947b3fbe` files/vessel-profile.ts with
  `wipedFootS` stripped.
- Reference inputs: User paste of the 9:41 clay-body wipe reply.
- Docs/contracts read: AGENTS.md, workflow.md, runtime-boundary.md,
  core/performance.md, decision-contract.md, renderer-technique.md,
  performance.md, acceptance-testing.md, kintsugi-well-gold.
- Contract rules applied: `acceptance-product-observable`,
  `renderer-technique-inventory`, `workflow-required`.
- Decision: Reconstruct the last pre-9:43 tree from checkpoints. Delete
  `wiped-foot.ts`, `surface-textures.ts`, and the foot tests. Put
  procedural maps back in `stage.ts`. Outer skin is glaze+bisque only.
- Alternatives rejected: Another in-place foot/seam patch (already
  failed); restoring only `seams.ts` from 5:22 (that file already had
  foot-pad comments); restoring git HEAD (too old; loses glaze UV).
- State/output mapping: Strike → `buildFracture` glaze/bisque groups →
  `buildSeamGeometry` `buildGrid` caps → gold mesh. No third foot group.
- Files changed: src/app/kintsugi/seams.ts, scene.ts, fracture.ts,
  stage.ts, vessel-profile.ts, vessel-lathe.ts, glaze-library.ts;
  plate/vase/glaze-uv tests; docs/kintsugi-spec.md;
  docs/toolcraft/agent-worklog.md; well-gold skill. Deleted
  wiped-foot.ts, surface-textures.ts, wiped-foot and foot-gold tests.
- Verification: Targeted vitest on seam/profile/glaze-uv tests; browser
  check of a cracked bowl wall seam.
- Skipped checks: Full `verify:perf` / `verify:final`. This is a restore
  to a known-good renderer snapshot, not first-working delivery or a
  performance complaint.
- Risks: Foot work is fully undone, including the cream `#F6F3EE` clay
  wipe. Restart that as an isolated material change that does not edit
  `seams.ts`.

### Iteration - Vase glazed ceramic pole pinch

- Request: Extreme pinching at the vase top and base on glazed ceramic;
  the middle looks good.
- Task type: Renderer visual mismatch / glaze UV (Tier 3).
- User-visible result: Form → Vase + Glazed keeps the belly pour. The
  underside and well are a polar disc (no starburst). Wall grain stays
  square on the neck and foot instead of fanning to a point. Bowl glazed
  ceramic is unchanged.
- Source/reference checked: User stills of the underside starburst (red X)
  and three-quarter pinching arrows; kintsugi-glaze-uv (floor = polar disc,
  wall = cylindrical belt); cylindricalUnwrapUvs comments on u=theta shear.
- Reference inputs: Chat screenshots of the vase underside with a red X
  and the standing wall with "pinching" labeled at neck and foot.
- Docs/contracts read: AGENTS.md, workflow.md, decision-contract.md,
  runtime-boundary.md, core/performance.md, renderer-technique.md,
  performance.md, component-rules.md, acceptance-testing.md,
  kintsugi-glaze-uv, systematic-debugging, writing-plans, threejs-materials.
- Contract rules applied: `acceptance-product-observable`,
  `renderer-technique-inventory`, `workflow-required`.
- Decision: Vase/mug glazed ceramic uses the island mix: polar disc on the
  floors, uv1 cylindrical on the wall. Wall v is ∫ ds/r along the meridian
  so texel aspect stays square where radius shrinks. `formUnwrapOffset`
  0.601 parks the pour at the belly after that integral. One wrap stays.
- Alternatives rejected: Height-v everywhere (middle good, poles shear);
  Mercator-of-radius (belly stall and mirrored pour); mixing disagreeing
  charts in the fragment (ghosts); triplanar (same ghosting); fewer than
  one wrap at the neck (cannot close).
- State/output mapping: `vessel.form` vase + glazed-ceramic → island
  shader (uv0 polar floors, uv1 conformal cylinder) + `glazeIslandFlags`
  + `formUnwrapOffset` 0.601.
- Files changed: src/app/kintsugi/glaze-disc-uv.ts,
  src/app/kintsugi/glaze-island-shader.ts, src/app/kintsugi/glaze-library.ts,
  src/app/kintsugi/scene.ts, src/app/kintsugi-plate-glaze-uv.test.ts,
  docs/kintsugi-spec.md, docs/toolcraft/agent-worklog.md.
- Verification: Targeted `kintsugi-plate-glaze-uv`. Agent browser Form →
  Vase, Glazed: underside is a disc crop not a starburst; wall tapers are
  finer but square; pour still at the belly. Bowl Glazed still Mercator.
- Skipped checks: full `verify:perf` (UV bake, not workload).
  `verify:quick` still fails on pre-existing line-budget giants.
- Risks: 1 wrap at the neck is still ~2.5× finer than the belly; that is
  circumference, not a pole singularity. The floor/wall crease is a hard
  chart join (same as disc glazes). Mug ceramic now uses polar floors too.

### Iteration - Vase glazed ceramic pour at the belly

- Request: Glazed ceramic on the vase looks like 4 wraps; what would
  decreasing wraps do to the mid-body stretch? Prefer the dark pour closer
  to the widest part, not repeating on the vertical face.
- Task type: Renderer visual mismatch / glaze UV (Tier 3).
- User-visible result: Form → Vase + Glazed shows one pour ring at the belly.
  The mid-body smear is gone. Bowl glazed ceramic is unchanged (4 wraps,
  Mercator-of-radius).
- Source/reference checked: User stills of the belly smear and the lower-wall
  pour; Poliigon 10828 pour row at ~V 0.30; vase outer knots (belly y≈2.00,
  r=1; lip y≈2.88).
- Reference inputs: Chat screenshots of the vase with the mid-band circled
  and the lower pour arrowed; glaze UV inventory table (uv1 cylindrical,
  tiling 0.8333 → 4 wraps, unwrapOffset −0.426).
- Docs/contracts read: AGENTS.md, workflow.md, decision-contract.md,
  runtime-boundary.md, core/performance.md, renderer-technique.md,
  performance.md, component-rules.md, acceptance-testing.md,
  kintsugi-glaze-uv, systematic-debugging, writing-plans, threejs-materials,
  threejs-textures.
- Contract rules applied: `acceptance-product-observable`,
  `renderer-technique-inventory`, `workflow-required`.
- Decision: Vase uv1 measures v in world Y, not xz-radius. `formTiling`
  0.2083 snaps to 1 wrap; `formUnwrapOffset` 0.46 parks the pour at the
  belly without crossing V=0 on the wall. Bowl keeps tiling 0.8333 and
  offset −0.426.
- Alternatives rejected: Only lowering wraps on Mercator-of-radius (belly
  still stalls; same radius still mirrors the pour); 2 wraps + height-v
  (wall span 0.92 tiles starting at −0.42 still crosses V=0, second dark
  ring); mixing two charts (ghosts).
- State/output mapping: `vessel.form` vase + glazed-ceramic → height-v
  uv1 bake + `glazeTilingForForm` / `glazeUnwrapOffsetForForm` →
  `texture.repeat` / `texture.offset`.
- Files changed: src/app/kintsugi/glaze-library.ts, src/app/kintsugi/scene.ts,
  src/app/kintsugi-plate-glaze-uv.test.ts, docs/kintsugi-spec.md,
  docs/toolcraft/agent-worklog.md.
- Verification: Targeted `kintsugi-plate-glaze-uv`. Agent browser Form →
  Vase, Glazed. Bowl Glazed still uses the bowl unwrap.
- Skipped checks: full `verify:perf` (UV bake/repeat, not workload).
  `verify:quick` still fails on pre-existing line-budget giants.
- Risks: One wrap makes the unique tile larger around the belly; the region
  below the pour is the darker lower third of the map, so the foot reads
  darker than the shoulder. Mug still uses Mercator-of-radius.

### Iteration - Vase disc glazes at 3/2 wraps

- Request: Try 3 wraps for terrazzo and speckled ceramic and 2 wraps for marble.
- Task type: Renderer visual mismatch / glaze scale (Tier 3).
- User-visible result: Form → Vase terrazzo and speckle wrap three times;
  marble wraps twice. Mug stays two. Bowl/plate unchanged.
- Source/reference checked: Live two-wrap stills; glaze-uv seam rule
  (`12 * tiling / 3` integer).
- Reference inputs: User request after the two-wrap pass.
- Docs/contracts read: AGENTS.md, workflow.md (already read this session),
  kintsugi-glaze-uv.
- Contract rules applied: `acceptance-product-observable`,
  `renderer-technique-inventory`, `workflow-required`.
- Decision: Vase `formTiling` 0.75 for speckle/terrazzo (3 wraps) and 0.5 for
  marble (2 wraps). Both stay on the 0.25 tiling grid so the strip still closes.
- Alternatives rejected: Keeping 2/1 from the last pass (user asked to step
  up); 4–6 wraps (original wallpaper).
- State/output mapping: `vessel.form` vase + disc glaze → `formTiling` →
  `texture.repeat`.
- Files changed: src/app/kintsugi/glaze-library.ts,
  src/app/kintsugi-plate-glaze-uv.test.ts, docs/kintsugi-spec.md,
  docs/toolcraft/agent-worklog.md.
- Verification: Targeted `kintsugi-plate-glaze-uv`. Agent browser Form → Vase
  terrazzo, speckle, marble.
- Skipped checks: full `verify:perf` (repeat scalar only).
- Risks: Three wraps can show a period if you hunt; still half the original
  terrazzo count.

### Iteration - Vase terrazzo and speckle at two wraps

- Request: Try two wraps instead of one. Terrazzo and speckled ceramic do not
  look good with a single wrap.
- Task type: Renderer visual mismatch / glaze scale (Tier 3).
- User-visible result: Form → Vase terrazzo and speckle wrap twice around the
  wall. Marble stays one wrap. Mug stays two. Bowl/plate unchanged.
- Source/reference checked: Live vase stills after the 1-wrap pass; glaze-uv
  seam rule (`12 * tiling / 3` must be integer).
- Reference inputs: User note that one wrap is too coarse on terrazzo and
  speckle.
- Docs/contracts read: AGENTS.md, workflow.md, decision-contract.md,
  runtime-boundary.md, renderer-technique.md (already read this session),
  kintsugi-glaze-uv.
- Contract rules applied: `acceptance-product-observable`,
  `renderer-technique-inventory`, `workflow-required`.
- Decision: Raise vase `formTiling` to 0.5 for speckled-ceramic and terrazzo
  (2 wraps). Leave marble at 0.25 (veins already read as one unique map).
- Alternatives rejected: Two wraps on marble as well (user only rejected the
  chip glazes); back to 4–6 wraps (wallpaper returns).
- State/output mapping: `vessel.form` vase + speckle/terrazzo → tiling 0.5 →
  `texture.repeat`.
- Files changed: src/app/kintsugi/glaze-library.ts,
  src/app/kintsugi-plate-glaze-uv.test.ts, docs/kintsugi-spec.md,
  docs/toolcraft/agent-worklog.md.
- Verification: Targeted `kintsugi-plate-glaze-uv`. Agent browser Form → Vase
  terrazzo and speckle.
- Skipped checks: full `verify:perf` (repeat scalar only).
- Risks: Two wraps can still show a paired sparse patch 180° apart.

### Iteration - Disc glazes stop wallpapering the vase

- Request: Terrazzo/speckle/marble on the vase show repeating less-dense
  patches. Can that be counteracted?
- Task type: Renderer visual mismatch / glaze scale (Tier 3).
- User-visible result: Form → Vase on those three glazes shows the unique tile
  once around the wall; mug twice. Bowl and plate chip size unchanged.
- Source/reference checked: User still of vase terrazzo with circled sparse
  repeats; glaze-uv skill (do not blend disagreeing charts); cylindrical strip
  bakes 12 turns so `texture.repeat` still closes.
- Reference inputs: Chat screenshot of vase terrazzo with four circled sparse
  clusters.
- Docs/contracts read: AGENTS.md, workflow.md, decision-contract.md,
  runtime-boundary.md, renderer-technique.md, core/performance.md,
  kintsugi-glaze-uv, threejs-materials, threejs-textures, systematic-debugging,
  writing-plans.
- Contract rules applied: `acceptance-product-observable`,
  `renderer-technique-inventory`, `workflow-required`.
- Decision: Keep the polar-floor / cylindrical-wall charts. Lower disc
  `formTiling` on vase to 0.25 (1 wrap) and mug to 0.5 (2 wraps). Those values
  keep `12 * tiling / 3` integer so the back cut still matches. Do not mix two
  UV offsets (ghosts) and do not change bowl-arc unwrap.
- Alternatives rejected: Texture bombing / dual-sample blend (ghosting, extra
  fetches); ClampToEdge (stretches the tile edge); one shared form scale for
  all three presets (cannot keep 4, 5, and 6 wraps all integer below 1×);
  lowering bowl/plate tiling (those forms are not wallpapered).
- State/output mapping: `vessel.form` vase/mug + disc glaze →
  `glazeTilingForForm` → `texture.repeat` on the loaded PBR maps.
- Files changed: src/app/kintsugi/glaze-library.ts, src/app/kintsugi/scene.ts,
  src/app/kintsugi-plate-glaze-uv.test.ts, docs/kintsugi-spec.md,
  docs/toolcraft/agent-worklog.md.
- Verification: Targeted `kintsugi-plate-glaze-uv`. Agent browser Form → Vase
  terrazzo/speckle/marble. Skipped full `verify:perf` (repeat scalar only).
- Skipped checks: full `verify:perf` (post-first-working; UV repeat, not
  workload). `verify:quick` still fails on pre-existing line-budget giants.
- Risks: Vase chips read larger than the bowl. If that is too coarse, step
  vase tiling to 0.5 (2 wraps) without reopening the seam.

### Iteration - Vase break seams follow well-gold

- Request: Did the vase break mapping use the well-gold rule? The vase seam has
  many defects when it breaks.
- Task type: Renderer geometry / visual mismatch (Tier 3).
- User-visible result: Form → Vase repair gold is the bowl cap in the crack, not
  a lathe-ribbed ridge. Floor crack-fill walls are omitted; standing-wall and
  lip walls stay. Belly cracks follow the wall instead of long chords.
- Source/reference checked: `.cursor/rules/kintsugi-well-gold.mdc`; worklog
  note that vase/mug still emitted well walls (`poleSampling: cap`); live vase
  strike (faceted ridge, stair-step belly cracks); plate well skip at `s < 0.82`.
- Reference inputs: Live Form → Vase strike stills before/after; well-gold rule;
  prior plate well-gold stills (bowl cap, no floor ribs).
- Docs/contracts read: AGENTS.md, workflow.md, decision-contract.md,
  runtime-boundary.md, core/performance.md, renderer-technique.md,
  component-rules.md, acceptance-testing.md, performance.md, systematic-debugging,
  writing-plans, kintsugi-well-gold, kintsugi-glaze-uv.
- Contract rules applied: `acceptance-product-observable`,
  `renderer-technique-inventory`, `canvas-no-app-ui`, `workflow-required`.
- Decision: Previous vase lathe/camera/glaze passes did not apply well-gold.
  Skip crack-fill walls below inner floor crease (`wellFloorS`) on radial lathes,
  keep the shared cap, densify standing-wall meridian rings, and scale gold
  meridian rows with height (capped 2.25×) so the bead is not a one-row strip.
- Alternatives rejected: Skipping walls for all `s < 0.82` on vase (opens the
  standing wall); switching vase `poleSampling` to disc (foot/underside packing);
  uncapped 3.5× gold rows (239k vertices over the 220k seam budget).
- State/output mapping: `vessel.form` = vase → `wellFloorS` from inner disc
  slope → `buildCrackFill` skips floor walls; `createTurnMeridian` wall floor →
  fracture paths; `buildSeamGeometry` face rows from height → WebGL gold.
- Files changed: src/app/kintsugi/vessel-profile.ts,
  src/app/kintsugi/vessel-lathe.ts, src/app/kintsugi/seams.ts,
  src/app/kintsugi/vessel-meridian.ts, src/app/kintsugi-vase-profile.test.ts,
  docs/toolcraft/agent-worklog.md.
- Verification: vase and plate profile tests (well gold, no floor mid-walls,
  wall mid-walls present, vertex count < 220k); vase camera and glaze UV;
  product performance tests; agent browser Form → Vase strike, zoomed gold,
  not a ribbed box.
- Skipped checks: full `verify:perf` (post-first-working quality pass; not a
  performance complaint). `verify:quick` still fails on pre-existing line-budget
  giants (fracture, scene, seams).
- Risks: A grazing look into an open floor crack can show a thin slot without
  walls. Gold row scale is capped so a dense vase network stays inside the seam
  vertex budget; extreme zoom can still show a slightly flatter bead than the
  bowl. Mug reuses `wellFloorS` but was not the visual target this pass.

### Iteration - Vase 100% scale actually 50% larger

- Request: The vase still looks small vs plate/bowl at 100%. The previous
  camera pullback was not visible. Make it 50% larger than the current 100% view.
- Task type: Renderer camera / visual mismatch (Tier 3).
- User-visible result: Form → Vase at 100% zoom is 50% larger on screen than
  the clamped view the user had; plate and bowl framing unchanged.
- Source/reference checked: User 100% stills of vase vs plate vs bowl; scene.ts
  OrbitControls minDistance 1.4 / maxDistance 9; framedCameraOffset height-fit.
- Reference inputs: User annotated screenshots of vase, plate, and bowl at 100%
  canvas zoom.
- Docs/contracts read: AGENTS.md, workflow.md, decision-contract.md,
  runtime-boundary.md, core/performance.md, renderer-technique.md,
  component-rules.md, acceptance-testing.md, performance.md, systematic-debugging,
  writing-plans, threejs-fundamentals.
- Contract rules applied: `acceptance-product-observable`,
  `renderer-technique-inventory`, `canvas-no-app-ui`, `workflow-required`.
- Decision: The live 100% vase size was OrbitControls.maxDistance = 9, not the
  height-fit. Bowl-height fit wanted ~13; the later 1.5× fit wanted ~9 — both
  landed on the clamp, so the last pass was a no-op. Raise maxDistance to 18
  and place the vase camera at 9/1.5 = 6 so 100% is actually 50% larger.
- Alternatives rejected: Another height-fit multiplier (still eaten until the
  clamp moves); scaling the mesh 1.5× (gold seam world-widths would thin);
  matching plate/bowl canvas fill (that would be more than 50% vs current).
- State/output mapping: `vessel.form` = vase → `framedCameraScale` uses
  `vaseCameraDistance = 6` → OrbitControls position at 100% zoom.
- Files changed: src/app/kintsugi/vessel-camera.ts, src/app/kintsugi/scene.ts,
  src/app/kintsugi-vase-camera.test.ts, docs/kintsugi-spec.md,
  docs/toolcraft/agent-worklog.md.
- Verification: `kintsugi-vase-camera.test.ts` plus vase/plate profile tests.
  Agent browser at 100% zoom: vase now fills the canvas like plate/bowl; plate
  and bowl framing unchanged.
- Skipped checks: full `verify:perf` (post-first-working camera-framing edit;
  not a performance complaint). `verify:quick` still fails on pre-existing
  line-budget giants (fracture, scene, seams, two test files). Orbit dolly
  range only widened.
- Risks: A closer vase can clip more when X is tilted to the underside; max
  orbit is now 18 so the user can still pull back.

### Iteration - Vase foot lip, bullnose, and on-screen scale

- Request: The underside does not look like the Blender model — the foot should
  have a lip with a recess. The top edge is chamfered instead of a smooth
  bullnose. The vase is much smaller than the plate and bowl; it should be ~50%
  larger at 100% zoom.
- Task type: Renderer geometry / visual mismatch (Tier 3).
- User-visible result: Form → Vase shows a recessed underside turning down into
  a standing foot ring, a rounded lip instead of a chamfer, and a ~50% larger
  default framing versus the previous bowl-height fit.
- Source/reference checked: Blender MCP on object `Vase` (Catmull-Clark viewport
  level 2). Plane-bisect meridian: foot contact r≈0.549 z≈−0.002, recess floor
  z≈0.025, lip outer equator r≈0.423 rolling to crown r≈0.400 z≈2.904.
- Reference inputs: User stills of the app underside and rim vs Blender foot
  and bullnose; live `vase.blend` object `Vase`.
- Docs/contracts read: AGENTS.md, workflow.md, decision-contract.md,
  runtime-boundary.md, core/performance.md, renderer-technique.md,
  component-rules.md, acceptance-testing.md, performance.md, kintsugi-spec.md,
  kintsugi-glaze-uv skill, systematic-debugging, writing-plans.
- Contract rules applied: `acceptance-product-observable`,
  `renderer-technique-inventory`, `canvas-no-app-ui`, `workflow-required`.
- Decision: Keep the sampled silhouette and height-paired skins. Insert the
  missing foot-wall knots so Hermite cannot skip the recess lip. Pack meridian
  rings onto the foot and bullnose (96 vase rings, turn-weighted bands and
  pins). Frame the vase with a 1.5× bowl-height fit so 100% zoom is 50% closer.
- Alternatives rejected: Scaling the mesh 1.5× (camera pullback would cancel
  it); switching vase to plate `disc` pole sampling (wall glaze would go
  polar); putting the whole bullnose in the 2-step rim strip (that strip is
  only the crown join); changing bowl/plate/mug framing.
- State/output mapping: `vessel.form` = vase → denser foot knots + packed
  meridian → WebGL foot ring and bullnose. Camera offset uses
  `vaseFrameHeight = 0.74 * 1.5` when the preset is vase.
- Files changed: src/app/kintsugi/vessel-lathe.ts,
  src/app/kintsugi/vessel-lathe-knots.ts, src/app/kintsugi/vessel-grid.ts,
  src/app/kintsugi/vessel-meridian.ts, src/app/kintsugi/vessel-profile.ts,
  src/app/kintsugi/fracture.ts, src/app/kintsugi/scene.ts,
  src/app/kintsugi-vase-profile.test.ts, docs/kintsugi-spec.md,
  docs/toolcraft/agent-worklog.md.
- Verification: vase silhouette + meridian unit tests; vase glaze UV; targeted
  `verify:quick`; agent browser Form → Vase underside, rim, and 100% framing.
- Skipped checks: full `verify:perf` (post-first-working silhouette/framing
  edit; not a performance complaint). Vase ring count 72 → 96, still under the
  plate’s 104. Rebuild timing covered by existing product perf test.
- Risks: Hermite is still an approximation of Catmull-Clark. A 50% closer
  camera can clip a fully tilted underside more easily; orbit still frames
  the pivot.

### Iteration - Vase silhouette from the Blender lathe

- Request: Revise the existing vase to the open Blender model. Match loop cuts,
  curvature, and scale.
- Task type: Renderer geometry / visual mismatch (Tier 3).
- User-visible result: Form → Vase uses the Blender “Vase” silhouette (foot ring,
  belly, shoulder, neck, flared lip) instead of the earlier guessed profile.
- Source/reference checked: Blender MCP on object `Vase` in `vase.blend`
  (Subdivision viewport levels=2, render=3, Catmull-Clark). Cage loop cuts plus
  a meridian-plane walk of the evaluated mesh (38,914 verts).
- Reference inputs: Open Blender file object `Vase`.
- Docs/contracts read: AGENTS.md, workflow.md, runtime-boundary.md,
  core/performance.md, renderer-technique.md, kintsugi-spec.md, threejs-geometry,
  threejs-fundamentals.
- Contract rules applied: `acceptance-product-observable`,
  `renderer-technique-inventory`, `canvas-no-app-ui`, `workflow-required`.
- Decision: Replace `vaseOuter` / `vaseInner` with samples of the subdivided
  silhouette, scaled so the belly radius is 1 and the foot contact is y = 0.
  Pair both skins by height on the wall. Keep pole sampling `cap` and the
  cylindrical wall glaze. Turn-weighted meridian rings follow the foot, shoulder,
  and lip. Wobble is off so the measured profile stays round.
- Alternatives rejected: Importing the subdivided triangle mesh (fracture is
  parametric); sampling only the control cage (knife-edge foot and lip);
  independent arc-length on each skin (a crack would cut diagonally through
  the wall); plate `disc` pole sampling (that switches the wall glaze to polar).
- State/output mapping: `vessel.form` = vase → subdivided lathe knots →
  `createLatheVesselSurfaces` → WebGL vessel.
- Files changed: src/app/kintsugi/vessel-lathe.ts,
  src/app/kintsugi/vessel-meridian.ts, src/app/kintsugi-vase-profile.test.ts,
  src/app/kintsugi-plate-profile.test.ts, docs/kintsugi-spec.md,
  docs/toolcraft/agent-worklog.md.
- Verification: vase silhouette unit test; plate profile and vase glaze UV
  tests; agent browser Form → Vase against the Blender still.
- Skipped checks: full `verify:perf` (post-first-working silhouette edit;
  tessellation count unchanged). `verify:quick` unless the targeted tests fail.
- Risks: Hermite between samples is close to Catmull-Clark, not identical.
  The lip roll sits in a short height band, so a coarse ring budget can still
  soften that flare.

### Iteration - Plate underside polar radius matches the lip join

- Request: Line up the two glaze placements at the underside seam so the
  same chips meet, mirroring the projection across that ring.
- Task type: Renderer / custom WebGL glaze UV (visual mismatch).
- User-visible result: Form → Plate disc glazes keep the lip meridian-arc
  polar chart. At the underside join the second chart uses that same polar
  radius, then scales with xz radius toward the foot. Chips match across
  the ring and turn back toward the bottom center.
- Source/reference checked: User underside still with sliced chips on a
  concentric ring; `lipJoinChartGap` was > 0.04 because underside used raw
  xz-radius polar.
- Reference inputs: User-attached plate terrazzo underside stills with
  arrows on the join ring.
- Docs/contracts read: `docs/toolcraft/workflow.md`, `decision-contract.md`,
  `core/runtime-boundary.md`, `renderer-technique.md`, `component-rules.md`,
  `acceptance-testing.md`, `performance.md`.
- Contract rules applied: `canvas-no-app-ui`, `renderer-technique-inventory`,
  `acceptance-product-observable`, `workflow-required`.
- Decision: Polar strip radius = `pathRJoin * rho / outerLipJoinRho`. Do
  not lerp disagreeing samples across that ring.
- Alternatives rejected: Shader blend of unmatched charts (ghost);
  continuing meridian arc to the foot (stretch into the axis).
- State/output mapping: plate + disc glaze → matched polar radius at
  `outerLipJoinS` → same chips on both sides of the underside ring.
- Files changed: `src/app/kintsugi/glaze-disc-uv.ts`,
  `src/app/kintsugi-plate-glaze-uv.test.ts`, `src/app/kintsugi/glaze-library.ts`,
  `src/app/kintsugi/scene.ts`, `docs/kintsugi-spec.md`,
  `docs/toolcraft/agent-worklog.md`.
- Verification: Targeted `kintsugi-plate-glaze-uv`. Agent-browser: Form →
  Plate, terrazzo, underside of the lip ring.
- Skipped checks: Full `npm run verify:perf` (post-first-working UV chart
  alignment, not a workload complaint). `npm run verify:quick` still fails
  on pre-existing integrity/line-budget issues.
- Risks: Chips on the underside are slightly finer than a raw xz-radius
  disc because the join radius is larger than world rho. The pattern
  reflects across the seam by construction.

### Iteration - Plate lip uses one meridian-arc polar chart

- Request: There is still a 0/1 seam in the middle of the top of the plate
  lip after chips start to curve over it. Fix it or say it cannot be fixed.
- Task type: Renderer / custom WebGL glaze UV (visual mismatch).
- User-visible result: Form → Plate disc glazes run one polar chart from the
  well over the lip crown and down the outer fillet. Terrazzo chips continue
  across that top; the xz-radius fold at max radius is gone. Underside and
  foot stay xz-radius polar. Vase/mug walls stay cylindrical.
- Source/reference checked: Sampled plate profile: rim arc is 0.005, the
  crown is inner s=1 meeting outer s=1; rim stayed island 0 (rho disc) while
  outer s=0.98 was island 1 (strip) with UV gap 0.21. Rho is not monotonic
  over the bullnose so two charts had to meet on the visible top.
- Reference inputs: User-attached plate terrazzo still with the 0/1 cut
  circled on the left lip crown.
- Docs/contracts read: `docs/toolcraft/workflow.md`, `decision-contract.md`,
  `core/runtime-boundary.md`, `core/performance.md`, `renderer-technique.md`,
  `component-rules.md`, `acceptance-testing.md`, `performance.md`.
- Contract rules applied: `canvas-no-app-ui`, `renderer-technique-inventory`,
  `acceptance-product-observable`, `workflow-required`.
- Decision: On polar plates, disc UV radius is meridian arc from the pole
  (equals xz radius on the flat well). Inner, rim, and outer lip bake island
  0. Island 1 (rho polar) starts under the plate at `outerLipJoinS`. This
  can be fixed; mixing two disagreeing charts on the crown cannot.
- Alternatives rejected: Keeping rim on rho disc (folds at max radius; the
  0/1 the user circled); blending disc/strip on the crown (ghost, not
  continuity); one rho disc over the whole plate (same fold); continuing
  arc polar onto the foot (stretches the underside).
- State/output mapping: `vessel.form` plate + disc glaze → `uvAt` disc =
  arc polar on the visible top → shader samples that chart through the lip.
- Files changed: `src/app/kintsugi/glaze-disc-uv.ts`,
  `src/app/kintsugi-plate-glaze-uv.test.ts`, `src/app/kintsugi/glaze-library.ts`,
  `src/app/kintsugi/scene.ts`, `docs/kintsugi-spec.md`,
  `docs/toolcraft/agent-worklog.md`.
- Verification: Targeted `kintsugi-plate-glaze-uv`. `npm run verify:quick`.
  Agent-browser: Form → Plate, terrazzo, zoom on the lip crown.
- Skipped checks: Full `npm run verify:perf` (post-first-working UV chart
  assignment, not a workload complaint).
- Risks: The remaining island mix is under the plate where arc and rho
  disagree. Flipping the plate to see the underside join can still show a
  blend ring.

### Iteration - Plate inner lip keeps the well polar disc

- Request: Soften the inner-lip 0/1 chip cut. Mixing charts did not change
  the still; use one placement on the visible top instead.
- Task type: Renderer / custom WebGL glaze UV (visual mismatch).
- User-visible result: Form → Plate disc glazes keep the well polar disc
  across the inner wall and bullnose so terrazzo chips continue over the
  inner lip. Underside and foot stay the same rho disc. Outer standing wall
  stays strip. Vase/mug walls stay cylindrical.
- Source/reference checked: User plate terrazzo stills with chips sliced on
  the inner lip; `islandMix` forcing rim to strip; prior polar-disc-on-rim
  iteration that was later undone for AA.
- Reference inputs: User-attached plate terrazzo stills at 140%/158% with
  arrows on the inner lip.
- Docs/contracts read: `docs/toolcraft/workflow.md`, `decision-contract.md`,
  `core/runtime-boundary.md`, `core/performance.md`, `renderer-technique.md`,
  `component-rules.md`, `acceptance-testing.md`, `performance.md`.
- Contract rules applied: `canvas-no-app-ui`, `renderer-technique-inventory`,
  `acceptance-product-observable`, `workflow-required`.
- Decision: On polar plates, inner skin and rim bake island 0 (disc). Do
  not switch at `innerJoinS`. Keep outer `outerLipJoinS` ramp. Do not put
  the lip strip on the underside.
- Alternatives rejected: Wider island mix (ghost, not continuity);
  polar-continuing the strip to the foot (stretches the bottom); one rho
  disc on vase/mug walls (smear).
- State/output mapping: `vessel.form` plate + disc glaze → `uvAt` island
  disc for inner and rim → shader samples the well chart on the visible top.
- Files changed: `src/app/kintsugi/glaze-disc-uv.ts`,
  `src/app/kintsugi-plate-glaze-uv.test.ts`, `src/app/kintsugi/glaze-library.ts`,
  `src/app/kintsugi/scene.ts`, `docs/kintsugi-spec.md`,
  `docs/toolcraft/agent-worklog.md`.
- Verification: Targeted `kintsugi-plate-glaze-uv`. Agent-browser: Form →
  Plate, terrazzo, zoom on the inner lip.
- Skipped checks: Full `npm run verify:perf` (post-first-working UV island
  assignment, not a workload complaint).
- Risks: Chips can look slightly larger on the bullnose because rho barely
  changes across that fillet. Outer-lip join remains.

### Iteration - Plate inner-rim mix uses the baked island ramp

- Request: The inner-rim join still looked 0/1; show the promised soft
  mix without changing the rest of the glaze projection.
- Task type: Renderer / custom WebGL glaze UV (visual mismatch).
- User-visible result: Form → Plate disc glazes mix disc/strip across the
  baked `aGlazeIsland` ramp on the inner crease. Vase/mug hard floor joins
  stay a 1px antialiased step.
- Source/reference checked: User terrazzo plate crop with arrows on the
  inner lip; `glazeIslandTex` re-threshold at 0.5 via `fwidth`; baked
  `islandMix` in `glaze-disc-uv.ts` that the shader was discarding.
- Reference inputs: User-attached plate terrazzo still with a 0/1 rim
  edge.
- Docs/contracts read: `docs/toolcraft/workflow.md`, `decision-contract.md`,
  `core/runtime-boundary.md`, `core/performance.md`, `renderer-technique.md`,
  `component-rules.md`, `acceptance-testing.md`, `performance.md`.
- Contract rules applied: `canvas-no-app-ui`, `renderer-technique-inventory`,
  `acceptance-product-observable`, `workflow-required`.
- Decision: Keep both UV charts and the existing island bake. Mix samples
  with the interpolated island weight when `fwidth` is small (a real ramp).
  Keep the previous 1px `fwidth` step when `fwidth` is large (binary
  vase/mug joins). Do not move the join onto the rim or change unwrap UVs.
- Alternatives rejected: Mixing UV coordinates (ghost/smear on the
  bullnose); widening `islandBlendS` (eats into the well); using the ramp
  mix on every form (haze on vase/mug floor rings); rim island override
  (lip is already past both joins and is strip).
- State/output mapping: disc glaze → unchanged disc/strip UVs + ramped
  `aGlazeIsland` → `glazeIslandTex` uses `rampMix` on plate joins.
- Files changed: `src/app/kintsugi/glaze-island-shader.ts`,
  `src/app/kintsugi/glaze-disc-uv.ts`, `src/app/kintsugi/glaze-library.ts`,
  `src/app/kintsugi/scene.ts`, `src/app/kintsugi-plate-glaze-uv.test.ts`,
  `docs/kintsugi-spec.md`, `docs/toolcraft/agent-worklog.md`.
- Verification: Targeted `kintsugi-plate-glaze-uv`. `npm run verify:quick`.
  Agent-browser: Form → Plate, terrazzo, zoom on the inner rim.
- Skipped checks: Full `npm run verify:perf` (post-first-working fragment
  mix, not a workload complaint).
- Risks: Mixing two charts over a visible band can ghost chips in that
  ring. Chips still do not continue across the join.

### Iteration - Antialias the plate inner-rim join

- Request: The inner-rim seam was already there; apply the same antialias
  as the underside join. Do not change anything else.
- Task type: Renderer / custom WebGL glaze UV (visual mismatch).
- User-visible result: Form → Plate disc glazes mix disc/strip across the
  inner crease with the same `glazeIslandTex` blend as the underside join,
  instead of a hard 0/1 cutoff on that ring.
- Source/reference checked: User 140% terrazzo crop with arrows on the
  inner rim; existing `fwidth` mix in `glaze-island-shader.ts`; binary
  island bake that left the inner join unaalised when triangles did not
  straddle 0/1.
- Reference inputs: User-attached plate terrazzo still at 140%.
- Docs/contracts read: `docs/toolcraft/workflow.md`, `decision-contract.md`,
  `core/runtime-boundary.md`, `renderer-technique.md`, `component-rules.md`,
  `acceptance-testing.md`.
- Contract rules applied: `canvas-no-app-ui`, `renderer-technique-inventory`,
  `acceptance-product-observable`, `workflow-required`.
- Decision: Keep the two charts. Bake a smooth `islandMix` across
  `innerJoinS` and `outerLipJoinS` so the existing fragment mix has a real
  band on the inner lip, matching the underside.
- Alternatives rejected: Polar-radius feather (bullnose seam); moving the
  inner join off the rim (unwrap change); widening the shader window
  globally.
- State/output mapping: disc glaze → ramped `aGlazeIsland` at the inner
  crease → `glazeIslandTex` mixes the two samples across that ring.
- Files changed: `src/app/kintsugi/glaze-disc-uv.ts`,
  `src/app/kintsugi-plate-glaze-uv.test.ts`, `src/app/kintsugi/scene.ts`,
  `src/app/kintsugi/glaze-library.ts`, `docs/kintsugi-spec.md`,
  `docs/toolcraft/agent-worklog.md`.
- Verification: Targeted `kintsugi-plate-glaze-uv`. Agent-browser: Form →
  Plate, terrazzo, zoom on the inner rim.
- Skipped checks: Full `npm run verify:perf` (post-first-working island
  ramp, not a workload complaint).
- Risks: The join still exists; a wide mix can read as a faint haze on
  terrazzo at extreme zoom.

### Iteration - Plate inner rim keeps the polar disc

- Request: There is still a circular seam at the top of the inner rim on
  terrazzo at zoom. Was that present when the prior polar-feather revert
  looked better?
- Task type: Renderer / custom WebGL glaze UV (visual mismatch).
- User-visible result: Form → Plate disc glazes keep one polar disc across
  the well, inner cove, and bullnose. Chips are not cut on the inner rim
  ring. The remaining chart join is under the outer standing wall.
- Source/reference checked: User 140% terrazzo still with arrows on the
  inner rim; prior revert worklog (join still existed; AA only); live
  `innerJoinS` island switch in `glaze-disc-uv.ts`; plate inner knots
  (cove Δr ≈ Δy, not a tall vertical wall).
- Reference inputs: User-attached plate terrazzo crop at 140%.
- Docs/contracts read: `docs/toolcraft/workflow.md`, `decision-contract.md`,
  `core/runtime-boundary.md`, `core/performance.md`, `renderer-technique.md`,
  `component-rules.md`, `acceptance-testing.md`, `performance.md`.
- Contract rules applied: `canvas-no-app-ui`, `renderer-technique-inventory`,
  `acceptance-product-observable`, `workflow-required`.
- Decision: Yes, that inner-rim join was still there after the feather
  revert; the earlier “better” pass only removed the bullnose polar-radius
  mismatch. Keep world-rho disc on polar-plate inner and rim. Do not switch
  islands at `innerJoinS`. Leave the cylindrical strip on vase/mug walls.
- Alternatives rejected: Restoring the polar-radius feather (bullnose seam);
  AA-only (chips still slice); a single rho disc on vase/mug walls (smear).
- State/output mapping: plate + disc glaze → `uvAt` island disc for inner
  and rim → shader samples the well chart over the visible top.
- Files changed: `src/app/kintsugi/glaze-disc-uv.ts`,
  `src/app/kintsugi-plate-glaze-uv.test.ts`, `src/app/kintsugi/scene.ts`,
  `src/app/kintsugi/glaze-library.ts`, `docs/kintsugi-spec.md`,
  `docs/toolcraft/agent-worklog.md`.
- Verification: Targeted `kintsugi-plate-glaze-uv`. Agent-browser: Form →
  Plate, terrazzo, zoom on the inner rim top.
- Skipped checks: Full `npm run verify:perf` (post-first-working UV island
  assignment, not a workload complaint).
- Risks: Outer standing wall still has a strip join under the lip. A
  lighting crease at the inner lip can remain even when chips continue.

### Iteration - Restore plate polar charts; AA the join

- Request: Undo the polar-radius feather; it put a visible seam on the top
  of the rim. Soften the earlier underside join if possible without moving
  the charts.
- Task type: Renderer / custom WebGL glaze UV (visual mismatch).
- User-visible result: Plate disc glazes use the previous well/lip unwrap
  again (no rim-top seam from a shared polar radius). The remaining disc/
  strip ring is a ~1px mix instead of a hard jagged cutoff.
- Source/reference checked: User follow-up; prior terrazzo still with the
  underside join; live marble/terrazzo after the feather (rim-top seam).
- Reference inputs: User-attached plate terrazzo still; live app Form →
  Plate after the previous polar-blend pass.
- Docs/contracts read: `docs/toolcraft/workflow.md`, `decision-contract.md`,
  `core/runtime-boundary.md`, `renderer-technique.md`, `acceptance-testing.md`.
- Contract rules applied: `canvas-no-app-ui`, `renderer-technique-inventory`,
  `acceptance-product-observable`, `workflow-required`.
- Decision: Revert the shared/feathered polar radius and per-triangle island
  unify. Keep two charts. Antialias `glazeIslandTex` with `fwidth` of the
  interpolated island so only the join pixels mix the two samples.
- Alternatives rejected: Keeping the feather (rim-top seam); triplanar;
  widening the UV blend into the bullnose; leaving the hard `> 0.5` cut.
- State/output mapping: disc glaze → baked disc/strip UVs + island →
  `glazeIslandTex` mixes only where `fwidth(vGlazeIsland)` crosses 0.5.
- Files changed: `src/app/kintsugi/glaze-disc-uv.ts`,
  `src/app/kintsugi/glaze-island-shader.ts`,
  `src/app/kintsugi-plate-glaze-uv.test.ts`, `src/app/kintsugi/scene.ts`,
  `src/app/kintsugi/glaze-library.ts`, `docs/kintsugi-spec.md`,
  `docs/toolcraft/agent-worklog.md`.
- Verification: Targeted `kintsugi-plate-glaze-uv`. Agent-browser: Form →
  Plate, terrazzo/marble/speckle, low orbit on the join and the rim top.
- Skipped checks: Full `npm run verify:perf` (post-first-working shader AA,
  not a workload complaint).
- Risks: The join still exists; chips still do not continue across it. AA
  only removes the stair-step. Mixing two charts in a 1px band can read as
  a faint haze on terrazzo at extreme zoom.

### Iteration - Plate disc glaze join no longer slices chips

- Request: Flashing marble / terrazzo / speckled ceramic on the plate still
  showed a circular seam under the rim; chips and veins were cut there.
- Task type: Renderer / custom WebGL glaze UV (visual mismatch).
- User-visible result: Disc glazes keep chips continuous across the plate
  inner crease and outer lip ring. The join no longer reads as a sliced ring
  when switching those materials.
- Source/reference checked: User screenshot of terrazzo plate underside/inner
  rim; `glaze-disc-uv.ts` polar strip vs rho disc; existing plate glaze UV
  tests (`joinChartGap < 0.04` was still a visible chip cut).
- Reference inputs: User-attached plate terrazzo still with arrows on the
  rim ring; prior `.tmp-plate-review/glaze-*-low.png` / three-quarter stills.
- Docs/contracts read: `docs/toolcraft/workflow.md`, `decision-contract.md`,
  `core/runtime-boundary.md`, `core/performance.md`, `renderer-technique.md`,
  `component-rules.md`, `acceptance-testing.md`, `performance.md`.
- Contract rules applied: `canvas-no-app-ui`, `renderer-technique-inventory`,
  `acceptance-product-observable`, `workflow-required`.
- Decision: Keep the hybrid disc/strip charts. On polar plates, both UV
  channels share one polar radius that feathers from rho-disc to meridian-arc
  across the join, plus the vertex wobble offset, so marble veins and terrazzo
  chips are the same texture neighborhood on both sides of the ring. Assign
  one island per triangle soup face (strip wins when mixed). Unclamp disc
  radius to the vertex rho.
- Alternatives rejected: Matching UVs only on the join line (chips still
  sliced because the two charts diverge immediately off the ring);
  triplanar/object-space (ghosting, already rejected); shader-blend of two
  disagreeing charts; moving the join later without unifying charts; a
  single rho disc on the vertical lip (smears chips on the bullnose).
- State/output mapping: `vessel.form` = plate + disc glaze (`glaze.preset`
  marble/terrazzo/speckled-ceramic) → `createRadialGlazeDiscLookup` → baked
  `uv` / `aGlazeStripUv` / `aGlazeIsland` → island shader samples one chart.
- Files changed: `src/app/kintsugi/glaze-disc-uv.ts`,
  `src/app/kintsugi-plate-glaze-uv.test.ts`, `src/app/kintsugi/scene.ts`,
  `src/app/kintsugi/glaze-library.ts`, `docs/kintsugi-spec.md`,
  `docs/toolcraft/agent-worklog.md`.
- Verification: Targeted `kintsugi-plate-glaze-uv` (join gap < 0.008 at
  several thetas; mixed faces share one island). `npm run verify:quick`.
  Agent-browser: Form → Plate, flash marble/terrazzo/speckle, low orbit on
  the inner rim/underside.
- Skipped checks: Full `npm run verify:perf` (post-first-working UV bake
  change, not a frame-cost or workload complaint).
- Risks: Fracture triangles that span well-to-lip in one face would take the
  strip island; the lathe grid keeps those rings adjacent. Vase/mug keep the
  cylindrical strip and are unchanged except soup-level island unify.

### Iteration - Plate inner crest no longer folds under the rim

- Request: Repair the lathe plate so the front inner rim is one ceramic wall,
  matching the Blender mesh, without a doubled lip or overlapping bands.
- Task type: Renderer / custom WebGL vessel geometry (visual mismatch).
- User-visible result: Form → Plate inner lip is one crest. The inner skin
  stops at the Blender inner edge; the Hermite rim owns the remaining bullnose.
- Source/reference checked: Blender Plate (Catmull-Clark levels 2/3);
  subdivided Y=0 meridian; `plateInner` knots in `vessel-lathe.ts`.
- Reference inputs: Blender MCP Plate mesh; `.tmp-plate-review/plate-lip-zoom.png`
  and later plate lip stills; `docs/kintsugi/references/vessels/plate/*`.
- Docs/contracts read: `docs/toolcraft/workflow.md`, `decision-contract.md`,
  `core/runtime-boundary.md`, `renderer-technique.md`, `performance.md`,
  `acceptance-testing.md`.
- Contract rules applied: `canvas-no-app-ui`, `renderer-technique-inventory`,
  `acceptance-product-observable`, `workflow-required`.
- Decision: The last `plateInner` knots reversed radius along the lip top
  (r 0.979 → 0.961) and stacked under `createRim`. Truncate inner at Blender
  r=0.98039, y=0.16522. Use a backward tangent at s=1 so inner normals stay
  sky-facing. Pin meridian rings on the outer bullnose after the inner fold
  no longer attracts them. Recompute shard/seam bounds; do not average
  `computeVertexNormals` across glaze/bisque groups.
- Alternatives rejected: Depth bias / polygon offset; hiding the strip in
  materials; smoothing the whole plate; changing gold/fracture paths.
- State/output mapping: `vessel.form` = plate → `plateInner` knots → lathe
  skins + rim strip → fracture BufferGeometry → WebGL inner lip.
- Files changed: `src/app/kintsugi/vessel-lathe.ts`,
  `src/app/kintsugi/vessel-meridian.ts`, `src/app/kintsugi/scene.ts`,
  `src/app/kintsugi-plate-profile.test.ts`, `docs/toolcraft/agent-worklog.md`.
- Verification: Targeted `kintsugi-plate-profile` / glaze-uv / interior-lighting
  tests; Playwright stills of Form → Plate; Blender meridian comparison.
  Inner s=1 and rim t=1 normals agree (dot ~1); inner r is monotonic to the
  crest; no inner/outer radius crossing.
- Skipped checks: Full `npm run verify:perf` (post-first-working geometry
  repair, not a workload change). `npm run verify:quick` if the local test
  gate is run for this pass.
- Risks: Inner crest sits 0.00056 below outer height (Blender inner arrival).
  Hermite rim still closes that gap. Mug/vase share `referenceNormal`.

### Iteration - Pin inner lip to a mesh ring

- Request: Blender is connected; remove the inner-lip seam and keep the
  intended lip edge. Prior outline rounding changed nothing.
- Task type: Renderer geometry / visual mismatch (Tier 3).
- User-visible result: Form → Plate inner lip is the same Blender corner, as a
  clean circular edge, not a perforated zigzag.
- Source/reference checked: Open Blender object `Plate` (subdiv 2/3, 12,802
  eval verts, no crease weights); inner-lip normal turn at r ≈ 0.92–0.94;
  fracture quad fan triangulation.
- Reference inputs: Live Blender Plate; user stills of the perforated inner
  lip in the app.
- Docs/contracts read: AGENTS.md, workflow.md, systematic-debugging.
- Contract rules applied: `acceptance-product-observable`,
  `renderer-technique-inventory`, `workflow-required`.
- Decision: Restore Blender inner-lip knots. Cluster and pin three meridian
  rings onto that corner so it is a real edge loop. Do not round the lip away.
- Alternatives rejected: Softening the Blender corner; more theta on a fold
  that sits between rings; importing the triangle mesh.
- State/output mapping: `vessel.form` = plate → pinned `meridianFromGrid` →
  fracture rings → WebGL inner lip loop.
- Files changed: src/app/kintsugi/vessel-meridian.ts,
  src/app/kintsugi/vessel-lathe.ts, src/app/kintsugi/vessel-profile.ts,
  src/app/kintsugi/fracture.ts, src/app/kintsugi-plate-profile.test.ts,
  docs/kintsugi-spec.md, docs/toolcraft/agent-worklog.md.
- Verification: plate-profile (9) and kintsugi product acceptance tests.
- Skipped checks: full `verify:perf` (post-first-working; ring count unchanged).
- Risks: A very tight highlight can still show the 400-gon circle; that is the
  lip edge, not the old stitch.

### Iteration - Plate inner-lip cove, not a fold

- Request: Rebuild the inner-lip fold so the crease is gone, after more
  segments only made a finer perforated line.
- Task type: Renderer geometry / visual mismatch (Tier 3).
- User-visible result: Form → Plate inner lip is a round cove from brim into
  the standing rim, not a sharp fold with a stitched shadow.
- Source/reference checked: User still of the marble plate at 170% with a red
  arrow on the perforated inner lip; prior theta pass; plate inner knots.
- Reference inputs: Chat still of Form → Plate (marble, inner-lip arrow).
- Docs/contracts read: AGENTS.md, workflow.md, decision-contract.md,
  runtime-boundary.md, core/performance.md, component-rules.md,
  renderer-technique.md, performance.md, acceptance-testing.md,
  systematic-debugging, writing-plans.
- Contract rules applied: `acceptance-product-observable`,
  `renderer-technique-inventory`, `canvas-no-app-ui`, `workflow-required`.
- Decision: Replace the inner-lip outline with a round cove (radius 0.036)
  tangent to the brim and inner wall. Keep plate theta at 400. Do not add more
  segments on a sharp fold.
- Alternatives rejected: Another theta increase; importing the Blender mesh
  (breaks (θ, s) fracture); leaving the fold and hoping shading hides it.
- State/output mapping: `vessel.form` = plate → rounded `plateInner` lip knots
  → lathe mesh → WebGL inner lip.
- Files changed: src/app/kintsugi/vessel-lathe.ts,
  src/app/kintsugi-plate-profile.test.ts, docs/kintsugi-spec.md,
  docs/toolcraft/agent-worklog.md.
- Verification: plate-profile (9) and kintsugi product acceptance tests.
- Skipped checks: full `verify:perf` (post-first-working silhouette; no new
  strike workload). Agent-browser screenshot unavailable in this session.
- Risks: Cove is slightly rounder than the sampled Blender corner; extreme zoom
  can still show grid chords on a tight highlight.

### Iteration - Plate inner-lip theta tessellation

- Request: Remove the jagged inner lip crease on Form → Plate. The defect is
  geometry, not glaze projection.
- Task type: Renderer geometry / visual mismatch (Tier 3).
- User-visible result: Form → Plate inner lip (floor/brim into the standing
  rim) reads as a smooth circular crease at zoom, not a run of straight chords.
- Source/reference checked: User-annotated close-up of the live plate inner
  lip (red stroke on the faceted ring); `fractureThetaSegments` 200; plate
  meridian packing on s ≥ 0.86.
- Reference inputs: Chat still of the plate at 180% zoom with the inner lip
  traced in red.
- Docs/contracts read: AGENTS.md, workflow.md, decision-contract.md,
  runtime-boundary.md, core/performance.md, component-rules.md,
  renderer-technique.md, performance.md, acceptance-testing.md,
  systematic-debugging, writing-plans, threejs-geometry.
- Contract rules applied: `acceptance-product-observable`,
  `renderer-technique-inventory`, `canvas-no-app-ui`, `workflow-required`.
- Decision: Plate-only `thetaSegments` 400 (bowl stays 200). Extra meridian
  weight on the inner bullnose (s 0.88–0.97) and denser inner knots across the
  fillet so Hermite does not chord-cut that crease. UV unwrap unchanged.
- Alternatives rejected: Raising shared theta for the bowl (workload, pole
  gold); blaming glaze hybrid unwrap; importing the Blender triangle mesh.
- State/output mapping: `vessel.form` = plate → `metrics.thetaSegments` +
  `meridianFromGrid` → fracture grid → WebGL inner lip.
- Files changed: src/app/kintsugi/vessel-profile.ts,
  src/app/kintsugi/vessel-lathe.ts, src/app/kintsugi/vessel-meridian.ts,
  src/app/kintsugi/fracture.ts, src/app/kintsugi-plate-profile.test.ts,
  docs/kintsugi-spec.md, docs/toolcraft/agent-worklog.md.
- Verification: plate-profile (9) and kintsugi product acceptance tests;
  agent-browser Form → Plate zoomed on the inner lip.
- Skipped checks: full `verify:perf` (post-first-working quality pass; plate
  strike rebuild is heavier but not a user performance complaint). `verify:quick`
  if line-budget failures remain in fracture/scene/seams.
- Risks: Plate fracture rebuild costs more vertices; a still-sharp crease can
  show faint chords at extreme zoom.

### Iteration - Well gold rule for later forms

- Request: Record the plate well approach so vase and mug reuse it.
- Task type: Project rule (Tier 0).
- User-visible result: No runtime change. Agents editing kintsugi seam/vessel
  code get the well-gold rule: bowl-from-above is the look; no flat decal; no
  ribbed well walls; lip walls stay.
- Source/reference checked: Settled plate well (bowl cap, no well walls);
  existing `.cursor/rules/vessel-interior-lighting.mdc` pattern.
- Reference inputs: Chat stills of bowl-from-above vs plate ridge; live plate
  after wall skip.
- Docs/contracts read: AGENTS.md, workflow.md, create-rule skill.
- Contract rules applied: `workflow-required`.
- Decision: Add `.cursor/rules/kintsugi-well-gold.mdc` on `src/app/kintsugi/**`.
- Alternatives rejected: Encoding this only in worklog prose; skipping walls on
  every form including the bowl.
- State/output mapping: Rule applies when kintsugi seam/vessel files are in
  context; vase/mug still use current code until that pass.
- Files changed: .cursor/rules/kintsugi-well-gold.mdc,
  docs/toolcraft/agent-worklog.md.
- Verification: none (docs/rule only).
- Skipped checks: tests, browser, `verify:perf` (no renderer change).
- Risks: Vase/mug still emit well walls today (`poleSampling: cap`). The next
  form pass should apply the well skip if a floor view shows ribs.

### Iteration - Plate well has the bowl cap, not wall ribs


- Request: Restoring the bowl fill put the corrugated ridge back on the plate
  well. Bowl from above is still the target: round gold in the crack, not a
  ribbed box and not a flat sticker.
- Task type: Renderer geometry / visual mismatch (Tier 3).
- User-visible result: Form → Plate well gold is the same rounded cap as the
  bowl. Crack-fill walls are omitted on the well (they were the stacked ribs).
  Walls still close the lip. Bowl walls unchanged.
- Source/reference checked: User top-down bowl still vs plate ridge still
  (ribbed sides); `buildCrackFill` on disc wells.
- Reference inputs: Chat stills of bowl-from-above and plate ridge annotation.
- Docs/contracts read: AGENTS.md, workflow.md, decision-contract.md,
  renderer-technique.md, systematic-debugging, writing-plans.
- Contract rules applied: `acceptance-product-observable`,
  `renderer-technique-inventory`, `canvas-no-app-ui`, `workflow-required`.
- Decision: Keep shared `capDisp` on the plate. Skip fill-run picks with
  `s < 0.82` on disc vessels so well gold has no side walls.
- Alternatives rejected: Flattening the cap again; skipping all plate walls
  (rim notch); calling the bowl bump a ridge.
- State/output mapping: `vessel.form` = plate → bowl cap on the well, walls
  only near the lip → WebGL.
- Files changed: src/app/kintsugi/seams.ts,
  src/app/kintsugi-plate-profile.test.ts, docs/toolcraft/agent-worklog.md.
- Verification: plate-profile and kintsugi product unit tests.
- Skipped checks: full `verify:perf`; `verify:quick` (pre-existing line budgets).
- Risks: A grazing look into an open well crack can show a thin slot without
  walls. The cap is still slightly proud, like the bowl.

### Iteration - Plate gold is the bowl bead again


- Request: Plate repair must look like the bowl from above: gold in the crack,
  not a flat sticker and not a ribbed box. Top-down bowl still is the target.
- Task type: Renderer geometry / visual mismatch (Tier 3).
- User-visible result: Form → Plate uses the same raised fill as Form → Bowl
  (channel tent, crack-fill walls, mesh normals). No disc-only zero height,
  fake normal roll, skipped walls, or extra polygon offset.
- Source/reference checked: User top-down bowl still (no ridge); prior plate
  ridge still was the discarded disc path, not "looking down."
- Reference inputs: Chat still looking straight down into the repaired bowl.
- Docs/contracts read: AGENTS.md, workflow.md, decision-contract.md,
  core/runtime-boundary.md, renderer-technique.md, component-rules.md,
  systematic-debugging, writing-plans, threejs-fundamentals, threejs-geometry,
  threejs-shaders, threejs-textures, threejs-animation.
- Contract rules applied: `acceptance-product-observable`,
  `renderer-technique-inventory`, `canvas-no-app-ui`, `workflow-required`.
- Decision: Delete the disc `inlay` branch in `buildSeamGeometry`. Shared
  `capDisp`, `goldFill` 1.1, `buildCrackFill`, and bowl polygon offset.
- Alternatives rejected: Keeping the flush decal; another plate-only height
  rule; treating top-down as a reason to flatten gold.
- State/output mapping: `vessel.form` plate or bowl → same `buildSeamGeometry`
  bead → WebGL gold.
- Files changed: src/app/kintsugi/seams.ts, src/app/kintsugi/scene.ts,
  src/app/kintsugi-plate-profile.test.ts, docs/toolcraft/agent-worklog.md.
- Verification: plate-profile and kintsugi product unit tests.
- Skipped checks: full `verify:perf` (same tessellation as bowl seams).
  `verify:quick` (pre-existing line budgets on fracture/scene/seams).
- Risks: Plate lathe rings can still texture wall sides if a seam is viewed
  grazing; that is the same wall builder as the bowl, not a second gold model.

### Iteration - Plate gold walls were the ridge


- Request: Live plate gold is a raised, lathe-ribbed ridge; stop treating that
  as a shading read.
- Task type: Renderer geometry / visual mismatch (Tier 3).
- User-visible result: Form → Plate repair gold sits on the glaze. No crack-fill
  side walls in the well, so the vein is not a proud corrugated box. Bowl bead
  and walls unchanged.
- Source/reference checked: User-annotated still (red "Ridge" arrow on a gold
  run with stacked horizontal ribs); `buildCrackFill` still ran for disc vessels
  after cap displacement was zeroed.
- Reference inputs: Chat still of the live plate well, arrow on the raised gold.
- Docs/contracts read: AGENTS.md, workflow.md, decision-contract.md,
  core/runtime-boundary.md, core/performance.md, renderer-technique.md,
  performance.md, component-rules.md, acceptance-testing.md,
  systematic-debugging, writing-plans.
- Contract rules applied: `acceptance-product-observable`,
  `renderer-technique-inventory`, `canvas-no-app-ui`, `workflow-required`.
- Decision: Skip `buildCrackFill` when `poleSampling` is disc. Keep flush
  `capDisp` and ceramic-relative normal roll on the face grid. Bowl still
  closes the bead with walls.
- Alternatives rejected: Calling the still a highlight; keeping walls "under"
  the cap (on a shallow well they are the visible rib); another tent/sink
  heightfield (two triangles still roof).
- State/output mapping: `vessel.form` = plate → `inlay` → face gold only →
  WebGL; bowl → bead + walls.
- Files changed: src/app/kintsugi/seams.ts,
  src/app/kintsugi-plate-profile.test.ts, docs/toolcraft/agent-worklog.md.
- Verification: plate-profile and kintsugi product unit tests (38 passed).
- Skipped checks: full `verify:perf` (post-first-working visual fix; fewer
  plate vertices). `verify:quick` (pre-existing line budgets on
  fracture/scene/seams).
- Risks: A plate rim viewed from the side can show a thin open slot without
  walls. Face gold can still chord a steep lathe step if the (θ, s) grid is
  coarser than the meridian.

### Iteration - Inner well faces ceiling lights

- Request: Key/Fill at 100–300% only lit the outer wall/foot. The well stayed
  black from a three-quarter view into plate and bowl.
- Task type: Renderer geometry / visual mismatch (Tier 3).
- User-visible result: Looking into a vessel, the glaze floor and inner wall
  take overhead Key/Fill. The well brightens in the glaze color, not only a
  rim sparkle.
- Source/reference checked: User stills of plate/bowl at 3/4 with Key or Fill
  maxed; inner skins emitted with reversed fans in fracture.ts; glaze
  DoubleSide; studio key/fill at y = 5.2.
- Reference inputs: Chat stills of dark wells and lit outer rings.
- Docs/contracts read: AGENTS.md, workflow.md, decision-contract.md,
  core/runtime-boundary.md, component-rules.md, renderer-technique.md,
  systematic-debugging, writing-plans, create-rule.
- Contract rules applied: `acceptance-product-observable`,
  `renderer-technique-inventory`, `canvas-no-app-ui`, `workflow-required`.
- Decision: Orient each glaze triangle so its winding matches the authored
  clay-front normal (`pushOrientedTriangle`). Inner well faces the sky when
  looking in; outer stays front-facing from outside. Two-sided shading no
  longer flips the well toward the table.
- Alternatives rejected: Moving Key/Fill under the vessel; treating the black
  well as only a mirror or dark glaze; splitting inner/outer materials.
- State/output mapping: intact inner skin triangles → winding agrees with
  inward/up normals → WebGL Key/Fill reach the well from 3/4.
- Files changed: src/app/kintsugi/fracture.ts,
  src/app/kintsugi-vessel-interior-lighting.test.ts,
  .cursor/rules/vessel-interior-lighting.mdc,
  docs/toolcraft/agent-worklog.md.
- Verification: interior-lighting unit test for bowl/plate/vase/mug;
  plate-profile, acceptance, and performance product tests.
- Skipped checks: full `verify:perf` (not a workload/viewport change);
  `verify:quick` (pre-existing line budgets on fracture/scene/seams).
- Risks: Outer skins were already lighting; keep their winding. Mug handle
  inner uses the same order as outer.

### Iteration - Flush plate gold, no tent or walls

- Request: Plate gold still had a roof-like ridge; some seams split into two
  gold lines with a dark slot; the well could still show a hole.
- Task type: Renderer geometry / visual mismatch (Tier 3).
- User-visible result: Form → Plate repair paints gold flush on the glaze with
  rounded shading across the vein. No peaked mesh, no crack-fill walls from
  above. Center stays covered. Bowl bead and walls unchanged.
- Source/reference checked: User stills (ridge arrows, split gold "WTF", dark
  well); prior tent/sink/wall passes.
- Reference inputs: Chat stills of the live plate with ridge and split-seam
  annotations.
- Docs/contracts read: AGENTS.md, workflow.md, systematic-debugging,
  renderer-technique.md, writing-plans.
- Contract rules applied: `acceptance-product-observable`,
  `renderer-technique-inventory`, `canvas-no-app-ui`, `workflow-required`.
- Decision: Disc gold displacement is zero. Shade with a field-gradient roll
  instead of a two-triangle tent. Widen disc gold fill to 1.25 so the cap
  covers the shard gap. Keep crack-fill walls under that cap so the rim
  notch stays closed. Stronger polygon offset on disc to avoid z-fight holes.
- Alternatives rejected: Another sunk/circular tent (still a roof, and walls
  read as two strips); matching bowl relief on the well.
- State/output mapping: `vessel.form` = plate → `poleSampling: disc` → flush
  `capDisp` + analytic normals, no `buildCrackFill` → WebGL gold.
- Files changed: src/app/kintsugi/seams.ts, src/app/kintsugi/scene.ts,
  src/app/kintsugi-plate-profile.test.ts, docs/toolcraft/agent-worklog.md.
- Verification: plate/product unit tests; agent-browser Form → Plate
  strike/repair on http://127.0.0.1:3002/.
- Skipped checks: full `verify:perf`; `verify:quick` (pre-existing line
  budgets on fracture/scene/seams).
- Risks: Plate gold is a filled crack with shading roundness, not a proud bowl
  bead. A rim viewed from the side can show a thin open slot without walls.

### Iteration - Bowl polar copy, plate fill gold


- Request: Plate gold still showed a sharp centerline ridge. Plate seam
  experiments had changed how the bowl breaks. Restore bowl-style center
  breaking without reopening a hole in the plate well, then give plate gold
  dimension without the peaked bump.
- Task type: Renderer geometry / visual mismatch (Tier 3).
- User-visible result: Bowl foot cracks use the original three-ring center
  copy. Plate and bowl both keep a closed well (pole fan, no ceramic hole).
  Plate gold sits in the crack as a round fill; bowl gold stays the side-view
  bead.
- Source/reference checked: HEAD `buildFracture` polar copy (`j < 3` from ring
  3); live plate ridge vs bowl bead; agreed split (shared center vs plate-only
  gold top).
- Reference inputs: Chat stills of plate gold ridges and bowl fracture; prior
  plate pole-hole stills.
- Docs/contracts read: AGENTS.md, workflow.md, decision-contract.md,
  runtime-boundary.md, core/performance.md, renderer-technique.md,
  performance.md, component-rules.md, acceptance-testing.md, writing-plans,
  systematic-debugging, browser, threejs-geometry.
- Contract rules applied: `acceptance-product-observable`,
  `renderer-technique-inventory`, `canvas-no-app-ui`, `workflow-required`.
- Decision: Revert polar ownership to the bowl's three-ring copy for every
  form. Keep the shared pole fan and un-retreated pole so the plate center
  stays covered. On disc vessels only, replace the smoothstep tent with a
  circular fill sunk in the channel and roll face normals toward the glaze.
- Alternatives rejected: Expanding the polar band in `s` (that rewrote the
  bowl foot); skipping the pole fan (that opened the well hole); matching plate
  gold height to the bowl bead (that is the ridge from above); flush-decal gold
  (no dimension).
- State/output mapping: `vessel.form` → `poleSampling` cap vs disc → shared
  `buildFracture` pole fan + 3-ring copy → disc-only `capDisp` in
  `buildSeamGeometry` → WebGL shards and gold.
- Files changed: src/app/kintsugi/fracture.ts, src/app/kintsugi/seams.ts,
  src/app/kintsugi/vessel-profile.ts, src/app/kintsugi-plate-profile.test.ts,
  docs/toolcraft/agent-worklog.md.
- Verification: `npx vitest run src/app/kintsugi-plate-profile.test.ts
  src/app/kintsugi-acceptance-product.test.ts` — 38 passed. Agent-browser
  strike/repair on the running app for Form → Bowl and Form → Plate.
- Skipped checks: full `verify:perf` (post-first-working visual fix; no new
  tessellation). `verify:quick` blocked by pre-existing line budgets on
  fracture.ts, scene.ts, seams.ts, and kintsugi-acceptance-product.test.ts.
- Risks: A plate crack that misses the exact axis by more than three mesh
  rings may end short of the pole (ceramic still covers the center). A round
  fill can still pick up a soft specular band from above; it should not read
  as a folded ridge.

### Iteration - Overhead key, fill, and softbox

- Request: Key, fill, and softbox were lighting outsides and undersides of
  every vessel; on the plate the softbox only hit the inner rim wall. Move the
  rig over the objects so light comes from above.
- Task type: Renderer visual mismatch (Tier 3).
- User-visible result: Key and fill share height 5.2 and sit ~1.2 off center,
  aimed at the origin. Softbox panels are ceiling slabs over the vessel (key
  panel offset ~1.2, not ~3.5). Fill is no longer a low side rake.
- Source/reference checked: Live plate stills (softbox on far inner rim, not
  the well); studio positions in stage.ts; agreed rig (aim origin, pull in
  and up, fill matches key, softbox overhead).
- Reference inputs: Chat stills of plate/bowl/vase lighting from above and
  below; plate softbox at 88% and 200% hitting the inner rim wall.
- Docs/contracts read: AGENTS.md, workflow.md, decision-contract.md,
  runtime-boundary.md, core/performance.md, renderer-technique.md,
  performance.md, component-rules.md, acceptance-testing.md, writing-plans,
  threejs-lighting.
- Contract rules applied: `acceptance-product-observable`,
  `renderer-technique-inventory`, `canvas-no-app-ui`, `workflow-required`.
- Decision: Keep directional aim at `(0,0,0)`. Move key to `(0.9, 5.2, 0.8)`
  and fill to `(-0.9, 5.2, -0.7)`. Replace wall softboxes with horizontal
  panels at y ≥ 5, offset < 1.5. Cove fade stays bright-above / dark-below.
- Alternatives rejected: Aiming at vessel center (directional rays only change
  slant slightly); leaving fill lower; keeping the key softbox at offset 3.5.
- State/output mapping: Lighting Key / Fill set directional intensity; Softbox
  / Ambient dome rebake `createStudioEnvironment` with the new ceiling panels
  → `scene.environment` → glaze/bisque.
- Files changed: src/app/kintsugi/studio-rig.ts, src/app/kintsugi/stage.ts,
  src/app/kintsugi-studio-cove.test.ts, docs/toolcraft/agent-worklog.md.
- Verification: studio cove unit tests passed. `check-toolcraft-code-health`
  still fails on pre-existing fracture/scene/seams/acceptance-product line
  budgets; stage.ts is under 700 after extracting studio-rig.ts. Dev server
  HMR picked up the rig. No agent-browser MCP in this session.
- Skipped checks: full `verify:perf` (post-first-working; same light count and
  rebake path, positions only). Full `verify:quick` blocked by those
  pre-existing line budgets.
- Risks: Overhead key can flatten side modeling on the vase/mug; gold env still
  has underside glints on purpose. Follow-up: constructor used to bake the
  room at 100% while the slider showed 120%, so the first 1% drag was the
  first real rebake; ceiling panels were also too large and drowned key/fill.

### Iteration - Close plate pole, match bowl gold

- Request: Plate seams still did not look or pour like the bowl; the last pass
  left a hole in the well instead of fixing that.
- Task type: Renderer geometry / visual mismatch (Tier 3).
- User-visible result: Form → Plate keeps a closed ceramic well. Gold is the
  same raised bead and network pour as the bowl. The inner and outer rim no
  longer pinch to a knife edge, so a crack can cap at the lip.
- Source/reference checked: Live plate stills (center hole, rim gap, gold
  veins) versus the bowl's closed pole and bead; plate lathe knots at s = 1.
- Reference inputs: Chat stills of the cracked plate (center hole from above,
  jagged rim from below) and the bowl seam target.
- Docs/contracts read: AGENTS.md, workflow.md, decision-contract.md,
  runtime-boundary.md, core/performance.md, renderer-technique.md,
  component-rules.md, performance.md, acceptance-testing.md,
  systematic-debugging, writing-plans, threejs-webgl, threejs-geometry,
  threejs-shaders.
- Contract rules applied: `acceptance-product-observable`,
  `renderer-technique-inventory`, `canvas-no-app-ui`, `workflow-required`.
- Decision: Restore the bowl pole fan on disc vessels (do not skip rings to
  r ≈ 0.028). Keep the pole vertex un-retreated so the well stays covered.
  Separate plate inner/outer at s = 1 by ~0.024 radius so the Hermite lip has
  area. Keep shared seam relief, crack-fill walls, and disc gravity scaling so
  the pour follows network distance like the bowl follows the wall.
- Alternatives rejected: Leaving a ceramic hole for gold to fill (gold is a
  vein, so the well showed background); flush-decal plate gold (flat vs the
  bowl bead); retreating the shared pole off-axis (opens a star-shaped void
  gold may not cover).
- State/output mapping: `vessel.form` = plate → lathe lip + pole fan shards →
  `buildSeamGeometry` bowl bead + disc pour timing → WebGL.
- Files changed: src/app/kintsugi/fracture.ts, src/app/kintsugi/vessel-lathe.ts,
  src/app/kintsugi-plate-profile.test.ts, docs/toolcraft/agent-worklog.md.
- Verification: plate profile unit tests; targeted kintsugi product tests;
  Playwright strike/repair of Form → Plate on http://127.0.0.1:3002/.
- Skipped checks: full `verify:perf` (post-first-working visual fix; no new
  tessellation budget). `verify:quick` skipped this pass for the same reason
  plus prior line-budget risk in fracture.ts; product tests passed.
- Risks: A crack that exits the rim can still flash a notch if gold walls lag
  the lip cut; a seam through the flat pole can still flicker at grazing
  angles because many shards share the axis vertex.

### Iteration - Restore plate bead, open disc pole

- Request: Plate gold looked flat versus the bowl, and the center flickered
  when a seam ran through the pole.
- Task type: Renderer geometry / visual mismatch (Tier 3).
- User-visible result: Form → Plate repair uses the same raised gold bead as the
  bowl. A seam through the plate center no longer stacks every shard on one
  axis vertex; gold fills the opened hole.
- Source/reference checked: User stills of flat plate gold, pole flicker, and
  bowl seams for the target bead.
- Reference inputs: Chat stills of the live plate (flat veins, pole arrow) and
  the bowl (dimensional gold).
- Docs/contracts read: AGENTS.md, workflow.md, decision-contract.md,
  runtime-boundary.md, core/performance.md, renderer-technique.md,
  component-rules.md, performance.md, acceptance-testing.md,
  systematic-debugging, writing-plans.
- Contract rules applied: `acceptance-product-observable`,
  `renderer-technique-inventory`, `canvas-no-app-ui`, `workflow-required`.
- Decision: Revert the flush-decal plate path so gold is the same raised bead
  as the bowl. On disc vessels, skip the ceramic pole fan and start the shard
  mesh at a ring ~0.028 from the axis; gold still runs to the center and fills
  the hole. Bowl keeps a welded axis pole.
- Alternatives rejected: Keeping flush gold (no bead); welding disc poles like
  the bowl (that was the flicker); retreating the pole vertex off-axis (ring 1
  is closer than the gap, so the fan inverted).
- State/output mapping: `vessel.form` = plate → bowl bead + ceramic hole at the
  disc pole filled by gold → WebGL shards and gold; bowl form unchanged.
- Files changed: src/app/kintsugi/seams.ts, src/app/kintsugi/scene.ts,
  src/app/kintsugi/fracture.ts, src/app/kintsugi-plate-profile.test.ts,
  docs/toolcraft/agent-worklog.md.
- Verification: plate profile unit tests; targeted kintsugi product tests.
- Skipped checks: full `verify:perf` (post-first-working visual fix).
  `verify:quick` if line-budget failures remain in fracture/scene/seams.
- Risks: If gold misses the disc hole a small ceramic well can show; if the
  hole is too small the pole can still flicker.

### Iteration - Plate seams as flush decals

- Request: Remove the remaining sharp ridge where plate gold meets ceramic.
- Task type: Renderer geometry / visual mismatch (Tier 3).
- User-visible result: Form → Plate repair paints gold onto the glaze instead of
  raising a heightfield, so the join no longer catches a geometric lip.
- Source/reference checked: User-annotated plate still (red arrows along the
  gold/ceramic join on well and rim); prior heightfield/inlay/normal-roll passes
  in seams.ts and the gold shader.
- Reference inputs: Chat still of the live plate with five arrows on the ridge.
- Docs/contracts read: AGENTS.md, workflow.md, decision-contract.md,
  runtime-boundary.md, core/performance.md, renderer-technique.md,
  component-rules.md, performance.md, acceptance-testing.md,
  systematic-debugging, writing-plans, threejs-geometry, threejs-webgl,
  threejs-shaders.
- Contract rules applied: `acceptance-product-observable`,
  `renderer-technique-inventory`, `canvas-no-app-ui`, `workflow-required`.
- Decision: On disc vessels, face gold displacement is zero and face normals
  match the ceramic. Crack-fill walls are omitted (their vertical sides were
  the remaining square ridge). Disable the face-on coverage normal roll and
  deepen polygon offset so the coplanar decal does not z-fight. Bowl keeps
  the displaced bead, walls, and edge roll.
- Alternatives rejected: Another relief/inlay/baseSink tweak (veins are one or
  two triangles across, so any height interpolates into a cliff); keeping the
  face-on normal roll; keeping plate crack-fill walls (square sides on a
  shallow well).
- State/output mapping: `vessel.form` = plate → flush face gold + uFlushSeam →
  WebGL seams; bowl form keeps displaced bead + edge roll.
- Files changed: src/app/kintsugi/seams.ts, src/app/kintsugi/scene.ts,
  src/app/kintsugi-plate-profile.test.ts, docs/toolcraft/agent-worklog.md.
- Verification: plate profile unit tests; targeted kintsugi product tests;
  agent-browser Form → Plate strike/repair on the running app.
- Skipped checks: full `verify:perf` (post-first-working visual fix; no new
  tessellation). `verify:quick` if line-budget failures remain in
  fracture/scene/seams.
- Risks: Plate gold reads as a filled crack / inlay rather than a proud bowl
  bead. A hard material edge remains; it should not catch a geometric highlight.

### Iteration 13 - Dark theme only

- Request: Remove theme mode functionality and default to dark theme only.
- Task type: Schema toolbar + product chrome behavior.
- User-visible result: The light/dark theme toggle is gone from desktop and
  mobile toolbars; the app always renders with the dark Toolcraft theme.
- Source/reference checked: Existing `toolbar.theme` schema flag and runtime
  `ToolcraftThemeProvider` default (`dark`).
- Docs/contracts read: AGENTS.md, docs/toolcraft/workflow.md,
  docs/toolcraft/schema-reference.md.
- Contract rules applied: Disable runtime toolbar theme via schema; do not patch
  signed `src/toolcraft`; lock resolved theme in product canvas output.
- Decision: Set `toolbar.theme: false`, remove the theme button from
  `mobile-toolbar-dock`, and mount `DarkThemeLock` with the canvas to call
  `setThemePreference("dark")` on load (overriding any stored light/system
  preference).
- Alternatives rejected: Editing `theme-runtime.tsx` in the copied runtime
  (violates integrity manifest); leaving theme disabled in schema only (stored
  light preference could still apply).
- State/output mapping: No product control targets; theme is runtime chrome only.
  `data-toolcraft-theme="dark"` stays on the runtime shell.
- Files changed: src/app/app-schema.ts, src/app/kintsugi/dark-theme-lock.tsx,
  src/app/kintsugi/kintsugi-canvas.tsx, src/app/kintsugi/mobile-toolbar-dock.tsx,
  src/app/app-schema.test.ts.
- Verification: `npm run verify:quick`.
- Skipped: Full browser perf checkpoint (Tier 2 toolbar-only change).
- Risks: Users who preferred light chrome cannot restore it without a product
  change; stored `appearance.theme.v1` is overwritten to `dark` on each load.

### Iteration 12 - Mobile viewport layout (<768px)

- Request: Below 768px, center canvas controls at the bottom, dock the controls
  panel collapsed above them with ~75% viewport height when expanded, and scale
  the bowl to fit while preserving toolbar zoom and orbit.
- Task type: Product renderer + viewport layout adaptation.
- User-visible result: On narrow viewports the floating desktop panels dock to
  the bottom (toolbar centered, controls sheet above), the artboard auto-fits
  with bottom inset, and the 3D camera pulls back on portrait aspects so the
  vessel stays in frame; desktop layout is unchanged.
- Source/reference checked: User markup screenshot with mobile panel/stack
  annotations.
- Docs/contracts read: AGENTS.md, docs/toolcraft/workflow.md,
  docs/toolcraft/core/layout.md, docs/toolcraft/core/runtime-boundary.md.
- Contract rules applied: runtime shell/panel chrome stays upstream; product
  adapts layout through a null-render viewport helper mounted with the canvas
  output and runtime commands (`canvas.setViewport`, `panels.resetOffset`) rather
  than hand-building controls.
- Decision: Product-owned mobile layout hides the runtime floating toolbar under
  768px, portals a dedicated `mobile-toolbar-dock` to `document.body` (undo/redo,
  zoom, center), docks the controls panel above it, sets 50% default zoom
  with viewport-centered canvas offset, and `scene.ts` bounding-sphere camera fit
  on portrait aspects.
- Alternatives rejected: Patching signed `src/toolcraft` panel placement (breaks
  integrity manifest signature); DOM-repositioning the runtime toolbar (Framer
  Motion transform containing block kept clipping undo/redo).
- State/output mapping: Mobile fit uses `canvas.setViewport` once on breakpoint
  entry; user zoom/pan/orbit afterward stays in runtime state. Camera fit reads
  visual viewport width/height only on mobile.
- Files changed: src/app/kintsugi/mobile-viewport-layout.tsx,
  src/app/kintsugi/mobile-toolbar-dock.tsx,
  src/app/kintsugi/mobile-toolbar-dock.module.css,
  src/app/kintsugi/kintsugi-canvas.tsx, src/app/kintsugi/scene.ts.
- Verification: `npm run typecheck`; vitest kintsugi product suites (59 tests).
- Skipped: Full `npm run verify:quick` (pre-existing line-budget failures);
  browser mobile layout pass (manual dev-server check at 375px recommended).
- Risks: DOM-adaptive panel docking depends on runtime panel data attributes;
  upstream Toolcraft mobile shell would be the durable fix.

### Iteration 1 - Kintsugi 3D visualizer product build

- Request: Build an interactive 3D kintsugi visualizer: procedural ceramic bowl
  in a real WebGL scene, Shatter action fracturing it into irregular Voronoi
  shard meshes, Repair action reassembling it with raised metallic gold seams,
  glaze/fracture/seam/turntable/orientation controls, and still-image plus
  turntable-video export.
- Task type: Full product build: schema, custom WebGL renderer, timeline,
  exports, acceptance data, and performance matrix.
- User-visible result: The canvas shows a studio-lit porcelain bowl; Shatter
  scatters real shard meshes with bisque fracture walls; Repair reassembles them
  and reveals raised gold seams along the fracture network; timeline playback
  spins the turntable; Export PNG downloads kintsugi-vessel.png and Export Video
  encodes the turntable loop.
- Source/reference checked: User prompt and the supplied kintsugi bowl
  photographs.
- Reference inputs: Kintsugi bowl photographs used to calibrate crack topology
  (branching networks with junctions), seam relief (slightly proud of the
  glaze), gold sheen, and glaze finish.
- Docs/contracts read: AGENTS.md, docs/toolcraft/workflow.md,
  docs/toolcraft/assembly-workflow.md, docs/toolcraft/performance.md, and the
  acceptance/verification docs under docs/toolcraft/.
- Contract rules applied: product output must render into the runtime shell
  canvas surface; every acceptance row pairs an automatedTestName with a
  browserTestName; rendererPipeline must declare pass invalidation for every
  interaction scenario; workload scenarios must pin schema-maximum fixtures;
  exports must run inside the export budget caps.
- Decision: three.js WebGLRenderer with fully procedural geometry (analytic arc
  lathe profiles, domain-warped Voronoi fracture on a shared parameter grid,
  junction-split seam ribbon sweep), playback timeline for the turntable, no
  layers, offline export sessions for stills and WebCodecs for video.
- Alternatives rejected: 2.5D canvas compositing (cannot satisfy the real
  mesh-fracture requirement); a physics engine for the settle (a damped
  analytic ease reads the same at far lower cost); shadow-mapped lighting and
  clearcoat glaze (both blew the software-WebGL frame budget for no visible
  gain at product scale); Catmull-Rom lathe profiles (visible terracing under
  glossy glaze; replaced with analytic arcs).
- State/output mapping: Schema targets map through kintsugiTargets and
  readKintsugiSettings(state) into KintsugiSceneManager.applySettings, which
  diffs fracture inputs (geometry rebuild) from material/transform inputs;
  timeline state drives turntable yaw; exports read the same state into offline
  export sessions so preview and export stay identical.
- Files changed: src/app/app-schema.ts, src/app/app-composition.tsx,
  src/app/app-acceptance-data.ts, src/app/app-performance.ts,
  src/app/app-schema.test.ts, src/app/kintsugi-acceptance-product.test.ts,
  src/app/kintsugi-performance-product.test.ts, src/app/kintsugi/ (scene.ts,
  stage.ts, fracture.ts, seams.ts, vessel-profile.ts, kintsugi-canvas.tsx,
  kintsugi-values.ts, png-export.ts, video-export.ts, export-download.ts),
  docs/kintsugi-spec.md, docs/kintsugi-plan.md.
- Verification: pnpm typecheck passed; the vitest product suites (acceptance,
  performance, schema, gates) passed; browser checks in headed Chromium
  confirmed glaze edits recolor the canvas, Shatter and Repair transition
  correctly with gold reveal, turntable spins during playback and holds still
  when paused, orbit works, and Export PNG downloads kintsugi-vessel.png.
- Skipped checks: The browser performance checkpoint (pnpm verify:perf) and the
  per-scenario browser evidence suites it requires were deferred by explicit
  user decision on 2026-07-17 to stop at a working product; the product-worklog
  vitest gate accordingly reports this delivery as uncertified.
- Risks: The certification gates (browser evidence suites, performance
  checkpoint receipt, final production gate) remain outstanding by explicit
  user decision; complete them before treating the app as certified. Software
  WebGL frame timings sit near the budget caps, so future material or lighting
  additions should re-measure before landing.

### Iteration 2 - Click-to-shatter with automatic gold repair

- Request: Replace the Shatter/Repair buttons with clicking the bowl itself; the
  vessel should shatter on the click, pause, then reassemble with gold flowing
  into the cracks. Load whole with no gold. Repeated clicks must add cracks on
  top of the existing ones, originating where the user clicked and integrating
  with the existing break rather than acting as a separate crack system. The
  gold's rendering must not change.
- Task type: Interaction redesign over the existing renderer (fracture seeding,
  scene state machine, control schema, declarations, docs, tests).
- Source/reference checked: The user's prompt and their four plan-rejection
  notes (cracks must originate at the click and integrate with the existing
  break; gold rendering must not change; hold = 1.0s; drop the seed slider
  only), plus the existing fracture/seam modules the change had to fit into.
- Reference inputs: None new. The kintsugi bowl photographs from Iteration 1
  still set the bar for crack topology and seam look, and the current build was
  used as the regression reference for the gold: bead width, junction pooling,
  rim wrap, and the pole-outward draw-on all had to come back unchanged.
- Docs/contracts read: docs/kintsugi-spec.md, docs/kintsugi-plan.md,
  docs/toolcraft/performance.md, and the acceptance/verification docs under
  docs/toolcraft/ that govern the declaration files this change touches.
- Contract rules applied: every acceptance row still pairs an automatedTestName
  with a browserTestName; rendererPipeline declares invalidation for every
  interaction, so `vessel.reset` moved into a rule that does invalidate
  fracture-build and seam-build and `fracture.seed` left the pass cache keys;
  workload scenarios keep their schema-maximum fixtures. Noted limit: the
  primary interaction is now a canvas click with no control target, so it is
  declared as a runtime acceptance row rather than a control row.
- User-visible result: The bowl loads whole and unbroken. Clicking it opens an
  impact rosette centred on the point struck; the shards spread, hold for 1.0s,
  then reassemble as gold draws along every crack. Clicking again breaks it
  further into the same network, up to the 28-shard limit. The panel's Pattern
  seed slider is gone (click position supplies that variety), Density is now
  "Shards per strike", and the vessel-state actions are a single Reset vessel.
- Decision: Model damage as an ordered list of surface impacts, each contributing
  its own batch of Voronoi seeds (one at the impact plus a jittered ring around
  it, so cell bisectors radiate outward) drawn from its own RNG stream.
- Reason: A Voronoi diagram grows by superset: appending seeds preserves every
  existing boundary except where the new seeds win the nearest-seed test. That is
  what makes the second strike carve into the first one's cells and terminate
  against them as one continuous crack network, instead of two overlaid patterns.
  Per-impact RNG streams are what keep earlier batches byte-identical when a new
  one is appended. Measured: 64% of first-strike crack points survive a second
  strike, and the erasure is tightly localized to the new impact (lost points
  mean distance 0.817 from it vs 2.514 for kept points).
- Alternatives rejected: a separate crack layer per click (the two systems would
  cross rather than meet); regenerating one shared seed stream at a larger count
  (reshuffles every existing crack); ring offsets in (θ, s) rather than world
  units (a given Δθ is a tiny world distance near the pole, so the rosette would
  collapse into a sliver there — solved with a local parametric metric).
- State/output mapping: The impact list and the shatter/hold/repair phase are
  scene-internal simulation state, not schema targets; the only new target is
  `vessel.reset`, an incrementing token (a repeated identical value would not
  diff) that clears the list. Zero impacts yields a single Voronoi seed, hence
  uniform ownership, no cuts, no seam paths — the whole bowl through the existing
  code path, with no separate mesh builder.
- Gold: untouched. seams.ts, seam-width.ts, the gold material, the reveal shader,
  rebuildSeams, and applySeamReveal are unchanged; only the lines that choose the
  reveal *target* now read the internal phase instead of a control value.
- Performance: a strike rebuilds the fracture (~250-290ms) and the seam field
  (~110-150ms). Building both before the shatter tween froze the click for 424ms,
  so the seam build is deferred to the hold beat — measured 424ms -> 232ms from
  click to visible motion, with the rest of the cycle unchanged.
- Files changed: src/app/kintsugi/fracture.ts, src/app/kintsugi/scene.ts,
  src/app/kintsugi/kintsugi-values.ts, src/app/kintsugi/kintsugi-canvas.tsx,
  src/app/app-schema.ts, src/app/app-composition.tsx,
  src/app/app-acceptance-data.ts, src/app/app-performance.ts,
  src/app/app-performance-pipeline.ts,
  src/app/kintsugi-acceptance-product.test.ts,
  src/app/kintsugi-performance-product.test.ts, docs/kintsugi-spec.md,
  docs/kintsugi-plan.md.
- Verification: npm run typecheck passed; npm run test passed except the
  pre-existing product-worklog certification gate. Browser pass in Chromium
  against the dev server: loads whole (1 shard, seam reveal 0), cursor turns to a
  pointer only over the bowl, strikes 1-4 give 14/21/28/28 shards, impacts land
  within ~13px of the click once the turntable is frozen, background clicks and
  orbit drags are inert, Reset returns to 1 shard, and the console stays clean.
- Skipped checks: unchanged from Iteration 1 — the browser performance checkpoint
  and per-scenario browser evidence suites remain deferred by user decision.
- Risks: The rebuild-per-strike cost is real and machine-dependent; the vitest
  rebuild budget was raised from 450ms to 1500ms to cover the same call measured
  under full-suite core contention (the seeding change itself is not the cost —
  evenly spread seeds measure slightly slower than the clustered rosette).

### Iteration 3 - Fracture panel reduced to Reset

- Request: Remove the "Shards per strike" control and default it to 6, because
  anything higher makes each click produce too many tiny pieces. Then: does the
  Branching slider provide real value, given no visible difference when dragging
  it — and if it goes, is a Shatter spread slider still worth its own control or
  should the spread be a set value?
- Task type: Control-surface reduction over unchanged rendering (schema,
  settings mapping, declarations, docs, tests); no renderer technique change.
- Source/reference checked: the user's report that Branching reads as no-op, and
  generateImpactSeeds in src/app/kintsugi/fracture.ts, which is what explains it.
- Reference inputs: None new. The Iteration 1 kintsugi photographs still set the
  bar, and the current build was the regression reference for the gold.
- Docs/contracts read: docs/kintsugi-spec.md, docs/kintsugi-plan.md, and the
  performance validators the declarations are checked against
  (performance-fixture-validation.ts, performance-load-profile-validation.ts).
- Contract rules applied: removing a target means purging it everywhere — the
  acceptance inventory, the performance scenarios, the workloadTargets list, and
  the rendererPipeline cache keys and invalidation rules, which now key
  fracture-build and seam-build on `vessel.reset`. Stress scenarios still have
  to declare a fixture, so the three stress rows name the workload they actually
  reach (28 accumulated shards) instead of a control value; their fixtures moved
  from kind "custom" to "many-items", the kind whose value may be a plain count.
- User-visible result: The Fracture panel is now a single Reset vessel action.
  A strike opens 6 pieces instead of 14, which reads as a break rather than
  confetti, and because later strikes add 3 each the vessel now accumulates
  visible history over nine strikes instead of three.
- Decision: Bake all three values as module constants in scene.ts —
  shardsPerStrike = 6, crackBranching = 35, shatterSpread = 18 — keeping
  fracture.ts fully parametric so the values stay tunable in one place.
- Reason: Branching never changed how much the bowl breaks. It splits a *fixed*
  seed budget between rosette-ring seeds and satellites (`ringCount = remaining
  - satelliteCount`), so shard count and total crack length are invariant along
  the whole slider — which is exactly why the user saw no difference. At the new
  6-shard budget it is worse than useless: high values would leave the ring with
  too few seeds and collapse the radial star into a single line. Shatter spread
  is genuinely visible, but only during the ~1s automatic beat between the break
  and the gold, which the user watches rather than authors; a directorial value
  is the right call there, and dropping it leaves nothing to dial in the panel.
- Alternatives rejected: keeping Branching with a narrowed range (it would still
  be a control that changes nothing measurable); keeping Shatter spread alone
  (a one-slider Fracture section for a transient beat); re-deriving Branching so
  it *added* seeds instead of redistributing them (that is the shard-count
  control the user just asked to remove).
- State/output mapping: three targets left the schema and `KintsugiSettings`
  entirely (`fracture.density`, `fracture.branching`, `fracture.spread`), so
  they can no longer appear in saved state, settings transfer, or exports. The
  only Fracture target left is `vessel.reset`.
- Gold: untouched. seams.ts, seam-width.ts, the gold material, and the reveal
  shader were not opened; the repaired bowl renders through the same path.
- Performance: strictly cheaper. Six seeds per strike instead of fourteen means
  a smaller Voronoi build per click, and the accumulation cap is unchanged at 28
  shards, so every declared budget still bounds the same worst case.
- Fixed along the way: trimming the final batch to the remaining shard budget
  could overshoot the cap. generateImpactSeeds rounded a leftover budget of one
  up to a centre-plus-ring pair, so a saturating run landed on 29 shards, one
  past the hard limit every performance budget is declared against. The seed
  count is now exact, and the perf suite asserts the saturated build equals the
  cap rather than merely staying under it.
- Files changed: src/app/kintsugi/scene.ts, src/app/kintsugi/fracture.ts,
  src/app/kintsugi/kintsugi-values.ts, src/app/kintsugi/kintsugi-canvas.tsx,
  src/app/app-schema.ts, src/app/app-acceptance-data.ts,
  src/app/app-performance.ts, src/app/app-performance-pipeline.ts,
  src/app/kintsugi-acceptance-product.test.ts,
  src/app/kintsugi-performance-product.test.ts, docs/kintsugi-spec.md,
  docs/kintsugi-plan.md.
- Verification: npm run typecheck passed; npm run test passed at the accepted
  baseline of 277/278, the single failure being the pre-existing product-worklog
  certification gate. Headless Chromium against the dev server: the bowl loads
  whole, a click breaks it into 6 large readable pieces, it holds and reassembles
  with the gold unchanged (bead width, junction pooling, rim wrap), four strikes
  grow one continuous network with Y-junctions instead of replacing it, and the
  console stays clean.
- Skipped checks: unchanged from Iteration 1 — the browser performance checkpoint
  and per-scenario browser evidence suites remain deferred by user decision.
- Risks: The three baked values are now editable only in source. Whether 6 pieces
  reads as the right break is a look judgement the user makes on screen, not one
  a test can hold; the acceptance suite guards the window it sits in rather than
  the exact number's aesthetics.

### Iteration 4 - Strikes overlay so cracks are permanent

- Request: Two screenshots showing that the second click changed the first
  click's seam pattern. Each subsequent click was supposed to build upon the
  previous one, not change it.
- Task type: Fracture algorithm change (how shard ownership is resolved); no
  change to the gold, the strike cycle, or the control surface.
- Source/reference checked: the user's two annotated screenshots, and the
  ownership pass in src/app/kintsugi/fracture.ts that produces the behaviour.
- Reference inputs: the user's screenshots; the pre-change build as the gold
  regression reference.
- Docs/contracts read: docs/kintsugi-spec.md (cumulative damage claim, renderer
  technique), docs/kintsugi-plan.md, src/app/app-performance.ts (28-shard cap).
- Contract rules applied: the 28-shard hard limit is what every performance
  budget and fixture is declared against, so it is held fixed and the number of
  strikes was traded away instead. No declaration values changed.
- User-visible result: cracks are permanent. A new break runs into the existing
  seams and terminates against them instead of dissolving the ones near it. A
  strike opens 4 pieces and the vessel saturates on the fifth strike
  (4 -> 8 -> 15 -> 21 -> 28) rather than the ninth.
- Decision: resolve Voronoi ownership once per strike and make a vertex's shard
  the *tuple* of per-strike owners, cutting a crack wherever any generation
  disagrees; boundaries are solved against the seed pair of the earliest
  generation the two cells disagree on. Shards per strike drops 6 -> 4, and
  later strikes contribute a seed pair rather than a batch.
- Reason: the user was right and the cause was structural, not a tuning slip.
  One flat Voronoi diagram over the accumulated seeds preserves an old boundary
  only *outside* the territory the new seeds win; inside it the old boundaries
  do not move, they cease to exist. Measured on the shipped build: beyond 0.75
  world units from the new impact 96% of the previous crack length came back
  byte-identical, but within it essentially none did — 39% of the first strike's
  crack length erased per click. It was not a density artifact (59.4% preserved
  at the old 14 shards/strike vs 61.0% at 6).
- Alternatives rejected: an additively-weighted (power) Voronoi that penalizes
  later strikes so they claim less ground — prototyped and measured, it only
  moved preservation 61% -> 68% even at a heavy penalty, because within a new
  rosette's own footprint its seeds still own everything; raising the 28-shard
  cap to buy back strikes (it is the proven performance envelope); leaving it
  and weakening the spec's cumulative-damage claim to match.
- State/output mapping: unchanged. No target added or removed; the impact list
  is still the durable state and `vessel.reset` still clears it.
- Gold: untouched. seams.ts, seam-width.ts, the gold material and the reveal
  shader were not opened. The seam network handed to them is denser at
  saturation (65 paths vs 50), which is more junction pooling through the
  existing width model, not a new look.
- Performance: unchanged in shape and cost. Ownership is still one pass over the
  grid; per-strike owners come from the running nearest-seed sampled at each
  batch boundary, so no extra scans. Measured builds: 129ms at one strike, 244ms
  at saturation, against a 1500ms gate and the ~250-290ms the pre-change build
  measured. The shard ceiling is enforced by resolving the history and dropping
  a strike that would overshoot, so accumulation still lands exactly on 28.
- Fixed along the way: the acceptance survivorship assertion only checked points
  more than one world unit from the new impact, which is why this shipped. It
  now asserts the real property across the whole network — every first-strike
  crack point is still present, >90% byte-identical and none displaced by more
  than 0.0062 world units (a fifth of the fracture grid pitch).
- Files changed: src/app/kintsugi/fracture.ts, src/app/kintsugi/scene.ts,
  src/app/kintsugi-acceptance-product.test.ts,
  src/app/kintsugi-performance-product.test.ts, docs/kintsugi-spec.md.
- Verification: npm run typecheck passed; npm run test passed at the accepted
  baseline of 277/278, the single failure being the pre-existing product-worklog
  certification gate. Headless Chromium against the dev server: the bowl loads
  whole, strikes accumulate into one continuous network with Y-junctions and
  pooled junctions, the gold reads unchanged, no slivers or degenerate shards
  appear at saturation, and the console stays clean.
- Skipped checks: unchanged from Iteration 1 — the browser performance checkpoint
  and per-scenario browser evidence suites remain deferred by user decision. A
  screenshot-differencing check of on-screen gold persistence was attempted and
  discarded as invalid: a control pair with no click between shots overlapped
  13.2%, indistinguishable from the with-click figures, so the vessel pose does
  not register between screenshots and the measurement carries no signal. The
  parameter-space measurement above is the evidence.
- Risks: shards now outrun seeds, so the strike budget is set by a measured
  growth curve rather than arithmetic; a future change to seeds per strike moves
  where the vessel saturates and needs re-measuring. Five strikes of history is
  fewer than the nine the previous model allowed — the trade the user chose.

### Iteration 5 - The clicked point is the crack junction

- Request: click-to-shatter targeting was inaccurate. The plan documents that the
  shatter originates where the user clicks, but each click looked like it produced
  arbitrary shards; make the clicked point a junction of the shards.
- Task type: Fracture seeding change (where a strike's Voronoi seeds are placed);
  no change to the gold, the strike cycle, the shard cap, or the control surface.
- Source/reference checked: the user's report; the spec's "cracks radiate outward
  from exactly where the user hit it" claim; the seeding and hit-conversion code in
  src/app/kintsugi/fracture.ts and the raycast in src/app/kintsugi/scene.ts.
- Reference inputs: the pre-change build as the regression reference for the gold
  and the break beat.
- Docs/contracts read: docs/kintsugi-spec.md (interaction model, cumulative
  damage), docs/kintsugi-plan.md, src/app/app-performance.ts (28-shard cap).
- Contract rules applied: the 28-shard hard limit every performance budget is
  declared against is held fixed; no declaration values changed. Two recorded
  acceptance numbers were re-measured rather than the behaviour re-tuned to them.
- User-visible result: the point clicked is now where the cracks meet. Three gold
  runs converge on it and the seam builder classifies all three ends as junctions,
  so the gold pools there. Verified at the rim, mid-wall, and the bowl's centre.
- Decision: ring each strike's seeds around the clicked point with (a) NO seed at
  the point, (b) all ring seeds at exactly equal distance from it, (c) the ring
  centred on the domain-warped image of the point, (d) branching satellites placed
  strictly outside the ring, and (e) later strikes raised from two seeds to three.
  Ring offsets moved from (theta, s) into an orthonormal surface tangent frame.
- Reason: each is the direct cause of a specific miss. A Voronoi seed is a cell
  INTERIOR, so the old centre seed buried every click mid-shard — measured 0.11 to
  0.21 world units from the nearest crack, tens of pixels on screen, which is the
  "arbitrary shards" the user saw. Equal radii are what make the bisectors
  converge: the bisector of two points equidistant from P passes through P, and the
  old per-seed radius jitter (0.75-1.3x) pushed the meeting point off the click.
  Ownership compares warped vertex positions to raw seeds, so the star converges at
  whatever point warps to the ring centre — up to warpAmplitude (0.085) away until
  the centre is warped too. A satellite inside the ring wins the surface at the
  click and steals the junction. And two equidistant seeds share ONE boundary,
  which runs through the click rather than meeting there, so later strikes needed a
  third. Measured after: nearest crack 0.0002-0.0049 world units from the click
  (the fracture grid resolves ~0.031), three runs meeting, at every s from 0 to
  0.999. The tangent frame also retires the (theta, s) metric hack and the rim/pole
  clamps that skewed the ring where parameter space is anisotropic.
- Alternatives rejected: keeping later strikes at two seeds — it holds the click on
  a crack just as exactly and costs no accumulation headroom, but a single line
  through the point is not the junction the user asked for; refining the raycast to
  invert against the skin actually hit rather than the midsurface — measured worst
  case 0.0068 (outer) and 0.023 (inner) world units, both under the grid pitch, so
  it cannot move the rendered junction.
- State/output mapping: unchanged. The impact list is still the durable state and
  `vessel.reset` still clears it.
- Gold: untouched. seams.ts, seam-width.ts, the gold material and the reveal shader
  were not opened. The network handed to them has one more junction per later
  strike, which is more pooling through the existing width model, not a new look.
- Performance: unchanged in shape. Seed placement is the same O(seeds) work with a
  tangent frame instead of a parameter metric. Both rebuild gates pass.
- Cost accepted: later strikes carry three seeds instead of two, so accumulation
  steps into the 28-shard ceiling in coarser jumps. Measured over 12 random
  8-click sequences, strikes that land before saturation fell from 3.92 to 3.42 on
  average (both min 3, max 4), and the typical progression is 4 -> 9 -> 17 -> 26.
- Re-measured, not re-tuned: the survivorship worst-drift bar moved 0.0062 ->
  0.0078 and the byte-identical share 0.90 -> 0.88 (actual 89.9%). Cause is
  understood and recorded at the assertions: a three-ray star cuts three lines out
  through the existing network instead of two, so half again as many old crack
  points sit at a crossing that must be re-solved. The property still holds — the
  old network survives, displaced by a quarter of one grid cell at worst. The
  saturated-shard assertion changed from `=== 28` to within a strike's worth of 28,
  because a strike that would overshoot is dropped whole and the steps are coarser.
- Not a targeting bug, worth knowing: with playback running the turntable keeps
  yawing through the ~5.4s shatter -> hold -> repair -> reveal cycle, which at the
  default 8s timeline is ~243 degrees. The junction is cut exactly where the user
  clicked on the surface, but by the time the gold settles that surface point has
  rotated away from the screen position clicked. Verifying against a settled
  screenshot with playback running shows a ~200px miss that is entirely this
  rotation; pausing playback shows the junction dead centre in the click marker.
- Files changed: src/app/kintsugi/fracture.ts, src/app/kintsugi/scene.ts (comment
  only), src/app/kintsugi-acceptance-product.test.ts,
  src/app/kintsugi-performance-product.test.ts, docs/kintsugi-spec.md,
  docs/kintsugi-plan.md.
- Verification: npm run typecheck passed; npm run test passed at the accepted
  baseline of 277/278, the single failure being the pre-existing product-worklog
  certification gate. The acceptance suite now asserts the junction directly:
  nearest crack within 0.0062 world units of the strike, at least three runs
  ending there, and every one of them classified "junction". Headless Chromium
  against the dev server, playback paused: three successive clicks each opened a
  junction inside its click marker, each earlier network survived intact, the gold
  reads unchanged, and the console stayed clean. A temporary probe confirmed the
  recorded impact projects back to within 7-10px of the cursor on a 1920-wide
  canvas, under the ~15px the fracture grid can resolve.
- Skipped checks: unchanged from Iteration 1 — the browser performance checkpoint
  and per-scenario browser evidence suites remain deferred by user decision.
- Risks: the equal-radius ring, the empty centre, the warped centre, and outside-
  the-ring satellites are each load-bearing for click accuracy and none of them
  looks load-bearing locally; the comments at generateImpactSeeds say so. A future
  change to seeds per strike moves where the vessel saturates and needs
  re-measuring. Line budgets in fracture.ts (2287/1000) and the acceptance test
  (588/500) were already over before this change and grew further.

### Iteration 6 - Star size and ray count follow where the click landed

- Request: the user proposed varying a strike between two and three seeds
  depending on the click and its location, and relaxed the requirement: either a
  junction OR a crack forming directly under the click is acceptable.
- Task type: Fracture seeding change (how a strike's ring is sized and how many
  rays it spends); no change to the gold, the strike cycle, the shard cap, or the
  control surface.
- Source/reference checked: Iteration 5's own seeding code and its "cost accepted"
  note; `resolveOwnership` in src/app/kintsugi/fracture.ts, which is where the
  reason a ring can fail to reach its own centre turned out to live.
- Reference inputs: the Iteration 5 build as the regression reference, measured
  under the identical harness rather than quoted from the earlier entry.
- Docs/contracts read: docs/kintsugi-spec.md (interaction model, cumulative
  damage), docs/kintsugi-plan.md, the 28-shard cap in src/app/app-performance.ts.
- Contract rules applied: the 28-shard hard limit is held fixed and no declaration
  values changed. Both accumulation and accuracy were re-measured against the
  previous behaviour with one harness, so the comparison is internally consistent.
- User-visible result: the break originates on the click in cases where it did not
  before — a strike landing near existing damage used to miss by as much as 0.08
  world units. Clicks on untouched glaze open a three-ray junction; clicks next to
  an existing seam run a crack through the point and meet that seam a short run
  away, usually three-ways because the older cell joins in. The vessel also takes
  more strikes before saturating.
- Decision: (a) size the ring to `min(jittered starRadius, distance to nearest
  existing seed)`, and (b) spend two rays instead of three when an existing crack
  is estimated within half a star radius of the click, keeping three otherwise.
  The estimate is the per-generation distance to the bisector of the two nearest
  seeds, `(d2^2 - d1^2) / 2L`, taken in the space ownership resolves in.
- Reason: (a) is a correctness fix Iteration 5 missed. A generation's owner is the
  nearest seed among ALL seeds up to it, not just the strike's own, so a ring only
  owns surface where it beats the older seeds; an earlier seed closer to the click
  than the ring radius owns the click outright and the new bisectors never reach
  it. Measured on the pre-change build: a strike 50px from an earlier one landed
  0.0834 world units off, and the worst case over 12 random 8-click sequences was
  0.0505 — well past the ~0.031 grid pitch, so visibly off. Iteration 5's
  0.0002-0.0049 was measured on clicks that happened to be far from existing
  seeds. Pulling the ring in to exactly that seed's distance makes the click
  equidistant from the old seed and every new one, so the old cell joins the star
  as another participant and even a two-seed strike meets there three-ways. (b) is
  the user's proposal and costs no accuracy: both counts put a crack exactly on the
  click, because equal radii do that, not the ray count. Spending the third ray
  only where a lone line would have nothing to run into recovers most of
  Iteration 5's accumulation cost.
- Measured, same harness for both builds: worst nearest-crack distance over 12
  random 8-click sequences 0.0505 -> 0.0053, and over three deliberately awkward
  sequences (two clicks ~50px apart, a rim-lip click, a pole click) worst 0.0060.
  Landing strikes before saturation 3.33 -> 3.75 (min 3, max 4), so the vessel now
  takes about as many strikes as it did before the click became a junction at all.
  Typical progression 4 -> 8 -> 14 -> 22.
- Alternatives rejected: adding a random coin flip on top of the location rule, as
  the request literally allowed — dropped because it buys no accuracy and makes
  identical situations behave differently for no reason the user could read off the
  screen, where "there was already a crack near it" is legible. Flooring the ring
  radius to avoid small cells — rejected because the floor is exactly what
  reintroduces the miss, and the sliver check showed the floor is not needed.
- State/output mapping: unchanged. The impact list is still the durable state and
  `vessel.reset` still clears it. Seeding stays prefix-deterministic, so the
  cap-retry loop and reload restoration reproduce the same network.
- Gold: untouched. No seam module was opened.
- Performance: unchanged in shape. The two additions are O(seeds) scans over at
  most 28 seeds per strike, against a build that samples a 200x72 grid. Both
  rebuild gates pass.
- Sliver check: the tighter rings do not produce specks. Smallest per-shard glaze
  area over the random sequences is 2e-5 world units against 4e-5 on the previous
  build — the same order, and tiny tuple cells where two generations' boundaries
  nearly coincide predate both.
- Test bars: none moved. The acceptance junction assertions and the saturated-shard
  range from Iteration 5 all still hold as written.
- Files changed: src/app/kintsugi/fracture.ts, docs/kintsugi-spec.md,
  docs/kintsugi-plan.md.
- Verification: npx tsc --noEmit passed; npm run test at the accepted baseline of
  277/278, the single failure being the pre-existing product-worklog certification
  gate. Headless Chromium against the dev server with playback paused: four clicks
  in two close pairs — junctions centred in the marker on untouched glaze, a crack
  through the marker on the two-seed strikes, every earlier junction intact,
  console clean.
- Skipped checks: unchanged — the browser performance checkpoint and per-scenario
  browser evidence suites remain deferred by user decision.
- Risks: the ring radius clamp is load-bearing for accuracy on an already-broken
  vessel and looks like a mere size tweak; the comment at generateImpactSeeds says
  so. `nearbyCrackReach` only decides ray count, so a wrong value costs legibility,
  not accuracy. Line budgets in fracture.ts (now 2404/1000) were already over.

## Evidence

- Source reviewed: user prompt requirements and supplied kintsugi bowl
  photographs; src/app/app-schema.ts; src/app/kintsugi/ renderer modules;
  src/app/app-performance.ts; src/app/app-acceptance-data.ts.
- Contract applied: runtime shell canvas ownership, paired
  automatedTestName/browserTestName acceptance rows, rendererPipeline
  interaction invalidation coverage, schema-maximum workload fixtures, and
  export budget caps.
- Browser: headed Chromium session against the dev server verified shatter,
  repair with gold-seam reveal, glaze recolor, turntable playback/pause, orbit,
  and PNG download; screenshots reviewed against the reference photographs.

## Verification

- Run: pnpm typecheck (tsc --noEmit) passed.
- Run: vitest product suites (acceptance, performance, schema, gates) passed;
  the product-worklog gate is the sole open item because the deferred
  performance-checkpoint receipt does not exist.
- Browser: Playwright-driven Chromium session verified the product flows and
  captured screenshots of the repaired and shattered states.
- Deferred by explicit user decision (2026-07-17): pnpm verify:perf performance
  checkpoint, the per-scenario browser evidence suites, and the final
  production certification gate.

## Risks

- Risk: The certification gates (pnpm verify:perf performance checkpoint, the
  browser evidence suites, and pnpm verify:final) remain outstanding by
  explicit user decision; complete them before treating the app as certified.
- Risk: Software-WebGL frame timings sit close to the 120 ms frame-gap cap;
  re-measure after any lighting or material change.

### Iteration - Procedural vessel presets (plate, vase, mug)

- Request: Add curated vessel presets from the photos in
  `docs/kintsugi/references/vessels` (plate, vase, mug) using procedural lathe
  profiles, not imported GLBs. Mug handle should fracture when clicked or when a
  seam reaches it. Existing glaze presets must apply to every form.
- Task type: Schema + renderer geometry (Tier 3).
- User-visible result: A Vessel Form picker (Bowl, Plate, Vase, Mug). Plate is a
  shallow dinner plate with a short rim and foot ring. Vase is a tall meiping with
  high shoulders and a short flared neck. Mug is a tapered cup with a thick C
  handle. Switching form resets break history. Glazes still swap as materials.
- Source/reference checked: Top/bottom/side/three-quarter photos under
  `docs/kintsugi/references/vessels/{mug,plate,vase}/`.
- Reference inputs: Those stills as silhouette authority; handle fracture rule
  from the user (click or natural seam).
- Docs/contracts read: AGENTS.md, workflow.md, runtime-boundary.md,
  assembly-workflow.md, control-selection.md, layout.md, schema-reference.md,
  renderer-technique.md, component-rules.md.
- Contract rules applied: `controls-section-inventory-required`,
  `controls-product-coverage`, `imagePicker` for visual form choice,
  `canvas-no-app-ui`, fracture rebuild invalidation on `vessel.form`.
- Decision: Procedural lathe presets (same `VesselSurfaces` API as the bowl) plus
  a mug handle chart that shares Voronoi ownership so cracks can enter the handle.
  Rejected bundling GLBs because fracture is parametric.
- Alternatives rejected: GLB mesh import; segmented labels without swatches;
  mug as body-only with a non-fracturing handle.
- State/output mapping: `vessel.form` → `readKintsugiSettings.vesselPreset` →
  `KintsugiSceneManager.setVesselPreset` → `createVesselSurfaces` → fracture/seams
  rebuild; `vessel.glaze` unchanged.
- Files changed: src/app/kintsugi/vessel-library.ts, vessel-lathe.ts,
  vessel-profile.ts, fracture.ts, seams.ts, scene.ts, kintsugi-values.ts,
  kintsugi-canvas.tsx, app-schema.ts, app-acceptance-data.ts,
  app-performance.ts, app-performance-pipeline.ts, product tests,
  docs/kintsugi-spec.md, public/vessels/*.
- Verification: targeted unit tests plus `verify:quick` (see below).
- Skipped checks: full `verify:perf` (post-first-working feature loop; vessel
  picker is a one-shot rebuild, not a drag workload). Targeted perf scenario
  `perf-vessel-form-change` added.
- Risks: mug handle gold uses a second field grid and may be denser than the
  body; handle/body crack stitching at the attachment is 3D-nearest-cell, not a
  shared mesh seam.

### Iteration - Plate lathe traced from reference stills

- Request: Match the plate form to the photos in
  `docs/kintsugi/references/vessels/plate` exactly, starting with this vessel
  before vase and mug.
- Task type: Renderer geometry (Tier 3).
- User-visible result: Form → Plate is a low saucer with a cup well at ~0.60
  radius, a flat brim, a raised lip, a nearly vertical outer wall, and a foot
  ring at ~0.51 radius. Height is ~0.11 of the rim radius. No handmade wobble.
- Source/reference checked: plate top/bottom/side/three-quarter stills.
- Reference inputs: Those five stills. Side bbox height is foreshortened disk,
  not thickness; equatorial edge span and bottom-view foot ring supplied the
  silhouette.
- Docs/contracts read: AGENTS.md, workflow.md, decision-contract.md,
  runtime-boundary.md, component-rules.md, renderer-technique.md,
  acceptance-testing.md, performance.md.
- Contract rules applied: `acceptance-product-observable`,
  `renderer-technique-inventory`, `canvas-no-app-ui`.
- Decision: Rebuild plate knots from measured radii/height. Keep the shared
  lathe + fracture API. Rejected treating the full side-photo bbox as vessel
  height (that is a ~5° disk projection).
- Alternatives rejected: Imported mesh; keeping the previous rising-dish
  silhouette; copying the mug/vase in the same pass.
- State/output mapping: `vessel.form` = plate → `createLatheVesselSurfaces`
  plate knots → WebGL vessel.
- Files changed: src/app/kintsugi/vessel-lathe.ts,
  src/app/kintsugi-plate-profile.test.ts, docs/kintsugi-spec.md,
  docs/toolcraft/agent-worklog.md.
- Verification: targeted plate silhouette unit test; Playwright screenshots of
  Form → Plate on the running app; product tests and typecheck. `verify:quick`
  still fails on pre-existing line-budget violations in fracture/scene/seams.
- Skipped checks: full `verify:perf` (post-first-working silhouette edit; plate
  tessellation budget unchanged). Targeted browser acceptance for vessel form
  already exists; this pass adds geometry assertions rather than a new control.
- Risks: vase and mug still use the old eyeballed silhouettes. Plate rim can
  look slightly faceted because the shared theta grid was sized for the bowl.

### Iteration - Plate lip recess and outer meridian

- Request: The plate still did not match the stills: no recess at the lip, wrong
  side profile, wrong underside/foot.
- Task type: Renderer geometry (Tier 3).
- User-visible result: The outer meridian now climbs a short wall, crests, and
  turns inward/down onto the brim so the lip is a raised ring. Inner s=1 stays
  on that lower brim. Underside slopes to a foot ring at r ≈ 0.51.
- Source/reference checked: User-annotated current vs reference stills; cropped
  side reference; top.png dark band at r 0.93–0.97 (inner lip face).
- Reference inputs: Chat stills of the live plate (wrong) vs
  `docs/kintsugi/references/vessels/plate` (authority).
- Docs/contracts read: systematic-debugging skill; prior plate lathe contracts.
- Contract rules applied: `acceptance-product-observable`.
- Decision: Put the lip on the outer knots after the crest (s 0.982→1) instead
  of a same-height rim cap, which filled a flat top. Tests now require inner
  rim lower than the crest.
- Alternatives rejected: Same-height outer/inner rim join; treating bbox height
  as wall height.
- State/output mapping: `vessel.form` = plate → plateOuter/plateInner knots.
- Files changed: src/app/kintsugi/vessel-lathe.ts,
  src/app/kintsugi-plate-profile.test.ts, docs/toolcraft/agent-worklog.md.
- Verification: plate silhouette unit test; vessel-form fracture rebuild test.
- Skipped checks: full `verify:perf` / `verify:quick` (pre-existing line-budget
  failures in fracture/scene; silhouette-only edit).
- Risks: Hermite overshoot at the lip crest; theta faceting on the thin lip.

### Iteration - Plate rim thickness and well depth

- Request: Match rim thickness and plate depth to
  `docs/kintsugi/references/vessels/plate/three-quarter-1.png` before other
  silhouette issues.
- Task type: Renderer geometry (Tier 3).
- User-visible result: Form → Plate is a thick ceramic slab. The outer wall is a
  rounded bullnose spanning most of the height (~0.175 of rim radius). The well
  sits ~0.13 below the brim, with a short steep booge. Inner and outer meridians
  join at rim height; the
  previous thin standing lip is gone.
- Source/reference checked: `docs/kintsugi/references/vessels/plate/three-quarter-1.png`
  versus the live thin-lip model (annotated outer-edge stills).
- Reference inputs: three-quarter-1.png (authority for rim/depth); user-annotated
  current model showing a thin vertical lip.
- Docs/contracts read: AGENTS.md, workflow.md, decision-contract.md,
  runtime-boundary.md, core/performance.md, component-rules.md,
  renderer-technique.md, performance.md, acceptance-testing.md,
  systematic-debugging, writing-plans, threejs-geometry.
- Contract rules applied: `acceptance-product-observable`,
  `renderer-technique-inventory`, `canvas-no-app-ui`.
- Decision: Rebuild plate knots so the outer meridian climbs a tall bullnose and
  crests at s=1, and the inner meridian keeps a deep well then a brim at the same
  height. Rejected keeping the post-crest drop onto a lower brim (that read as a
  paper-thin lip).
- Alternatives rejected: Scaling the old lip uniformly; treating side-photo bbox
  as extra height without thickening the wall.
- State/output mapping: `vessel.form` = plate → plateOuter/plateInner knots →
  WebGL vessel.
- Files changed: src/app/kintsugi/vessel-lathe.ts,
  src/app/kintsugi-plate-profile.test.ts, docs/kintsugi-spec.md,
  docs/toolcraft/agent-worklog.md.
- Verification: targeted plate silhouette unit test; Playwright screenshot of
  Form → Plate on the running app.
- Skipped checks: full `verify:perf` (post-first-working silhouette edit;
  tessellation budget unchanged). `verify:quick` skipped if pre-existing
  line-budget failures in fracture/scene remain.
- Risks: Hermite overshoot at the bullnose; underside of the brim may still need
  a later pass once rim/depth are accepted.

### Iteration - Plate lip recess (not a slab)

- Request: The plate read as a flat slab. The reference has a thin almost-vertical
  lip that recesses at a slight angle onto a horizontal surface.
- Task type: Renderer geometry (Tier 3).
- User-visible result: Form → Plate has a thin standing lip at the perimeter.
  Inside the lip the interior drops at a slight angle onto a wide brim below the
  lip height, then a shallower central well. It is no longer a filled disc.
- Source/reference checked: `docs/kintsugi/references/vessels/plate/three-quarter-1.png`
  and the user-annotated live slab (red arrow on the unrecessed top).
- Reference inputs: three-quarter-1.png; chat still of the slab vs the saucer.
- Docs/contracts read: systematic-debugging, threejs-geometry, prior plate lathe
  contracts.
- Contract rules applied: `acceptance-product-observable`.
- Decision: Keep the lip join at s=1 (thin radial cap) but put the inner brim
  well below that height so the lip can recess. Rejected joining inner/outer
  across a same-height brim, which filled the dish into a slab.
- Alternatives rejected: Thick bullnose slab; raising the well walls to rim height.
- State/output mapping: `vessel.form` = plate → plateOuter/plateInner knots →
  WebGL vessel.
- Files changed: src/app/kintsugi/vessel-lathe.ts,
  src/app/kintsugi-plate-profile.test.ts, docs/kintsugi-spec.md,
  docs/toolcraft/agent-worklog.md.
- Verification: targeted plate silhouette unit test; Playwright screenshot of
  Form → Plate.
- Skipped checks: full `verify:perf` (post-first-working silhouette edit).
- Risks: Hermite may soften the inner lip face; central well depth may still
  need a later pass.

### Iteration - Plate from Blender mesh

- Request: Read the open Blender plate file over MCP and bring that mesh into
  the app as the Plate vessel selection. Do not inspect camera, lighting, or
  materials.
- Task type: Renderer geometry (Tier 3).
- User-visible result: Form → Plate uses the Blender “Plate” silhouette (foot
  ring, underside, vertical outer lip, crest, inner recess, brim, shallow well),
  scaled to rim radius 1. Fracture and gold still run on the shared lathe.
- Source/reference checked: Live Blender scene via MCP `get_scene_info` /
  `get_object_info` / evaluated mesh walk of object `Plate` (802-vert cage,
  32-segment lathe, two poles, Subdivision viewport level 2).
- Reference inputs: Open Blender file object `Plate` (mesh only).
- Docs/contracts read: AGENTS.md, workflow.md, control-selection.md, layout.md,
  runtime-boundary.md, core/performance.md, renderer-technique.md,
  performance.md, acceptance-testing.md, writing-plans, brainstorming, browser.
- Contract rules applied: `acceptance-product-observable`,
  `renderer-technique-inventory`, `canvas-no-app-ui`, `workflow-required`.
- Decision: Sample the cage meridian pole-to-pole and replace `plateOuter` /
  `plateInner` knots. Keep `VesselSurfaces` so Voronoi shards still work.
- Alternatives rejected: Importing the subdivided triangle mesh or a GLB
  (fracture is parametric); using viewport-subdiv point cloud without an ordered
  walk (lost the foot ring).
- State/output mapping: `vessel.form` = plate → Blender-sampled lathe knots →
  `createLatheVesselSurfaces` → WebGL vessel.
- Files changed: src/app/kintsugi/vessel-lathe.ts,
  src/app/kintsugi-plate-profile.test.ts, docs/kintsugi-spec.md,
  docs/toolcraft/agent-worklog.md.
- Verification: targeted plate silhouette unit test; `verify:quick` if line
  budgets allow; agent-browser Form → Plate on the running app.
- Skipped checks: full `verify:perf` (post-first-working silhouette swap;
  tessellation budget unchanged). Camera/lights/materials in Blender unused.
- Risks: Hermite smoothing between cage knots is close to, not identical with,
  Catmull-Clark subdiv; knife-edge lip at s=1 makes the rim strip degenerate.

### Iteration - Plate gold seams and pole geometry

- Request: Make plate gold seams match the bowl's metallic raised beads, without
  changing bowl seams. Fix the glitched geometry where cracks meet at the plate
  center.
- Task type: Renderer geometry / visual mismatch (Tier 3).
- User-visible result: Form → Plate, after repair, shows rounded metallic gold in
  the well cracks (not a flat cream stroke or an empty black slot). The well
  center is an open gold pool instead of a white z-fighting patch.
- Source/reference checked: User top-down screenshot of the live plate (black
  gaps, cream edges, circled center glitch); bowl seam construction in
  seams.ts / scene.ts gold shader (unchanged path for tall vessels).
- Reference inputs: Chat still of the shattered plate, top-down, with the center
  artifact marked.
- Docs/contracts read: AGENTS.md, workflow.md, decision-contract.md,
  runtime-boundary.md, core/performance.md, renderer-technique.md,
  component-rules.md, performance.md, acceptance-testing.md,
  systematic-debugging, writing-plans, brainstorming, threejs-geometry,
  threejs-shaders.
- Contract rules applied: `acceptance-product-observable`,
  `renderer-technique-inventory`, `canvas-no-app-ui`, `workflow-required`.
- Decision: Plate-only `poleSampling: "disc"` so the first fracture ring sits
  outside the junction gap; retreat each shard's pole vertex along its un-relaxed
  bisector so shards no longer share r=0; boost seam relief on shallow
  height/radius vessels; polygon-offset the gold and roll its normal only when
  the camera looks straight at the vein. Bowl keeps `poleSampling: "cap"` and
  relief scale 1.
- Alternatives rejected: Disabling pole refine for every radial vessel (vase/mug
  bases still want cap sampling); relaxing pole retreat directions (they cancel
  around the axis); changing the shared gold albedo/roughness (would retint the
  bowl).
- State/output mapping: `vessel.form` = plate → disc meridian + pole retreat +
  face-on relief/normal roll → WebGL shards and gold; bowl form uses the prior
  cap meridian and relief.
- Files changed: src/app/kintsugi/vessel-profile.ts, vessel-lathe.ts,
  fracture.ts, seams.ts, scene.ts, src/app/kintsugi-plate-profile.test.ts,
  docs/toolcraft/agent-worklog.md.
- Verification: plate pole/gold unit tests; existing kintsugi acceptance and
  performance product tests; `npm run verify:quick`; agent-browser Form → Plate
  strike/repair vs Form → Bowl.
- Skipped checks: full `verify:perf` (post-first-working visual fix; no new
  drag workload, tessellation budget unchanged aside from plate first-ring
  spacing).
- Risks: Pole retreat can leave a small star-shaped hole if gold coverage misses
  a junction; face-on normal roll is view-dependent and could over-brighten a
  plate photographed from directly above. A shallow well still shows a small
  bright pole facet on the unbroken plate (disc UV at rho = 0); it is no longer
  the shattered z-fighting patch.

### Iteration - Plate seams match bowl (no relief boost)

- Request: Plate gold still looked more raised than the bowl, with a white pole
  circle, pinched center geometry, a centerline ridge, and a rim pour that did
  not match the bowl.
- Task type: Renderer geometry / visual mismatch (Tier 3).
- User-visible result: Form → Plate repair uses the same authored gold height as
  the bowl, a flatter inlay in the well, no polar white disc, and a pour that
  keeps moving through the brim instead of stalling there.
- Source/reference checked: User annotated plate/bowl stills (raised bead, white
  pole, ridge, rim wrap); bowl path in seams.ts (no plate-only height boost).
- Reference inputs: Chat stills of the live plate (gold ridges, white pole,
  jagged center, mid-pour black gaps).
- Docs/contracts read: AGENTS.md, workflow.md, decision-contract.md,
  runtime-boundary.md, core/performance.md, core/timeline-animation.md,
  renderer-technique.md, component-rules.md, performance.md,
  acceptance-testing.md, systematic-debugging, writing-plans, threejs-geometry,
  threejs-animation, threejs-textures, threejs-materials.
- Contract rules applied: `acceptance-product-observable`,
  `renderer-technique-inventory`, `canvas-no-app-ui`, `workflow-required`.
- Decision: Remove the shallow-vessel relief multiplier (it doubled plate height).
  Flatten the well bead into an inlay, drop extra pole doming, start disc
  fracture/gold on an 0.008 ring with pole-refine packing, and scale Y-gravity
  and rim-crest reveal down on disc vessels so the front is network distance.
- Alternatives rejected: Boosting plate relief to "read" face-on (that was the
  last failure); filling every pole column with gold (that painted the white
  disc); leaving pole fans at s = 0 (400 coincident axis vertices).
- State/output mapping: `vessel.form` = plate → disc meridian from r≈0.008 +
  inlay displacement + reduced gravity → WebGL shards and gold; bowl form
  unchanged (cap sampling, smoothstep bead, full gravity).
- Files changed: src/app/kintsugi/seams.ts, fracture.ts, scene.ts,
  vessel-lathe.ts, vessel-profile.ts, src/app/kintsugi-plate-profile.test.ts,
  docs/toolcraft/agent-worklog.md.
- Verification: plate profile unit tests; kintsugi acceptance and performance
  product tests (67 passed); Chrome screenshot of Form → Plate strike/repair on
  the running app at http://127.0.0.1:3002/.
- Skipped checks: `npm run verify:quick` (pre-existing line-budget failures on
  fracture/scene/seams); full `verify:perf` (post-first-working visual fix;
  tessellation budget unchanged).
- Risks: A pinprick ring remains at the well center instead of a true pole; if
  gold misses a junction a tiny hole can still show. Hermite well dome is shallow
  so a perfectly overhead env reflection can still pick up a small highlight.

### Iteration - Plate fillets from Blender subsurf

- Request: Plate lip, outer wall, underside, and foot transitions were too sharp
  versus the live Blender model.
- Task type: Renderer geometry / visual mismatch (Tier 3).
- User-visible result: Form → Plate uses Catmull-Clark rounded foot and rim
  fillets from the evaluated Blender mesh instead of knife-edge cage corners.
- Source/reference checked: Blender MCP on object `Plate` (Subdivision viewport
  levels=2, render=3, Catmull-Clark). Meridian-plane walk of the evaluated mesh
  (12,802 verts) vs the 802-vert cage.
- Reference inputs: Open Blender file object `Plate`; user-annotated app
  screenshots of sharp rim/foot corners.
- Docs/contracts read: AGENTS.md, workflow.md, runtime-boundary.md,
  core/performance.md, decision-contract.md, renderer-technique.md,
  performance.md, component-rules.md, writing-plans, brainstorming,
  threejs-geometry.
- Contract rules applied: `acceptance-product-observable`,
  `renderer-technique-inventory`, `canvas-no-app-ui`, `workflow-required`.
- Decision: Replace `plateOuter`/`plateInner` knots with curvature-adaptive
  samples of the subdivided silhouette, scaled to max radius 1. Keep the shared
  lathe + fracture API.
- Alternatives rejected: Importing the subdivided triangle mesh (fracture is
  parametric); adding extra invented bevel radii beyond Blender; sampling only
  the control cage (that was the sharpness).
- State/output mapping: `vessel.form` = plate → subdivided lathe knots →
  `createLatheVesselSurfaces` → WebGL vessel.
- Files changed: src/app/kintsugi/vessel-lathe.ts,
  src/app/kintsugi-plate-profile.test.ts, docs/kintsugi-spec.md,
  docs/toolcraft/agent-worklog.md.
- Verification: plate silhouette and fillet unit tests; targeted product tests;
  agent-browser Form → Plate side profile on the running app.
- Skipped checks: full `verify:perf` (post-first-working silhouette edit;
  tessellation budget unchanged). `verify:quick` if line-budget failures remain
  in fracture/scene/seams.
- Risks: Hermite between resampled knots is close to, not identical with,
  Catmull-Clark; 72 meridian rings can still facet a very tight fillet.

### Iteration - Plate seams match bowl bead and pole fan

- Request: Plate gold still looked chamfered versus the bowl, and the well
  center still showed a white circle with broken seams through the pole.
- Task type: Renderer geometry / visual mismatch (Tier 3).
- User-visible result: Form → Plate repair uses the same rounded smoothstep
  gold bead as the bowl, and gold/shards meet at a welded axis fan so a seam
  through the center stays continuous with no white polar hole.
- Source/reference checked: User-annotated plate stills (chamfered brim veins,
  white pole, seam-through-center pinch); bowl path in seams.ts (smoothstep
  bead, s = 0 fan, shared pole vertex).
- Reference inputs: Chat stills of the live plate (chamfered gold edges, white
  center dot, seam through pole).
- Docs/contracts read: AGENTS.md, workflow.md, decision-contract.md,
  runtime-boundary.md, core/performance.md, renderer-technique.md,
  component-rules.md, performance.md, acceptance-testing.md,
  systematic-debugging, writing-plans, threejs-geometry.
- Contract rules applied: `acceptance-product-observable`,
  `renderer-technique-inventory`, `canvas-no-app-ui`, `workflow-required`.
- Decision: Drop the disc-only plateau inlay and relief cut. Start gold and
  fracture at s = 0 with the bowl pole fan, weld the axis (do not retreat
  pole vertices), pool the cracked pole, copy the first polar-cap owner split
  inward, snap a near-miss vein onto the axis, and map disc UVs through rho = 0.
- Alternatives rejected: Keeping a 0.008 first ring (that was the white hole);
  flattening the crest for face-on wells (that was the chamfer); painting every
  pole column with gold (prior white disc).
- State/output mapping: `vessel.form` = plate → disc pour timing only →
  bowl bead displacement + s = 0 pole fan → WebGL shards and gold.
- Files changed: src/app/kintsugi/seams.ts, fracture.ts, scene.ts,
  src/app/kintsugi-plate-profile.test.ts, docs/toolcraft/agent-worklog.md.
- Verification: plate pole/bead unit tests; targeted product tests; agent-browser
  Form → Plate strike/repair vs Form → Bowl.
- Skipped checks: full `verify:perf` (post-first-working visual fix; no new
  drag workload). `verify:quick` if line-budget failures remain in
  fracture/scene/seams.
- Risks: A welded pole on a flat well can still pick up a small specular
  highlight from overhead lighting; face-on beads read slightly taller than
  the rejected inlay.

### Iteration - Plate rim and recess fillets

- Request: Soften remaining ridges where the brim meets the outer rim and where
  the lip rounds into the inner recess. Blender subdiv 3 was already smooth at 2.
- Task type: Renderer geometry / visual mismatch (Tier 3).
- User-visible result: Form → Plate bullnose and inner recess follow the dense
  Catmull-Clark silhouette; mesh rings pack toward the lip so those fillets are
  not two-segment chords.
- Source/reference checked: Blender MCP evaluated mesh at viewport subdiv 3
  (51,202 verts); user-annotated rim still.
- Reference inputs: Chat still of the live plate rim (red arrows on top/bottom
  outer corners); open Blender object `Plate`.
- Docs/contracts read: AGENTS.md, workflow.md, runtime-boundary.md,
  core/performance.md, decision-contract.md, renderer-technique.md,
  performance.md, component-rules.md, acceptance-testing.md, writing-plans,
  brainstorming, systematic-debugging.
- Contract rules applied: `acceptance-product-observable`,
  `renderer-technique-inventory`, `canvas-no-app-ui`, `workflow-required`.
- Decision: Densify lathe knots on the rim/recess from the level-3 meridian, and
  use 104 meridian rings on disc vessels so the bullnose is not 8 linear facets.
  Bowl S stays 72. Rejected end-packed meridians because they starved pole gold.
- Alternatives rejected: Extra invented bevel radii beyond Blender; raising S
  globally (workload); importing the triangle mesh.
- State/output mapping: `vessel.form` = plate → dense rim knots + denser disc
  S grid → WebGL vessel.
- Files changed: src/app/kintsugi/vessel-lathe.ts, src/app/kintsugi/fracture.ts,
  src/app/kintsugi-plate-profile.test.ts, docs/toolcraft/agent-worklog.md.
- Verification: plate profile unit tests including inner-recess/bullnose checks;
  kintsugi acceptance product tests.
- Skipped checks: full `verify:perf` (plate-only +32 meridian rings; not a drag
  workload).
- Risks: Hermite can still slightly differ from Catmull-Clark at the crest;
  extra plate rings add fracture cost on Form → Plate only.

### Iteration - Plate lip adaptive meridian sampling

- Request: Round remaining hard edges on the plate rim/lip with plate-only
  adaptive meridian sampling; vase and mug will be replaced later.
- Task type: Renderer geometry / visual mismatch (Tier 3).
- User-visible result: Form → Plate tessellates the bullnose with more meridian
  rings where the silhouette turns, so the lip is not a short run of linear
  facets. Bowl, vase, and mug keep the shared pole-packed warp.
- Source/reference checked: Live plate rim still with red arrows on faceted
  outer corners; `warpMeridian` / disc S split in fracture.ts; plate knots in
  vessel-lathe.ts.
- Reference inputs: Chat still of the plate rim (hard edges on the outer lip).
- Docs/contracts read: AGENTS.md, workflow.md, runtime-boundary.md,
  core/performance.md, decision-contract.md, renderer-technique.md,
  performance.md, component-rules.md, acceptance-testing.md, brainstorming,
  writing-plans, browser, threejs-geometry.
- Contract rules applied: `acceptance-product-observable`,
  `renderer-technique-inventory`, `canvas-no-app-ui`, `workflow-required`.
- Decision: Add optional `meridianFromGrid` on plate metrics: quadratic well
  band, then inverse-CDF packing from inner/outer turning (extra weight on
  s ≥ 0.86). Fracture uses that warp only when present. Bowl S stays 72.
- Alternatives rejected: Changing shared `warpMeridian` (would move bowl gold);
  raising S globally; importing the subdivided triangle mesh; rim-only packing
  that starves the pole.
- State/output mapping: `vessel.form` = plate → `meridianFromGrid` → disc
  fracture rings → WebGL lip tessellation.
- Files changed: src/app/kintsugi/vessel-profile.ts,
  src/app/kintsugi/vessel-lathe.ts, src/app/kintsugi/vessel-meridian.ts,
  src/app/kintsugi/fracture.ts,
  src/app/kintsugi-plate-profile.test.ts, docs/kintsugi-spec.md,
  docs/toolcraft/agent-worklog.md.
- Verification: plate profile tests (8) plus kintsugi acceptance product tests
  passed. Playwright Form → Plate at http://127.0.0.1:3002/ with X ≈ 62° and
  zoomed canvas. `npm run verify:quick` still fails on pre-existing line
  budgets in fracture/scene/seams/stage (vessel-lathe kept under 700).
- Skipped checks: full `verify:perf` (post-first-working; ring count unchanged,
  only redistributed on plate).
- Risks: A straight outer wall still uses longer chords (low curvature); very
  tight fillets can still facet if turning outruns 104 rings.

### Iteration - Cove sky painted above the vessels

- Request: Undersides of every upright vessel were brighter than the tops;
  restore the intended top-down studio cove (option 1: reverse the fade).
- Task type: Renderer visual mismatch (Tier 3).
- User-visible result: The baked lighting room is bright overhead and dim under
  the table, so plate wells and bowl interiors read as the lit side and feet
  fall into shade.
- Source/reference checked: Live plate/bowl stills with bright undersides at
  orientation 0°; `createStudioGradientTexture` in stage.ts; SphereGeometry UVs
  in three r185.
- Reference inputs: Chat stills of the plate (underside brighter, top darker)
  and bowl (foot brightest) with lighting sliders at defaults.
- Docs/contracts read: AGENTS.md, workflow.md, decision-contract.md,
  runtime-boundary.md, core/performance.md, renderer-technique.md,
  performance.md, component-rules.md, acceptance-testing.md,
  systematic-debugging, writing-plans, browser.
- Contract rules applied: `acceptance-product-observable`,
  `renderer-technique-inventory`, `canvas-no-app-ui`, `workflow-required`.
- Decision: Reverse the cove fade so stop 0 (south pole / floor) is the lifted
  grey and stop 1 (zenith) is the HDR white. Key/fill positions unchanged.
- Alternatives rejected: Flipping the texture with `flipY` (same result, less
  aligned with the comments); rotating the whole capture ball (would move the
  softboxes); moving key/fill under the models.
- State/output mapping: Lighting Ambient dome / Softbox rebake
  `createStudioEnvironment` → `scene.environment` → glaze/bisque shading.
- Files changed: src/app/kintsugi/stage.ts,
  src/app/kintsugi-studio-cove.test.ts, docs/toolcraft/agent-worklog.md.
- Verification: studio cove unit test; `npm run verify:quick`; agent-browser
  plate/bowl at default orientation.
- Skipped checks: full `verify:perf` (post-first-working; fade order only, no
  extra lights, geometry, or drag workload).
- Risks: Tops may now read hotter at the current Key/Dome percentages and need
  a later exposure pass; gold seam environment still has underside glints on
  purpose.

### Iteration - Plate disc rim as a lathe strip

- Request: Marble, speckle, and terrazzo still crushed at the plate lip while
  glazed ceramic and the same tile in Blender look fine. How to resolve.
- Task type: Renderer visual mismatch / UV islands (Tier 3).
- User-visible result: Those three glazes keep a polar disc on the plate well
  and unwrap steep rim faces as a tiled lathe strip, so chips/veins/speckle are
  not a dotted hoop on the inner lip.
- Source/reference checked: User stills of terrazzo/speckle/marble rims; glazed
  cylindrical preset; Blender lathe/strip unwrap vs polar disc.
- Reference inputs: Three chat stills of the plate rim on terrazzo, speckle, and
  marble.
- Docs/contracts read: AGENTS.md, workflow.md, decision-contract.md,
  runtime-boundary.md, renderer-technique.md, acceptance-testing.md.
- Contract rules applied: `acceptance-product-observable`,
  `renderer-technique-inventory`, `workflow-required`.
- Decision: Hybrid disc channel for radial vessels — well stays polar; steep
  profile segments and the rim curve use (theta, arc) with 12 baked turns so
  each disc tiling still closes. Classify per triangle from the centroid.
- Alternatives rejected: Putting a seam on the well disc (not the failure);
  switching those presets to cylindrical (pinches the well); one polar disc with
  more arc (lip is still a thin annulus).
- State/output mapping: `vessel.form` plate + disc glazes → `discUnwrapUvs`
  hybrid islands → channel 0 maps.
- Files changed: src/app/kintsugi/glaze-disc-uv.ts,
  src/app/kintsugi/glaze-library.ts, src/app/kintsugi-plate-profile.test.ts,
  docs/kintsugi-spec.md, docs/toolcraft/agent-worklog.md.
- Verification: plate profile tests (9), including well-polar / rim-strip.
- Skipped checks: full `verify:perf` (UV island choice on rebuild only);
  Playwright still (no Chromium in this environment).
- Risks: A scale join remains where the well disc meets the rim strip; the
  strip has a back cut like Blender, hidden if the tile repeats.

### Iteration - Plate inner-rim speckle sawtooth

- Request: Speckled glaze bunched into a jagged ring at the plate's inner rim
  crease (floor meeting the inner wall).
- Task type: Renderer visual mismatch / material UVs (Tier 3).
- User-visible result: Speckle on plate (and other radial lathes) unwraps along
  the meridian so the inner rim wall is not a thin iso-radius slice of a top-down
  planar map.
- Source/reference checked: User still of the plate inner rim; disc unwrap
  comments in scene.ts; plate inner knots; glaze-library speckled channel 0.
- Reference inputs: Chat screenshot of the plate inner rim with red arrows on
  the speckle sawtooth.
- Docs/contracts read: AGENTS.md, workflow.md, decision-contract.md,
  runtime-boundary.md, core/performance.md, renderer-technique.md,
  component-rules.md, acceptance-testing.md, systematic-debugging,
  threejs-materials, threejs-textures.
- Contract rules applied: `acceptance-product-observable`,
  `renderer-technique-inventory`, `canvas-no-app-ui`, `workflow-required`.
- Decision: Bake radial disc UVs from nearest-skin meridian arc length
  (`glaze-disc-uv.ts`) instead of `hypot(x,z)`. Floor mapping stays the same;
  walls gain UV along height. Bowl keeps the spherical-arc disc. No biplanar
  blend (already rejected for ghosting).
- Alternatives rejected: Triplanar/biplanar projection (ghosting); raising theta
  segments (hides faceting, does not uncompress UV); cylindrical channel for
  speckle (1D slice along a level line); flipping inner-lip normals in the lathe
  (line budget, different seam).
- State/output mapping: `vessel.form` plate/vase/mug → `createGlazeDiscLookup`
  → shard `uv` → speckled/marble/terrazzo maps on channel 0.
- Files changed: src/app/kintsugi/glaze-disc-uv.ts, src/app/kintsugi/scene.ts,
  src/app/kintsugi-plate-profile.test.ts, docs/kintsugi-spec.md,
  docs/toolcraft/agent-worklog.md.
- Verification: plate profile tests including the new disc-unwrap case;
  kintsugi product + interior lighting tests; targeted `vitest` on those files.
- Skipped checks: full `verify:perf` (post-first-working; UV bake only on
  fracture rebuild, no extra lights or drag workload). `npm run verify:quick`
  not rerun in full because scene/fracture/seams already exceed line budgets.
- Risks: Mug handle verts far from the body LUT still use xz radius; a very
  vertical wall still has less UV than the floor per world-meter of height.

### Iteration - Plate well disc plus lip strip

- Request: Plate terrazzo smears on the outer lip; bowl wrap is fine and must
  not change. Two islands: polar well (no pole pinch), profile strip on the lip
  (no wall smear), tape at the floor-to-wall / foot crease, not on the brim.
- Task type: Renderer visual mismatch / UV islands (Tier 3).
- User-visible result: Disc glazes on radial vessels keep chips chip-sized in
  the well and walk the inner wall, bullnose, and outer wall as one strip.
  Bowl-arc polar unwrap is unchanged.
- Source/reference checked: User plate stills (smeared outer drop vs wrapped
  crest); bowl three-quarter wrap; Blender lathe strip vs polar disc.
- Docs/contracts read: AGENTS.md, workflow.md, runtime-boundary.md,
  performance.md, decision-contract.md, renderer-technique.md, brainstorming,
  writing-plans, threejs-textures, threejs-materials, threejs-geometry.
- Contract rules applied: `acceptance-product-observable`,
  `renderer-technique-inventory`, `workflow-required`.
- Decision: `createRadialGlazeDiscLookup` classifies per triangle. Inner s below
  the first wall rise and outer s inside the foot stay polar. Everything else,
  including the rim curve, uses (theta, profile arc) with integer wrap. Bowl
  keeps `discUnwrapUvs` bowl-arc.
- Alternatives rejected: One strip for the whole plate (pinches the well);
  stretching polar UV at the rim (smears into the pole); changing bowl-arc.
- State/output mapping: `vessel.form` plate/vase/mug + disc glazes → channel 0
  hybrid; bowl → existing polar disc.
- Files changed: src/app/kintsugi/glaze-disc-uv.ts, src/app/kintsugi/scene.ts,
  src/app/kintsugi/glaze-library.ts, src/app/kintsugi-plate-glaze-uv.test.ts,
  docs/kintsugi-spec.md, docs/toolcraft/agent-worklog.md.
- Verification: plate glaze UV + profile tests; targeted vitest. Pre-existing
  line-budget failures in fracture/scene/seams still block `verify:quick`.
- Skipped checks: full `verify:perf` (post-first-working; UV bake on fracture
  rebuild only).
- Risks: A scale join remains at the inner crease and foot ring; the strip has
  a theta cut like Blender, faint if the tile repeats.

### Iteration - Disc glaze island pick and lip crease

- Request: Marble, speckled ceramic, and terrazzo still pixelate on the plate
  foot corner and inner lip, with a circular zig-zag in the well.
- Task type: Renderer visual mismatch / material UVs (Tier 3).
- User-visible result: Disc glazes keep a polar well without a sawtooth ring.
  The lip and foot fillet unwrap as a profile strip, and the shader picks the
  chart per fragment so the join is a lathe ring rather than triangle edges.
- Source/reference checked: User stills of terrazzo pixelation on the bottom
  rim, inner basin curve, and well zig-zag; prior hybrid unwrap in
  glaze-disc-uv.ts; Three.js r185 map/normal/roughness chunks.
- Reference inputs: Three chat stills of plate terrazzo (foot corner, inner
  rim/basin, well zig-zag).
- Docs/contracts read: AGENTS.md, workflow.md, decision-contract.md,
  runtime-boundary.md, core/performance.md, renderer-technique.md,
  component-rules.md, acceptance-testing.md, performance.md, systematic-debugging,
  threejs-materials, threejs-textures, writing-plans.
- Contract rules applied: `acceptance-product-observable`,
  `renderer-technique-inventory`, `canvas-no-app-ui`, `workflow-required`.
- Decision: Start the strip at the first 18° meridian (plate inner lip ~s=0.90,
  not the 8 mm well rise). Bake disc UV, strip UV, and per-vertex island.
  MeshPhysicalMaterial samples with textureGrad so mixed triangles cut on the
  interpolated isoline. Strip wrap count snaps to 12 so disc `tiling` still
  closes. Bowl-arc unwrap is unchanged.
- Alternatives rejected: Soft triplanar/biplanar blend (ghosting, already
  rejected); switching those presets to cylindrical (pole pinch in the well);
  classifying whole triangles by centroid (that is the sawtooth).
- State/output mapping: plate/vase/mug + marble/speckle/terrazzo → channel 0
  disc + `aGlazeStripUv` / `aGlazeIsland` → fragment pick. Glazed ceramic stays
  on uv1. Bowl stays polar disc.
- Files changed: src/app/kintsugi/glaze-disc-uv.ts,
  src/app/kintsugi/glaze-island-shader.ts, src/app/kintsugi/scene.ts,
  src/app/kintsugi/glaze-library.ts, src/app/kintsugi-plate-glaze-uv.test.ts,
  docs/kintsugi-spec.md, docs/toolcraft/agent-worklog.md.
- Verification: plate/vase glaze UV tests (3); agent Chromium stills of plate
  terrazzo/marble/speckle. No shader compile errors. Pre-existing line-budget
  failures in fracture/scene/seams still block `verify:quick`.
- Skipped checks: full `verify:perf` (post-first-working; UV bake and a glaze
  shader branch, no extra lights or drag workload).
- Risks: A scale/orientation step remains on the lip crease and foot ring,
  now as a circular join. Strip still has a theta cut. Mug handle verts far
  from the body LUT remain a compromise.

### Iteration - Plate rim strip actually sampled

- Request: Disc glazes still stretch around the plate edge while the top and
  bottom polar projection looks right.
- Task type: Renderer visual mismatch / material UVs (Tier 3).
- User-visible result: Marble, speckle, and terrazzo keep the polar well/foot
  disc. The vertical lip samples the profile strip, so chips and veins are not
  extruded down the rim.
- Source/reference checked: Side stills of terrazzo/marble/speckle/wood-like
  rims; Three r185 `meshphysical.glsl.js` (includes expand after
  `onBeforeCompile`); existing hybrid unwrap in `glaze-disc-uv.ts`.
- Reference inputs: Four chat stills of the plate rim with red arrows on
  stretched edge features.
- Docs/contracts read: AGENTS.md, workflow.md, decision-contract.md,
  runtime-boundary.md, core/performance.md, renderer-technique.md,
  component-rules.md, acceptance-testing.md, performance.md, systematic-debugging,
  writing-plans, threejs-textures, threejs-materials, threejs-geometry.
- Contract rules applied: `acceptance-product-observable`,
  `renderer-technique-inventory`, `canvas-no-app-ui`, `workflow-required`.
- Decision: Keep the baked disc/strip islands. Patch `#include <map_fragment>`
  and the other map chunks, because `texture2D(map, vMapUv)` is not in the
  program at compile hook time. Drive TBN from the picked chart so the normal
  map is not still polar on the lip.
- Alternatives rejected: Triplanar/biplanar (ghosting); switching disc presets
  to cylindrical (pinches the well); rebaking polar UV with more meridian
  (the rim is still a thin annulus in xz).
- State/output mapping: plate/vase/mug + disc glazes → channel 0 disc +
  `aGlazeStripUv` / `aGlazeIsland` → include-patched fragment pick. Glazed
  ceramic stays on uv1. Bowl stays polar disc.
- Files changed: src/app/kintsugi/glaze-island-shader.ts,
  src/app/kintsugi-plate-glaze-uv.test.ts, docs/kintsugi-spec.md,
  docs/toolcraft/agent-worklog.md.
- Verification: plate glaze UV + profile tests (14); agent Chromium side stills
  of plate terrazzo/marble/speckle rims.
- Skipped checks: full `verify:perf` (post-first-working; shader include patch
  only, no extra lights or drag workload). `verify:quick` still blocked by
  pre-existing line-budget failures in fracture/scene/seams.
- Risks: A scale/orientation step remains on the lip crease and foot ring.
  Strip still has a theta cut. Mug handle verts far from the body LUT remain
  a compromise.

### Iteration - Plate inner crease polar continuation

- Request: The disc/strip join at the inner crease is fine on speckle but cuts
  terrazzo chips and marble veins where people look. Underside wrap toward the
  foot can stay.
- Task type: Renderer visual mismatch / material UVs (Tier 3).
- User-visible result: Plate terrazzo and marble keep chips and veins continuous
  from the well onto the inner wall. The lip still uses meridional arc so the
  outer edge does not smear. Vase/mug walls stay cylindrical.
- Source/reference checked: Three-quarter stills of plate terrazzo (cut chip at
  inner crease) and marble (broken veins); prior hybrid unwrap and island shader.
- Reference inputs: Two chat stills of the plate inner crease with red arrows.
- Docs/contracts read: AGENTS.md, workflow.md, decision-contract.md,
  runtime-boundary.md, core/performance.md, renderer-technique.md,
  component-rules.md, acceptance-testing.md, performance.md, systematic-debugging,
  threejs-textures, threejs-materials, threejs-geometry.
- Contract rules applied: `acceptance-product-observable`,
  `renderer-technique-inventory`, `canvas-no-app-ui`, `workflow-required`.
- Decision: On disc-well vessels, bake the lip strip as a polar continuation of
  the well (same theta, radius = join rho + meridian arc). Charts agree at the
  inner crease so the island pick is invisible there. Cap vessels keep the
  cylindrical strip. Foot pad stays a polar disc.
- Alternatives rejected: Soft-blending the two charts (ghosted chips/veins);
  moving the strip to the bullnose (inner wall would smear); one cylindrical
  chart for the plate (pinches the well).
- State/output mapping: plate + disc glazes → polar-continue `aGlazeStripUv` at
  the inner crease; vase/mug → cylindrical strip; glazed ceramic stays uv1.
- Files changed: src/app/kintsugi/glaze-disc-uv.ts,
  src/app/kintsugi-plate-glaze-uv.test.ts, docs/kintsugi-spec.md,
  docs/toolcraft/agent-worklog.md.
- Verification: plate glaze UV tests (4); agent Chromium three-quarter stills of
  plate terrazzo and marble inner crease.
- Skipped checks: full `verify:perf` (post-first-working; UV bake only).
  `verify:quick` still blocked by pre-existing line-budget failures.
- Risks: The foot-ring chart jump remains on the underside. A faint scale step
  can still read if a large chip sits exactly on the crease.

### Iteration - Plate underside rho disc

- Request: Top terrazzo/marble looks right, but the underside polar chart
  stretches chips and veins into the foot seam.
- Task type: Renderer visual mismatch / material UVs (Tier 3).
- User-visible result: Plate underside disc glazes keep uniform chip/vein size
  through the foot. The inner crease stays a continuous polar continuation. The
  remaining chart join sits under the outer lip, not on the foot ring.
- Source/reference checked: Chat stills of terrazzo and marble plate bottoms
  (radial stretch into the foot); hybrid unwrap in `glaze-disc-uv.ts`.
- Reference inputs: Two chat stills of the plate underside with the stretched
  polar region circled.
- Docs/contracts read: AGENTS.md, workflow.md, decision-contract.md,
  runtime-boundary.md, core/performance.md, renderer-technique.md,
  component-rules.md, acceptance-testing.md, performance.md, systematic-debugging,
  threejs-textures, threejs-materials, threejs-geometry.
- Contract rules applied: `acceptance-product-observable`,
  `renderer-technique-inventory`, `canvas-no-app-ui`, `workflow-required`.
- Decision: Classify the plate underside and foot as the same rho polar disc as
  the well. Keep polar continuation on the inner wall and rim. Continue the
  underside disc onto the outer lip so that join matches. Vase/mug keep a
  cylindrical wall because they have no underside shelf.
- Alternatives rejected: Polar-continuing the strip all the way to the foot
  (this stretch); cylindrical underside (theta seam plus scale pinch at the
  pad); blending disc and strip (ghosted chips); one chart for the whole plate
  (smears the inner wall).
- State/output mapping: plate + disc glazes → rho disc on well/underside/foot,
  polar-continue strip on inner lip, matched polar strip on outer lip; vase/mug
  unchanged cylindrical strip; glazed ceramic stays uv1.
- Files changed: src/app/kintsugi/glaze-disc-uv.ts,
  src/app/kintsugi-plate-glaze-uv.test.ts, src/app/kintsugi/glaze-library.ts,
  src/app/kintsugi/scene.ts, docs/kintsugi-spec.md,
  docs/toolcraft/agent-worklog.md.
- Verification: plate glaze UV tests (4); agent Chromium plate marble underside
  at 155° X (veins cross the foot without polar pinch) and terrazzo top plus
  underside edge (chip size holds).
- Skipped checks: full `verify:perf` (post-first-working; UV bake only).
  `verify:quick` still blocked by pre-existing line-budget failures.
- Risks: A faint join can still read on the outer lip bullnose. Outer lip wall
  is a short polar continuation, so a large chip on that ring can step.









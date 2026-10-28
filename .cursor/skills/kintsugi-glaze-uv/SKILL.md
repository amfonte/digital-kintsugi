---
name: kintsugi-glaze-uv
description: >-
  Maps disc glazes (terrazzo, speckle, marble) onto Kintsugi lathe vessels
  without sliced-chip seams. Use when editing plate, vase, or mug glaze UVs,
  glaze-disc-uv, island mix, polar vs cylindrical unwraps, lip/well/underside
  chip cuts, 0/1 UV joins, or when the user points at a ring of cut chips.
---

# Kintsugi glaze placement

Disc glazes are photographs of chips. A visible cut means two placements meet
and do not show the **same chips**.

Code: `src/app/kintsugi/glaze-disc-uv.ts`, `glaze-island-shader.ts`.
Tests: `src/app/kintsugi-plate-glaze-uv.test.ts`. Do not change bowl-arc unwrap.

## What the cut is

| What you see | What it is |
| --- | --- |
| Chips sliced on the **lip crown** | Two charts meet where xz-radius peaks. Polar-from-axis folds there. |
| Concentric ring of sliced chips | Island/chart join on that ring. |
| Ghosted / double chips | Shader mix of two placements that disagree. |

The user is usually pointing at the join, even if they say "the top of the lip"
or "the underside." Look at the photo, then sample that meridian.

## What does not work

- Mixing two texture samples when the two UVs disagree. That ghosts. It does
  not continue chips. Tried on the plate lip; looked like a 0/1 cut anyway.
- xz-radius polar over a bullnose. Radius is not monotonic. The join lands on
  the crown, which is what the user kept circling.
- Moving the join while both charts still disagree on the surface they see.
- One xz-radius disc on a tall wall (vase/mug): pattern smears as radius grows.
- Cylindrical unwrap on a disc well: pole pinch.

## What works

1. **One chart** on every surface you can see without flipping the vessel.
2. Where a second chart is required, **line up the two placements on that
   ring** so both sample the same chips. Then a hard switch is invisible. A
   1px mix is only antialiasing.
3. Matching at the ring and then running polar radius the other way
   **mirrors** the pattern across the seam. That is expected.

Plate (done): meridian-arc polar from the pole across well, lip, and outer
fillet. Underside polar radius equals that value at `outerLipJoinS`, then
scales by xz radius toward the foot so the axis still closes.

## Form checklist

Before changing UVs, name the surfaces and where a join is allowed:

- **Bowl** — one polar disc (bowl-arc). Do not hybrid-unwrap it.
- **Plate** — well + lip = meridian-arc polar. Join only under the plate.
- **Vase / mug** — floor = polar disc. Standing wall = cylindrical belt.
  The floor/wall crease is the analog of the plate underside join: either
  keep one chart across it, or make disc and cylinder show the same chips
  on that ring. Handle stays the handle skip, not a third glaze chart.

Walk a meridian (`innerPoint` / `rimPoint` / `outerPoint`) and print
`islandMix` plus the disc-vs-strip gap. The mix must stay 0 on the surface
the user is looking at. Gap at the intended join must be ~0.

## Proof

Look at the real form in the app, including the underside or interior if
that is where the join lives. A passing unit test that still shows sliced
chips in the still is not done.

When the user marks a cut: believe the mark. Sample that ring. Do not
relabel it as lighting, bevel, or "you are looking at the inner brim"
until the samples say so.

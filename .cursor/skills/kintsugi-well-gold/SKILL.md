---
name: kintsugi-well-gold
description: >-
  Builds Kintsugi well gold like a bowl looked at from above: round fill in
  the crack, not a flat sticker and not a ribbed box. Use when editing plate,
  vase, or mug seams, capDisp, buildCrackFill, wellFloorS, or when the
  user marks a gold ridge, stacked ribs, or flat well paint.
---

# Kintsugi well gold

The target is a repaired **bowl looked at straight down**: round gold sitting
in the crack. That is slightly proud. It is not a ridge.

Code: `src/app/kintsugi/seams.ts` (`capDisp`, `buildCrackFill`,
`wellWall`). Floor cut: `wellFloorS` in `vessel-lathe.ts`. Tests:
`src/app/kintsugi-plate-profile.test.ts` (bead height, no well mid-walls).

## What the ridge is

| What you see | What it is |
| --- | --- |
| Corrugated gold box, stacked horizontal ribs | Crack-fill **walls** on a floor you look down on. They follow lathe rings. |
| Sharp roof / centerline fold | Two-triangle tent, or walls standing beside a flush cap. |
| Flat paint, no depth in the crack | Height zeroed or roundness faked with tilted normals. |

A round bead in the crack, brighter on top, is the bowl. Do not relabel the
ribbed box as “you are looking down” or as a highlight.

## What does not work

- Zero `capDisp` on disc/open wells. That is a sticker, not a fill.
- Fake roundness with normal roll on a flat strip.
- Through-wall quads on a shallow floor. They are the stacked ribs.
- One gold chord that skips the floor samples and stretches across the base.
- A third gold model per form (plate decal, vase inlay, mug tube).

## What works

1. **Shared bowl cap** on every form: gold in the opened gap, same
   `capDisp` height.
2. **No crack-fill walls on the floor you look down on.** Skip picks with
   `s < wellFloorS`. Keep walls on the standing wall and lip so the rim
   notch stays closed.
3. **Separate spans** if a crack runs through the floor: do not join the
   two sides with one wall quad across the well.

Bowl walls on a deep curved interior stay. That look from above is the
reference still.

## Form checklist

Before changing seams, name the floor and where walls are allowed:

- **Bowl** — deep interior. Keep the bead and walls. Do not flatten it to
  match a plate bug.
- **Plate** — well + brim is the floor. Walls only from `wellFloorS` up
  through the lip.
- **Vase / mug** — inner disc is the floor (`wellFloorS` from the
  floor/wall crease). Standing wall and lip keep walls. Handle is not a
  well.

## Proof

Strike, repair, look straight down into the well. It must read like the
bowl shot: bead height on the cap, no mid-wall gold on the floor.

When the user marks a ridge: believe the mark. That is walls or a roof,
not camera angle. Do not flatten the cap to make the still go away.

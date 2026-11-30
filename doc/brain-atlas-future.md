# Brain atlas: future work

Left out of the MVP described in [brain-atlas.md](brain-atlas.md), roughly by value.

## Content

- **Facts for the remaining regions.** Run `scripts/brain-facts.mjs` group by group, and review the drafts. Small nuclei and sulci will often yield nothing; that is fine.
- **Review the first 25 regions.** Every fact and word origin is still `reviewed: false`.
- **Publish claims.** `facts.yml` is already gestalt-shaped (claim, entity, artifact, annotation). The learning graph (`scripts/learning-graph.mjs`) accepts only topic, artifact, fact, skill and question, and `annotation` is not vendored yet. Once it is, publish claims and let region facts point to them where that fits.
- **Function facts as their own practice.** "Which region did H.M. lose?" pointing back to the model. That needs facts that are true as worded and gradeable, not only location facts.

## Geometry and slices

- **Hollow white matter.** The telencephalon's white matter mesh is hollow around the deep nuclei. Slices leave that space "unlabelled" (the capsules, in reality). An internal-capsule label from an atlas would make deep slices more complete.
- **Cortex ribbon.** It is assigned by distance to the cortex surface patches (4 mm). Sulcal walls and the insula neighbourhood are approximate. A proper grey/white boundary from an MRI atlas would be better.
- **Hemisphere-aware slice questions.** Ask for the left or right part only.
- **Label placement in 3D** (anchors named in the scene) and a hover readout in explore mode.

## Learning flow

- **Explore mode.** Browse the model freely with names on hover, as an engagement that counts toward "explored".
- **Graded FSRS ratings** (Hard after a wrong first pick that was then corrected quickly) instead of the 0.5 threshold.
- **Confusion drills** as their own items ("Which of these two is the caudate?"), not only as level-3 distractors.
- **Typed answers** (production) after slices.
- **Sync** of confusion pairs through Olymp. They live in view `state` today.

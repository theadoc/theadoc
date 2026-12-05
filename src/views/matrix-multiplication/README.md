# Matrix multiplication

A port of the Matrix Multiplication Mentor (Summer of Math Exposition 2021, originally Vue). It keeps the original flow:

1. Welcome, with a link to skip straight to practice (or continue it, for returning learners).
2. A pointer to background on matrices.
3. The example pair shown as A × B = R; **Match matrices** moves B above R and A beside it, so every result field sits where its row and column meet.
4. The first result field: the terms of the first row of A and first column of B are coloured blue and orange.
5. The three remaining fields.
6. Endless practice. Each finished matrix raises the value range by one and, a quarter of the time, the largest side by one.

A result field turns red and shakes as soon as what is typed can no longer become the answer, and green once it is right; focus then moves on. A small line under the matrices shows the exercise number and the streak of right fields, which a wrong entry resets. The original's message banner, milestones, sounds and music are left out in favour of this quieter feedback.

## Progress and signals

Each finished matrix appends `{ rows, inner, cols, fields, missed, maxValue }` and reports the view's topics, scored by the share of fields answered without a wrong entry. State keeps `level` and `exercises`.

# Two-Phase Rubik's Cube Solver with Deep Search

A single-file solver in TypeScript (`main.ts`) for make.fun's
"Build the best Rubik's Cube solver, 6 December 2026" bounty.
Node 22, standard library only, no network, no dependencies.

## Approach

The solver is a Kociemba-style two-phase search, pushed deeper than a
first-solution solver:

- **Model and coordinates.** Cubies are tracked directly, together with
  the standard coordinates: corner twist, edge flip, UD-slice position,
  corner permutation, UD-edge permutation and slice permutation.
- **Tables from scratch.** Every move table and pruning table is built
  at startup by breadth-first search over paired coordinates
  (twist×slice and flip×slice for phase 1, corner×slice-permutation and
  edge×slice-permutation for phase 2, plus a twist×flip table used at
  the root). Nothing is loaded from data files.
- **Deep enumeration.** Phase 1 is enumerated by exact depth. Whenever a
  phase-1 path reaches the phase-2 subgroup, an optimal phase-2 IDA*
  runs with a limit just below the best total length found so far, so
  the bound tightens with every improvement. A per-goal node cap on
  phase 2 keeps any single goal from starving the enumeration.
- **Six views.** Each cube is attempted under three choices of the U/D
  axis (the original orientation and two whole-cube rotations), each
  plain and inverted. Solutions found in a view are mapped back to the
  original cube and checked before being written.
- **Determinism.** All budgets are node counts, never wall-clock time,
  and child moves are ordered by their heuristic value, so repeated
  runs on the same input produce byte-identical output.

## Running

The program reads `$MAKEFUN_INPUT_DIR` (default `/input`), one
directory per instance with a `cube.txt` facelet string in Kociemba's
order (U, R, F, D, L, B), and writes `solution.txt` with
space-separated moves (for example `R U' F2`) into
`$MAKEFUN_OUTPUT_DIR/<instance-id>/` (default `/output`).

```
node main.ts
```

## License

MIT

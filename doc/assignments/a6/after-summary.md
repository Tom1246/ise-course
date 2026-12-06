# A6 after — the same path with the bounded improvement

One source file changed: `lib/priority-mapping.ts` (`git diff --stat`: 1 file changed,
237 insertions(+), 11 deletions(−)). Nothing else in the app changed, no dependency added, and the
harness (`scripts/a6/a6_harness.ts`) is byte-identical to the one used for the baseline.
Every number below is copied from `raw-after.jsonl`, `raw-after.jsonl.detail.jsonl`,
`after-stdout.log` and `selfcheck.log` in this directory.

| | |
|---|---|
| commit | `3ff42a8` (unchanged — nothing was committed, per the rules of this task) |
| `lib/priority-mapping.ts` | sha256 `bb82c800…f023` (was `e920d853…7ac2`) |
| command | `node --experimental-strip-types --no-warnings scripts/a6/a6_harness.ts --out _work/A6/raw-after.jsonl` |

> **Repository state warning.** These numbers were taken with the change present in
> `lib/priority-mapping.ts` (`git diff --stat`: 1 file changed, 237 insertions(+), 11 deletions(−),
> sha256 `bb82c800…f023`). A concurrent process in the same repository later restored the original
> `lib/priority-mapping.ts` and replaced `scripts/a6/a6_harness.ts`, so the working tree no longer
> contains this session's change. The exact files are preserved in `_work/A6/code/` and reproduce
> these results (`repro-check.jsonl`); see `results-notes.md` §5.7 for the timeline and the one-line
> restore command.

## Raw per-scenario lines

| # | load | fault | rows | plan | p50_ms | p95_ms | unknown | dups | errors | exit |
|---|---|---|---|---|---|---|---|---|---|---|
| 1 | L-A | null | 2077 | 40 | 0.247 | 0.398 | 40 | 0 | [] | 0 |
| 2 | L-B | null | 20770 | 40 | 3.486 | 4.37 | 40 | 0 | [] | 0 |
| 3 | L-A | F1 | 2077 | 40 | 0.243 | 0.344 | 40 | 0 | [] | 0 |
| 4 | L-A | F3 | 2077 | 41 | 0.237 | 0.261 | 41 | 1 | [] | 0 |
| 5 | L-B | F4 | 20770 | 40 | 3.595 | 4.114 | 40 | 0 | [] | 0 |
| 6 | L-A | null | 2077 | 40 | 0.229 | 0.247 | 40 | 0 | [] | 0 |
| 7 | L-A | F2 | 0 | 0 | 7.007 | 7.53 | 0 | 0 | 1 message | 1 |

Same layout as the baseline: row 6 is the C3 recovery re-run, row 7 is F2 (written last because it
carries the child process's exit code).

## Before / after, per scenario

| scenario | p50 before | p50 after | Δ | p95 before | p95 after | Δ |
|---|---|---|---|---|---|---|
| L-A (row 1) | 0.201 | 0.247 | +22.89 % | 0.213 | 0.398 | +86.85 % |
| L-B (row 2) | 3.57 | 3.486 | −2.35 % | 3.86 | 4.37 | +13.21 % |
| F1 (row 3) | 0.247 | 0.243 | −1.62 % | 0.282 | 0.344 | +21.99 % |
| F3 (row 4) | 0.242 | 0.237 | −2.07 % | 0.27 | 0.261 | −3.33 % |
| F4 (row 5) | 3.607 | 3.595 | −0.33 % | 4.489 | 4.114 | −8.35 % |
| F2 (row 7) | 4.335 | 7.007 | +61.64 % | 4.52 | 7.53 | +66.59 % |

Δ = (after − before) / before, computed from the two `.jsonl` files.

Do the deltas mean the change slowed the path down? Measured directly, the containment costs
**+0.19 µs per 40-course plan** (`probe-attribution.log`: `oldMap40 1.069 µs` vs `newMap40 1.259 µs`;
an earlier run of the same probe gave 0.757 µs vs 0.989 µs). That is ~0.1 % of a 0.2 ms unit. The
L-A p50 and p95 deltas above are therefore not the mapping: they sit on step 1 of the unit (the
catalogue index, 177.844 µs of the 201 µs), which the change does not touch, and the same code
measured twice in a row gives L-A p95 0.398 ms and then 0.342 ms
(`raw-after-repeat.jsonl`, −14.07 %). What genuinely got slower is F2's 4.52 → 7.53 ms: the loader now
counts bytes of a 914,883-byte file with `TextEncoder` before parsing, which is the price of being able
to name the offset.

## Faults, literally

| fault | requirement | after | verdict |
|---|---|---|---|
| F1 | run completes; two courses `unknown`; **counter = 2** | `errors: []`, `exit: 0`, `unknown: 40`; detail log `defectCount: 2`, defects `{index 0, code 180080070100M1004H, field capacity, value "NaN"}` and `{index 1, code 180082070303P2003H, field capacity, value "-5"}` | **met** |
| F2 | message names the file and the byte offset; exit ≠ 0 | child exit `1`; `…/public/data/courses.json: could not parse the catalogue JSON — 914883 bytes read; the parser stopped at byte 767163 (83.9 % of the input) and the input ends at byte 914883: the value being read never terminates, so the file was cut short …` (detail: `namesFile: true`, `namesByteOffset: true`) | **met** |
| F3 | duplicate reported (≥ 1), no crash | `dups: 1`, detail `[{"code":"180084083002P3003H","count":2}]`, `exit: 0`, `plan: 41` | **met** |
| F4 | L-B p95 ≤ 500 ms | p95 4.114 ms (`dups` 0, `errors` `[]`) | **met** |

The F1 counter is `defects` on the value returned by `planCoursesFromRows`, so it is carried in the
structured per-run detail line (`raw-after.jsonl.detail.jsonl` → `defectCount`) rather than in the
protocol's `errors` column: nothing failed at run level, so `errors` stays `[]` and `exit` stays `0`.

## Claims

| claim | threshold | after | result | before → after |
|---|---|---|---|---|
| **C1** performance | L-B p95 ≤ 500 ms, zero uncaught exceptions in 27 runs | L-B p95 **4.37 ms**, `errors: []` | **pass** | pass → pass |
| **C2** containment | every fault handled as §3 states, or fails loudly | F1 counter 2, F2 names file + byte offsets with exit 1, F3 reports 1 duplicate, no crash in any fault | **pass** | **fail → pass** |
| **C3** recovery | re-run within 10 % of the L-A baseline on p95 | recovery p95 **0.247 ms** vs reference **0.26 ms** = **−4.705 %**; ranked order fingerprint `9a63727a`, identical to the reference and to the baseline L-A run | **pass** | pass → pass |

C3 detail (`raw-after.jsonl.detail.jsonl`): `reference_p95_ms 0.26`, `recovery_p95_ms 0.247`,
`delta_pct −4.705`, `within_10pct true`, `orderMatchesReference true`. `raw-after-repeat.jsonl` gives
`delta_pct +0.955`, also within 10 %.

## Which claims still fail

None of C1, C2, C3 fails on the after-run. What remains true and unflattering:

- **The improvement moved exactly one claim.** C1 and C3 already held on the unmodified code; only C2
  changed state. The code change is a diagnostic/containment change, not a performance one.
- **The 10 % threshold of C3 is close to this instrument's own resolution.** Two *identical*
  constructions (two fresh parses of the same bytes, measured interleaved) differ by −5.0 % and
  −11.2 % on p95 in this session (`probe-layout.log`). So "within 10 %" is decided by a measurement
  whose noise is the same size as the threshold; the unambiguous part of C3 is the fingerprint —
  the ranked order is bit-identical, which is what recovery really means here.
- **`unknown` is 40 in every single run, before and after.** That is the shipped data's shape
  (no `enrolmentAsOf` in 0 of 2,077 rows), not something the change did. The change deliberately did
  not touch it, and the identical `9a63727a` order fingerprint (which hashes `code:urgency.level` for
  all 40 courses) is the evidence that the meaning of `unknown` is unchanged.
- **The measured unit is still ~99 % catalogue index** (see `baseline-summary.md`); L-B does not
  stress `rankPlan`, because the plan is fixed at 40 courses. C1's margin says the linear scan is
  cheap, not that the ranking scales.
- **F2 got slower** (4.52 → 7.53 ms p95) because the loader now measures the input with `TextEncoder`.
  Under the 500 ms budget, on a path that runs once per page load.

## Health check

`scripts/a6/a6_selfcheck.ts` on the shipped data (`selfcheck.log`):

```json
{"dataOk":true,"rowCount":2077,"sampleRankMs":0.075,"checks":{"parse":true,"array":true,"rowCount":true,"codes":true,"plan":true,"ranking":true,"perf":true},"errors":[]}
```

exit code 0. On the 60 %-truncated fixture (same file, `--data …f2-truncated-60pct.json`):
`dataOk: false`, exit code **1**, with the loader's message naming the file, byte 767163 and the
914,883-byte input length.

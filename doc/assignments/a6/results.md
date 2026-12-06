# A6 · Reliability and observability of the registration-order path — results

All numbers below are copied from files produced by running the harness on this machine
(Node v22, Apple Silicon, macOS 15.8). Nothing here is re-typed from memory.

- Code path: `public/data/courses.json` → `planCoursesFromRows` → `rankPlan` (the A4 slice, commit `731bc66`, plus the A5 tests `3ff42a8`).
- Protocol: `protocol.md` (frozen before the first run).
- Raw data: `raw-baseline.jsonl`, `raw-after.jsonl` (7 lines each, one per run) and their `.detail.jsonl` companions (per-sample timings, defect counts, the F2 child process).
- Harness: `scripts/a6/a6_harness.ts`; health check: `scripts/a6/a6_selfcheck.ts`.
- Environment: see `results-notes.md`.

## 1 What changed

One source file, `lib/priority-mapping.ts`: **237 insertions, 11 deletions**. No new dependency, and
the meaning of `unknown` is untouched — the plan courses that come back `unknown` are the same ones
before and after (40 of 40 on the real catalogue, because 0 of the 2,077 rows carry an
`enrolmentAsOf` field; that is a property of the data, not of the change).

What the change does: a row that cannot be mapped to a capacity now becomes an `unknown` course **with
a recorded reason and a counter**, instead of throwing out of the loop or silently producing a number.
The loader also reports where it stopped when the JSON cannot be parsed.

## 2 Performance (C1)

| load | catalogue rows | plan | p50 (ms) | p95 (ms) | uncaught exceptions |
|---|---|---|---|---|---|
| L-A before | 2,077 | 40 | 0.201 | 0.213 | 0 |
| L-A after | 2,077 | 40 | 0.199 | 0.216 | 0 |
| L-B before | 20,770 | 40 | 3.57 | 3.86 | 0 |
| L-B after | 20,770 | 40 | 3.78 | 4.37 | 0 |

A second, independent run of the same harness after the change gave L-A p95 0.216 ms and L-B p95
3.32 ms, so the L-B difference between runs is run-to-run noise, not a regression.

**C1 holds** — 4.4 ms p95 against a 500 ms threshold, 27 measured runs per load, zero exceptions.

**The limitation that matters**: L-B is 99 % *index construction*. Building the 20,770-row lookup table
measured 3,619.7 µs, while mapping plus ranking the 40-course plan measured 16–18 µs. The threshold is
therefore passed by a function whose cost is almost entirely the file it loads. A bigger plan, not a
bigger catalogue, is what would stress the ranking — that is the next measurement I would take, and
it was not in the frozen protocol, so it is not claimed here.

## 3 Faults (C2)

| fault | before | after |
|---|---|---|
| F1 · one row with `capacity: NaN`, one with `-5` | silently absorbed; **no counter existed**, so the run could not tell you anything happened | `defects = 2`, one recorded reason per row (`NaN`, `-5`), run completes |
| F2 · catalogue JSON truncated at 60 % | exit 1, message `Unterminated string in JSON at position 767163` — **no file name**, and the offset is 83.9 % of the input, not the cut point | exit 1, message names the file, the bytes read (914,883), the parser's stop offset (767,163 = 83.9 %), and says the file was cut short |
| F3 · duplicate `code` (180084083002P3003H twice) | `dups = 0` — the duplicate was invisible | `dups = 1`, no crash |
| F4 · L-B under a 500 ms budget | p95 4.489 ms | p95 4.114 ms |

**C2 failed before the change and holds after it.** This is the only claim that actually moved.

One thing F1 does **not** cover: a `capacity` of `0` is the catalogue's "not recorded" sentinel, and it
is still not counted as a defect — that is intended, and it is why the data check in A2 treats 0 as
missing rather than full.

## 4 Recovery (C3)

Interleaved A/B runs on the same input: after removing the fault, a re-run returned to the L-A baseline
within **+2.86 %** before the change and **−4.70 %** after. Both are inside the 10 % threshold.

**The honest caveat**: repeating the identical run on identical input already varies by −5.0 % and
−11.2 % on this machine, so the 10 % threshold sits at the edge of what the machine can resolve. C3 is
"not violated", not "demonstrated to 10 % precision".

## 5 Evidence gaps

- Full-project `npx tsc --noEmit` did not finish within 6 minutes (no output, process killed). A
  narrow `strict` check over the changed file exits 0, and the A5 test suite (26 tests) passes 26/26.
- The 10× catalogue L-B is synthetic; it is labelled as such everywhere it appears.
- No trace spans: the path is a pure in-process function, so the "trace" here is the per-run JSON line
  plus its `.detail.jsonl` samples. A distributed trace would be inventing infrastructure that does not
  exist in this code.

## 6 What I would do next, in order

1. Load a 400-course plan (the whole semester, not 40) and re-measure — that is where the ranking cost lives.
2. Add the `capacity: 0` sentinel count to the same JSON line so the data check and the runtime agree.
3. Make the F2 offset report the *truncation* point rather than the parser's stop point (they differ by
   236,720 bytes here; the current message says both, which is why it is not wrong, but it is confusing).

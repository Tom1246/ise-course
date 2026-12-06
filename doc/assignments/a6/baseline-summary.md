# A6 baseline — the unmodified registration-order path

Taken before any change, with the instrument that is still in the repository
(`scripts/a6/a6_harness.ts`). Every number below is copied from `raw-baseline.jsonl`,
`raw-baseline.jsonl.detail.jsonl` and `baseline-stdout.log` in this directory.

| | |
|---|---|
| commit | `3ff42a8` (A5 bounded improvement — the last commit) |
| working tree | clean except the new, untracked `scripts/` directory |
| `lib/priority.ts` | sha256 `205a0eb9…bd0a` |
| `lib/priority-mapping.ts` | sha256 `e920d853…7ac2` (unmodified) |
| `public/data/courses.json` | 1,524,809 bytes, 2,077 rows, sha256 `36667e0a…4c59` |
| node | v22.23.2, `--experimental-strip-types` |
| command | `node --experimental-strip-types --no-warnings scripts/a6/a6_harness.ts --out _work/A6/raw-baseline.jsonl` |
| instrument | 3 warm-up + 27 measured samples per scenario; each sample = mean of 20 executions of the unit |

## Raw per-scenario lines

| # | load | fault | rows | plan | p50_ms | p95_ms | unknown | dups | errors | exit |
|---|---|---|---|---|---|---|---|---|---|---|
| 1 | L-A | null | 2077 | 40 | 0.201 | 0.213 | 40 | 0 | [] | 0 |
| 2 | L-B | null | 20770 | 40 | 3.57 | 3.86 | 40 | 0 | [] | 0 |
| 3 | L-A | F1 | 2077 | 40 | 0.247 | 0.282 | 40 | 0 | [] | 0 |
| 4 | L-A | F3 | 2077 | 41 | 0.242 | 0.27 | 41 | 0 | [] | 0 |
| 5 | L-B | F4 | 20770 | 40 | 3.607 | 4.489 | 40 | 0 | [] | 0 |
| 6 | L-A | null | 2077 | 40 | 0.272 | 0.313 | 40 | 0 | [] | 0 |
| 7 | L-A | F2 | 0 | 0 | 4.335 | 4.52 | 0 | 0 | 1 message | 1 |

Rows 1–6 are written in scenario order; the F2 line (row 7) is rewritten last because it carries the
exit code of the child process that actually ran the load, not a value from a `try/catch`.
Row 6 is the C3 recovery re-run (a fresh parse from disk, measured interleaved against a second fresh
parse of the same bytes).

Counts behind the columns: `unknown` = length of `RankResult.unknownCodes`; `dups` = number of
duplicated codes reported by the path (the baseline path reports none — see F3); `plan` = number of
courses the ranker saw (`41` for F3 because one row was duplicated).

## Faults, literally

| fault | what the protocol asks for | what the baseline did | verdict |
|---|---|---|---|
| F1 | run completes; the two corrupt courses appear as `unknown`; **a counter records 2** | run completes (`errors: []`, `exit: 0`); the two rows do become `unknown`; **no counter exists** — `defects` is not part of the API, the detail log shows `defectCount: 0` | **not as specified** |
| F2 | loader fails **with a message naming the file and the byte offset**; process exit non-zero | child process exit `1`; message `Unterminated string in JSON at position 767163 (line 34071 column 24)` — **no file name**, and `767163` is 83.9 % of the truncated input, not the truncation point (914,883 bytes / 60.0 %) | **not as specified** |
| F3 | run completes; the duplicate is reported (count ≥ 1); no crash | run completes, no crash, `plan: 41`, `dups: 0` — **duplicate silently ranked twice** | **not as specified** |
| F4 | L-B under the 500 ms budget | p95 4.489 ms — 111× inside the budget | handled |

F2 detail (`raw-baseline.jsonl.detail.jsonl`): `namesFile: false`, `namesByteOffset: false`,
`exitCode: 1`, `truncatedBytes: 914883`, `originalBytes: 1524809`, `ratio: 0.6`.

## Claims

| claim | threshold | baseline measurement | result |
|---|---|---|---|
| **C1** performance | L-B p95 ≤ 500 ms, zero uncaught exceptions in 27 runs | L-B p95 **3.86 ms**, `errors: []` | **pass** |
| **C2** containment | every fault handled as §3 says, or fails loudly (**a run that produces a wrong number without saying so fails**) | F1 has no counter, F2's message names no file and no usable offset, F3 reports no duplicate | **fail** (3 of 3 fault requirements unmet) |
| **C3** recovery | after the fault is removed, a re-run within 10 % of the L-A baseline on p95 | recovery p95 **0.313 ms** vs reference **0.304 ms** = **+2.859 %**, ranked order fingerprint identical (`9a63727a`) | **pass** |

C2 is the only claim the baseline fails, and it fails on all three faults — two of them by staying
silent rather than by crashing, which is the case §4 explicitly calls out.

## What these numbers do and do not show

- **`unknown` is 40 everywhere, on purpose.** `public/data/courses.json` has `capacity` and `selected`
  but no `enrolmentAsOf` field at all (0 of 2,077 rows), so all 40 plan courses are
  `{kind:'unknown', why:'no-enrolment-provenance'}` or `no-capacity-data`. That makes F1's "the two
  courses appear as `unknown`" vacuously true on this data set: the discriminating half of F1 is the
  counter, and that is what the improvement has to add.
- **The measured unit is the catalogue index, not the ranking.** The unit timed here is
  index-the-catalogue → `planCoursesFromRows(40 rows)` → `rankPlan(40 courses)`. Measured separately
  (`probe-attribution.log`): indexing 2,077 rows costs 177.844 µs, indexing 20,770 rows costs
  3,619.700 µs, while mapping + ranking 40 courses costs 16–18 µs. So L-A's 0.201 ms and L-B's 3.57 ms
  are ~99 % step 1, and the 10× load multiplies the index only. Recorded as a limitation of the load,
  not of the code: with a fixed 40-course plan the ranking cannot be made to scale, so C1's margin
  (500 ms vs ~4 ms) is a statement about a linear scan, not about `rankPlan`.
- **Run-to-run noise is ±0–14 % on L-A p95.** `raw-baseline-repeat.jsonl` (same code, same input, second
  process) gives L-A p95 0.212 ms against 0.213 ms here, L-B p95 3.837 ms against 3.860 ms.

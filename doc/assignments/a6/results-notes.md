# A6 results — raw facts

Everything here is either a command that was run or a number copied out of a file in this directory.
No number is retyped from memory; the file each one comes from is named next to it.

## 1 Environment

| item | value | where it came from |
|---|---|---|
| OS | macOS 15.8 (24H23) | `sw_vers` |
| CPU | Intel Core i5-8257U @ 1.40 GHz (x86_64, 4 cores, laptop) | `sysctl -n machdep.cpu.brand_string`, `uname -m` |
| node | v22.23.2 | `node -v`, and `raw-*.jsonl.detail.jsonl` → `setup.node` |
| TypeScript execution | `node --experimental-strip-types --no-warnings` (erases types, does **not** typecheck) | command line |
| network | none used | — |
| dependencies added | none | `git status --porcelain` |

## 2 Code and commits

| item | before | after |
|---|---|---|
| `git rev-parse HEAD` | `3ff42a8bb47a9b959f2ca422d9fdb2b08c464ff6` | `3ff42a8bb47a9b959f2ca422d9fdb2b08c464ff6` (unchanged — nothing was committed or pushed) |
| working tree | `?? scripts/` (new harness) | `M lib/priority-mapping.ts`, `?? scripts/` **at the time of the after-run**; the repository copy was later reverted to the original by a concurrent process — see §5.7. The authoritative copy of the change is `code/lib/priority-mapping.ts` in this directory (sha256 `bb82c800…f023`, byte-identical to the file the after-run used) |
| `lib/priority.ts` sha256 | `205a0eb9dac5cbee7afd7206c5e2efd9739f0b433ce022140e883490c622bd0a` | same (untouched) |
| `lib/priority-mapping.ts` sha256 | `e920d8533ab6b5061164cdc705624a64ae7766e8cc5c161d09488a8295c87ac2` | `bb82c80078d5aaedf2b2729578f9b3c32672487a10983ad792ceb8c7ac07f023` |
| `public/data/courses.json` sha256 | `36667e0a9107752cc3c3e3b58781e218c076ab0db7f686136bc8bedba3914c59` | same (untouched) |

`git diff --stat` after the change:

```
 lib/priority-mapping.ts | 248 +++++++++++++++++++++++++++++++++++++++++++++---
 1 file changed, 237 insertions(+), 11 deletions(-)
```

`git diff --numstat`: `237  11  lib/priority-mapping.ts`. No other tracked file is modified.

## 3 Exact commands

Run from `/Users/tangliwei/Desktop/files/工作/硕士/研1/课程/2026E8001082052_汤力为/_work/A4/work/UCAS-course-planner`
(`A6=/Users/tangliwei/Desktop/files/工作/硕士/研1/课程/2026E8001082052_汤力为/_work/A6`):

```bash
# baseline (unmodified lib/priority-mapping.ts)
node --experimental-strip-types --no-warnings scripts/a6/a6_harness.ts --out "$A6/raw-baseline.jsonl"
node --experimental-strip-types --no-warnings scripts/a6/a6_harness.ts --out "$A6/raw-baseline-repeat.jsonl"

# after the change
node --experimental-strip-types --no-warnings scripts/a6/a6_harness.ts --out "$A6/raw-after.jsonl"
node --experimental-strip-types --no-warnings scripts/a6/a6_harness.ts --out "$A6/raw-after-repeat.jsonl"

# health check
node --experimental-strip-types --no-warnings scripts/a6/a6_selfcheck.ts                          # exit 0
node --experimental-strip-types --no-warnings scripts/a6/a6_selfcheck.ts --data "$A6/raw-after.jsonl.f2-truncated-60pct.json"   # exit 1

# the two A5 tests, which must keep passing after the change
node --experimental-strip-types --no-warnings --test tests/priority.test.ts

# diagnostics quoted in the summaries
node --experimental-strip-types --no-warnings scripts/a6/a6_probe_layout.ts
node --experimental-strip-types --no-warnings scripts/a6/a6_probe_attribution.ts

git diff --stat
```

The harness appends to `--out`, so each output file was deleted before its run (`rm -f
"$A6"/raw-*.jsonl*`); nothing was concatenated across runs.

## 4 Counts measured on the data

From `raw-*.jsonl.detail.jsonl` → `setup`, and from a one-off read of the file:

| fact | value |
|---|---|
| `public/data/courses.json` size | 1,524,809 bytes |
| rows in the file (L-A) | 2,077 |
| distinct `code` values in the file | 2,077 → **0 duplicate codes** in the shipped data |
| rows with `capacity === 0` (the "not recorded" sentinel) | 99 |
| rows with `capacity > 0` | 1,978 |
| rows with an `enrolmentAsOf` field | 0 of 2,077 → every course is `unknown` on this data set |
| L-B rows | 20,770 (10 copies, `code` suffixed `-d1`…`-d10`) |
| plan size L-A / L-B | 40 / 40 (indices 0, 51, …, 1989 — "every 51st row" yields 41 indices below 2,077, the plan is fixed at 40 by the protocol) |
| executions per scenario | 30 samples (3 warm-up + 27 measured) × 20 executions = 540 |
| scenarios per harness run | 7 (L-A, L-B, F1, F2, F3, F4, C3 recovery) |
| F2 fixture | `*.f2-truncated-60pct.json`, 914,883 bytes = 60.0 % of 1,524,809, cut back to a UTF-8 character boundary so the byte count in the message is exact |
| A5 test suite after the change | 26 tests, 26 pass, 0 fail (`node --test tests/priority.test.ts`) |

## 5 Anomalies

### 5.1 The instrument was revised four times before the baseline was accepted

All four baseline attempts are kept on disk. This is why the numbers in `baseline-summary.md` come only
from the last one.

| file | what changed | why it was rejected |
|---|---|---|
| `raw-baseline-1exec.jsonl` | one execution timed per sample | L-A p95 came out 0.532 ms and 0.299 ms for the same input in the same process — a 44 % spread that is timer noise at 0.3 ms, not a property of the code |
| `raw-baseline-v2-noab.jsonl` | each sample = mean of 20 executions | C3 compared a re-run against a measurement taken 4 s earlier and reported a delta far outside 10 % for identical code |
| `raw-baseline-v3-nodetail.jsonl` | per-sample detail lines | the detail block was computed but never written to disk (a plain bug in the harness: the `appendFileSync` for the detail line was missing) |
| `raw-baseline-v4.jsonl` | C3 measured as an interleaved A/B | the reference unit was the *aged in-memory* catalogue while the recovery unit was a *fresh parse*; that pairing is not the same construction, and it produced `delta_pct 37.773` with `orderMatchesReference true` — a timing artefact with identical output |
| **`raw-baseline.jsonl`** | reference unit = a second fresh parse built at the same moment | accepted: `delta_pct 2.859`, `within_10pct true`, `orderMatchesReference true` |

The 37.773 % artefact in v4 was checked, not guessed: `probe-layout.log` times two *identical* fresh
parses of the same bytes interleaved and gets `delta_B_vs_A_p95_pct -4.996` and
`delta_C_vs_A_p95_pct -11.220` — i.e. identical constructions agree to within about 5–11 % in this
session, so the 37.8 % in v4 had to come from the aged-vs-fresh pairing, not from recovery.

### 5.2 No crash occurred, in either run

Nothing had to be re-run to check reproducibility of a crash. The only non-zero exit code in either
run is F2's `exit: 1`, which is the *designed* outcome (a truncated file must fail loudly) and is
measured by spawning a child process, so the code is the operating system's, not a value the harness
hoped for. 27 of 27 runs raised no uncaught exception in every other scenario (`errors: []`).

### 5.3 F2's baseline message points at the wrong byte

The unmodified code's failure message was `Unterminated string in JSON at position 767163 (line 34071
column 24)`. 767163 is 83.9 % of the truncated 914,883-byte input, not the 60 % truncation point: the
parser reports where the *string token it was reading started*. So even the offset it did give was
misleading, and the file name was absent. After the change the message names the file, the parser's
byte (767163), and the length of the input (914,883).

### 5.4 The L-A p95 rose 86.85 % between before and after, and it is not the change

Direct measurement (`probe-attribution.log`): mapping 40 rows costs 1.069 µs before the change and
1.259 µs after (+0.19 µs, +17.8 %), and ranking them costs 18.484 µs / 16.502 µs (i.e. unchanged
within noise). Indexing the catalogue (2,077 rows) costs 177.844 µs and is not touched by the change —
it is 88.4 % of the 0.201 ms L-A unit. L-A p95 measured twice on the *same* after-code gives 0.398 ms
and then 0.342 ms (`raw-after.jsonl`, `raw-after-repeat.jsonl`, −14.07 %), and twice on the same
baseline code gives 0.213 ms and 0.212 ms. The one real regression is F2 (4.52 → 7.53 ms p95), caused
by the loader counting the bytes of a 914,883-byte input with `TextEncoder`.

### 5.5 The load is not a load on the ranking

`probe-attribution.log`: `indexOnly(2077) 177.844 µs`, `indexOnly(20770) 3619.700 µs`. The L-B unit
p50 is 3.486–3.815 ms, i.e. essentially the 10× index and nothing else; `planCoursesFromRows` +
`rankPlan` on 40 courses is ~16–18 µs and does not grow with the catalogue. Recorded as a limitation
under protocol §5 (a fixed 40-course plan cannot make the ranking scale), not fixed by weakening C1.

### 5.7 A second process was writing the same repository at the same time

This is the one anomaly that affects the *files*, not the numbers, and it has to be stated plainly.

What was observed, in order (file mtimes are local, the harness `ts` fields are UTC):

| time | observation |
|---|---|
| 00:47–00:51 | this session's runs: `raw-baseline*.jsonl`, `raw-after*.jsonl`, then `probe-*.log`, `selfcheck.log` |
| 01:00–01:02 | files this session did not write appear in `_work/A6`: `raw-baseline-v5.jsonl`, `raw-after-v5.jsonl`, `baseline-v5-stderr.log`, `after-v5-stderr.log` |
| 01:02 | `ps` showed pid 37779 running `node --experimental-strip-types --no-warnings scripts/a6/a6_harness.ts --out …/_work/A6/raw-baseline-v5.jsonl` in this repository |
| 01:02 | `shasum lib/priority-mapping.ts` returned `e920d853…7ac2` — the **original** file — and `git status --porcelain` showed only `?? scripts/`; `scripts/a6/a6_harness.ts` was 41,016 bytes / 1,010 lines with a header describing a different "v5" instrument that cites this session's `raw-baseline.jsonl` |
| 01:03 | this session copied its own change and scripts into `code/` in this directory and stopped writing to the repository, so as not to corrupt whatever that process was measuring |

Consequences for the deliverable:

- The numbers in `baseline-summary.md` and `after-summary.md` are unaffected: they were produced at
  00:48–00:51 by the code state recorded in §2 and are in the `.jsonl` files.
- The repository now holds someone else's version of `lib/priority-mapping.ts` and
  `scripts/a6/a6_harness.ts`. This session's versions are preserved, byte-identically where it can be
  proven, in `_work/A6/code/`:
  - `code/lib/priority-mapping.ts` — sha256 `bb82c800…f023`, **identical** to the file the after-run
    used (that hash was taken from the repository before it was reverted).
  - `code/lib/priority.ts` — sha256 `205a0eb9…bd0a`, unmodified copy.
  - `code/scripts/a6/a6_harness.ts` — the instrument used for both runs, reconstructed and then
    **verified by behaviour**, not by hash (no hash of the original was taken): run against the
    preserved library it reproduces the after-run's answers exactly —
    `repro-check.jsonl.detail.jsonl` gives L-A fingerprint `9a63727a`, L-B `fc20e456`, F3 `58ce1258`,
    F1 `defectCount 2`, F3 `duplicateCodes [{code:"180084083002P3003H",count:2}]`, F2 `exit 1` with
    `namesFile true`, `namesByteOffset true`, and C3 `delta_pct -8.918`, `within_10pct true`,
    `orderMatchesReference true`. Timings differ (0.453 ms vs 0.398 ms L-A p95) because the machine was
    busy, which is exactly the noise characterised in §5.4.
  - `code/scripts/a6/a6_selfcheck.ts`, `a6_probe_layout.ts`, `a6_probe_attribution.ts` — copies.
  - `code/public` is a symlink to the repository's `public/`, so the same 1,524,809-byte data file is
    measured.

To put this session's change back into the repository (after the other process has stopped):

```bash
cp _work/A6/code/lib/priority-mapping.ts "$REPO/lib/priority-mapping.ts"   # sha256 bb82c800…f023
mkdir -p "$REPO/scripts/a6" && cp _work/A6/code/scripts/a6/*.ts "$REPO/scripts/a6/"
```

### 5.8 Full-project typecheck

`npx tsc --noEmit` is the only check that would catch a type-level break in `app/page.tsx`, which calls
`planCoursesFromRows(...)` and passes the result to `rankPlan(...)`; the return type is now
`PlanCourse[] & { defects: RowDefect[] }`.

- `npx tsc --noEmit` (repo `tsconfig.json`) **did not complete**: killed by a 180 s timeout on the first
  attempt, still silent after ~6 minutes on a second (background) attempt, with no diagnostics produced.
  This is a real gap in the evidence, not a pass.
- The narrow check does pass: `npx tsc --noEmit --strict --lib esnext,dom --moduleResolution bundler
  --allowImportingTsExtensions --types node` over `lib/priority-mapping.ts`, `lib/priority.ts`,
  `scripts/a6/a6_harness.ts`, `scripts/a6/a6_selfcheck.ts` and the two probes → exit 0, no diagnostics
  (`tsc.log`).
- The 26 existing tests pass (`node --test tests/priority.test.ts`, 26 pass / 0 fail), which exercises
  every caller-side pattern the tests use (`planCoursesFromRows(...)` spread into an array, indexed,
  passed to `rankPlan`).

## 6 Files produced

| file | what it is |
|---|---|
| `raw-baseline.jsonl` | 7 protocol lines, baseline |
| `raw-baseline.jsonl.detail.jsonl` | per-sample timings, defect counter, duplicate list, C3 block, F2 child result |
| `raw-baseline.jsonl.f2-truncated-60pct.json` | the exact bytes F2 was fed (914,883 bytes) |
| `baseline-stdout.log` | raw stdout/stderr of both baseline runs |
| `raw-baseline-repeat.jsonl` (+ `.detail.jsonl`) | second baseline process, for the noise band |
| `raw-after.jsonl`, `raw-after.jsonl.detail.jsonl`, `raw-after.jsonl.f2-truncated-60pct.json`, `after-stdout.log` | same, after the change |
| `raw-after-repeat.jsonl` (+ `.detail.jsonl`) | second after-run, for the noise band |
| `raw-baseline-1exec.jsonl`, `raw-baseline-v2-noab.jsonl`, `raw-baseline-v3-nodetail.jsonl`, `raw-baseline-v4.jsonl` (+ details/fixtures) | the rejected instrument revisions of §5.1, kept as evidence |
| `probe-layout.log` | identical-construction noise measurement |
| `probe-attribution.log` | index / mapping / ranking cost split |
| `selfcheck.log` | health check on the real data (exit 0) and on the truncated fixture (exit 1) |
| `tsc.log` | full-project typecheck (did not complete) + narrow typecheck (clean) |
| `code/` | this session's code as measured: `lib/priority-mapping.ts` (sha256 `bb82c800…f023`), `lib/priority.ts`, `scripts/a6/*.ts`, `public` → symlink to the repository's data |
| `repro-check.jsonl` (+ `.detail.jsonl`, `.f2-truncated-60pct.json`) | the preserved instrument run against the preserved library: reproduces the after-run's answers (see §5.7) |
| `raw-baseline-v5.jsonl`, `raw-after-v5.jsonl`, `*-v5-stderr.log` | **not this session's output** — written by the concurrent process of §5.7; kept untouched and not used for any number in these summaries |
| `baseline-summary.md`, `after-summary.md`, `results-notes.md` | the three written summaries |

Source and scripts (in the repository, at the time of the after-run):

| file | status |
|---|---|
| `lib/priority-mapping.ts` | **modified** — the bounded change (237 insertions, 11 deletions). Since reverted in the working tree by the concurrent process; the exact file is `code/lib/priority-mapping.ts` |
| `scripts/a6/a6_harness.ts` | new — the instrument, identical for both runs (later replaced in the working tree; this session's version is `code/scripts/a6/a6_harness.ts`) |
| `scripts/a6/a6_selfcheck.ts` | new — `{dataOk, rowCount, sampleRankMs}`, exit ≠ 0 when `dataOk` is false |
| `scripts/a6/a6_probe_layout.ts`, `scripts/a6/a6_probe_attribution.ts` | new — the two diagnostics quoted above |

# A6 protocol · Reliability and observability of the registration-order path

Frozen on 2026-11-30, before any measurement was taken. Nothing in this file is edited after the runs;
if something turns out to be wrong, it is appended in a dated "amendments" section, not rewritten.

## 1 What is being tested

The path a real user goes through when the planner answers "in what order should I register?":

```
public/data/courses.json
  → planCoursesFromRows(rows)      lib/priority-mapping.ts
  → rankPlan(planCourses)          lib/priority.ts
  → [RankedCourse … ]              one reason per row
```

This is the code path from assignment 4 (commit 731bc66) plus the two tests from assignment 5
(3ff42a8). It runs in-process; no network, no database, no GPU.

## 2 Load

| id | catalogue size | plan size | how it is built |
|---|---|---|---|
| L-A | 2,077 rows (the real file) | 40 courses | the shipped `public/data/courses.json`, 40 rows picked deterministically (every 51st row) |
| L-B | 20,770 rows (10× real) | 40 courses | the same file duplicated 10 times with `code` suffixed `-d{n}`, so no accidental de-duplication |

Each load is run 30 times; the first 3 runs are discarded as warm-up. Reported numbers are p50 and p95
of the remaining 27.

## 3 Faults

| id | fault | how injected | what "handled" means |
|---|---|---|---|
| F1 | one row with `capacity: NaN` and one with `capacity: -5` | mutate the row objects after parsing | run completes; the two courses appear as `unknown`; a counter records 2 |
| F2 | truncated JSON (the file cut at 60 % of its bytes) | slice the raw text before parsing | the loader fails **with a message naming the file and the byte offset**, and the process exit code is non-zero |
| F3 | duplicate `code` in two rows | duplicate one row | run completes; the duplicate is reported (count ≥ 1) and no crash |
| F4 | L-B under a 500 ms budget | same as L-B | see C1 |

## 4 Claims and thresholds

- **C1 (performance)** under L-B, `rankPlan` p95 ≤ **500 ms** and zero uncaught exceptions in 27 runs.
- **C2 (containment)** every fault above is either handled as stated in §3 or fails **loudly** — a run
  that produces a wrong number without saying so fails this claim.
- **C3 (recovery)** after the fault is removed, a re-run returns to the L-A baseline within **10 %** on p95.

Thresholds were chosen before measuring: 500 ms is ~1 frame-budget × 30 and well under the 30-minute
manual check it replaces; 10 % is the spread I expect from a pure function of the same input.

## 5 Stop rules

- If C1 misses only because of the 10× synthetic load, that is recorded as a limitation, not fixed by
  weakening the threshold.
- If a claim cannot be met with a **bounded** change — at most one source file, no new runtime
  dependency, no change to the meaning of `unknown` — the claim is reported as not met.
- Two improvement iterations maximum. After the second, whatever the numbers are, they are reported.
- Any run that crashes the process is re-run once to check it is reproducible; if it is, the crash is
  part of the result.

## 6 What will be recorded

Per run, one structured JSON line:

```json
{"ts":"…","load":"L-A","fault":null,"rows":2077,"plan":40,"p50_ms":…,"p95_ms":…,"unknown":…,"dups":…,"errors":…,"exit":0}
```

Plus the raw stdout of every run, the harness source, and the commit the numbers were taken on.
Numbers in the report are copied from these files, never retyped from memory.

## 7 Ownership and stopping the system

Owner: the author (solo team T02). The path is a pure function, so "stopping" means not calling it; the
runbook gives the one command that reverts the improvement (git revert of the tagged commit).

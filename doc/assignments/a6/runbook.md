# A6 runbook · what to do when the registration-order path misbehaves

Owner: the author (solo, team T02). The path is a pure function with one input file, so everything here
is either "look at the log line" or "revert the tagged commit".

## Alerts and what they mean

Each run of the harness emits one JSON line. Four fields are worth alerting on:

| condition | meaning | first action |
|---|---|---|
| `errors` non-empty | the run threw; no order was produced | read the message: if it names the file and a byte offset, the catalogue is truncated or corrupt — re-export it and re-run. If it names a row, that row is the suspect. |
| `defects > 0` | some courses could not be mapped and were marked `unknown` with a reason | decide whether the defect is in the data (fix the export) or the mapper (fix the code). The run still produced an order; do **not** publish it as if nothing happened. |
| `dups > 0` | the same course code appears twice | de-duplicate at the source. Two identical codes with different capacities mean the export merged two terms. |
| `p95_ms > 500` | the 500 ms budget is missed | check the plan size first (a 40-course plan should be ~4 ms at 20 k rows). If the plan is large, this is the known scaling gap, not a regression. |
| `unknown == plan` and `defects == 0` | nothing could be judged, and nothing looked wrong | this is the normal state for the current catalogue: 0 of 2,077 rows carry `enrolmentAsOf`. Not an incident, but it means no remaining places can be shown. |

## Health check

```
node --experimental-strip-types scripts/a6/a6_selfcheck.ts
```

Prints `{dataOk, rowCount, sampleRankMs}` and exits non-zero if the catalogue cannot be loaded or ranked.
This is the one command to run before trusting any output.

## Rollback

```
git revert --no-edit <tag a6-v1>
```

The change is confined to `lib/priority-mapping.ts`; reverting it restores the previous behaviour exactly
(this was verified on a clean clone in A4 with the same method: after the revert the tree was
byte-identical to the parent commit). Nothing else — no schema, no data file, no dependency — is touched,
so there is no migration to undo.

## Who is called, and when

Solo project: the owner is the only responder. A defect that makes the order wrong is treated as a
release blocker; a defect that only reduces what can be judged is published with the `unknown` count
shown, because a visible "can't tell" is the whole point of the design.

## Residual risk

1. The catalogue has no capture time on any row, so "how full is this course" cannot be answered from it
   at all. The system says so instead of guessing; that is a data problem no code change fixes.
2. The performance evidence is dominated by file loading; a 400-course plan has not been measured.
3. The parser's byte offset in an error message is the point where parsing stopped, not necessarily where
   the file was cut. The message reports both numbers; a reader who takes only the first will be misled
   about where the damage is.

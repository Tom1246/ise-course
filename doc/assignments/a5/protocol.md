# A5 — Frozen protocol (written before any execution)

Course: Intelligent Software Engineering, UCAS. Release 2026-11-16 16:30 · deadline 2026-11-23 16:30.
Subject under test: the A4 vertical slice in `Tom1246/UCAS-course-planner` (patch, commit `731bc66`),
applied to the upstream repository frozen at `68e7080503084a41f42db6e0e9ff94c0e9ef2f19`.

Everything below is fixed **before** running. Any later change is recorded as a deviation with a date
and a reason; it is never silently edited.

## 1. The claim to falsify

> **C1** The slice's test suite is adequate: any behavioural change in its rules is detected by the suite
> as it stands (mutation score ≥ 0.90 over the ten mutants listed in §4).
>
> **C2** The slice is honest under adversarial input: it never publishes a "places left" figure without a
> capture date, and it never presents unknown data as safe.

C1 is falsified by surviving mutants. C2 is falsified by a single input that produces a number without a
date, or that ranks an unknown case as if it were measured.

## 2. Environment (frozen)

| Item | Value |
| --- | --- |
| Date of run | 2026-11-15 (all runs same machine, same session) |
| Node | v22.x, `--experimental-strip-types` (no transpiler) |
| Test command | `node --experimental-strip-types --test tests/priority.test.ts` |
| Baseline | **24 pass / 0 fail** (recorded before mutation) |
| Source under mutation | `lib/priority.ts` (the rules), `lib/priority-mapping.ts` (the data boundary) |
| Files never mutated | tests, page, tsconfig (mutating tests would make the experiment circular) |
| Network | not used by any run |

## 3. Oracle

Three independent oracles, in this order of authority:

1. **The 24 unit tests** as committed (they encode the documented rule, so they are the primary oracle).
2. **Properties checked separately**: determinism (same input twice → identical output) and
   permutation invariance (order of the input array must not change the ranking).
3. **The documented rule** in `task-contract.md` §2 — used only to judge whether a *surviving* mutant is a
   real behavioural change (i.e. a test gap) or an equivalent mutant (no observable difference).

An equivalent mutant is reported as equivalent, not counted as a kill.

## 4. Mutants (fixed list, one edit each)

| id | file | edit | what it would break |
| --- | --- | --- | --- |
| M1 | priority-mapping.ts | `limit <= 0` → `limit < 0` | capacity 0 stops being a sentinel |
| M2 | priority-mapping.ts | remove `Number.isFinite(limit) \|\| limit <= 0` guard | NaN / negative limits become "known" |
| M3 | priority-mapping.ts | accept a known capacity **without** `enrolmentAsOf` | the honesty rule (publishes undated figures) |
| M4 | priority.ts | `unknown: 3` → `unknown: 1` | unknown cases are ranked before measured risk |
| M5 | priority.ts | swap the degree-course tiebreak (a1 vs a2) | required courses stop coming first |
| M6 | priority.ts | `placesLeft <= 0` → `< 0` | a full section stops being "critical" |
| M7 | priority.ts | drop the `clashing` exclusion | conflicting courses get ranked |
| M8 | priority.ts | rank numbering starts at 2 | ranks no longer contiguous from 1 |
| M9 | priority.ts | `enrolled < 0` check removed | corrupt enrolment becomes a trusted figure |
| M10 | priority.ts | drop the "no capture time" caveat sentence | the UI stops explaining why a figure is absent |

M3, M5 and M10 are the **honesty mutants**: a survivor in any of them falsifies C2 regardless of the
overall score.

## 5. Thresholds and stopping rule

- **Mutation score** = killed / (total − equivalent). Threshold for C1: **≥ 0.90**.
- **C2 threshold**: **zero** survivors among {M3, M5, M10}, and zero counterexamples from §6.
- **Stopping rule**: stop the whole study when (a) all ten mutants are classified, or (b) two consecutive
  survivors fall in the same rule family — in that case the study stops because the claim is already
  falsified; further mutants would add evidence but not change the verdict.
- **Failure is a valid outcome.** If a mutant survives, the study reports the gap and (if the gap is
  bounded and small) one improvement is made and the same ten mutants are re-run. The improvement is
  capped at one change; the study does not keep patching until green.

## 6. Adversarial inputs for C2 (fixed before running)

| id | input | falsifies C2 if |
| --- | --- | --- |
| A1 | capacity present, enrolment present, **no** capture date | any figure is published |
| A2 | capacity `0`, enrolment `5` | the course is treated as full or fully unknown-but-safe |
| A3 | capacity `-5`, enrolment `0` | a figure or a "critical" label appears |
| A4 | capacity `NaN` / `Infinity` | not treated as unknown |
| A5 | enrolment `-3` | a figure is published |
| A6 | two courses, the second is a duplicate of the first | duplicate becomes a rank gap or duplicate rank |
| A7 | 300 courses with identical attributes | ranks are not contiguous, or output order is unstable |
| A8 | a plan where one course clashes with two others | the clashing course is ranked anyway |
| A9 | plan with a course whose sessions are malformed | crash, or a silent "safe" verdict |
| A10 | the whole plan as unknown-capacity courses | output claims urgency ordering without any measured input |

## 7. What would count as a counterexample to my own earlier work

A5 is meant to attack A4, so these are pre-declared as **negative results worth publishing**:

1. A surviving honesty mutant (M3/M5/M10) — that would mean the A4 suite never tested the rule I claimed
   was its core idea.
2. Any A-input above that produces a figure without a capture date.
3. A case where the ranking puts an unmeasurable course ahead of a measurably full one.
4. Duplicate or non-contiguous ranks under A6/A7.

If any of 1–4 occurs, the report says so in the summary line, not in a footnote.

## 8. Deviations log

(empty — this section is filled only if something is changed after §1–§7 were frozen)

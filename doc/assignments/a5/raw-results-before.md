# A5 raw results — mutation and adversarial runs

Commit under test: `731bc66` · baseline 24 pass / 0 fail

## Mutation testing

| id | edit | verdict |
| --- | --- | --- |
| M1 | capacity 0 stops being a sentinel | **killed** |
| M2 | NaN / Infinity limits become 'known' | **SURVIVED** |
| M3 | a known capacity is accepted with no capture date (honesty) | **killed** |
| M4 | unknown cases outrank measured risk | **killed** |
| M5 | degree courses stop coming first (honesty) | **killed** |
| M6 | a full section stops being critical | **killed** |
| M7 | conflicting courses get ranked anyway | **killed** |
| M8 | ranks no longer start at 1 | **killed** |
| M9 | negative enrolment becomes a trusted figure | **killed** |
| M10 | the caveat stops saying why the figure is absent (honesty) | **SURVIVED** |

**Mutation score: 0.80** (8/10) → C1 (score ≥ 0.90): **FALSIFIED**

## Adversarial inputs

| id | input | result |
| --- | --- | --- |
| A1 | capacity+enrolment, no capture date | **pass** |
| A2 | capacity 0 with 5 enrolled | **pass** |
| A3 | capacity -5 / NaN / Infinity | **pass** |
| A4 | negative enrolment with a date | **pass** |
| A5 | duplicate course code | **pass** |
| A6 | 300 courses, reversed input | **pass** |
| A7 | clashing course | **pass** |
| A8 | empty code and name | **pass** |
| A9 | all-unknown plan | **pass** |
| A10 | empty plan | **pass** |

**C2 (no undated figure, unknown never safe): FALSIFIED**

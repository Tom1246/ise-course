#!/usr/bin/env node
/**
 * A6 self-check — "is the registration-order path healthy right now?"
 *
 *   node --experimental-strip-types --no-warnings scripts/a6/a6_selfcheck.ts
 *   echo $?          # 0 = healthy, non-zero = the data or the path is broken
 *
 * Prints one JSON object and nothing else, so a cron job, a CI step or a runbook can read it:
 *   {"dataOk":true,"rowCount":2077,"sampleRankMs":0.21,"checks":{...},"errors":[]}
 *
 * `dataOk` is false — and the exit code is 1 — as soon as one of these fails:
 *   parse     the catalogue parses (and, with the A6 loader, says which file and byte offset if not)
 *   array     the top-level value is an array of rows
 *   rowCount  the file holds the 2,077 rows this repository ships (a silent short read is a bug, not a
 *             "smaller catalogue": that is exactly how a truncated download hides)
 *   codes     no course code appears twice (the code is what the planner joins on)
 *   plan      the 40-course plan maps completely, and every row reaches the ranker
 *   ranking   rankPlan is deterministic on the same input (two calls, identical output)
 *   perf      the ranked plan returns in well under the 500 ms budget of C1
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { performance } from 'node:perf_hooks';

import { rankPlan } from '../../lib/priority.ts';
import type { PlanCourse } from '../../lib/priority.ts';
import type { RawCourseRow } from '../../lib/priority-mapping.ts';
import * as mapping from '../../lib/priority-mapping.ts';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const EXPECTED_ROWS = 2077;
const PLAN_SIZE = 40;
const PLAN_STEP = 51;
const BUDGET_MS = 500;
const SAMPLES = 21;

type Row = Record<string, unknown>;

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

const ns = mapping as unknown as Record<string, unknown>;
type ParseFn = (text: string, source?: string) => unknown;
const parseCatalogue: ParseFn =
  typeof ns.parseCourseCatalogue === 'function'
    ? (ns.parseCourseCatalogue as ParseFn)
    : (text: string) => JSON.parse(text) as unknown;
const findDupes: ((rows: unknown[]) => unknown[]) | null =
  typeof ns.findDuplicateCodes === 'function'
    ? (ns.findDuplicateCodes as (rows: unknown[]) => unknown[])
    : null;

const dataPath = resolve(ROOT, arg('data') ?? 'public/data/courses.json');
const checks: Record<string, boolean> = {};
const errors: string[] = [];

let rowCount = 0;
let sampleRankMs = 0;
let rows: Row[] = [];

// ---- parse
try {
  const parsed = parseCatalogue(readFileSync(dataPath, 'utf8'), dataPath);
  checks.parse = true;
  if (Array.isArray(parsed)) {
    rows = parsed as Row[];
  } else {
    checks.array = false;
    errors.push('the catalogue is not a JSON array');
  }
} catch (e) {
  checks.parse = false;
  checks.array = false;
  errors.push(e instanceof Error ? e.message : String(e));
}
if (checks.array === undefined && checks.parse) checks.array = true;

// ---- rowCount
rowCount = rows.length;
checks.rowCount = rowCount === EXPECTED_ROWS;
if (checks.array && !checks.rowCount) {
  errors.push(`expected ${EXPECTED_ROWS} rows, read ${rowCount}`);
}

// ---- codes
if (checks.array) {
  if (findDupes) {
    const dupes = findDupes(rows);
    checks.codes = dupes.length === 0;
    if (dupes.length) errors.push(`${dupes.length} duplicated course code(s): ${JSON.stringify(dupes.slice(0, 5))}`);
  } else {
    const seen = new Set<string>();
    const dupes = new Set<string>();
    for (const r of rows) {
      const code = typeof r.code === 'string' ? r.code : '';
      if (code === '') continue;
      if (seen.has(code)) dupes.add(code);
      seen.add(code);
    }
    checks.codes = dupes.size === 0;
    if (dupes.size) errors.push(`${dupes.size} duplicated course code(s)`);
  }
}

// ---- plan + ranking + perf
if (checks.array && rowCount > 0) {
  const planIdx: number[] = [];
  for (let i = 0; i < rowCount && planIdx.length < PLAN_SIZE; i += PLAN_STEP) planIdx.push(i);
  const planRows = planIdx.map((i) => rows[i]);

  const courses = mapping.planCoursesFromRows(planRows as unknown as RawCourseRow[]);
  const defects = (courses as unknown as { defects?: unknown[] }).defects ?? [];
  checks.plan = courses.length === planRows.length && planIdx.length === PLAN_SIZE;
  if (!checks.plan) {
    errors.push(`plan mapped ${courses.length} of ${planIdx.length} rows`);
  }
  if (defects.length) {
    // a defect is not fatal — it is contained — but it must never be invisible
    errors.push(`${defects.length} contained row defect(s): ${JSON.stringify(defects.slice(0, 3))}`);
  }

  const first = rankPlan(courses as PlanCourse[]);
  const second = rankPlan(courses as PlanCourse[]);
  checks.ranking =
    JSON.stringify(first) === JSON.stringify(second) &&
    first.order.length === courses.length &&
    first.order.every((o, i) => o.rank === i + 1);
  if (!checks.ranking) errors.push('rankPlan is not deterministic, or lost/duplicated a course');

  const samples: number[] = [];
  for (let i = 0; i < SAMPLES; i += 1) {
    const t0 = performance.now();
    rankPlan(mapping.planCoursesFromRows(planRows as unknown as RawCourseRow[]) as PlanCourse[]);
    samples.push(performance.now() - t0);
  }
  samples.sort((a, b) => a - b);
  sampleRankMs = Math.round(samples[Math.floor(samples.length / 2)] * 1000) / 1000;
  checks.perf = sampleRankMs <= BUDGET_MS;
  if (!checks.perf) errors.push(`p50 ${sampleRankMs} ms exceeds the ${BUDGET_MS} ms budget`);
} else {
  checks.plan = false;
  checks.ranking = false;
  checks.perf = false;
}

const dataOk = Object.values(checks).every((v) => v === true);
const report = { dataOk, rowCount, sampleRankMs, checks, errors, data: dataPath };
console.log(JSON.stringify(report));
process.exit(dataOk ? 0 : 1);

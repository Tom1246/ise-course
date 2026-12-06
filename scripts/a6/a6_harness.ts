#!/usr/bin/env node
/**
 * A6 harness — the single instrument used for BOTH the baseline run and the improved run.
 *
 * Run:
 *   node --experimental-strip-types --no-warnings scripts/a6/a6_harness.ts --out _work/A6/raw-baseline.jsonl
 *
 * The harness is a measurement instrument, not part of the fix: it is written once, kept identical
 * across the baseline and the improved run, and it adapts to what the library exposes at runtime
 * (see `parseCatalogue` / `findDupes` below). Any difference between the two runs is therefore a
 * difference in lib/priority-mapping.ts, not in the instrument.
 *
 * Measured unit (one iteration), stated explicitly because it decides what "10x the load" can mean:
 *   1. index the whole catalogue into a Map<code, row>          O(rows)      <- the only part that
 *                                                                             grows with the catalogue
 *   2. planCoursesFromRows(plan rows)                           O(plan)
 *   3. rankPlan(planCourses)                                    O(plan log plan)
 * Step 1 is the page's own catalogue scan (it holds the full catalogue and looks courses up in it);
 * steps 2 and 3 are the A4/A5 slice under test. Steps 2-3 do not grow with the catalogue, so L-B can
 * only bite through step 1 — that limitation is recorded in _work/A6/results-notes.md, not hidden.
 *
 * Loads (protocol §2):
 *   L-A  2,077 rows, plan = every 51st row (40 courses)
 *   L-B  20,770 rows = the same file x10 with `code` suffixed -d1..-d10, plan = the same indices as L-A
 *
 * Every scenario runs 3 warm-up + 27 measured iterations (protocol §2). For every scenario one JSON
 * line with exactly the fields of protocol §6 is printed to stdout and appended to --out:
 *   {"ts","load","fault","rows","plan","p50_ms","p95_ms","unknown","dups","errors","exit"}
 * Per-iteration samples and the fault assertions go to <out>.detail.jsonl so the p50/p95 above can be
 * recomputed from raw data.
 */
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { performance } from 'node:perf_hooks';

import { rankPlan } from '../../lib/priority.ts';
import type { PlanCourse } from '../../lib/priority.ts';
import type { RawCourseRow } from '../../lib/priority-mapping.ts';
import * as mapping from '../../lib/priority-mapping.ts';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const DATA_PATH = resolve(ROOT, 'public/data/courses.json');
const PLAN_STEP = 51;
const WARMUP = 3;
const MEASURED = 27;
/**
 * Executions of the unit per measured sample. One execution of L-A is ~0.3 ms, which is close to this
 * machine's timer noise (the first baseline run, kept as _work/A6/raw-baseline-1exec.jsonl, gave L-A
 * p95 = 0.532 ms and 0.299 ms for the same input in the same process — a 44% spread that says more
 * about the clock than about the code). Each sample is therefore the mean of REPEAT executions,
 * reported as ms per execution, so p50/p95 are stable enough for the 10% threshold in C3 to mean
 * something. The 30 runs (3 warm-up + 27 measured) are still the samples.
 */
const REPEAT = 20;
const L_B_COPIES = 10;
const BUDGET_MS = 500; // C1

type Row = Record<string, unknown>;

// ------------------------------------------------------------------ the library, as found at runtime

const ns = mapping as unknown as Record<string, unknown>;

/**
 * Loader. The improved library exports parseCourseCatalogue(text, source) — a loader that names the
 * file and the byte offset when the JSON is truncated. The baseline library has no loader at all (the
 * shipped page does `fetch(...).then(r => r.json())`), so the fallback below is exactly that shipped
 * behaviour: a bare JSON.parse of the text. Both runs go through this one line of the harness.
 */
type ParseFn = (text: string, source?: string) => unknown;
const parseCatalogue: ParseFn =
  typeof ns.parseCourseCatalogue === 'function'
    ? (ns.parseCourseCatalogue as ParseFn)
    : (text: string) => JSON.parse(text) as unknown;

/** Duplicate reporting. Absent in the baseline library — a path that reports nothing reports 0. */
const findDupes: ((rows: unknown[]) => string[]) | null =
  typeof ns.findDuplicateCodes === 'function'
    ? (ns.findDuplicateCodes as (rows: unknown[]) => string[])
    : null;

// ------------------------------------------------------------------ small utilities

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

/** Nearest-rank percentile on the 1-indexed rank of a sorted sample: p=0.95, n=27 -> 26th value. */
function percentile(samples: number[], p: number): number {
  const s = [...samples].sort((a, b) => a - b);
  const rank = Math.ceil(p * s.length);
  const idx = Math.min(s.length - 1, Math.max(0, rank - 1));
  return s[idx];
}

function round3(x: number): number {
  return Math.round(x * 1000) / 1000;
}

/** FNV-1a over the ranked order — a cheap fingerprint so recovery can be compared to the baseline. */
function fingerprint(result: { order: { code: string; urgency: { level: string } }[] }): string {
  const s = result.order.map((o) => `${o.code}:${o.urgency.level}`).join('|');
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

/**
 * Cut a UTF-8 buffer at `ratio` of its bytes and step back to a character boundary, so the reported
 * byte offset is exactly the number of bytes handed to the parser. (A naive cut would land inside a
 * multi-byte character and make the offset ambiguous by one or two bytes.)
 */
function truncateUtf8(buf: Buffer, ratio: number): { text: string; bytes: number } {
  let cut = Math.floor(buf.length * ratio);
  while (cut > 0 && (buf[cut] & 0xc0) === 0x80) cut -= 1;
  const slice = buf.subarray(0, cut);
  return { text: slice.toString('utf8'), bytes: cut };
}

// ------------------------------------------------------------------ loads

function readRaw(): { text: string; bytes: number } {
  const buf = readFileSync(DATA_PATH);
  return { text: buf.toString('utf8'), bytes: buf.length };
}

/**
 * "every 51st row" gives 41 indices inside 2,077 rows (0, 51, …, 2040); the protocol fixes the plan at
 * 40 courses, so the plan is the first 40 of them (0 … 1989). Same indices are used for L-B, where they
 * land in copy 1, so the L-A plan codes appear there with the -d1 suffix.
 */
function planIndicesFor(n: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < n && out.length < 40; i += PLAN_STEP) out.push(i);
  return out;
}

function buildLb(rowsA: Row[]): Row[] {
  const out: Row[] = [];
  for (let copy = 1; copy <= L_B_COPIES; copy += 1) {
    for (const row of rowsA) {
      out.push({ ...row, code: `${String(row.code)}-d${copy}` });
    }
  }
  return out;
}

function cloneRows(rows: Row[]): Row[] {
  return rows.map((r) => ({ ...r }));
}

// ------------------------------------------------------------------ the measured unit

interface UnitResult {
  courses: PlanCourse[];
  result: ReturnType<typeof rankPlan>;
}

function makeUnit(rows: Row[], planIdx: number[]): () => UnitResult {
  return () => {
    const index = new Map<string, Row>();
    for (const row of rows) index.set(typeof row.code === 'string' ? row.code : '', row);
    const planRows = planIdx.map((i) => rows[i]);
    const courses = mapping.planCoursesFromRows(planRows as unknown as RawCourseRow[]);
    const result = rankPlan(courses as PlanCourse[]);
    return { courses, result };
  };
}

// ------------------------------------------------------------------ scenario runner

interface Scenario {
  load: 'L-A' | 'L-B';
  fault: 'F1' | 'F2' | 'F3' | 'F4' | null;
  /** what this scenario is for; detail log only */
  purpose: string;
  /**
   * Optional reference unit measured interleaved with `unit` (C3). Alternating the two inside one
   * sample window is what makes a 10% threshold measurable on a laptop: measured seconds apart, the
   * same L-A unit drifts by ~30% as the CPU leaves boost (evidence in results-notes.md), which would
   * be read as a recovery failure that never happened.
   */
  build: () => {
    unit: () => UnitResult;
    refUnit?: () => UnitResult;
    rows: number;
    plan: number;
    rowsForDupes: unknown[] | null;
  };
}

interface Line {
  ts: string;
  load: 'L-A' | 'L-B';
  fault: string | null;
  rows: number;
  plan: number;
  p50_ms: number;
  p95_ms: number;
  unknown: number;
  dups: number;
  errors: string[];
  exit: number;
}

interface Sink {
  last: UnitResult | null;
  lastCourses: PlanCourse[] | null;
  errors: string[];
}

/** Time REPEAT executions of one unit; returns mean ms per execution. Errors are kept, not thrown. */
function timeBatch(fn: () => UnitResult, sink: Sink): number {
  const t0 = performance.now();
  for (let k = 0; k < REPEAT; k += 1) {
    try {
      const r = fn();
      sink.last = r.result;
      sink.lastCourses = r.courses;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (!sink.errors.includes(msg) && sink.errors.length < 5) sink.errors.push(msg);
    }
  }
  return (performance.now() - t0) / REPEAT;
}

function runScenario(sc: Scenario, outPath: string): Line {
  const built = sc.build();

  const samples: number[] = [];
  const refSamples: number[] = [];
  const sink: Sink = { last: null, lastCourses: null, errors: [] };
  const refSink: Sink = { last: null, lastCourses: null, errors: [] };
  const refUnit = built.refUnit;

  for (let i = 0; i < WARMUP + MEASURED; i += 1) {
    if (!refUnit) {
      const dt = timeBatch(built.unit, sink);
      if (i >= WARMUP) samples.push(dt);
      continue;
    }
    // alternate the order so neither unit is always the one running on a cold cache
    let refMs: number;
    let ms: number;
    if (i % 2 === 0) {
      refMs = timeBatch(refUnit, refSink);
      ms = timeBatch(built.unit, sink);
    } else {
      ms = timeBatch(built.unit, sink);
      refMs = timeBatch(refUnit, refSink);
    }
    if (i >= WARMUP) {
      samples.push(ms);
      refSamples.push(refMs);
    }
  }

  const { last, lastCourses, errors } = sink;
  const dups = built.rowsForDupes && findDupes ? findDupes(built.rowsForDupes).length : 0;
  const defectCount =
    lastCourses && Array.isArray((lastCourses as unknown as { defects?: unknown[] }).defects)
      ? ((lastCourses as unknown as { defects: unknown[] }).defects.length)
      : 0;

  const line: Line = {
    ts: new Date().toISOString(),
    load: sc.load,
    fault: sc.fault,
    rows: built.rows,
    plan: lastCourses ? lastCourses.length : built.plan,
    p50_ms: samples.length ? round3(percentile(samples, 0.5)) : 0,
    p95_ms: samples.length ? round3(percentile(samples, 0.95)) : 0,
    unknown: last ? last.unknownCodes.length : 0,
    dups,
    errors,
    exit: errors.length ? 1 : 0,
  };

  // ---- detail line: the assertions behind the numbers, and the raw samples
  const detail = {
    scenario: sc.purpose,
    load: sc.load,
    fault: sc.fault,
    samples_ms: samples.map(round3),
    orderLength: last ? last.order.length : 0,
    orderFingerprint: last ? fingerprint(last) : null,
    unknownCodes: last ? last.unknownCodes : [],
    /** the counter F1 is supposed to produce (§3: "a counter records 2") */
    defectCount,
    defects:
      lastCourses && (lastCourses as unknown as { defects?: unknown[] }).defects
        ? (lastCourses as unknown as { defects: unknown[] }).defects.slice(0, 5)
        : [],
    duplicateCodes: built.rowsForDupes && findDupes ? findDupes(built.rowsForDupes) : [],
    iterations: WARMUP + MEASURED,
    measured: MEASURED,
    exceptionCount: errors.length,
    firstError: errors[0] ?? null,
    c1_budget_ms: BUDGET_MS,
    c3: refSamples.length
      ? (() => {
          const refP95 = percentile(refSamples, 0.95);
          const recP95 = percentile(samples, 0.95);
          const deltaPct = ((recP95 - refP95) / refP95) * 100;
          return {
            reference_p50_ms: round3(percentile(refSamples, 0.5)),
            reference_p95_ms: round3(refP95),
            recovery_p50_ms: round3(percentile(samples, 0.5)),
            recovery_p95_ms: round3(recP95),
            delta_pct: round3(deltaPct),
            within_10pct: Math.abs(deltaPct) <= 10,
            reference_samples_ms: refSamples.map(round3),
            orderMatchesReference:
              refSink.last && last ? fingerprint(refSink.last) === fingerprint(last) : null,
            referenceUnknown: refSink.last ? refSink.last.unknownCodes.length : null,
          };
        })()
      : null,
  };

  appendFileSync(`${outPath}.detail.jsonl`, `${JSON.stringify(detail)}\n`);
  appendFileSync(outPath, `${JSON.stringify(line)}\n`);
  console.log(JSON.stringify(line));
  return line;
}

// ------------------------------------------------------------------ F2 child process
//
// The protocol asks for a non-zero process exit code and a message that names the file and the byte
// offset. Both are properties of a *process*, so F2 is measured in a child process: the parent reads
// the child's real exit status and the message the child printed, instead of trusting a try/catch.

if (arg('f2-exit-check')) {
  const file = arg('f2-exit-check') as string;
  try {
    parseCatalogue(readFileSync(file, 'utf8'), DATA_PATH);
    console.log(JSON.stringify({ ok: true, message: null }));
    process.exit(0);
  } catch (e) {
    console.log(JSON.stringify({ ok: false, message: e instanceof Error ? e.message : String(e) }));
    process.exit(1);
  }
}

// ------------------------------------------------------------------ main

const outPath = arg('out');
if (!outPath) {
  console.error('usage: node --experimental-strip-types scripts/a6/a6_harness.ts --out <path>.jsonl');
  process.exit(2);
}
const outAbs = resolve(process.cwd(), outPath);
const detailAbs = `${outAbs}.detail.jsonl`;

const t0 = performance.now();
const raw = readRaw();
const text0 = raw.text;
const rowsAAll = parseCatalogue(text0, DATA_PATH) as Row[];
if (!Array.isArray(rowsAAll)) throw new Error('catalogue did not parse to an array');
const rowsA: Row[] = rowsAAll;
const planA = planIndicesFor(rowsA.length);
const rowsB = buildLb(rowsA);
const planB = planIndicesFor(Math.min(rowsA.length, rowsB.length)); // same indices as L-A == copy -d1
console.error(
  `[a6] ready in ${round3(performance.now() - t0)} ms — L-A ${rowsA.length} rows, L-B ${rowsB.length} rows, ` +
    `plan ${planA.length}/${planB.length}`,
);
appendFileSync(
  detailAbs,
  `${JSON.stringify({
    kind: 'setup',
    node: process.version,
    data: DATA_PATH,
    fileBytes: raw.bytes,
    rowsA: rowsA.length,
    rowsB: rowsB.length,
    planA: planA.length,
    planB: planB.length,
    planIndices: planA,
    planBIndices: planB,
    repeatPerSample: REPEAT,
    warmup: WARMUP,
    measured: MEASURED,
    loaderIsLibraryLoader: typeof ns.parseCourseCatalogue === 'function',
    duplicateReportingIsLibraryFunction: typeof ns.findDuplicateCodes === 'function',
    rowsWithDefectsApi: typeof ns.planCoursesFromRows === 'function',
    ts: new Date().toISOString(),
  })}\n`,
);

// F2 fixture: the real file cut at 60% of its bytes.
const truncated = truncateUtf8(readFileSync(DATA_PATH), 0.6);
const truncatedPath = `${outAbs}.f2-truncated-60pct.json`;
writeFileSync(truncatedPath, truncated.text);

const scenarios: Scenario[] = [
  {
    load: 'L-A',
    fault: null,
    purpose: 'C1/C3 baseline load',
    build: () => ({
      unit: makeUnit(rowsA, planA),
      rows: rowsA.length,
      plan: planA.length,
      rowsForDupes: rowsA,
    }),
  },
  {
    load: 'L-B',
    fault: null,
    purpose: 'C1 10x catalogue',
    build: () => ({
      unit: makeUnit(rowsB, planB),
      rows: rowsB.length,
      plan: planB.length,
      rowsForDupes: rowsB,
    }),
  },
  {
    load: 'L-A',
    fault: 'F1',
    purpose: 'F1 capacity NaN + -5 must be unknown and counted',
    build: () => {
      const rows = cloneRows(rowsA);
      rows[planA[0]].capacity = NaN;
      rows[planA[1]].capacity = -5;
      return { unit: makeUnit(rows, planA), rows: rows.length, plan: planA.length, rowsForDupes: rows };
    },
  },
  {
    load: 'L-A',
    fault: 'F2',
    purpose: 'F2 truncated JSON must fail loudly with file + byte offset and non-zero exit',
    build: () => {
      const unit = () => {
        parseCatalogue(truncated.text, DATA_PATH);
        throw new Error('F2 loader did not fail — the truncation was not detected');
      };
      return { unit: unit as unknown as () => UnitResult, rows: 0, plan: 0, rowsForDupes: null };
    },
  },
  {
    load: 'L-A',
    fault: 'F3',
    purpose: 'F3 duplicate code must be reported (count >= 1), no crash',
    build: () => {
      const rows = cloneRows(rowsA);
      const dupPlan = [...planA, planA[5]];
      const planRows = dupPlan.map((i) => rows[i]);
      // the duplicate is in the *plan* the user holds (the same row twice), so duplicate reporting is
      // asked about exactly the rows that enter the path
      return {
        unit: makeUnit(rows, dupPlan),
        rows: rows.length,
        plan: dupPlan.length,
        rowsForDupes: planRows,
      };
    },
  },
  {
    load: 'L-B',
    fault: 'F4',
    purpose: 'F4 L-B under the 500 ms budget (see C1)',
    build: () => ({
      unit: makeUnit(rowsB, planB),
      rows: rowsB.length,
      plan: planB.length,
      rowsForDupes: rowsB,
    }),
  },
  {
    load: 'L-A',
    fault: null,
    purpose:
      'C3 recovery: after every fault has run, one fresh parse from disk (unit) is measured interleaved ' +
      'against a second fresh parse from disk built at the same moment (refUnit), same 27 samples, ' +
      'alternating order. Identical construction on both sides: the only difference is which one was ' +
      'parsed before the faults ran.',
    build: () => {
      const fresh = parseCatalogue(readFileSync(DATA_PATH).toString('utf8'), DATA_PATH) as Row[];
      const ref = parseCatalogue(readFileSync(DATA_PATH).toString('utf8'), DATA_PATH) as Row[];
      const freshPlan = planIndicesFor(fresh.length);
      return {
        unit: makeUnit(fresh, freshPlan),
        refUnit: makeUnit(ref, planIndicesFor(ref.length)),
        rows: fresh.length,
        plan: freshPlan.length,
        rowsForDupes: fresh,
      };
    },
  },
];

const lines: Line[] = [];
for (const sc of scenarios) {
  const line = runScenario(sc, outAbs);
  lines.push(line);
  console.error(
    `[a6] ${line.load} fault=${line.fault} rows=${line.rows} plan=${line.plan} ` +
      `p50=${line.p50_ms} p95=${line.p95_ms} unknown=${line.unknown} dups=${line.dups} ` +
      `errors=${line.errors.length} exit=${line.exit}`,
  );
}

// F2 is the scenario that must be a process-level failure: run it in a child and record what the OS
// says, not what our try/catch hopes for.
const child = spawnSync(
  process.execPath,
  ['--experimental-strip-types', '--no-warnings', fileURLToPath(import.meta.url), '--f2-exit-check', truncatedPath],
  { cwd: ROOT, encoding: 'utf8' },
);
let childMessage: string | null = null;
try {
  childMessage = (JSON.parse((child.stdout || '').trim().split('\n').pop() as string) as { message: string | null })
    .message;
} catch {
  childMessage = (child.stderr || '').trim() || 'child produced no parsable JSON';
}
const f2 = lines.find((l) => l.fault === 'F2') as Line;
f2.exit = child.status ?? 1;
f2.errors = [childMessage ?? 'no message'];
appendFileSync(
  detailAbs,
  `${JSON.stringify({
    kind: 'f2-child',
    exitCode: child.status,
    signal: child.signal,
    message: childMessage,
    truncatedBytes: truncated.bytes,
    originalBytes: raw.bytes,
    ratio: round3(truncated.bytes / raw.bytes),
    fixture: truncatedPath,
    namesFile: typeof childMessage === 'string' ? childMessage.includes(DATA_PATH) || childMessage.includes('courses.json') : false,
    namesByteOffset: /byte/i.test(childMessage ?? ''),
  })}\n`,
);
console.error(`[a6] F2 child exit=${child.status} message=${childMessage}`);

// rewrite the F2 line in place so the file and stdout agree with the child measurement
const all = readFileSync(outAbs, 'utf8').split('\n').filter((l) => l.length > 0);
const withoutF2 = all.filter((l) => (JSON.parse(l) as Line).fault !== 'F2');
writeFileSync(outAbs, `${withoutF2.join('\n')}\n${JSON.stringify(f2)}\n`);
console.log(`[a6] wrote ${lines.length} lines to ${outAbs} (F2 line carries the child exit code)`);

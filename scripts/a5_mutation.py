# -*- coding: utf-8 -*-
"""A5 runner: mutation testing + adversarial inputs on the A4 slice.

Everything runs on a clean `git archive` copy of commit 731bc66 (never the working tree).
Outputs: raw JSON + a markdown table, both written next to the protocol.
"""
import json, os, re, shutil, subprocess, sys, tempfile

SLICE = ("/Users/tangliwei/Desktop/files/工作/硕士/研1/课程/2026E8001082052_汤力为/"
         "_work/A4/work/UCAS-course-planner")
OUTDIR = ("/Users/tangliwei/Desktop/files/工作/硕士/研1/课程/2026E8001082052_汤力为/"
          "project/doc/assignments/a5")
BASE = "/tmp/a5base"
WORK = "/tmp/a5work"
COMMIT = "731bc66"
TEST = ["node", "--experimental-strip-types", "--test", "tests/priority.test.ts"]


def sh(cmd, cwd=None, timeout=180):
    return subprocess.run(cmd, cwd=cwd, capture_output=True, text=True, timeout=timeout)


def fresh_copy():
    shutil.rmtree(WORK, ignore_errors=True)
    shutil.copytree(BASE, WORK)


def run_tests():
    r = sh(TEST, cwd=WORK)
    out = (r.stdout or "") + (r.stderr or "")
    m = re.search(r"# pass (\d+)", out)
    f = re.search(r"# fail (\d+)", out)
    return r.returncode, (int(m.group(1)) if m else -1), (int(f.group(1)) if f else -1), out


MUTANTS = [
    ("M1", "lib/priority-mapping.ts", "|| limit <= 0) {", "|| limit < 0) {",
     "capacity 0 stops being a sentinel"),
    ("M2", "lib/priority-mapping.ts", "!Number.isFinite(limit) || limit <= 0", "limit <= 0",
     "NaN / Infinity limits become 'known'"),
    ("M3", "lib/priority-mapping.ts", "if (typeof asOf !== 'string' || asOf.trim() === '') {",
     "if (false) {", "a known capacity is accepted with no capture date (honesty)"),
    ("M4", "lib/priority.ts", "{ critical: 0, high: 1, normal: 2, unknown: 3 }",
     "{ critical: 0, high: 1, normal: 2, unknown: 1 }", "unknown cases outrank measured risk"),
    ("M5", "lib/priority.ts",
     "const r = Number(b.course.required ?? false) - Number(a.course.required ?? false);",
     "const r = Number(a.course.required ?? false) - Number(b.course.required ?? false);",
     "degree courses stop coming first (honesty)"),
    ("M6", "lib/priority.ts", "if (left <= 0) {", "if (left < 0) {", "a full section stops being critical"),
    ("M7", "lib/priority.ts", "const clashing = courses.filter((c) => c.clashes).map((c) => c.code);",
     "const clashing: string[] = [];", "conflicting courses get ranked anyway"),
    ("M8", "lib/priority.ts", "rank: i + 1,", "rank: i + 2,", "ranks no longer start at 1"),
    ("M9", "lib/priority-mapping.ts", "|| enrolled < 0) {", ") {", "negative enrolment becomes a trusted figure"),
    ("M10", "lib/priority.ts", "报名数没有采集时间", "报名数缺少信息",
     "the caveat stops saying why the figure is absent (honesty)"),
]
HONESTY = {"M3", "M5", "M10"}

ADV = r'''
import { capacityFromRow, planCoursesFromRows } from "./lib/priority-mapping.ts";
import { rankPlan, placesLeft } from "./lib/priority.ts";

const rows = (o: any) => ({ code: "X1", name: "test", credit: 2, day: "", periods: "", weeks: "",
  required: false, autumnOnly: false, ...o });

const results: any[] = [];
function check(id: string, desc: string, ok: boolean, detail: string) {
  results.push({ id, desc, ok, detail });
}

// A1 capacity + enrolment but no capture date -> no figure
{
  const c = capacityFromRow(rows({ capacity: 50, selected: 10 }));
  const r = rankPlan(planCoursesFromRows([rows({ capacity: 50, selected: 10 })]));
  check("A1", "capacity+enrolment, no capture date", c.kind === "unknown" && r.order[0].placesLeft === null,
        `capacity=${c.kind}, placesLeft=${r.order[0]?.placesLeft}`);
}
// A2 sentinel: capacity 0 with students enrolled
{
  const c = capacityFromRow(rows({ capacity: 0, selected: 5 }));
  const u = rankPlan(planCoursesFromRows([rows({ capacity: 0, selected: 5, })])).order[0].urgency.level;
  check("A2", "capacity 0 with 5 enrolled", c.kind === "unknown" && u === "unknown", `capacity=${c.kind}, level=${u}`);
}
// A3 corrupt capacity
{
  const out = [-5, NaN, Infinity].map((v) => capacityFromRow(rows({ capacity: v, selected: 0, enrolmentAsOf: "2026-09-05" })).kind);
  check("A3", "capacity -5 / NaN / Infinity", out.every((k) => k === "unknown"), out.join(","));
}
// A4 dated but negative enrolment
{
  const c = capacityFromRow(rows({ capacity: 40, selected: -3, enrolmentAsOf: "2026-09-05" }));
  check("A4", "negative enrolment with a date", c.kind === "unknown", `capacity=${c.kind}`);
}
// A5 duplicate course code
{
  const p = planCoursesFromRows([rows({ code: "D1", capacity: 40, selected: 10, enrolmentAsOf: "2026-09-05" }),
                                 rows({ code: "D1", capacity: 40, selected: 10, enrolmentAsOf: "2026-09-05" })]);
  const r = rankPlan(p);
  const ranks = r.order.map((o) => o.rank);
  check("A5", "duplicate course code", ranks.join(",") === "1,2", `ranks=${ranks.join(",")} codes=${r.order.map(o=>o.code).join(",")}`);
}
// A6 300 identical courses: contiguous ranks + deterministic
{
  const many = Array.from({ length: 300 }, (_, i) => rows({ code: "S" + String(i).padStart(3, "0"),
    capacity: 40, selected: 10, enrolmentAsOf: "2026-09-05" }));
  const a = rankPlan(planCoursesFromRows(many));
  const b = rankPlan(planCoursesFromRows([...many].reverse()));
  const contiguous = a.order.every((o, i) => o.rank === i + 1);
  check("A6", "300 courses, reversed input", contiguous && JSON.stringify(a.order.map(o=>o.code)) === JSON.stringify(b.order.map(o=>o.code)),
        `contiguous=${contiguous}, same-order=${JSON.stringify(a.order.map(o=>o.code)) === JSON.stringify(b.order.map(o=>o.code))}`);
}
// A7 clashing course is excluded, not ranked
{
  const p = planCoursesFromRows([rows({ code: "C1", clashes: true }), rows({ code: "C2" })]);
  const r = rankPlan(p);
  check("A7", "clashing course", r.order.length === 1 && r.order[0].code === "C2" && r.caveats.some((c) => c.includes("C1")),
        `order=${r.order.map(o=>o.code).join(",")}, caveats=${r.caveats.length}`);
}
// A8 empty code / empty name: must not crash
{
  let ok = true, detail = "no crash";
  try { rankPlan(planCoursesFromRows([rows({ code: "", name: "" })])); } catch (e: any) { ok = false; detail = String(e).slice(0, 80); }
  check("A8", "empty code and name", ok, detail);
}
// A9 all-unknown plan: no urgency claim
{
  const p = planCoursesFromRows([rows({ code: "U1", capacity: 0 }), rows({ code: "U2" })]);
  const r = rankPlan(p);
  const levels = r.order.map((o) => o.urgency.level);
  check("A9", "all-unknown plan", levels.every((l) => l === "unknown") && r.order.every((o) => o.placesLeft === null),
        `levels=${levels.join(",")}`);
}
// A10 no courses at all
{
  const r = rankPlan([]);
  check("A10", "empty plan", r.order.length === 0 && r.caveats.length > 0, `caveats=${r.caveats.length}`);
}
console.log(JSON.stringify(results, null, 1));
'''


def main():
    # 1) clean copy of the committed slice
    shutil.rmtree(BASE, ignore_errors=True)
    os.makedirs(BASE)
    r = sh(["bash", "-c", "git -C '%s' archive %s | tar -x -C '%s'" % (SLICE, COMMIT, BASE)])
    assert r.returncode == 0, r.stderr
    fresh_copy()

    # 2) baseline
    code, passed, failed, out = run_tests()
    print("baseline: exit=%d pass=%d fail=%d" % (code, passed, failed))
    assert code == 0 and failed == 0 and passed == 24, out[-800:]

    # 3) mutation
    records = []
    for mid, fname, old, new, desc in MUTANTS:
        fresh_copy()
        p = os.path.join(WORK, fname)
        src = open(p, encoding="utf-8").read()
        if src.count(old) != 1:
            records.append({"id": mid, "file": fname, "edit": desc, "status": "NOT APPLIED",
                            "note": "anchor found %d times" % src.count(old)})
            print("%s: ANCHOR ERROR" % mid)
            continue
        open(p, "w", encoding="utf-8").write(src.replace(old, new, 1))
        code, passed, failed, out = run_tests()
        status = "killed" if code != 0 else "SURVIVED"
        # first failing test name, for the record
        names = re.findall(r"not ok \d+ - (.+)", out)
        records.append({"id": mid, "file": fname, "edit": desc, "status": status,
                        "pass": passed, "fail": failed,
                        "killed_by": names[:2]})
        print("%s %-8s pass=%d fail=%d %s" % (mid, status, passed, failed, desc))

    # 4) adversarial
    adv_path = os.path.join(WORK, "a5_adversarial.ts")
    open(adv_path, "w", encoding="utf-8").write(ADV)
    r = sh(["node", "--experimental-strip-types", "a5_adversarial.ts"], cwd=WORK)
    adv = json.loads(r.stdout) if r.stdout.strip().startswith("[") else [
        {"id": "?", "desc": "adversarial run failed", "ok": False, "detail": (r.stderr or r.stdout)[-300:]}]
    for a in adv:
        print("  %-4s %-6s %s" % (a["id"], "ok" if a["ok"] else "FAIL", a["desc"]))

    # 5) summary
    total = len(records)
    killed = sum(1 for r_ in records if r_["status"] == "killed")
    survivors = [r_ for r_ in records if r_["status"] == "SURVIVED"]
    honesty_survivors = [r_ for r_ in survivors if r_["id"] in HONESTY]
    score = killed / total if total else 0
    c1 = score >= 0.90
    c2 = not honesty_survivors and all(a["ok"] for a in adv)
    out = {"commit": COMMIT, "baseline": {"pass": passed, "fail": failed},
           "mutants": records, "score": score, "C1_suite_adequate": c1,
           "adversarial": adv, "C2_honest": c2,
           "honesty_survivors": [r_["id"] for r_ in honesty_survivors]}
    os.makedirs(OUTDIR, exist_ok=True)
    json.dump(out, open(os.path.join(OUTDIR, "raw-results.json"), "w", encoding="utf-8"),
              ensure_ascii=False, indent=1)

    lines = ["# A5 raw results — mutation and adversarial runs", "",
             "Commit under test: `%s` · baseline 24 pass / 0 fail" % COMMIT, "",
             "## Mutation testing", "", "| id | edit | verdict |", "| --- | --- | --- |"]
    for r_ in records:
        lines.append("| %s | %s | **%s** |" % (r_["id"], r_["edit"], r_["status"]))
    lines += ["", "**Mutation score: %.2f** (%d/%d) → C1 (score ≥ 0.90): **%s**"
              % (score, killed, total, "holds" if c1 else "FALSIFIED"), "",
              "## Adversarial inputs", "", "| id | input | result |", "| --- | --- | --- |"]
    for a in adv:
        lines.append("| %s | %s | **%s**%s |" % (a["id"], a["desc"], "pass" if a["ok"] else "FAIL",
                                                 "" if a["ok"] else " — " + str(a.get("detail", ""))[:90]))
    lines += ["", "**C2 (no undated figure, unknown never safe): %s**" % ("holds" if c2 else "FALSIFIED")]
    open(os.path.join(OUTDIR, "raw-results.md"), "w", encoding="utf-8").write("\n".join(lines) + "\n")
    print("\nscore=%.2f  C1=%s  C2=%s  survivors=%s" % (score, c1, c2, [r_["id"] for r_ in survivors]))
    print("wrote raw-results.json / raw-results.md")


main()

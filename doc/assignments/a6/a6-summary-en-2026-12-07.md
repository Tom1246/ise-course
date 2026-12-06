# A6 — platform summary

This assignment tests one path in my course planner: loading the course catalogue, mapping its rows, and ranking a plan into a registration order. I froze a protocol before measuring — two loads (the real 2,077 rows and a synthetic 10× catalogue), four faults, three claims, and the conditions under which I would report failure.

Before the change, the path passed its performance claim but could not report a fault. Two malformed rows were absorbed silently, a duplicated course code went unnoticed, and a truncated catalogue failed with a parser offset that named no file. The change is one file, 237 lines added: an unmappable row now becomes an unknown course with a recorded reason and a counter, and a failed parse names the file, the bytes read, and where parsing stopped.

After it, all three faults are visible: two defects recorded, one duplicate recorded, and a loud failure that points at the damaged file. Performance still holds — 4.4 ms p95 at 20,770 rows against a 500 ms budget — and recovery after the fault is removed stays within the 10 % threshold.

Two limits are stated rather than hidden: the synthetic load is 99 % index construction, so it does not stress the ranking; and the catalogue carries no capture time on any row, so the system says "can't tell" instead of showing places left.

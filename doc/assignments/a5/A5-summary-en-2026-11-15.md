# Platform submission summary — ISE-A5

Posted on learn.spaiq.ai. Requirement: **150-300 words**, counted mechanically by `python3 scripts/count_words.py`.

## English (submitted)

<!-- SUMMARY-EN-START -->
I attacked the claim my own A4 work rested on: that its test suite would catch any change in the rule, and
that it never publishes a figure without a capture date. The protocol was frozen before running — ten
hand-placed mutants, ten adversarial inputs, a 0.90 threshold, and a stopping rule.

The claim failed. The mutation score was 0.80: two mutants lived. Deleting the non-finite check on capacity
went unnoticed because no test ever fed it NaN or Infinity, and rewriting the caveat that explains a missing
figure went unnoticed because no test asserted on that sentence. Meanwhile all ten adversarial inputs behaved
correctly, which is the interesting part: the code was honest, the evidence for it was not.

One bounded improvement — two tests, no code change — raised the score to 0.90, which passes the threshold I
had fixed in advance. Honesty under adversarial input did not recover, though: the caveat test I added looks
for a phrase that also appears in a different caveat, so the mutant that removes it still survives. That is a
non-discriminating test, and it is the most useful result of the study, because I wrote it believing it closed
the gap.

Residual risk is stated rather than patched away: one known weak test, ten mutants that prove the method but
not total coverage, and advice quality left out of scope. The lesson I did not expect: my blind spots sat
exactly where the rule was obvious to me, not where the code was complicated.
<!-- SUMMARY-EN-END -->

Patch, raw results and the frozen protocol: `doc/assignments/a5/` in <https://github.com/Tom1246/ise-course>
(tag `a5-v1`).

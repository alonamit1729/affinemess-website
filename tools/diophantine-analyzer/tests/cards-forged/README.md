# Forged proof cards

Cards that are wrong on purpose, from the audit of `replay/replay_card.py` that ChatGPT wrote for Alon (2026-12-26). Each
one passed the replay of that day with exit status 0. `tests/replay_test.py` requires every card here to end with
status 1 (a check fails) or 2 (checks pass, verdict not confirmed), never 0. They are not Analyzer results.

| card | what is wrong |
|---|---|
| `empty`, `vacuous`, `retained_origin`, `unknown_only`, `bounded_only` | a verdict with no claim that proves it |
| `descent_only`, `transplant`, `duplicate_rank` | a genuine descent under a false verdict or another curve; duplicate rows that change the rank |
| `changed_input`, `removed_hole`, `changed_constraint`, `invalid_point` | the typed line, a denominator, a constraint or a point changed |
| `rational_mod`, `primitive_mod` | a congruence that proves nothing over Q, or wrongly assumes primitive solutions |
| `split_zero`, `split_scaled`, `product_free`, `product_constant`, `order_lower` | divisor and ordering arguments outside their hypotheses |
| `family_pole`, `family_denominator` | a family on an excluded locus, or with the wrong number of coordinates |
| `runge_large` | a solution with y^k >= 10^6, which the old replay dropped |
| `zero_omitted`, `rule_zero`, `zero_nonvanish` | the zero solution left out; a zero monomial; a zero "nonvanishing" polynomial |

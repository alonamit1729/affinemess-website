# Elliptic-fibration independent audit and regressions

Read `Elliptic-fibration-audit-for-Claude.md` first. It contains the complete findings, mathematical corrections, evidence, qualifications, and source references.

## Run

Requires Python 3.9+ and modern Node.js; no other dependencies or network requests.

```sh
python3 run-regressions.py /path/to/affinemess-website/tools/diophantine-analyzer/src/engine.js
```

An `app.js` beside the engine is checked automatically. For separately named snapshots:

```sh
python3 run-regressions.py /path/to/engine.js --app /path/to/app.js --json results.json
```

All source files are read only. The runner checks their hashes before and after testing. Some tests expose private routines through unique hooks in an in-memory copy; changed hooks fail explicitly and require review.

## Expected baseline

The audited head is `c62c07dccdf56a4a2aff3015c35780d48b51c3e6`. On that version the runner exits **1**:

- Two failing assertions in `projective-lift-regressions.cjs` demonstrate the missing full-tuple normalization.
- Two failing assertions in `proof-prose-regressions.cjs` reject the false cofinite wording and the inference from unknown smoothness to singularity.
- Smooth/group (9,707 checks), birational maps (542 checks), and the three density/denominator probes pass.

The historical aggregate runs omit the prose suite. The introduction and update engine results reproduce the same lifting failures. The source manifest records exact commits and hashes; repository sources are not duplicated in this archive.

## Test the proposed lift without editing a file

```sh
node projective-lift-regressions.cjs /path/to/engine.js --reference-fix
```

This optional mode replaces only the known lifting expression in memory and produces four passes, including 140 independent normalization cases. It is a reference experiment, not an installation or repository patch.

## Contents

- `run-regressions.py`: driver and optional JSON results.
- `projective-lift-regressions.cjs`: failing production lift tests and reference correction.
- `smooth-group-regressions.py`: independent Python Fraction oracle versus the actual JavaScript group law; geometric smoothness probes.
- `birational-regressions.cjs`: independent polynomial/rational checks of actual normalization and birational maps.
- `density-denominator-regressions.cjs`: ordinary finder denominator example and scoped boundary probes.
- `proof-prose-regressions.cjs`: actual rendering functions tested with minimal state.
- `results-*.json`: observed baseline runs for the three engine snapshots.
- `upstream-fibration-tests.txt`: supplementary unmodified upstream test result.
- `SOURCE-MANIFEST.json`: exact source versions, hashes, historical app comparison, and generated HTML comparison.
- `SHA256SUMS`: checksums of the packaged audit files.

Read the note's scope qualifications. This audit demonstrates rejected valid witnesses and false explanatory wording; it does not demonstrate a false infinitude verdict. It includes complete mathematical arguments beyond point-substitution tests.

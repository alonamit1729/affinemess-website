#!/usr/bin/env python3
"""Read-only independent audit runner; requires Python 3.9+ and Node.js.

Usage:
  python3 run-regressions.py /path/to/tools/diophantine-analyzer/src/engine.js
  python3 run-regressions.py /path/to/engine.js --app /path/to/app.js --json results.json

Exit status 1 is expected for the audited December 10 code: the projective-lift
suite has two failed assertions and the optional prose suite has two more.
No source is edited. The report says which suites failed; do not suppress these
failures when checking an implementation of the proposed corrections.
"""
import argparse
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import time


def sha256(p):
    return hashlib.sha256(p.read_bytes()).hexdigest()


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('engine', type=Path)
    ap.add_argument('--app', type=Path)
    ap.add_argument('--json', type=Path, help='optional report output; never a source file')
    args = ap.parse_args()
    engine = args.engine.resolve(strict=True)
    app = args.app.resolve(strict=True) if args.app else engine.with_name('app.js')
    root = Path(__file__).resolve().parent
    if args.json and args.json.resolve() in {engine, app}:
        raise SystemExit('Refusing to write a report over a source file.')
    sources = {str(p): sha256(p) for p in [engine, app] if p.exists()}
    jobs = [
        ('projective lift', ['node', str(root/'projective-lift-regressions.cjs'), str(engine)]),
        ('smoothness and group law', [sys.executable, str(root/'smooth-group-regressions.py'), str(engine)]),
        ('birational maps', ['node', str(root/'birational-regressions.cjs'), str(engine)]),
        ('density and denominators', ['node', str(root/'density-denominator-regressions.cjs'), str(engine)]),
    ]
    if app.exists():
        jobs.append(('proof prose', ['node', str(root/'proof-prose-regressions.cjs'), str(app)]))
    results = []
    for name, command in jobs:
        start = time.monotonic()
        try:
            done = subprocess.run(command, text=True, capture_output=True, timeout=60)
            result = {'suite': name, 'exit_code': done.returncode,
                      'seconds': round(time.monotonic()-start, 3),
                      'stdout': done.stdout, 'stderr': done.stderr}
        except subprocess.TimeoutExpired as error:
            result = {'suite': name, 'exit_code': 124, 'seconds': 60,
                      'stdout': '', 'stderr': 'Test exceeded its 60-second cap.'}
        results.append(result)
        print(('PASS' if result['exit_code'] == 0 else 'FAIL')+' '+name)
        print(result['stdout'], end='')
        if result['stderr']:
            print(result['stderr'], file=sys.stderr)
    unchanged = all(sha256(Path(p)) == h for p, h in sources.items())
    report = {'engine': str(engine), 'app': str(app) if app.exists() else None,
              'sources_sha256': sources, 'sources_unchanged': unchanged,
              'suites': results, 'failed_suites': sum(r['exit_code'] != 0 for r in results)}
    if args.json:
        args.json.write_text(json.dumps(report, indent=2)+'\n')
    print(json.dumps({'failed_suites': report['failed_suites'],
                      'sources_unchanged': unchanged}))
    return 1 if report['failed_suites'] or not unchanged else 0


if __name__ == '__main__':
    raise SystemExit(main())

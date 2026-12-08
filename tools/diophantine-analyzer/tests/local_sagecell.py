# A stand-in for SageMathCell's stateless service (POST https://sagecell.sagemath.org/service, fields code and
# accepted_tos; answer {"success", "stdout", "stderr"}), run on a local passagemath. Used by benchmark.py --sage
# to click Run in Sage the way a visitor would. Needs: pip install passagemath-schemes passagemath-eclib
# passagemath-pari passagemath-flint passagemath-symbolics passagemath-repl
#   python3 tests/local_sagecell.py < code.sage     (prints the JSON answer)
import json, subprocess, sys, os
RUNNER = r'''
import sys, io, contextlib
from sage.all__sagemath_repl import *
from sage.all__sagemath_schemes import *
from sage.all__sagemath_symbolics import *
from sage.repl.preparse import preparse
src = open(sys.argv[1]).read()
exec(compile(preparse(src), '<sage>', 'exec'), globals())
'''
def run(code, timeout=170):
    d = '/tmp/local_sagecell'; os.makedirs(d, exist_ok=True)
    fn = os.path.join(d, 'cell_%d.sage' % os.getpid()); rn = os.path.join(d, 'runner.py')
    open(fn, 'w').write(code); open(rn, 'w').write(RUNNER)
    try:
        p = subprocess.run([sys.executable, rn, fn], capture_output=True, text=True, timeout=timeout, cwd=d)
        return {'success': p.returncode == 0, 'stdout': p.stdout, 'stderr': p.stderr[-4000:]}
    except subprocess.TimeoutExpired as e:
        return {'success': False, 'stdout': (e.stdout or b'').decode() if isinstance(e.stdout, bytes) else (e.stdout or ''), 'stderr': 'timed out after %d s' % timeout}
if __name__ == '__main__':
    print(json.dumps(run(sys.stdin.read())))

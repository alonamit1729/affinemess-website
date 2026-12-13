# The built pages carry a copy of the shared engine lib/algebraic.js (src/build.py pastes it in). This fails while a built
# page has an older copy than the repo: rebuild both outputs (python3 src/build.py --site ; python3 src/build.py), after
# the Analyzer's tests and benchmark have passed with the new lib.      python3 tests/lib_sync_test.py
import os, re, sys
here = os.path.dirname(os.path.abspath(__file__)); root = os.path.join(here, '..', '..', '..')
lib = open(os.path.join(root, 'lib', 'algebraic.js')).read().replace('</script', '<\\/script')
ver = re.search(r"const VERSION = '([^']+)'", lib).group(1); bad = 0
for name, f, must in [('site page', os.path.join(root, 'diophantine-analyzer.html'), True), ('artifact build', os.path.join(here, '..', 'build', 'index.html'), False)]:
    if not os.path.exists(f):
        if must: print('FAIL', name, 'is missing'); bad += 1
        else: print('skip', name, '(not built here)')
        continue
    page = open(f).read()
    if lib in page: print('ok  ', name, 'carries lib/algebraic.js', ver)
    else:
        m = re.search(r"/\*__ALGEBRAIC__\*/.*?const VERSION = '([^']+)'", page, re.S)
        print('FAIL', name, 'carries', ('version ' + m.group(1)) if m else 'no copy', 'but lib/algebraic.js is', ver, '(or differs in content): rebuild'); bad += 1
src = open(os.path.join(here, '..', 'src', 'engine.js')).read()
if 'const { R, radd, rsub, rmul, rdiv, rneg, rpow, rstr, rIsInt } = ALG;' not in src: print('FAIL engine.js no longer takes its rationals from the shared engine'); bad += 1
sys.exit(1 if bad else 0)

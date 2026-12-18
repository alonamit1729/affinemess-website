#!/usr/bin/env python3
"""License notice for affine·mess pages (Alon, 2026-12-18).

Content (text, figures, the mathematics as presented): CC BY-NC-SA 4.0. Code (HTML, CSS, JavaScript, builders): MIT.
Every applet and lesson page carries two marked blocks, both written by this script and nothing else:

  1. a comment right after <!DOCTYPE html>, between `am-license v1` markers, so a copy of the source keeps the terms;
  2. a "License" section at the end of the About drawer (#am-about), between `am-license-about v1` markers, so a reader
     of the page sees them.

Usage:
  python3 tools/license/stamp.py              stamp every page in PAGES (idempotent: rewrites only what changed)
  python3 tools/license/stamp.py --check      exit 1 and list the pages whose notice is missing or out of date
  python3 tools/license/stamp.py FILE...      stamp only these files (templates, pages in other repos)
  python3 tools/license/stamp.py --code-url URL FILE...   point the MIT link at another repo's LICENSE

Builders that write a page from a template either stamp the template (the blocks carry over) or call stamp() on their
output. Other repos (affinemess-lessons, affinemess-lego) keep a copy of stamp() with the same text; change the text
here first, then there.
"""
import pathlib, re, sys

ROOT = pathlib.Path(__file__).resolve().parents[2]
YEAR = '2026'
CC_URL = 'https://creativecommons.org/licenses/by-nc-sa/4.0/'
CODE_URL = 'https://github.com/alonamit1729/affinemess-website/blob/main/LICENSE'

# Pages that are applets or lessons. Not: index.html (the site; its footer states the terms), redirect stubs,
# desmos-geometry.html (shows other people's Desmos constructions), papers/ and quora/ (not licensed this way).
PAGES = [
    '16-7-proof.html', 'brudno-sextic-explorer.html', 'construction-tool.html', 'diophantine-analyzer.html',
    'fixed-distances.html', 'fractional-powers.html', 'fusible-calculator.html', 'hcn-explorer.html',
    'lean-proof-reader.html', 'lozenge-tilings.html', 'orbit-explorer.html', 'red-blue-matching.html',
    'regular-polygon-polynomials.html', 'solvable-sextic.html', 'splitting-stones.html', 'tangent-sums.html',
    'water-color-solver.html',
    # templates the builders turn into the pages above
    'tools/construction-tool/construction-tool.template.html', 'tools/fusible-calculator/src.html',
    'tools/fixed-distances/fixed-distances.template.html', 'tools/diophantine-analyzer/src/app.html',
]
# Built elsewhere and only copied here: checked, not stamped (stamp them in affinemess-lessons, then copy).
CHECK_ONLY = ['teaching/simple-question/index.html', 'teaching/three-times-around/index.html']


def head_block(code_url=CODE_URL):
    return ('<!-- am-license v1\n'
            f'  © {YEAR} Alon Amit · affine·mess · https://affinemess.com\n'
            '  Text, figures and mathematical content: Creative Commons Attribution-NonCommercial-ShareAlike 4.0\n'
            f'  (CC BY-NC-SA 4.0), {CC_URL}\n'
            f'  Code (HTML, CSS, JavaScript): MIT License, {code_url}\n'
            '  Libraries loaded by this page keep their own licenses.\n'
            '  Credit as: Alon Amit, affinemess.com\n'
            'am-license v1 -->\n')


def about_block(code_url=CODE_URL):
    a = 'target="_blank" rel="noopener"'
    return ('<!-- am-license-about v1 BEGIN -->\n'
            '<h3>License</h3>\n'
            f'<p>&copy; {YEAR} Alon Amit. The text, figures and mathematics here are licensed under '
            f'<a href="{CC_URL}" {a}>CC BY-NC-SA 4.0</a>: you may share and adapt them for non-commercial purposes, '
            'crediting <em>Alon Amit, affinemess.com</em>, and share your version under the same license. '
            f'The code is under the <a href="{code_url}" {a}>MIT License</a>. '
            'Libraries the page loads keep their own licenses.</p>\n'
            '<!-- am-license-about v1 END -->\n')


HEAD_RE = re.compile(r'<!-- am-license v\d+\n.*?\nam-license v\d+ -->\n', re.S)
ABOUT_RE = re.compile(r'<!-- am-license-about v\d+ BEGIN -->\n.*?<!-- am-license-about v\d+ END -->\n', re.S)
DOCTYPE_RE = re.compile(r'<!doctype html>[ \t]*\n?', re.I)


def about_close(html):
    """Index of the tag that closes the About drawer (the element with id="am-about"), or -1."""
    i = html.find('id="am-about"')
    if i < 0:
        return -1
    start = html.rfind('<', 0, i)
    tag = re.match(r'<([a-zA-Z0-9]+)', html[start:]).group(1)
    depth = 0
    for m in re.finditer(r'<(/?)%s\b' % tag, html[start:]):
        depth += -1 if m.group(1) else 1
        if depth == 0:
            return start + m.start()
    return -1


def stamp(html, code_url=CODE_URL):
    html = HEAD_RE.sub('', html)
    html = ABOUT_RE.sub('', html)
    m = DOCTYPE_RE.match(html)
    if not m:
        raise ValueError('page does not start with <!DOCTYPE html>')
    doc = m.group(0) if m.group(0).endswith('\n') else m.group(0) + '\n'
    html = doc + head_block(code_url) + html[m.end():]
    j = about_close(html)
    if j < 0:
        raise ValueError('no About drawer (id="am-about") to put the License section in')
    line_start = html.rfind('\n', 0, j) + 1
    if html[line_start:j].strip() == '':      # the closing tag starts its own line: insert before that line
        j = line_start
    else:
        html = html[:j] + '\n' + html[j:]
        j += 1
    return html[:j] + about_block(code_url) + html[j:]


def main(argv):
    check = '--check' in argv
    code_url = CODE_URL
    if '--code-url' in argv:
        code_url = argv[argv.index('--code-url') + 1]
        argv = [a for a in argv if a not in ('--code-url', code_url)]
    files = [a for a in argv if not a.startswith('--')]
    targets = [pathlib.Path(f) for f in files] or [ROOT / p for p in PAGES]
    extra = [] if files else [ROOT / p for p in CHECK_ONLY]
    bad = []
    for p in extra:             # built in affinemess-lessons: the current blocks must be there (placement is the kit's)
        html = p.read_text()
        if head_block() not in html or about_block() not in html:
            bad.append(p)
    for p in targets:
        old = p.read_text()
        new = stamp(old, code_url)
        if new != old:
            if check:
                bad.append(p)
            else:
                p.write_text(new)
                print('stamped', p)
    if bad:
        print('license notice missing or out of date (run python3 tools/license/stamp.py; lessons: rebuild in '
              'affinemess-lessons):', *[str(b) for b in bad], sep='\n  ')
        return 1
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))

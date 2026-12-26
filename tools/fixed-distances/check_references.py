"""Heuristic lint of named-reference phrases in Fixed Distances reader prose.

Checks cell/entry notes, source strings, local and remote card labels/strata,
and eligible text runs of both About templates. Known registry phrases and
explicit HTTP(S) links are accepted. This is NOT a bibliography parser, URL
validator, proof of attribution, or guarantee that all rendered text is linked.
"""
import json, os, re, sys
from html.parser import HTMLParser

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, '..', '..')
NOT_A_REFERENCE = {'Triangular lattice', 'Square lattice'}
WORD = r'[\w\u0300-\u036f]'
NAME = r'[A-ZÀ-ÖØ-ÞĀ-Ž][^\W\d_]+'
DASH = r'[‐‑–—-]'
SUSPECT = re.compile(r'(?<!\w)(?:' + '|'.join([
    rf'{NAME}(?:{DASH}{NAME})+',
    rf"{NAME}(?:['’]s)? (?:theorem|lemma|method|algorithm|criterion|inequality|sequences?|basis|bases|numbers?|matrix|matrices|sum|groups?|variable|trick|bound|iterations?|transform|conjecture)\b",
    rf'{NAME}(?: and {NAME})? \(?(?:19|20)\d\d\b',
    r'arXiv:\d{4}\.\d{4,5}(?:v\d+)?',
]) + r')(?!\w)')
MONTHS = re.compile(r'\b(?:January|February|March|April|May|June|July|August|September|October|November|December|Oct|Nov|Dec) (?:19|20)\d\d')
ORDINARY = re.compile(r'(?:The|This|That|These|Each|Every|One|Two|Three|No|Its|A|An|In|Theorem|Lemma|Corollary) ')
# Mirrors the deliberately limited explicit-link syntax in Fixed Distances notes.
EXPLICIT = re.compile(r'\[[^\]]+\]\(https?://[^\s)<>"]+\)|https?://[^\s<>"(),]+')

def refs():
    with open(os.path.join(ROOT, 'lib', 'references.js'), encoding='utf-8') as f:
        js = f.read()
    return json.loads(js[js.index('/*REFS*/') + 8:js.index('/*END-REFS*/')])

def known_pattern():
    entries = refs()
    for r in entries:
        p = re.compile(r['re'])
        if p.groups or p.match('') or not r['url'].startswith('https://'):
            raise ValueError(f'Invalid reference registry entry: {r}')
    return re.compile(r'(?<!' + WORD + r')(?:' + '|'.join('(?:' + r['re'] + ')' for r in entries) + r')(?!' + WORD + r')')

def misses(texts):
    known = known_pattern()
    out = {}
    for where, s in texts:
        # Only the note/source renderer interprets markdown and bare URLs.
        if not where.startswith(('card ', 'About of ')):
            s = EXPLICIT.sub(' · ', s)
        s = MONTHS.sub(' · ', known.sub(' · ', s))
        for m in SUSPECT.finditer(s):
            name = m.group()
            if not name[0].isupper() and not name.startswith('arXiv:'):
                continue
            if name in NOT_A_REFERENCE or ORDINARY.match(name):
                continue
            out.setdefault(name, (where, s[max(0,m.start()-40):m.end()+40]))
    return out

# Eligible inline runs, not a regex strip of arbitrary HTML. The About pane is
# hidden until opened; its prose is intentionally still checked.
SKIP = {'a','button','input','label','pre','code','h1','h2','h3','h4','h5','h6','svg','script','style','textarea','select'}
INLINE = {'b','strong','i','em','span','small','s','u','mark','sub','sup','abbr'}
VOID = {'area','base','br','col','embed','hr','img','input','link','meta','param','source','track','wbr'}

class AboutRuns(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.active = False
        self.stack = []
        self.run = []
        self.runs = []

    def flush(self):
        if self.run:
            self.runs.append(''.join(self.run))
            self.run.clear()

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if not self.active:
            if tag == 'aside' and attrs.get('id') == 'am-about':
                self.active = True
                self.stack.append((tag, False, True))
            return
        skipped = (self.stack[-1][1] or tag in SKIP or
                   attrs.get('role') == 'button' or 'contenteditable' in attrs)
        boundary = skipped or tag not in INLINE or bool(attrs.get('id')) or bool({'lab','strat'} & set((attrs.get('class') or '').split()))
        if boundary:
            self.flush()
        if tag not in VOID:
            self.stack.append((tag, skipped, boundary))

    def handle_startendtag(self, tag, attrs):
        self.handle_starttag(tag, attrs)
        if tag not in VOID:
            self.handle_endtag(tag)

    def handle_endtag(self, tag):
        if not self.active or tag in VOID:
            return
        # Correctly nested template HTML is expected; ignore unmatched close tags.
        for i in range(len(self.stack)-1, -1, -1):
            if self.stack[i][0] == tag:
                if any(x[2] for x in self.stack[i:]):
                    self.flush()
                del self.stack[i:]
                if not self.stack:
                    self.active = False
                break

    def handle_data(self, data):
        if self.active and not self.stack[-1][1]:
            self.run.append(data)

def html_text(path):
    with open(path, encoding='utf-8') as f:
        parser = AboutRuns()
        parser.feed(f.read())
        parser.close()
        parser.flush()
    return parser.runs

def texts(data):
    for key,c in data['cells'].items():
        yield f'cell {key}', c.get('note') or ''
    import about; yield from about.texts(about.build(data))
    for key,cat in data['cats'].items():
        yield f'entry {key}', cat.get('note') or ''
        for s in cat['sources']:
            yield f'sources of {key}', s
        items = cat['items']
        if not items and cat.get('remote'):
            with open(os.path.join(ROOT, cat['remote']), encoding='utf-8') as f:
                items = json.load(f)
            if len(items) != cat['remoteCount']:
                raise ValueError(f'Remote catalog {key} count mismatch')
        for i,it in enumerate(items):
            yield f'card {key} no. {i+1}', it['label']
            if it.get('strat'):
                yield f'card {key} no. {i+1}', it['strat']
    for t in ('fixed-distances','construction-tool'):
        for i,run in enumerate(html_text(os.path.join(ROOT,'tools',t,t+'.template.html')), 1):
            yield f'About of {t}, run {i}', run

def check(data):
    bad = misses(texts(data))
    if bad:
        sys.exit('unrecognized reference-like phrases (see check_references.py):\n'+'\n'.join(f'  {k!r} in {w}: …{c}…' for k,(w,c) in bad.items()))

if __name__ == '__main__':
    with open(os.path.join(HERE,'data','applet_data.json'), encoding='utf-8') as f:
        check(json.load(f))
    print('Reference lint passed (heuristic; not validation of all citations).')

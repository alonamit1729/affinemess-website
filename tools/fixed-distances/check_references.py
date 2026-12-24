"""Every named theorem, method, program or paper in the reader's text must be a link to a source (Alon, December 2026).
The links are made in the browser by lib/references.js; this check finds names that its list does not know.
build_html.py runs it and stops on a miss: add the name, with a source you have opened, to REFS in lib/references.js,
or to NOT_A_REFERENCE below if it names no theorem, method or paper.
   python3 check_references.py"""
import json, os, re, sys
HERE=os.path.dirname(os.path.abspath(__file__)); ROOT=os.path.join(HERE,'..','..')
NOT_A_REFERENCE={'Triangular lattice','Square lattice'}
U='A-ZÅÄÖÉŐÜ'; L='a-zåäöéőüóáø'
NAME=f'[{U}][{L}]+'
SUSPECT=re.compile('|'.join([
    f'{NAME}(?:[–-]{NAME})+',                                                                    # Newton–Kantorovich
    f'{NAME}(?:’s)? (?:theorem|lemma|method|algorithm|criterion|inequality|sequences?|basis|bases|numbers?|matrix|matrices|sum|groups?|variable|trick|bound|iterations?|transform|conjecture)\\b',
    f'{NAME}(?: and {NAME})? \\(?(?:19|20)\\d\\d\\b',                                              # Shinohara (2008, …)
]))
MONTHS=re.compile(r'\b(?:January|February|March|April|May|June|July|August|September|October|November|December|Oct|Nov|Dec) (?:19|20)\d\d')
ORDINARY=re.compile(r'(?:The|This|That|These|Each|Every|One|Two|Three|No|Its|A|An|In|Theorem|Lemma|Corollary) ')
def refs():
    js=open(os.path.join(ROOT,'lib','references.js'),encoding='utf-8').read()
    return json.loads(js[js.index('/*REFS*/')+8:js.index('/*END-REFS*/')])
def misses(texts):
    known=re.compile('|'.join(r['re'] for r in refs())); out={}
    for where,s in texts:
        s=re.sub(r'\[[^\]]+\]\(https?://[^\s)]+\)',' · ',s)               # already links
        s=MONTHS.sub(' · ',known.sub(' · ',s))
        for m in SUSPECT.finditer(s):
            if m.group(0) in NOT_A_REFERENCE or ORDINARY.match(m.group(0)): continue
            out.setdefault(m.group(0),(where,s[max(0,m.start()-40):m.end()+40]))
    return out
def html_text(path):
    t=open(path,encoding='utf-8').read(); i=t.index('<aside class="am-about"'); t=t[i:t.index('</aside>',i)]
    return re.sub(r'<[^>]+>','',re.sub(r'<a\b.*?</a>',' · ',t,flags=re.S))
def texts(data):
    for key,c in data['cells'].items(): yield f'cell {key}',c.get('note') or ''
    for key,cat in data['cats'].items():
        yield f'entry {key}',cat.get('note') or ''
        for s in cat['sources']: yield f'sources of {key}',s
        items=cat['items'] or (json.load(open(os.path.join(ROOT,cat['remote']),encoding='utf-8')) if cat.get('remote') else [])
        for i,it in enumerate(items):
            yield f'card {key} no. {i+1}',it['label']
            if it.get('strat'): yield f'card {key} no. {i+1}',it['strat']
    for t in ('fixed-distances','construction-tool'):
        yield f'About of {t}',html_text(os.path.join(ROOT,'tools',t,t+'.template.html'))
def check(data):
    bad=misses(texts(data))
    if bad: sys.exit('names without a source (see check_references.py):\n'+'\n'.join(f'  {k!r} in {w}: …{c}…' for k,(w,c) in bad.items()))
if __name__=='__main__':
    check(json.load(open(os.path.join(HERE,'data','applet_data.json'),encoding='utf-8'))); print('every named reference has a source')

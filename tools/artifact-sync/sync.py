#!/usr/bin/env python3
"""Keep the claude.ai artifact copies of site pages in step with the site (Alon, 2026-12-18).

pairs.json lists each site page that has an artifact copy; synced.json records, per artifact, the hash of the watched
files when it was last published and the artifact version that publish produced. The site is the master copy: an
artifact is republished from the repo, never edited on its own.

  python3 tools/artifact-sync/sync.py status            stale pairs, as JSON (exit 0 even if some are stale)
  python3 tools/artifact-sync/sync.py prepare SLUG      run the pair's build (if any); print the files to publish as
                                                        [{"as": ..., "path": ...}] with absolute paths, for publish_files
  python3 tools/artifact-sync/sync.py record SLUG VERSION   after publishing: store the new artifact version and hash

How a session syncs (needs Claude's artifact tools; README.md has the details):
  1. status; for each stale pair: get_artifact(slug). If its version is not the one synced.json recorded, the artifact
     was changed outside this process: don't overwrite it, tell Alon.
  2. prepare SLUG, then publish_files(slug, base_version=<that version>, files=<the list>; for a public artifact also
     shared_live="public" and artifact_title=<its title>).
  3. record SLUG <new version>, commit tools/artifact-sync/synced.json, push.
"""
import hashlib, json, pathlib, subprocess, sys

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parents[1]
PAIRS = json.loads((HERE / 'pairs.json').read_text())['pairs']
STATE = HERE / 'synced.json'
OUT = HERE / 'out'           # the files as published (gitignored)
KATEX = 'https://cdnjs.cloudflare.com/ajax/libs/KaTeX/0.16.11/'
# claude.ai serves only the artifact's own files and blocks most other hosts, so the site's own KaTeX copy (quora/katex)
# is not there: an artifact loads KaTeX from cdnjs directly, as the pages' fallback already does.
REWRITES = [('"quora/katex/katex.min.css"', '"' + KATEX + 'katex.min.css"'),
            ("'quora/katex/katex.min.js'", "'" + KATEX + "katex.min.js'"),
            ('"quora/katex/katex.min.js"', '"' + KATEX + 'katex.min.js"')]


def state():
    return json.loads(STATE.read_text()) if STATE.exists() else {}


def watch_hash(pair):
    h = hashlib.sha256()
    for f in pair['watch']:
        h.update(f.encode() + b'\0' + (ROOT / f).read_bytes() + b'\0')
    return h.hexdigest()


def pair_of(slug):
    for p in PAIRS:
        if p['artifact'] == slug:
            return p
    sys.exit(f'no pair with artifact {slug} in pairs.json')


def files_of(pair):
    if 'files_dir' in pair:
        d = ROOT / pair['files_dir']
        return [{'as': str(f.relative_to(d)), 'path': str(f)} for f in sorted(d.rglob('*')) if f.is_file()]
    out = OUT / pair['artifact']
    files = []
    for a, r in pair['files'].items():
        src = ROOT / r
        dst = out / a
        dst.parent.mkdir(parents=True, exist_ok=True)
        if a.endswith('.html'):
            t = src.read_text()
            for old, new in REWRITES:
                t = t.replace(old, new)
            dst.write_text(t)
        else:
            dst.write_bytes(src.read_bytes())
        files.append({'as': a, 'path': str(dst)})
    return files


def main(argv):
    cmd = argv[0] if argv else 'status'
    st = state()
    if cmd == 'status':
        stale = []
        for p in PAIRS:
            rec = st.get(p['artifact'], {})
            if rec.get('source') != watch_hash(p):
                stale.append({'name': p['name'], 'artifact': p['artifact'], 'public': p.get('public', False),
                              'recorded_version': rec.get('version')})
        print(json.dumps({'stale': stale, 'in_sync': len(PAIRS) - len(stale)}, indent=1, ensure_ascii=False))
    elif cmd == 'prepare':
        p = pair_of(argv[1])
        if p.get('build'):
            subprocess.run(p['build'], shell=True, cwd=ROOT, check=True, stdout=sys.stderr)
        print(json.dumps(files_of(p), indent=1))
    elif cmd == 'record':
        p = pair_of(argv[1])
        st[p['artifact']] = {'name': p['name'], 'version': argv[2], 'source': watch_hash(p)}
        STATE.write_text(json.dumps(dict(sorted(st.items())), indent=1, ensure_ascii=False) + '\n')
        print('recorded', p['name'], argv[2])
    else:
        sys.exit(__doc__)


if __name__ == '__main__':
    main(sys.argv[1:])

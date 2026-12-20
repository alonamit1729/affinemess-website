#!/usr/bin/env python3
"""Keep the claude.ai artifact copies of site pages in step with the site (Alon, 2026-12-18).

pairs.json lists each site page that has an artifact copy; synced.json records, per artifact, the hash of its watched
inputs when it was last published and the artifact version that publish produced. The site is the master copy: an
artifact is republished from the repo, never edited on its own.

  python3 tools/artifact-sync/sync.py status            every pair with its recorded version, and which are stale, as
                                                        JSON (exit 0 even if some are stale)
  python3 tools/artifact-sync/sync.py prepare SLUG      run the pair's build (if any, into a cleared folder); print the
                                                        files to publish as [{"as": ..., "path": ...}] with absolute
                                                        paths, for publish_files; remember the inputs' hash
  python3 tools/artifact-sync/sync.py record SLUG VERSION   after publishing: store the new artifact version with the
                                                        hash prepare remembered (not the hash of the files now)

How a session syncs (needs Claude's artifact tools; README.md has the details):
  1. status; for EVERY pair: get_artifact(slug). If its version is not the one synced.json recorded, the artifact was
     changed outside this process: don't overwrite it, tell Alon. Then for each stale pair:
  2. prepare SLUG, then publish_files(slug, base_version=<that version>, files=<the list>, mode="replace"; for a public
     artifact also shared_live="public" and artifact_title=<its title>).
  3. record SLUG <new version>, commit tools/artifact-sync/synced.json, push.

What is watched: the pair's 'watch' entries (a path must exist; a pattern with * may match nothing, and files added to
or removed from it count as a change), plus the pair's own entry in pairs.json and, for pairs that publish site HTML,
the KaTeX rewrite below. A pair with a build watches the build's inputs, not only the site page: the site page can stay
the same while data it fetches at runtime (and the artifact inlines) changes.
"""
import hashlib, json, pathlib, shutil, subprocess, sys

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parents[1]
PAIRS = json.loads((HERE / 'pairs.json').read_text())['pairs']
STATE = HERE / 'synced.json'
OUT = HERE / 'out'           # the files as published, and prepare's pending hashes (gitignored)
KATEX = 'https://cdnjs.cloudflare.com/ajax/libs/KaTeX/0.16.11/'
# claude.ai serves only the artifact's own files and blocks most other hosts, so the site's own KaTeX copy (quora/katex)
# is not there: an artifact loads KaTeX from cdnjs directly, as the pages' fallback already does.
REWRITES = [('"quora/katex/katex.min.css"', '"' + KATEX + 'katex.min.css"'),
            ("'quora/katex/katex.min.js'", "'" + KATEX + "katex.min.js'"),
            ('"quora/katex/katex.min.js"', '"' + KATEX + 'katex.min.js"')]


def state():
    return json.loads(STATE.read_text()) if STATE.exists() else {}


def watched(pair):
    """The watched files, as sorted repo-relative paths."""
    fs = set()
    for w in pair['watch']:
        if '*' in w:
            fs |= {f.relative_to(ROOT).as_posix() for f in ROOT.glob(w) if f.is_file()}
        elif (ROOT / w).is_file():
            fs.add(w)
        else:
            sys.exit(f"{pair['name']}: watched file {w} is missing (update its 'watch' in pairs.json)")
    return sorted(fs)


def watch_hash(pair):
    h = hashlib.sha256()
    h.update(json.dumps([pair, REWRITES if 'files' in pair else None], sort_keys=True).encode() + b'\0')
    for f in watched(pair):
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
        return [{'as': f.relative_to(d).as_posix(), 'path': str(f)} for f in sorted(d.rglob('*')) if f.is_file()]
    out = OUT / pair['artifact']
    shutil.rmtree(out, ignore_errors=True)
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


def pending(pair):
    return OUT / (pair['artifact'] + '.pending.json')


def main(argv):
    cmd = argv[0] if argv else 'status'
    st = state()
    if cmd == 'status':
        pairs, stale = [], []
        for p in PAIRS:
            rec = st.get(p['artifact'], {})
            e = {'name': p['name'], 'artifact': p['artifact'], 'public': p.get('public', False),
                 'recorded_version': rec.get('version')}
            pairs.append(e)
            if rec.get('source') != watch_hash(p):
                stale.append(e)
        print(json.dumps({'stale': stale, 'in_sync': len(PAIRS) - len(stale), 'all': pairs}, indent=1,
                         ensure_ascii=False))
    elif cmd == 'prepare':
        p = pair_of(argv[1])
        before = watch_hash(p)
        if p.get('build'):
            if 'files_dir' in p:  # start from an empty folder, so files whose source was removed are not published
                shutil.rmtree(ROOT / p['files_dir'], ignore_errors=True)
            subprocess.run(p['build'], shell=True, cwd=ROOT, check=True, stdout=sys.stderr)
        files = files_of(p)
        if watch_hash(p) != before:
            sys.exit('the watched files changed while preparing: run prepare again')
        OUT.mkdir(exist_ok=True)
        pending(p).write_text(json.dumps({'source': before}) + '\n')
        print(json.dumps(files, indent=1))
    elif cmd == 'record':
        p = pair_of(argv[1])
        pf = pending(p)
        if not pf.exists():
            sys.exit(f"no prepared copy of {p['name']}: record only what prepare made and you published")
        src = json.loads(pf.read_text())['source']
        st[p['artifact']] = {'name': p['name'], 'version': argv[2], 'source': src}
        STATE.write_text(json.dumps(dict(sorted(st.items())), indent=1, ensure_ascii=False) + '\n')
        pf.unlink()
        print('recorded', p['name'], argv[2], '' if src == watch_hash(p) else
              '(the watched files changed since prepare, so it stays stale: sync it again)')
    elif cmd == 'rebaseline':  # one-off, after a change to what is watched: see README.md
        p = pair_of(argv[1])
        rec = st.get(p['artifact'])
        if not rec or rec['version'] != argv[2]:
            sys.exit(f"{p['name']}: recorded version is {rec and rec['version']}, not {argv[2]}")
        rec['source'] = watch_hash(p)
        STATE.write_text(json.dumps(dict(sorted(st.items())), indent=1, ensure_ascii=False) + '\n')
        print('rebaselined', p['name'], argv[2])
    else:
        sys.exit(__doc__)


if __name__ == '__main__':
    main(sys.argv[1:])

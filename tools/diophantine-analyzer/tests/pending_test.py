# Pending log entries (Claude build). A mock window.claude provides db and user with the artifact's rules:
# "" read view / write owner; pending read admin / write owner; pending/{self} read+write by its author.
# Run from the repo root with python3 -m http.server 8765 & after src/build.py.
import asyncio, sys
from playwright.async_api import async_playwright
URL = 'http://localhost:8765/tools/diophantine-analyzer/build/index.html'
MOCK = r"""
(() => {
  const subs = []; const L = () => JSON.parse(localStorage.getItem('__store') || '{}'); const W = o => localStorage.setItem('__store', JSON.stringify(o));
  const store = new Proxy({}, { get: (_, k) => L()[k], has: (_, k) => k in L(), set: (_, k, v) => { const o = L(); o[k] = v; W(o); return true; }, deleteProperty: (_, k) => { const o = L(); delete o[k]; W(o); return true; }, ownKeys: () => Object.keys(L()), getOwnPropertyDescriptor: (_, k) => k in L() ? { enumerable: true, configurable: true, value: L()[k] } : undefined });
  addEventListener('storage', e => { if (e.key === '__store') subs.forEach(f => f()); }); window.__store = store;
  const role = sessionStorage.getItem('role') || 'owner', me = role === 'owner' ? 'OWNER' : role === 'viewer' ? 'VIEW1' : 'VIS1';
  const canRead = p => role === 'owner' || !p.startsWith('pending') || p === 'pending/' + me;
  const canWrite = p => role === 'owner' || (role !== 'viewer' && p === 'pending/' + me); // a viewer can write nothing
  const deny = () => Object.assign(new Error('permission denied'), { code: 'permission-denied' });
  const fire = () => subs.forEach(f => f());
  const docsIn = c => Object.keys(store).filter(k => k.startsWith(c + '/') && k.split('/').length === c.split('/').length + 1).map(k => ({ id: k.split('/').pop(), data: () => JSON.parse(JSON.stringify(store[k])) }));
  const coll = c => { const q = { orderBy: () => q, limit: () => q,
      onSnapshot(cb, err) { if (!canRead(c + '/x')) { setTimeout(() => err && err(deny()), 0); return () => {}; } const f = () => cb({ docs: docsIn(c), metadata: { fromCache: false } }); subs.push(f); setTimeout(f, 0); return () => {}; },
      async add(d) { const id = 'k' + Math.random().toString(36).slice(2, 8); const p = c + '/' + id; if (!canWrite(p)) throw deny(); store[p] = d; fire(); return docRef(p); } }; return q; };
  const docRef = p => ({ async get() { if (!canRead(p)) throw deny(); return { exists: p in store, data: () => JSON.parse(JSON.stringify(store[p])) }; },
      async set(d) { if (!canWrite(p)) throw deny(); store[p] = JSON.parse(JSON.stringify(d)); fire(); },
      async update(d) { if (!canWrite(p)) throw deny(); store[p] = Object.assign(store[p], d); fire(); },
      async delete() { if (!canWrite(p)) throw deny(); delete store[p]; fire(); },
      onSnapshot(cb, err) { if (!canRead(p)) { setTimeout(() => err && err(deny()), 0); return () => {}; } const f = () => cb({ exists: p in store, data: () => JSON.parse(JSON.stringify(store[p] || {})) }); subs.push(f); setTimeout(f, 0); return () => {}; } });
  const db = { collection: coll, doc: docRef };
  window.claude = { use: async n => n === 'db' ? db : n === 'user' ? { id: async () => me } : null };
})();
"""
fails = 0
def ok(c, m):
    global fails; fails += 0 if c else 1; print('ok  ' if c else 'FAIL', m)
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width': 1280, 'height': 900}); await ctx.add_init_script(MOCK); errs = []
        vis = await ctx.new_page(); vis.on('pageerror', lambda e: errs.append(str(e)))
        await vis.goto(URL); await vis.evaluate("sessionStorage.setItem('role','visitor')"); await vis.reload(); await vis.wait_for_timeout(1500)
        await vis.fill('input.eq', 'x^3 + y^3 + z^3 = 42'); await vis.press('input.eq', 'Enter'); await vis.wait_for_timeout(5000)
        # a visitor's verified solution goes to pending, and counts for them right away
        await vis.select_option('#cKind', 'solution'); await vis.fill('#cText', '(-80538738812075974, 80435758145817515, 12602123297335631)')
        await vis.click('#cSubmit'); await vis.wait_for_timeout(800)
        ok('approval' in await vis.inner_text('#cMsg'), 'visitor solution: ' + await vis.inner_text('#cMsg'))
        store = await vis.evaluate('JSON.parse(localStorage.getItem("__store") || "{}")')
        ok(not any(k.startswith('kb/') for k in store) and len(store.get('pending/VIS1', {}).get('items', [])) == 1, 'stored in pending/VIS1, not kb')
        ok('80538738812075974' in await vis.inner_text('#solutions'), 'visitor sees their pending solution in the list')
        await vis.click('#logBtn'); await vis.wait_for_timeout(300); t = await vis.inner_text('#logList')
        ok('YOUR SUBMISSIONS' in t.upper() and 'PENDING' in t.upper() and 'REMOVE' not in t.upper() and 'APPROVE' not in t.upper(), 'visitor log: own submission, no Remove/Approve ' + ('' if 'YOUR SUBMISSIONS' in t.upper() and 'Approve' not in t and 'Remove' not in t else t[:300]))
        # owner sees the queue and approves
        own = await ctx.new_page(); own.on('pageerror', lambda e: errs.append(str(e)))
        await own.goto(URL); await own.evaluate("sessionStorage.setItem('role','owner')"); await own.reload(); await own.wait_for_timeout(1500)
        await own.click('#logBtn'); await own.wait_for_timeout(300); t = await own.inner_text('#logList')
        ok('WAITING FOR APPROVAL (1)' in t.upper(), 'owner sees the queue')
        await own.click('[data-pend][data-ok="1"]'); await own.wait_for_timeout(800)
        store = await own.evaluate('JSON.parse(localStorage.getItem("__store") || "{}")')
        kb = [v for k, v in store.items() if k.startswith('kb/')]
        ok(len(kb) == 1 and kb[0]['status'] == 'verified' and kb[0]['submittedBy'] == 'VIS1' and 'pid' not in kb[0] and kb[0].get('lines') == ['x^3 + y^3 + z^3 = 42'], 'approved into kb as verified, with lines')
        ok(store['pending/VIS1']['items'][0]['status'] == 'approved', 'pending item marked approved')
        ok('WAITING' not in (await own.inner_text('#logList')).upper(), 'queue empty after approval')
        # a second, rejected
        await vis.select_option('#cKind', 'reference'); await vis.fill('#cText', 'some paper'); await vis.click('#cSubmit'); await vis.wait_for_timeout(800)
        await own.wait_for_timeout(300); await own.click('[data-pend][data-ok="0"]'); await own.wait_for_timeout(800)
        store = await own.evaluate('JSON.parse(localStorage.getItem("__store") || "{}")')
        ok([i['status'] for i in store['pending/VIS1']['items']] == ['approved', 'rejected'] and len([k for k in store if k.startswith('kb/')]) == 1, 'rejected entry stays out of kb')
        # owner's own entries go straight to kb
        await own.fill('input.eq', 'x^2 + y^2 = 5'); await own.press('input.eq', 'Enter'); await own.wait_for_timeout(2500)
        await own.select_option('#cKind', 'reference'); await own.fill('#cText', 'owner note'); await own.click('#cSubmit'); await own.wait_for_timeout(600)
        store = await own.evaluate('JSON.parse(localStorage.getItem("__store") || "{}")')
        ok(len([k for k in store if k.startswith('kb/')]) == 2, 'owner entry goes straight to kb: ' + await own.inner_text('#cMsg'))
        # someone who can only view the page: the write is refused, and the message says why
        vw = await ctx.new_page(); vw.on('pageerror', lambda e: errs.append(str(e)))
        await vw.goto(URL); await vw.evaluate("sessionStorage.setItem('role','viewer')"); await vw.reload(); await vw.wait_for_timeout(1500)
        await vw.fill('input.eq', 'x^2 + y^2 = 7^2 + 1'); await vw.press('input.eq', 'Enter'); await vw.wait_for_timeout(4000)
        await vw.select_option('#cKind', 'solution'); await vw.fill('#cText', '(1, 7)')
        await vw.click('#cSubmit'); await vw.wait_for_timeout(800); m = await vw.inner_text('#cMsg')
        ok('contributors' in m and 'Verified' in m, 'viewer: ' + m)
        ok(not errs, 'no page errors ' + str(errs[:2]))
        await b.close()
asyncio.run(main()); print('ALL OK' if not fails else f'{fails} FAILED'); sys.exit(1 if fails else 0)

"""Shared recorder for narrated Treasure Route walkthroughs.

Each course module (scripts/video/courses/<name>.py) supplies SEGMENTS (caption + narration), a seed() that fills an
in-memory copy of the tables the screens read, RPC handlers, the signed-in user, and an async scene(r) that drives the page.
The app runs from `vite preview` on :4173; every Supabase call is answered from the in-memory store, so nothing touches
the real database.  Usage: python3 scripts/video/harness.py <course>
"""
import asyncio, importlib, json, os, re, shutil, sys, time, uuid, glob
from urllib.parse import urlparse, parse_qs, unquote
from playwright.async_api import async_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
exec(open(os.path.join(HERE, 'overlay.py')).read())  # defines INIT
REF = 'jbfpogvqrdllawzwwvjo'
W, H = 1280, 900
NOW = lambda: time.strftime('%Y-%m-%dT%H:%M:%S.000Z', time.gmtime())


# ---------- a tiny PostgREST ----------
def _val(v):
    if v == 'null': return None
    if v == 'true': return True
    if v == 'false': return False
    return v


def _cmp(a, b):
    try: return float(a) - float(b)
    except (TypeError, ValueError): return (str(a) > str(b)) - (str(a) < str(b))


def _test(row, col, expr):
    neg = expr.startswith('not.')
    if neg: expr = expr[4:]
    op, _, v = expr.partition('.')
    x = row.get(col)
    if op == 'eq': ok = str(x).lower() == str(v).lower() if isinstance(x, bool) else str(x) == v
    elif op == 'neq': ok = str(x) != v
    elif op == 'in': ok = str(x) in [s.strip('"') for s in v.strip('()').split(',')]
    elif op == 'is': ok = x is _val(v)
    elif op in ('gte', 'gt', 'lte', 'lt'):
        if x is None: ok = False
        else:
            c = _cmp(x, v); ok = {'gte': c >= 0, 'gt': c > 0, 'lte': c <= 0, 'lt': c < 0}[op]
    elif op in ('ilike', 'like'):
        pat = re.escape(v).replace('\\*', '.*').replace('%', '.*')
        ok = re.fullmatch(pat, str(x or ''), re.I) is not None
    else: ok = True
    return not ok if neg else ok


class Store:
    def __init__(self): self.t = {}
    def rows(self, name): return self.t.setdefault(name, [])
    def add(self, _tbl, **r):
        r.setdefault('id', str(uuid.uuid4())); r.setdefault("created_at", NOW()); self.rows(_tbl).append(r); return r
    def select(self, name, qs):
        out = [r for r in self.rows(name) if all(_test(r, k, v[0]) for k, v in qs.items() if k not in ('select', 'order', 'limit', 'offset', 'on_conflict', 'columns', 'or'))]
        for part in reversed((qs.get('order', [''])[0] or '').split(',')):
            if not part: continue
            bits = part.split('.'); col = bits[0]; desc = 'desc' in bits
            out.sort(key=lambda r: (r.get(col) is None, str(r.get(col)) if not isinstance(r.get(col), (int, float)) else f'{r.get(col):020.4f}'), reverse=desc)
        if 'limit' in qs: out = out[:int(qs['limit'][0])]
        return out


def handler(store, rpc, user, features, roles, access):
    sess = session(user)

    async def handle(route):
        req = route.request; url = req.url; accept = req.headers.get('accept', ''); prefer = req.headers.get('prefer', '')
        u = urlparse(url); qs = parse_qs(u.query, keep_blank_values=True); path = u.path
        post = None
        if req.post_data:
            try: post = json.loads(req.post_data)
            except ValueError: post = None
        status, body, headers = 200, [], {'access-control-allow-origin': '*', 'access-control-expose-headers': 'content-range'}
        if '/auth/v1/' in path:
            body = sess['user'] if path.endswith('/user') else sess
            if path.endswith('/logout'): return await route.fulfill(status=204, body='')
        elif '/rest/v1/rpc/' in path:
            name = path.rsplit('/', 1)[1]
            if name in rpc: body = rpc[name](post or {}, store)
            elif name == 'my_features': body = features
            elif name == 'my_roles': body = roles
            elif name == 'my_market_access': body = access
            elif name in ('market_module_on',): body = True
            else: body = {} if 'stats' in name else []
        elif '/rest/v1/' in path:
            tbl = path.rsplit('/', 1)[1]
            m = req.method
            if m in ('GET', 'HEAD'):
                rows = store.select(tbl, qs); body = rows
                headers['content-range'] = f'0-{max(len(rows) - 1, 0)}/{len(rows)}'
                if m == 'HEAD': return await route.fulfill(status=200, headers=headers, body='')
            elif m == 'POST':
                items = post if isinstance(post, list) else [post]
                out = []
                keys = (qs.get('on_conflict', [''])[0] or '').split(',') if 'merge-duplicates' in prefer else []
                for it in items:
                    hit = None
                    if keys and keys[0]:
                        hit = next((r for r in store.rows(tbl) if all(str(r.get(k)) == str(it.get(k)) for k in keys)), None)
                    elif 'merge-duplicates' in prefer and 'id' in it:
                        hit = next((r for r in store.rows(tbl) if r.get('id') == it['id']), None)
                    if hit: hit.update(it); out.append(hit)
                    else: out.append(store.add(tbl, **it))
                hook = rpc.get(f'after_insert:{tbl}')
                if hook: [hook(r, store) for r in out]
                body = out; status = 201
            elif m == 'PATCH':
                body = []
                for r in store.select(tbl, qs): r.update(post or {}); body.append(r)
            elif m == 'DELETE':
                gone = store.select(tbl, qs); store.t[tbl] = [r for r in store.rows(tbl) if r not in gone]; body = gone
        if 'vnd.pgrst.object' in accept:
            body = body[0] if isinstance(body, list) and body else (None if isinstance(body, list) else body)
        await route.fulfill(status=status, content_type='application/json', headers=headers, body=json.dumps(body))
    return handle


def session(u):
    return {'access_token': 'tok', 'refresh_token': 'ref', 'token_type': 'bearer', 'expires_in': 3600, 'expires_at': int(time.time()) + 3600,
            'user': {'id': u['id'], 'email': u['email'], 'aud': 'authenticated', 'role': 'authenticated', 'is_anonymous': False,
                     'app_metadata': {'provider': 'email'}, 'user_metadata': {}}}


# ---------- the page driver ----------
class Rec:
    def __init__(self, pg, cap, dur, t0, log):
        self.pg, self.cap, self.dur, self.t0, self.log = pg, cap, dur, t0, log
    async def wait(self, s): await self.pg.wait_for_timeout(int(s * 1000))
    async def move(self, x, y, steps=22): await self.pg.mouse.move(x, y, steps=steps)
    async def point(self, loc, pause=.3):
        loc = loc.first if hasattr(loc, 'first') else loc
        await loc.scroll_into_view_if_needed(); bb = await loc.bounding_box()
        await self.move(bb['x'] + bb['width'] / 2, bb['y'] + bb['height'] / 2); await self.wait(pause)
    async def click(self, loc, pause=.3):
        await self.point(loc, pause); await self.pg.mouse.down(); await self.wait(.08); await self.pg.mouse.up(); await self.wait(.45)
    async def click_text(self, t):
        pg = self.pg
        for loc in (pg.get_by_role('button', name=t, exact=True), pg.get_by_role('tab', name=t, exact=True), pg.get_by_role('link', name=t, exact=True), pg.get_by_text(t, exact=True)):
            if await loc.count(): return await self.click(loc.first)
        raise RuntimeError('not found: ' + t)
    async def type(self, loc, text, delay=60):
        loc = loc.first if hasattr(loc, 'first') else loc
        await self.click(loc, .2); await loc.fill(''); await loc.type(text, delay=delay); await self.wait(.25)
    async def pick(self, loc, value=None, label=None):
        loc = loc.first if hasattr(loc, 'first') else loc
        await self.click(loc, .2)
        if label is not None: await loc.select_option(label=label)
        else: await loc.select_option(value)
        await self.wait(.4)
    async def scroll_to(self, loc, offset=220):
        loc = loc.first if hasattr(loc, 'first') else loc
        await loc.evaluate(f'(e) => window.scrollTo({{top: e.getBoundingClientRect().top + window.scrollY - {offset}, behavior: "smooth"}})'); await self.wait(.9)
    async def top(self): await self.pg.evaluate('() => window.scrollTo({top: 0, behavior: "smooth"})'); await self.wait(.6)
    def seg(self, sid, full=None): return _Seg(self, sid, full)
    async def clear(self): await self.pg.evaluate("() => { trCap('',''); trFull('') }"); await self.wait(.5)


class _Seg:
    def __init__(self, r, sid, full): self.r, self.sid, self.full = r, sid, full
    async def __aenter__(self):
        r = self.r; self.t = time.monotonic(); r.log.append((self.sid, round(self.t - r.t0, 3)))
        k, h = r.cap[self.sid]
        if self.full: await r.pg.evaluate('h => trFull(h)', self.full)
        if h: await r.pg.evaluate('([k,t]) => trCap(k,t)', [k, h])
        return self
    async def __aexit__(self, *a):
        left = self.r.dur[self.sid] + .6 - (time.monotonic() - self.t)
        if left > 0: await self.r.wait(left)


async def record(name):
    c = importlib.import_module('courses.' + name)
    work = f'/home/claude/video/{name}'; raw = work + '/raw'
    os.makedirs(raw, exist_ok=True)
    for f in glob.glob(raw + '/*'): os.remove(f)
    dur = json.load(open(work + '/durations.json'))
    cap = {sid: (k, h) for sid, k, h, _ in c.SEGMENTS}
    store = Store(); c.seed(store)
    async with async_playwright() as p:
        b = await p.chromium.launch()
        ctx = await b.new_context(viewport={'width': W, 'height': H}, record_video_dir=raw, record_video_size={'width': W, 'height': H})
        await ctx.add_init_script(f"localStorage.setItem('sb-{REF}-auth-token', {json.dumps(json.dumps(session(c.USER)))});")
        await ctx.add_init_script(INIT)
        await ctx.route(f'https://{REF}.supabase.co/**', handler(store, c.rpc(), c.USER, c.FEATURES, c.ROLES, c.ACCESS))
        pg = await ctx.new_page(); errs = []; log = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        pg.on('dialog', lambda d: asyncio.ensure_future(d.accept(getattr(c, 'PROMPT_ANSWER', '')) if d.type == 'prompt' else d.accept()))
        await pg.goto('http://localhost:4173/#' + c.START); await pg.wait_for_timeout(1800)
        r = Rec(pg, cap, dur, time.monotonic(), log); r.store = store
        try:
            await c.scene(r)
        except Exception:
            await pg.screenshot(path=work + '/fail.png'); raise
        await r.wait(1.0)
        print('page errors:', errs)
        json.dump(log, open(work + '/timeline.json', 'w'))
        vid = pg.video
        await ctx.close(); await b.close()
        shutil.move(await vid.path(), work + '/walkthrough.webm')
        print('recorded', name, log[-1])


if __name__ == '__main__':
    asyncio.run(record(sys.argv[1]))

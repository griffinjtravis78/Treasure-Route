"""Record the registers, pairing and PINs walkthrough (narrated). Owner and register-tablet scenes run against a stateful mock."""
import asyncio, json, time, re, uuid, shutil, glob, os, sys
from urllib.parse import urlparse, parse_qs
from playwright.async_api import async_playwright
sys.path.insert(0, os.path.dirname(__file__))
from reg_script import SEGMENTS
exec(open(os.path.join(os.path.dirname(__file__), 'inv_init.py')).read())
INIT = INIT.replace(".topbar,.footer{display:none!important}", ".footer{display:none!important} .topbar{position:static!important}")

REF = 'jbfpogvqrdllawzwwvjo'; M = 'b0000000-0000-4000-8000-000000000001'
OWNER = {'id': 'a0000000-0000-4000-8000-000000000002', 'email': 'market@treasureroute.demo'}
ANON = {'id': 'e0000000-0000-4000-8000-0000000000aa', 'email': None}
market = {'id': M, 'name': 'Route 66 Relics Market', 'city': 'Joplin', 'state': 'MO', 'status': 'approved', 'owner_id': OWNER['id'],
          'subscription_status': 'active', 'allow_vendor_sales': True, 'photo_url': None, 'lat': 37, 'lng': -94}
NOW = lambda: time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime())
STAFF = [{'id': str(uuid.uuid4()), 'market_id': M, 'email': None, 'name': 'Darla Whitfield', 'title': 'Floor manager', 'user_id': None,
          'permissions': {'checkout': 'manage', 'redeem': 'edit', 'staffing': 'edit', 'inventory': 'edit'}, 'added_at': '2026-11-01T15:00:00Z',
          'last_used_at': '2026-12-06T15:00:00Z', 'pin_set_at': '2026-11-01T15:00:00Z', 'pin_locked_until': None}]
REGS = []
ST = {'acting': None, 'clocked': set(), 'fails': 0}
MODS = [{'key': k, 'name': n, 'description': None, 'available': True, 'enabled': True} for k, n in
        [('checkout', 'Checkout'), ('inventory', 'Inventory & tags'), ('staffing', 'Schedule & time clock'), ('redeem', 'Coupons & prizes')]]
DUR = json.load(open('/home/claude/video/reg/durations.json'))
CAP = {sid: (k, h) for sid, k, h, _ in SEGMENTS}
OUT = '/home/claude/video/reg/raw'
W, H = 1280, 900
PIN = '4826'


def sess_for(u, token, anon=False):
    return {'access_token': token, 'refresh_token': token + 'r', 'token_type': 'bearer', 'expires_in': 3600, 'expires_at': int(time.time()) + 3600,
            'user': {'id': u['id'], 'email': u['email'], 'aud': 'authenticated', 'role': 'authenticated', 'is_anonymous': anon,
                     'app_metadata': {'provider': 'anonymous' if anon else 'email'}, 'user_metadata': {}}}


def status():
    r = next((x for x in REGS if x['user_id']), None)
    if not r: return None
    a = ST['acting']
    s = next((x for x in STAFF if x['id'] == a), None) if a else None
    return {'id': r['id'], 'label': r['label'], 'market_id': M, 'market_name': market['name'], 'idle_minutes': r['idle_minutes'], 'clock_on': True,
            'acting': {'staff_id': s['id'], 'name': s['name'], 'title': s['title'], 'until': NOW()} if s else None,
            'clerks': [{'id': x['id'], 'name': x['name'], 'title': x['title'], 'locked': False, 'clocked_in': x['id'] in ST['clocked']} for x in STAFF if x['pin_set_at']]}


async def main():
    os.makedirs(OUT, exist_ok=True)
    for f in glob.glob(OUT + '/*'): os.remove(f)
    owner_sess = sess_for(OWNER, 'owner'); anon_sess = sess_for(ANON, 'anon', True)
    async with async_playwright() as p:
        b = await p.chromium.launch()
        ctx = await b.new_context(viewport={'width': W, 'height': H}, record_video_dir=OUT, record_video_size={'width': W, 'height': H})
        await ctx.add_init_script("if (!sessionStorage.getItem('tr-boot')) { sessionStorage.setItem('tr-boot','1'); localStorage.setItem('sb-%s-auth-token', %s) }" % (REF, json.dumps(json.dumps(owner_sess))))
        await ctx.add_init_script(INIT)

        async def handle(route):
            req = route.request; url = req.url; a = req.headers.get('accept', ''); body = []; status_code = 200
            tok = (req.headers.get('authorization') or '').replace('Bearer ', '')
            anon = tok == 'anon'
            post = json.loads(req.post_data) if req.post_data and req.post_data.startswith('{') else {}
            if '/auth/v1/signup' in url: body = anon_sess
            elif '/auth/v1/logout' in url: status_code = 204
            elif '/auth/v1/user' in url: body = anon_sess['user'] if anon else owner_sess['user']
            elif 'rpc/register_status' in url: body = status() if anon else None
            elif 'rpc/register_pair' in url:
                REGS[-1]['user_id'] = ANON['id']; REGS[-1]['paired_at'] = NOW(); REGS[-1]['last_seen_at'] = NOW(); REGS[-1]['pair_expires_at'] = None; body = {'ok': True}
            elif 'rpc/register_unlock' in url:
                if post.get('p_pin') == PIN: ST['acting'] = post['p_staff_id']; body = {'ok': True}
                else: ST['fails'] += 1; body = {'ok': False, 'error': f"Wrong PIN. {5 - ST['fails']} tries left before this name locks for 15 minutes"}
            elif 'rpc/register_lock' in url: ST['acting'] = None; body = None
            elif 'rpc/register_clock' in url:
                ST['clocked'].add(post['p_staff_id']); body = {'ok': True, 'action': 'in', 'at': NOW()}
            elif 'rpc/my_market_access' in url:
                if anon:
                    s = next((x for x in STAFF if x['id'] == ST['acting']), None)
                    body = [{'market_id': M, 'name': market['name'], 'city': 'Joplin', 'status': 'approved', 'role': 'staff', 'title': s['title'] if s else None,
                             'modules': s['permissions'] if s else {}}] if s else []
                else:
                    body = [{'market_id': M, 'name': market['name'], 'city': 'Joplin', 'status': 'approved', 'role': 'owner', 'title': None,
                             'modules': {'checkout': 'manage', 'staffing': 'manage', 'inventory': 'manage', 'redeem': 'manage'}}]
            elif 'rpc/my_features' in url: body = ['checkout', 'staffing', 'inventory']
            elif 'rpc/my_roles' in url: body = [] if anon else ['market_owner']
            elif 'rpc/market_module_settings' in url: body = MODS
            elif 'rpc/market_module_on' in url: body = True
            elif 'rpc/owner_add_pin_member' in url:
                nid = str(uuid.uuid4())
                STAFF.append({'id': nid, 'market_id': M, 'email': None, 'name': post.get('p_name'), 'title': post.get('p_title'), 'user_id': None,
                              'permissions': post.get('p_permissions') or {}, 'added_at': NOW(), 'last_used_at': None, 'pin_set_at': None, 'pin_locked_until': None})
                body = nid
            elif 'rpc/owner_set_pin' in url:
                for x in STAFF:
                    if x['id'] == post.get('p_member_id'): x['pin_set_at'] = NOW()
                body = None
            elif 'rpc/owner_register_code' in url:
                rid = post.get('p_register_id')
                r = next((x for x in REGS if x['id'] == rid), None)
                if not r:
                    r = {'id': str(uuid.uuid4()), 'label': post.get('p_label') or 'Register', 'user_id': None, 'idle_minutes': 5, 'acting_staff_id': None,
                         'acting_until': None, 'paired_at': None, 'last_seen_at': None, 'pair_expires_at': None, 'created_at': NOW()}
                    REGS.append(r)
                r['pair_expires_at'] = time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime(time.time() + 1800))
                body = {'id': r['id'], 'label': r['label'], 'code': 'K7QM4P2X', 'expires_at': r['pair_expires_at']}
            elif 'rpc/owner_register_save' in url:
                for x in REGS:
                    if x['id'] == post.get('p_register_id'): x['idle_minutes'] = post.get('p_idle_minutes') or 5
                body = None
            elif 'rest/v1/market_staff' in url: body = STAFF
            elif 'rest/v1/vm_registers' in url: body = REGS
            elif 'rest/v1/markets' in url: body = [market]
            elif 'rest/v1/rpc/' in url: body = {} if 'stats' in url else []
            if 'vnd.pgrst.object' in a:
                body = body[0] if isinstance(body, list) and body else (None if isinstance(body, list) else body)
            if status_code == 204: await route.fulfill(status=204, body='')
            else: await route.fulfill(status=200, content_type='application/json', body=json.dumps(body))
        await ctx.route(f'https://{REF}.supabase.co/**', handle)

        pg = await ctx.new_page(); t0 = time.monotonic(); errs = []; log = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        pg.on('dialog', lambda d: asyncio.ensure_future(d.accept()))

        async def wait(s): await pg.wait_for_timeout(int(s * 1000))
        async def move(x, y, steps=22): await pg.mouse.move(x, y, steps=steps)
        async def point(loc, pause=.3):
            await loc.scroll_into_view_if_needed(); bb = await loc.bounding_box()
            await move(bb['x'] + bb['width'] / 2, bb['y'] + bb['height'] / 2); await wait(pause)
        async def click(loc, pause=.3):
            await point(loc, pause); await pg.mouse.down(); await wait(.08); await pg.mouse.up(); await wait(.45)
        async def click_text(t):
            for loc in (pg.get_by_role('button', name=t, exact=True), pg.get_by_role('tab', name=t, exact=True), pg.get_by_text(t, exact=True)):
                if await loc.count(): return await click(loc.first)
            raise RuntimeError('not found: ' + t)
        async def typein(loc, text, delay=70):
            await click(loc, .2); await loc.fill(''); await loc.type(text, delay=delay); await wait(.25)
        async def scroll_to(loc, offset=220):
            await loc.evaluate(f'(e) => window.scrollTo({{top: e.getBoundingClientRect().top + window.scrollY - {offset}, behavior: "smooth"}})'); await wait(.9)

        class seg:
            def __init__(self, sid, full=None): self.sid, self.full = sid, full
            async def __aenter__(self):
                self.t = time.monotonic(); log.append((self.sid, round(self.t - t0, 3)))
                k, h = CAP[self.sid]
                if self.full: await pg.evaluate('h => trFull(h)', self.full)
                if h: await pg.evaluate('([k,t]) => trCap(k,t)', [k, h])
                return self
            async def __aexit__(self, *a):
                left = DUR[self.sid] + .6 - (time.monotonic() - self.t)
                if left > 0: await wait(left)

        async def pinpad(digits):
            for d in digits:
                await click(pg.get_by_role('button', name=d, exact=True), .05)

        await pg.goto('http://localhost:4173/#/owner/market'); await pg.wait_for_timeout(1800)
        async with seg('intro', '<div class="brand">Treasure Route · Market walkthrough</div><h1>Registers, pairing<br>and PINs</h1>'
                       '<p>Give clerks a PIN, set up a counter tablet, and keep the register secure.</p>'):
            pass
        await pg.evaluate('() => trFull("")'); await wait(.6)

        async with seg('open'):
            await click_text('Market setup'); await wait(.4); await click_text('Team & modules'); await wait(.6)
        async with seg('add'):
            form = pg.locator('form', has_text='Add a team member')
            await scroll_to(form, 160)
            await click(pg.get_by_label('PIN only', exact=False), .2)
            await typein(form.get_by_label(re.compile(r'^Name')), 'Cody Ramirez')
            await typein(form.get_by_label('Job title (optional)'), 'Register clerk', 50)
            await point(form.get_by_label('Start with'), .5)
            await click(form.get_by_role('button', name='Add to team'))
            await wait(.6)
        async with seg('pin'):
            row = pg.locator('tr', has_text='Cody Ramirez')
            await scroll_to(row, 260)
            await click(row.get_by_role('button', name='Set register PIN'))
            inp = pg.get_by_label('New PIN for Cody Ramirez')
            await click(inp, .2); await inp.type(PIN, delay=260); await wait(.5)
            await click(row.get_by_role('button', name='Save PIN'))
        async with seg('tell'):
            await point(pg.get_by_text(re.compile('Tell them in person')).first, .2)
        async with seg('reg'):
            regs = pg.get_by_role('heading', name='Registers', exact=True)
            await scroll_to(regs, 140)
            await typein(pg.get_by_label('Name this register'), 'Front counter')
            await click(pg.get_by_role('button', name='Add a register'))
        async with seg('code'):
            await point(pg.get_by_label('Pairing code'), .3)
        # the tablet: nobody signed in
        await pg.evaluate("() => trCap('','')")
        await pg.evaluate(f"() => localStorage.removeItem('sb-{REF}-auth-token')")
        await pg.goto('http://localhost:4173/#/register'); await pg.reload(); await wait(1.2)
        async with seg('tablet'):
            await typein(pg.get_by_label('Register code'), 'K7QM4P2X', 120)
            await click(pg.get_by_role('button', name=re.compile('Set up this register')))
            await wait(1.2)
        async with seg('paired'):
            await point(pg.get_by_role('heading', name='Who is working?'), .4)
        async with seg('signin'):
            await click(pg.get_by_role('button', name=re.compile('Cody Ramirez')))
            await pinpad(PIN); await wait(.3)
            await click(pg.get_by_role('button', name='Sign in', exact=True)); await wait(1.2)
        async with seg('lock'):
            await point(pg.get_by_role('link', name='Checkout').first, 1.2)
            await point(pg.locator('.pill', has_text='Cody Ramirez').first, 1.5)
            await click(pg.get_by_role('button', name='Lock', exact=True)); await wait(.8)
        async with seg('clock'):
            await click(pg.get_by_role('button', name=re.compile('Cody Ramirez')))
            await pinpad(PIN); await wait(.3)
            await click(pg.get_by_role('button', name='Clock in', exact=True)); await wait(.8)
        async with seg('wrong'):
            await click(pg.get_by_role('button', name=re.compile('Darla Whitfield')))
            await pinpad('1111'); await click(pg.get_by_role('button', name='Sign in', exact=True)); await wait(3.0)
            await click(pg.get_by_role('button', name='Back', exact=True))
        # back to the owner
        await pg.evaluate("() => trCap('','')")
        await pg.evaluate(f"(s) => localStorage.setItem('sb-{REF}-auth-token', s)", json.dumps(owner_sess))
        await pg.goto('http://localhost:4173/#/owner/market'); await pg.reload(); await wait(1.4)
        async with seg('manage'):
            await click_text('Market setup'); await wait(.3); await click_text('Team & modules'); await wait(.5)
            await scroll_to(pg.get_by_role('heading', name='Registers', exact=True), 140)
            sel = pg.get_by_label('Front counter: lock after')
            await click(sel, .2); await sel.select_option('2'); await wait(.6)
            await point(pg.get_by_role('button', name='New code'), .8)
            await point(pg.locator('tr', has_text='Front counter').get_by_role('button', name='Remove'), .6)
        await pg.evaluate("() => trCap('','')")
        async with seg('outro', '<div class="brand">Quick recap</div><h1>Keep every register secure</h1>'
                       '<table><tr><td><b>1</b></td><td>Team &amp; modules → add a clerk with PIN only → Set register PIN</td></tr>'
                       '<tr><td><b>2</b></td><td>Registers → Add a register → enter the one-time code on the tablet</td></tr>'
                       '<tr><td><b>3</b></td><td>Clerks: name → PIN → Sign in; tap Lock when stepping away</td></tr>'
                       '<tr><td><b>4</b></td><td>Lost tablet? Click Remove right away</td></tr></table>'):
            pass
        await wait(1.2)
        print('errors', errs)
        json.dump(log, open('/home/claude/video/reg/timeline.json', 'w'))
        vid = pg.video
        await ctx.close(); await b.close()
        shutil.move(await vid.path(), '/home/claude/video/reg/walkthrough.webm'); print('ok', log)

asyncio.run(main())

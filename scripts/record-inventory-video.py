"""Record the Storefront Owner inventory walkthrough (narrated). Captions are timed to the narration clips in /home/claude/video/inv."""
import asyncio, json, time, re, uuid, shutil, glob, os, sys
from urllib.parse import urlparse, parse_qs
from playwright.async_api import async_playwright
sys.path.insert(0, os.path.dirname(__file__))
from inv_script import SEGMENTS
exec(open(os.path.join(os.path.dirname(__file__), 'inv_init.py')).read())  # defines INIT (caption, cursor, title card, prompt overlays)

REF = 'jbfpogvqrdllawzwwvjo'; M = 'b0000000-0000-4000-8000-000000000001'; SF = 'c0000000-0000-4000-8000-000000000001'
VENDOR = {'id': 'a0000000-0000-4000-8000-000000000003', 'email': 'vendor@treasureroute.demo'}
VR = 'd0000000-0000-4000-8000-000000000012'
market = {'id': M, 'name': 'Route 66 Relics Market', 'city': 'Joplin', 'state': 'MO', 'status': 'approved', 'owner_id': 'x', 'subscription_status': 'active',
          'allow_vendor_sales': True, 'photo_url': None, 'lat': 37, 'lng': -94}
sf = {'id': SF, 'market_id': M, 'owner_id': VENDOR['id'], 'name': 'Rusty Rooster Vintage', 'booth_number': '12', 'description': 'Farmhouse, primitives and signs',
      'status': 'active', 'subscription_status': 'active', 'founding': True, 'qr_code': 'q'}
SEED = [('Galvanized milk can, 10 gal', 'Farmhouse', 6500, '2026-11-24'), ('Hand-painted "Fresh Eggs" sign', 'Signs', 3800, '2026-10-26'),
        ('Primitive pine dough bowl', 'Primitives', 12000, '2026-09-02'), ('Enamel coffee pot, blue speckle', 'Kitchen', 2800, '2026-11-16'),
        ('Wire egg basket', 'Farmhouse', 3200, '2026-09-27'), ('Barn lantern, Dietz No. 2', 'Lighting', 5500, '2026-11-28'), ('Feed sack pillow pair', 'Textiles', 4000, '2026-11-03')]
ITEMS = [{'id': str(uuid.uuid4()), 'market_id': M, 'vendor_id': VR, 'sku': f'RR-{n+1:04d}', 'title': t, 'description': None, 'category': c, 'price_cents': p,
          'quantity': 1, 'consignment': False, 'taxable': True, 'status': 'available', 'created_at': d + 'T10:00:00Z', 'sold_at': None} for n, (t, c, p, d) in enumerate(SEED)]
DUR = json.load(open('/home/claude/video/inv/durations.json'))
CAP = {sid: (k, h) for sid, k, h, _ in SEGMENTS}
OUT = '/home/claude/video/inv/raw'
W, H = 1280, 900


def match(row, qs):
    for k, vals in qs.items():
        if k in ('select', 'order', 'limit', 'offset', 'columns', 'on_conflict'):
            continue
        v = vals[0]
        if v.startswith('eq.') and str(row.get(k)) != v[3:]:
            return False
        if v.startswith('in.('):
            want = [x.strip('"') for x in v[4:-1].split(',')]
            if str(row.get(k)) not in want:
                return False
    return True


async def main():
    os.makedirs(OUT, exist_ok=True)
    for f in glob.glob(OUT + '/*'):
        os.remove(f)
    sess = {'access_token': 'x', 'refresh_token': 'y', 'token_type': 'bearer', 'expires_in': 3600, 'expires_at': int(time.time()) + 3600,
            'user': {**VENDOR, 'aud': 'authenticated', 'role': 'authenticated', 'app_metadata': {}, 'user_metadata': {}}}
    async with async_playwright() as p:
        b = await p.chromium.launch()
        ctx = await b.new_context(viewport={'width': W, 'height': H}, record_video_dir=OUT, record_video_size={'width': W, 'height': H})
        await ctx.add_init_script(f"localStorage.setItem('sb-{REF}-auth-token', {json.dumps(json.dumps(sess))});")
        await ctx.add_init_script(INIT)

        async def handle(route):
            req = route.request; url = req.url; a = req.headers.get('accept', ''); body = []
            qs = parse_qs(urlparse(url).query)
            if '/auth/v1/user' in url: body = sess['user']
            elif 'rpc/my_features' in url: body = ['inventory']
            elif 'rpc/my_roles' in url: body = ['storefront_owner']
            elif 'rpc/my_vendor_records' in url: body = [{'id': VR, 'market_id': M, 'vendor_code': 'RR', 'markdown_mode': 'market', 'audits_on': False, 'pricing_on': False, 'facilities_on': False}]
            elif 'rpc/market_module_on' in url: body = False
            elif 'rpc/my_market_access' in url: body = []
            elif 'rest/v1/vm_items' in url:
                if req.method == 'GET':
                    body = sorted([r for r in ITEMS if match(r, qs)], key=lambda r: r['created_at'], reverse=True)
                elif req.method == 'POST':
                    r = json.loads(req.post_data)
                    n = sum(1 for x in ITEMS if x['vendor_id'] == r['vendor_id']) + 1
                    r = {**r, 'id': str(uuid.uuid4()), 'sku': f'RR-{n:04d}', 'status': 'available', 'created_at': time.strftime('%Y-%m-%dT%H:%M:%S') + f'.{n:03d}Z', 'sold_at': None}
                    ITEMS.append(r); body = [r]
                elif req.method == 'PATCH':
                    patch = json.loads(req.post_data); body = []
                    for r in ITEMS:
                        if match(r, qs): r.update(patch); body.append(r)
            elif 'rest/v1/storefronts' in url: body = [sf]
            elif 'rest/v1/markets' in url: body = [market]
            elif 'rest/v1/rpc/' in url: body = {} if 'stats' in url else []
            if 'vnd.pgrst.object' in a:
                body = body[0] if isinstance(body, list) and body else (None if isinstance(body, list) else body)
            await route.fulfill(status=200, content_type='application/json', body=json.dumps(body))
        await ctx.route(f'https://{REF}.supabase.co/**', handle)

        pg = await ctx.new_page(); t0 = time.monotonic(); errs = []; log = []
        pg.on('pageerror', lambda e: errs.append(str(e)))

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
        async def typein(label, text, delay=70):
            loc = pg.get_by_label(label, exact=True)
            await click(loc, .2); await loc.fill(''); await loc.type(text, delay=delay); await wait(.25)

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

        await pg.goto('http://localhost:4173/#/owner/storefront'); await pg.wait_for_timeout(1800)
        async with seg('intro', '<div class="brand">Treasure Route · Storefront Owner walkthrough</div><h1>Adding your items<br>to inventory</h1>'
                       '<p>Tag your booth items so they ring up at the Market\'s counter and every sale is credited to you.</p>'):
            pass
        await pg.evaluate('() => trFull("")'); await wait(.6)

        async with seg('open'):
            await click_text('Items & Deals'); await wait(.5)
            await click_text('Tagged items')
        async with seg('code'):
            await point(pg.get_by_text('RR', exact=True).first, .2)
        async with seg('name'):
            await typein('Item', 'Cast iron skillet, Griswold No. 8')
            await typein('Price ($)', '85', 160)
        async with seg('cat'):
            await point(pg.get_by_label('Quantity', exact=True), .6)
            await typein('Category', 'Kitchen', 90)
            await typein('Description (optional)', 'Smooth bottom, sits flat, no cracks', 45)
        async with seg('tax'):
            await point(pg.get_by_label('Charge sales tax'), 1.8)
            await point(pg.get_by_label('Consignment item'), .4)
        async with seg('add'):
            await click(pg.get_by_role('button', name='Add item', exact=True)); await wait(.6)
            await point(pg.get_by_text(re.compile(r'Added RR-')).first, .2)
        async with seg('more'):
            for t, pr, c in (('Wooden butter churn', '140', 'Farmhouse'), ('Mason jar lot (6)', '24', 'Kitchen')):
                await typein('Item', t, 35); await typein('Price ($)', pr, 60); await typein('Category', c, 40)
                await click(pg.get_by_role('button', name='Add item', exact=True), .15); await wait(.5)
        async with seg('edit'):
            row = pg.locator('tr', has_text='Cast iron skillet')
            await click(row.get_by_role('button', name='Edit')); await wait(.4)
            await typein('Price ($)', '79', 200)
            await click(pg.get_by_role('button', name='Save item', exact=True)); await wait(.6)
        async with seg('tick'):
            for t in ('Mason jar lot', 'Wooden butter churn', 'Cast iron skillet'):
                await click(pg.locator('tr', has_text=t).get_by_role('checkbox'), .15)
            await click(pg.get_by_role('button', name=re.compile(r'^Print \d+ tags?$')), .3)
            await wait(1.0)
        async with seg('print'):
            await pg.evaluate('() => scrollTo(0,0)')
            loc = pg.get_by_label('Tags per item', exact=True)
            await click(loc, .2); await pg.keyboard.press('Control+A'); await pg.keyboard.type('2', delay=200); await wait(.3)
            await point(pg.get_by_role('button', name='Print', exact=True), .5)
        async with seg('attach'):
            await point(pg.locator('.price-tag').first, .3)
            await move(700, 600, 40)
        await pg.evaluate('() => trCap("","")')
        async with seg('outro', '<div class="brand">Quick recap</div><h1>Tag it before it hits the floor</h1>'
                       '<table><tr><td><b>1</b></td><td>Items &amp; Deals → Tagged items</td></tr>'
                       '<tr><td><b>2</b></td><td>Name, price, quantity, category → Add item</td></tr>'
                       '<tr><td><b>3</b></td><td>Change a price with Edit, then reprint the tag</td></tr>'
                       '<tr><td><b>4</b></td><td>Tick items → Print tags → attach where the clerk can scan</td></tr></table>'):
            pass
        await wait(1.2)
        print('errors', errs)
        print('items', [(i['sku'], i['title'], i['price_cents']) for i in ITEMS[7:]])
        json.dump(log, open('/home/claude/video/inv/timeline.json', 'w'))
        vid = pg.video
        await ctx.close(); await b.close()
        shutil.move(await vid.path(), '/home/claude/video/inv/walkthrough.webm'); print('ok', log)

asyncio.run(main())

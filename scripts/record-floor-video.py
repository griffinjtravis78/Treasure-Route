"""Record the Module 2A floor plan walkthrough against the local build with a stateful mocked Supabase.
On-screen commentary, a visible cursor and the text of the browser's prompt boxes are drawn into the page."""
import asyncio, json, time, re, uuid, shutil, glob, os
from urllib.parse import urlparse, parse_qs
from playwright.async_api import async_playwright

REF = 'jbfpogvqrdllawzwwvjo'; M = 'b0000000-0000-4000-8000-000000000001'
OWNER = {'id': 'a0000000-0000-4000-8000-000000000002', 'email': 'market@treasureroute.demo'}
market = {'id': M, 'name': 'Route 66 Relics Market', 'city': 'Joplin', 'state': 'MO', 'status': 'approved', 'owner_id': OWNER['id'],
          'subscription_status': 'active', 'allow_vendor_sales': True, 'photo_url': None, 'lat': 37, 'lng': -94}
ACCESS = [{'market_id': M, 'name': market['name'], 'city': 'Joplin', 'status': 'approved', 'role': 'owner', 'title': None,
           'modules': {'floor_plan': 'manage', 'vendor_mgmt': 'manage', 'games': 'manage'}}]
DB = {'vm_floors': [], 'vm_spaces': [], 'vm_floor_features': []}
DEFAULTS = {'vm_floors': {'public': False}, 'vm_spaces': {'kind': 'booth', 'status': 'available', 'monthly_rate_cents': 0},
            'vm_floor_features': {}}

OUT = '/home/claude/video/raw'
W, H = 1280, 900

INIT = r"""
(() => {
  let css2; const css = `
  #tr-cap{position:fixed;left:0;right:0;top:0;min-height:112px;box-sizing:border-box;z-index:99999;display:flex;flex-direction:column;justify-content:center;
    background:#0D403C;color:#fff;padding:14px 36px;font:500 24px/1.3 Inter,system-ui,sans-serif;
    box-shadow:0 4px 18px rgba(0,0,0,.2);transition:opacity .35s;opacity:0;pointer-events:none}
  #tr-cap .k{display:block;font:700 16px/1 Inter,system-ui,sans-serif;letter-spacing:.08em;text-transform:uppercase;color:#F2C14E;margin-bottom:7px}
  #tr-cur{position:fixed;width:26px;height:26px;margin:-13px 0 0 -13px;border-radius:50%;background:rgba(232,87,63,.35);border:2px solid #E8573F;
    z-index:100000;pointer-events:none;transition:transform .12s;left:-50px;top:-50px}
  #tr-cur.down{transform:scale(.7);background:rgba(232,87,63,.7)}
  #tr-full{position:fixed;inset:0;z-index:99998;background:#0F4F4B;color:#fff;display:flex;flex-direction:column;justify-content:center;padding:0 80px;
    font-family:Inter,system-ui,sans-serif;transition:opacity .5s;opacity:0;pointer-events:none}
  #tr-full h1{font-size:60px;margin:0 0 16px;line-height:1.1;color:#fff !important} #tr-full p{font-size:28px;margin:6px 0;color:#DDEFEC}
  #tr-full .brand{color:#F2C14E;font-weight:700;letter-spacing:.06em;text-transform:uppercase;font-size:20px;margin-bottom:22px}
  #tr-full table{border-collapse:collapse;margin-top:18px;font-size:27px} #tr-full td{padding:10px 26px 10px 0;border-bottom:1px solid rgba(255,255,255,.2)}
  #tr-prompt{position:fixed;top:190px;left:50%;transform:translateX(-50%);z-index:99999;background:#fff;color:#1F2A30;border-radius:12px;
    box-shadow:0 12px 40px rgba(0,0,0,.3);padding:20px 24px;width:520px;font:19px/1.4 Inter,system-ui,sans-serif;opacity:0;transition:opacity .25s;pointer-events:none}
  #tr-prompt .v{margin-top:10px;border:2px solid #0F5E5A;border-radius:8px;padding:9px 12px;font-size:21px;min-height:26px}
  #tr-prompt .b{margin-top:14px;text-align:right}#tr-prompt .b span{background:#0F5E5A;color:#fff;border-radius:8px;padding:7px 18px;font-weight:600}`;
  css2 = '.topbar,.footer{display:none!important} body{padding-top:120px!important} #root{zoom:.8}';
  const add = () => {
    if (document.getElementById('tr-cap')) return;
    const s = document.createElement('style'); s.textContent = css + css2; document.head.appendChild(s);
    for (const id of ['tr-cap', 'tr-cur', 'tr-full', 'tr-prompt']) { const d = document.createElement('div'); d.id = id; document.body.appendChild(d); }
    const c = document.getElementById('tr-cur');
    addEventListener('mousemove', e => { c.style.left = e.clientX + 'px'; c.style.top = e.clientY + 'px' }, true);
    addEventListener('mousedown', () => c.classList.add('down'), true);
    addEventListener('mouseup', () => c.classList.remove('down'), true);
  };
  if (document.readyState === 'loading') addEventListener('DOMContentLoaded', add); else add();
  window.trCap = (k, t) => { add(); const e = document.getElementById('tr-cap'); if (!t) { e.style.opacity = 0; return }
    e.innerHTML = (k ? `<span class="k">${k}</span>` : '') + `<div>${t}</div>`; e.style.opacity = 1 };
  window.trFull = (html) => { add(); const e = document.getElementById('tr-full'); const c = document.getElementById('tr-cur'); if (!html) { e.style.opacity = 0; c.style.display = ''; return } c.style.display = 'none'; e.innerHTML = html; e.style.opacity = 1 };
  window.trPrompt = (q, v) => { add(); const e = document.getElementById('tr-prompt'); if (!q) { e.style.opacity = 0; return }
    e.innerHTML = `<div>${q}</div><div class="v">${v}</div><div class="b"><span>OK</span></div>`; e.style.opacity = 1 };
})();
"""


def match_filters(row, qs):
    for k, vals in qs.items():
        if k in ('select', 'order', 'limit', 'offset', 'columns', 'on_conflict'):
            continue
        v = vals[0]
        if v.startswith('eq.'):
            want = v[3:]
            got = row.get(k)
            if str(got).lower() != want.lower() and str(got) != want:
                return False
        elif v.startswith('is.'):
            if row.get(k) is not None and v[3:] == 'null':
                return False
    return True


async def main():
    os.makedirs(OUT, exist_ok=True)
    for f in glob.glob(OUT + '/*'):
        os.remove(f)
    sess = {'access_token': 'x', 'refresh_token': 'y', 'token_type': 'bearer', 'expires_in': 3600, 'expires_at': int(time.time()) + 3600,
            'user': {**OWNER, 'aud': 'authenticated', 'role': 'authenticated', 'app_metadata': {}, 'user_metadata': {}}}
    async with async_playwright() as p:
        b = await p.chromium.launch()
        ctx = await b.new_context(viewport={'width': W, 'height': H}, record_video_dir=OUT, record_video_size={'width': W, 'height': H}, device_scale_factor=1)
        await ctx.add_init_script(f"localStorage.setItem('sb-{REF}-auth-token', {json.dumps(json.dumps(sess))});")
        await ctx.add_init_script(INIT)

        async def handle(route):
            req = route.request; url = req.url; a = req.headers.get('accept', ''); body = []
            u = urlparse(url); qs = parse_qs(u.query)
            m = re.search(r'/rest/v1/(vm_floors|vm_spaces|vm_floor_features)', url)
            if '/auth/v1/user' in url: body = sess['user']
            elif 'rpc/my_market_access' in url: body = ACCESS
            elif 'rpc/my_features' in url: body = ['floor_plan', 'vendor_mgmt']
            elif 'rpc/my_roles' in url: body = ['market_owner']
            elif 'rpc/market_module_on' in url: body = True
            elif 'rpc/floor_occupancy' in url: body = []
            elif m:
                t = m.group(1)
                if req.method == 'GET':
                    body = [r for r in DB[t] if match_filters(r, qs)]
                elif req.method == 'POST':
                    rows = json.loads(req.post_data or '{}'); rows = rows if isinstance(rows, list) else [rows]
                    out = []
                    for r in rows:
                        r = {**DEFAULTS[t], **r, 'id': str(uuid.uuid4())}; DB[t].append(r); out.append(r)
                    body = out
                elif req.method == 'PATCH':
                    patch = json.loads(req.post_data or '{}'); out = []
                    for r in DB[t]:
                        if match_filters(r, qs): r.update(patch); out.append(r)
                    body = out
                elif req.method == 'DELETE':
                    DB[t] = [r for r in DB[t] if not match_filters(r, qs)]; body = []
            elif 'rest/v1/markets' in url: body = [market]
            elif 'rest/v1/rpc/' in url: body = {} if 'stats' in url else []
            if 'vnd.pgrst.object' in a:
                body = body[0] if isinstance(body, list) and body else (None if isinstance(body, list) else body)
            await route.fulfill(status=200, content_type='application/json', body=json.dumps(body))
        await ctx.route(f'https://{REF}.supabase.co/**', handle)

        pg = await ctx.new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        answers = []
        pg.on('dialog', lambda d: asyncio.ensure_future(d.accept(answers.pop(0) if answers else '')))
        mouse = {'x': W / 2, 'y': H / 2}

        async def wait(s): await pg.wait_for_timeout(int(s * 1000))
        async def cap(k, t, hold=0): await pg.evaluate('([k,t]) => trCap(k,t)', [k, t]); await wait(hold)
        async def full(html, hold=0): await pg.evaluate('h => trFull(h)', html); await wait(hold)
        async def move(x, y, steps=22):
            await pg.mouse.move(x, y, steps=steps); mouse.update(x=x, y=y)
        async def click_loc(loc, pause=.35):
            await loc.scroll_into_view_if_needed(); bb = await loc.bounding_box()
            await move(bb['x'] + bb['width'] / 2, bb['y'] + bb['height'] / 2); await wait(pause)
            await pg.mouse.down(); await wait(.08); await pg.mouse.up(); await wait(.5)
        async def click_text(t, role='button'):
            for loc in (pg.get_by_role(role, name=t, exact=True), pg.get_by_role('tab', name=t, exact=True), pg.get_by_text(t, exact=True)):
                if await loc.count():
                    return await click_loc(loc.first)
            raise RuntimeError('not found: ' + t)
        async def prompts(pairs):
            # show what the owner types into each browser prompt, then answer it
            for q, v in pairs:
                await pg.evaluate('([q]) => trPrompt(q, "")', [q]); await wait(.5)
                for i in range(1, len(v) + 1):
                    await pg.evaluate('([q,v]) => trPrompt(q,v)', [q, v[:i]]); await wait(.07)
                await wait(.9); await pg.evaluate('() => trPrompt()'); await wait(.25)
                answers.append(v)
        async def svg_box():
            return await pg.locator('svg.floor-svg').bounding_box()
        def ft(bb, fx, fy, fw=100, fd=60):
            return bb['x'] + fx / fw * bb['width'], bb['y'] + fy / fd * bb['height']
        async def drag_rect(cur_center, target_center):
            bb = await svg_box()
            sx, sy = ft(bb, *cur_center); tx, ty = ft(bb, *target_center)
            await move(sx, sy); await wait(.3); await pg.mouse.down(); await wait(.15)
            await pg.mouse.move(tx, ty, steps=35); mouse.update(x=tx, y=ty); await wait(.15); await pg.mouse.up(); await wait(.6)
        async def last(t):
            return DB[t][-1]
        async def drag_last(t, tx, ty):
            r = await last(t)
            await drag_rect((r['x'] + r['w'] / 2, r['y'] + r['h'] / 2), (tx + r['w'] / 2, ty + r['h'] / 2))
        async def set_rate(v):
            inp = pg.get_by_label('Rate ($/mo)')
            await click_loc(inp); await inp.fill(''); await inp.type(v, delay=110); await wait(.4)
            await click_text('Save'); await wait(.6)

        # ---------- recording ----------
        await pg.goto('http://localhost:4173/#/owner/market'); await pg.wait_for_timeout(1800)
        await full('<div class="brand">Treasure Route · Module 2A walkthrough</div><h1>Setting up your floor plan<br>with booth tiers</h1>'
                   '<p>Draw your floor, mark the entrance, then price every booth by where it sits.</p>', 5.5)
        await full(''); await wait(.8)

        await cap('Step 1 of 7', 'Open your Market dashboard, choose <b>Vendors &amp; Booths</b>, then the <b>Floor plan</b> tab.', 1.2)
        await click_text('Vendors & Booths'); await wait(.8)
        await click_text('Floor plan'); await wait(1.6)

        await cap('Step 2 of 7', 'Click <b>Add your first floor</b>. Give it a name, then its width (left to right) and depth (front to back) in feet.', 1.5)
        await prompts([('Floor name (e.g. Main floor, Upstairs, Outdoor lot)', 'Main floor'), ('Width in feet (left to right)', '100'), ('Depth in feet (front to back)', '60')])
        await click_text('Add your first floor'); await wait(1.4)
        await cap('Step 2 of 7', 'Your floor is drawn to scale. Each grid square is 10 feet. In this example, the <b>bottom edge is the front</b> of the building.', 4.5)

        await cap('Step 3 of 7', 'Add the <b>entrance</b> first from <b>+ Fixture</b>. Every booth tier is measured from the front door.', 1.2)
        sel = pg.get_by_label('Add a fixture')
        await click_loc(sel, .3); await sel.select_option('entrance'); await wait(1.0)
        await cap('Step 3 of 7', 'Drag the entrance into place along the front wall.', .6)
        await drag_last('vm_floor_features', 46, 54); await wait(.8)
        await cap('Step 3 of 7', 'Add the <b>main aisle</b> running back from the door, and your checkout <b>counter</b>.', .6)
        await click_loc(sel, .3); await sel.select_option('aisle'); await wait(.8)
        await drag_last('vm_floor_features', 48, 22); await wait(.5)
        await click_loc(sel, .3); await sel.select_option('counter'); await wait(.8)
        await drag_last('vm_floor_features', 62, 48); await wait(1.2)

        await cap('Step 4 of 7 · Tier 1: Prime', 'Click <b>+ Space</b> and name the booth. Drag it into the first 25 feet inside the door, the busiest part of your floor.', 1.2)
        await prompts([('Space number or name (e.g. B-12)', 'B-01')])
        await click_text('+ Space'); await wait(1.0)
        await drag_last('vm_spaces', 34, 46); await wait(.6)
        await cap('Step 4 of 7 · Tier 1: Prime', 'Set the rate with the Tier 1 premium: 10 × 10 ft at <b>$2.75 per sq ft = $275 a month</b>. Then click <b>Save</b>.', .8)
        await set_rate('275'); await wait(.8)
        await cap('Step 4 of 7 · Tier 1: Prime', '<b>Copy to the right</b> adds the next booth with the same size and rate.', .8)
        await click_text('Copy to the right'); await wait(1.0)
        await drag_last('vm_spaces', 24, 46); await wait(1.0)

        await cap('Step 5 of 7 · Tier 2: Standard', 'Mid-floor walkways with steady traffic get your base rate: <b>$2.25 per sq ft = $225 a month</b>.', 1.0)
        await prompts([('Space number or name (e.g. B-12)', 'B-10')])
        await click_text('+ Space'); await wait(1.0)
        await drag_last('vm_spaces', 34, 26); await wait(.5)
        await set_rate('225'); await wait(.4)
        await click_text('Copy to the right'); await wait(1.0)
        await drag_last('vm_spaces', 54, 26); await wait(1.0)

        await cap('Step 6 of 7 · Tier 3: Value / Destination', 'Back corners get the entry rate: <b>$1.90 per sq ft = $190 a month</b>. Good for new vendors and furniture dealers.', 1.0)
        await prompts([('Space number or name (e.g. B-12)', 'B-20')])
        await click_text('+ Space'); await wait(1.0)
        await drag_last('vm_spaces', 4, 4); await wait(.5)
        await set_rate('190'); await wait(.4)
        await click_text('Copy to the right'); await wait(1.0)
        await drag_last('vm_spaces', 86, 4); await wait(1.0)
        await pg.locator('svg.floor-svg').dispatch_event('pointerdown'); await wait(.6)
        await cap('Step 6 of 7', 'Click any booth to check its size, rate and status. Rent invoices and agreements use each booth\'s rate.', 1.2)
        r = DB['vm_spaces'][0]
        bb = await svg_box(); x, y = ft(bb, r['x'] + 5, r['y'] + 5)
        await move(x, y); await wait(.3); await pg.mouse.down(); await pg.mouse.up(); await wait(3.0)

        await cap('Step 7 of 7', 'Turn on <b>Show shoppers a booth map</b> so treasure hunters can find every booth on your Market page.', 1.0)
        await click_loc(pg.get_by_label('Show shoppers a booth map')); await wait(3.2)

        await cap('', ''); await wait(.4)
        await full('<div class="brand">Your booth tiers</div><h1>Price by location, not one flat rate</h1>'
                   '<table><tr><td><b>Tier 1 · Prime</b></td><td>First 25 ft inside the door</td><td>$2.75 / sq ft</td><td><b>$275</b> / mo</td></tr>'
                   '<tr><td><b>Tier 2 · Standard</b></td><td>Mid-floor walkways</td><td>$2.25 / sq ft</td><td><b>$225</b> / mo</td></tr>'
                   '<tr><td><b>Tier 3 · Value</b></td><td>Back corners, alcoves</td><td>$1.90 / sq ft</td><td><b>$190</b> / mo</td></tr></table>'
                   '<p style="margin-top:22px">Prices are examples for 10 × 10 ft booths. Use your own base rate.</p>', 7.0)

        print('errors', errs)
        print('db', {k: len(v) for k, v in DB.items()}, [(s['label'], s['monthly_rate_cents'], s['x'], s['y']) for s in DB['vm_spaces']])
        vid = pg.video
        await ctx.close(); await b.close()
        path = await vid.path()
        shutil.move(path, '/home/claude/video/walkthrough.webm'); print('video', '/home/claude/video/walkthrough.webm')

asyncio.run(main())

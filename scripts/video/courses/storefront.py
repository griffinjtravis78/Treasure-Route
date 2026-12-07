"""Storefront owners: your Storefront in 15 minutes."""
import re, time
from courses.common import M, SF, V, CODE, VENDOR_USER, NOW, seed_market, owner_rpc, esign_rpc, by_vendor, STANDARD

USER = VENDOR_USER
START = '/owner/storefront'
FEATURES = ['inventory', 'vendor_mgmt', 'checkout']
ROLES = ['storefront_owner']
ACCESS = []

SEGMENTS = [
    ('intro', None, None,
     "This walkthrough shows booth vendors how to get the most from their Treasure Route Storefront: signing your rental agreement, your profile, posting items, offers, and following your sales."),
    ('today', 'Today', 'Open <b>My Storefront</b>. <b>Today</b> lists what needs you: here, a rental agreement to sign.',
     "Open My Storefront. The Today screen lists what needs your attention. Here, the Market has sent a rental agreement to sign."),
    ('sign', 'Sign your agreement', 'Read the whole agreement. If something is wrong, ask the Market to send a corrected version before you sign.',
     "Read the whole agreement. If anything is wrong, like the rent or your booth, ask the Market to send a corrected version before you sign."),
    ('signed', 'Sign your agreement', 'Tick that you agree to sign electronically, type your <b>full legal name</b>, and tap <b>Sign agreement</b>.',
     "When it's right, tick that you agree to sign electronically, type your full legal name, and tap Sign agreement. The Market countersigns, and you can print a copy any time."),
    ('profile', 'Profile', 'In <b>My booth → Profile</b>, write a short description and pick your <b>categories</b> so shoppers find you on the map.',
     "In My booth, then Profile, write a short description of what you sell and tick your categories, so shoppers searching the map can find you."),
    ('items', 'Post items', 'Under <b>Items &amp; Deals → Items</b>, post your best finds. Pick the item\'s <b>tag</b> and the title and price fill in.',
     "Under Items and Deals, Items, post your best finds. If it's one of your tagged items, pick its tag and the title and price fill in for you."),
    ('linked', 'Post items', 'Linked items show their tag, and come <b>off your Storefront automatically</b> when they sell at the counter.',
     "Items linked to a tag show the tag number, and they come off your Storefront automatically the moment they sell at the counter."),
    ('offers', 'Offers', 'Under <b>Sales &amp; discounts</b>, publish a sale. Shoppers see it on your page and on the map.',
     "Under Sales and discounts, publish a sale, like twenty percent off this weekend. Shoppers see it on your page and on the Market map."),
    ('mysales', 'Your sales', '<b>My sales</b> lists every tagged item sold at the counter, with what is waiting for the next settlement.',
     "My sales lists every tagged item that sells at the counter, as it happens, with what you sold today and what's waiting for the next settlement."),
    ('money', 'Your account', 'In <b>Money → Rent &amp; agreement</b>, see your balance, sales waiting to settle, and your signed agreement.',
     "In Money, Rent and agreement, you see your balance, your sales waiting to settle, where you'll stand after settling, and your signed agreement."),
    ('outro', None, None,
     "Sign your agreement, keep your profile and items fresh, run an offer now and then, and check My sales to see what's working."),
]


def seed(s):
    seed_market(s, with_sales=True)
    keep = V['RR']
    for t in ('vm_agreements', 'vm_ledger', 'vm_documents'):
        s.t[t] = [r for r in s.rows(t) if r['vendor_id'] == keep]
    a = s.rows('vm_agreements')[0]
    body = STANDARD.replace('{{vendor_name}}', 'Dana Ruiz').replace('{{vendor_business}}', 'Rusty Rooster Vintage').replace('{{space}}', '12')
    s.add('vm_agreement_docs', agreement_id=a['id'], market_id=M, vendor_id=keep, version=1, title='Booth Rental Agreement', body=body, body_sha256='x' * 64,
          status='sent', sent_at=NOW(), vendor_signer_name=None, vendor_signed_at=None, owner_signer_name=None, owner_signed_at=None, voided_at=None, void_reason=None)
    s.add('products', storefront_id=SF, title='Enamel washbasin, white with red rim', description='Great planter or display piece', price=38, photo_url=None, item_id=None)
    for st in s.rows('storefronts'):
        if st['id'] == SF: st['booth_number'] = '12'


def rpc():
    r = owner_rpc(); r.update(esign_rpc())
    r['my_vendor_records'] = lambda p, s: [{'id': V['RR'], 'market_id': M, 'vendor_code': CODE['RR'], 'markdown_mode': 'market', 'audits_on': False, 'pricing_on': False, 'facilities_on': False}]
    r['vm_pending_sales'] = lambda p, s: [x for x in by_vendor(s) if x['vendor_id'] == V['RR']]
    r['my_sales'] = lambda p, s: [{'sold_at': sa['sold_at'], 'sale_number': sa['sale_number'], 'sku': l['description'].split(' ')[0], 'description': l['description'].split(' ', 1)[1],
                                   'qty': 1, 'line_cents': l['line_cents'], 'settled': False}
                                  for l in s.rows('vm_sale_lines') if l['vendor_id'] == V['RR'] for sa in s.rows('vm_sales') if sa['id'] == l['sale_id']]
    r['storefront_stats'] = lambda p, s: {'reviews': 6, 'avg_stars': 4.8, 'scans': 41, 'followers': 23, 'signups': 9, 'coupons_issued': 4, 'coupons_redeemed': 2}
    return r


async def scene(r):
    pg = r.pg
    space = lambda n: pg.get_by_role('navigation', name='Workspaces').get_by_role('button', name=n)
    async with r.seg('intro', '<div class="brand">Treasure Route · Storefront owner walkthrough</div><h1>Your Storefront<br>in 15 minutes</h1>'
                     '<p>Sign your agreement, post items, run offers and follow your sales.</p>'):
        pass
    await r.clear()
    async with r.seg('today'):
        await r.point(pg.get_by_role('heading', name='To do'), .5)
        await r.point(pg.get_by_text(re.compile('sent you a rental agreement')), .8)
        await r.click(pg.get_by_role('button', name='Review and sign')); await r.wait(.8)
    async with r.seg('sign'):
        doc = pg.locator('.agreement-doc').first
        await r.scroll_to(doc, 180)
        for _ in range(4):
            await doc.evaluate('e => e.scrollBy({top: 260, behavior: "smooth"})'); await r.wait(1.1)
    async with r.seg('signed'):
        form = pg.locator('form', has_text='Ready to sign')
        await r.scroll_to(form.get_by_label(re.compile('I have read this agreement')), 420)
        await r.click(form.get_by_label(re.compile('I have read this agreement')))
        await r.type(form.get_by_label('Your full legal name'), 'Dana M. Ruiz', 70)
        await r.click(form.get_by_role('button', name='Sign agreement')); await r.wait(.8)
        await r.point(pg.get_by_text(re.compile('Waiting for .* to countersign')), .6)
    async with r.seg('profile'):
        await r.top()
        await r.click(space('My booth')); await r.wait(.5)
        await r.type(pg.get_by_label('Description'), 'Farmhouse finds, primitives, galvanized and hand-painted signs. New stock every Thursday.', 30)
        await r.click(pg.get_by_label('Farmhouse')); await r.click(pg.get_by_label('Signs'))
        await r.click(pg.get_by_role('button', name='Save', exact=True))
    async with r.seg('items'):
        await r.top()
        await r.click(space('Items & Deals')); await r.wait(.6)
        sel = pg.get_by_label(re.compile('Is this one of your tagged items'))
        await r.pick(sel, label=f"{CODE['RR']}-0042 · Barn lantern, Dietz No. 2 · $55")
        await r.point(pg.get_by_label('Title'), .4)
        await r.type(pg.get_by_label('Description'), 'Red globe, works with lamp oil. Booth 12.', 40)
        await r.click(pg.get_by_role('button', name='Post item')); await r.wait(.6)
    async with r.seg('linked'):
        await r.scroll_to(pg.locator('tr', has_text='Barn lantern'), 300)
        await r.point(pg.locator('tr', has_text='Barn lantern').get_by_text(re.compile('^Tag ')), 1.0)
    async with r.seg('offers'):
        await r.top()
        await r.click_text('Sales & discounts'); await r.wait(.5)
        await r.type(pg.get_by_label('Percent off'), '20', 120)
        await r.type(pg.get_by_label('Headline'), 'Weekend sale: 20% off all signs', 45)
        await r.click(pg.get_by_role('button', name='Publish offer')); await r.wait(.5)
    async with r.seg('mysales'):
        await r.click_text('My sales'); await r.wait(.8)
        await r.point(pg.get_by_text('Waiting for settlement'), .8)
        await r.point(pg.locator('tr', has_text='Cast iron skillet'), .8)
    async with r.seg('money'):
        await r.top()
        await r.click(space('Money')); await r.wait(.3)
        await r.click_text('Rent & agreement'); await r.wait(.8)
        await r.point(pg.get_by_text('Sales since last settlement'), .8)
        await r.point(pg.get_by_text(re.compile('^After settling')), .6)
        await r.scroll_to(pg.get_by_role('heading', name='Signed agreements'), 260)
        await r.point(pg.get_by_role('link', name='View or print'), .5)
    await r.clear()
    async with r.seg('outro', '<div class="brand">Quick recap</div><h1>Make your booth easy to find</h1>'
                     '<table><tr><td><b>1</b></td><td>Today → review and sign your rental agreement</td></tr>'
                     '<tr><td><b>2</b></td><td>Profile → description and categories</td></tr>'
                     '<tr><td><b>3</b></td><td>Items → post your best finds, linked to their tags</td></tr>'
                     '<tr><td><b>4</b></td><td>My sales and Rent &amp; agreement → follow your money</td></tr></table>'):
        pass

"""Clerks: ringing up a sale, start to finish."""
import re, time
from courses.common import M, CLERK, V, NOW, seed_market, owner_rpc, MARKET

USER = CLERK
START = '/checkout'
FEATURES = ['checkout', 'inventory', 'rewards']
ROLES = []
ACCESS = [{'market_id': M, 'name': MARKET['name'], 'city': 'Joplin', 'status': 'approved', 'role': 'staff', 'title': 'Register clerk', 'modules': {'checkout': 'edit', 'rewards': 'edit'}}]

SEGMENTS = [
    ('intro', None, None,
     "This walkthrough shows a clerk ringing up a sale from start to finish: scanning tags, adding an item with no tag, using rewards, taking cash or card, and printing a receipt."),
    ('open', 'Start', 'Open <b>Checkout</b>. On a register, sign in with your PIN first; the page works the same either way.',
     "Open Checkout. On a register tablet, sign in with your PIN first. The checkout page works the same either way."),
    ('scan', 'Scan tags', 'Scan the tag\'s barcode, or type the tag number like <b>12-1-0041</b> and press <b>Add</b>. The item, vendor and price come from the tag.',
     "Scan the barcode on the item's tag, or type the tag number and press Add. The item, the vendor and the price all come from the tag, so every sale is credited to the right booth."),
    ('markdown', 'Scan tags', 'Items on a <b>markdown</b> show the percent off, and the discount is filled in for you.',
     "If the vendor has the item on a markdown, the cart shows the percent off and fills in the discount for you."),
    ('notag', 'No tag?', 'Item with no tag? Under <b>Item without a tag</b>, pick the <b>vendor</b>, describe it, enter the price, and click <b>Add to cart</b>.',
     "If an item has no tag, use Item without a tag. Pick the vendor whose booth it came from, describe it, enter the price, and click Add to cart. Always pick the vendor, or the sale can't be credited to them."),
    ('discount', 'Discounts', 'A discount the vendor or manager approved goes in the line\'s <b>Discount</b> box, in dollars.',
     "If the vendor or a manager approved a discount, type it in that line's discount box, in dollars."),
    ('rewards', 'Rewards', 'Rewards member? Type their <b>phone number</b> and click <b>Find</b>. When a reward is ready, tick <b>Use reward</b>.',
     "Ask if the customer is a rewards member. Type their phone number and click Find. When they have a reward ready, tick Use reward. It comes off what they owe, and the vendors are still paid in full."),
    ('cash', 'Take payment', 'Choose <b>Cash</b> and type what they handed you. Treasure Route shows the <b>change</b> to give back.',
     "Now take payment. Choose Cash, and type the amount the customer handed you. Treasure Route shows the change to give back."),
    ('complete', 'Take payment', 'Click <b>Complete sale</b>. The tagged items are marked <b>sold</b> and each vendor\'s share is recorded. Print the receipt, then <b>New sale</b>.',
     "Click Complete sale. The tagged items are marked sold, and each vendor's share is recorded for settlement. Print the receipt if they want one, then click New sale."),
    ('card', 'Card sales', 'For a card, choose <b>Card</b>, run it on your card reader, and complete the sale only after the reader approves it.',
     "For a card payment, choose Card, run the card on your card reader, and complete the sale only after the reader says approved."),
    ('problem', 'When something is wrong', 'A tag that is <b>already sold</b>, on hold or not found will not ring up. Set the item aside and call a manager.',
     "If a tag is already sold, on hold, or not found, it won't ring up. Set the item aside and call a manager. Never ring it as a no-tag item to get around the message."),
    ('void', 'When something is wrong', 'Made a mistake after the sale? Clerks cannot void. Note the sale number under <b>Your recent sales</b> and ask a manager.',
     "Made a mistake after completing a sale? Clerks can't void sales. Note the sale number under Your recent sales, and ask a manager to void it."),
    ('outro', None, None,
     "That's the whole sale. Scan every tag, pick the vendor for anything without one, and complete card sales only after the reader approves."),
]

ITEM_MD = {'8-1-0047': 20}


def seed(s):
    seed_market(s, with_sales=False)
    s.add('vm_items', market_id=M, vendor_id=V['TC'], sku='7-1-0052', title='Lionel train set, 1950s', description=None, category='Toys', price_cents=19500, quantity=1,
          consignment=False, taxable=True, status='sold', created_at=NOW(), sold_at=NOW())


def pos_checkout(p, s):
    items = {i['id']: i for i in s.rows('vm_items')}
    lines = []; sub = taxable = 0
    for l in p['p_lines']:
        if l.get('item_id'):
            it = items[l['item_id']]; unit = it['price_cents']; vid = it['vendor_id']; desc = f"{it['sku']} {it['title']}"; tx = it['taxable']
            it['status'] = 'sold'; it['sold_at'] = NOW(); it['quantity'] = 0
        else:
            unit = l['unit_cents']; vid = l.get('vendor_id'); desc = l['description']; tx = l.get('taxable', True)
        line = max(unit * l.get('qty', 1) - l.get('discount_cents', 0), 0); sub += line; taxable += line if tx else 0
        lines.append({'vendor_id': vid, 'description': desc, 'qty': l.get('qty', 1), 'unit_cents': unit, 'discount_cents': l.get('discount_cents', 0), 'line_cents': line})
    tax = round(taxable * .086); total = sub + tax; pay = p['p_pay']; tenders = []; left = total
    if pay.get('use_reward'): tenders.append({'kind': 'reward', 'cents': 1000}); left -= 1000
    tenders.append({'kind': pay['method'], 'cents': left})
    change = (pay['tendered_cents'] - left) if pay['method'] == 'cash' else None
    n = len(s.rows('vm_sales')) + 21
    sale = s.add('vm_sales', market_id=M, sale_number=time.strftime('%y%m%d') + f'-{n:04d}', sold_at=NOW(), clerk_id=CLERK['id'], subtotal_cents=sub, tax_cents=tax,
                 total_cents=total, method=pay['method'], status='completed', tenders=tenders)
    for l in lines: s.add('vm_sale_lines', sale_id=sale['id'], market_id=M, settlement_id=None, taxable=True, item_id=None, **l)
    mem = {'name': 'Linda Harper', 'points': 210 - (200 if pay.get('use_reward') else 0) + total // 1000} if p.get('p_member_phone') else None
    return {'id': sale['id'], 'sale_number': sale['sale_number'], 'subtotal_cents': sub, 'tax_cents': tax, 'total_cents': total, 'change_cents': change,
            'tenders': tenders, 'points_earned': total // 1000 if mem else 0, 'member': mem}


def rpc():
    r = owner_rpc()
    r.update({
        'item_price_now': lambda p, s: {'pct_off': ITEM_MD.get(next((i['sku'] for i in s.rows('vm_items') if i['id'] == p['p_item_id']), ''), 0)},
        'loyalty_lookup': lambda p, s: {'id': 'm1', 'name': 'Linda Harper', 'points': 210, 'reward_points': 200, 'reward_cents': 1000, 'reward_ready': True},
        'pos_checkout': pos_checkout,
    })
    return r


async def scene(r):
    pg = r.pg
    async with r.seg('intro', '<div class="brand">Treasure Route · Clerk walkthrough</div><h1>Ringing up a sale,<br>start to finish</h1>'
                     '<p>Scan tags, ring items without a tag, use rewards, take payment and print the receipt.</p>'):
        pass
    await r.clear()
    scan = pg.get_by_label('Scan or type a tag number')
    async def add_tag(t):
        await r.type(scan, t, 110); await r.click(pg.get_by_role('button', name='Add', exact=True), .15); await r.wait(.7)
    async with r.seg('open'):
        await r.point(pg.get_by_role('heading', name='Checkout'), .6)
        await r.point(scan, .4)
    async with r.seg('scan'):
        await add_tag('12-1-0041'); await add_tag('7-1-0044')
        await r.point(pg.locator('tr', has_text='Tonka'), .3)
    async with r.seg('markdown'):
        await add_tag('8-1-0047')
        await r.point(pg.locator('tr', has_text='markdown'), .6)
    async with r.seg('notag'):
        form = pg.locator('form', has_text='Item without a tag')
        await r.scroll_to(form, 300)
        await r.pick(form.get_by_label('Vendor'), label="3-1 · Granny's Linen Closet")
        await r.type(form.get_by_label('Description'), 'Crocheted doily set', 55)
        await r.type(form.get_by_label('Price ($)'), '12', 150)
        await r.click(form.get_by_role('button', name='Add to cart'))
    async with r.seg('discount'):
        row = pg.locator('tr', has_text='Tonka')
        await r.scroll_to(row, 300)
        await r.type(row.locator('input[type=number]').nth(1), '5', 200)
    async with r.seg('rewards'):
        await r.top()
        await r.type(pg.get_by_label('Rewards phone number'), '417-555-0188', 70)
        await r.click(pg.get_by_role('button', name='Find', exact=True)); await r.wait(.5)
        await r.click(pg.get_by_label(re.compile('Use .* reward')))
    async with r.seg('cash'):
        await r.click(pg.get_by_role('button', name='Cash', exact=True))
        await r.type(pg.get_by_label('Cash given ($)'), '220', 160)
        await r.point(pg.get_by_text('Change', exact=True), .5)
    async with r.seg('complete'):
        await r.click(pg.get_by_role('button', name=re.compile('^Complete sale'))); await r.wait(1.2)
        await r.point(pg.get_by_text('Change', exact=True), 1.2)
        await r.point(pg.locator('.receipt table'), 1.5)
        await r.point(pg.get_by_role('button', name='Print receipt'), 1.0)
        await r.point(pg.get_by_role('button', name='New sale'), .5)
    async with r.seg('card'):
        await r.click(pg.get_by_role('button', name='New sale')); await r.wait(.5)
        await add_tag('15-1-0049')
        await r.click(pg.get_by_role('button', name='Card', exact=True))
        await r.point(pg.get_by_text(re.compile('Run the card on your card reader')), 1.6)
        await r.click(pg.get_by_role('button', name=re.compile('^Complete sale'))); await r.wait(1.0)
        await r.click(pg.get_by_role('button', name='New sale')); await r.wait(.4)
    async with r.seg('problem'):
        await add_tag('7-1-0052')
        await r.point(pg.get_by_text(re.compile('already sold')), .8)
    async with r.seg('void'):
        await r.point(pg.get_by_text('Your recent sales'), .8)
        await r.point(pg.locator('li', has_text='card').first, .8)
    await r.clear()
    async with r.seg('outro', '<div class="brand">Quick recap</div><h1>Every sale, every time</h1>'
                     '<table><tr><td><b>1</b></td><td>Scan or type every tag, then Add</td></tr>'
                     '<tr><td><b>2</b></td><td>No tag? Item without a tag, and always pick the vendor</td></tr>'
                     '<tr><td><b>3</b></td><td>Rewards: phone number → Find → Use reward</td></tr>'
                     '<tr><td><b>4</b></td><td>Cash: type what they gave you. Card: complete only after approval</td></tr>'
                     '<tr><td><b>5</b></td><td>Wrong sale? Note the number and ask a manager to void it</td></tr></table>'):
        pass

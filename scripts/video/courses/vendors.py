"""Owners: setting up vendors, spaces, rental agreements with e-signing, and rent."""
import re
from courses.common import M, OWNER, OWNER_ACCESS, seed_market, owner_rpc, esign_rpc, vendor_sign

USER = OWNER
START = '/owner/market'
FEATURES = ['checkout', 'inventory', 'vendor_mgmt']
ROLES = ['market_owner']
ACCESS = OWNER_ACCESS

SEGMENTS = [
    ('intro', None, None,
     "This walkthrough shows how to set up a new vendor: adding them, renting them a space, preparing their rental agreement, signing it online, and keeping their rent on the books."),
    ('vendors', 'Vendors', 'Open <b>Vendor management → Vendors</b>. Each vendor shows their status, balance, sales waiting to settle, and documents.',
     "Open Vendor management, then Vendors. Each vendor shows their status, their balance, sales waiting to settle, and the documents you have on file."),
    ('add', 'Vendors', 'Under <b>Add a vendor</b>, enter their name and contact, and link <b>their Treasure Route Storefront</b> so they can see their records and sign online.',
     "To add a vendor, fill in their name, business and contact details. Link their Treasure Route Storefront. That's what lets them see their own rent and sign their agreement online."),
    ('waitlist', 'Vendors', 'People waiting for a space go on the <b>Waitlist</b>, oldest first, so you know who to call when a booth opens.',
     "People waiting for a space go on the Waitlist, oldest first, so you know who to call when a booth opens up."),
    ('space', 'Spaces', 'Under <b>Spaces</b>, every booth, case and shelf has a size and monthly rate. Open spaces are ready to rent.',
     "Under Spaces, every booth, case and shelf has a size and a monthly rate. Open spaces are ready to rent."),
    ('agreement', 'Rental agreement', 'In <b>Agreements</b>, fill in <b>New rental agreement</b>: vendor, space, start date, rent, due day, deposit, commission and late fee.',
     "Now open Agreements and fill in a new rental agreement: the vendor, the space, the start date, rent, the day it's due, the deposit, your commission, and the late fee."),
    ('template', 'Agreement document', 'Build your agreement once under <b>Agreement templates</b>. Start from the standard agreement and insert <b>fill-in fields</b> like rent and booth.',
     "Build your agreement document once, under Agreement templates. Start from the standard agreement, make it yours, and insert fill-in fields like rent and booth. They fill in for each vendor automatically."),
    ('prepare', 'Agreement document', 'In <b>Signatures</b>, click <b>Prepare &amp; send</b>. Every field is filled in from the agreement. Check the preview, then <b>Send for signature</b>.',
     "In the Signatures table, click Prepare and send. Every field is filled in from that vendor's agreement. Check the preview, change anything for this vendor if you need to, then click Send for signature."),
    ('locked', 'E-signing', 'The text is <b>locked</b> once sent. The vendor gets a notice to review and sign from their Storefront dashboard.',
     "Once it's sent, the text is locked. The vendor gets a notice and signs from their own Storefront dashboard."),
    ('countersign', 'E-signing', 'When they sign, click <b>Countersign</b>, tick that you agree to sign electronically, type your full legal name, and sign.',
     "When the vendor has signed, you'll see Countersign. Click it, read it over, tick that you agree to sign electronically, type your full legal name, and countersign."),
    ('copy', 'E-signing', 'The signed copy shows both signatures and a record of who signed, when, and the document fingerprint. <b>Print or save as PDF</b>.',
     "The signed copy shows both signatures, plus a record of who signed and when, and a fingerprint of the exact text. Print it or save it as a PDF any time."),
    ('rent', 'Rent', 'In <b>Rent &amp; ledger</b>, click <b>Post rent for this month</b>, then record each payment with the check number when it comes in.',
     "In Rent and ledger, click Post rent for this month. It adds one charge per active agreement and never charges a month twice. Then record each payment as it comes in."),
    ('docs', 'Documents', 'The signed agreement is filed under <b>Documents</b> with the vendor\'s permits and insurance, with alerts before anything expires.',
     "The signed agreement is filed under Documents, next to the vendor's sales tax permit and insurance, with alerts before anything expires."),
    ('outro', None, None,
     "Add the vendor, rent them a space, send the agreement for signature, countersign, and post rent every month. Everything about each vendor stays in one place."),
]


def seed(s):
    seed_market(s, with_sales=True)
    s.add('storefronts', id='c0000000-0000-4000-8000-000000000140', market_id=M, owner_id='a0000000-0000-4000-8000-000000000033', name="Carla's Kitchenalia",
          booth_number='14', description=None, status='active', subscription_status='active', founding=False, qr_code='q')


def rpc():
    r = owner_rpc(); r.update(esign_rpc())
    r['after_insert:vm_agreements'] = lambda row, s: row.setdefault('status', 'active')
    return r


async def scene(r):
    pg = r.pg
    space = lambda n: pg.get_by_role('navigation', name='Workspaces').get_by_role('button', name=n)
    async with r.seg('intro', '<div class="brand">Treasure Route · Market owner walkthrough</div><h1>Vendors, agreements<br>and rent</h1>'
                     '<p>Add a vendor, rent a space, sign the agreement online, and keep rent on the books.</p>'):
        pass
    await r.clear()
    async with r.seg('vendors'):
        await r.click(space('Vendor management')); await r.wait(.6)
        await r.point(pg.get_by_role('columnheader', name='Sales to settle'), .8)
        await r.point(pg.get_by_role('columnheader', name='Documents'), .5)
    async with r.seg('add'):
        form = pg.locator('form', has_text='Add a vendor or applicant')
        await r.scroll_to(form, 160)
        await r.type(form.get_by_label('Name', exact=True), 'Carla Nguyen', 55)
        await r.type(form.get_by_label('Business name'), "Carla's Kitchenalia", 45)
        await r.type(form.get_by_label('Email'), 'carla@example.com', 40)
        await r.type(form.get_by_label('What they sell'), 'vintage kitchenware, Pyrex', 40)
        await r.pick(form.get_by_label('Their Treasure Route Storefront'), label="Carla's Kitchenalia (Booth 14)")
        await r.click(form.get_by_role('button', name='Add vendor'))
    async with r.seg('waitlist'):
        await r.top()
        await r.click(pg.get_by_role('button', name=re.compile(r'^Waitlist'))); await r.wait(.4)
        await r.point(pg.locator('tr', has_text='Shirley Pratt'), .8)
    async with r.seg('space'):
        await r.click_text('Spaces'); await r.wait(.5)
        await r.point(pg.locator('tr', has_text='B-14'), .6)
        await r.point(pg.get_by_text('Monthly rent roll'), .4)
    async with r.seg('agreement'):
        await r.click_text('Agreements'); await r.wait(.6)
        form = pg.locator('form', has_text='New rental agreement')
        await r.scroll_to(form, 140)
        await r.pick(form.get_by_label('Vendor'), label='Carla Nguyen')
        await r.pick(form.get_by_label('Space'), label='B-14 ($110/mo)')
        await r.type(form.get_by_label('Deposit ($)'), '110', 120)
        await r.type(form.get_by_label('Commission on sales (%)'), '10', 120)
        await r.type(form.get_by_label('Late fee ($)'), '15', 120)
        await r.click(form.get_by_role('button', name='Add agreement')); await r.wait(.4)
    async with r.seg('template'):
        await r.top()
        tpl = pg.get_by_role('heading', name='Agreement templates')
        await r.scroll_to(tpl, 160)
        await r.click(pg.get_by_role('button', name='Start from the standard template')); await r.wait(.5)
        await r.point(pg.get_by_role('button', name='Monthly rent', exact=True), .6)
        await r.point(pg.get_by_label('Template text'), .6)
        await r.click(pg.get_by_role('button', name='Save template'))
    async with r.seg('prepare'):
        await r.top()
        row = pg.locator('tr', has_text='Carla Nguyen').first
        await r.click(row.get_by_role('button', name='Prepare & send')); await r.wait(.6)
        await r.scroll_to(pg.locator('.agreement-doc').first, 200)
        await r.point(pg.locator('.agreement-doc strong', has_text='$110').first, .8)
        await r.scroll_to(pg.get_by_role('button', name='Send for signature'), 420)
        await r.click(pg.get_by_role('button', name='Send for signature')); await r.wait(.8)
    async with r.seg('locked'):
        await r.top()
        await r.point(pg.locator('tr', has_text='Carla Nguyen').first.get_by_text('Waiting for vendor'), 1.0)
    doc = next(d for d in r.store.rows('vm_agreement_docs') if d['status'] == 'sent')
    vendor_sign(r.store, doc['id'], 'Carla M. Nguyen')
    await r.click_text('Spaces'); await r.wait(.2); await r.click_text('Agreements'); await r.wait(.6)
    async with r.seg('countersign'):
        row = pg.locator('tr', has_text='Carla Nguyen').first
        await r.click(row.get_by_role('button', name='Countersign')); await r.wait(.5)
        cs = pg.locator('form', has_text='I agree to sign this agreement electronically')
        await r.scroll_to(cs.get_by_label(re.compile('I agree to sign')), 420)
        await r.click(cs.get_by_label(re.compile('I agree to sign')))
        await r.type(cs.get_by_label('Your full legal name'), 'Pat Donnelly', 70)
        await r.click(cs.get_by_role('button', name='Countersign')); await r.wait(.6)
    async with r.seg('copy'):
        await r.top()
        await r.click(pg.locator('tr', has_text='Carla Nguyen').first.get_by_role('link', name='View')); await r.wait(1.0)
        await r.scroll_to(pg.get_by_role('heading', name='Signatures'), 200)
        await r.point(pg.locator('.signature').first, .8)
        await r.point(pg.get_by_text('Signature record'), .6)
        await r.point(pg.get_by_role('button', name='Print or save as PDF'), .5)
    await pg.go_back(); await r.wait(1.2)
    async with r.seg('rent'):
        await r.click(space('Vendor management')); await r.wait(.3)
        await r.click_text('Rent & ledger'); await r.wait(.5)
        await r.click(pg.get_by_role('button', name='Post rent for this month')); await r.wait(.6)
        form = pg.locator('form', has_text='Record a payment or charge')
        await r.scroll_to(form, 200)
        await r.pick(form.get_by_label('Vendor'), label='Carla Nguyen')
        await r.type(form.get_by_label('Amount ($)'), '110', 120)
        await r.type(form.get_by_label('Memo'), 'Check #1187', 60)
        await r.click(form.get_by_role('button', name='Save', exact=True))
    async with r.seg('docs'):
        await r.top()
        await r.click_text('Documents'); await r.wait(.6)
        await r.point(pg.locator('tr', has_text='Signed agreement').first, .8)
        await r.point(pg.locator('tr', has_text='Sales tax permit').first, .6)
    await r.clear()
    async with r.seg('outro', '<div class="brand">Quick recap</div><h1>One place for every vendor</h1>'
                     '<table><tr><td><b>1</b></td><td>Vendors → add them and link their Storefront</td></tr>'
                     '<tr><td><b>2</b></td><td>Agreements → new rental agreement for their space</td></tr>'
                     '<tr><td><b>3</b></td><td>Prepare &amp; send → they sign → you countersign</td></tr>'
                     '<tr><td><b>4</b></td><td>Rent &amp; ledger → post rent monthly, record payments</td></tr></table>'):
        pass

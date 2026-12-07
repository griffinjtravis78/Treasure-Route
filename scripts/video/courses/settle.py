"""Owners: vendor settlements and month-end."""
import re
from courses.common import OWNER, OWNER_ACCESS, seed_market, owner_rpc

USER = OWNER
START = '/owner/market'
FEATURES = ['checkout', 'inventory', 'vendor_mgmt']
ROLES = ['market_owner']
ACCESS = OWNER_ACCESS

SEGMENTS = [
    ('intro', None, None,
     "This walkthrough shows how vendor sales turn into money owed to each vendor: seeing what's waiting, running a settlement, paying vendors, and closing out the month."),
    ('pending', 'See what is waiting', 'Open <b>Vendor management → Rent &amp; ledger</b>. <b>Vendor sales to settle</b> is every vendor\'s share of sales not yet settled.',
     "Open Vendor management, then Rent and ledger. The Vendor sales to settle card shows every vendor's share of sales that haven't been settled yet."),
    ('balances', 'See what is waiting', 'In <b>Balances</b>, each vendor shows their sales since the last settlement, your commission, and where they will stand <b>after settling</b>.',
     "In the Balances table, each vendor shows their sales since the last settlement, your commission, and where their account will stand after you settle."),
    ('open', 'Run a settlement', 'To settle, open <b>Sales &amp; Inventory → Vendor settlements</b>.',
     "To settle, open Sales and Inventory, then Vendor settlements."),
    ('range', 'Run a settlement', 'Pick the period, weekly or monthly. <b>Through</b> stops at yesterday, so today\'s sales wait until the day is closed.',
     "Pick the period you settle on, weekly or monthly. The Through date stops at yesterday, so today's sales wait until the day is closed."),
    ('preview', 'Run a settlement', 'Check each line: items sold, sales, your <b>commission</b>, and the <b>vendor\'s share</b>. Commission comes from each vendor\'s agreement.',
     "Check each line: the items sold, the sales total, your commission, and the vendor's share. The commission rate comes from each vendor's rental agreement."),
    ('first', 'Run a settlement', 'Fix mistakes <b>first</b>: void any wrong sale in <b>Sales</b> before you settle. Settled sales can no longer be voided.',
     "Fix mistakes first. Void any wrong sale in the Sales tab before you settle, because settled sales can no longer be voided."),
    ('settle', 'Run a settlement', 'Click <b>Settle</b> and confirm. Each vendor\'s share is credited to their account, where it nets against rent.',
     "Click Settle and confirm. Each vendor's share is credited to their account, where it nets against the rent they owe."),
    ('history', 'Run a settlement', '<b>Past settlements</b> keeps a record of every period: sales, the commission you kept, and what was credited.',
     "Past settlements keeps a record of every period: total sales, the commission you kept, and what was credited to vendors."),
    ('after', 'Pay your vendors', 'Back in <b>Rent &amp; ledger</b>, vendors whose sales beat their rent now show <b>You owe them</b>.',
     "Back in Rent and ledger, any vendor whose sales were more than their rent now shows You owe them."),
    ('payout', 'Pay your vendors', 'Click <b>Record payout</b>, add the check number or transfer in the memo, and click <b>Save</b> when you pay them.',
     "When you pay them, click Record payout. The amount is filled in. Add the check number or transfer in the memo, and click Save."),
    ('monthend', 'Month-end checklist', 'Month-end: settle the last period, record payouts, <b>Post rent</b> for the new month, and <b>Download CSV</b> for your books.',
     "At month-end: settle the last period, record your payouts, post rent for the new month, and download the ledger for your bookkeeper or accounting software."),
    ('outro', None, None,
     "Settle on a regular schedule, fix mistakes before you settle, and record every payout so your vendors' accounts always match what you paid."),
]


def seed(s): seed_market(s, with_sales=True)
def rpc(): return owner_rpc()


async def scene(r):
    pg = r.pg
    async with r.seg('intro', '<div class="brand">Treasure Route · Market owner walkthrough</div><h1>Vendor settlements<br>and month-end</h1>'
                     '<p>Turn vendor sales into credits, pay your vendors, and close out the month.</p>'):
        pass
    await r.clear()
    space = lambda n: pg.get_by_role('navigation', name='Workspaces').get_by_role('button', name=n)
    async with r.seg('pending'):
        await r.click(space('Vendor management')); await r.wait(.4)
        await r.click_text('Rent & ledger'); await r.wait(.6)
        await r.point(pg.get_by_text('Vendor sales to settle'), .8)
    async with r.seg('balances'):
        await r.scroll_to(pg.get_by_role('heading', name='Balances'), 200)
        await r.point(pg.get_by_role('columnheader', name='Sales since last settlement'), .8)
        await r.point(pg.locator('tr', has_text='Hank Ortiz').get_by_text(re.compile('to them')), .8)
        await r.point(pg.locator('tr', has_text='Hank Ortiz').get_by_text(re.compile('You owe them|They owe|Even')), .5)
    async with r.seg('open'):
        await r.top()
        await r.click(space('Sales & Inventory')); await r.wait(.4)
        await r.click_text('Vendor settlements'); await r.wait(.6)
    async with r.seg('range'):
        await r.point(pg.get_by_label('From'), .8)
        await r.point(pg.get_by_label('Through'), 1.2)
    async with r.seg('preview'):
        await r.point(pg.locator('tr', has_text='Dana Ruiz'), .6)
        await r.point(pg.get_by_role('columnheader', name='Commission'), .8)
        await r.point(pg.get_by_role('columnheader', name="Vendor's share"), .8)
        await r.point(pg.locator('tr', has_text='Total'), .5)
    async with r.seg('first'):
        await r.point(pg.get_by_role('tab', name='Sales'), 1.5)
    async with r.seg('settle'):
        await r.click(pg.get_by_role('button', name=re.compile(r'^Settle \d'))); await r.wait(1.0)
        await r.point(pg.get_by_text(re.compile('Settled \\d+ vendors')), .5)
    async with r.seg('history'):
        await r.scroll_to(pg.get_by_role('heading', name='Past settlements'), 220)
        await r.point(pg.locator('tr', has_text='Credited to vendors'), .8)
    async with r.seg('after'):
        await r.top()
        await r.click(space('Vendor management')); await r.wait(.4)
        await r.click_text('Rent & ledger'); await r.wait(.6)
        await r.scroll_to(pg.get_by_role('heading', name='Balances'), 200)
        await r.point(pg.locator('tr', has_text='Hank Ortiz').get_by_text(re.compile('You owe them')), .8)
    async with r.seg('payout'):
        await r.click(pg.locator('tr', has_text='Hank Ortiz').get_by_role('button', name='Record payout'))
        form = pg.locator('form', has_text='Record a payment or charge')
        await r.scroll_to(form, 220)
        await r.point(form.get_by_label('Amount ($)'), .4)
        await r.type(form.get_by_label('Memo'), 'Check #2207', 70)
        await r.click(form.get_by_role('button', name='Save', exact=True)); await r.wait(.5)
    async with r.seg('monthend'):
        await r.top()
        await r.point(pg.get_by_role('button', name='Post rent for this month'), 1.2)
        await r.scroll_to(pg.get_by_role('heading', name='Ledger'), 200)
        await r.point(pg.get_by_text('Sales (your share)').first, .8)
        await r.point(pg.get_by_role('button', name='Download CSV'), .8)
    await r.clear()
    async with r.seg('outro', '<div class="brand">Quick recap</div><h1>Settle, pay, close</h1>'
                     '<table><tr><td><b>1</b></td><td>Rent &amp; ledger shows each vendor\'s sales waiting to settle</td></tr>'
                     '<tr><td><b>2</b></td><td>Void wrong sales first, then Vendor settlements → Settle</td></tr>'
                     '<tr><td><b>3</b></td><td>Record payout with the check number when you pay a vendor</td></tr>'
                     '<tr><td><b>4</b></td><td>Month-end: Post rent and download the ledger for your books</td></tr></table>'):
        pass

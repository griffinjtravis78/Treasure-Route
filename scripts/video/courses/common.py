"""Demo Market shared by the walkthrough videos: Route 66 Relics Market in Joplin, its vendors, spaces, agreements, ledger and sales."""
import re, time, uuid

M = 'b0000000-0000-4000-8000-000000000001'
OWNER = {'id': 'a0000000-0000-4000-8000-000000000002', 'email': 'market@treasureroute.demo'}
VENDOR_USER = {'id': 'a0000000-0000-4000-8000-000000000003', 'email': 'vendor@treasureroute.demo'}
CLERK = {'id': 'a0000000-0000-4000-8000-000000000009', 'email': 'cody@treasureroute.demo'}
SF = 'c0000000-0000-4000-8000-000000000001'
TODAY = time.strftime('%Y-%m-%d')
MONTH = TODAY[:7]
NOW = lambda: time.strftime('%Y-%m-%dT%H:%M:%S.000Z', time.gmtime())
CODE = {'RR': '12-1', 'TC': '7-1', 'GL': '3-1', 'MR': '2-1', 'BJ': '8-1', 'SB': '15-1', 'HOUSE': 'HOUSE'}
V = {code: f'd0000000-0000-4000-8000-0000000000{n:02d}' for n, code in enumerate(['RR', 'TC', 'GL', 'MR', 'BJ', 'SB', 'HOUSE'], start=12)}
MARKET = {'id': M, 'name': 'Route 66 Relics Market', 'city': 'Joplin', 'state': 'MO', 'street': '1802 S Main St', 'zip': '64804', 'status': 'approved',
          'owner_id': OWNER['id'], 'subscription_status': 'active', 'allow_vendor_sales': True, 'photo_url': 'x', 'lat': 37.07, 'lng': -94.51, 'plan': 'pro'}
VENDORS = [  # code, name, business, booth, commission, rent
    ('RR', 'Dana Ruiz', 'Rusty Rooster Vintage', '12', 10, 145),
    ('TC', 'Marty Cole', 'Tin Can Toys', '7', 10, 125),
    ('GL', 'Gloria Lane', "Granny's Linen Closet", '3', 10, 95),
    ('MR', 'Hank Ortiz', 'Mother Road Militaria', '2', 12, 180),
    ('BJ', 'Bev Jensen', 'Blue Jar Pottery & Glass', '8', 10, 110),
    ('SB', 'Rob Sanders', 'Spinning Back Records', '15', 10, 120),
]


def days_ago(n, hour=15): return time.strftime(f'%Y-%m-%dT{hour:02d}:%M:00.000Z', time.gmtime(time.time() - n * 86400))
def date_ago(n): return time.strftime('%Y-%m-%d', time.gmtime(time.time() - n * 86400))


def seed_market(s, with_sales=True):
    s.rows('markets').append(dict(MARKET))
    s.add('categories', id=1, name='Antiques'); s.add('categories', id=2, name='Farmhouse'); s.add('categories', id=3, name='Toys')
    s.add('categories', id=4, name='Kitchen'); s.add('categories', id=5, name='Signs'); s.add('categories', id=6, name='Textiles')
    s.add('vm_settings', market_id=M, sales_tax_pct=8.6, default_commission_pct=10, receipt_note='Thanks for shopping local! Returns within 7 days with receipt.', loyalty_on=True)
    for n, (code, name, biz, booth, pct, rent) in enumerate(VENDORS):
        sfid = SF if code == 'RR' else f'c0000000-0000-4000-8000-0000000001{n:02d}'
        s.add('storefronts', id=sfid, market_id=M, owner_id=VENDOR_USER['id'] if code == 'RR' else None, name=biz, booth_number=booth,
              description='Farmhouse, primitives and signs' if code == 'RR' else None, status='active', subscription_status='active', founding=True, qr_code='q')
        s.add('vm_vendors', id=V[code], market_id=M, name=name, business_name=biz, email=f'{code.lower()}@example.com', phone='417-555-01' + f'{n:02d}',
              storefront_id=sfid, status='active', categories=None, waitlist_since=None, notes=None, vendor_code=code, next_item_no=40, markdown_mode='market',
              is_house=False, commission_pct=None)
        s.rows('vm_vendors')[-1]['vendor_code'] = CODE[code]
        sp = s.add('vm_spaces', market_id=M, label=booth, kind='booth', size='10x10' if rent < 150 else '10x15', monthly_rate_cents=rent * 100, status='available', notes=None)
        ag = s.add('vm_agreements', market_id=M, vendor_id=V[code], space_id=sp['id'], start_on='2026-03-01', end_on=None, rent_cents=rent * 100, billing_day=1,
                   deposit_cents=rent * 100, commission_pct=pct, late_fee_cents=1500, status='active', terms='30 days notice to leave. Keep the booth stocked and tidy.')
        s.add('vm_ledger', market_id=M, vendor_id=V[code], agreement_id=ag['id'], entry_on=MONTH + '-01', kind='rent', amount_cents=rent * 100, method=None, period=MONTH, memo=f'Rent {MONTH}', created_at=days_ago(6))
        if code in ('RR', 'GL', 'BJ', 'SB'):
            s.add('vm_ledger', market_id=M, vendor_id=V[code], agreement_id=None, entry_on=date_ago(4), kind='payment', amount_cents=rent * 100, method='check', period=None, memo='check', created_at=days_ago(4))
        s.add('vm_documents', market_id=M, vendor_id=V[code], kind='sales_tax_permit', reference=f'MO-{40112 + n}', expires_on='2027-06-30', notes=None)
    s.add('vm_vendors', id=V['HOUSE'], market_id=M, name='Route 66 Relics (house)', business_name=None, email=None, phone=None, storefront_id=None, status='active',
          categories=None, waitlist_since=None, notes=None, vendor_code='HOUSE', next_item_no=1, markdown_mode='none', is_house=True, commission_pct=None)
    s.add('vm_vendors', market_id=M, name='Shirley Pratt', business_name='Pratt Primitives', email='shirley@example.com', phone=None, storefront_id=None, status='waitlist',
          categories='primitives, crocks', waitlist_since=date_ago(40), notes=None, vendor_code=None, next_item_no=1, markdown_mode='market', is_house=False, commission_pct=None)
    s.add('vm_spaces', market_id=M, label='14', kind='booth', size='10x10', monthly_rate_cents=11000, status='available', notes='Near the front windows')
    items = [('RR', 'Galvanized milk can, 10 gal', 6500, 'Farmhouse'), ('RR', 'Barn lantern, Dietz No. 2', 5500, 'Lighting'), ('RR', 'Enamel coffee pot, blue speckle', 2800, 'Kitchen'),
             ('TC', 'Tonka dump truck, 1960s', 8500, 'Toys'), ('TC', 'Matchbox carrying case with cars', 4000, 'Toys'), ('GL', 'Hand-embroidered tablecloth', 3600, 'Textiles'),
             ('BJ', 'Fire-King jadeite mug set (4)', 4800, 'Kitchen'), ('MR', 'WWII canteen with cover', 7500, 'Militaria'), ('SB', 'Patsy Cline LP, 1957', 2200, 'Records')]
    for n, (code, title, cents, cat) in enumerate(items):
        s.add('vm_items', market_id=M, vendor_id=V[code], sku=f'{CODE[code]}-{n + 41:04d}', title=title, description=None, category=cat, price_cents=cents, quantity=1,
              consignment=False, taxable=True, status='available', created_at=days_ago(20 - n), sold_at=None)
    if with_sales:
        sales = [(3, [('RR', '12-1-0031 Cast iron skillet', 8500), ('GL', '3-1-0019 Quilt, double wedding ring', 12000)]),
                 (2, [('TC', '7-1-0024 Hot Wheels redline lot', 6500), ('MR', '2-1-0011 Route 66 shield sign', 21000)]),
                 (2, [('BJ', '8-1-0008 Depression glass bowl', 2400), ('SB', '15-1-0030 Johnny Cash LP', 3200), ('RR', '12-1-0033 Wire egg basket', 3200)]),
                 (1, [('MR', '2-1-0014 Army field jacket', 6800), ('GL', '3-1-0022 Feed sack apron', 1800)]),
                 (1, [('TC', '7-1-0006 Matchbox carrying case with cars', 4000), ('SB', '15-1-0031 Elvis 45 lot', 2600)])]
        for k, (ago, lines) in enumerate(sales):
            sub = sum(c for _, _, c in lines); tax = round(sub * .086)
            sale = s.add('vm_sales', market_id=M, sale_number=f'{date_ago(ago)[2:].replace("-", "")}-{k + 11:04d}', sold_at=days_ago(ago, 15 + k), clerk_id=CLERK['id'],
                         subtotal_cents=sub, tax_cents=tax, total_cents=sub + tax, method=['cash', 'card', 'card', 'cash', 'card'][k], tendered_cents=None, change_cents=None,
                         status='completed', voided_at=None, void_reason=None, note=None, tenders=None)
            for code, desc, c in lines:
                s.add('vm_sale_lines', sale_id=sale['id'], market_id=M, item_id=None, vendor_id=V[code], description=desc, qty=1, unit_cents=c, discount_cents=0,
                      line_cents=c, taxable=True, settlement_id=None)


# ---------- settlement math, as the database does it ----------
def _pct(s, vid):
    a = next((a for a in s.rows('vm_agreements') if a['vendor_id'] == vid and a['status'] == 'active'), None)
    return float(a['commission_pct']) if a else 10.0


def _open_lines(s, frm=None, to=None):
    sales = {x['id']: x for x in s.rows('vm_sales') if x['status'] == 'completed'}
    out = []
    for l in s.rows('vm_sale_lines'):
        sa = sales.get(l['sale_id'])
        if not sa or l['settlement_id'] or not l['vendor_id'] or l['vendor_id'] == V['HOUSE']: continue
        d = sa['sold_at'][:10]
        if frm and (d < frm or d > to): continue
        out.append((l, sa))
    return out


def by_vendor(s, frm=None, to=None):
    agg = {}
    for l, sa in _open_lines(s, frm, to):
        a = agg.setdefault(l['vendor_id'], {'vendor_id': l['vendor_id'], 'lines': 0, 'gross_cents': 0, 'last_sale': sa['sold_at']})
        a['lines'] += 1; a['gross_cents'] += l['line_cents']; a['last_sale'] = max(a['last_sale'], sa['sold_at'])
    vend = {v['id']: v for v in s.rows('vm_vendors')}
    rows = []
    for vid, a in agg.items():
        p = _pct(s, vid); com = round(a['gross_cents'] * p / 100)
        rows.append({**a, 'name': vend[vid]['name'], 'vendor_code': vend[vid]['vendor_code'], 'commission_pct': p, 'commission_cents': com, 'net_cents': a['gross_cents'] - com})
    return sorted(rows, key=lambda r: r['name'])


def settle(s, p):
    rows = by_vendor(s, p['p_from'], p['p_to'])
    st = s.add('vm_settlements', market_id=M, period_from=p['p_from'], period_to=p['p_to'], vendor_count=len(rows), gross_cents=sum(r['gross_cents'] for r in rows),
               commission_cents=sum(r['commission_cents'] for r in rows), net_cents=sum(r['net_cents'] for r in rows))
    for l, _ in _open_lines(s, p['p_from'], p['p_to']): l['settlement_id'] = st['id']
    for r in rows:
        s.add('vm_ledger', market_id=M, vendor_id=r['vendor_id'], agreement_id=None, entry_on=TODAY, kind='sales_credit', amount_cents=r['net_cents'], method=None,
              period=None, memo=f"Sales {p['p_from']} to {p['p_to']} ({r['lines']} items)", settlement_id=st['id'], created_at=NOW())
    return {'vendors': len(rows), 'net_cents': st['net_cents']}


def owner_rpc():
    return {
        'vm_pending_sales': lambda p, s: by_vendor(s),
        'vm_settlement_preview': lambda p, s: by_vendor(s, p['p_from'], p['p_to']),
        'vm_settle': lambda p, s: settle(s, p),
        'vm_post_rent': lambda p, s: 0,
        'market_stats': lambda p, s: {},
        'pos_vendor_list': lambda p, s: [{'id': v['id'], 'name': v['business_name'] or v['name'], 'vendor_code': v['vendor_code']} for v in s.rows('vm_vendors') if v['vendor_code'] and v['status'] == 'active'],
    }


OWNER_ACCESS = [{'market_id': M, 'name': MARKET['name'], 'city': 'Joplin', 'status': 'approved', 'role': 'owner', 'title': None,
                 'modules': {k: 'manage' for k in ('checkout', 'inventory', 'vendor_mgmt', 'rewards', 'holds')}}]


# ---------- agreements and e-signing, as the database does it ----------
import hashlib


def agreement_send(p, s):
    a = next(x for x in s.rows('vm_agreements') if x['id'] == p['p_agreement_id'])
    for d in s.rows('vm_agreement_docs'):
        if d['agreement_id'] == a['id'] and d['status'] in ('sent', 'vendor_signed'): d['status'] = 'void'
    n = max([d['version'] for d in s.rows('vm_agreement_docs') if d['agreement_id'] == a['id']] or [0]) + 1
    d = s.add('vm_agreement_docs', agreement_id=a['id'], market_id=a['market_id'], vendor_id=a['vendor_id'], version=n, title=p['p_title'], body=p['p_body'],
              body_sha256=hashlib.sha256(p['p_body'].encode()).hexdigest(), status='sent', sent_at=NOW(), vendor_signer_name=None, vendor_signed_at=None,
              owner_signer_name=None, owner_signed_at=None, voided_at=None, void_reason=None, vendor_ip=None, vendor_device=None, owner_ip=None, owner_device=None)
    return {'id': d['id'], 'version': n, 'vendor_notified': True}


def vendor_sign(s, doc_id, name):
    d = next(x for x in s.rows('vm_agreement_docs') if x['id'] == doc_id)
    d.update(status='vendor_signed', vendor_signer_name=name, vendor_signed_at=NOW(), vendor_ip='68.103.44.12', vendor_device='Mozilla/5.0 (iPhone) Safari')


def countersign(p, s):
    d = next(x for x in s.rows('vm_agreement_docs') if x['id'] == p['p_doc_id'])
    d.update(status='signed', owner_signer_name=p['p_name'], owner_signed_at=NOW(), owner_ip='24.217.80.3', owner_device=p.get('p_device', '')[:80])
    s.add('vm_documents', market_id=d['market_id'], vendor_id=d['vendor_id'], kind='agreement', reference=f"Version {d['version']}, signed today", expires_on=None,
          notes='Signed electronically in Treasure Route')
    return None


def post_rent(p, s):
    n = 0
    for a in s.rows('vm_agreements'):
        if a['status'] != 'active': continue
        if any(e['agreement_id'] == a['id'] and e['kind'] == 'rent' and e.get('period') == p['p_period'] for e in s.rows('vm_ledger')): continue
        s.add('vm_ledger', market_id=a['market_id'], vendor_id=a['vendor_id'], agreement_id=a['id'], entry_on=f"{p['p_period']}-{a['billing_day']:02d}", kind='rent',
              amount_cents=a['rent_cents'], method=None, period=p['p_period'], memo=f"Rent {p['p_period']}"); n += 1
    return n


def assign_code(p, s):
    v = next(x for x in s.rows('vm_vendors') if x['id'] == p['p_vendor_id'])
    base = re.sub('[^A-Za-z0-9]', '', p['p_booth']).upper(); k = 1
    while any(x.get('vendor_code') == f'{base}-{k}' and x['id'] != v['id'] for x in s.rows('vm_vendors')): k += 1
    v['vendor_code'] = f'{base}-{k}'; return v['vendor_code']


def esign_rpc():
    return {'vm_assign_booth_code': assign_code,'agreement_send': agreement_send, 'agreement_countersign': countersign, 'vm_post_rent': post_rent,
            'agreement_sign_vendor': lambda p, s: vendor_sign(s, p['p_doc_id'], p['p_name']), 'agreement_void': lambda p, s: None}


_src = open('/home/claude/treasure-route/src/lib/agreementText.ts').read()
_tpl = _src.split('export const STANDARD_TEMPLATE = `')[1].split('`')[0]
STANDARD = _tpl
for k, v in {'market_name': 'Route 66 Relics Market', 'market_address': '1802 S Main St, Joplin, MO 64804', 'start_date': 'March 1, 2026', 'end_date': 'month to month',
             'rent': '$145.00', 'due_day': '1st', 'deposit': '$145.00', 'commission': '10%', 'late_fee': '$15.00', 'terms': '30 days notice to leave. Keep the booth stocked and tidy.',
             'today': 'December 7, 2026'}.items():
    STANDARD = STANDARD.replace('{{' + k + '}}', v)

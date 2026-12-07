"""Generate supabase/migrations/0057_route66_sample_data.sql: sample vendors, booths, floor plan, agreements,
rent ledger, inventory, sales, holds, gift cards, rewards members, gate prices and sales, team, shifts,
time punches, work orders, inspections and electric meters for the Route 66 Relics demo Market.
The migration only runs if Route 66 Relics has no vendors yet."""
import random
from datetime import date, datetime, timedelta
from pathlib import Path

random.seed(66)
M = 'b0000000-0000-4000-8000-000000000001'
TAX = 0.086

def q(s):
    return "null" if s is None else "'" + str(s).replace("'", "''") + "'"

def ts(d, hh=10, mm=0):
    return q(f"{d.isoformat()} {hh:02d}:{mm:02d}:00-06")

# ---------- vendors: (code, name, business, storefront id suffix, booth, rent, categories, status, commission)
V = [
    ('RR', 'Dale Hutchins', 'Rusty Rooster Vintage', '001', '12', 22500, 'Farmhouse, primitives, signs', 'active', 10),
    ('BJ', 'Marcy Lindell', 'Blue Jar Pottery & Glass', '002', '7', 19500, 'Pottery, Pyrex, glassware', 'active', 10),
    ('SB', 'Andre Whitaker', 'Spinning Back Records', '003', '31', 17500, 'Vinyl, stereo, music memorabilia', 'active', 10),
    ('MR', 'Earl Pruitt', 'Mother Road Militaria', '101', '3', 20000, 'Militaria, patches, field gear', 'active', 10),
    ('TC', 'Josie Keller', 'Tin Can Toys', '102', '5', 17500, 'Tin toys, die-cast, games', 'active', 10),
    ('GL', 'Wanda Simms', "Granny's Linen Closet", '103', '9', 15000, 'Quilts, linens, sewing', 'active', 10),
    ('LB', 'Rick Stoltz', 'Lead Belt Rocks & Minerals', '104', '14', 17500, 'Minerals, fossils, Tri-State mining relics', 'active', 10),
    ('NC', 'Tony Vasquez', 'Neon & Chrome', '105', '22', 27500, 'Neon signs, gas & oil, Route 66 collectibles', 'active', 12),
    ('PJ', 'Lena Morrow', 'Paperback Junction', '106', '27', 12500, 'Books, comics, ephemera', 'active', 10),
]
EXTRA = [  # no storefront
    ('HOUSE', 'Route 66 Relics', 'Route 66 Relics (house stock)', None, None, None, 'Estate buys and consignment', 'active', 0, True),
    ('CW', 'Peggy Dunlap', 'Cast Iron & Copper', None, None, None, 'Cast iron, copper, kitchenware', 'waitlist', 10, False),
    ('OB', 'Shawn Ortega', 'Ozark Barnwood Co.', None, None, None, 'Reclaimed wood furniture', 'applicant', 10, False),
]

# ---------- items per vendor: (title, category, price $, days on floor, consignment)
ITEMS = {
    'RR': [('Galvanized milk can, 10 gal', 'Farmhouse', 65, 12), ('Hand-painted "Fresh Eggs" sign', 'Signs', 38, 41), ('Primitive pine dough bowl', 'Primitives', 120, 95),
           ('Enamel coffee pot, blue speckle', 'Kitchen', 28, 20), ('Wire egg basket', 'Farmhouse', 32, 70), ('Barn lantern, Dietz No. 2', 'Lighting', 55, 8), ('Feed sack pillow pair', 'Textiles', 40, 33)],
    'BJ': [('Pyrex Butterprint mixing bowl', 'Pyrex', 34, 15), ('Fiesta disc pitcher, turquoise', 'Pottery', 85, 52), ('Depression glass cake plate, pink', 'Glassware', 42, 66),
           ('McCoy planter, green', 'Pottery', 30, 101), ('Fire-King jadeite mug set (4)', 'Glassware', 96, 9), ('Red Wing crock, 3 gal', 'Stoneware', 110, 37)],
    'SB': [('Fleetwood Mac, Rumours LP', 'Vinyl', 22, 6), ('Johnny Cash, At Folsom Prison LP', 'Vinyl', 28, 18), ('Marantz 2220B receiver', 'Stereo', 275, 44),
           ('Box lot 45s, country (50)', 'Vinyl', 35, 75), ('Patsy Cline Greatest Hits LP', 'Vinyl', 16, 29), ('Concert poster, Tulsa 1978', 'Memorabilia', 45, 62)],
    'MR': [('WWII canteen with cover', 'Field gear', 48, 22), ('Vietnam-era boonie hat', 'Uniforms', 36, 58), ('Unit patch lot (12)', 'Patches', 30, 11),
           ('Army footlocker, olive', 'Field gear', 95, 88), ('Korean War field jacket', 'Uniforms', 85, 40)],
    'TC': [('Marx tin wind-up truck', 'Tin toys', 75, 14), ('Hot Wheels redline lot (6)', 'Die-cast', 90, 25), ('Lincoln Logs, original tin', 'Toys', 45, 67),
           ('Monopoly 1961 edition', 'Games', 25, 31), ('Tonka dump truck, 1970s', 'Toys', 60, 49), ('Matchbox carrying case with cars', 'Die-cast', 55, 7)],
    'GL': [('Double wedding ring quilt', 'Quilts', 185, 36), ('Embroidered pillowcase pair', 'Linens', 18, 19), ('Feed sack fabric bundle', 'Sewing', 24, 83),
           ('Chenille bedspread, white', 'Linens', 65, 54), ('Singer 221 Featherweight', 'Sewing', 395, 10), ('Crocheted tablecloth', 'Linens', 45, 71)],
    'LB': [('Galena cluster, Picher OK', 'Minerals', 40, 13), ('Sphalerite specimen, Joplin', 'Minerals', 55, 27), ('Miner\'s carbide lamp', 'Mining relics', 70, 46),
           ('Crinoid fossil plate', 'Fossils', 35, 90), ('Geode pair, cracked', 'Minerals', 18, 21), ('Tri-State mining photo, framed', 'Mining relics', 60, 64)],
    'NC': [('Route 66 shield neon sign', 'Neon', 650, 30), ('Phillips 66 porcelain sign', 'Gas & oil', 425, 55), ('Gas pump globe, Skelly', 'Gas & oil', 375, 18),
           ('Chrome diner napkin holder', 'Diner', 28, 12), ('Route 66 license plate, 1950s Missouri', 'Route 66', 85, 77), ('Oil can rack with cans', 'Gas & oil', 140, 39)],
    'PJ': [('Louis L\'Amour paperback lot (20)', 'Books', 25, 23), ('Grapes of Wrath, 1939 printing', 'Books', 165, 60), ('Archie comics lot (10)', 'Comics', 30, 15),
           ('Route 66 road map, 1956', 'Ephemera', 32, 45), ('Life magazine lot, 1960s (8)', 'Ephemera', 28, 98)],
    'HOUSE': [('Oak library table', 'Furniture', 225, 26), ('Brass floor lamp', 'Lighting', 85, 16), ('Costume jewelry box lot', 'Jewelry', 45, 9),
              ('Hand-tooled leather saddlebag', 'Western', 150, 58), ('Cedar hope chest', 'Furniture', 195, 42)],
}
CONSIGN = {'HOUSE'}  # house stock is store-owned, not consignment
CONSIGNED_TITLES = {'Hand-tooled leather saddlebag', 'Costume jewelry box lot'}

TODAY = date(2026, 12, 6)
D = {}  # data sections, each a list of rows, emitted as one JSON document

D['features'] = [['entrance', 'Front doors', 45, 57, 10, 3], ['counter', 'Checkout counter', 28, 48, 16, 6], ['restroom', 'Restrooms', 88, 50, 12, 10],
                 ['office', 'Office', 88, 40, 12, 10], ['aisle', 'Main aisle', 10, 10, 80, 10], ['aisle', 'Back aisle', 10, 40, 78, 8]]
spaces = []
for n in range(1, 11): spaces.append((str(n), (n - 1) * 10, 0))
for n, y0 in zip((11, 12, 13), (10, 20, 30)): spaces.append((str(n), 90, y0))
for k, n in enumerate(range(14, 20)): spaces.append((str(n), 20 + k * 10, 20))
for k, n in enumerate(range(20, 26)): spaces.append((str(n), 20 + k * 10, 30))
for n, y0 in zip((26, 27, 28, 29), (10, 20, 30, 40)): spaces.append((str(n), 0, y0))
spaces += [('30', 0, 50), ('31', 10, 50), ('32', 70, 50)]
rent_by_booth = {r[4]: r[5] for r in V}
D['spaces'] = []
for label, x0, y0 in spaces:
    corner = label in ('1', '10', '30', '32')
    D['spaces'].append([label, 'booth', '10 x 10', rent_by_booth.get(label, 27500 if corner else 17500), 'inactive' if label == '32' else 'available',
                        'Ceiling leak repair; back in January' if label == '32' else ('Corner booth' if corner else None), x0, y0, 10, 10])
for label, x0 in (('C1', 46), ('C2', 50), ('C3', 54)): D['spaces'].append([label, 'case', 'Glass case', 4500, 'available', None, x0, 50, 4, 2])
for label in ('Lot A', 'Lot B', 'Lot C', 'Lot D'): D['spaces'].append([label, 'outdoor', '10 x 20 parking-lot stall', 6000, 'available', 'Saturdays, weather permitting', None, None, None, None])

def phone(i): return f'(417) 555-01{i:02d}'
D['vendors'] = []; D['agreements'] = []; D['ledger'] = []
for i, (code, name, biz, sfx, booth, rent, cats, status, comm) in enumerate(V):
    email = f"{biz.split()[0].lower().replace(chr(39), '')}.{code.lower()}@example.com"
    D['vendors'].append([code, name, biz, email, phone(i + 10), f'c0000000-0000-4000-8000-000000000{sfx}', status, cats, 'market', False, comm, None, None])
    D['agreements'].append([code, booth, date(2025 + (i % 2), 1 + (i * 4) % 12, 1).isoformat(), rent, comm])
    for per in ('2026-10', '2026-11', '2026-12'):
        d1 = date(int(per[:4]), int(per[5:]), 1)
        D['ledger'].append([code, d1.isoformat(), 'rent', rent, None, per, f'Booth {booth} rent {per}'])
        if code == 'PJ' and per == '2026-12':
            D['ledger'].append([code, '2026-12-06', 'late_fee', 2500, None, per, 'Late fee: December rent unpaid after the 5th']); continue
        paid = rent // 2 if (code == 'TC' and per == '2026-12') else rent
        D['ledger'].append([code, (d1 + timedelta(days=random.randint(0, 4))).isoformat(), 'payment', paid, random.choice(['card', 'check', 'cash', 'transfer']), per,
                            'Rent payment' + (' (partial)' if paid != rent else '')])
for k, (code, name, biz, sfx, booth, rent, cats, status, comm, house) in enumerate(EXTRA):
    note = {'waitlist': 'Wants a booth near the front; ask when 32 reopens.', 'applicant': 'Applied online Dec 2; needs a certificate of insurance.'}.get(status)
    D['vendors'].append([code, name, biz, None if house else f"{biz.split()[0].lower()}.{code.lower()}@example.com", None if house else phone(40 + k), None, status, cats,
                         'none' if house else 'market', house, comm, '2026-11-14' if status == 'waitlist' else None, note])

D['items'] = []; items = []
n = 0
for code, rows in ITEMS.items():
    for title, cat, price, days in rows:
        n += 1
        consign = code != 'HOUSE' or title in CONSIGNED_TITLES
        created = TODAY - timedelta(days=days)
        D['items'].append([f'i{n}', code, title, cat, price * 100, consign, int(price * 45) if not consign else None, created.isoformat()])
        items.append((f'i{n}', code, title, price * 100, created))

TEAM = [('Darla Whitfield', 'Floor manager', 'floor'), ('Cody Ramirez', 'Register clerk', 'clerk'), ('Hank Bishop', 'Gate & parking', 'gate'), ('Tasha Greene', 'Bookkeeper', 'books')]
PERMS = {
    'clerk': {"redeem": "edit", "checkout": "edit", "inventory": "view", "holds": "edit", "rewards": "edit", "gate": "edit"},
    'floor': {"redeem": "edit", "games": "edit", "checkout": "manage", "inventory": "edit", "holds": "manage", "audits": "edit", "staffing": "edit", "rewards": "manage", "gate": "manage", "intake": "edit", "pricing": "view", "facilities": "edit", "vendor_mgmt": "view", "floor_plan": "view"},
    'books': {"vendor_mgmt": "edit", "checkout": "manage", "gate": "view", "rewards": "view", "staffing": "manage", "intake": "view", "pricing": "view", "facilities": "manage"},
    'gate': {"gate": "edit"},
}
D['team'] = [[nm, t, PERMS[p]] for nm, t, p in TEAM]
SHIFT = {'Darla Whitfield': (8, 17, 'Floor'), 'Cody Ramirez': (9, 17, 'Front register'), 'Hank Bishop': (7, 13, 'Gate'), 'Tasha Greene': (10, 14, 'Office')}
def stamp(d, hh, mm=0): return f"{d.isoformat()} {hh:02d}:{mm:02d}:00-06"
D['shifts'] = []
for d in (date(2026, 12, 5), date(2026, 12, 6), date(2026, 12, 12), date(2026, 12, 13)):
    for nm, (a, b, pos) in SHIFT.items():
        if nm == 'Tasha Greene' and d.weekday() == 6: continue
        D['shifts'].append([nm, stamp(d, a), stamp(d, b), pos])
D['punches'] = []
for d, approved in ((date(2026, 11, 28), True), (date(2026, 11, 29), True), (date(2026, 12, 5), False), (date(2026, 12, 6), False)):
    for nm, (a, b, pos) in SHIFT.items():
        if nm == 'Tasha Greene' and d.weekday() == 6: continue
        cin = datetime(d.year, d.month, d.day, a) + timedelta(minutes=random.choice([-6, -3, 0, 2, 5]))
        cout = datetime(d.year, d.month, d.day, b) + timedelta(minutes=random.choice([-4, 0, 3, 8, 12]))
        D['punches'].append([nm, cin.isoformat() + '-06', cout.isoformat() + '-06', 30 if b - a >= 6 else 0, approved])

RESERVED = {'Oak library table', 'Double wedding ring quilt', 'Marantz 2220B receiver', 'Singer 221 Featherweight', 'Route 66 shield neon sign'}
pool = [x for x in items if x[2] not in RESERVED]
random.shuffle(pool)
sold = set(); D['sales'] = []; total_sales = 0
for d in (date(2026, 11, 21), date(2026, 11, 22), date(2026, 11, 28), date(2026, 11, 29), date(2026, 12, 5), date(2026, 12, 6)):
    for _ in range(random.randint(2, 3)):
        cands = [x for x in pool if x[0] not in sold and x[4] < d - timedelta(days=1)]
        if not cands: break
        lines = cands[:random.choice([1, 1, 2])]
        for ln in lines: sold.add(ln[0])
        sub = sum(ln[3] for ln in lines); tax = round(sub * TAX)
        method = random.choice(['card', 'card', 'card', 'cash', 'cash', 'check'])
        total_sales += 1
        tendered = (((sub + tax) // 2000) + 1) * 2000 if method == 'cash' else None
        D['sales'].append([f"{d.strftime('%y%m%d')}-{total_sales:04d}", stamp(d, random.randint(8, 15), random.choice([5, 12, 24, 37, 48, 55])), sub, tax, method, tendered,
                           (tendered - sub - tax) if tendered else None, random.choice(['Cody Ramirez', 'Darla Whitfield']), [[k, c, t, pr] for k, c, t, pr, _ in lines]])

free = {x[2]: x for x in items if x[0] not in sold}
def holdrow(no, kind, cust, ph, due, titles, payments, note, created):
    its = [free[t] for t in titles]; sub = sum(i[3] for i in its); tax = round(sub * TAX); fee = 500 if kind == 'layaway' else 0
    return [no, kind, cust, ph, sub, tax, fee, due, note, created, [[k, c, t, pr] for k, c, t, pr, _ in its], payments]
lay = free['Double wedding ring quilt'][3] + free['Marantz 2220B receiver'][3]
lay_total = lay + round(lay * TAX) + 500
D['holds'] = [holdrow('H-0001', 'hold', 'Brenda Kowalski', '(417) 555-0177', '2026-12-12', ['Oak library table'], [[1000, 'cash', stamp(date(2026, 12, 5), 12)]],
                      'Picking up with truck next Saturday', stamp(date(2026, 12, 5), 11)),
              holdrow('H-0002', 'layaway', 'Marcus Bell', '(918) 555-0142', '2027-01-28', ['Double wedding ring quilt', 'Marantz 2220B receiver'],
                      [[round(lay_total * 0.2), 'card', stamp(date(2026, 11, 29), 12)], [10000, 'cash', stamp(date(2026, 12, 6), 12)]], 'Christmas gift; call before Jan 20', stamp(date(2026, 11, 29), 11))]
D['markdowns'] = [[30, 10], [60, 20], [90, 30]]
D['gift_cards'] = [['R66A-7Q2K-M4TX', 5000, 5000, 'Linda Tran', 'Holiday gift'], ['R66B-3HZ8-W9PD', 2500, 1150, None, 'Store credit'], ['R66C-K5N2-R7VB', 10000, 10000, None, 'Christmas raffle prize']]
D['loyalty'] = [[f'41755501{60 + i:02d}', nm, pts, 20 + i * 9] for i, (nm, pts) in enumerate((('Gloria Hampton', 140), ('Ray Delgado', 65), ('Shirley Booker', 210), ('Tom Weatherby', 30), ('Kayla Nunn', 95), ('Bud Prentice', 5)))]
D['quick_items'] = [['gate', 'admission', 'Admission', 0, False, 1], ['gate', 'admission', 'Early-bird admission (before 8)', 500, False, 1], ['gate', 'parking', 'RV / trailer parking', 500, False, 0],
                    ['gate', 'day_stall', 'Day stall, outdoor lot', 2500, False, 0], ['concessions', 'drink', 'Coffee', 200, True, 0], ['concessions', 'drink', 'Bottled water', 150, True, 0],
                    ['concessions', 'food', 'Hot dog', 350, True, 0], ['concessions', 'food', 'Fried pie', 400, True, 0], ['concessions', 'drink', 'Route 66 root beer', 300, True, 0]]
D['quick_sales'] = []; qn = 0
for d in (date(2026, 11, 28), date(2026, 12, 5)):
    for reg, picks in (('gate', [('Early-bird admission (before 8)', 500, 4), ('Day stall, outdoor lot', 2500, 1)]), ('gate', [('Admission', 0, 37), ('RV / trailer parking', 500, 2)]),
                       ('concessions', [('Coffee', 200, 6), ('Fried pie', 400, 3)]), ('concessions', [('Hot dog', 350, 4), ('Route 66 root beer', 300, 4)])):
        qn += 1
        sub = sum(p_ * c for _, p_, c in picks); tax = round(sub * TAX) if reg == 'concessions' else 0
        D['quick_sales'].append([reg, f"{reg[0].upper()}{d.strftime('%y%m%d')}-{qn:04d}", stamp(d, 8 + qn % 5, 15), [{'label': l, 'qty': c, 'unit_cents': p_} for l, p_, c in picks],
                                 sum(c for l, _, c in picks if 'dmission' in l), sub, tax, 'card' if qn % 3 == 0 else 'cash', 'Hank Bishop' if reg == 'gate' else 'Darla Whitfield'])
D['work_orders'] = [['Ceiling leak over booth 32', 'Water stain spreading after last rain. Booth emptied and closed.', 'Booth 32', '32', 'repair', 'urgent', 'in_progress', '2026-12-15'],
                    ['Flickering lights, back aisle', 'Two fixtures flicker near booths 26 to 29.', 'Back aisle', None, 'electric', 'normal', 'open', '2026-12-19'],
                    ["Restroom faucet drips", "Men's room, left sink.", 'Restrooms', None, 'plumbing', 'low', 'open', None],
                    ['Furnace filter change', 'Quarterly filter change.', 'Mechanical room', None, 'hvac', 'normal', 'done', '2026-11-30']]
D['compliance'] = [['Fire marshal inspection', 'inspection', 'Joplin Fire Department', '2027-01-15', 12, '2026-01-14'],
                   ['City business license', 'license', 'City of Joplin', '2027-06-30', 12, '2026-06-28'],
                   ['General liability insurance', 'insurance', 'Insurance carrier', '2027-03-01', 12, '2026-03-01'],
                   ['Fire extinguisher service', 'inspection', 'Extinguisher contractor', '2026-12-20', 12, '2025-12-18'],
                   ['Missouri retail sales tax license', 'license', 'Missouri Department of Revenue', '2027-09-30', 24, '2025-09-30']]
D['meter_readings'] = [['2026-10-01', 18240], ['2026-11-01', 18612], ['2026-12-01', 19005]]

import json
data = json.dumps(D, separators=(',', ':'), ensure_ascii=False).replace("'", "''")
SQL = f"""-- Sample data for the Route 66 Relics demo Market (generated by scripts/gen-r66-sample.py).
-- Vendors, booths and floor plan, agreements and rent ledger, inventory, sales, holds and layaway, markdowns, gift cards,
-- rewards members, gate and snack bar, team, shifts and punches, work orders, inspections and an electric meter.
-- Runs only if Route 66 Relics has no vendors yet, so it never duplicates. Team members are PIN-only with no PIN set.
do $seed$
declare
  m constant uuid := '{M}'; d jsonb := '{data}';
  fl uuid; v jsonb := '{{}}'; sp jsonb := '{{}}'; it jsonb := '{{}}'; st jsonb := '{{}}'; r jsonb; l jsonb; x uuid; h uuid;
begin
  if exists (select 1 from public.vm_vendors where market_id = m) then raise notice 'Route 66 Relics already has vendors; sample data skipped'; return; end if;
  select id into fl from public.vm_floors where market_id = m order by sort limit 1;
  if fl is null then insert into public.vm_floors (market_id, name, width_ft, depth_ft) values (m, 'Main floor', 100, 60) returning id into fl; end if;
  insert into public.vm_settings (market_id) values (m) on conflict do nothing;
  update public.vm_settings set sales_tax_pct = 8.6, default_commission_pct = 10, receipt_note = 'Thanks for shopping Route 66 Relics! Ask about holds and layaway.',
    hold_days = 7, layaway_days = 60, layaway_min_deposit_pct = 20, layaway_fee_cents = 500, loyalty_on = true, loyalty_points_per_dollar = 1,
    loyalty_reward_points = 100, loyalty_reward_cents = 500, electric_rate_cents = 15 where market_id = m;

  for r in select * from jsonb_array_elements(d->'features') loop
    insert into public.vm_floor_features (market_id, floor_id, kind, label, x, y, w, h) values (m, fl, r->>0, r->>1, (r->>2)::numeric, (r->>3)::numeric, (r->>4)::numeric, (r->>5)::numeric);
  end loop;
  for r in select * from jsonb_array_elements(d->'spaces') loop
    insert into public.vm_spaces (market_id, label, kind, size, monthly_rate_cents, status, notes, floor_id, x, y, w, h)
      values (m, r->>0, r->>1, r->>2, (r->>3)::int, r->>4, r->>5, case when r->>6 is not null then fl end, (r->>6)::numeric, (r->>7)::numeric, (r->>8)::numeric, (r->>9)::numeric) returning id into x;
    sp := sp || jsonb_build_object(r->>0, x);
  end loop;
  for r in select * from jsonb_array_elements(d->'vendors') loop
    insert into public.vm_vendors (market_id, vendor_code, name, business_name, email, phone, storefront_id, status, categories, markdown_mode, is_house, commission_pct, waitlist_since, notes)
      values (m, r->>0, r->>1, r->>2, r->>3, r->>4, (r->>5)::uuid, r->>6, r->>7, r->>8, (r->>9)::boolean, (r->>10)::numeric, (r->>11)::date, r->>12) returning id into x;
    v := v || jsonb_build_object(r->>0, x);
  end loop;
  for r in select * from jsonb_array_elements(d->'agreements') loop
    insert into public.vm_agreements (market_id, vendor_id, space_id, start_on, rent_cents, billing_day, deposit_cents, commission_pct, late_fee_cents, status, terms)
      values (m, (v->>(r->>0))::uuid, (sp->>(r->>1))::uuid, (r->>2)::date, (r->>3)::int, 1, (r->>3)::int, (r->>4)::numeric, 2500, 'active',
        'Month to month. Rent due on the 1st; $25 late fee after the 5th. Booth must be stocked and lit on market days.');
  end loop;
  for r in select * from jsonb_array_elements(d->'ledger') loop
    insert into public.vm_ledger (market_id, vendor_id, agreement_id, entry_on, kind, amount_cents, method, period, memo)
      values (m, (v->>(r->>0))::uuid, (select id from public.vm_agreements where vendor_id = (v->>(r->>0))::uuid limit 1), (r->>1)::date, r->>2, (r->>3)::int, r->>4, r->>5, r->>6);
  end loop;
  insert into public.vm_meters (market_id, vendor_id, label) values (m, (v->>'NC')::uuid, 'Booth 22 sub-meter') returning id into x;
  for r in select * from jsonb_array_elements(d->'meter_readings') loop
    insert into public.vm_meter_readings (meter_id, market_id, read_on, reading) values (x, m, (r->>0)::date, (r->>1)::numeric);
  end loop;
  for r in select * from jsonb_array_elements(d->'items') loop
    insert into public.vm_items (market_id, vendor_id, sku, title, category, price_cents, quantity, consignment, taxable, status, cost_cents, created_at, updated_at)
      values (m, (v->>(r->>1))::uuid, '', r->>2, r->>3, (r->>4)::int, 1, (r->>5)::boolean, true, 'available', (r->>6)::int, (r->>7)::timestamptz + interval '15 hours', (r->>7)::timestamptz + interval '15 hours') returning id into x;
    it := it || jsonb_build_object(r->>0, x);
  end loop;
  for r in select * from jsonb_array_elements(d->'team') loop
    insert into public.market_staff (market_id, name, title, permissions) values (m, r->>0, r->>1, app.clean_perms(r->2)) returning id into x;
    st := st || jsonb_build_object(r->>0, x);
  end loop;
  for r in select * from jsonb_array_elements(d->'shifts') loop
    insert into public.vm_shifts (market_id, staff_id, starts_at, ends_at, position, published) values (m, (st->>(r->>0))::uuid, (r->>1)::timestamptz, (r->>2)::timestamptz, r->>3, true);
  end loop;
  for r in select * from jsonb_array_elements(d->'punches') loop
    insert into public.vm_punches (market_id, staff_id, clock_in, clock_out, break_minutes, note, approved_at)
      values (m, (st->>(r->>0))::uuid, (r->>1)::timestamptz, (r->>2)::timestamptz, (r->>3)::int, 'Register', case when (r->>4)::boolean then (r->>2)::timestamptz + interval '2 days' end);
  end loop;
  for r in select * from jsonb_array_elements(d->'sales') loop
    insert into public.vm_sales (market_id, sale_number, sold_at, subtotal_cents, tax_cents, total_cents, method, tendered_cents, change_cents, status, tenders, staff_id)
      values (m, r->>0, (r->>1)::timestamptz, (r->>2)::int, (r->>3)::int, (r->>2)::int + (r->>3)::int, r->>4, (r->>5)::int, (r->>6)::int, 'completed',
        jsonb_build_array(jsonb_build_object('kind', r->>4, 'cents', (r->>2)::int + (r->>3)::int)), (st->>(r->>7))::uuid) returning id into x;
    for l in select * from jsonb_array_elements(r->8) loop
      insert into public.vm_sale_lines (sale_id, market_id, item_id, vendor_id, description, qty, unit_cents, discount_cents, line_cents, taxable)
        values (x, m, (it->>(l->>0))::uuid, (v->>(l->>1))::uuid, l->>2, 1, (l->>3)::int, 0, (l->>3)::int, true);
      update public.vm_items set status = 'sold', quantity = 0, sold_at = (r->>1)::timestamptz where id = (it->>(l->>0))::uuid;
    end loop;
  end loop;
  update public.vm_settings set next_sale_no = {total_sales + 1}, next_hold_no = 3, next_quick_no = {qn + 1} where market_id = m;
  for r in select * from jsonb_array_elements(d->'holds') loop
    insert into public.vm_holds (market_id, hold_number, kind, customer_name, customer_phone, status, subtotal_cents, tax_cents, fee_cents, total_cents, due_on, note, created_at)
      values (m, r->>0, r->>1, r->>2, r->>3, 'open', (r->>4)::int, (r->>5)::int, (r->>6)::int, (r->>4)::int + (r->>5)::int + (r->>6)::int, (r->>7)::date, r->>8, (r->>9)::timestamptz) returning id into h;
    for l in select * from jsonb_array_elements(r->10) loop
      insert into public.vm_hold_items (hold_id, market_id, item_id, vendor_id, description, qty, unit_cents, taxable) values (h, m, (it->>(l->>0))::uuid, (v->>(l->>1))::uuid, l->>2, 1, (l->>3)::int, true);
      update public.vm_items set status = 'on_hold' where id = (it->>(l->>0))::uuid;
    end loop;
    for l in select * from jsonb_array_elements(r->11) loop
      insert into public.vm_hold_payments (hold_id, market_id, amount_cents, method, paid_at, staff_id) values (h, m, (l->>0)::int, l->>1, (l->>2)::timestamptz, (st->>'Cody Ramirez')::uuid);
    end loop;
  end loop;
  for r in select * from jsonb_array_elements(d->'markdowns') loop
    insert into public.vm_markdown_rules (market_id, after_days, pct_off, min_price_cents) values (m, (r->>0)::int, (r->>1)::numeric, 1000);
  end loop;
  for r in select * from jsonb_array_elements(d->'gift_cards') loop
    insert into public.vm_gift_cards (market_id, code, initial_cents, balance_cents, status, purchaser_name, note, issued_at) values (m, r->>0, (r->>1)::int, (r->>2)::int, 'active', r->>3, r->>4, now() - interval '12 days');
  end loop;
  for r in select * from jsonb_array_elements(d->'loyalty') loop
    insert into public.vm_loyalty_members (market_id, phone, name, points, joined_at) values (m, r->>0, r->>1, (r->>2)::int, now() - make_interval(days => (r->>3)::int));
  end loop;
  for r in select * from jsonb_array_elements(d->'quick_items') loop
    insert into public.vm_quick_items (market_id, register, kind, label, price_cents, taxable, counts_people, active, sort)
      values (m, r->>0, r->>1, r->>2, (r->>3)::int, (r->>4)::boolean, (r->>5)::int, true, 0);
  end loop;
  for r in select * from jsonb_array_elements(d->'quick_sales') loop
    insert into public.vm_quick_sales (market_id, register, sale_number, sold_at, lines, people, subtotal_cents, tax_cents, total_cents, method, status, staff_id)
      values (m, r->>0, r->>1, (r->>2)::timestamptz, r->3, (r->>4)::int, (r->>5)::int, (r->>6)::int, (r->>5)::int + (r->>6)::int, r->>7, 'completed', (st->>(r->>8))::uuid);
  end loop;
  for r in select * from jsonb_array_elements(d->'work_orders') loop
    insert into public.vm_work_orders (market_id, wo_number, title, details, location, space_id, category, priority, status, due_on, done_at, resolution, cost_cents)
      values (m, '', r->>0, r->>1, r->>2, (sp->>(r->>3))::uuid, r->>4, r->>5, r->>6, (r->>7)::date,
        case when r->>6 = 'done' then '2026-11-30 10:00-06'::timestamptz end, case when r->>6 = 'done' then 'Replaced filters (4)' end, case when r->>6 = 'done' then 4800 end);
  end loop;
  for r in select * from jsonb_array_elements(d->'compliance') loop
    insert into public.vm_compliance (market_id, title, kind, authority, due_on, repeat_months, last_done_on, remind_days) values (m, r->>0, r->>1, r->>2, (r->>3)::date, (r->>4)::int, (r->>5)::date, 30);
  end loop;
end $seed$;
"""
out = Path(__file__).resolve().parent.parent / 'supabase' / 'migrations' / '0057_route66_sample_data.sql'
out.write_text(SQL, encoding='utf-8')
print(out, len(SQL), 'chars;', len(items), 'items;', total_sales, 'sales;', len(sold), 'sold;', qn, 'gate/snack sales')

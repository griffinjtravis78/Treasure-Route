"""Write content.js for the Module 2A and 3A Market Owner courses (from Travis's eXeLearning files)."""
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent / 'training-samples'


def table(head, rows):
    h = ''.join(f'<th scope="col">{c}</th>' for c in head)
    b = ''.join('<tr>' + ''.join(f'<td>{c}</td>' for c in r) + '</tr>' for r in rows)
    return f'<table><thead><tr>{h}</tr></thead><tbody>{b}</tbody></table>'


def tip(label, text):
    return f'<p class="callout"><strong>{label}:</strong> {text}</p>'


FLOOR = {
    'title': 'Floor Mapping, Booth Tiers and Dead Zones (Module 2A)',
    'mastery': 80,
    'pages': [
        {'title': 'Stop pricing every square foot the same', 'html':
            '<p class="lead">Turn raw square footage into a high-yield floor plan that maximizes rent, prevents bottlenecks and pulls shoppers to every corner.</p>'
            '<h2>By the end of Module 2A, you will be able to</h2><ul>'
            '<li>Set tiered booth pricing based on foot traffic and sightlines, not one flat rate per square foot.</li>'
            '<li>Build a balanced category mix that stops booths from competing on the same stock and raises multi-booth checkouts.</li>'
            '<li>Use anchor placement and Treasure Route booth deals and route features to bring shoppers into low-traffic dead zones.</li></ul>'
            '<h2>Part 1: Three booth tiers</h2>'
            '<p>Many flea markets and antique malls charge one flat rate, for example $2.25 per square foot, across the whole building. '
            'That leaves money on the table near the entrance and makes back-wall booths hard to keep rented.</p>'
            '<p>Instead, set three booth tiers on your Treasure Route floor plan:</p>'
            + table(['Booth tier', 'Floor location and sightlines', 'Pricing and merchandising rule'], [
                ['Tier 1: Prime / Anchor', 'The first 25 feet inside the main entrance (the "decompression zone"), main center cross-aisles and high-visibility end caps.',
                 '15% to 25% above base rate (for example $2.65 to $3.00 per sq. ft.). Reserve for top vendors who restock weekly and stage strong displays.'],
                ['Tier 2: Standard Inline', 'Main perimeter aisles and steady mid-floor walkways with clear two-way shopper flow.',
                 'Base market rate (for example $2.15 to $2.50 per sq. ft.). Ideal for established dealers who rotate stock consistently.'],
                ['Tier 3: Value / Destination', 'Rear corners, alcoves, and mezzanine or lower-level spaces off the main loop.',
                 '10% to 15% below base rate (for example $1.85 to $2.00 per sq. ft.). A good entry tier for new vendors, or for furniture and bulk dealers whose large pieces draw eyes from across the room.'],
            ])
            + tip('In Treasure Route', 'Go to Vendors &amp; Booths, then Floor plan, and give each booth the rate for its tier. New rental agreements start from that rate. The next page shows how.')},
        {'title': 'Watch: set up your floor plan', 'html':
            '<p class="lead">A 2-minute walkthrough: draw your floor, mark the entrance, and price booths in all three tiers.</p>'
            '<video controls preload="metadata" poster="floor-plan-poster.jpg" width="100%" style="max-width:100%;border-radius:10px;background:#0D403C" aria-describedby="vt">'
            '<source src="floor-plan-walkthrough.mp4" type="video/mp4">Your browser cannot play this video. The steps are written out below.</video>'
            '<h2 id="vt">What the video shows</h2><ol>'
            '<li>Open your Market dashboard, choose <strong>Vendors &amp; Booths</strong>, then the <strong>Floor plan</strong> tab.</li>'
            '<li>Click <strong>Add your first floor</strong>. Enter a name, then the width (left to right) and depth (front to back) in feet. Each grid square is 10 feet.</li>'
            '<li>From <strong>+ Fixture</strong>, add the entrance and drag it to the front wall. Add the main aisle and the checkout counter.</li>'
            '<li><strong>Tier 1 Prime:</strong> click <strong>+ Space</strong>, name the booth (B-01) and drag it into the first 25 feet inside the door. Set the rate to $275 a month (10 × 10 ft at $2.75 per sq ft) and click <strong>Save</strong>. <strong>Copy to the right</strong> adds the next booth with the same size and rate.</li>'
            '<li><strong>Tier 2 Standard:</strong> add mid-floor booths at $225 a month ($2.25 per sq ft).</li>'
            '<li><strong>Tier 3 Value:</strong> add back-corner booths at $190 a month ($1.90 per sq ft). Click any booth to check its size, rate and status.</li>'
            '<li>Turn on <strong>Show shoppers a booth map</strong> so treasure hunters can find every booth on your Market page.</li></ol>'
            + tip('Tip', 'Prices in the video are examples for 10 × 10 ft booths. Start from your own base rate.')},
        {'title': 'Category mix and anchor placement', 'html':
            '<p class="lead">Design a layout that keeps shoppers browsing longer and stops vendors from competing on identical stock.</p>'
            '<h2>Part 2: The "no-cluster" category rule</h2>'
            '<p>When five booths in one aisle all sell candles, crocheted plushies or the same mass-produced signs, shoppers get aisle fatigue, and vendors blame slow sales on the building. '
            'Use these three rules when you approve new leases or booth moves:</p>'
            + table(['Floor planning rule', 'What it looks like in practice', 'Effect on Market revenue'], [
                ['1. Separate same-category booths', 'Keep at least 3 to 4 booths, or one full aisle, between vendors whose main category overlaps (for example vintage glassware, primitives or boutique apparel).',
                 'Shoppers walk the whole building to compare finds instead of stopping after one row.'],
                ['2. Place destination categories deep', 'Put high-demand collector categories, such as cast iron, vinyl records, tools, mid-century furniture and local collectibles, in the middle and back third of the floor.',
                 'Collectors will walk past 15 impulse booths to reach a specialty category, which lifts multi-booth basket rates.'],
                ['3. Cap saturated categories', 'Set a soft ceiling, for example 15% to 20% of floor space, for low-ticket craft and resale categories unless they are paired with higher-margin vintage or furniture.',
                 'Protects revenue per square foot and keeps the Market known as a real treasure-hunt destination.'],
            ])
            + tip('Owner pro tip', 'Review your top 10 grossing vendors every quarter. If two of your strongest anchors sit side by side near the door, offer one a prime back-center end cap to pull traffic deeper into the building.')},
        {'title': 'The dead-zone rescue playbook', 'html':
            '<p class="lead">Use sightline fixes and Treasure Route promotions to turn quiet corners into busy stops.</p>'
            '<h2>Part 3: Four steps to rescue a dead zone</h2>'
            '<p>Every building has at least one corner where shoppers turn around early. Instead of letting those booths turn over every 60 days, run this play:</p><ol>'
            '<li><strong>Find the loop break.</strong> Walk the floor on a busy Saturday afternoon and mark the exact spot where shoppers turn back toward the register.</li>'
            '<li><strong>Open the sightline.</strong> Remove tall racks or cluttered pallets blocking that aisle, and add warm overhead LED lighting or directional floor signs.</li>'
            '<li><strong>Promote the zone in Treasure Route.</strong> From your Market Owner dashboard, help a vendor in that zone post a booth deal, add the booth to a Treasure Hunt or Booth Bingo card, or buy a route stop feature for the weekend.</li>'
            '<li><strong>Add an impulse hook.</strong> Have the back-corner vendor face a bright, curiosity-raising display toward the main walkway, such as vintage signs, $5 mystery grab bags or fresh estate finds.</li></ol>'
            + tip('Why it works', 'Fixing the path gets shoppers to the corner; the promotion gives them a reason to go there on purpose.')},
        {'title': 'Floor yield decisions', 'html':
            '<p class="lead">Two real situations and the best owner move for each.</p>'
            '<h2>Scenario 1: Same rate, very different booths</h2>'
            '<p>Two new applicants want Booth 4 (right inside the front door) and Booth 28 (back-left corner). Both expect to pay the same $2.25 per square foot.</p>'
            '<p><strong>Best owner move:</strong> Price Booth 4 as a Tier 1 Prime space ($2.65 to $2.85 per sq. ft.) for a proven high-turn vendor. '
            'Offer Booth 28 as a Tier 3 Destination space ($1.90 per sq. ft.), supported by a weekly booth deal or Treasure Hunt stop.</p>'
            '<h2>Scenario 2: The annex that keeps losing vendors</h2>'
            '<p>Your back-right annex has 35% higher vendor turnover than the rest of the Market.</p>'
            '<p><strong>Best owner move:</strong> Check three levers before lowering rent again: (1) improve aisle lighting and sightlines, '
            '(2) move a high-demand collector vendor, such as vinyl, tools or cast iron, into the annex anchor spot, and (3) promote that zone in Treasure Route.</p>'
            '<h2>Module 2A complete</h2><p>Your floor plan is now set up for steady rent and full-floor traffic. Next, take Module 3A: 10-Second POS Checkouts, Automated Splits and Owner KPIs.</p>'},
    ],
    'quiz': {
        'intro': 'Answer 8 questions. You need 80% to pass.',
        'questions': [
            {'q': 'Why does a flat rate per square foot across the whole building lose money?', 'options': [
                'It undercharges prime front booths and makes back-wall booths hard to rent',
                'It is against most state laws', 'It makes rent invoices harder to send'], 'answer': 0,
             'why': 'Front booths get far more traffic than back corners, so one rate leaves money on the table in front and overprices the back.'},
            {'q': 'Which space belongs in Tier 1: Prime / Anchor?', 'options': [
                'A rear alcove off the main loop', 'The first 25 feet inside the main entrance', 'A mezzanine corner'], 'answer': 1,
             'why': 'The entrance decompression zone, main cross-aisles and end caps get the most eyes.'},
            {'q': 'What is a typical Tier 3: Value / Destination rate compared with the base rate?', 'options': [
                '15% to 25% above', 'The same as base', '10% to 15% below'], 'answer': 2,
             'why': 'A lower rate makes back spaces attractive to new vendors and to furniture dealers whose large pieces draw shoppers in.'},
            {'q': 'How far apart should booths with the same main category be?', 'options': [
                'Side by side, so shoppers can compare', 'At least 3 to 4 booths, or one full aisle', 'On different floors only'], 'answer': 1,
             'why': 'Spacing them out makes shoppers walk the whole building and stops vendors competing on identical stock.'},
            {'q': 'Where should destination categories like cast iron, vinyl and tools go?', 'options': [
                'Next to the register', 'In the middle and back third of the floor', 'Outside the building'], 'answer': 1,
             'why': 'Collectors walk past many booths to reach them, which raises multi-booth baskets.'},
            {'q': 'What is a sensible soft cap for low-ticket craft and resale categories?', 'options': [
                'About 15% to 20% of floor space', 'About 50% of floor space', 'No cap is needed'], 'answer': 0,
             'why': 'A cap protects revenue per square foot and keeps the Market a treasure-hunt destination.'},
            {'q': 'What is the first step in the dead-zone rescue playbook?', 'options': [
                'Lower the rent in that corner', 'Walk a busy Saturday and mark where shoppers turn back', 'Move the register'], 'answer': 1,
             'why': 'You need to find the exact loop break before you can fix it.'},
            {'q': 'The back annex has 35% higher vendor turnover. What should you check before lowering rent again?', 'options': [
                'Lighting and sightlines, a collector anchor in the annex, and a Treasure Route promotion for the zone',
                'Only the rent amount', 'Whether to close the annex'], 'answer': 0,
             'why': 'Traffic problems are usually path, anchor and promotion problems, not price problems.'},
        ],
    },
}

POS = {
    'title': '10-Second POS Checkouts, Automated Splits and Owner KPIs (Module 3A)',
    'mastery': 80,
    'pages': [
        {'title': 'Fast multi-vendor checkouts', 'html':
            '<p class="lead">End weekend register lines with barcode scanning, multi-vendor carts and clear front-desk rules.</p>'
            '<h2>By the end of Module 3A, you will be able to</h2><ul>'
            '<li>Ring up multi-vendor carts quickly at the front register using Treasure Route barcode tags.</li>'
            '<li>Set clear commission splits, card-fee rules and electronic vendor onboarding.</li>'
            '<li>Track five core Market KPIs to spot struggling booths early and measure the traffic Treasure Route brings you.</li></ul>'
            '<h2>Part 1: Speeding up multi-vendor checkouts</h2>'
            '<p>Unlike a single store, a flea market or antique mall register often rings up 12 items from 7 booths in one basket. Slow manual lookups create lines at the door and frustrate shoppers.</p>'
            + table(['Register step', 'Slow manual habit', '10-second Treasure Route habit'], [
                ['1. Item lookup', 'Flipping through vendor books or calling a booth holder to check an uncoded price.',
                 'Scan the Treasure Route barcode tag so the booth, vendor split and price load automatically.'],
                ['2. Multi-booth cart', 'Writing a paper slip for each booth and adding them up by hand.',
                 'Scan every item into one cart. The register groups totals by vendor behind the scenes on one receipt.'],
                ['3. Missing or damaged tag', 'Guessing a price or sending the shopper back across the building while the line waits.',
                 'Look the item up by booth on the register or a desk tablet, or apply your posted missing-tag rule.'],
                ['4. Tax and receipts', 'Working out sales tax or tax-exempt sales on paper.',
                 'Let the register calculate tax, note any tax-exempt certificate on the sale, and print or email the receipt.'],
            ])
            + tip('In Treasure Route', 'Vendors print barcode tags from Print Tags. Clerks unlock the register with their PIN and scan.')},
        {'title': 'Commission splits, card fees and onboarding', 'html':
            '<p class="lead">Replace end-of-month spreadsheet marathons with clear payout math, fee rules and fast vendor setup.</p>'
            '<h2>Part 2: Clean payouts and fee transparency</h2>'
            '<p>Payout disputes are one of the fastest ways to lose good booth holders. Set clear rules in your vendor agreement and let Treasure Route calculate splits the same way on every sale:</p>'
            + table(['Financial rule', 'Best practice for Market owners and cashiers'], [
                ['Commission and rent splits', 'Set each vendor\'s rent and commission terms in their agreement (for example rent only, lower rent plus 10% to 15% commission, or tiered volume splits) so settlements calculate without formula errors.'],
                ['Card processing fees', 'Choose one clear policy for the whole Market, such as absorbing fees into commission, splitting fees by share of the sale, or a legally compliant surcharge or cash discount, and state it in the vendor handbook.'],
                ['Electronic vendor onboarding', 'Collect the signed booth agreement, payout and tax details, category approval and booth tier online before a vendor moves in merchandise.'],
                ['Payout statements', 'Give vendors an itemized settlement showing gross sales, commission, adjustments and net payout, so they trust the numbers every cycle.'],
            ])
            + tip('Time saver', 'Setting your commission and card-fee rules once removes hours of month-end reconciliation and stops "Why was my check $18 short?" questions at the front desk.')},
        {'title': 'The five Market Owner KPIs', 'html':
            '<p class="lead">Track the five numbers that protect occupancy, grow multi-booth baskets and catch at-risk vendors early.</p>'
            '<h2>Part 3: Review these monthly in your Market Owner dashboard</h2>'
            + table(['Owner KPI', 'How it is measured', 'What to look for and when to act'], [
                ['Booth occupancy rate', 'Occupied sq. ft. ÷ total rentable sq. ft.', 'Aim for 95% or more. If prime spaces sit empty or the waitlist shrinks, review tier pricing, aisle flow and local outreach.'],
                ['Revenue per sq. ft.', 'Total Market sales ÷ total rentable sq. ft.', 'Shows strong rows and weak zones so you can adjust booth tiers and category placement.'],
                ['Multi-booth basket rate', 'Sales with items from 2 or more vendors ÷ all sales', 'Target 35% or more. A rising rate means shoppers explore across aisles instead of grabbing one item and leaving.'],
                ['Vendor at-risk ratio', 'Share of booths with net sales below about 1.5 times monthly rent', 'An early warning. Offer a booth review or a 60-day stock rotation check before a struggling vendor quits.'],
                ['Route-attributed traffic', 'Treasure Route route adds, Market follows, Booth Bingo plays and booth-deal redemptions', 'Shows how many regional treasure hunters your listing, deals and events bring through the door.'],
            ])},
        {'title': 'Owner decisions', 'html':
            '<p class="lead">Two real situations and the best owner move for each.</p>'
            '<h2>Scenario 1: A booth barely covering rent</h2>'
            '<p>A vendor has been in a mid-floor booth for two months and has barely cleared 1.1 times their monthly rent, even though Saturday traffic looks healthy.</p>'
            '<p><strong>Best owner move:</strong> Flag the booth as at risk now. Walk the space to check sightlines, lighting, price tags and stock older than 60 days, '
            'and point the vendor to the merchandising and restock vendor courses.</p>'
            '<h2>Scenario 2: Six items, four booths, one card</h2>'
            '<p>A shopper has 6 items from 4 booths and asks to pay all at once with one card.</p>'
            '<p><strong>Best owner move:</strong> Scan all 6 barcode tags into one cart. The shopper pays once, and Treasure Route records each booth\'s share automatically.</p>'
            '<h2>Track A complete</h2><p>You have finished the Market Owner track. Encourage your booth vendors to complete the vendor courses so your whole floor runs on the same playbook.</p>'},
    ],
    'quiz': {
        'intro': 'Answer 8 questions. You need 80% to pass.',
        'questions': [
            {'q': 'What loads automatically when a clerk scans a Treasure Route barcode tag?', 'options': [
                'The booth, vendor split and price', 'Only the price', 'The shopper\'s address'], 'answer': 0,
             'why': 'The tag ties the item to its booth and vendor terms, so no lookup is needed.'},
            {'q': 'A shopper has items from several booths. How should the clerk ring them up?', 'options': [
                'A separate sale for each booth', 'One cart and one payment; the register splits totals by vendor', 'Write paper slips and add them by hand'], 'answer': 1,
             'why': 'One cart is fastest for the shopper, and the split is tracked behind the scenes.'},
            {'q': 'An item has a missing tag and there is a line. What is the best move?', 'options': [
                'Guess a price', 'Send the shopper back to the booth', 'Look the item up by booth on the register or tablet, or apply your posted missing-tag rule'], 'answer': 2,
             'why': 'A quick lookup or a clear rule keeps the line moving without guessing.'},
            {'q': 'What is the best way to handle card processing fees?', 'options': [
                'Decide case by case at month end', 'Pick one clear policy for the whole Market and put it in the vendor handbook', 'Never tell vendors about fees'], 'answer': 1,
             'why': 'One written policy prevents payout disputes.'},
            {'q': 'What should a vendor\'s payout statement show?', 'options': [
                'Only the net payout', 'Gross sales, commission, adjustments and net payout', 'Only the rent owed'], 'answer': 1,
             'why': 'Itemized statements build trust in the numbers.'},
            {'q': 'How is the multi-booth basket rate measured?', 'options': [
                'Sales with items from 2 or more vendors ÷ all sales', 'Total sales ÷ square feet', 'Occupied booths ÷ all booths'], 'answer': 0,
             'why': 'It shows whether shoppers explore across aisles; the target is 35% or more.'},
            {'q': 'When is a vendor considered at risk?', 'options': [
                'When net sales fall below about 1.5 times monthly rent', 'When they miss one weekend', 'When they add new stock'], 'answer': 0,
             'why': 'Below about 1.5 times rent, a vendor is likely to leave unless something changes.'},
            {'q': 'What is a healthy booth occupancy rate to aim for?', 'options': [
                '50% or more', '75% or more', '95% or more'], 'answer': 2,
             'why': 'Below 95%, review tier pricing, aisle flow and outreach.'},
        ],
    },
}

INV = {
    'title': 'Adding Your Items to Inventory (Storefront Owners)',
    'mastery': 80,
    'pages': [
        {'title': 'Why tag your items', 'html':
            '<p class="lead">Tagged items ring up at your Market\'s front counter, and every sale is credited to your account automatically.</p>'
            '<h2>By the end of this course, you will be able to</h2><ul>'
            '<li>Add items to your Treasure Route inventory with a clear name, price, quantity and category.</li>'
            '<li>Fix a price with Edit, and take an item off the floor with Remove.</li>'
            '<li>Print barcode tags and attach them so the clerk can scan them.</li></ul>'
            + table(['Without tags', 'With Treasure Route tags'], [
                ['The clerk looks up prices in a binder or calls you.', 'The clerk scans the tag and the price, booth and your split load at once.'],
                ['Sales are added up by hand at month end.', 'Each sale is credited to your account as it happens.'],
                ['Price changes get lost between handwritten tags.', 'You change the price once, then reprint the tag.'],
            ])
            + tip('Before you start', 'Look for <strong>Tagged items</strong> under Items &amp; Deals in My Storefront. If it is missing, ask your Market owner to turn on inventory for your booth.')},
        {'title': 'Watch: add items and print tags', 'html':
            '<p class="lead">A 2-minute narrated walkthrough. Turn your sound on, or read the steps below the video.</p>'
            '<video controls preload="metadata" poster="inventory-poster.jpg" width="100%" style="max-width:100%;border-radius:10px;background:#0D403C" aria-describedby="vt">'
            '<source src="adding-items-to-inventory.mp4" type="video/mp4">Your browser cannot play this video. The steps are written out below.</video>'
            '<h2 id="vt">What the video shows</h2><ol>'
            '<li>Open <strong>My Storefront</strong>, choose <strong>Items &amp; Deals</strong>, then <strong>Tagged items</strong>. Your vendor code starts every tag number.</li>'
            '<li>Type the item name the way a shopper would search for it, then the price.</li>'
            '<li>Add the quantity and a category. Use the same category name every time. A short description is optional.</li>'
            '<li>Leave <strong>Charge sales tax</strong> on unless your Market tells you otherwise. Tick <strong>Consignment item</strong> only if the piece belongs to someone else.</li>'
            '<li>Click <strong>Add item</strong>. Treasure Route gives it a tag number: your vendor code, then a count (for example RR-0008). Add the rest of your stock the same way.</li>'
            '<li>To change a price, click <strong>Edit</strong>, update it and click <strong>Save item</strong>. The tag number stays the same; reprint the tag.</li>'
            '<li>Tick the new items and click <strong>Print tags</strong>. Choose tags per item, click <strong>Print</strong>, and print at 100% scale. Tags are 2 × 1 inch, three across on letter paper.</li>'
            '<li>Attach each tag where the clerk can scan it. When the item sells, it moves to <strong>Sold</strong> and the sale is credited to you.</li></ol>'},
        {'title': 'Tips for clean inventory', 'html':
            '<p class="lead">Small habits that keep your sales accurate and your booth easy to shop.</p>'
            + table(['Habit', 'Why it matters'], [
                ['Name items the way shoppers search ("Cast iron skillet, Griswold No. 8").', 'Clerks find untagged items faster, and your reports make sense.'],
                ['Use the same category names every time (Kitchen, not kitchen or Kitchenware).', 'Your sales reports and the Market\'s pricing guide group items correctly.'],
                ['Tag every piece before it goes on the floor.', 'An untagged item slows the line and can be credited to the wrong booth.'],
                ['Reprint the tag after any price change.', 'The scanned price always matches the sticker the shopper saw.'],
                ['Use <strong>Remove</strong> when you take an item home.', 'It stops ringing up at checkout and leaves your list accurate.'],
                ['Put the tag where it is easy to reach and won\'t damage the item.', 'Use a string tag on fragile or painted pieces instead of a sticker.'],
            ])
            + tip('Consignment', 'Tick Consignment item only for pieces you sell on behalf of someone else, so the Market\'s settlement reports treat them correctly.')},
    ],
    'quiz': {
        'intro': 'Answer 6 questions. You need 80% to pass.',
        'questions': [
            {'q': 'Where do you add items to your inventory?', 'options': [
                'My Storefront → Items & Deals → Tagged items', 'Account → Settings', 'The Market\'s front counter'], 'answer': 0,
             'why': 'Tagged items is where your inventory and tags live.'},
            {'q': 'What does a tag number like RR-0008 start with?', 'options': ['The date', 'Your vendor code', 'The booth rent'], 'answer': 1,
             'why': 'Your vendor code, then a count, so every sale is credited to you.'},
            {'q': 'You change an item\'s price from $85 to $79. What else should you do?', 'options': [
                'Nothing', 'Delete the item and add it again', 'Reprint the tag so the price matches'], 'answer': 2,
             'why': 'The tag number stays the same, but the printed price must match.'},
            {'q': 'When should you tick Consignment item?', 'options': [
                'For every item', 'Only when the piece belongs to someone else', 'Only for items over $100'], 'answer': 1,
             'why': 'Consignment marks items you sell on someone else\'s behalf.'},
            {'q': 'What scale should you print tags at?', 'options': ['Fit to page', '100%', '50%'], 'answer': 1,
             'why': 'At 100% the 2 × 1 inch tags print at the right size for scanning.'},
            {'q': 'You take an item home from your booth. What should you do in Treasure Route?', 'options': [
                'Click Remove so it no longer rings up', 'Leave it in the list', 'Change the price to $0'], 'answer': 0,
             'why': 'Remove takes it off the floor so your list stays accurate.'},
        ],
    },
}


def write(folder, course):
    d = ROOT / folder
    d.mkdir(exist_ok=True)
    title = course['title'].replace("'", "\\'")
    js = ("window.COURSE = {\n"
          f"  title: '{title}',\n"
          f"  mastery: {course['mastery']},\n"
          f"  pages: {json.dumps(course['pages'], ensure_ascii=False, indent=2)},\n"
          f"  quiz: {json.dumps(course['quiz'], ensure_ascii=False, indent=2)}\n"
          "};\n")
    (d / 'content.js').write_text(js, encoding='utf-8')
    print('wrote', d / 'content.js')


write('floor-mapping-2a', FLOOR)
write('pos-splits-kpis-3a', POS)
write('storefront-inventory', INV)

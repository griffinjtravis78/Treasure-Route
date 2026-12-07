"""Write content.js for the four operations courses: clerk checkout, vendor settlements, vendors/agreements/rent, Storefront basics."""
import importlib.util, json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent / 'training-samples'


def table(head, rows):
    h = ''.join(f'<th scope="col">{c}</th>' for c in head)
    b = ''.join('<tr>' + ''.join(f'<td>{c}</td>' for c in r) + '</tr>' for r in rows)
    return f'<table><thead><tr>{h}</tr></thead><tbody>{b}</tbody></table>'


def tip(label, text):
    return f'<p class="callout"><strong>{label}:</strong> {text}</p>'


def video(file, poster, minutes, steps):
    return (f'<p class="lead">A {minutes}-minute narrated walkthrough. Turn your sound on, or read the steps below the video.</p>'
            f'<video controls preload="metadata" poster="{poster}" width="100%" style="max-width:100%;border-radius:10px;background:#0D403C" aria-describedby="vt">'
            f'<source src="{file}" type="video/mp4">Your browser cannot play this video. The steps are written out below.</video>'
            '<h2 id="vt">What the video shows</h2><ol>' + ''.join(f'<li>{s}</li>' for s in steps) + '</ol>')


def q(text, options, answer, why):
    return {'q': text, 'options': options, 'answer': answer, 'why': why}


CHECKOUT = {
    'title': 'Ringing Up a Sale, Start to Finish',
    'mastery': 80,
    'pages': [
        {'title': 'How a sale works', 'html':
            '<p class="lead">Every sale you ring credits the right vendor, marks tagged items sold and keeps the cash drawer honest.</p>'
            '<h2>By the end of this course, you will be able to</h2><ul>'
            '<li>Scan or type tags, ring items that have no tag, and apply approved discounts.</li>'
            '<li>Look up a rewards member, take cash or card, and give the right change.</li>'
            '<li>Handle a tag that will not ring up, and know when to call a manager.</li></ul>'
            + table(['Part of the tag', 'What it means'], [
                ['<strong>12-1</strong>-0042', 'The vendor code: booth 12, first vendor in that booth. A second vendor sharing booth 12 is 12-2.'],
                ['12-1-<strong>0042</strong>', 'That vendor\'s item number. No two tags at the Market ever share a number.'],
            ])
            + tip('Why it matters', 'The sale is credited to the vendor recorded on the item, so ringing the tag is always safer than typing an item in by hand.')},
        {'title': 'Watch: ringing up a sale', 'html': video('ringing-up-a-sale.mp4', 'ringing-up-a-sale-poster.jpg', 2, [
            'Open <strong>Checkout</strong>. On a register, sign in with your PIN first.',
            'Scan each tag, or type the tag number and press <strong>Add</strong>. Markdowns fill in by themselves.',
            'No tag? Use <strong>Item without a tag</strong>: pick the vendor, describe it, enter the price, <strong>Add to cart</strong>.',
            'Type an approved discount in that line\'s <strong>Discount ($)</strong> box.',
            'Rewards: type the phone number, <strong>Find</strong>, tick <strong>Use reward</strong> when one is ready.',
            'Cash: choose <strong>Cash</strong>, type what they gave you, and give the change shown.',
            '<strong>Complete sale</strong>, print the receipt if wanted, then <strong>New sale</strong>.',
            'Card: choose <strong>Card</strong>, run it on the reader, and complete only after it is approved.',
            'A tag that is sold, on hold or not found will not ring. Set it aside and call a manager.'])},
        {'title': 'Payments and change', 'html':
            '<p class="lead">Take payment the same way every time so the drawer balances at closing.</p>'
            + table(['Customer pays with', 'Do this'], [
                ['Cash', 'Choose Cash, type the amount handed to you (or tap Exact), count the change back from the total.'],
                ['Card', 'Choose Card, run it on the card reader, wait for Approved, then Complete sale.'],
                ['Check', 'Choose Check and follow your Market\'s check rules (ID, phone number).'],
                ['Gift card', 'Type the card number and Apply. Any amount still due is paid another way.'],
                ['Rewards', 'Find the member by phone; tick Use reward. Vendors are still paid in full.'],
            ])
            + tip('Never', 'Never complete a card sale before the reader approves it, and never ring a tagged item as a no-tag item to get around a message.')},
        {'title': 'When something goes wrong', 'html':
            '<p class="lead">Most problems have a simple fix. Some need a manager.</p>'
            + table(['What you see', 'What to do'], [
                ['"Already sold"', 'The tag was rung before. Set the item aside and call a manager.'],
                ['"On hold for a customer"', 'Someone has it on hold or layaway. Do not sell it.'],
                ['"No item with tag…"', 'Check the number you typed. If it is right, set it aside for a manager.'],
                ['"…has left this Market"', 'That vendor has moved out. The sale cannot be credited to them at the counter. Call a manager.'],
                ['Wrong item or price after the sale', 'Clerks cannot void. Note the sale number under Your recent sales and ask a manager.'],
            ])},
    ],
    'quiz': {'intro': 'Answer 8 questions. You need 80% to pass.', 'questions': [
        q('What does 12-1 in the tag 12-1-0042 mean?', ['The price is $12.10', 'Booth 12, first vendor in that booth', 'Aisle 12, shelf 1'], 1, 'Vendor codes come from the booth number; a second vendor sharing booth 12 is 12-2.'),
        q('An item has no tag. What must you always pick?', ['The vendor it came from', 'A discount', 'The customer\'s name'], 0, 'Without a vendor, the sale cannot be credited to anyone.'),
        q('A tag says "already sold". What do you do?', ['Ring it as a no-tag item', 'Set it aside and call a manager', 'Give it away'], 1, 'Never work around the message.'),
        q('When do you click Complete sale on a card payment?', ['Before running the card', 'After the reader says Approved', 'Whenever the customer asks'], 1, 'Completing before approval records money that may never arrive.'),
        q('The customer uses a rewards reward. Who pays for it?', ['The vendor', 'The Market', 'The clerk'], 1, 'Vendors are still credited the full sale.'),
        q('Where do approved discounts go?', ['In the line\'s Discount ($) box', 'In the receipt message', 'Nowhere; just charge less cash'], 0, 'That keeps the vendor\'s share and the drawer correct.'),
        q('You made a mistake on a completed sale. What now?', ['Void it yourself', 'Note the sale number and ask a manager', 'Ring it again'], 1, 'Only managers can void sales.'),
        q('A message says the vendor "has left this Market". Why can\'t you ring it?', ['The item is free', 'The sale cannot be credited to a vendor who moved out', 'The register is locked'], 1, 'A manager settles it with the former vendor so it never lands on someone else\'s account.'),
    ]},
}

SETTLE = {
    'title': 'Vendor Settlements and Month-End',
    'mastery': 80,
    'pages': [
        {'title': 'From sale to vendor payout', 'html':
            '<p class="lead">Sales wait for settlement, settlement credits each vendor\'s account, and a payout records the money you send.</p>'
            + table(['Step', 'Where', 'What happens'], [
                ['1. Sale', 'Checkout', 'Each tagged item is credited to its vendor as a pending sale.'],
                ['2. Waiting', 'Rent &amp; ledger → Balances', 'You and the vendor see sales since the last settlement, your commission and their share.'],
                ['3. Settle', 'Sales &amp; Inventory → Vendor settlements', 'Each vendor\'s share is credited to their account and nets against rent.'],
                ['4. Pay', 'Rent &amp; ledger → Record payout', 'When their share is more than they owe, you pay them and record it.'],
            ])
            + tip('Commission', 'Each vendor\'s rate comes from their own rental agreement. The default in Checkout settings fills in new agreements and covers vendors with no agreement.')},
        {'title': 'Watch: settlements and month-end', 'html': video('vendor-settlements-month-end.mp4', 'vendor-settlements-month-end-poster.jpg', 2, [
            'Open <strong>Vendor management → Rent &amp; ledger</strong>. <strong>Vendor sales to settle</strong> is every vendor\'s waiting share.',
            'In <strong>Balances</strong>, each vendor shows sales since the last settlement and where they will stand after settling.',
            'Open <strong>Sales &amp; Inventory → Vendor settlements</strong> and pick the period. <strong>Through</strong> stops at yesterday.',
            'Check each line: items, sales, commission and the vendor\'s share.',
            'Void any wrong sale in <strong>Sales</strong> first. Settled sales cannot be voided.',
            'Click <strong>Settle</strong> and confirm. Past settlements keeps the record.',
            'Back in Rent &amp; ledger, click <strong>Record payout</strong>, add the check number, and Save.',
            'Month-end: <strong>Post rent</strong> for the new month and <strong>Download CSV</strong> for your books.'])},
        {'title': 'A month-end checklist', 'html':
            '<p class="lead">Do these in order on the first business day of the month.</p><ol>'
            '<li>Fix last month\'s mistakes: void wrong sales in Sales &amp; Inventory → Sales.</li>'
            '<li>Settle the period through the last day of the month.</li>'
            '<li>Record a payout for every vendor showing <em>You owe them</em> as you pay them.</li>'
            '<li>Post rent for the new month (it never charges a month twice).</li>'
            '<li>Record rent payments as they come in, with the check number in the memo.</li>'
            '<li>Download the ledger CSV, or use Money → Accounting export, for your bookkeeper.</li></ol>'
            + tip('Transparency', 'Vendors see their own pending sales, settlements and balance on their Rent &amp; agreement and My sales pages. Settling on a steady schedule builds trust.')},
    ],
    'quiz': {'intro': 'Answer 7 questions. You need 80% to pass.', 'questions': [
        q('Where do you see what each vendor has waiting before you settle?', ['Rent & ledger → Balances', 'Checkout settings', 'Market profile'], 0, 'Sales since last settlement shows sales, commission and their share.'),
        q('Why must you void wrong sales before settling?', ['Settled sales can no longer be voided', 'Voids are free only before noon', 'It changes the tax rate'], 0, 'Settlement locks those sales.'),
        q('Where does a vendor\'s commission rate come from?', ['Their rental agreement', 'The clerk', 'The shopper'], 0, 'The default only fills new agreements and covers vendors with no agreement.'),
        q('What does settling do?', ['Credits each vendor\'s share to their account', 'Sends money to their bank automatically', 'Deletes the sales'], 0, 'You record a payout when you actually pay them.'),
        q('Why can\'t the Through date be today?', ['Today\'s sales wait until the day is closed', 'Stripe is closed', 'It is a bug'], 0, 'Settle complete days only.'),
        q('A vendor shows "You owe them $64.64". What do you do when you pay them?', ['Record payout with the check number', 'Post rent again', 'Nothing'], 0, 'Recording keeps their account matching what you paid.'),
        q('How often can rent be posted for the same month?', ['Once; posting twice never charges twice', 'As often as you like, each adds a charge', 'Only by Treasure Route'], 0, 'It is safe to press twice.'),
    ]},
}

VENDORS = {
    'title': 'Vendors, Agreements and Rent',
    'mastery': 80,
    'pages': [
        {'title': 'Setting up a vendor', 'html':
            '<p class="lead">One place for each vendor: who they are, their space, their signed agreement, their rent and their documents.</p>'
            + table(['Step', 'Where'], [
                ['Add the vendor and link their Treasure Route Storefront', 'Vendor management → Vendors'],
                ['Make sure their space is set up with a size and rate', 'Spaces'],
                ['Create their rental agreement', 'Agreements → New rental agreement'],
                ['Send the agreement for signature; countersign', 'Agreements → Signatures'],
                ['Post rent and record payments', 'Rent &amp; ledger'],
                ['Keep permits and insurance current', 'Documents'],
            ])
            + tip('Link the Storefront', 'Linking their Storefront is what lets a vendor see their own rent, sales and agreement, and sign online.')},
        {'title': 'Watch: vendors, agreements and rent', 'html': video('vendors-agreements-rent.mp4', 'vendors-agreements-rent-poster.jpg', 2, [
            'Vendors: add the vendor and link <strong>their Treasure Route Storefront</strong>. Waitlist holds people waiting for a space.',
            'Spaces: each booth has a size and monthly rate.',
            'Agreements: fill in <strong>New rental agreement</strong>. The booth number becomes their tag code, like 14-1.',
            'Agreement templates: start from the standard agreement and insert fill-in fields.',
            'Signatures: <strong>Prepare &amp; send</strong>, check the preview, <strong>Send for signature</strong>. The text is locked once sent.',
            'When the vendor signs, click <strong>Countersign</strong>, tick the consent box, type your full legal name.',
            'The signed copy shows both signatures and a signature record. Print or save it as a PDF.',
            'Rent &amp; ledger: <strong>Post rent for this month</strong> and record payments.',
            'Documents: the signed agreement is filed with permits and insurance.'])},
        {'title': 'Booth codes and shared booths', 'html':
            '<p class="lead">Vendor codes come from the booth number, so tags tell everyone where an item lives.</p>'
            + table(['Situation', 'Code'], [
                ['One vendor in booth 12', '12-1 (tags 12-1-0001 and up)'],
                ['A second vendor sharing booth 12', '12-2'],
                ['A vendor moves out of booth 12 and a new vendor moves in', 'The new vendor gets 12-2 until the old vendor has nothing left on the floor and no unsettled sales; then 12-1 can be reused. Tag numbers never repeat.'],
            ])
            + tip('Guardrail', 'Sales are always credited to the vendor recorded on the item, never by the code printed on the tag. Checkout refuses sales for a vendor who has left, so nothing lands on someone else\'s account.')},
        {'title': 'E-signing done right', 'html':
            '<ul><li>Build your template once; each vendor\'s copy fills in their rent, booth, dates, deposit, commission and late fee.</li>'
            '<li>Change a vendor\'s copy before sending if you agreed on something different.</li>'
            '<li>Once sent, the text is locked. A change means sending a new version; the old one is withdrawn.</li>'
            '<li>The vendor signs first from their Storefront dashboard, then you countersign.</li>'
            '<li>Each signature records the typed name, date and time, device and a fingerprint of the exact text.</li></ul>'},
    ],
    'quiz': {'intro': 'Answer 8 questions. You need 80% to pass.', 'questions': [
        q('Why link a vendor\'s Treasure Route Storefront?', ['So they can see their records and sign online', 'To charge them twice', 'It is required for the map only'], 0, 'Without the link, they cannot sign or see their account.'),
        q('Booth 12 already has vendor 12-1. A second vendor shares the booth. Their code?', ['12-2', '12-1', '13-1'], 0, 'Shared booths count up: 12-1, 12-2.'),
        q('A vendor leaves booth 12 mid-month with items still on the floor. What code does the new vendor get?', ['12-1 right away', 'The next free code, like 12-2', 'No code until next month'], 1, 'A code is reused only once the former vendor is cleared.'),
        q('A vendor who left has a tagged item rung up. Whose account does it go to?', ['The new vendor in that booth', 'Nobody; checkout refuses it and a manager handles it', 'The Market owner'], 1, 'Sales never move to someone else\'s account.'),
        q('What happens to the agreement text after you send it?', ['It is locked; a change needs a new version', 'The vendor can edit it', 'It disappears'], 0, 'The fingerprint proves which text was signed.'),
        q('Who signs first?', ['The vendor, then you countersign', 'You, then the vendor', 'Treasure Route'], 0, 'Countersign appears after the vendor signs.'),
        q('Where is the fully signed agreement filed?', ['Documents', 'Inbox only', 'Checkout settings'], 0, 'With permits and insurance.'),
        q('What does Post rent for this month do?', ['Adds one rent charge per active agreement, never twice', 'Charges every vendor\'s card', 'Settles sales'], 0, 'It is safe to press more than once.'),
    ]},
}

STOREFRONT = {
    'title': 'Your Storefront in 15 Minutes',
    'mastery': 80,
    'pages': [
        {'title': 'What your Storefront does for you', 'html':
            '<p class="lead">Your Storefront puts your booth on the shopper map, shows your best finds, and keeps your rent, sales and agreement in one place.</p>'
            + table(['Workspace', 'Use it to'], [
                ['Today', 'See what needs you, like an agreement to sign'],
                ['Items &amp; Deals', 'Post items, run offers, tag inventory, follow My sales'],
                ['Customers', 'Reviews, followers and shopper messages'],
                ['Money', 'Subscription, invoices, Rent &amp; agreement'],
                ['My booth', 'Profile, categories and help'],
            ])},
        {'title': 'Watch: your Storefront in 15 minutes', 'html': video('your-storefront.mp4', 'your-storefront-poster.jpg', 2, [
            '<strong>Today</strong> lists what needs you. Tap <strong>Review and sign</strong> for a new rental agreement.',
            'Read the whole agreement. Ask for a corrected version before signing if anything is wrong.',
            'Tick the consent box, type your full legal name, and tap <strong>Sign agreement</strong>.',
            '<strong>My booth → Profile</strong>: write a description and tick your categories.',
            '<strong>Items &amp; Deals → Items</strong>: pick a tagged item and the title and price fill in. Post it.',
            'Linked items come off your Storefront automatically when they sell at the counter.',
            '<strong>Sales &amp; discounts</strong>: publish an offer shoppers see on your page and the map.',
            '<strong>My sales</strong>: every tagged item sold, with what is waiting for settlement.',
            '<strong>Money → Rent &amp; agreement</strong>: balance, sales waiting, and your signed agreement.'])},
        {'title': 'Habits that sell', 'html':
            '<ul><li>Post 10 to 20 of your best items and rotate them weekly.</li>'
            '<li>Link posted items to their tags so sold items never stay listed.</li>'
            '<li>Run an offer on slow weekends, and answer shopper messages within a day.</li>'
            '<li>Check My sales each week: what sells, what sits, what to reprice.</li>'
            '<li>Your tag code is your booth number, like 12-1. Every tag credits you, even if you share the booth.</li></ul>'
            + tip('Your money', 'Sales wait for the Market\'s next settlement, then your share is credited against rent. Rent &amp; agreement shows where you will stand after settling.')},
    ],
    'quiz': {'intro': 'Answer 7 questions. You need 80% to pass.', 'questions': [
        q('Where do you sign your rental agreement?', ['Money → Rent & agreement (or Review and sign on Today)', 'Customers → Messages', 'The Market\'s checkout'], 0, 'Today links straight to it.'),
        q('The rent on your agreement is wrong. What do you do?', ['Sign anyway', 'Ask the Market to send a corrected version first', 'Edit it yourself'], 1, 'Signed text is locked.'),
        q('Why link a posted item to its tag?', ['It comes off your Storefront automatically when it sells', 'It doubles the price', 'It hides it from shoppers'], 0, 'No more listings for items already sold.'),
        q('What helps shoppers find you on the map?', ['Description and categories', 'A longer booth number', 'Deleting old reviews'], 0, 'Categories power map search.'),
        q('Where do you see each item sold at the counter?', ['My sales', 'Profile', 'Invoices'], 0, 'It updates as sales happen.'),
        q('You share booth 12 with another vendor. Your code is 12-2. Whose account does your 12-2 tag credit?', ['Yours', 'The other vendor\'s', 'The Market\'s'], 0, 'Every tag credits the vendor recorded on the item.'),
        q('When is your share of sales added to your account?', ['When the Market settles with vendors', 'Instantly at the counter', 'Once a year'], 0, 'Rent & agreement shows what is waiting.'),
    ]},
}


def write(folder, course):
    d = ROOT / folder
    d.mkdir(exist_ok=True)
    js = ("window.COURSE = {\n"
          f"  title: '{course['title']}',\n"
          f"  mastery: {course['mastery']},\n"
          f"  pages: {json.dumps(course['pages'], ensure_ascii=False, indent=2)},\n"
          f"  quiz: {json.dumps(course['quiz'], ensure_ascii=False, indent=2)}\n"
          "};\n")
    (d / 'content.js').write_text(js, encoding='utf-8')
    print('wrote', d / 'content.js')


write('clerk-checkout', CHECKOUT)
write('vendor-settlements', SETTLE)
write('vendors-agreements-rent', VENDORS)
write('storefront-basics', STOREFRONT)

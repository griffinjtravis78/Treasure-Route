import type { ReactNode } from 'react'
import { Link, useParams } from 'react-router-dom'
import { BILLING_FROM, PRICES, SETUP_FEE } from '../lib/config'

export const LEGAL_VERSION = '2026-12-v1'
const EFFECTIVE = 'December 5, 2026'
const HELP = <a href="mailto:help@mytreasureroute.com">help@mytreasureroute.com</a>
const ADDRESS = BILLING_FROM.address || '[mailing address to be added]'

type Doc = { title: string; body: ReactNode }

/** Terms of Service, Privacy Policy and Official Game Rules. DRAFTS: have an attorney review before launch. */
export default function Legal() {
  const { doc } = useParams()
  const d = DOCS[doc ?? ''] as Doc | undefined
  if (!d) return <p>Page not found. <Link to="/">Back to the map</Link></p>
  return (
    <article className="card stack legal" style={{ maxWidth: 780, margin: '0 auto' }}>
      <span className="pill grey">Draft · version {LEGAL_VERSION} · for attorney review</span>
      <h1 style={{ margin: 0 }}>{d.title}</h1>
      <p className="small muted" style={{ margin: 0 }}>Effective {EFFECTIVE}</p>
      {d.body}
      <p className="small muted">Related: <Link to="/legal/terms">Terms of Service</Link> · <Link to="/legal/privacy">Privacy Policy</Link> · <Link to="/legal/rules">Official Game Rules</Link> · <Link to="/legal/stops-agreement">Stops gift agreement</Link></p>
    </article>
  )
}

const DOCS: Record<string, Doc> = {
  terms: {
    title: 'Terms of Service',
    body: <>
      <p>These terms are an agreement between you and <strong>Simmons &amp; Griffin Ventures</strong>, doing business as Treasure Route ("Treasure Route," "we," "us"). They cover the Treasure Route website and app at mytreasureroute.com (the "Service"). By creating an account or using the Service, you agree to them.</p>

      <h2>1. Who can use Treasure Route</h2>
      <ul>
        <li>You must be at least 13 years old to create an account. If you are under 18, a parent or guardian must agree to these terms for you.</li>
        <li>You must be 18 or older to win a game prize, to run a Market or Storefront account, or to buy anything from us.</li>
        <li>One person, one shopper account. Keep your password private; you are responsible for activity on your account.</li>
      </ul>

      <h2>2. What Treasure Route is</h2>
      <p>Treasure Route is a directory, route planner and games platform for flea markets, thrift stores, antique malls and the businesses near them. Markets, booths (Storefronts) and Stops Along the Way are independent businesses. They set their own prices, hours, policies and item availability, and they are responsible for what they sell and for their own listings. We do not sell items, and we are not a party to any sale between you and a seller.</p>

      <h2>3. Your content</h2>
      <ul>
        <li>You keep ownership of the ratings, photos and text you post. You give Treasure Route a non-exclusive, royalty-free license to show, copy and share that content in the Service and in promotions of the Service.</li>
        <li>Rate only places you have visited, and rate them honestly. A discount offered in the app for leaving a rating applies to any rating, good or bad. Do not rate your own business or a competitor, and do not post hateful, harassing, sexual or illegal content.</li>
        <li>We may remove content or suspend accounts that break these terms.</li>
      </ul>

      <h2>4. Messages</h2>
      <p>When you scan a Market's or booth's QR code or follow them, that seller can send you up to one message a week in your Treasure Route inbox, and you will get no more than three seller messages a week in total. Sellers never see your email address or phone number. You can turn off any sender, or all of them, in Account.</p>

      <h2>5. Games, coupons and prizes</h2>
      <p>The Saturday games follow the <Link to="/legal/rules">Official Game Rules</Link>. Coupons, deals and prizes are offered by the business named on them, have no cash value, and are subject to any limits shown on them. Check with the business that a prize is still valid before you buy anything with it.</p>

      <h2>6. Market and Storefront accounts</h2>
      <ul>
        <li><strong>Plans.</strong> Markets pay ${PRICES.marketMonthly} a month or ${PRICES.marketAnnual} a year. Storefronts pay ${PRICES.storefrontMonthly} a month or ${PRICES.storefrontAnnual} a year (founding vendors ${PRICES.storefrontFounding} a month). New accounts, and accounts returning after lapsing, pay a one-time setup fee (${SETUP_FEE.market.toFixed(2)} for Markets, ${SETUP_FEE.storefront.toFixed(2)} for Storefronts). Prices may change with 30 days' notice; changes start at your next renewal.</li>
        <li><strong>Billing.</strong> Payments are processed by Stripe. Plans renew automatically until you cancel. You can cancel at any time; service runs to the end of the period you paid for. Fees already paid are not refunded except where the law requires it.</li>
        <li><strong>Late payment.</strong> If a renewal fails, your listing is hidden from shoppers after the due date and you have 7 days to pay. After that the account lapses and the setup fee applies again.</li>
        <li><strong>Listings.</strong> You must have the right to list your business and everything you post about it. Sales, discounts and offers you post must be real and honored as stated. You are responsible for your own sales taxes, licenses and business records.</li>
        <li><strong>Booths.</strong> A Market can give a vendor a permission code to open a Storefront under that Market. Each Storefront pays Treasure Route for its own listing, so a Market can remove a booth only after its service has ended.</li>
        <li><strong>Customer information.</strong> You may use shopper information we show you only to serve those shoppers through the Service. You may not export it, sell it or contact shoppers outside Treasure Route unless they gave you their information directly.</li>
      </ul>

      <h2>7. Things you may not do</h2>
      <p>Do not misuse the Service: no scraping or copying listings in bulk, no fake accounts, no attempts to get around game rules, location checks or security, no interfering with the Service, and no use that breaks the law.</p>

      <h2>8. Our content and name</h2>
      <p>The Treasure Route name, logo, design and software belong to Simmons &amp; Griffin Ventures. These terms do not give you any right to use them except to use the Service as intended.</p>

      <h2>9. No warranties</h2>
      <p>The Service is provided "as is." Listings, hours, items, prices and directions come from businesses and other sources and may be out of date. Always confirm before you travel. We do not promise the Service will be uninterrupted or error-free.</p>

      <h2>10. Limits on our responsibility</h2>
      <p>To the fullest extent the law allows, Treasure Route is not responsible for indirect or consequential losses, or for anything a Market, booth or Stop does or sells. Our total responsibility for any claim about the Service is limited to the greater of $100 or what you paid us in the 12 months before the claim.</p>

      <h2>11. Ending your account</h2>
      <p>You can delete your account at any time in Account. We may suspend or end accounts that break these terms. Sections that by their nature should continue (such as 3, 8, 9, 10 and 12) continue after an account ends.</p>

      <h2>12. Disputes</h2>
      <p>These terms are governed by the laws of the State of Missouri. Any dispute will be handled in the state or federal courts located in Missouri, unless the law of your state requires otherwise. Before filing a claim, please contact us at {HELP} so we can try to resolve it.</p>

      <h2>13. Changes</h2>
      <p>We may update these terms. If a change is significant, we will tell you in the app or by email before it takes effect. Using the Service after that means you accept the new terms.</p>

      <h2>14. Contact</h2>
      <p>Treasure Route, a division of Simmons &amp; Griffin Ventures · {ADDRESS} · {HELP}</p>
    </>,
  },

  privacy: {
    title: 'Privacy Policy',
    body: <>
      <p>This policy explains what information Treasure Route (Simmons &amp; Griffin Ventures) collects through mytreasureroute.com, how we use it and the choices you have. <strong>We do not sell your personal information.</strong></p>

      <h2>1. What we collect</h2>
      <div className="table-wrap"><table>
        <thead><tr><th>Information</th><th>From whom</th><th>Why</th></tr></thead>
        <tbody>
          <tr><td>Email, password (stored encrypted by our sign-in provider), first and last name</td><td>Everyone with an account</td><td>To create and secure your account</td></tr>
          <tr><td>Home city, state and zip</td><td>Shoppers who choose to add them</td><td>To show nearby Markets and plan routes</td></tr>
          <tr><td>Age confirmation (18 or older)</td><td>Shoppers</td><td>Prize eligibility</td></tr>
          <tr><td>QR scans: which Market or booth, and when</td><td>Shoppers who scan</td><td>Games, wallet coupons, seller follows and reports</td></tr>
          <tr><td>Your device's location, only at the moment you scan during a game</td><td>Shoppers who allow it</td><td>To confirm you are at the Market. We check it and do not store it.</td></tr>
          <tr><td>Reviews, follows, saved routes, wallet items, inbox messages, help requests</td><td>Shoppers and owners</td><td>To provide those features</td></tr>
          <tr><td>Business name, address, hours, photos, items, offers</td><td>Market and Storefront owners</td><td>Shown publicly in the directory</td></tr>
          <tr><td>Owner name, email, phone, sales tax number and EIN</td><td>Storefront owners</td><td>Private: seen only by the owner, their Market and Treasure Route staff</td></tr>
          <tr><td>Payment details</td><td>Owners who subscribe or buy ads</td><td>Handled by Stripe; we never see or store full card numbers</td></tr>
          <tr><td>Pages visited, sign-ups, game plays and which flyer or QR code brought you</td><td>All visitors</td><td>To understand what works and improve the app. Not used for outside advertising.</td></tr>
        </tbody>
      </table></div>

      <h2>2. Who sees it</h2>
      <ul>
        <li><strong>The public</strong> sees business listings and the average star ratings shoppers give. Your name is never shown with your rating.</li>
        <li><strong>Markets and booths</strong> you scan or follow see that you are a customer (your first name, last initial, home town and when you last visited) and can send you in-app messages. They never see your email or phone number.</li>
        <li><strong>Treasure Route staff</strong> see what they need to run the Service and answer help requests.</li>
        <li><strong>Service providers</strong> process data for us under their own security and privacy terms: Supabase (database and sign-in), Stripe (payments), GitHub Pages (hosting the website), Cloudflare (domain and email routing), OpenStreetMap (map images) and Google Fonts (lettering). When you open directions, Google Maps, Apple Maps or Waze receive your route.</li>
        <li><strong>The law.</strong> We share information when the law requires it, or to protect people from harm or fraud.</li>
        <li>If Simmons &amp; Griffin Ventures is sold or merges, information may move to the new owner under this policy.</li>
      </ul>

      <h2>3. Messages and your choices</h2>
      <ul>
        <li>Turn Treasure Route news on or off, and turn off any Market or booth that messages you, in <Link to="/account">Account</Link>.</li>
        <li>Location is only requested when you scan during a game. You can say no; you just cannot win a prize that requires being at the Market.</li>
        <li>Update your name and home area in Account at any time.</li>
      </ul>

      <h2>4. Deleting your information</h2>
      <p>Use <strong>Delete my account</strong> in Account to permanently remove your account, reviews, wallet and messages. Markets you own go back to unclaimed. Some records, such as invoices and payment history, are kept as long as tax and accounting law requires. You can also email {HELP} to ask what we hold about you or to correct it.</p>

      <h2>5. Children</h2>
      <p>Treasure Route is not for children under 13, and we do not knowingly collect their information. If you believe a child under 13 has an account, email {HELP} and we will delete it.</p>

      <h2>6. Security</h2>
      <p>Data is sent over encrypted connections (HTTPS). Every database table has access rules so people can only see what they are allowed to see, and private owner details are limited to the owner, their Market and staff. No system is perfectly secure; if a breach affects you, we will tell you as the law requires.</p>

      <h2>7. Storage on your device</h2>
      <p>The app saves a few things in your browser so it works smoothly: your planned route, your sign-in session, a random visitor number used only to count visits, the flyer or QR code tag that brought you, and, on a clerk's device, which Market they redeem for. We do not use advertising cookies or cross-site trackers.</p>

      <h2>8. Changes and contact</h2>
      <p>We will post any changes here and update the date above; significant changes will also be announced in the app. Questions: {HELP} · {ADDRESS}</p>
    </>,
  },

  rules: {
    title: 'Official Game Rules',
    body: <>
      <p className="notice"><strong>NO PURCHASE NECESSARY TO ENTER OR WIN.</strong> A purchase does not improve your chances. Void where prohibited.</p>

      <h2>1. Sponsor</h2>
      <p>The games are run by Simmons &amp; Griffin Ventures, doing business as Treasure Route ({ADDRESS}). Prizes are donated by participating businesses ("Stops Along the Way"), which are not sponsors of the games and do not pick winners.</p>

      <h2>2. Who can play and win</h2>
      <ul>
        <li>Anyone with a free Treasure Route account can play. Winners must be <strong>18 or older</strong> and legal residents of the United States.</li>
        <li>During the pilot, games are held only at participating Markets in Missouri, Kansas, Oklahoma and Arkansas.</li>
        <li>Not eligible to win: employees and owners of Treasure Route and Simmons &amp; Griffin Ventures, owners, staff and vendors of the Market where the game is held, the business that donated the prize, and members of their households.</li>
        <li><strong>One win per person every 90 days</strong>, across all games. One account per person; extra accounts are disqualified.</li>
      </ul>

      <h2>3. How to enter</h2>
      <p>Entering is free. Sign in to a free Treasure Route account and scan Treasure Route QR codes posted at booths in a participating Market during the game window shown on the <Link to="/games">Games</Link> page. Admission to participating Markets is free to the public. Some games require your phone's location to confirm you are at the Market when you scan.</p>

      <h2>4. The games</h2>
      <h3>Treasure Hunt</h3>
      <p>One booth's QR code at a participating Market is secretly the winning code. Hints are posted in the app on Thursday, Friday and Saturday. The first eligible player to scan the winning code during the game window wins. If the first finder is not eligible, the prize goes to the next eligible finder, or rolls into the quarterly bulk prize if no one eligible finds it.</p>
      <h3>Booth Bingo</h3>
      <p>Join the game in the app to get a card of booths at the host Market. Scan a booth's QR code to mark its square. Complete the pattern shown on your card (such as a row, four corners or blackout) to finish. Finishers are ranked by the time they finish. The first finisher has <strong>15 minutes</strong> to claim the prize in the app; if they do not, the next finisher is offered it, and so on.</p>
      <h3>5th-Saturday quarterly prize</h3>
      <p>Treasure Hunt prizes that go unclaimed roll into a bulk prize given away each quarter. How that prize is awarded will be posted on the Games page before each quarterly game.</p>

      <h2>5. Prizes</h2>
      <ul>
        <li>Each game's prize and its value are shown on the Games page before the game starts. Most prizes are gift certificates from local businesses, with an approximate retail value of $10 to $15 each.</li>
        <li>Prizes are delivered as a digital certificate in the winner's Treasure Route Wallet, with a unique serial number, or as a paper certificate from the donating business.</li>
        <li>Prizes have no cash value, cannot be transferred or exchanged, and are subject to the donating business's stated limits and expiration date. Confirm with the business before buying anything with a prize.</li>
        <li>If a prize becomes unavailable, Treasure Route may substitute a prize of equal or greater value.</li>
        <li>Winners are responsible for any taxes on their prize.</li>
      </ul>

      <h2>6. Fair play</h2>
      <p>Treasure Route may disqualify anyone who tampers with QR codes, shares or posts the winning code, fakes their location, uses more than one account or otherwise breaks these rules. If a game is disrupted by fraud, technical failure or anything else that affects its fairness, Treasure Route may pause, end or rerun it.</p>

      <h2>7. Publicity and winners list</h2>
      <p>Winners may be listed in the app by first name, last initial and city, unless the law of their state prohibits it. Treasure Route never posts prize serial numbers. For a list of a game's winners, email {HELP} within 60 days of the game.</p>

      <h2>8. Release</h2>
      <p>By playing, you agree that Treasure Route, participating Markets, vendors and prize donors are not responsible for injury, loss or damage from taking part in a game or using a prize, except where the law does not allow this limit.</p>

      <h2>9. Privacy and disputes</h2>
      <p>Information collected in the games is handled under the <Link to="/legal/privacy">Privacy Policy</Link>. These rules are governed by Missouri law, and Treasure Route's decisions on the games are final.</p>
    </>,
  },
}

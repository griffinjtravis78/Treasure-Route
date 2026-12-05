import { Link } from 'react-router-dom'

export const STOP_AGREEMENT_VERSION = '2026-12-v1'

/** The Stops Along the Way gift agreement. DRAFT: have an attorney review before use. */
export default function StopsAgreement() {
  return (
    <div className="card stack" style={{ maxWidth: 760, margin: '0 auto' }}>
      <span className="pill grey">Draft · version {STOP_AGREEMENT_VERSION} · for attorney review</span>
      <h1 style={{ margin: 0 }}>Stops Along the Way Gift Sponsor Agreement</h1>
      <p>This agreement is between <strong>Simmons &amp; Griffin Ventures</strong>, doing business as Treasure Route ("Treasure Route"), and the business named on the signature record ("Sponsor").</p>

      <h2>1. What the Sponsor gives</h2>
      <p>Sponsor donates gift certificates for Treasure Route to award as game prizes, on the schedule in the signature record: at least one $10 certificate each month, or two $15 certificates each quarter. In return, Sponsor is listed free as a "Stop Along the Way" on the Treasure Route map and named on the prizes it donates. No money changes hands.</p>

      <h2>2. Sponsor's guarantee</h2>
      <ul>
        <li>Sponsor guarantees it will honor every certificate it donates for its full stated value.</li>
        <li>Each certificate will be honored for at least the number of months in the signature record, and never less than 12 months from the date it is awarded, or longer if the law of Sponsor's state requires it. The last valid date is shown on the winner's certificate.</li>
        <li>Any limits (for example "dine-in only" or "one per visit") must be listed in the signature record. Limits not listed there do not apply.</li>
        <li>If Sponsor closes, sells the business or stops honoring certificates, Sponsor will give Treasure Route at least 30 days' written notice and will honor, or replace with an equal value, every certificate already awarded.</li>
      </ul>

      <h2>3. Permission to issue the gift digitally</h2>
      <p>If the signature record says so, Sponsor permits Treasure Route to issue each certificate as a <strong>digital certificate</strong> in the winner's Treasure Route Wallet. Each digital certificate has a unique serial number and QR code. Sponsor agrees to accept a digital certificate shown on a phone in place of a paper one, and to check it at the Treasure Route Redeem page (or by scanning its QR code) before honoring it. Each serial can be redeemed once. Without this permission, Treasure Route will only award that Sponsor's certificates as paper certificates the Sponsor provides.</p>

      <h2>4. Use of name and logo</h2>
      <p>Sponsor allows Treasure Route to show Sponsor's name, logo, address and hours in the app, on prize descriptions and in promotions of the games. Treasure Route will not change Sponsor's logo or suggest Sponsor endorses anything else.</p>

      <h2>5. Prizes and the public</h2>
      <ul>
        <li>Certificates are promotional prizes: they have no cash value and cannot be exchanged for cash unless the law requires it.</li>
        <li>Winners are told to confirm with Sponsor that their gift is still valid before making a purchase.</li>
        <li>Treasure Route runs the games and picks winners under its Official Rules. Sponsor does not pick winners and may not require a purchase to receive a prize.</li>
      </ul>

      <h2>6. Term and ending</h2>
      <p>This agreement runs month to month. Either side may end it with 30 days' written notice (email is fine). Section 2 continues for every certificate awarded before the end date.</p>

      <h2>7. Responsibility</h2>
      <p>Sponsor is responsible for its own goods, services and food. Each side is responsible for its own acts and its own taxes. Treasure Route does not give tax advice; Sponsor should ask its own tax adviser whether a donation is deductible.</p>

      <h2>8. Signing</h2>
      <p>The person signing confirms they are authorized to sign for Sponsor. A signature typed or tapped in the Treasure Route app, with the date and time recorded, counts as a signature.</p>

      <p className="small muted">Questions: contact Treasure Route through the <Link to="/help">Help page</Link>.</p>
    </div>
  )
}

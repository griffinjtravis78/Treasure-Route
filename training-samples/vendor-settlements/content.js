window.COURSE = {
  title: 'Vendor Settlements and Month-End',
  mastery: 80,
  pages: [
  {
    "title": "From sale to vendor payout",
    "html": "<p class=\"lead\">Sales wait for settlement, settlement credits each vendor's account, and a payout records the money you send.</p><table><thead><tr><th scope=\"col\">Step</th><th scope=\"col\">Where</th><th scope=\"col\">What happens</th></tr></thead><tbody><tr><td>1. Sale</td><td>Checkout</td><td>Each tagged item is credited to its vendor as a pending sale.</td></tr><tr><td>2. Waiting</td><td>Rent &amp; ledger → Balances</td><td>You and the vendor see sales since the last settlement, your commission and their share.</td></tr><tr><td>3. Settle</td><td>Sales &amp; Inventory → Vendor settlements</td><td>Each vendor's share is credited to their account and nets against rent.</td></tr><tr><td>4. Pay</td><td>Rent &amp; ledger → Record payout</td><td>When their share is more than they owe, you pay them and record it.</td></tr></tbody></table><p class=\"callout\"><strong>Commission:</strong> Each vendor's rate comes from their own rental agreement. The default in Checkout settings fills in new agreements and covers vendors with no agreement.</p>"
  },
  {
    "title": "Watch: settlements and month-end",
    "html": "<p class=\"lead\">A 2-minute narrated walkthrough. Turn your sound on, or read the steps below the video.</p><video controls preload=\"metadata\" poster=\"vendor-settlements-month-end-poster.jpg\" width=\"100%\" style=\"max-width:100%;border-radius:10px;background:#0D403C\" aria-describedby=\"vt\"><source src=\"vendor-settlements-month-end.mp4\" type=\"video/mp4\">Your browser cannot play this video. The steps are written out below.</video><h2 id=\"vt\">What the video shows</h2><ol><li>Open <strong>Vendor management → Rent &amp; ledger</strong>. <strong>Vendor sales to settle</strong> is every vendor's waiting share.</li><li>In <strong>Balances</strong>, each vendor shows sales since the last settlement and where they will stand after settling.</li><li>Open <strong>Sales &amp; Inventory → Vendor settlements</strong> and pick the period. <strong>Through</strong> stops at yesterday.</li><li>Check each line: items, sales, commission and the vendor's share.</li><li>Void any wrong sale in <strong>Sales</strong> first. Settled sales cannot be voided.</li><li>Click <strong>Settle</strong> and confirm. Past settlements keeps the record.</li><li>Back in Rent &amp; ledger, click <strong>Record payout</strong>, add the check number, and Save.</li><li>Month-end: <strong>Post rent</strong> for the new month and <strong>Download CSV</strong> for your books.</li></ol>"
  },
  {
    "title": "A month-end checklist",
    "html": "<p class=\"lead\">Do these in order on the first business day of the month.</p><ol><li>Fix last month's mistakes: void wrong sales in Sales &amp; Inventory → Sales.</li><li>Settle the period through the last day of the month.</li><li>Record a payout for every vendor showing <em>You owe them</em> as you pay them.</li><li>Post rent for the new month (it never charges a month twice).</li><li>Record rent payments as they come in, with the check number in the memo.</li><li>Download the ledger CSV, or use Money → Accounting export, for your bookkeeper.</li></ol><p class=\"callout\"><strong>Transparency:</strong> Vendors see their own pending sales, settlements and balance on their Rent &amp; agreement and My sales pages. Settling on a steady schedule builds trust.</p>"
  }
],
  quiz: {
  "intro": "Answer 7 questions. You need 80% to pass.",
  "questions": [
    {
      "q": "Where do you see what each vendor has waiting before you settle?",
      "options": [
        "Rent & ledger → Balances",
        "Checkout settings",
        "Market profile"
      ],
      "answer": 0,
      "why": "Sales since last settlement shows sales, commission and their share."
    },
    {
      "q": "Why must you void wrong sales before settling?",
      "options": [
        "Settled sales can no longer be voided",
        "Voids are free only before noon",
        "It changes the tax rate"
      ],
      "answer": 0,
      "why": "Settlement locks those sales."
    },
    {
      "q": "Where does a vendor's commission rate come from?",
      "options": [
        "Their rental agreement",
        "The clerk",
        "The shopper"
      ],
      "answer": 0,
      "why": "The default only fills new agreements and covers vendors with no agreement."
    },
    {
      "q": "What does settling do?",
      "options": [
        "Credits each vendor's share to their account",
        "Sends money to their bank automatically",
        "Deletes the sales"
      ],
      "answer": 0,
      "why": "You record a payout when you actually pay them."
    },
    {
      "q": "Why can't the Through date be today?",
      "options": [
        "Today's sales wait until the day is closed",
        "Stripe is closed",
        "It is a bug"
      ],
      "answer": 0,
      "why": "Settle complete days only."
    },
    {
      "q": "A vendor shows \"You owe them $64.64\". What do you do when you pay them?",
      "options": [
        "Record payout with the check number",
        "Post rent again",
        "Nothing"
      ],
      "answer": 0,
      "why": "Recording keeps their account matching what you paid."
    },
    {
      "q": "How often can rent be posted for the same month?",
      "options": [
        "Once; posting twice never charges twice",
        "As often as you like, each adds a charge",
        "Only by Treasure Route"
      ],
      "answer": 0,
      "why": "It is safe to press twice."
    }
  ]
}
};

window.COURSE = {
  title: 'Registers, Pairing and PINs',
  mastery: 80,
  pages: [
  {
    "title": "How registers and PINs work",
    "html": "<p class=\"lead\">A register is a tablet or computer at your counter or gate that your clerks share. The owner pairs it once; clerks sign in with their own PIN.</p><h2>By the end of this course, you will be able to</h2><ul><li>Owners: add a clerk, set their PIN, and pair a tablet as a register.</li><li>Clerks: sign in with a PIN, lock the register, and clock in and out.</li><li>Everyone: keep PINs and registers secure, and know what to do when a tablet goes missing.</li></ul><table><thead><tr><th scope=\"col\">Who</th><th scope=\"col\">Does what</th><th scope=\"col\">Where</th></tr></thead><tbody><tr><td>Market owner</td><td>Adds clerks, sets PINs, pairs and removes registers, sets the lock time</td><td>Market dashboard → Market setup → Team &amp; modules</td></tr><tr><td>Clerk</td><td>Taps their name, enters a PIN, works the counter, locks the register, clocks in and out</td><td>The register tablet</td></tr></tbody></table><p class=\"callout\"><strong>Why it is safe:</strong> The register signs in with its own account, never the owner's. While a clerk is signed in, it shows only the access the owner gave that clerk.</p>"
  },
  {
    "title": "Watch: PINs, pairing and signing in",
    "html": "<p class=\"lead\">A 2-minute narrated walkthrough. Turn your sound on, or read the steps below the video.</p><video controls preload=\"metadata\" poster=\"registers-poster.jpg\" width=\"100%\" style=\"max-width:100%;border-radius:10px;background:#0D403C\" aria-describedby=\"vt\"><source src=\"registers-pairing-and-pins.mp4\" type=\"video/mp4\">Your browser cannot play this video. The steps are written out below.</video><h2 id=\"vt\">What the video shows</h2><ol><li><strong>Owner:</strong> open Market setup → Team &amp; modules. Under Add a team member, choose <strong>PIN only</strong>, type the clerk's name, pick a starting access level and click <strong>Add to team</strong>.</li><li>Click <strong>Set register PIN</strong>, type 4 to 6 digits and click <strong>Save PIN</strong>. Tell the clerk in person.</li><li>Under <strong>Registers</strong>, name the register (for example Front counter) and click <strong>Add a register</strong>. A one-time code appears; it works once, for 30 minutes.</li><li>On the counter tablet, open mytreasureroute.com/#/register, type the code and tap <strong>Set up this register</strong>.</li><li><strong>Clerk:</strong> tap your name, enter your PIN and tap <strong>Sign in</strong>. Tap <strong>Lock</strong> when you step away.</li><li>To clock in or out, tap your name, enter your PIN and tap <strong>Clock in</strong> (or Clock out). No need to sign in first.</li><li>Five wrong tries lock that name for 15 minutes.</li><li><strong>Owner:</strong> set how fast each register locks. <strong>New code</strong> moves it to another tablet; <strong>Remove</strong> turns a lost tablet off right away.</li></ol>"
  },
  {
    "title": "Owners: PINs and registers",
    "html": "<p class=\"lead\">Set PINs carefully and keep control of every device that works as a register.</p><table><thead><tr><th scope=\"col\">To do this</th><th scope=\"col\">Do this</th></tr></thead><tbody><tr><td>Set a strong PIN</td><td>4 to 6 digits. Treasure Route refuses all-one-digit PINs (1111) and straight runs (1234, 4321).</td></tr><tr><td>Change how fast a register locks</td><td>Pick 1 to 60 minutes in <strong>Locks after</strong>. Busy counters: 2 to 5 minutes.</td></tr><tr><td>Move a register to a new tablet</td><td>Click <strong>New code</strong>. The old tablet stops working as a register.</td></tr><tr><td>Turn off a lost or taken-home tablet</td><td>Click <strong>Remove</strong>. It stops working as a register right away.</td></tr><tr><td>Reset a forgotten or shared PIN</td><td>Click <strong>Change</strong> next to PIN set and save a new one.</td></tr><tr><td>Stop someone using any register</td><td>Remove their PIN or remove them from the team. Their open session ends at once.</td></tr></tbody></table><p class=\"callout\"><strong>Use a tablet that stays at the Market:</strong> Bookmark the register page or add it to the home screen so it opens straight to the name screen.</p>"
  },
  {
    "title": "Clerks: daily habits",
    "html": "<p class=\"lead\">Your PIN is your signature on every sale and every punch.</p><ul><li>Never share your PIN, and never text or email it. Ask the owner to change it if anyone learns it.</li><li>Tap <strong>Lock</strong> every time you leave the counter, even for a minute.</li><li>Clock in when your shift starts and out when it ends, with any break you took.</li><li>If your name says <em>Locked for now</em>, wait 15 minutes or ask the owner for a new PIN.</li><li>If the tablet shows a sign-in page instead of names, tell the owner. It needs to be paired again.</li></ul><p class=\"callout\"><strong>Remember:</strong> The register only shows what your owner gave you. If you can't see Checkout, ask the owner to give you Edit on Checkout.</p>"
  }
],
  quiz: {
  "intro": "Answer 8 questions. You need 80% to pass.",
  "questions": [
    {
      "q": "Where does the owner set a clerk's register PIN?",
      "options": [
        "Market setup → Team & modules",
        "On the register tablet",
        "In the clerk's email"
      ],
      "answer": 0,
      "why": "PINs are set next to each person in the Team table."
    },
    {
      "q": "Which PIN will Treasure Route accept?",
      "options": [
        "1111",
        "1234",
        "4826"
      ],
      "answer": 2,
      "why": "It refuses all-one-digit PINs and straight runs up or down."
    },
    {
      "q": "How long does a register pairing code work?",
      "options": [
        "Once, for 30 minutes",
        "Forever",
        "Until the end of the day"
      ],
      "answer": 0,
      "why": "Codes work once and expire after 30 minutes."
    },
    {
      "q": "Whose sign-in does the register tablet use?",
      "options": [
        "The owner's",
        "Its own, never the owner's",
        "The first clerk's"
      ],
      "answer": 1,
      "why": "So nobody at the counter can reach the owner's account."
    },
    {
      "q": "A clerk steps away from the counter for two minutes. What should they do?",
      "options": [
        "Nothing; it locks itself eventually",
        "Tap Lock",
        "Turn the tablet off"
      ],
      "answer": 1,
      "why": "Locking right away keeps others from using their sign-in."
    },
    {
      "q": "What happens after five wrong PIN tries?",
      "options": [
        "The tablet is removed",
        "That name is locked for 15 minutes",
        "The PIN is emailed to the owner"
      ],
      "answer": 1,
      "why": "The owner can also set a new PIN sooner."
    },
    {
      "q": "A register tablet goes missing. What should the owner do first?",
      "options": [
        "Click Remove on the Registers table",
        "Change every clerk's job title",
        "Wait to see if it turns up"
      ],
      "answer": 0,
      "why": "Remove stops that device working as a register right away."
    },
    {
      "q": "How does a clerk clock in on the register?",
      "options": [
        "Sign in, then find the time clock",
        "Tap their name, enter the PIN, tap Clock in",
        "Ask the owner to do it"
      ],
      "answer": 1,
      "why": "Clocking works from the name screen without signing in."
    }
  ]
}
};

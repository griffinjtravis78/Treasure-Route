# User Guide: Admin

Admins run Treasure Route across all Markets from **Admin** in the top menu. Admin access is given under Admin → Admin team.

## Who can use what

Three layers decide what anyone sees. Each one only narrows the one before it, and the database enforces all three.

1. **Provisioning (you).** Each module is **Off**, **Admins** (only Treasure Route admins), **Pilot** (admins plus the Markets you add), or **On** (every Market).
2. **The Market owner.** For each module their Market has, the owner switches it on or off for their Market. Training is the exception: only Treasure Route controls it.
3. **Team levels.** The owner gives each team member No access, View, Edit or Manage in each module. A clerk on a register gets exactly their own levels.

Coupons & prizes and Booth Bingo are core: every Market always has them.

**Rolling out a new module:** keep it on Admins while it's tested, move it to Pilot with one or two Markets, then On when it's ready for everyone.

## The admin tabs

| Tab | What you do there |
| --- | --- |
| Reports | Sign-ups, activity and revenue for a date range |
| Provisioning | Set each module to Off, Admins, Pilot or On; add pilot Markets |
| Training | Upload, publish and track SCORM courses (next section) |
| Games & overrides | Schedule Booth Bingo, assign or change prizes, cancel a game or void a win |
| Prize bank | Gifts available for games, and which are assigned, awarded or withdrawn |
| Featured ads | Review ad requests and run featured ads |
| Invoices | Create and send invoices |
| Billing & codes | Billing accounts and promo codes |
| Help desk | Read and answer help requests from Market and Storefront owners |
| Bulk messages | Send a message to groups of users |
| Markets | Add Markets to the map, approve claims, edit details |
| Stops Along the Way | Partner stops and their gift agreements |
| Moderation | Review reported content |
| Admin team | Give or remove admin access |
| Activity log | Who changed what, and when |

**Help desk:** reply within one business day. The owner sees the reply in their dashboard and gets an email once email sending is set up.

**Games:** a scheduled game needs a prize before it starts; Today on the owner's dashboard warns them if one is missing.

## Training

Only admins upload courses. A course shows to a person when its audience includes their role and Training is on for their Market in Provisioning.

### Add a course

1. Admin → **Training** → choose the SCORM zip. Export it from your authoring tool as **SCORM 1.2** or **SCORM 2004**. Up to 500 MB per zip and 100 MB per file.
2. Treasure Route reads the package and shows its version, file count and launch page. The title fills in from the package; change it if you like.
3. Tick **Who can take it**: Market owners, Market team & clerks, Storefront owners, or **All three**.
4. Add a description and length, and tick **Required** if everyone in that audience must finish it.
5. **Upload as draft**, then **Preview** to play it through.
6. **Publish**. It now shows under Learn for that audience.

### Change, hide or remove

- **Edit** changes the title, audience or required flag. Choosing a new zip replaces the course files.
- **Archive** hides it from learners and keeps their records. **To draft** brings it back for changes.
- **Delete** removes the course, its files and every learner's progress. It can't be undone.

### Results

**Results** lists everyone who opened the course: status, score, minutes and dates, and whether they used their own login or a register. Download it as CSV. Market owners see their own team's progress on their Learn page.

### Course host setup (one time)

Courses play from **learn.mytreasureroute.com**, a free Cloudflare Worker that serves the course files with the right file types and connects them to the player. Until it's set up, courses won't load. Steps are in the code repository at `cloudflare/scorm-host/README.md`:

1. In Cloudflare, create a Worker named *treasure-route-courses*.
2. Paste in `worker.js` from that folder and deploy.
3. Add the custom domain learn.mytreasureroute.com.

Course files are stored in a public folder with an unguessable address, so don't put private information inside a course. A sample course to test with is in `training-samples/welcome-course-scorm12.zip`.

### Resources

The **Resources** tab under Learn holds the quick start guides and user guides. Each person sees the guides for their role; admins see all of them.

## Operating checklist

- [ ] Each weekday: clear the **Help desk** and check **Featured ads** waiting for review.
- [ ] Before each Saturday: every scheduled Booth Bingo game has a prize in **Games & overrides**.
- [ ] Weekly: read **Reports** and the **Activity log** for anything unusual.
- [ ] Before opening a module to a Market: test it on Admins, then Pilot.

## Security

- Admin access sees every Market's data. Give it only to people who need it, and remove it the day they leave (**Admin team**).
- Never sign in to a shared tablet with an admin account; registers use their own sign-in.
- Secret keys (Stripe, email) are added by the account owner in Supabase, never typed into Treasure Route screens.

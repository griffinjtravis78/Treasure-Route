# Course host: learn.mytreasureroute.com

Serves the SCORM trainings that admins upload in **Admin → Training**. Supabase stores the files but shows web pages
as plain text, so this small Cloudflare Worker serves them with the right file types and connects each course to
the Treasure Route player. Courses run on their own address, apart from the app and everyone's sign-in.

Free on Cloudflare's Workers Free plan for normal use (100,000 requests a day).

## One-time setup (Cloudflare dashboard, about 5 minutes)

1. Cloudflare → **Workers & Pages → Create → Create Worker**. Name it `treasure-route-courses` and deploy the starter.
2. **Edit code**: delete what is there, paste all of `worker.js` from this folder, and **Deploy**.
3. The Worker's **Settings → Domains & Routes → Add → Custom domain**: `learn.mytreasureroute.com`.
   Cloudflare creates the DNS record and certificate itself. Nothing about mytreasureroute.com changes.
4. Check: open `https://learn.mytreasureroute.com/_tr/cross-frame-api.js`. You should see JavaScript.

## Updating

`worker.js` is built from `worker.template.js`: run `node scripts/build-scorm-worker.mjs` after editing the template
or updating scorm-again, then paste the new `worker.js` (or run `npx wrangler deploy` in this folder).

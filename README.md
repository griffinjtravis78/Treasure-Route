# Treasure Route

**Flea Market & Thrift Adventures.** A prototype web app for finding flea markets, antique malls and thrift stores, planning Saturday routes, playing weekly games and collecting deals. Pilot area: Tulsa, Pittsburg KS, Joplin MO and Northwest Arkansas. A Simmons & Griffin Ventures division.

## What's in the prototype

- **Shoppers:** map and search (near me, city or zip, distance, open day, category, keyword), Market and Storefront pages, 1–5 star reviews, follow and sign-up lists, route builder that opens in Google Maps, Apple Maps or Waze, save and share routes, coupon wallet, inbox.
- **QR codes:** every Market and Storefront has its own code and a letter-size "Print QR Code" sign. Scanning records the visit and checks the live game.
- **Market owners:** register or claim a Market, hours with a CLOSED option, vendor permission codes (single use, 14 days), allow-vendor-sales switch, staff PIN, private vendor details, stats, test-mode subscription.
- **Storefront owners:** join with a code, up to 10 categories, up to 50 items, certified sales flyers, review discounts and sign-up rewards (percentage off), stats, test-mode subscription.
- **Clerks:** `#/redeem` page; scan or type a serial, enter the staff PIN, redeem once.
- **Company admin:** schedule Treasure Hunts (random or chosen booth), overrides (go live, pause, resume, extend, redraw, end, cancel, void a win), hints with a vagueness check, bulk messages by audience, Market approvals, Stops Along the Way, review moderation, activity log.

## Demo accounts

All use the password `TreasureDemo!2026`. Delete them before any real launch.

| Role | Email |
| --- | --- |
| Shopper | shopper@treasureroute.demo |
| Storefront owner (Rusty Rooster Vintage, Booth 12) | vendor@treasureroute.demo |
| Market owner (Route 66 Relics Market, staff PIN 1234) | market@treasureroute.demo |
| Company admin | admin@treasureroute.demo |

All Markets, booths and businesses in the demo data are made up.

## Stack (free tiers)

- React + Vite web app that installs to the phone home screen, hosted on GitHub Pages
- Supabase: Postgres, Auth, row-level security; privileged logic in the unexposed `app` schema
- Stripe Payment Links in **test mode** (card 4242 4242 4242 4242)
- OpenStreetMap tiles via Leaflet

## Run locally

```bash
npm install
npm run dev
```

Settings live in `.env.production` (public values only; copy to `.env.local` for development).

## Database

SQL migrations are in `supabase/migrations`, applied in order to project `jbfpogvqrdllawzwwvjo`.

## Not in the prototype yet

Booth Bingo, Passport and Treasure Route Rally games; real push, email and text delivery (messages land in the in-app Inbox); photo uploads; Stripe webhooks to mark subscriptions paid; staff logins; official rules and legal pages.

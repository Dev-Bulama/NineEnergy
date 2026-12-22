# Stage 10: Gas & oil (coming-soon mode)

**Tag:** `v0.10.0` · **Branch:** `stage/10-gas-oil`

As asked, gas and oil delivery ships in **coming-soon mode**. Customers can see they're on the way and
ask to be told when they launch. The full delivery operation (products, zones, delivery slots,
ordering, riders/vendor portal, OTP proof of delivery, order board) is **not built yet**. It will be
built when you're ready to launch.

## What's in it

| Where                                   | What customers and staff see                                                                                            |
| --------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Landing page service cards              | Gas and Oil show a **Coming soon** badge                                                                                |
| Services list, header menu, mobile menu | **Coming soon** badge beside Gas and Oil                                                                                |
| `/services/gas`, `/services/oil`        | Badge; "Get notified" replaces "Get Started Now"; the sign-up card becomes a **Notify me** form (email, optional phone) |
| Dashboard › Pay bills                   | A **Coming soon** section with Cooking gas and Fuel & oil                                                               |
| `/app/soon/gas`, `/app/soon/oil`        | What's coming, plus one-tap **Notify me** (remembered: "You're on the list")                                            |
| Admin › Gas & oil (`orders.manage`)     | Waitlist totals per product, list filtered by product, **Export CSV**                                                   |
| Admin › Settings › General              | "Gas & oil orders (coming soon)" switch is locked off                                                                   |

### API

- `POST /api/v1/waitlist` `{product: gas|oil, email?, phone?}`: signed-in customers are stored by
  account; visitors must give an email. Joining twice is harmless. 10 sign-ups per 10 minutes per IP;
  a hidden honeypot field silently drops bots. Still works during maintenance mode.
- `GET /api/v1/waitlist/me`: which lists the signed-in customer has joined.
- `GET /api/v1/admin/gas-oil/waitlist[?product=&page=]` and `.../waitlist.csv` (`orders.manage`).
  The export is audited as `waitlist.export`.
- Setting `features.gasOil` to `true` is refused with 422 until ordering exists.
- Migration `20261229000001_waitlist.js`: table `waitlist` (unique per product + account and per
  product + email). It has a `notified_at` column, ready for the launch announcement.

### Fix along the way

The brand wordmark's two lines ("THE NINE" / "ENERGY") were read by screen readers as
"The NineEnergy", which didn't match the link's accessible name. They now read as separate words.

## Tests

- Integration: `waitlist.test.js` (5) covers visitor and customer sign-up, duplicates, validation,
  honeypot, maintenance mode, admin list/CSV/audit, permissions, and the locked switch. Total: **154**.
- e2e: `gasoil.spec.js` covers visitor sign-up, customer one-tap, and admin list/filter/export at
  1440, 768 and 390 px. Admin › Gas & oil was added to the admin page sweep. Total: **191 passed, 7 skipped**.
- Unit: 26 / 71 / 35.

## Screenshots

`docs/screenshots/stage-10-gas-oil/` (made with `scripts/shots-stage-10.mjs`): landing cards, gas
service page, Pay bills, joined state, and Admin › Gas & oil, each at 1440 / 768 / 390 px.

## Defaults to confirm

1. **Coming-soon scope.** Only the waitlist is built; ordering and delivery are deferred until you
   want to launch.
2. **Waitlist data.** It collects an email (visitors) and an optional phone. The note under the form
   reads "We'll only use this to tell you about gas delivery." Please confirm this wording, or give
   me your privacy text.
3. **Who sees contacts.** Staff with `orders.manage` (Operations, Super admin) can see and export the
   waitlist.
4. **Locked switch.** The gas & oil feature switch can't be turned on until ordering is built.

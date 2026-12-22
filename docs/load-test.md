# Load test: purchase endpoint

`scripts/load-purchase.mjs` drives `POST /api/v1/purchases` with many customers at once against the
e2e server. That server talks to the **mock VTpass**, so this measures our server and database and
never touches a real provider. Run it yourself:

```bash
node scripts/e2e-server.mjs &
NODE_ENV=test node scripts/load-purchase.mjs 40 10
```

It exits non-zero if any money check fails.

## Result (Stage 12, 22 Dec 2026)

Machine: 4 CPU cores, MySQL 8 in Docker on the same machine, database pool of 10 connections.

| Phase                                          | Requests | Time  | Rate  | p50    | p95     | p99     | Outcome                          |
| ---------------------------------------------- | -------- | ----- | ----- | ------ | ------- | ------- | -------------------------------- |
| Sustained: 40 customers × 10 buys back to back | 400      | 7.9 s | 50/s  | 744 ms | 1107 ms | 1202 ms | 400 × 201                        |
| Retry storm: each sends one buy 5× at once     | 200      | 1.4 s | 139/s | —      | 1413 ms | 1420 ms | 200 × 201, **one order per key** |
| Overdraw: 15 at once, wallet covers 5          | 15       | 0.2 s | —     | 152 ms | 185 ms  | 185 ms  | **5 bought**, 10 × 409 refused   |

Checks after the run:

- the ledger is balanced, and every cached balance equals its ledger sum;
- no wallet below zero;
- one order per idempotency key (retries got the same order back, not a second charge);
- no server errors.

## What it means

- **Money safety holds under contention.** Row locks on the wallet serialise each customer's
  purchases. Concurrent overdraws can't spend money that isn't there, and retries can't double
  charge.
- **Throughput:** about 50 purchases a second on 4 cores. That is far above a realistic peak for
  launch (a busy day of 20,000 orders averages under 1 a second). Each customer's own purchases
  queue behind their wallet lock, which is why the sustained p50 is ~0.7 s with 40 customers
  hammering at once.
- **Production PIN checks** use stronger hashing than tests (argon2id, 19 MB, 2 passes): about
  **30 ms** extra per purchase on this machine, and 40 at once finished in 0.25 s. Hostinger
  Business plans have fewer cores, so expect somewhat lower peaks there. Still well above need.
- **The real limit is VTpass.** A live purchase waits for VTpass (often 1–5 s, up to the 45 s
  timeout), which this test deliberately leaves out.
- **Per-customer limits:** production allows 20 purchases a minute per IP (`purchase` limit) and
  300 API requests a minute per IP overall. Rate limits are kept in memory, which is right for the
  single app instance hPanel runs. If it ever runs more than one instance, move them to a shared
  store.

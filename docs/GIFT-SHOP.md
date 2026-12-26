# Gift shop

Customers earn **1 gift point for every successful purchase** and swap points for gifts:
airtime, data bundles, or physical products such as power banks.

## What earns a point

- Successful purchases made on the website, in the app, or by an auto top-up.
- Not: failed or refunded purchases, reseller API or bulk orders, or the gift purchases
  themselves. If VTpass later reverses a purchase, its point is taken back.

## Claiming

1. The customer opens **Gift shop** (website dashboard menu, or Settings › Gift shop in the app).
2. They pick a gift they have enough points for and give a phone number; physical gifts also
   need the receiver's name, address and state.
3. The points leave their balance at once and the claim waits for staff. Stock (if set) drops
   by one.

## Admin › Gift shop

**Gifts tab:** add, edit, switch off or delete gifts.

- _Airtime_: choose the network and the amount.
- _Data_: choose the network and the plan.
- _Physical_: optional stock count; leave empty for no limit.
- A gift that has been claimed can't be deleted; switch it off instead.

**Claims tab** (needs the `giftshop.manage` permission; Super Admin and Admin have it):

- _Approve & send_ (airtime/data): the gift's value is credited to the customer's wallet from
  the **promotions** ledger account, then bought through VTpass straight away. If VTpass fails,
  the normal refund leaves that value in the customer's wallet.
- _Mark shipped_ / _Mark delivered_ (physical), with an optional note such as a tracking number.
- _Decline_ (reason required): the points go back to the customer and the stock is restored.

The customer gets a notification at each step. Every action is in the audit log.

## Settings

Admin › Settings › General › Gift shop switches the shop (and point earning) on or off.
Points already earned are kept while it is off.

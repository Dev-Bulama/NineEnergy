# Withdrawals, job applications and quick links

## Withdrawals of earnings

Customers can send what they **earned** (referral rewards and cashback, less any cashback
taken back) to a Nigerian bank account. Money they paid into the wallet cannot be withdrawn,
so a stolen card can't be turned into a bank transfer.

**Customer:** Wallet › Withdraw earnings (web `/app/withdraw`; in the app, Wallet or
Settings › Withdraw earnings). They choose the bank and type the account number; the account
name is looked up through Paystack. Then they enter the amount and their transaction PIN.

**What happens to the money**

| Step                             | Ledger                                                                                          |
| -------------------------------- | ----------------------------------------------------------------------------------------------- |
| Request                          | wallet − (amount + fee) → "Withdrawals awaiting payout" + amount, "Withdrawal fee income" + fee |
| Paid (Paystack or by hand)       | "awaiting payout" → "Withdrawals paid to bank accounts"                                         |
| Rejected, or the transfer failed | everything goes back to the wallet, fee included                                                |

**Finance:** Admin › Wallets › Withdrawals. People with the permission **Approve, pay or reject withdrawals to bank accounts**
(Super Admin and Finance) can:

- **Send**: Paystack Transfer pays from your Paystack balance. It shows as _Sending_ until
  Paystack's `transfer.success` webhook marks it _Paid_. A `transfer.failed` or
  `transfer.reversed` webhook returns the money to the customer.
- **Paid by hand**: you paid from your bank app; record the bank's reference.
- **Reject**: give a reason; the customer sees it and gets the money back.

Support can see the queue but can't act on it. Every step is in the audit log.

**Before switching on Paystack transfers**

1. Paystack › Settings › Preferences: turn **off** "Confirm transfers with OTP" (the app
   can't enter an OTP; with it on, _Send_ says so and the request stays waiting).
2. Keep enough money in the Paystack balance (Paystack › Balance), or top it up.
3. The webhook URL is the same as for payments: `https://thenineenergy.com/api/v1/webhooks/paystack`.

**Settings › Withdrawals of earnings:** on/off, fee (default ₦50), smallest withdrawal
(default ₦1,000) and the most one customer can withdraw a day (default ₦50,000).

## Job applications

Each opening in Admin › Content › Careers has **Application form on the site** (on by
default). Applicants send their name, email, phone, location, an optional link and cover note,
and a **PDF CV up to 5 MB**. They get an email receipt. If the opening has an application email,
that inbox gets a "new application" email without the CV attached.

Read them in **Admin › Job applications** (permission _Read job applications and CVs_:
Super Admin and Admin). Filter by role and status, open one to download the CV, set the
status (New, Reviewing, Shortlisted, Interview, Not selected, Hired) and keep team notes.
Opening a CV is audited. An opening that has applications can't be deleted; unpublish it.

Turn the form off to send applicants to an email address or an external form instead.

## Quick links

The admin dashboard shows links to Paystack, VTpass, Termii, Tawk.to, Google Cloud Console and
hPanel. Each opens in a new tab and uses that service's own sign-in. Staff see only the links
that match their permissions.

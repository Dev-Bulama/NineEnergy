# Marketers, privacy policy and exam PINs

## Marketers

Marketers are customers who sign other people up with their own code. Admins see which
marketer brought whom, and when.

- **Who can join:** a signed-in customer with at least the number of successful purchases set in
  Admin › Settings › General › Marketers (default 1). The customer joins from **Marketer** in the
  dashboard (`/app/marketer`) and picks the state they work in. They keep their customer
  account and gain the `marketer` role.
- **The code:** `MK` plus six letters and digits (for example `MK7KY5QU`). Customers type it in
  "Referral code" at sign-up, or open `/signup?ref=MK7KY5QU`. A marketer's own customer referral
  code still works as an ordinary referral, with its reward rules.
- **What the marketer sees:** their code and link, how many people signed up (total, active,
  not bought yet, this month) and a list with first name, last initial, sign-up date and whether
  each person has bought something. No emails or phone numbers.
- **What admins see** (Admin › Marketers, permission `marketers.manage`: Super Admin and Admin):
  every marketer with their sign-up count (filter by date range), and for each marketer the
  customers they signed up with sign-up time, wallet balance, purchases and total spent. Export
  to CSV (audited), add team notes, suspend or reactivate. A suspended code is refused at
  sign-up; customers already signed up stay recorded. A customer's page in Admin › Users shows
  "Signed up by marketer".
- **Money:** tracking only. Marketers are not paid commission by the platform.
- Public page: `/marketers`, linked from the footer.

## Privacy policy

`/privacy` now has a full policy written for the Nigeria Data Protection Act 2023, describing
what the platform actually collects and who it shares data with (VTpass, Paystack, Termii,
Firebase, hosting, live chat). The migration replaces the placeholder only if nobody edited the
page. Have it reviewed, then edit it in Admin › Content › Pages.

## Exam PINs and cable TV

- "Education" is now **Exam PINs** (WAEC Result Checker PIN, JAMB PIN). Cable TV is DStv, GOtv and
  StarTimes. Both come from VTpass: import them in Admin › Services & pricing and switch them on.
- **NECO** isn't sold by VTpass, so "NECO PIN" is listed under Coming soon with a "Tell me when
  it launches" list (Admin › Gas & oil shows who asked).

# Bringing customers over from the old app

1. **Admin › Users › Import.** Upload the CSV exported from the old app (columns read: Full
   Name or First/Last Name, Email, Phone, Orders, Wallet Balance, Status). From Excel, save as
   CSV first.
2. **Check the preview.** Nothing is created yet. It shows new customers, emails already
   registered, rows repeated in the file, rows without a valid email, and phones that aren't
   Nigerian mobiles. Rows without a valid email can be downloaded, fixed and uploaded again.
3. **Add the customers.** Everyone new in the file is added, active or inactive (a row with no
   name shows as "Customer" until they update it). Accounts are created without a usable
   password and marked "Not confirmed". Find them all with Users › Source › "From the old
   app". Nobody is emailed by the import. If the server restarts part-way, open the import
   and press "Carry on": nobody is added twice.
4. **When a customer comes back** and signs in or signs up (website or app) with their email
   or phone, they see "Welcome back", get a 6-digit code by email (and SMS when their phone is
   valid), choose a new password, add a phone number if needed, and are signed in. A password
   reset link also confirms the account.
5. **Wallet balances are never credited by the import.** Each customer's old balance is shown
   on their profile (Admin › Users › open the customer › "From the old app"); credit it with a
   wallet adjustment, which a second admin approves.

Tip: announce the move with Admin › Notifications › Broadcasts (email), telling customers to
sign in with the email they used before.

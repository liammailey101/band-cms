# The shop's seller is the Payout account holder, on a Stripe Standard account

Every built-in shop sale is made by whoever holds the Payout account (the Workspace, or the Artist), through their own Stripe Standard account connected to Band CMS, with the charge made directly on that account. They see sales in their own Stripe dashboard, issue refunds, absorb chargebacks and handle their own VAT. Band CMS builds the shop and checkout but is never the seller and never holds the money.

We chose this over Stripe Express accounts, which give a smoother, Band CMS-branded onboarding for small bands, because with Express the platform is liable when a seller cannot cover a chargeback or refund. With 0% commission on shop sales (Plus pays for the shop), Band CMS would carry that risk with no income from it. The cost is that each seller needs a full Stripe account of their own.

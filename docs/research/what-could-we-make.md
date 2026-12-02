# What could we make? Product types for a team of three

Researched 2026-12-02. Scope: how each product type collects money, platform fees, upfront costs.

**Provenance warning.** The research sandbox could only reach `developer.apple.com`. Every other host failed DNS (stripe.com, discord.com, developer.chrome.com, support.google.com, shopify.dev, itch.io, partner.steamgames.com). Claims marked **[search]** come from a web-search summary of the first-party page, not from reading the page itself. Claims marked **[unverified]** could not be confirmed at all. Re-check every number on the live page before committing. No market-size or revenue figures are given on purpose.

## Options at a glance

| # | Product type | Who pays, and through what | Platform cut (as found) | Upfront cost | Main risk |
|---|---|---|---|---|---|
| 1 | Shopify app | Merchants, billed via Shopify | 0% on first $1M lifetime, then 15%; 2.9% processing **[search]** | $19 one-time **[search]** | Review process; need merchants to find you |
| 2 | Discord app with paid features | Users or servers, via Discord SKUs | App-SKU rate unclear **[unverified]** | Verified app, team, payouts setup **[search]** | Cut and region eligibility unclear |
| 3 | Chrome extension (paid features) | Users, via your own billing (e.g. Stripe) | Card fees only if you use Stripe **[search]** | $5 one-time **[search]** | Payment options inside the store not confirmed |
| 4 | Web SaaS / micro-SaaS | Customers, via Stripe | 2.9% + 30¢ card, plus Billing fee **[search]** | None found | Distribution: nobody sends you users |
| 5 | Mobile app | Users, via Apple/Google in-app purchase | Apple 15% under the Small Business Program; Google 15% or 10%, see below | Apple $99/yr; Google $25 once **[search]** | Review, two platforms, higher cut |
| 6 | Indie game | Players, via itch.io or Steam | itch.io: seller-set, default 10%; Steam: 30% **[unverified]** | itch.io: none; Steam $100/app | Hit-driven; hard for a team of three to repeat |

## Details per option

### 1. Shopify app
- **What:** an app merchants install from the Shopify App Store (inventory, reviews, upsells and so on).
- **Money:** Shopify's revenue-share docs say 0% on the first $1,000,000 of lifetime gross app revenue and 15% above it. Revenue before 2025-01-01 does not count. Developers at $20M+ in the prior year, or $100M+ gross company revenue, pay 15% from the first dollar. All billing carries a 2.9% processing fee plus sales tax **[search]**. Source: [Shopify revenue share](https://shopify.dev/docs/apps/launch/distribution/revenue-share), read 2026-12-02 via search summary. Older sources describe an annual reset; the search summary says it was sunset, so confirm.
- **Hurdles:** a one-time $19 Partner registration for the revenue-share plan **[search]**. App review: [About the Shopify App Store](https://shopify.dev/docs/apps/launch/app-store-review). Review requirements not read.
- **Split:** A) backend and Shopify API, B) admin UI (embedded app), C) listing, support, merchant outreach.

### 2. Discord app with paid features
- **What:** a bot or activity with paid tiers or one-time purchases.
- **Money:** Discord SKUs are one-time purchases (durable or consumable) or subscriptions (user-level or guild-level). Prices are set in USD. First payout comes at $100 in cumulative earnings. Monetization needs a developer-portal team that owns a verified app, payout setup, and acceptance of the Monetization Terms **[search]**. Sources: [Monetizing your app](https://docs.discord.com/developers/monetization/overview), [Enabling monetization](https://docs.discord.com/developers/monetization/enabling-monetization), read 2026-12-02 via search summary.
- **Revenue share:** the search result is contradictory. It cites a 90/10 split for server monetization, and a support-article example where the developer gets 15% of net sales for app SKUs. **Treat the app-SKU cut as [unverified]; read [this support article](https://support-dev.discord.com/hc/en-us/articles/17298449675927-Premium-Apps-SKU-and-Store-Setup) before choosing this option.** A US/UK/EU-only restriction is cited from an article about 720 days old **[search, possibly stale]**.
- **Split:** A) bot backend, B) features and commands, C) community, support, listings.

### 3. Chrome extension
- **What:** a browser extension with a free tier and paid upgrade.
- **Money:** not confirmed. A [Developer Agreement](https://developer.chrome.com/docs/webstore/program-policies/terms) snippet says the same registration covers free and paid items. Whether the Web Store still offers built-in payments is **[unverified]**: my search found nothing either way. Safe assumption: you bill users yourself (Stripe, see #4). Check [Chrome Web Store docs](https://developer.chrome.com/docs/webstore/) and the program policies on payments and user data.
- **Hurdles:** a $5 one-time registration; extra team members can join a publisher free **[search]**. Source: [Register your developer account](https://developer.chrome.com/docs/webstore/register), read 2026-12-02 via search summary (the $5 figure came from a Chrome blog post cited in that summary). Policy review risk (e.g. [Limited Use](https://developer.chrome.com/docs/webstore/program-policies/limited-use)) was not read.
- **Split:** A) extension and content scripts, B) backend, auth, licensing, C) landing page, store listing, support.

### 4. Web SaaS / micro-SaaS (Stripe)
- **What:** a small web app for a specific niche, sold by subscription.
- **Money:** Stripe's standard card rate is 2.9% + 30¢ per successful transaction. Surcharges: +0.5% manual entry, +1% to +1.5% international, +1% currency conversion. Stripe Billing carries an additional fee for subscription invoices. The help page says it "starts at 0.7%" and the Billing pricing page lists 0.8% for ACH capped at $5 **[search]**. The exact Billing percentage was **not confirmed**. Sources: [Stripe pricing](https://stripe.com/pricing), [Stripe Billing pricing](https://stripe.com/billing/pricing), [Invoicing pricing](https://support.stripe.com/questions/stripe-invoicing-pricing), all via search summary, 2026-12-02.
- **Hurdles:** no registration fee found. Stripe account eligibility, tax handling and country support not checked.
- **Split:** A) backend, data, billing, B) frontend, C) niche research, marketing, support. Marketing is the real work.

### 5. Mobile app
- **What:** an iOS and/or Android app with subscriptions or paid features.
- **Apple (read directly):** the Small Business Program gives a reduced commission of 15% on paid apps and in-app purchases for developers with up to $1M USD in proceeds in the prior calendar year (and under $1M in the current year); over $1M, the standard rate applies. The page does not state the standard rate. Source: [App Store Small Business Program](https://developer.apple.com/app-store/small-business-program/), read 2026-12-02. Membership: "99 USD per membership year" ([Apple Developer Program enrollment](https://developer.apple.com/programs/enroll/), read 2026-12-02).
- **Google Play [search]:** the Play Console service-fee page lists 15% on the first $1M per year (enrollment required), and a newer structure with a 10% first-$1M rate for some cases, rolling out 2026-06-30 (EEA, UK, US) and 2026-09-30 (Australia, Japan). Which rate applies to us is unclear. $25 one-time registration is cited from the EEA conditions page. Sources: [Service fees](https://support.google.com/googleplay/android-developer/answer/112622), [EEA conditions](https://support.google.com/googleplay/android-developer/answer/14659200). Any testing requirements for new accounts were not checked.
- **Split:** A) shared app logic or backend, B) iOS/UI, C) Android/QA, store listings and review handling.

### 6. Indie game
- **itch.io [search]:** the default revenue share is 10%, adjustable from 0% to 100% by the seller. The payment-processor fee (generally $0.30 + 2.9%) is also deducted. Source: [itch.io payments docs](https://itch.io/docs/creators/payments), read 2026-12-02 via search summary. Tax treatment varies by country and was not confirmed.
- **Steam [search]:** $100 per app, non-refundable but recoupable once the app reaches $1,000 adjusted gross revenue. Source: [Steam Direct fee](https://partner.steamgames.com/doc/gettingstarted/appfee). The Steam revenue split was **not confirmed** **[unverified]**.
- **Split:** A) code, B) art/design, C) audio, store page, marketing. Needs art and design skills the team may not have.

## Recommendation
1. Lead candidate: **#1 Shopify app**, or **#4 SaaS if the team has a niche in mind**. Both have documented payment rails (Shopify billing; Stripe) and low upfront cost. Shopify is the only one where we confirmed a 0% platform cut early on, and the listing gives some built-in discovery.
2. **#3 Chrome extension** is the fastest to ship and cheapest to register ($5), but payment handling is unconfirmed. Pair it with Stripe or treat it as a funnel for a SaaS.
3. Defer **#5 mobile** (two stores, review friction, 15% cut) and **#6 games** (hit-driven, art-heavy) unless someone on the team already specialises in them.
4. **#2 Discord** is attractive if the team already lives in Discord communities, but not until the app-SKU revenue share and regional eligibility are confirmed.
5. Which option wins depends on a problem someone knows firsthand, not on fees. The fees above are small next to distribution.

## Validate before building
- [ ] Re-read every **[search]**/**[unverified]** figure on the live first-party page (Stripe Billing %, Discord app-SKU cut, Chrome payments status, Google Play fee tier, Steam split).
- [ ] Name a specific customer and the problem. Talk to 5 of them before writing code.
- [ ] Find evidence of people already paying for something similar, on the platform's own listing pages.
- [ ] Check the platform's review/policy rules for our idea (Shopify app review, Chrome policies, Discord Developer Policy).
- [ ] Confirm the team can legally receive payouts (country, tax forms, a business entity or not) for the chosen platform.
- [ ] Define the smallest paid version shippable in 2 to 4 weeks, with a price and a way to charge for it.
- [ ] Agree the stack and record it in CLAUDE.md "Decisions", per the repo rules.

## Sources (all accessed 2026-12-02)
Read directly:
- https://developer.apple.com/app-store/small-business-program/
- https://developer.apple.com/programs/enroll/

Known only from a search-result summary (page not fetched; host blocked in this sandbox):
- https://stripe.com/pricing
- https://stripe.com/billing/pricing
- https://support.stripe.com/questions/stripe-invoicing-pricing
- https://docs.discord.com/developers/monetization/overview
- https://docs.discord.com/developers/monetization/enabling-monetization
- https://support-dev.discord.com/hc/en-us/articles/17298449675927-Premium-Apps-SKU-and-Store-Setup
- https://developer.chrome.com/docs/webstore/register
- https://developer.chrome.com/docs/webstore/program-policies/terms
- https://developer.chrome.com/docs/webstore/program-policies/limited-use
- https://support.google.com/googleplay/android-developer/answer/112622
- https://support.google.com/googleplay/android-developer/answer/14659200
- https://shopify.dev/docs/apps/launch/distribution/revenue-share
- https://shopify.dev/docs/apps/launch/app-store-review
- https://itch.io/docs/creators/payments
- https://partner.steamgames.com/doc/gettingstarted/appfee

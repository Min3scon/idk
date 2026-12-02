# Researched ideas: where people already pay real money

Researched 2026-12-02. Rule for this list: **only ideas where we found people already paying for
something similar**, and what they pay. That's the best sign a product can make money.

**How solid is the evidence?** Every figure comes from web-search results, and many of those pages
are review or affiliate sites with their own interests. Prices differ between sources. Check each
competitor's own pricing page before relying on a number. Nothing here has been tested with real users yet.

---

## 1. Betting value-finder (UK sport) — strongest money signal

**What:** a tool (not a bookmaker) that compares odds across UK bookmakers and flags bets priced
better than fair value, plus calculators for matched betting (using bookmaker free-bet offers).
We never take bets or hold anyone's money.

**Evidence people pay a lot:**
- UK matched betting tools: Outplayed about £29.99/month, OddsMonkey about £39.99/month, both
  about £249.99/year ([Extra Place comparison](https://extraplace.co.uk/compare/oddsmonkey-vs-outplayed/),
  an affiliate site). Older reviews quote other prices.
- US value-betting tool OddsJam: Gold $199.99/month on its
  [Google Play listing](https://play.google.com/store/apps/details?id=com.oddsjam.app&hl=en_US);
  reviews quote tiers from about $39 to $999/month ([BetSmart review](https://www.betsmart.co/tool-reviews/oddsjam)).
- People pay this much because the tool makes them money, so they can measure whether it's worth it.

**Data:** odds APIs exist with a free tier and paid plans, e.g. [The Odds API](https://the-odds-api.com/)
covers UK books (Ladbrokes, Betfair, Paddy Power, William Hill and others). Several competing providers
exist ([comparison](https://oddspapi.io/blog/?p=2498)), so we aren't tied to one company.

**Why it's hard to copy:** speed and accuracy of the data pipeline, stored odds history, and trust built
on a public track record.

**Risks (real ones):**
- Bookmakers limit ("gub") accounts that win. The Gambling Commission publishes guidance on
  [free bets and account restrictions](https://www.gamblingcommission.gov.uk/licensees-and-businesses/guide/page/free-bets-and-account-restrictions-in-relation-to-sports-betting);
  Racing Post reports two in five surveyed bettors say they've been limited
  ([Racing Post](https://www.racingpost.com/news/the-big-punting-survey/betting-account-restrictions-on-the-rise-as-two-in-five-report-being-limited-asfxC5q9xYDr)).
  Customers stop paying once they're limited, so churn is high.
- A 2026 guide says matched-betting earnings per hour are lower than in 2021
  ([Soccernews](https://www.soccernews.com/matched-betting-explained/402646/)).
- **18+ only**, for us and our users. If we earn bookmaker affiliate commission, UK advertising rules
  apply, and the licensed bookmaker is held responsible for what affiliates publish
  ([UKGC LCCP summary](https://gamingcompliance.io/ukgc/licence-conditions-and-codes-of-practice/)).
  Gambling causes real harm; we'd need responsible-gambling links and limits.
- Strong existing competitors. We'd need a clear edge (e.g. a sport or market they cover badly).

**Split:** Jack = odds collection, value maths, alerts. Lucas = website and odds screens.
Charlie = calculators, onboarding, Discord/phone alerts.

## 2. Reseller toolkit: restock alerts + price history for collectables

**What:** alerts when Pokémon/trading cards and other limited gaming items restock or drop in price,
plus price history and a "profit if you resell" calculator. Alerts only; **no buying bots**.

**Evidence people pay:**
- Pokémon restock Discords charge about $5.99/month (PokeAlerts,
  [review](https://topwhops.com/pokealerts-review/)) and $8.99/month (PokePings, [own site](https://poke-pings.com/));
  PikaNotify's premium tier is $49.99/month ([own site](https://pikanotify.com/)).
- Price trackers: Collectr Pro about $7.99/month; Card Ladder Pro $20/month
  ([Card Ladder review](https://cardsmania.fun/card-ladder-review-guide-collectors-take/)).

**Why it's hard to copy:** accumulated price history and the list of shops we track reliably.

**Risks:** crowded; big free servers exist (TrackaLacker's Discord claims 45,000+ members,
per [this roundup](https://tcgdropradar.com/blog/best-pokemon-restock-app/)). Shops may block scraping.
Low prices per user, so it needs many users. Our edge would have to be combining alerts + price history
+ profit maths in one place, or focusing on the UK, which we haven't checked.

**Split:** Jack = shop monitors and price database. Lucas = website and dashboards. Charlie = Discord bot and charts.

## 3. Selling digital products or paid communities (e.g. on Whop)

**Evidence:** Whop lets sellers sell memberships and digital products with Discord access built in
([Foundry review](https://www.builtbyfoundry.io/blog/whop-review-2026-is-it-worth-it-for-creators)).
**But** the same source cites analysis that the top 1% of products take over half the revenue and only
about 2% of products earn over $1,000/month. Easy to start, hard to earn from, no moat.
Best used as the **payment and Discord gate for idea 1 or 2**, not as the business.

---

## Ruled out

- **Crypto rug pulls:** fraud. Not doing it.
- **Our own gambling site:** needs a gambling licence. In Britain, anyone advertising gambling and taking
  bets must hold a Gambling Commission licence ([Wikipedia summary](https://en.wikipedia.org/wiki/Gambling_Commission)).
- **US sweepstakes casinos:** being banned state by state in 2026 (e.g. Indiana, Maine, Tennessee, Louisiana,
  New York) ([InfoLawGroup](https://www.infolawgroup.com/insights/2026/7/27/sweepstakes-casino-laws-in-2026-new-bans-proposed-legislation-and-regulatory-trends),
  [Venable](https://www.venable.com/insights/publications/2026/05/states-escalate-crackdown-on-sweepstakes-casinos)).

## Recommendation

- If all three of us are **18+ and fine with gambling-related work**: idea 1. It has the clearest proof
  that people pay a lot, and it suits Jack's sport and data skills.
- Otherwise: idea 2, built around the gaming collectables we already know.
- Either way, before building: check competitors' real prices on their own sites, and get 10 people
  to say they'd pay (a waitlist with a price on it is enough; no calls needed).

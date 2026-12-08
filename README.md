# Aurex

Peer-to-peer payments, a multi-provider AI hub and AI-assisted trading in stocks, crypto and futures in one web app.

| | |
|---|---|
| **Accounts** | Every customer gets a 10-digit account number (with a check digit). Identity verification in three levels raises limits as customers prove who they are, with documents reviewed by your team. Monthly statements (printable, PDF or CSV), a full download of the customer's data, and self-service account closure that keeps the records the law needs |
| **Payments** | Multi-currency wallets (19 currencies), send by @handle, email or account number, request money, currency conversion, deposits and withdrawals through pluggable payment rails, all on a double-entry ledger |
| **AI Hub** | Chat with Claude, GPT, Gemini, Mistral, Llama (Groq/Together), Grok, DeepSeek, OpenRouter's catalogue, Perplexity and self-hosted Ollama models. Responses stream live, conversations are saved, a compare mode runs up to 4 models side by side, and users can bring their own encrypted keys |
| **AI Autopilot** | Optional: the AI trades for the user on a schedule, strictly inside limits they set (per position, total invested, trades per day, minimum confidence, daily loss stop), or proposes trades for one-tap approval |
| **Reach** | Installable app (add to home screen, works offline for the app shell), shareable pay links that sign new people up and land them on the payment, WhatsApp sharing, and a free daily AI allowance |
| **Connections** | Link outside banks, cards, brokerages and crypto through Plaid, Salt Edge, Mono, SnapTrade and Coinbase, and watch any Web3 wallet by its public address, to see a combined net worth. Move money in and out with M-Pesa, MTN MoMo, Airtel Money, PayPal/Venmo, Wise (bank payouts to 160+ countries), Flutterwave and Stripe |
| **Trading** | Every US-listed stock and ETF (~12,000), hundreds of cryptocurrencies with live prices (24/7, fractional) and 20 futures contracts with real sizes, margin and leverage (long or short). A demo account with virtual cash, or each user's own Alpaca account for real stocks and crypto. Charts and indicators, plus an AI analyst that returns buy/sell/hold signals with position size, stop-loss and take-profit. Execution is one click, but the user must confirm and position caps apply |

It works out of the box with no keys at all: sandbox payments, simulated market data, a rule-based analyst and an offline demo assistant. Add keys to switch each part to real providers.

> **Read [Going to production](#going-to-production) before handling real money.** Moving customer funds legally requires licensed partners, KYC/AML and more. The code gives you a sound ledger and integration points, but it does not replace those obligations.

---

## Quick start

Requirements: **Node.js 22.13+**, which ships the built-in `node:sqlite` module. Nothing else is needed: no database server and no native modules.

```bash
npm install
```

```bash
npm run dev
```

- Web app: http://localhost:5173 (Vite, proxies `/api` to the server)
- API: http://localhost:4000

Create two accounts in two browser windows, add sandbox money and send it back and forth. To make yourself an admin, set `ADMIN_EMAILS=you@example.com`. It applies when that account registers or next signs in.

### Configuration

Copy `.env.example` to `server/.env` and fill in what you need. The server loads it automatically. Common setups:

| Goal | Set |
|---|---|
| Claude in the AI Hub and as the trading analyst | `ANTHROPIC_API_KEY` |
| Any other AI provider for every user | `OPENAI_API_KEY`, `GEMINI_API_KEY`, `OPENROUTER_API_KEY`, … |
| Real market data | `ALPACA_DATA_KEY_ID`, `ALPACA_DATA_SECRET_KEY` (a free Alpaca account works) |
| Card deposits | `PAYMENT_RAILS=sandbox,stripe`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` |
| Mobile money, cards and bank payouts in Africa | `PAYMENT_RAILS=…,flutterwave`, `FLUTTERWAVE_SECRET_KEY`, `FLUTTERWAVE_WEBHOOK_HASH` |
| M-Pesa direct (Kenya) | `PAYMENT_RAILS=…,mpesa`, `MPESA_*` |
| MTN MoMo direct | `PAYMENT_RAILS=…,mtn-momo`, `MTN_MOMO_*` |
| Airtel Money direct | `PAYMENT_RAILS=…,airtel`, `AIRTEL_*` (payouts need `AIRTEL_DISBURSEMENT_PIN` and `AIRTEL_PUBLIC_KEY`) |
| PayPal and Venmo | `PAYMENT_RAILS=…,paypal`, `PAYPAL_CLIENT_ID`, `PAYPAL_CLIENT_SECRET` |
| Bank payouts to 160+ countries | `PAYMENT_RAILS=…,wise`, `WISE_API_TOKEN`, `WISE_PROFILE_ID` |
| Skrill wallets | `PAYMENT_RAILS=…,skrill`, `SKRILL_EMAIL`, `SKRILL_SECRET_WORD`, `SKRILL_API_PASSWORD` |
| Cash pickup worldwide | `PAYMENT_RAILS=…,moneygram`, `MONEYGRAM_CLIENT_ID`, `MONEYGRAM_CLIENT_SECRET`, `MONEYGRAM_PARTNER_ID` |
| Link outside banks, brokerages and crypto | Any of `PLAID_*`, `SALTEDGE_*`, `MONO_*`, `SNAPTRADE_*`, `COINBASE_*` (see [Connections](#connections)) |
| Live exchange rates | `FX_LIVE=true` |

Users can also add their own AI keys and Alpaca keys under **Settings**. These are stored encrypted with AES-256-GCM.

### Scripts

| Command | What it does |
|---|---|
| `npm run dev` | API (tsx watch) + web (Vite) with hot reload |
| `npm test` | Server test suite (Vitest + Supertest) |
| `npm run typecheck` | TypeScript checks for server and web |
| `npm run build` | Compiles the server to `server/dist` and the web app to `web/dist` |
| `npm start` | Runs the built server, which also serves the built web app |

---

## Architecture

```
web/  (React 19 + Vite)                 server/  (Express 5 + node:sqlite)
┌──────────────────────────┐   /api    ┌──────────────────────────────────────────┐
│ Dashboard · Wallet       │ ────────▶ │ routes/     auth, payments, ai, trading, │
│ Payments · AI Hub        │  cookies  │             settings, admin, webhooks    │
│ Trading · Settings       │  + SSE    │ services/   ledger ─ payments ─ fx       │
└──────────────────────────┘           │             rails/  sandbox · stripe     │
                                       │             ai/     anthropic SDK ·      │
                                       │                     OpenAI-compatible ·  │
                                       │                     demo                 │
                                       │             trading/ market · indicators │
                                       │                     · paper · alpaca ·   │
                                       │                     analyst              │
                                       │ SQLite (WAL) – one file, migrations      │
                                       └──────────────────────────────────────────┘
```

### Payments: the ledger

Every money movement is a **journal** of signed **entries**. For each currency the entries sum to zero, so money is only ever moved, never created or lost. Some guarantees:

- Amounts are integer minor units (cents). Decimal input is parsed without floating-point maths.
- Balances are cached on accounts, updated in the same transaction, and protected by a `CHECK` constraint, so an account can't be overdrawn even by a bug.
- Ledger entries are immutable: database triggers reject `UPDATE`/`DELETE`, and corrections are new journals.
- Transfers, conversions and withdrawals accept an **idempotency key**, so a retried request never pays twice.
- Withdrawals move funds into a `clearing` account *before* calling the payment rail, then settle or reverse.
- Per-transaction and rolling 24h limits are applied in USD-equivalent, and depend on the customer's verification level (see [Accounts](#accounts-and-identity-verification)).
- `GET /api/admin/overview` (and the Admin page) runs a full integrity check: journals balance, cached balances match entries, and system totals net to zero.

System accounts: `external` (the outside world), `clearing` (withdrawals in flight), `fees`, `fx`.

**Reading the books** (Admin → Ledger & records). Everything here is computed from the immutable entries, so any figure can be recomputed and checked:

- **Trial balance** for now or the end of any past day: per currency, what customers are owed, external, clearing, fees and FX, with a check that each currency sums to zero. Download as CSV.
- **Journals:** search by journal reference, transfer id or the provider's reference, filter by kind, currency, customer and dates, and open any journal to see its entries (debit, credit and the account's balance after each one) and the deposit, withdrawal or payment request it belongs to.
- **End-of-day snapshots:** after each day ends (UTC) the server stores that day's closing totals per currency, the money moved and the journals posted. Opening the page recomputes the last 31 days from the entries and flags any figure that changed after the day closed.
- **Export:** every entry in a date range (up to a year) as CSV with debit and credit columns, for accounting software. It needs a recent sign-in and is written to the audit log.

Customers can download their wallet activity for any dates (up to a year) as CSV from Account → Statements, alongside the monthly statements.

### Real money: payout review, monitoring and safeguarding

These provisions matter once real money flows through the rails.

**Payout review (two people for money leaving).** A withdrawal at or over `PAYOUT_REVIEW_USD` ($1,000), or from a customer with an open medium or high monitoring alert, isn't sent straight away:

- The money moves to clearing so it can't be spent twice. The customer sees "In review", and admins get an alert.
- Under **Admin → Withdrawals to review**, a second admin either approves it (it goes to the payment provider then) or returns the money with a reason the customer sees.
- Nobody can review their own withdrawal, and decisions need a recent sign-in and are audited.
- `PAYOUT_REVIEW=false` turns this off.

**Transaction monitoring.** Every deposit, payment and withdrawal is checked against common money-laundering patterns:

| Pattern | Severity |
|---|---|
| A single payment at or over `MONITOR_LARGE_USD` ($3,000) | medium |
| Money withdrawn within a day of arriving (80% or more of it) | high |
| Three or more payments in a day just under the per-payment limit (structuring) | medium |
| Paying, or being paid by, 10 or more different people in a day | medium |
| A withdrawal from an account less than 3 days old | medium |

Alerts appear under **Admin → Monitoring alerts** and on the customer's admin page. An admin clears them with a note, or escalates them (optionally freezing the account). Customers never see alerts: in most AML regimes, telling a customer they're under review ("tipping off") is itself an offence.

**Case files.**
- **Notes:** every alert has a case file of running notes, which the database won't let anyone edit or delete.
- **Reporting decision:** each escalated case gets one, either filed with the Financial Intelligence Unit (with the FIU's reference and the filing date) or not reported (with the reasons).
  - The decision is final; later information goes in a note.
  - Not reporting closes the case.
- **Reporting register:** the **Reporting register** button exports every decision as CSV.
- **Audit:** opening a case file, adding notes and making decisions are all audited. Nobody can work on alerts about their own account.

**Sanctions screening.** Aurex downloads four official lists from their sources and checks them daily: the **UN Security Council Consolidated List**, the **US Treasury OFAC SDN list** (with its aliases), the **EU Consolidated Financial Sanctions List** and the **UK Sanctions List**. You can add **your own list** (national designations, or anyone else your regulator or banks name) by uploading a CSV under Admin → Sanctions lists.

- **Who is screened, and when:**
  - customers, on the legal name and date of birth in their identity details and on the name they gave at sign-up;
  - payout recipients (people and companies), before money is sent;
  - every customer again whenever the lists change.
- **How names are matched:** word order, accents, punctuation, titles and small spelling differences (Eric/Erik) don't hide a match, and a listed person born more than a year apart is ruled out.
- **What a possible match does:**
  - It opens a high-severity alert under **Admin → Monitoring alerts**.
  - Until someone clears it, the customer can't send or withdraw, nobody can pay them, their identity check isn't approved automatically, and any payout waits for review (even with `PAYOUT_REVIEW` off).
  - The message they see is deliberately generic.
  - A cleared false positive stays cleared on later re-screens.
- **Evidence:** every screening is recorded, with its outcome but not the name itself.
- **Admin → Sanctions lists** shows each list's size and age, updates them on demand, and checks any name by hand.
- **If a download fails or looks broken**, the previous copy is kept and the security checklist warns.
- **Your own list:** a CSV with a header row: `name`, and optionally `type` (individual or entity), `aliases` (separated by `;`), `born`, `reference`, `programme` and `country`. A new upload replaces the old one, and everyone is re-screened. Uploads and removals are audited.
- **Settings:** `SANCTIONS_SCREENING` (on by default), `SANCTIONS_LISTS` (default `un,ofac,eu,uk`), and the download addresses `SANCTIONS_UN_URL`, `SANCTIONS_OFAC_SDN_URL`, `SANCTIONS_OFAC_ALT_URL`, `SANCTIONS_EU_URL` and `SANCTIONS_UK_URL`.

**Safeguarding** (Admin → Ledger & records → Safeguarding). Customers' money must be kept apart from the business's own and be there in full.

- **Register where the money is held:** safeguarding bank accounts, mobile-money (e.g. an M-Pesa paybill) and provider balances. Account numbers are stored encrypted, and viewing one is audited.
- **Record balances:** type them in from statements, or fetch them from **Stripe**, **Wise**, **Flutterwave** and **Airtel Money** with the server's keys.
- **Reconciliation** compares, per currency, what Aurex owes (every customer wallet, including savings, group and business wallets, withdrawals not yet paid out, and money held in escrow or on cards) with the latest balances held:
  - The result is **covered**, **shortfall** or **not verified** (no account, or a balance older than `SAFEGUARDING_STALE_HOURS`, 48).
  - It runs every 6 hours and on demand. Results are stored and can't be changed, and a shortfall alerts every admin.
- **Income to move out:** fees and FX income belong to the business. After moving them from the safeguarding account to the operating account at the bank, record the sweep, which posts an `income_sweep` journal so the books keep matching the money held.
- **Who holds customers' assets:**
  - Wallet and escrow money is held by Aurex (safeguarded).
  - Crypto in Aurex crypto wallets is listed separately: it isn't e-money, so safeguarding doesn't cover it, and it stays out of the reconciliation.
  - Stocks and crypto on real accounts are held by the customer's own Alpaca account.
  - Linked accounts stay at their bank or broker (read-only).
  - Demo money is virtual.

**Payment rails** are how money enters and leaves the platform (`server/src/services/rails`):

| Rail | Deposits | Withdrawals | Notes |
|---|---|---|---|
| `sandbox` | instant | instant | Test money. Account numbers ending in `0000` fail, to demo reversals |
| `stripe` | Stripe Checkout | – | Wallet credited only from the signed `checkout.session.completed` webhook. Point Stripe at `POST /api/webhooks/stripe` |

Rails included: `sandbox`, `stripe`, `flutterwave`, `mpesa`, `mtn-momo`, `paypal`, `wise`, `skrill` and `moneygram` (see [Connections](#connections)). To add another rail, implement the `PaymentRail` interface in `rails/types.ts` and register it in `rails/index.ts`. The ledger and UI don't change.

### Escrow

Escrow lets two Aurex customers trade safely: the buyer's money is held until they say the goods or service arrived as agreed (**Escrow** in the app menu, or **Payments → Pay with escrow**).

**Creating a deal and who owns it.**
- Either side opens it, as the buyer or the seller, with the other person's @handle, phone or email.
- It records the title and terms, the amount and currency, an optional "deliver by" date, and the buyer's checking time (1 to `ESCROW_MAX_INSPECTION_DAYS` days, 3 by default).
- The person who opened it is the deal's owner. The other side accepts or declines before any money moves.
- Every deal shows **where the money is and whose it is**, for example: "KES 32,500.00 is held by Aurex in escrow for this deal. It belongs to @buyer until it's released to @seller."

**How the money moves** (each step is a balanced ledger journal):

| Step | Who | Ledger |
|---|---|---|
| Fund | buyer (recent sign-in needed) | `escrow_fund`: buyer's wallet → the `escrow` account. Counts toward the buyer's daily limits and is monitored like a payment |
| Mark delivered | seller, with a note | starts the checking time |
| Release (all or part) | buyer (recent sign-in needed) | `escrow_release`: escrow → seller, less the fee (`ESCROW_FEE_BPS`, 0 by default) |
| Refund (all or part) | seller, at any time | `escrow_refund`: escrow → buyer |
| Claim a refund | buyer, if nothing was delivered by the deliver-by date | `escrow_refund` |
| Auto-release | the server, every 10 minutes | releases what's left once the checking time ends without a dispute |

**Disputes.** Either side can open one with the reason. It stops auto-release and alerts every admin. Under **Admin → Escrow disputes** an admin reads the timeline and notes and splits what's held between the seller and the buyer, with a decision both see. The split must add up to what's held, decisions need a recent sign-in and are audited, and nobody can decide a deal they're part of.

**Other rules.**
- Both sides need identity level `ESCROW_MIN_KYC_LEVEL`: 0 on test-money servers, 1 otherwise. Frozen accounts and sanctions matches can't use escrow.
- An account with an open deal can't be closed, and deals are included in the customer's data download.
- Escrow money is customers' money: safeguarding counts it in what Aurex owes (shown as "held for customers").
- `ESCROW_ENABLED=false` turns escrow off.
- **Before real money:** holding money for others as escrow is regulated in most countries. In Kenya, use a licensed escrow provider or a trust account at a bank under a lawyer-drafted escrow agreement, and check whether your payment-service licence from the Central Bank covers it.

### Savings, group, business and crypto wallets

Next to the main wallet, customers can open more wallets (**Wallet → Your wallets**). Each holds one currency. Moving money between them and the main wallet is free.

| Wallet | Who | What it does |
|---|---|---|
| **Savings** | just the owner | A goal and target date with progress, an optional **lock** (nothing comes out until the date; it can be extended but never shortened or removed, up to 5 years) and **auto-save** from the main wallet every day, week or month. A save there isn't money for is skipped and the customer is told. Auto-save stops by itself when the goal is reached. |
| **Group (chama)** | owner, admins, members | Members **contribute** from their main wallets, optionally against a weekly or monthly contribution, and everyone sees who's paid this period. Money leaves only as a **payout** to someone's main wallet once 1 to 10 admins approve (set by the owner). The person who asked can never approve their own payout, so no one person can move the group's money. |
| **Business** | owner, admins, members, viewers | For approved business accounts only. The owner adds money; the owner and admins pay people straight away up to an optional **approval limit**, and above it (or when an admin pays themselves) a second admin must approve. Members ask for payments, viewers only see. |
| **Crypto** | one per customer | Buy BTC, ETH, SOL, USDT or USDC with money from any main wallet, sell back to any currency, and send to other Aurex customers instantly and for free. Prices are Coinbase's public prices (simulated on test servers); USDT and USDC count as $1. Buying and selling carry `CRYPTO_FEE_BPS` (1% by default). There are no blockchain deposits or withdrawals. |

How the money moves:

| Step | Who | Ledger |
|---|---|---|
| Add money / move out | savings owner, business owner (not while locked) | `wallet_move`: main wallet ↔ the wallet's account |
| Contribute | group members (recent sign-in needed) | `wallet_contribution`: main wallet → group. Counts toward the member's daily limits and is monitored like a payment |
| Pay out | when approved (recent sign-in needed to approve) | `wallet_payout`: wallet → the recipient's main wallet. Business payouts count toward the business owner's limits; every payout is monitored |
| Buy / sell crypto | the customer | `crypto_buy` / `crypto_sell`: main wallet ↔ the `crypto` desk account, fee to `fees`, and the asset between the desk and the customer's crypto wallet |
| Send crypto | the customer (recent sign-in needed) | `crypto_send`: crypto wallet → their crypto wallet. Counts toward daily limits at its dollar value |

- Every wallet has its own ledger account per currency or asset (owner type `wallet`). Balances can't go negative, and the ledger, the trial balance (as customer funds), safeguarding, reconciliation and the admin's customer totals all count wallet money as customer money. The `crypto` desk account can go negative in an asset, like the FX account, and sits with FX in the trial balance.
- Payouts wait until there's enough in the wallet; an approval that would overdraw it is refused and the request stays open. Leaving or being removed cancels the payouts you asked for, and closing a wallet (only when it's empty) cancels everything still waiting.
- Everyone involved is notified: invitations, payouts waiting for approval, approvals, rejections, money received, rule changes and skipped auto-saves.
- A customer can't close their account while they own a wallet with money in it, hold crypto, or belong to someone else's group or business wallet. The data export includes every wallet and the crypto wallet's history, and the admin's customer page lists them.
- Group and business wallets and the crypto wallet need identity level `WALLETS_MIN_KYC_LEVEL` (0 on test-money servers, 1 otherwise). Frozen accounts and sanctions matches can't use them. `WALLETS_MAX_PER_USER` (20) caps open wallets, and `WALLETS_ENABLED=false` turns all of it off.
- **Before real money:**
  - Group wallets hold money for a group; check whether your payment-service licence covers that, and whether a registered chama should use its own bank account instead.
  - Crypto is off on any server with a real payment rail until `CRYPTO_WALLET_ENABLED=true` is set, because the customers' crypto must actually be held for them. In Kenya that means a virtual asset service provider licence under the VASP Act 2025, or working through a licensed custodian, with the desk's position covered by crypto it holds there.

### Accounts and identity verification

Everything about a customer's account lives on the **Account** page (click your name in the sidebar).

**Account numbers.** Each customer gets a 10-digit number, shown as `1234 567 890`. The last digit is a Luhn check digit, so a mistyped number is rejected instead of paying a stranger. People can pay an account number the same way they pay an @handle or email. Accounts created before this feature get a number on the next start.

**Identity verification (KYC)** has three levels. Limits are in US-dollar equivalent and apply to each payment, withdrawal and deposit, and to the rolling 24 hours:

| Level | What the customer provides | Per payment | Per 24 hours |
|---|---|---|---|
| 0 · Basic | Email sign-up | `TIER0_TX_USD` ($200) | `TIER0_DAILY_USD` ($500) |
| 1 · Verified identity | Legal name, date of birth (18+), nationality, phone, home address, an ID document (passport, national ID or driving licence; front, plus back for cards), and a selfie holding the ID | `TIER1_TX_USD` ($2,000) | `TIER1_DAILY_USD` ($5,000) |
| 2 · Enhanced | Occupation, source of funds, expected monthly volume, whether they hold a public role (PEP), and a proof of address from the last 3 months | `MAX_TX_USD` ($10,000) | `DAILY_LIMIT_USD` ($25,000) |

- Details and documents are encrypted with AES-256-GCM (and re-encrypted when `MASTER_KEY` rotates). Uploads are checked by their content, not their name: JPEG, PNG, WebP or PDF, 1 KB to 5 MB, and a selfie must be a photo.
- Submissions go to **Admin → Identity verification**. Reviewers see the details and the documents, and approve or send back with a note the customer sees. Opening a document is written to the audit log, and nobody can review their own submission.
- **Government record checks (Smile ID):** with `SMILEID_PARTNER_ID` and `SMILEID_API_KEY` set, each identity submission's ID number is checked with the issuing government (for example Kenya's IPRS or Nigeria's NIMC) through Smile ID's Enhanced KYC (v3 API).
  - Aurex asks Smile ID which ID types each country supports and checks the number's format first.
  - It then compares the name and date of birth on record with what the customer entered, and shows the outcome on the review card.
  - `SMILEID_AUTO_APPROVE=true` approves level 1 automatically when the record confirms the ID and the name and birth date match (and there's no sanctions match). Anything else waits for a person.
- Selfie check (`SMILEID_SELFIE_CHECK=true`): Smile ID's SmartSelfie Compare also compares the selfie with the photo on the front of the ID document.
  - Reviewers see "same face", "different face" or "couldn't compare".
  - With auto-approval, both the government record and the selfie must pass.
  - PNG and WebP photos are turned into JPEG in the browser, since Smile ID needs JPEG.
  - It doesn't include a liveness check. For that, use the live selfie below.
- Live selfie (`SMILEID_LIVENESS=true`): customers take their selfie with Smile ID's camera component (`@smileid/web-sdk`, pinned to 12.2.3 and loaded only on that step), which asks them to move a little.
  - At submission, Smile ID's Biometric KYC checks the ID number with the issuing authority, compares the live selfie with the photo on that record, and checks liveness. It replaces the plain government check.
  - The liveness frames are encrypted until they're sent, then deleted.
  - Reviewers see "live selfie matches the government photo" and "liveness passed" (or a possible spoof). Auto-approval needs a clear result.
  - While it's on, the page's security policy allows the camera, WebAssembly, and Smile ID's face-detection files from `web-models.smileidentity.com`. The component's animation player is also allowed from jsdelivr or unpkg.
  - Smile ID's package doesn't state a licence; it's provided for Smile ID customers, so check your agreement covers it.
  - Results arrive at `/api/webhooks/smileid`, which checks Smile ID's signature (HMAC with your API key) and refuses old timestamps.
  - Use `SMILEID_ENV=sandbox` until you've run a few test checks, then `production`. Smile ID gives Enhanced KYC access to licensed organisations, so request it from them.
  - Countries or ID types Smile ID doesn't cover go straight to a person, as before.
- `KYC_AUTO_APPROVE=true` approves complete submissions instantly. Use it only for testing, or once a verification provider makes the decision for you.
- `KYC_LIMITS=false` turns the levels off and applies `MAX_TX_USD` / `DAILY_LIMIT_USD` to everyone. Admin accounts are never tiered.

**Statements.** Customers pick a month and a wallet and get the opening balance, every movement and the closing balance, built from the ledger. The page prints cleanly, so "Save as PDF" in the browser gives a PDF statement, and there's a CSV download. Cells that would start a spreadsheet formula are neutralised.

**Keeping details current.** The identity check doesn't ask for the ID's expiry date. A verified customer is asked to update their identity details every `KYC_REFRESH_YEARS` (3 by default; `KYC_REFRESH_HIGH_RISK_YEARS`, 1, for confirmed PEPs and customers with an escalated case).
- **Reminders:** in the app and by email, 30 days before and on the due date.
- **After `KYC_REFRESH_GRACE_DAYS` (30):** sending and withdrawing pause until they re-verify with fresh photos. The grace period runs from their first reminder too, so nobody is paused without warning. Receiving keeps working, and nothing is held while an update is being reviewed.
- **Admin:** a list shows who is due, overdue or paused. `KYC_REFRESH_YEARS=0` switches it off.

**Limits by country.** Where a regulator sets its own limits for a verification level (tiered KYC), Admin → Limits by country sets them, with the rule they follow.
- **Who they apply to:** customers, by the country in their verified address. Everyone else keeps the defaults, and nothing goes above `MAX_TX_USD`/`DAILY_LIMIT_USD`.
- **Approval:** each change needs a second admin.
- **Where they're shown:** on the public fees page.

**Your data.** "Download my data" exports a JSON file with the profile, verification details, wallets, transactions, payment requests, deposits and withdrawals, linked accounts, trading, AI conversations, academy progress and security history. Password hashes, 2FA secrets and API keys are never included. It needs a recent sign-in and is rate-limited.

**Closing an account.** The customer types their @handle to confirm. Closing is blocked while money is left in any wallet, a deposit or withdrawal is in flight, the account is an admin, or a live brokerage is connected. It signs them out everywhere and deletes AI chats, keys, linked accounts and the watchlist. The ledger, verification records and audit trail are kept, as financial law requires. An admin can reopen a closed account.

**Admin tools.** Admin → Customers searches by name, @handle, email or account number. Each customer has a page with their profile, balances, limits, verification (with documents), recent activity, deposits and withdrawals, trading, sessions, security events and internal notes. From there an admin can freeze or reopen the account, set custom limits (leave them empty to use the level's default), set the verification level by hand with a reason, and add notes. Every view and change is audited.

### AI Hub

- **Anthropic** uses the official `@anthropic-ai/sdk`. Default model: `claude-opus-5-5`. Server-side refusal fallback (`fallbacks: "default"`) is enabled on models that support it, so a safety-classifier decline is retried on Anthropic's recommended fallback model instead of failing.
- **OpenAI-compatible providers** share one adapter (`ai/openaiCompat.ts`). Adding a provider is usually one entry in `ai/providers.ts`.
- **Model discovery:** each provider's catalogue loads live from its `/models` endpoint when a key is present. Users can also type any model id.
- **Credentials:** the user's own key is used first, then the server-wide key from the environment.
- Replies stream to the browser over **Server-Sent Events**. Closing the tab aborts the upstream request.
- The offline **demo** provider keeps everything usable without keys.

### Trading

**Demo accounts, the academy and real accounts**
- Every user starts with a **demo account** of virtual money. They can restart it any time with a balance from $1,000 to $1,000,000.
- **Learn** (`/app/learn`) has 27 lessons in five tracks. Each ends with a quiz graded on the server (80% to pass); the answers never reach the browser.
  - **Essentials** (required for a real account): how markets work, order types, risk and position sizing, reading charts, trading with the AI analyst, and going live.
  - **Stocks:** valuing a company (earnings, P/E, value traps), earnings and price gaps, building a portfolio (sectors, index funds, dollar-cost averaging, rebalancing), dividends and compounding, and swing-trading setups.
  - **Crypto:** the basics of crypto and futures, what gives a coin value (supply, stablecoins, unlocks), trading big swings (sizing, ATR stops), keeping crypto safe (recovery phrases, scams), and cycles and taking profit.
  - **Futures:** reading a contract (multipliers, ticks, notional value, rolling), margin maths and sizing from the stop, hedging a portfolio, and trading hours and reports.
  - **Building profit:** the honest evidence on trading and investing, expectancy, reward-to-risk, position sizing and drawdowns, a trading plan and journal, trading psychology, and testing a strategy before risking money. No lesson promises profit; they teach the process traders use to try to come out ahead.
  - **Practice missions** are detected from demo activity: first buy, a limit order, a sale, three different stocks, a crypto trade, a futures position, going short with futures, closing a trade in profit, an AI analysis and a watchlist.
- **Upgrade to real** (`/app/upgrade`) requires:
  - a verified email and 2FA;
  - the six core quizzes passed and `LIVE_MIN_PRACTICE_TRADES` demo trades;
  - an appropriateness questionnaire and four acknowledgements.
- The questionnaire gives warnings for risky answers (for example, speculating with no experience or limited savings). The user must acknowledge them before applying.
- The applicant must be 18+, and `LIVE_COUNTRIES` can restrict where real accounts are offered. Personal details are encrypted with `MASTER_KEY`.
- Admins review applications under Admin → Real-account applications, or set `LIVE_UPGRADE_AUTO_APPROVE=true`.
- Live brokerage keys and the live broker are refused until the application is approved and `ALLOW_LIVE_TRADING=true`. Revoking an approval returns the user to their demo account immediately.
- Real trades go through the user's own licensed broker (Alpaca), which runs its own identity checks; Aurex never holds securities.

- **Markets** (symbols tell them apart: `AAPL`, `BTC-USD`, `ES=F`; `BTC/USD` and `/ES` are accepted too):
  - **Stocks and ETFs:** every US listing (~12,000), from Nasdaq Trader's daily symbol files (`STOCK_DIRECTORY=nasdaq`, the default; `builtin` limits search to ~60 popular names). Prices from Alpaca (real, IEX feed) when the user or server has Alpaca keys, otherwise a deterministic simulator that prices any listed ticker, clearly labelled.
  - **Crypto:** every coin Coinbase trades against USD (~400, stablecoins excluded), with live prices and daily history from Coinbase's public market data, no key needed (`CRYPTO_DATA=coinbase`, the default; `simulated` for offline use). Trades 24/7 in fractions (up to 8 decimals, $1 minimum).
  - **Futures:** 20 front-month contracts (E-mini and micro S&P 500, Nasdaq-100, Dow, Russell 2000; WTI crude, micro crude, natural gas; gold, micro gold, silver, copper; corn, wheat, soybeans; 10-year Treasury note; euro FX; CME Bitcoin and Micro Bitcoin) with real multipliers, tick sizes and approximate exchange margin. Prices are simulated, because live futures data needs a paid exchange licence. Demo account only: Alpaca doesn't offer futures.
- **Brokers:** the built-in demo broker or the user's **own** Alpaca account through their own keys. The demo broker fills market orders instantly and limit orders when the price crosses. Stocks and crypto are long-only and paid in full; futures are margined, go long or short, settle profit and loss to cash as positions close, and are closed automatically if the account falls below maintenance margin (a margin call, shown in the order history). The Alpaca broker trades stocks and crypto (`BTC-USD` becomes Alpaca's `BTC/USD`, good-till-canceled) and refuses futures. Live Alpaca accounts are refused unless the operator sets `ALLOW_LIVE_TRADING=true`.
- **AI analyst:** computes SMA 20/50/200, RSI, MACD, ATR, volatility, returns and the 52-week range, then asks the selected model for a structured signal. Claude responses use structured outputs, which are schema-guaranteed; other providers use JSON mode plus validation. The default choice, Auto, uses the best connected model (`AI_DEFAULT_MODEL` first, then the first connected provider in catalogue order) and falls back to a transparent rule-based model when no AI is connected or the AI call fails. The Trading page shows whether the analyst is online. New Autopilot settings start on Auto too.
- **Guardrails** are enforced on the server:
  - Every AI-originated order needs explicit confirmation.
  - Each signal can be executed only once.
  - AI buys are capped at `AI_MAX_POSITION_PCT` of portfolio equity (default 10%); for futures the cap applies to the margin a new position ties up.
  - "Sell" without a position is downgraded to "hold" for stocks and crypto, which are long-only. For futures it means going short.
  - The autopilot trades stocks and crypto only, never leveraged futures.

**Trading records** (Trading → Records & P&L):

- Every execution is stored once, in an immutable trade record: quantity, price, value, the contract multiplier, how much of a position it closed, the cost basis and the realised profit or loss, and the position and cash after it. Demo orders are recorded as they fill. Real (Alpaca) orders are recorded when Alpaca reports them final, including what filled before a cancel. Their profit or loss is left as "unknown", because Aurex may not have seen the account's earlier trades.
- Stocks and crypto use the **average-cost method**. Futures realise profit or loss as positions are reduced, closed or flipped.
- The demo account has a **cash journal**: every buy, sale, futures settlement and reset, with the balance after it. It always adds up to the account's cash, and Admin → Ledger & records → Trading checks that for every account.
- Each portfolio is **valued once a day** (and whenever the customer opens Trading), which draws the value chart.
- Reports: performance since the last demo reset (change in value, largest fall from a peak, win rate, profit factor, best and worst trade), realised profit and loss by year, month and symbol, and the full trade history with filters. Each downloads as CSV.
- Orders filled before trading records existed are added from the order history on the next start. Their profit or loss is unknown.

### AI Autopilot

`server/src/services/trading/autopilot.ts`. Off by default; each user switches it on after accepting a plain-language summary of what it will do. A background scheduler (started in `index.ts`) runs each user's autopilot at their chosen interval. On every run:

1. **Safety first:** live (real-money) accounts are refused unless the server sets `ALLOW_LIVE_AUTOPILOT=true` *and* the user opts in. Alpaca accounts only trade while the market is open. If the portfolio is down more than the user's daily loss limit since the day started, the autopilot pauses until the user resumes it.
2. **Exits:** positions it opened are sold at the AI's stop-loss or take-profit.
3. **Decisions:** the analyst reviews each watched symbol (up to 10). It acts only at or above the user's confidence threshold, sizes buys within the per-position and total-invested caps (never above `AI_MAX_POSITION_PCT`), and stops at the daily trade limit. In "ask me first" mode it records proposals the user approves with one tap.
4. **Logging:** every decision, including holds and errors, is logged and shown in the Trading page. Three failed runs in a row pause it.

Orders record who placed them (`placed_by`: user or autopilot).

### Connections

**Connections** links accounts a user holds elsewhere: banks, cards, brokerages and wallets. Aurex reads their balances and shows a combined net worth, converted to the user's default currency at mid-market rates. No one network reaches every institution in the world, so Aurex goes through licensed aggregators, each covering a region:

| Provider | Coverage | Keys | Webhook |
|---|---|---|---|
| Plaid (Hosted Link) | US, Canada, UK, Europe | `PLAID_CLIENT_ID`, `PLAID_SECRET`, `PLAID_ENV` | `/api/webhooks/plaid` |
| Salt Edge (AIS v6) | Europe, Middle East, Asia, Latin America, Africa | `SALTEDGE_APP_ID`, `SALTEDGE_SECRET` | none (the redirect completes the link) |
| Mono (beta) | Nigeria and other African markets | `MONO_SECRET_KEY`, `MONO_WEBHOOK_SECRET` | `/api/webhooks/mono` |
| SnapTrade | Retail brokerages (Schwab, Fidelity, Robinhood, IBKR, …) | `SNAPTRADE_CLIENT_ID`, `SNAPTRADE_CONSUMER_KEY` | none |
| Coinbase (OAuth) | Crypto and cash held at Coinbase | `COINBASE_CLIENT_ID`, `COINBASE_CLIENT_SECRET` | none; redirect URI `/api/connections/oauth/coinbase/callback` |
| Web3 wallets (watch-only) | Any public address on Bitcoin, Ethereum, Base, Arbitrum, Optimism, Polygon, BNB Chain and Solana | none (public endpoints; optional `WEB3_*_RPC`, `WEB3_BITCOIN_API`) | none |
| Demo institutions | Six simulated banks and a brokerage | on with the `sandbox` rail; `DEMO_INSTITUTIONS=false` hides them | none |

How it works:

- The user picks a provider and is sent to that provider's own consent page. Their bank password never touches Aurex.
- The provider redirects back to `/app/connections?callback=<provider>&link=<id>`. The server then confirms the link with the provider and stores the access token encrypted (AES-256-GCM).
- Webhooks never mark a link active on their own. They only make the server ask the provider again.
- Linked balances are **read-only snapshots**. They never enter the ledger. Moving money in or out of an Aurex wallet still goes through a payment rail.
- **Disconnect** revokes access at the provider (best effort) and deletes the stored token and accounts.

Each provider needs its own operator agreement and keys, and production access usually needs the provider's review. The provider cards in the app tell admins which variables to set.

**Replacing the demo institutions with real ones:**

1. **Sign up with the providers for your customers' countries.** For Kenya and Nigeria that is Mono. Salt Edge covers few African banks. Web3 wallets need no keys and are already real.
2. **Put the keys on the server**, then run `install.sh` again. The provider's card changes from "Not set up" to "Connect".
   - **Secrets** (`*_SECRET`, `*_SECRET_KEY`, `*_CONSUMER_KEY`): create each one in Parameter Store under `PARAM_PREFIX` as a SecureString, for example `/aurex/prod/MONO_SECRET_KEY`. Or add them to `deploy/server/.env`.
   - **IDs** (`PLAID_CLIENT_ID`, `SALTEDGE_APP_ID`, `SNAPTRADE_CLIENT_ID`, `COINBASE_CLIENT_ID`) and settings such as `PLAID_ENV=production`: add them to `deploy/server/.env`.
3. **Register the webhook and redirect URLs** from the table above in the provider's dashboard.
4. **Turn the demo banks off.** Add `DEMO_INSTITUTIONS=false` to `deploy/server/.env` and run `install.sh` again. Taking `sandbox` out of `PAYMENT_RAILS` (real money only) turns them off too.
   - Demo banks that customers already linked stay listed, marked "Needs attention", until they disconnect them.
   - Their made-up balances stop counting in net worth straight away.

Coinbase links with OAuth. The `state` carries the link id plus a nonce, and only the nonce's hash is stored and checked. Refresh tokens are single-use, so each one is saved the moment it rotates and syncs never run twice at once. Crypto is valued in USD with Coinbase's public rates so it counts toward net worth.

**Web3 wallets** are watch-only. The customer pastes a public address (MetaMask, Coinbase Wallet, Trust Wallet, Phantom, Ledger…), and Aurex reads its balances from public blockchain data.

- **Nothing can be moved:** no key is involved and nothing is ever signed.
- **Address types**, recognised by format with their checksums verified:
  - `0x…` addresses are checked on Ethereum, Base, Arbitrum, Optimism, Polygon and BNB Chain, for the network's coin plus USDC and USDT (and DAI and WBTC on Ethereum). The token contracts were verified on-chain.
  - Bitcoin: legacy, SegWit and Taproot addresses.
  - Solana: SOL, USDC and USDT.
- **Valuation:** balances are priced with the same live crypto prices as Trading, and count in net worth.
- **Secrets are refused:** anything that looks like a recovery phrase or private key is refused, first in the browser (so it never leaves the device) and again on the server, which never stores or repeats it.
- **Privacy:** the address is stored encrypted, its identifier is a keyed hash, and only a shortened form (`0xd8da…6045`) is shown.
- **Outages:** a network that doesn't answer keeps its last balances instead of dropping out of net worth.
- **Endpoints:** free public endpoints by default. Point `WEB3_ETHEREUM_RPC`, `WEB3_BASE_RPC`, `WEB3_ARBITRUM_RPC`, `WEB3_OPTIMISM_RPC`, `WEB3_POLYGON_RPC`, `WEB3_BNB_RPC`, `WEB3_SOLANA_RPC` and `WEB3_BITCOIN_API` at your own node or a provider such as Alchemy or Infura for heavier use. `WEB3_WALLETS=false` turns the feature off.
- **Limit:** up to 25 wallets per customer.

**Payment rails** move money in and out of the Aurex wallet:

| Rail | Deposits | Payouts | Currencies | How a result is confirmed |
|---|---|---|---|---|
| `stripe` | Cards, Apple Pay, Google Pay (hosted checkout) | none | many | Checkout Session lookup and signed webhook |
| `flutterwave` | Card, bank, mobile money (hosted checkout) | Banks and mobile wallets (needs a bank/network code, e.g. `MPS`) | NGN, GHS, KES, UGX, TZS, ZAR, ZMW, USD, EUR, GBP | `verify_by_reference`, transfer lookup; webhook needs `verif-hash` |
| `mpesa` | STK Push: PIN prompt on the customer's phone | B2C to M-Pesa | KES (whole shillings) | STK Push Query; B2C results by callback |
| `mtn-momo` | Request to Pay: PIN prompt on the phone | Disbursement transfer | The market's currency | `GET …/requesttopay/{id}` and `GET …/transfer/{id}` |
| `paypal` | PayPal approval, then capture | PayPal (email/phone) or Venmo (US, USD) | USD, EUR, GBP, CAD, AUD, CHF, JPY, MXN | Order and capture lookup; payout batch lookup |
| `wise` | none | Bank accounts in 160+ countries | 18 of Aurex's currencies | Transfer status lookup |
| `skrill` | Skrill Quick Checkout (wallet, cards, local methods) | To a Skrill account email | EUR, USD, GBP, CAD, AUD, CHF, JPY, INR, AED, ZAR | Merchant Query Interface; status notification with `md5sig` |
| `moneygram` | none | Cash pickup in 200+ countries (reference number + ID) | `MONEYGRAM_SEND_CURRENCIES` | Quote → update (compliance screening) → commit; Status API (`RECEIVED` = collected) |

Details:

- **No redirect or webhook moves money on its own.** Aurex asks the provider for the real state first. The exception is M-Pesa B2C, because Safaricom offers no synchronous lookup. Those results are only accepted on a callback URL that contains a secret derived from `MASTER_KEY`, and their conversation ids must match the payout Aurex sent. A B2C queue timeout leaves the payout pending for review rather than guessing.
- **Idempotency.** MoMo `X-Reference-Id`, Wise `customerTransactionId`, PayPal `PayPal-Request-Id`, M-Pesa `OriginatorConversationID`, Skrill `frn_trn_id` and MoneyGram `X-MG-ClientRequestId`/`partnerTransactionId` all derive from Aurex's transfer id, so a retry can't pay twice.
- **Skrill** deposits are confirmed through the Merchant Query Interface. Without an API password, the status notification is accepted only when its `md5sig` matches the secret word, and only for the amount and currency Aurex asked for. Payouts need the API enabled for the server's IP.
- **MoneyGram** payouts give the user a reference number, shown once in the app and kept in their transfer history. The recipient collects the cash with it and a matching ID. If it's never collected and MoneyGram refunds it, the user is refunded too.
- **Deposits to a phone** (M-Pesa, MoMo) ask for the number. The app then waits on an "Approve on your phone" screen and polls `/api/payments/transfers/:id/refresh`.
- **Wise payouts** use the form Wise describes for each currency (`POST /api/payments/payout-requirements`, refreshed when a field such as the country changes). Aurex creates the recipient, a quote for the exact amount, the transfer, and then funds it from the operator's Wise balance. That balance is in the same currency when the profile holds one, otherwise `WISE_FUNDING_CURRENCY`. If funding fails, the transfer is cancelled and the user is refunded.
- **Withdrawals** are held in clearing before the provider is called, and refunded automatically if it rejects them.

Each provider needs its own business account, keys and usually a review before going live. The provider cards in the app show admins which variables to set.

### Free AI allowance

Requests that run on the server's own provider keys count against `AI_FREE_DAILY_REQUESTS` per user per UTC day. `AI_FREE_MODELS` can restrict those keys to low-cost models, for example `anthropic:claude-haiku-5-5`. Users' own keys and the offline demo assistant are never limited. The AI Hub shows how many free requests are left today.

### Installable app & pay links

- `web/public/sw.js` + `manifest.webmanifest` make Aurex installable (Android/desktop install prompt, iOS "Add to Home Screen"). The service worker caches only the app shell and static assets, never API responses.
- `/pay/@handle?amount=12&currency=USD&note=Dinner` is a public page anyone can open. Signed-in visitors pay in one tap. Others sign up or sign in and are returned straight to the payment. **Payments → Your pay link** builds these links with Copy, Share and WhatsApp buttons.

### iOS and Android apps

The Android and iOS apps are this web app in native shells, built with Capacitor. The native projects are in `mobile/`, and `npm run cap:sync -w web` builds the pages into them.
- **Signing in:** the apps use a session token kept in the phone's secure storage, sent as a bearer header. The server hands it only to the apps' own origins (`APP_ORIGINS`).
- **Phone features:** unlocking with Face ID, Touch ID or fingerprint; screens hidden from screenshots and the app switcher; the camera for identity checks; the share sheet for statements.
- **Builds:** GitHub Actions (`mobile.yml`) builds an Android APK and an iOS simulator app on every push. It also builds a signed Play Store bundle once the signing secrets are set.

See [mobile/README.md](mobile/README.md) for building, signing and store submission.

### Push notifications (ntfy, no Firebase)

Phone notifications go through [ntfy](https://ntfy.sh), an open-source push server that runs next to Aurex. There's no Firebase project and no Google or Apple keys to manage.
- **For customers:** **Settings → Notifications → Turn on**. They then install the free ntfy app (Google Play, F-Droid or the App Store) and subscribe to their own private channel: one tap on Android, or the channel name and server copied in on iPhone. Works with the website and the Aurex app alike.
- **What's sent:**
  - Money received, payment requests, a request paid, money added, a withdrawal sent or returned. These can be switched off under "Money in and out".
  - Security alerts and account messages (new device, password changed, support replies, verification). These can be switched off under "Security alerts and account messages".
  - Tapping a notification opens the right screen: in the Aurex app when notifications were turned on there, otherwise on the website.
- **Privacy:**
  - Each channel name is 256 random bits, works like a password and is stored encrypted (`MASTER_KEY`).
  - It changes when the customer signs out everywhere, changes or resets their password, or asks for a new one. The old channel gets one last message saying so.
  - Closing the account switches notifications off.
  - The public push address only lets phones read. Aurex publishes over the server's private network.
  - iPhones are woken through ntfy.sh, which sees only a message ID and a hashed channel name. The text itself comes from your server.
- **Setup:** `deploy/server/install.sh` runs ntfy at `push.<DOMAIN>` once that name's DNS points at the server (sslip.io addresses work straight away). Or point `PUSH_NTFY_URL` and `PUSH_NTFY_PUBLIC_URL` at any ntfy server.
- **Reliability:** a notification that can't be sent never holds up a payment; the in-app alert and email still go out.

### AI for everyone

- **What it does:** with no AI keys, the AI Hub runs an offline demo assistant and the trading analyst and Autopilot use a transparent rule-based model. Add a provider key to switch on real AI for every customer.
- **Easiest way, from the app:** Admin → AI for everyone lists every provider with its status and a link to get a key. Click Add key, paste it and save.
  - Free plans, no card needed, are listed first: Google Gemini, Groq and OpenRouter's free models (`openrouter/free`). A free plan's limits are for the whole key, so all customers share them; OpenRouter's free models allow 50 requests a day per key (1,000 after buying $10 of credits). On Gemini's free plan Google may use prompts to improve its products.
  - The key is checked with the provider first, then stored encrypted (`MASTER_KEY`); only its last four characters are shown.
  - It takes the place of the same provider's key in `.env`.
- **Who can use it:** every customer, up to `AI_FREE_DAILY_REQUESTS` requests a day each (Aurex Pro raises it). Customers' own keys under Settings → AI keys are never limited. `AI_FREE_MODELS` can restrict which models the shared key serves.
- **Free trading bots page:** Trading bots (`/app/bots`) lists the AI tools built into Aurex, then free open-source bots (Freqtrade, OctoBot, Hummingbot, Jesse, Lumibot, LEAN, NautilusTrader) and AI research projects (TradingAgents, FinRL, Qlib), with links and a warning about "AI bot" scams. Those bots run on the customer's own computer and connect to other exchanges, not to Aurex.
- **Real stock prices for trading:** add free Alpaca market-data keys (`ALPACA_DATA_KEY_ID`, `ALPACA_DATA_SECRET_KEY`), or each customer can connect their own under Settings. Crypto prices are live from Coinbase without a key.

### Tap to pay: NFC, Apple Pay, Google Pay and Samsung Pay

Four ways to pay by tapping. The first two work today; the card and Tap to Pay need a provider account and approvals, listed below.

**1. Phone-to-phone and NFC stickers (no partner needed)**
- **Tap phones to get paid** (Android app): under Payments → Your pay link, the phone presents the pay link as a standard NFC tag through host card emulation. Any phone that touches it opens the pay page, iPhones included, even without Aurex installed. Sharing stops after two minutes or when Aurex closes.
- **Write to an NFC sticker** (Android and iPhone apps, and Chrome on Android): writes the pay link to a sticker for a stall or counter. Locking the sticker is on by default, so nobody can overwrite it with their own link.
- **Tap to pay** (Payments): reads a sticker or a sharing phone and opens the pay screen. Only Aurex pay links on this server are opened; links to anywhere else are refused. The payer always sees who they're paying and the amount first.

**2. Add money with Apple Pay or Google Pay**
- Add money shows an **Apple Pay** button on iPhone and Safari, and **Google Pay** on Android and Chrome, when a payment method offers it.
- Stripe Checkout: on by default (`STRIPE_WALLETS=apple_pay,google_pay`). Turn the same wallets on in the Stripe Dashboard under Payment methods.
- Flutterwave: set `FLUTTERWAVE_WALLETS` once Apple Pay or Google Pay is enabled on your Flutterwave account.
- In the apps, checkout opens in the system browser sheet, where the wallets work, and Add money waits for the payment to be confirmed.
- Samsung phones pay with Google Pay here; neither provider offers Samsung Pay for top-ups.

**3. The Aurex card in Apple Wallet, Google Wallet and Samsung Wallet** (`CARD_ISSUING`)
- **What it is:** a virtual Visa or Mastercard debit card on Stripe Issuing that spends from the customer's wallet in `CARD_CURRENCY` (default USD).
- **Gold or Black:** the customer picks a Gold or a Black card when applying, and can switch any time on the Card page. This sets the card shown in Aurex. The picture phone wallets show is set per card design in the Stripe Dashboard.
- **Real-time approval:**
  - Aurex approves every card payment itself, within Stripe's two seconds, through the `issuing_authorization.request` webhook.
  - Approval needs an active card and account, no sanctions review, current identity details, the card's own daily limit, the account limits, and enough money.
  - The approved amount is held (wallet → `card_holds`). Settlement moves it to `card_settlement`; refunds and reversals come back to the wallet.
  - Partial settlements return the rest, and holds Stripe never resolves are released after 31 days.
- **Customer controls:**
  - Freeze takes effect in Aurex instantly. Unfreeze asks for the password again.
  - Cancel, and a daily limit.
- **Phone wallets:**
  - The card number is shown only in Stripe's secure fields (Issuing Elements), so it never reaches Aurex's servers.
  - The customer adds the card to Apple Wallet, Google Wallet or Samsung Wallet by hand, with steps for each in the app.
  - Every time the card is added to a phone, the customer gets a security alert, an email and a push notification.
- **Add to Wallet buttons:** push provisioning (`CARD_WALLET_BUTTONS=true`) needs Stripe's and Apple's or Google's approval first. Samsung Pay push provisioning isn't available through Stripe.
- **Who can get one:** identity level `CARD_MIN_KYC_LEVEL` (default 2).
- **Setup:**
  - `CARD_ISSUING=true`, `STRIPE_SECRET_KEY` on an account with Issuing, `STRIPE_PUBLISHABLE_KEY`.
  - A webhook endpoint `/api/webhooks/stripe-issuing` for the `issuing_authorization.*`, `issuing_transaction.created`, `issuing_token.*` and `issuing_card.updated` events, with `STRIPE_ISSUING_WEBHOOK_SECRET`.
  - In Stripe, turn on real-time authorisations for that endpoint and fund the Issuing balance.
- **Availability:** Stripe Issuing serves businesses in the US, UK and EU. For Kenya and the rest of Africa, use Bitnob (below).

**Card issuers** (`CARD_ISSUING`):

| Setting | Who issues the card | How it's paid for |
| --- | --- | --- |
| `stripe` (or `true`) | Stripe Issuing (US, UK, EU businesses) | Spends straight from the wallet; Aurex approves each payment in real time |
| `bitnob` | Bitnob: prepaid USD Visa or Mastercard cards for customers in Africa | The customer loads the card from their wallet and can move money back |
| `sandbox` | Aurex itself, with test cards (test-money servers only) | Spends straight from the test wallet; "Try a card payment" runs the same checks |

- **Test cards** (`CARD_ISSUING=sandbox`):
  - `install.sh` turns them on for a server running on test money (`PAYMENT_RAILS=sandbox`), so the apps' Card tab works there.
  - The number is in the well-known 4242 test range, passes the card-number check, and can't be used in real shops.
  - No identity check is needed by default (`CARD_MIN_KYC_LEVEL`, default 0 for test cards).
  - They're refused on a server with real payment methods.
- **Bitnob** (`CARD_ISSUING=bitnob`, for Kenya and the rest of Africa):
  - **Setup:** `BITNOB_CLIENT_ID`, `BITNOB_CLIENT_SECRET` and `BITNOB_WEBHOOK_SECRET` (Bitnob dashboard → Settings → Webhooks) from a Bitnob business account with card issuing turned on. Point the webhook at `/api/webhooks/bitnob`. Optionally set `BITNOB_CARD_BRAND=mastercard` (default `visa`). Sandbox and live share `https://api.bitnob.com`; the credentials pick which.
  - **Applying:** the customer needs a verified identity (`CARD_MIN_KYC_LEVEL`, default 2). Their verified name, date of birth, ID number and ID photos go to Bitnob's own cardholder check. The customer also answers its questions (occupation, work, income, expected monthly spending) and chooses how much to load to start ($2 to $2,500).
  - **Loading and moving back:** "Load card" moves money from the wallet onto the card (`card_load`: wallet → `card_funding`). "Move to wallet" brings it back (the card keeps at least $1, Bitnob's rule). Loads count toward the customer's limits.
  - **Spending:** Bitnob's webhooks report authorisations, settlements, refunds and declines. After each, Aurex checks the card's balance with Bitnob and moves what was spent from `card_funding` to `card_settlement`. A check every 6 hours catches anything a webhook missed.
  - **Fees:** Bitnob charges $1 per card and the larger of $1 or 1% per load. They're passed on to the customer as Aurex fees unless `CARD_ISSUER_FEES=false`.
  - **Phone wallets:** cards are issued with contactless on, so they can be added to Apple Pay or Google Pay. Every time a card is added, the customer gets a security alert.
  - **Card details:** they come from Bitnob for the cardholder's eyes only. They're passed through and never stored or logged, but they do cross Aurex's server, so plan for PCI DSS.
  - **Before going live:** confirm in Bitnob's sandbox that it serves cardholders in your countries (its docs don't list them), and check its current fees. Then run a few real loads, purchases and refunds and compare the card balances in Bitnob's dashboard with Admin → system accounts (`card_funding`).
  - **Other issuers:** Timon (the travel-money app) has no public card-issuing API; ask them for partner access if you want them as the issuer. Another issuer can be added the same way, in `server/src/services/cardIssuers/`.

**4. Tap to Pay for businesses** (`TAP_TO_PAY`)
- **What it does:** an approved business takes contactless cards and phones (Apple Pay, Google Pay, Samsung Pay) on its own phone: Payments → Take a card payment.
- **How it works:**
  - Aurex creates a card-present payment through Stripe Terminal's Tap to Pay on iPhone and Android, and the phone collects it.
  - When Stripe confirms it (webhook `payment_intent.succeeded`, or Aurex asking Stripe), the amount less `TAP_TO_PAY_FEE_BPS` lands in the business's wallet.
- **Setup:**
  - `TAP_TO_PAY=true` and `STRIPE_TERMINAL_LOCATION` (a Terminal location in your Stripe account).
  - Tap to Pay must be available for your Stripe account's country.
  - On iPhone, Apple's Tap to Pay entitlement (`com.apple.developer.proximity-reader.payment.acceptance`) must be requested from Apple and added to the app.

### Security

No system can honestly promise to be unhackable. Aurex is built so that a single failure doesn't lose anyone's money: a stolen password, a stolen session, a leaked database file or a forged webhook each run into another layer.

**Accounts**
- Email verification: 6-digit codes sent through Resend (`RESEND_API_KEY`, `EMAIL_FROM`). In development the code is shown in the app instead. Codes are stored hashed, expire after 15 minutes, allow 5 attempts and can be resent after a minute. A verified email is required for withdrawals, being found or paid by email (so nobody can intercept money by registering someone else's address), admin access and real accounts. Security alerts are also emailed to verified addresses. Without an email provider in production, verification is off and the server warns at startup.
- Forgot password: "Forgot your password?" on the sign-in page emails a single-use link, valid for 30 minutes, to the account's confirmed address. The form answers the same whether or not an account exists, and only a hash of the link is stored. With 2FA on, the authenticator (or a recovery code) is needed too. A reset signs out every device and starts the security hold on withdrawals. It needs an email provider (`RESEND_API_KEY`).
- Passwords: scrypt (N=2¹⁵), at least `PASSWORD_MIN_LENGTH` (12) characters. Common, repetitive and personal passwords are refused, and so are passwords found in known breaches. The breach check uses the Have I Been Pwned range API, so only 5 characters of a SHA-1 hash leave the server.
- Lockout: `LOGIN_MAX_ATTEMPTS` failed passwords or 2FA codes lock the account for `LOGIN_LOCK_MINUTES`. The lock doubles each time, up to 24 hours, and a locked account doesn't even check passwords. Per-IP limits apply on top.
- Two-factor (TOTP): each code is accepted only once (replay protection). Ten one-time **recovery codes** are issued and stored only as hashes. Signing in with one starts a security hold.
- Sessions: random 256-bit tokens, stored only as SHA-256. In production the cookie is `__Host-`, `HttpOnly`, `Secure` and `SameSite=Lax`. Sessions end after `SESSION_IDLE_MINUTES` idle or `SESSION_TTL_HOURS` total. **Settings → Security center** lists every device and can sign any of them out. Changing the password signs out all others.
- Alerts: new-device sign-ins, lockouts, password and 2FA changes, recovery-code use and admin changes appear in the Security center and on the dashboard.
- The first withdrawal to a destination the customer has never used before triggers an alert (and email), so someone who gets into an account can't empty it quietly. Customers are also told when an admin changes their limits, verification level or account status.

**Money**
- **Re-authentication:** withdrawals, sends over `STEP_UP_SEND_USD`, saving AI or brokerage keys, connecting live trading, switching on Autopilot and every admin action need the password (and 2FA) within the last `REAUTH_WINDOW_MINUTES`. The app asks with a "Confirm it's you" prompt and then continues.
- **Security hold:** after a password change, 2FA removal or recovery-code sign-in, withdrawals and large sends pause for `SECURITY_HOLD_HOURS` (24). Someone who just took over an account can't empty it.
- A double-entry ledger, idempotency keys, per-payment and daily limits, and provider-confirmed deposits and payouts (see [Connections](#connections)). Failed payouts are refunded automatically. A reconciler re-checks pending transfers every 5 minutes.

**Admins**
- Admin tools require 2FA (`REQUIRE_ADMIN_2FA`). Admins can't turn 2FA off or freeze their own account.
- In production an `ADMIN_EMAILS` address alone grants nothing, because email addresses aren't verified. The account must also enter `ADMIN_SETUP_CODE` (with 2FA on) under Settings → Admin access. The deploy scripts generate the code and print it once. Every other admin is alerted when someone gains admin access.
- `ADMIN_ALLOWED_IPS` (comma-separated addresses or CIDR ranges) restricts admin tools to your office or VPN. Admin sessions end after `ADMIN_SESSION_IDLE_MINUTES` (30) idle.
- Two people for sensitive money decisions: nobody can approve their own withdrawal, review their own identity check or clear an alert on their own account.
- **Admin → Security checklist** shows what's in place and what still needs doing, worst first: encryption key, admin 2FA and IP allowlist, HTTPS and proxy settings, test money in production, payout review, identity-based limits, safeguarding, ledger balance and the integrity seals. It reports whether settings are set, never their values.

**Platform**
- Headers: strict CSP (`frame-ancestors 'none'`, `object-src 'none'`, no inline scripts), HSTS with preload (2 years), `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, a locked-down `Permissions-Policy`, and `Cache-Control: no-store` on every API response.
- CSRF protection has two layers. Every state-changing request needs the `X-Aurex-CSRF` header, *and* requests marked `Sec-Fetch-Site: cross-site`, or from an origin other than `APP_URL`/`ALLOWED_ORIGINS`, are refused.
- Secrets (API keys, 2FA secrets, provider tokens) are encrypted with AES-256-GCM under `MASTER_KEY`. To **rotate** it, set the new key and put the old one in `MASTER_KEY_PREVIOUS`; secrets are re-encrypted at startup. SQLite runs with `secure_delete`, and the container writes the database with `umask 077`.
- Webhooks are rate-limited and verified per provider. M-Pesa callbacks can be limited to Safaricom's IPs (`MPESA_CALLBACK_IPS`), and the callback secret is redacted from logs.
- **Tamper evidence:** every journal (with its entries) and every audit event carries a seal, an HMAC over the row and the previous row's seal, keyed from `MASTER_KEY`.
  - Database triggers refuse edits and deletions of journals, entries and the audit log.
  - Someone who gets past them (by editing the database file or dropping the triggers) breaks the chain, and without `MASTER_KEY` they can't recompute it.
  - The chains are checked every 6 hours, on the Admin page and on demand, and a break alerts every admin.
  - Rotating `MASTER_KEY` reseals the chains; a broken chain is never resealed.
  - End-of-day ledger snapshots are recomputed from the entries as a further check.
- All input is validated with Zod, and all SQL is parameterised. AI output is rendered as React elements, never as raw HTML. An audit log covers sign-ins, money movement and key changes.
- Container: the app runs as an unprivileged user with no Linux capabilities, a read-only system disk, `no-new-privileges` and a process limit. The database files are readable only by that user.
- Supply chain: `npm audit` gates CI, CodeQL (`security-extended`) scans every push and weekly, Dependabot keeps npm, Actions and Docker dependencies patched, and [SECURITY.md](SECURITY.md) and `/.well-known/security.txt` explain how to report a vulnerability.

**Recommended on GitHub** (repository settings, not code): turn on secret scanning with push protection and Dependabot alerts, and protect the default branch (require CI and CodeQL to pass).

---

## Going to production

The software is a foundation. Running a real money or brokerage business has requirements that code alone can't meet:

**Legal pages.** `/terms`, `/privacy`, `/complaints` and `/risk` show the texts in `docs/go-live/legal`, with your company and contact details filled in from `LEGAL_COMPANY_NAME`, `LEGAL_REGISTRATION_NUMBER`, `LEGAL_ADDRESS`, `LEGAL_COUNTRY`, `LEGAL_EFFECTIVE_DATE`, `SUPPORT_EMAIL`, `SUPPORT_PHONE`, `COMPLAINTS_EMAIL`, `DPO_NAME` and `DPO_EMAIL`. Reviewer notes are left out. Each page says it's a draft until `LEGAL_FINAL=true`. `/fees` is built from the server's live fee and limit settings, so it always matches what's charged. Edit the texts in `docs/go-live/legal` once your lawyer has approved them, then redeploy.

**Politically exposed persons.** With `OPENSANCTIONS_API_KEY` set, the legal name from identity verification, and each company director and owner, is checked against OpenSanctions' database of politically exposed people and their relatives and close associates (`PEP_THRESHOLD`, 0.8 by default).
- **A possible match:** it opens a compliance alert, payouts wait, and the identity check isn't approved automatically. Nor is it if the check couldn't run.
- **Re-screening:** everyone already checked is checked again every `PEP_RESCREEN_DAYS` (365 by default), because people take up and leave public office. At most `PEP_RESCREEN_BATCH` (200) are checked per run, every 6 hours, so credit use stays predictable. Admin → Politically exposed persons shows who is due, with a "Re-screen now" button.
- **A confirmed match:** a reviewer escalates the alert, which marks the customer as a PEP under enhanced due diligence. Every payout then waits for a second person, even with `PAYOUT_REVIEW` off, and their admin page shows a PEP badge.

**Bot protection.** Set `TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET_KEY` from a free [Cloudflare Turnstile](https://dash.cloudflare.com/?to=/:account/turnstile) widget.
- **Where it applies:** sign-up, sign-in, password reset and the waitlist each need a fresh check, verified with Cloudflare by the server.
- **If Cloudflare is down:** those requests are refused, rather than let bots through.
- **The page's security policy:** it allows Cloudflare's script and frame only while the keys are set.

**Two-person approval.** Raising a customer's limits or setting their identity level by hand needs a second admin (`TWO_PERSON_APPROVAL`).
- **How it works:** one admin asks, and the change waits under Admin → Waiting for approval until a different admin approves it, after a fresh password check.
- **Rules:** nobody can approve their own request or a change to their own account, and turning one down needs a reason.
- **Modes:** `auto` (the default) requires approval whenever there's another admin who could give it, so a one-person team isn't locked out; `on` always requires it; `off` never does. The security checklist shows which applies.

**Help and complaints.** Customers open requests under **Help**, and each gets a reference such as `AX-2611-0001`.
- **Security or fraud reports** are marked urgent.
- **Complaints:**
  - The customer gets an acknowledgement straight away, with a deadline of `COMPLAINT_RESPONSE_DAYS` business days (15 by default).
  - Any request can be turned into a formal complaint.
  - The final answer must record an outcome (upheld, partly upheld, not upheld or withdrawn) and tells the customer where they can refer it.
- **Admin → Support:**
  - Staff reply, or leave internal notes the customer never sees, and nobody can handle their own case.
  - Overdue complaints are flagged.
  - The final answer on an upheld complaint can record the redress paid or offered. A complaint the customer took to the regulator or ombudsman is recorded with the body and date.
  - The complaints report gives counts, outcomes, the median time to answer, the share answered on time, late answers, redress, external referrals, and breakdowns by month and subject. The complaints log downloads as CSV for regulators.
- **Notifications:** customers get an in-app alert and an email when there's a reply. The email doesn't include the message.
- **Data download:** cases are included, without staff notes.

**Record retention.** Set `RECORD_RETENTION_YEARS` to the longest retention period the law requires in your countries (0, the default, keeps everything).
- **Deleted:** once an account has been closed that long, its personal data is deleted daily: identity details and documents, company documents and people, support message text, payout destinations, staff notes and security history.
- **Anonymised:** the account itself, which then can't be reopened.
- **Kept:** the ledger, the sealed audit log, and compliance cases and screening evidence. They can't be edited, and the law requires them.
- **Skipped:** accounts under a legal hold (set with a reason on the customer's admin page), or with an open compliance case.
- **Admin → Record retention** shows what's due.

**The [go-live pack](docs/go-live/README.md)** covers the non-code side: market research on regulators, licences and sandboxes in Kenya, Zambia, Nigeria, Ghana and neighbours; draft Terms, Privacy Policy, Fee Schedule, AML/CFT policy, Complaints Policy and Risk Warnings; a compliance pack mapping each requirement to what Aurex already does; and a server runbook (daily checks, backups and restore drills, incidents, and switching from sandbox to real money step by step).


1. **Licensing and partners.** Holding and transmitting customer funds generally needs a money transmitter / e-money / payment institution licence in each jurisdiction, or a regulated partner (a banking-as-a-service provider, or a payments platform with marketplace features such as Stripe Connect). Brokerage likewise needs a broker-dealer or a partner (for example Alpaca's Broker API for multi-user brokerage). Users here trade only their *own* Alpaca accounts.
2. **Safeguarding.** Open a designated safeguarding account with your bank for each currency you hold. Register it under Safeguarding, and record its balance every day (or fetch it by API) so reconciliation can prove customers' money is all there. Payout review and transaction monitoring are on by default; tune `PAYOUT_REVIEW_USD` and `MONITOR_LARGE_USD` to your risk appetite and your regulator's expectations.
3. **KYC/AML.** Aurex collects identity details and documents and ties limits to the verification level (see [Accounts](#accounts-and-identity-verification)), but a person on your team reviews them. For real customers, add a verification provider (Persona, Onfido, Sumsub, …) for document and liveness checks and sanctions screening, consider a dedicated monitoring service as volumes grow, and keep records for as long as your regulator requires.
4. **Disable the sandbox rail.** Set `PAYMENT_RAILS=stripe` or your licensed rails. The server warns at startup if `sandbox` is enabled in production.
5. **Secrets.** Set a strong `MASTER_KEY` (`openssl rand -hex 32`) and keep it safe. Losing it makes stored user keys unreadable; rotating it requires re-encryption.
6. **HTTPS.** Run behind a TLS-terminating proxy with `TRUST_PROXY=true` and `APP_URL=https://…`.
7. **Scale-out.** SQLite in WAL mode handles a single instance well. For several replicas, move to Postgres (the SQL is portable) and put the rate limiter on a shared store such as Redis.
8. **Backups.** Back up the database file continuously (for example with Litestream) and test restores.
9. **Disclosures.** AI trading signals are decision aids, not financial advice. Keep the in-app disclaimers and add your own terms.

### Earning: fees and Aurex Pro

- **Fees:** `FX_SPREAD_BPS` (0.5% on conversions by default), `WITHDRAWAL_FEE_BPS` and `P2P_FEE_BPS` (both 0 by default). Income collects in the `fees` and `fx` system accounts. Record moving it out under Safeguarding → Income to move out.
- **Business accounts** (`MERCHANT_FEE_BPS`, 0 by default): a verified customer applies under Account → Business account.
  - An admin reviews the application under Admin → Business accounts to review (know-your-business: registration number, website, what they sell). Nobody can approve their own.
  - The business name is screened against the UN and OFAC lists, people and companies alike.
  - A **registered company** also lists its directors and everyone owning 25% or more (name, role, share, date of birth, nationality), and uploads its registration certificate and a record of its directors and shareholders. People and documents are encrypted. Each person is screened against sanctions lists, again whenever the lists update. Reviewers open the documents from the queue, and every view is audited.
  - **Directors' and owners' own identity checks** (`KYB_PERSON_CHECKS`, on by default): everyone listed other than the applicant (who ticks "This is me" and is covered by their own verification) gets a private link by email, valid for 14 days. Without an account, they give their ID details, a photo of their ID and a selfie; with Smile ID set up, their ID number is also checked with the issuing authority. The applicant sees who's done and can make a fresh link at any time. A company can't be approved until everyone has sent theirs; reviewers see each person's details, photos (views audited) and the government result.
  - Once approved, pay links and @handle payments show the business name with a "Verified business" badge, and Aurex keeps `MERCHANT_FEE_BPS` of each payment received, like a till number. The payer pays exactly the price.
  - The business sees what it received over the last day, week and month, with the fees.
- **Aurex Pro** (`PRO_ENABLED=true`): a monthly plan paid from the customer's own wallet, so no card network or extra provider is needed.
  - Price: `PRO_PRICE` in `PRO_CURRENCY`, payable from any of the customer's wallets at the mid-market rate.
  - Each charge is a `subscription` journal into fee income.
  - Pro adds a bigger daily AI allowance (`PRO_AI_DAILY_REQUESTS`, against `AI_FREE_DAILY_REQUESTS`), the AI Autopilot, and up to 25 watched Web3 wallets (`FREE_WEB3_WALLETS` on the free plan).
  - Renewals:
    - Pro renews every 30 days.
    - If the wallet is short, it retries daily for 3 days (Pro stays on, with alerts), then ends.
    - Cancelling keeps Pro until the end of the month already paid for.
  - Admins can give Pro free for a number of days (`POST /api/admin/users/:id/pro`).
  - Payments, statements, data downloads and the academy are never behind the plan.

### A controlled launch: invites and a waitlist

`REGISTRATION_MODE` decides who can create an account:

- `open` (the default): anyone can sign up.
- `invite`: sign-up needs an invite code, and everyone else can join a waitlist from the sign-up page.
- `closed`: nobody new can sign up.

`MAX_USERS` caps the number of customer accounts; further sign-ups join the waitlist. `ADMIN_EMAILS` addresses can always sign up.

Under **Admin → Beta access** you:
- create codes (who they're for, how many uses, an expiry), revoke them, and see how often each was used;
- invite people from the waitlist with a single-use code, which is emailed to them when email is set up, or given to you as a link to share.

Codes are stored only as hashes and shown once. They're forgiving to type (any case, with or without the dash) and avoid look-alike characters. A regulator's sandbox or a first pilot usually wants exactly this: a known group of customers, admitted in stages.

### Website on GitHub Pages

The public website (Home, Features, Pricing, Security, About) also builds as a static site:

```bash
npm run build:site
```

`.github/workflows/pages.yml` publishes it to `https://<owner>.github.io/<repo>/` on every push. One-time setup: **Settings → Pages → Source: GitHub Actions**. Set the repository variable `AUREX_APP_URL` to the live app's URL so the sign-up buttons point at it; until then they read "Launching soon". GitHub Pages can't run the app itself (accounts, payments, AI, trading), which needs a server such as Railway.

### AWS (EC2, one CloudFormation stack)

See **[deploy/aws/README.md](deploy/aws/README.md)**. It sets up one EC2 server with Caddy (automatic HTTPS) and Litestream (continuous backups to S3), keeps secrets in Parameter Store, and gives you a browser terminal through Session Manager. It costs about $18/month. The installer (`deploy/server/install.sh`) also works on Lightsail or any Ubuntu server.

### Render (one click)

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/pizzatechies/P2P)

The button reads `render.yaml`: a Docker web service on the Starter plan in Frankfurt with a 1 GB disk at `/data`. It generates `MASTER_KEY` and `ADMIN_SETUP_CODE`, and asks only for `ADMIN_EMAILS`. `APP_URL` defaults to the service's own address.

Or from the command line with an API key:

```bash
RENDER_API_KEY=<api key> ADMIN_EMAILS=you@example.com ./scripts/deploy-render.sh
```

The script creates (or reuses) a Docker web service from this public repository on the Starter plan in Frankfurt. It attaches a 1 GB persistent disk at `/data`, sets the production variables (generating `MASTER_KEY`), waits for the build and checks `/api/health`. It's safe to re-run: on later runs it deploys the latest commit. You can also use **New → Blueprint** in the Render dashboard with `render.yaml`. A persistent disk needs a paid instance type, because free instances lose data and sleep (which would also stop the autopilot).

### Railway (one command)

```bash
npm i -g @railway/cli
```

```bash
RAILWAY_API_TOKEN=<account token> ADMIN_EMAILS=you@example.com ./scripts/deploy-railway.sh
```

The script is safe to re-run. It creates (or reuses) the project and service, attaches a persistent volume at `/data` for the database, creates a public domain, sets the production variables (generating `MASTER_KEY` once), uploads the code, waits for the build and checks `/api/health`. Any optional setting from `.env.example` that's in your shell (for example `ANTHROPIC_API_KEY`) is copied to the service. Use an **account** token from railway.com/account/tokens with no workspace selected.

### Docker

```bash
cp .env.example .env
```

Edit `.env` (at least `MASTER_KEY` and `APP_URL`), then:

```bash
docker compose up --build -d
```

The app serves on port 4000, and data lives in the `aurex-data` volume.

---

## API overview

All endpoints are under `/api` and use JSON bodies. Mutations need the header `X-Aurex-CSRF: 1`. Errors look like `{ "error": { "code", "message" } }`.

| Area | Endpoints |
|---|---|
| Auth | `POST /auth/register`, `POST /auth/login`, `POST /auth/logout`, `GET /auth/me` |
| Wallet | `GET /payments/balances`, `GET /payments/activity`, `GET /payments/transfers`, `POST /payments/deposits`, `POST /payments/withdrawals` |
| P2P | `POST /payments/send`, `GET/POST /payments/requests`, `POST /payments/requests/:id/{pay,decline,cancel}`, `POST /payments/requests/split` (equal shares from several people), `GET /payments/users/search` |
| Notifications | `GET /account/push`, `POST /account/push/{enable,disable,reset,test}`, `PUT /account/push/prefs` |
| Card | `GET /cards`, `GET /cards/occupations`, `POST /cards`, `POST /cards/:id/{freeze,unfreeze,cancel,key,load,unload,test-payment}`, `PUT /cards/:id/{limit,design}` |
| AI for everyone (admin) | `GET /admin/ai-keys`, `PUT /admin/ai-keys/:provider`, `DELETE /admin/ai-keys/:provider` |
| Tap to Pay | `GET /tap`, `POST /tap/connection-token`, `POST /tap/payments`, `GET /tap/payments/:id`, `POST /tap/payments/:id/cancel` |
| FX | `GET /payments/fx/quote`, `POST /payments/convert` |
| AI | `GET /ai/providers`, `GET /ai/providers/:id/models`, `POST /ai/chat` (SSE), `POST /ai/compare` (SSE), `GET/DELETE /ai/conversations/:id` |
| Trading | `GET /trading/account`, `GET /trading/quote/:symbol`, `GET /trading/bars/:symbol`, `GET/POST/DELETE /trading/watchlist`, `GET/POST /trading/orders`, `POST /trading/orders/:id/cancel`, `POST /trading/analyze`, `GET /trading/signals`, `POST /trading/signals/:id/execute`, `GET /trading/records/{trades,realized,performance,cash}` (`?format=csv` on trades and realized) |
| Settings | `PATCH /settings/profile`, `POST /settings/password`, `POST /settings/2fa/{setup,confirm,disable}`, `GET/PUT/DELETE /settings/api-keys/:provider`, `PUT/DELETE /trading/alpaca-keys`, `PUT /trading/broker` |
| Account | `GET /account`, `GET /account/verification`, `PUT /account/verification/:level`, `POST /account/documents/:kind` (raw file body), `GET /account/documents/:id`, `POST /account/verification/:level/submit`, `GET /account/statements`, `GET /account/statements/:period?currency=&format=csv`, `GET /account/activity?from=&to=&currency=`, `GET /account/export`, `POST /account/close` |
| Admin | `GET /admin/overview`, `GET /admin/users?q=`, `GET /admin/users/:id`, `POST /admin/users/:id/{status,limits,notes,kyc-level}`, `GET /admin/kyc`, `POST /admin/kyc/:id/review`, `GET /admin/kyc/documents/:id`, `GET /admin/ledger/{journals,journals/:id,trial-balance,snapshots,export}`, `GET /admin/trading`, `GET /admin/payouts`, `POST /admin/payouts/:id/{approve,reject}`, `GET /admin/compliance`, `POST /admin/compliance/:id`, `GET /admin/safeguarding`, `POST /admin/safeguarding/{accounts,refresh,reconcile,sweep}`, `PATCH /admin/safeguarding/accounts/:id`, `GET/POST /admin/safeguarding/accounts/:id/balances`, `GET /admin/safeguarding/accounts/:id/details` |
| Connections | `GET /connections/providers`, `GET /connections`, `POST /connections/:provider/start`, `POST /connections/links/:id/complete`, `POST /connections/:id/sync`, `DELETE /connections/:id`, `GET /connections/oauth/:provider/callback` |
| Payouts | `POST /payments/payout-requirements`, `POST /payments/transfers/:id/refresh` |
| Academy & upgrade | `GET /learn`, `POST /learn/lessons/:id/quiz`, `POST /trading/account/reset`, `GET/PUT /trading/upgrade`, `POST /trading/upgrade/submit`, `GET /admin/upgrades`, `POST /admin/upgrades/:userId/review` |
| Security | `POST /auth/reauth`, `POST /auth/email/send`, `POST /auth/email/verify`, `GET /settings/security`, `POST /settings/security/alerts/read`, `DELETE /settings/sessions/:id`, `POST /settings/sessions/revoke-others`, `POST /settings/2fa/recovery-codes`, `POST /settings/admin/claim` |
| Webhooks | `POST /webhooks/stripe`, `/flutterwave`, `/plaid`, `/mono`, `/paypal`, `/skrill`, `/mtn-momo` (PUT or POST), `/mpesa/<secret>/stk`, `/mpesa/<secret>/b2c/result`, `/mpesa/<secret>/b2c/timeout` |

## Tests

```bash
npm test
```

The suite covers money parsing and formatting, password hashing, encryption, TOTP (RFC 6238 vectors), and ledger invariants after every scenario. It also covers transfers, idempotent retries, fees, payment requests (including double-pay protection), FX, withdrawals with failed-payout reversal, limits, and Stripe webhook signatures with replay. On the AI side: provider resolution, SSE streaming, and key secrecy. On trading: paper buy/sell, limit orders, and AI signal guardrails. Connections and payment rails are tested against stub servers that answer like the Plaid, Salt Edge, SnapTrade, Coinbase, Flutterwave, Daraja (M-Pesa), MTN MoMo, Airtel Money, PayPal, Wise, Skrill and MoneyGram APIs. An integrity suite covers the seals (refused edits, tampering with the triggers removed, a slipped-in row, sealing older data, resealing after key rotation), and a hardening suite covers the admin IP allowlist, admin idle timeout, new-admin and admin-change alerts, new-destination alerts and the security checklist. An accounts suite covers account numbers and their check digit, paying by account number, the identity levels and their limits, document checks, admin review (including no self-review), custom limits, statements and CSV formula neutralising, the data export (no secrets) and closing and reopening an account. A money suite covers payout review (holding, approving, returning, no self-review), the monitoring rules and their review (including that customers never see alerts), safeguarding reconciliation (shortfall, covered, stale statements, immutable records), fetching provider balances, and sweeping fee income with the books still balanced. A Smile ID suite covers choosing the ID type from what Smile ID supports, the request (headers, fields, consent), refusing forged and replayed results, approving on a matching government record, leaving a mismatch to a person with the record shown, and skipping uncovered countries and malformed numbers. A Pro suite covers it being off by default, paying from the wallet into fee income with the books balanced, the perks switching on, paying in another currency at the mid-market rate, monthly renewal, retries during the grace period and ending, cancelling and resuming, and free Pro from an admin. A beta suite covers invite codes (uses, expiry, revocation, hashed storage, loose typing), the waitlist (no probing, inviting, joining), closed mode, the customer cap with admins exempt, and open mode by default. A sanctions suite covers parsing the UN XML and OFAC CSV formats, matching despite word order, accents and spelling, ruling people out by year of birth, keeping a good copy when a download looks broken, blocking money both ways until a match is cleared (with a message that doesn't tip anyone off), no auto-approval of a match, sign-up, payee and re-screening after a list update, and screening evidence without names. A Web3 suite covers recognising addresses on each chain (including Taproot) and catching typos, refusing recovery phrases and private keys without repeating them, exact token units, reading every EVM network and its stablecoins (including 18-decimal USDT on BNB Chain), keeping a network's last balances during an outage, Bitcoin and Solana wallets, the address never stored in the clear, and switching the feature off. A records suite covers trade records and realised profit and loss (average cost, futures flips), the demo cash journal adding up to the cash, immutability, reports and CSVs, performance from the last reset, backfilling older orders, Alpaca executions recorded once, the journal explorer, the trial balance, end-of-day snapshots catching a changed figure, and the audited ledger export. Further suites cover email verification (including Resend delivery and alert emails), the academy (server-side grading, well-formed quizzes in every track, missions), demo resets and the real-account upgrade (checklist, encryption, warnings, admin review, live-key enforcement). A security suite covers password rules and the breach check, lockouts, 2FA replay and recovery codes, re-authentication, security holds, sessions and idle timeout, admin 2FA and the setup code, headers, Origin checks, the `__Host-` cookie and `MASTER_KEY` rotation. They cover link and OAuth flows (state checks, refresh-token rotation), cross-user isolation, forged and early webhooks, underpaid deposits, and failed-payout refunds.

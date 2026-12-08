import type { Ctx } from "../context.js";
import { all, nowIso, one, run, tx } from "../db/index.js";
import { badRequest, notFound, unprocessable } from "../lib/errors.js";
import { newId } from "../lib/ids.js";
import { assertCryptoAsset, assertCurrency, bps, CRYPTO_ASSETS, CRYPTO_CODES, fromMinor } from "../lib/money.js";
import { convertMinor, getRates, midRate } from "./fx.js";
import { findJournalByIdempotencyKey, InsufficientFundsError, postJournal, systemAccount, userAccount, walletAccount, walletBalance } from "./ledger.js";
import { monitor } from "./monitoring.js";
import { checkLimits, checkLimitsUsd, oneAtATime } from "./payments.js";
import { notify } from "./push.js";
import { marketFor } from "./trading/market.js";
import { audit, findUserByIdentifier, getUserRow, publicProfile } from "./users.js";
import { assertCanUse, getWalletRow, logEvent, money, type WalletRow } from "./wallets.js";

/**
 * The crypto wallet: each customer can buy crypto with money from their main wallet, sell it back,
 * hold it, and send it to other Aurex users. Prices come from the market data service (Coinbase's
 * public prices, or the simulator on test servers); USDT and USDC are priced at one dollar.
 *
 * Aurex is the counterparty: a purchase moves the customer's money to the "crypto" desk account and
 * the asset from the desk to the customer's crypto wallet, less CRYPTO_FEE_BPS. The desk can go
 * negative in an asset, like the fx account: on a real-money server that position must be covered by
 * crypto held with a licensed custodian, which is why the crypto wallet is off there by default.
 * There are no blockchain deposits or withdrawals: crypto only moves between Aurex customers.
 */
export const cryptoEnabled = (ctx: Ctx) => ctx.config.cryptoWallet;
function assertEnabled(ctx: Ctx) {
  if (!cryptoEnabled(ctx)) {
    throw unprocessable("crypto_off", "The crypto wallet isn't available on this server. Holding crypto for customers needs a licensed custody partner.");
  }
}

const cryptoWalletOf = (ctx: Ctx, userId: string) => one<WalletRow>(ctx.db, "SELECT * FROM wallets WHERE owner_id = ? AND kind = 'crypto'", userId);

/** The customer's crypto wallet, created the first time they need one. Runs inside a transaction. */
function ensureCryptoWallet(ctx: Ctx, userId: string): WalletRow {
  const existing = cryptoWalletOf(ctx, userId);
  if (existing) return existing;
  const id = newId("wal");
  const now = nowIso();
  run(
    ctx.db,
    "INSERT INTO wallets (id, kind, name, owner_id, currency, color, approvals_needed, status, created_at, updated_at) VALUES (?, 'crypto', 'Crypto', ?, 'USD', 'gold', 0, 'active', ?, ?)",
    id, userId, now, now,
  );
  run(ctx.db, "INSERT INTO wallet_members (wallet_id, user_id, role, status, created_at, updated_at) VALUES (?, ?, 'owner', 'active', ?, ?)", id, userId, now, now);
  logEvent(ctx, id, userId, "created", { message: "Crypto wallet opened" });
  return getWalletRow(ctx, id)!;
}

/** The dollar price of one unit of the asset. */
async function priceUsd(ctx: Ctx, userId: string, asset: string): Promise<{ price: number; changePct: number; source: string }> {
  const info = assertCryptoAsset(asset);
  if (!info.pair) return { price: 1, changePct: 0, source: "fixed" };
  const q = await marketFor(ctx, userId).quote(info.pair);
  if (!(q.price > 0)) throw unprocessable("no_price", `There's no price for ${info.code} right now. Try again in a minute.`);
  return { price: q.price, changePct: q.changePct, source: q.source };
}

const unit = (asset: string) => 10 ** CRYPTO_ASSETS[asset].decimals;
const assetMinorToUsdMinor = (qty: number, asset: string, price: number) => Math.floor((qty / unit(asset)) * price * 100 + 1e-9);
const usdMinorToAssetMinor = (usd: number, asset: string, price: number) => Math.floor((usd / 100 / price) * unit(asset) + 1e-9);

async function toUsd(ctx: Ctx, currency: string, minor: number) {
  if (currency === "USD") return minor;
  return convertMinor(minor, currency, "USD", midRate(await getRates(ctx), currency, "USD"));
}
async function fromUsd(ctx: Ctx, currency: string, usdMinor: number) {
  if (currency === "USD") return usdMinor;
  return convertMinor(usdMinor, "USD", currency, midRate(await getRates(ctx), "USD", currency));
}

export async function cryptoOverview(ctx: Ctx, userId: string) {
  const w = cryptoWalletOf(ctx, userId);
  const enabled = cryptoEnabled(ctx);
  const assets = await Promise.all(
    CRYPTO_CODES.map(async (code) => {
      const balance = w ? walletBalance(ctx, w.id, code) : 0;
      let p: { price: number; changePct: number; source: string } | null = null;
      if (enabled || balance > 0) p = await priceUsd(ctx, userId, code).catch(() => null);
      return {
        code,
        name: CRYPTO_ASSETS[code].name,
        decimals: CRYPTO_ASSETS[code].decimals,
        priceUsd: p?.price ?? null,
        changePct: p?.changePct ?? null,
        balance: fromMinor(balance, code),
        balanceMinor: balance,
        valueUsd: p ? fromMinor(assetMinorToUsdMinor(balance, code, p.price), "USD") : null,
        source: p?.source ?? null,
      };
    }),
  );
  const totalUsd = assets.reduce((s, a) => s + (a.valueUsd ? Math.round(Number(a.valueUsd) * 100) : 0), 0);
  const events = w
    ? all<{ id: string; kind: string; message: string | null; currency: string | null; amount: number | null; created_at: string }>(
        ctx.db,
        "SELECT id, kind, message, currency, amount, created_at FROM wallet_events WHERE wallet_id = ? AND kind <> 'created' ORDER BY created_at DESC, rowid DESC LIMIT 50",
        w.id,
      )
    : [];
  return {
    enabled,
    feeBps: ctx.config.CRYPTO_FEE_BPS,
    minKycLevel: ctx.config.walletsMinKycLevel,
    walletId: w?.id ?? null,
    totalUsd: fromMinor(totalUsd, "USD"),
    // Where the prices came from: live exchange prices, or the simulator (test servers, or when the
    // exchange can't be reached).
    prices: assets.some((a) => a.source === "simulated") ? ("simulated" as const) : ("live" as const),
    assets: assets.map(({ source: _source, ...a }) => a),
    activity: events.map((e) => ({
      id: e.id,
      kind: e.kind,
      message: e.message,
      asset: e.currency,
      amount: e.amount !== null && e.currency ? fromMinor(e.amount, e.currency) : null,
      createdAt: e.created_at,
    })),
  };
}

export interface CryptoQuote {
  side: "buy" | "sell";
  asset: string;
  currency: string;
  priceUsd: number;
  /** Money: what's paid for a purchase, or what's received for a sale (after the fee). */
  fiatMinor: number;
  feeMinor: number;
  qtyMinor: number;
  usdMinor: number;
}

/** A purchase spends `fiatMinor` (fee included); a sale sells `qtyMinor` of the asset. */
export async function quoteCrypto(ctx: Ctx, userId: string, input: { side: "buy" | "sell"; asset: string; currency: string; fiatMinor?: number; qtyMinor?: number }): Promise<CryptoQuote> {
  const asset = assertCryptoAsset(input.asset).code;
  const currency = assertCurrency(input.currency).code;
  const { price } = await priceUsd(ctx, userId, asset);
  if (input.side === "buy") {
    const gross = input.fiatMinor ?? 0;
    if (gross <= 0) throw badRequest("Enter how much to spend");
    const fee = bps(gross, ctx.config.CRYPTO_FEE_BPS);
    const usd = await toUsd(ctx, currency, gross - fee);
    const qty = usdMinorToAssetMinor(usd, asset, price);
    if (qty <= 0) throw badRequest(`That's too little to buy any ${asset}`);
    return { side: "buy", asset, currency, priceUsd: price, fiatMinor: gross, feeMinor: fee, qtyMinor: qty, usdMinor: usd };
  }
  const qty = input.qtyMinor ?? 0;
  if (qty <= 0) throw badRequest(`Enter how much ${asset} to sell`);
  const usd = assetMinorToUsdMinor(qty, asset, price);
  const gross = await fromUsd(ctx, currency, usd);
  const fee = bps(gross, ctx.config.CRYPTO_FEE_BPS);
  if (gross - fee <= 0) throw badRequest(`That's too little ${asset} to sell`);
  return { side: "sell", asset, currency, priceUsd: price, fiatMinor: gross - fee, feeMinor: fee, qtyMinor: qty, usdMinor: usd };
}

export function quoteView(q: CryptoQuote) {
  return {
    side: q.side,
    asset: q.asset,
    currency: q.currency,
    priceUsd: q.priceUsd,
    amount: fromMinor(q.fiatMinor, q.currency),
    fee: fromMinor(q.feeMinor, q.currency),
    quantity: fromMinor(q.qtyMinor, q.asset),
    valueUsd: fromMinor(q.usdMinor, "USD"),
  };
}

function assertCanTrade(ctx: Ctx, userId: string) {
  assertEnabled(ctx);
  assertCanUse(ctx, getUserRow(ctx, userId), "you", true);
}

export async function buyCrypto(ctx: Ctx, userId: string, input: { asset: string; currency: string; fiatMinor: number; idempotencyKey?: string }, ip?: string) {
  assertCanTrade(ctx, userId);
  if (input.idempotencyKey && findJournalByIdempotencyKey(ctx, userId, input.idempotencyKey)) return cryptoOverview(ctx, userId);
  await oneAtATime(userId, async () => {
    const q = await quoteCrypto(ctx, userId, { side: "buy", asset: input.asset, currency: input.currency, fiatMinor: input.fiatMinor });
    await checkLimits(ctx, userId, q.currency, q.fiatMinor);
    try {
      tx(ctx.db, () => {
        if (input.idempotencyKey && findJournalByIdempotencyKey(ctx, userId, input.idempotencyKey)) return;
        const w = ensureCryptoWallet(ctx, userId);
        const j = postJournal(ctx, {
          kind: "crypto_buy",
          initiatorId: userId,
          idempotencyKey: input.idempotencyKey ?? null,
          memo: `Bought ${q.asset}`,
          metadata: { walletId: w.id, asset: q.asset, qty: q.qtyMinor, priceUsd: q.priceUsd, currency: q.currency, amount: q.fiatMinor, fee: q.feeMinor, usdMinor: q.usdMinor },
          postings: [
            { accountId: userAccount(ctx, userId, q.currency).id, amount: -q.fiatMinor, currency: q.currency },
            { accountId: systemAccount(ctx, "fees", q.currency).id, amount: q.feeMinor, currency: q.currency },
            { accountId: systemAccount(ctx, "crypto", q.currency).id, amount: q.fiatMinor - q.feeMinor, currency: q.currency },
            { accountId: systemAccount(ctx, "crypto", q.asset).id, amount: -q.qtyMinor, currency: q.asset },
            { accountId: walletAccount(ctx, w.id, q.asset).id, amount: q.qtyMinor, currency: q.asset },
          ],
        });
        logEvent(ctx, w.id, userId, "bought", { message: `For ${money(q.fiatMinor, q.currency)} at $${q.priceUsd.toLocaleString("en-US")}`, currency: q.asset, amount: q.qtyMinor, journalId: j.id });
      });
    } catch (err) {
      if (err instanceof InsufficientFundsError) throw unprocessable("insufficient_funds", `There isn't ${money(q.fiatMinor, q.currency)} in your main ${q.currency} wallet`);
      throw err;
    }
    audit(ctx, userId, "crypto.bought", { asset: q.asset, qty: q.qtyMinor, currency: q.currency, amount: q.fiatMinor }, ip);
  });
  return cryptoOverview(ctx, userId);
}

export async function sellCrypto(ctx: Ctx, userId: string, input: { asset: string; currency: string; qtyMinor?: number; idempotencyKey?: string }, ip?: string) {
  assertEnabled(ctx);
  assertCanUse(ctx, getUserRow(ctx, userId), "you", false);
  const w = cryptoWalletOf(ctx, userId);
  const asset = assertCryptoAsset(input.asset).code;
  const held = w ? walletBalance(ctx, w.id, asset) : 0;
  const qtyMinor = input.qtyMinor ?? held;
  if (!w || held <= 0) throw unprocessable("insufficient_funds", `You don't have any ${asset} to sell`);
  if (input.idempotencyKey && findJournalByIdempotencyKey(ctx, userId, input.idempotencyKey)) return cryptoOverview(ctx, userId);
  await oneAtATime(userId, async () => {
    const q = await quoteCrypto(ctx, userId, { side: "sell", asset, currency: input.currency, qtyMinor });
    try {
      tx(ctx.db, () => {
        if (input.idempotencyKey && findJournalByIdempotencyKey(ctx, userId, input.idempotencyKey)) return;
        const gross = q.fiatMinor + q.feeMinor;
        const j = postJournal(ctx, {
          kind: "crypto_sell",
          initiatorId: userId,
          idempotencyKey: input.idempotencyKey ?? null,
          memo: `Sold ${q.asset}`,
          metadata: { walletId: w.id, asset: q.asset, qty: q.qtyMinor, priceUsd: q.priceUsd, currency: q.currency, amount: q.fiatMinor, fee: q.feeMinor, usdMinor: q.usdMinor },
          postings: [
            { accountId: walletAccount(ctx, w.id, q.asset).id, amount: -q.qtyMinor, currency: q.asset },
            { accountId: systemAccount(ctx, "crypto", q.asset).id, amount: q.qtyMinor, currency: q.asset },
            { accountId: systemAccount(ctx, "crypto", q.currency).id, amount: -gross, currency: q.currency },
            { accountId: systemAccount(ctx, "fees", q.currency).id, amount: q.feeMinor, currency: q.currency },
            { accountId: userAccount(ctx, userId, q.currency).id, amount: q.fiatMinor, currency: q.currency },
          ],
        });
        logEvent(ctx, w.id, userId, "sold", { message: `For ${money(q.fiatMinor, q.currency)} at $${q.priceUsd.toLocaleString("en-US")}`, currency: q.asset, amount: q.qtyMinor, journalId: j.id });
      });
    } catch (err) {
      if (err instanceof InsufficientFundsError) throw unprocessable("insufficient_funds", `You have ${fromMinor(walletBalance(ctx, w.id, asset), asset)} ${asset}, less than you asked to sell`);
      throw err;
    }
    audit(ctx, userId, "crypto.sold", { asset: q.asset, qty: q.qtyMinor, currency: q.currency, amount: q.fiatMinor }, ip);
  });
  return cryptoOverview(ctx, userId);
}

/** Sends crypto to another Aurex customer's crypto wallet, free and instantly. */
export async function sendCrypto(ctx: Ctx, userId: string, input: { to: string; asset: string; qtyMinor: number; note?: string; idempotencyKey?: string }, ip?: string) {
  assertCanTrade(ctx, userId);
  const asset = assertCryptoAsset(input.asset).code;
  if (input.qtyMinor <= 0) throw badRequest("Amount must be greater than zero");
  const to = findUserByIdentifier(ctx, input.to);
  if (!to) throw notFound("No one found with that handle, email or account number");
  if (to.id === userId) throw badRequest("You can't send crypto to yourself");
  assertCanUse(ctx, to, "them", false);
  const w = cryptoWalletOf(ctx, userId);
  if (!w || walletBalance(ctx, w.id, asset) < input.qtyMinor) throw unprocessable("insufficient_funds", `You don't have ${fromMinor(input.qtyMinor, asset)} ${asset}`);
  if (input.idempotencyKey && findJournalByIdempotencyKey(ctx, userId, input.idempotencyKey)) return cryptoOverview(ctx, userId);
  const note = input.note?.trim().slice(0, 140) || null;
  let usd = 0;
  let journalId = "";
  await oneAtATime(userId, async () => {
    const { price } = await priceUsd(ctx, userId, asset);
    usd = assetMinorToUsdMinor(input.qtyMinor, asset, price);
    await checkLimitsUsd(ctx, userId, usd);
    try {
      tx(ctx.db, () => {
        if (input.idempotencyKey && findJournalByIdempotencyKey(ctx, userId, input.idempotencyKey)) return;
        const theirs = ensureCryptoWallet(ctx, to.id);
        const j = postJournal(ctx, {
          kind: "crypto_send",
          initiatorId: userId,
          idempotencyKey: input.idempotencyKey ?? null,
          memo: note,
          metadata: { from: userId, to: to.id, asset, qty: input.qtyMinor, priceUsd: price, usdMinor: usd },
          postings: [
            { accountId: walletAccount(ctx, w.id, asset).id, amount: -input.qtyMinor, currency: asset },
            { accountId: walletAccount(ctx, theirs.id, asset).id, amount: input.qtyMinor, currency: asset },
          ],
        });
        journalId = j.id;
        logEvent(ctx, w.id, userId, "sent", { message: `To @${to.handle}${note ? `: ${note}` : ""}`, currency: asset, amount: input.qtyMinor, journalId: j.id });
        logEvent(ctx, theirs.id, userId, "received", { message: `From @${getUserRow(ctx, userId).handle}${note ? `: ${note}` : ""}`, currency: asset, amount: input.qtyMinor, journalId: j.id });
      });
    } catch (err) {
      if (err instanceof InsufficientFundsError) throw unprocessable("insufficient_funds", `You don't have ${fromMinor(input.qtyMinor, asset)} ${asset}`);
      throw err;
    }
  });
  audit(ctx, userId, "crypto.sent", { asset, qty: input.qtyMinor, to: to.id }, ip);
  if (journalId) {
    await monitor(ctx, { kind: "transfer", userId, recipientId: to.id, ref: journalId, currency: "USD", amountMinor: usd });
    void notify(ctx, to.id, {
      category: "payments",
      title: "Crypto received",
      message: `@${getUserRow(ctx, userId).handle} sent you ${fromMinor(input.qtyMinor, asset)} ${asset}${note ? `: ${note}` : "."}`,
      path: "/app/wallet/crypto",
      tags: ["moneybag"],
    });
  }
  return { ...(await cryptoOverview(ctx, userId)), sentTo: publicProfile(to) };
}

/** For the customer's data export: what's in their crypto wallet and everything that happened in it. */
export function exportCrypto(ctx: Ctx, userId: string) {
  const w = cryptoWalletOf(ctx, userId);
  if (!w) return null;
  return {
    openedAt: w.created_at,
    holdings: all<{ currency: string; balance: number }>(ctx.db, "SELECT currency, balance FROM accounts WHERE owner_type = 'wallet' AND wallet_id = ? ORDER BY currency", w.id).map((a) => ({
      asset: a.currency,
      balance: fromMinor(a.balance, a.currency),
    })),
    activity: all<{ kind: string; message: string | null; currency: string | null; amount: number | null; journal_id: string | null; created_at: string }>(
      ctx.db,
      "SELECT kind, message, currency, amount, journal_id, created_at FROM wallet_events WHERE wallet_id = ? ORDER BY created_at, rowid",
      w.id,
    ).map((e) => ({ date: e.created_at, kind: e.kind, description: e.message, asset: e.currency, amount: e.amount !== null && e.currency ? fromMinor(e.amount, e.currency) : null, reference: e.journal_id })),
  };
}

import { randomBytes } from "node:crypto";
import type { Ctx } from "../context.js";
import { all, nowIso, one, run, tx } from "../db/index.js";
import { badRequest, notFound, unprocessable } from "../lib/errors.js";
import { newId } from "../lib/ids.js";
import { assertCurrency, fromMinor } from "../lib/money.js";
import { assertIdentityCurrent } from "./kycRefresh.js";
import { InsufficientFundsError, postJournal, systemAccount, userAccount } from "./ledger.js";
import { monitor, notifyAdmins } from "./monitoring.js";
import { checkLimits, oneAtATime } from "./payments.js";
import { notify } from "./push.js";
import { underSanctionsReview } from "./sanctions.js";
import { addAlert } from "./security.js";
import { audit, findUserByIdentifier, getUserRow, publicProfile, type UserRow } from "./users.js";

/**
 * Escrow: a deal between a buyer and a seller where Aurex holds the buyer's money until the seller has
 * delivered.
 *
 * 1. Either side creates the deal (what's being bought, the price, a delivery date and how many days the
 *    buyer has to check it), and the other side accepts it.
 * 2. The buyer funds it: the money leaves their wallet for the `escrow` system account, which holds every
 *    deal's money. It still belongs to the buyer until it's released or refunded.
 * 3. The seller marks it delivered. The buyer releases the money (all of it, or part), or it's released
 *    by itself when the inspection period ends without a dispute.
 * 4. The seller can refund at any time. If the seller misses the delivery date, the buyer can take a refund.
 * 5. Either side can raise a dispute, which stops the clock; an admin who isn't part of the deal decides
 *    how the held money is split.
 *
 * The creator is the deal's owner: they set its terms and can cancel it until it's funded.
 */

export type EscrowStatus = "awaiting_acceptance" | "awaiting_funding" | "funded" | "delivered" | "disputed" | "completed" | "refunded" | "canceled";
const OPEN: EscrowStatus[] = ["awaiting_acceptance", "awaiting_funding", "funded", "delivered", "disputed"];
const HOLDING: EscrowStatus[] = ["funded", "delivered", "disputed"];

interface EscrowRow {
  id: string;
  ref: string;
  creator_id: string;
  buyer_id: string;
  seller_id: string;
  title: string;
  description: string | null;
  currency: string;
  amount: number;
  funded: number;
  released: number;
  refunded: number;
  fees: number;
  status: EscrowStatus;
  inspection_days: number;
  deliver_by: string | null;
  accepted_at: string | null;
  funded_at: string | null;
  delivered_at: string | null;
  auto_release_at: string | null;
  disputed_by: string | null;
  dispute_reason: string | null;
  disputed_at: string | null;
  resolved_by: string | null;
  resolution: string | null;
  closed_at: string | null;
  created_at: string;
  updated_at: string;
}
interface EventRow {
  id: string;
  escrow_id: string;
  actor_id: string | null;
  kind: string;
  message: string | null;
  amount: number | null;
  created_at: string;
}

export const escrowEnabled = (ctx: Ctx) => ctx.config.ESCROW_ENABLED;
const held = (e: Pick<EscrowRow, "funded" | "released" | "refunded">) => e.funded - e.released - e.refunded;
/** "KES 32,500.00", as the app shows amounts. */
const money = (minor: number, currency: string) => {
  const [whole, cents] = fromMinor(minor, currency).split(".");
  return `${currency} ${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}${cents === undefined ? "" : `.${cents}`}`;
};
const feeOn = (ctx: Ctx, amount: number) => Math.round((amount * ctx.config.ESCROW_FEE_BPS) / 10_000);
const getRow = (ctx: Ctx, id: string) => one<EscrowRow>(ctx.db, "SELECT * FROM escrows WHERE id = ? OR ref = ?", id, id.toUpperCase());

/** A short reference people can read out: ESC-7K2Q9M. */
function newRef(ctx: Ctx) {
  const alphabet = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
  for (;;) {
    const bytes = randomBytes(6);
    const ref = `ESC-${Array.from(bytes, (b) => alphabet[b % alphabet.length]).join("")}`;
    if (!one(ctx.db, "SELECT 1 FROM escrows WHERE ref = ?", ref)) return ref;
  }
}

function logEvent(ctx: Ctx, escrowId: string, actorId: string | null, kind: string, message?: string | null, amount?: number | null) {
  run(
    ctx.db,
    "INSERT INTO escrow_events (id, escrow_id, actor_id, kind, message, amount, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
    newId("escev"), escrowId, actorId, kind, message ?? null, amount ?? null, nowIso(),
  );
}

/** Why this customer can't take part in an escrow right now (empty when they can). */
function blockers(ctx: Ctx, u: UserRow, who: "you" | "them") {
  const out: string[] = [];
  const you = who === "you";
  if (u.status !== "active") out.push(you ? "Your account is frozen." : "Their account can't take part in escrow right now.");
  if (u.closed_at) out.push(you ? "Your account is closed." : "Their account is closed.");
  if (u.kyc_level < ctx.config.escrowMinKycLevel) {
    out.push(you ? `Verify your identity to level ${ctx.config.escrowMinKycLevel} first (Account → Verification).` : "They need to verify their identity before they can use escrow.");
  }
  if (underSanctionsReview(ctx, u.id)) out.push(you ? "Your account is being reviewed." : "Their account can't take part in escrow right now.");
  if (you) {
    try {
      assertIdentityCurrent(ctx, u.id);
    } catch (e) {
      out.push((e as Error).message);
    }
  }
  return out;
}
function assertCanTakePart(ctx: Ctx, u: UserRow, who: "you" | "them") {
  const reasons = blockers(ctx, u, who);
  if (reasons.length) throw unprocessable("escrow_not_allowed", reasons.join(" "));
}

function roleOf(e: EscrowRow, userId: string): "buyer" | "seller" | null {
  return e.buyer_id === userId ? "buyer" : e.seller_id === userId ? "seller" : null;
}
function ownRow(ctx: Ctx, userId: string, id: string) {
  const e = getRow(ctx, id);
  if (!e || !roleOf(e, userId)) throw notFound("Escrow not found");
  return e;
}
function expectStatus(e: EscrowRow, allowed: EscrowStatus[], message: string) {
  if (!allowed.includes(e.status)) throw unprocessable("escrow_state", message);
}

/** What this person can do next. */
function actionsFor(ctx: Ctx, e: EscrowRow, userId: string) {
  const role = roleOf(e, userId);
  if (!role) return [];
  const a: string[] = [];
  const isCreator = e.creator_id === userId;
  if (e.status === "awaiting_acceptance") a.push(...(isCreator ? ["cancel"] : ["accept", "decline"]));
  if (e.status === "awaiting_funding") {
    if (role === "buyer") a.push("fund");
    a.push("cancel");
  }
  if (e.status === "funded") {
    if (role === "seller") a.push("deliver", "refund");
    if (role === "buyer") a.push("release");
    if (role === "buyer" && e.deliver_by && Date.parse(e.deliver_by) < Date.now()) a.push("claim_refund");
    a.push("dispute");
  }
  if (e.status === "delivered") {
    if (role === "buyer") a.push("release");
    if (role === "seller") a.push("refund");
    a.push("dispute");
  }
  if (e.status === "disputed" && role === "seller") a.push("refund");
  if (OPEN.includes(e.status)) a.push("note");
  void ctx;
  return a;
}

/** Where the money is, and whose it is, in words. */
function ownership(e: EscrowRow, buyer: UserRow, seller: UserRow) {
  const h = held(e);
  const b = `@${buyer.handle}`, s = `@${seller.handle}`;
  let fundsWith: "buyer" | "escrow" | "seller" | "split" | "nobody";
  let text: string;
  if (e.status === "awaiting_acceptance" || e.status === "awaiting_funding") {
    fundsWith = "buyer";
    text = `Nothing is held yet. The money stays in ${b}'s wallet until they fund the escrow.`;
  } else if (e.status === "canceled") {
    fundsWith = "nobody";
    text = "Cancelled before any money was held.";
  } else if (h > 0) {
    fundsWith = "escrow";
    text = `${money(h, e.currency)} is held by Aurex (Pizza Technologies) in escrow for this deal. It belongs to ${b} until it's released to ${s}, refunded, or decided in a dispute.`;
  } else if (e.refunded === 0) {
    fundsWith = "seller";
    text = `Paid out: ${money(e.released - e.fees, e.currency)} went to ${s}${e.fees ? ` after a ${money(e.fees, e.currency)} escrow fee` : ""}.`;
  } else if (e.released === 0) {
    fundsWith = "buyer";
    text = `Refunded: ${money(e.refunded, e.currency)} went back to ${b}.`;
  } else {
    fundsWith = "split";
    text = `Split: ${money(e.released - e.fees, e.currency)} went to ${s} and ${money(e.refunded, e.currency)} back to ${b}.`;
  }
  return { owner: publicProfile(getOwner(e, buyer, seller)), fundsWith, text };
}
const getOwner = (e: EscrowRow, buyer: UserRow, seller: UserRow) => (e.creator_id === buyer.id ? buyer : seller);

function view(ctx: Ctx, e: EscrowRow, viewerId: string | null, withEvents = false) {
  const buyer = getUserRow(ctx, e.buyer_id);
  const seller = getUserRow(ctx, e.seller_id);
  const out = {
    id: e.id,
    ref: e.ref,
    title: e.title,
    description: e.description,
    currency: e.currency,
    amount: fromMinor(e.amount, e.currency),
    held: fromMinor(held(e), e.currency),
    released: fromMinor(e.released, e.currency),
    refunded: fromMinor(e.refunded, e.currency),
    fees: fromMinor(e.fees, e.currency),
    feeBps: ctx.config.ESCROW_FEE_BPS,
    status: e.status,
    myRole: viewerId ? roleOf(e, viewerId) : null,
    iCreated: viewerId === e.creator_id,
    buyer: publicProfile(buyer),
    seller: publicProfile(seller),
    ownership: ownership(e, buyer, seller),
    inspectionDays: e.inspection_days,
    deliverBy: e.deliver_by,
    deliveredAt: e.delivered_at,
    autoReleaseAt: e.auto_release_at,
    dispute: e.disputed_at ? { by: e.disputed_by === e.buyer_id ? "buyer" : "seller", reason: e.dispute_reason, at: e.disputed_at } : null,
    resolution: e.resolution,
    actions: viewerId ? actionsFor(ctx, e, viewerId) : [],
    createdAt: e.created_at,
    updatedAt: e.updated_at,
    closedAt: e.closed_at,
  };
  if (!withEvents) return out;
  const events = all<EventRow>(ctx.db, "SELECT * FROM escrow_events WHERE escrow_id = ? ORDER BY created_at, rowid", e.id).map((ev) => {
    const who = ev.actor_id === e.buyer_id ? "buyer" : ev.actor_id === e.seller_id ? "seller" : ev.actor_id ? "admin" : "aurex";
    return { id: ev.id, kind: ev.kind, who, message: ev.message, amount: ev.amount === null ? null : fromMinor(ev.amount, e.currency), at: ev.created_at };
  });
  return { ...out, events };
}

// ---------------------------------------------------------------------------
// Creating and agreeing
// ---------------------------------------------------------------------------
export interface NewEscrow {
  role: "buyer" | "seller";
  counterparty: string;
  title: string;
  description?: string;
  currency: string;
  amountMinor: number;
  deliverBy?: string;
  inspectionDays?: number;
}

export function createEscrow(ctx: Ctx, userId: string, input: NewEscrow, ip?: string) {
  if (!escrowEnabled(ctx)) throw unprocessable("escrow_off", "Escrow isn't available on this server");
  const me = getUserRow(ctx, userId);
  assertCanTakePart(ctx, me, "you");
  const other = findUserByIdentifier(ctx, input.counterparty);
  if (!other) throw notFound("No one found with that handle, email or account number");
  if (other.id === me.id) throw badRequest("You can't open an escrow with yourself");
  assertCanTakePart(ctx, other, "them");
  const currency = assertCurrency(input.currency).code;
  if (input.amountMinor <= 0) throw badRequest("Enter the price");
  const days = input.inspectionDays ?? 3;
  if (!Number.isInteger(days) || days < 1 || days > ctx.config.ESCROW_MAX_INSPECTION_DAYS) {
    throw badRequest(`The buyer's checking time can be 1 to ${ctx.config.ESCROW_MAX_INSPECTION_DAYS} days`);
  }
  let deliverBy: string | null = null;
  if (input.deliverBy) {
    const t = Date.parse(`${input.deliverBy.slice(0, 10)}T23:59:59Z`);
    if (Number.isNaN(t) || t < Date.now()) throw badRequest("The delivery date must be today or later");
    if (t > Date.now() + 366 * 24 * 3600_000) throw badRequest("The delivery date must be within a year");
    deliverBy = new Date(t).toISOString();
  }
  const id = newId("esc");
  const ref = newRef(ctx);
  const now = nowIso();
  const buyer = input.role === "buyer" ? me : other;
  const seller = input.role === "buyer" ? other : me;
  run(
    ctx.db,
    `INSERT INTO escrows (id, ref, creator_id, buyer_id, seller_id, title, description, currency, amount, status, inspection_days, deliver_by, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'awaiting_acceptance', ?, ?, ?, ?)`,
    id, ref, me.id, buyer.id, seller.id, input.title.trim(), input.description?.trim() || null, currency, input.amountMinor, days, deliverBy, now, now,
  );
  logEvent(ctx, id, me.id, "created", null, input.amountMinor);
  audit(ctx, me.id, "escrow.created", { escrow: id, ref, role: input.role, amount: input.amountMinor, currency }, ip);
  void notify(ctx, other.id, {
    category: "payments",
    title: "New escrow deal",
    message: `@${me.handle} wants to ${input.role === "buyer" ? "buy" : "sell you"} "${input.title.trim().slice(0, 60)}" for ${money(input.amountMinor, currency)} with escrow. Check and accept it in Aurex.`,
    path: `/app/escrow/${id}`,
    tags: ["handshake"],
  });
  return view(ctx, getRow(ctx, id)!, me.id, true);
}

export function listEscrows(ctx: Ctx, userId: string) {
  const rows = all<EscrowRow>(ctx.db, "SELECT * FROM escrows WHERE buyer_id = ? OR seller_id = ? ORDER BY updated_at DESC, rowid DESC LIMIT 200", userId, userId);
  return { enabled: escrowEnabled(ctx), feeBps: ctx.config.ESCROW_FEE_BPS, maxInspectionDays: ctx.config.ESCROW_MAX_INSPECTION_DAYS, escrows: rows.map((r) => view(ctx, r, userId)) };
}

export function getEscrow(ctx: Ctx, userId: string, id: string) {
  return view(ctx, ownRow(ctx, userId, id), userId, true);
}

/** Only one change to a deal at a time: the status it had when the change was decided must still hold. */
function setStatus(ctx: Ctx, e: EscrowRow, from: EscrowStatus[], to: EscrowStatus, extra: Record<string, unknown> = {}) {
  const sets = ["status = ?", "updated_at = ?", ...Object.keys(extra).map((k) => `${k} = ?`)];
  const res = run(
    ctx.db,
    `UPDATE escrows SET ${sets.join(", ")} WHERE id = ? AND status IN (${from.map(() => "?").join(",")})`,
    to, nowIso(), ...Object.values(extra) as (string | number | null)[], e.id, ...from,
  );
  if (res.changes === 0) throw unprocessable("escrow_state", "This deal changed a moment ago. Refresh and try again.");
}

const other = (e: EscrowRow, userId: string) => (e.buyer_id === userId ? e.seller_id : e.buyer_id);
const tell = (ctx: Ctx, userId: string, e: EscrowRow, title: string, message: string, tags: string[] = ["handshake"]) =>
  void notify(ctx, userId, { category: "payments", title, message, path: `/app/escrow/${e.id}`, tags });

export function acceptEscrow(ctx: Ctx, userId: string, id: string, ip?: string) {
  const e = ownRow(ctx, userId, id);
  expectStatus(e, ["awaiting_acceptance"], "This deal isn't waiting for you to accept it");
  if (e.creator_id === userId) throw unprocessable("escrow_state", "The other side has to accept the deal");
  assertCanTakePart(ctx, getUserRow(ctx, userId), "you");
  setStatus(ctx, e, ["awaiting_acceptance"], "awaiting_funding", { accepted_at: nowIso() });
  logEvent(ctx, e.id, userId, "accepted");
  audit(ctx, userId, "escrow.accepted", { escrow: e.id }, ip);
  const me = getUserRow(ctx, userId);
  tell(ctx, e.creator_id, e, "Escrow accepted", `@${me.handle} accepted "${e.title}". ${e.buyer_id === e.creator_id ? "Fund it to get started." : "The buyer can now fund it."}`);
  return getEscrow(ctx, userId, e.id);
}

export function declineEscrow(ctx: Ctx, userId: string, id: string, ip?: string) {
  const e = ownRow(ctx, userId, id);
  expectStatus(e, ["awaiting_acceptance"], "This deal isn't waiting for you to accept it");
  if (e.creator_id === userId) throw unprocessable("escrow_state", "Cancel the deal instead");
  setStatus(ctx, e, ["awaiting_acceptance"], "canceled", { closed_at: nowIso() });
  logEvent(ctx, e.id, userId, "declined");
  audit(ctx, userId, "escrow.declined", { escrow: e.id }, ip);
  tell(ctx, e.creator_id, e, "Escrow declined", `@${getUserRow(ctx, userId).handle} declined "${e.title}".`);
  return getEscrow(ctx, userId, e.id);
}

export function cancelEscrow(ctx: Ctx, userId: string, id: string, ip?: string) {
  const e = ownRow(ctx, userId, id);
  // Before acceptance only the owner can withdraw it; once accepted, either side can call it off until it's funded.
  if (e.status === "awaiting_acceptance" && e.creator_id !== userId) throw unprocessable("escrow_state", "Decline the deal instead");
  expectStatus(e, ["awaiting_acceptance", "awaiting_funding"], "A funded deal can't be cancelled: the seller can refund it, or raise a dispute");
  setStatus(ctx, e, ["awaiting_acceptance", "awaiting_funding"], "canceled", { closed_at: nowIso() });
  logEvent(ctx, e.id, userId, "canceled");
  audit(ctx, userId, "escrow.canceled", { escrow: e.id }, ip);
  tell(ctx, other(e, userId), e, "Escrow cancelled", `@${getUserRow(ctx, userId).handle} cancelled "${e.title}". No money moved.`);
  return getEscrow(ctx, userId, e.id);
}

// ---------------------------------------------------------------------------
// Money in, money out
// ---------------------------------------------------------------------------
/** The buyer puts the price into escrow. */
export async function fundEscrow(ctx: Ctx, userId: string, id: string, ip?: string) {
  const e = ownRow(ctx, userId, id);
  if (roleOf(e, userId) !== "buyer") throw unprocessable("escrow_role", "Only the buyer funds the escrow");
  expectStatus(e, ["awaiting_funding"], e.status === "awaiting_acceptance" ? "The seller has to accept the deal first" : "This deal is already funded or closed");
  const buyer = getUserRow(ctx, userId);
  assertCanTakePart(ctx, buyer, "you");
  assertCanTakePart(ctx, getUserRow(ctx, e.seller_id), "them");
  await oneAtATime(userId, async () => {
    await checkLimits(ctx, userId, e.currency, e.amount);
    try {
      tx(ctx.db, () => {
        setStatus(ctx, e, ["awaiting_funding"], "funded", { funded: e.amount, funded_at: nowIso() });
        postJournal(ctx, {
          kind: "escrow_fund",
          initiatorId: userId,
          memo: `Escrow ${e.ref} · ${e.title}`,
          metadata: { escrowId: e.id, ref: e.ref, sellerId: e.seller_id },
          postings: [
            { accountId: userAccount(ctx, userId, e.currency).id, amount: -e.amount, currency: e.currency },
            { accountId: systemAccount(ctx, "escrow", e.currency).id, amount: e.amount, currency: e.currency },
          ],
        });
      });
    } catch (err) {
      if (err instanceof InsufficientFundsError) throw unprocessable("insufficient_funds", `You need ${money(e.amount, e.currency)} in your ${e.currency} wallet to fund this escrow`);
      throw err;
    }
  });
  logEvent(ctx, e.id, userId, "funded", null, e.amount);
  audit(ctx, userId, "escrow.funded", { escrow: e.id, amount: e.amount, currency: e.currency }, ip);
  await monitor(ctx, { kind: "transfer", userId, recipientId: e.seller_id, ref: e.id, currency: e.currency, amountMinor: e.amount });
  tell(ctx, e.seller_id, e, "Escrow funded", `${money(e.amount, e.currency)} for "${e.title}" is held in escrow. Deliver, then mark it delivered in Aurex.`, ["moneybag"]);
  return getEscrow(ctx, userId, e.id);
}

/** The seller says it's delivered: the buyer's checking time starts. */
export function markDelivered(ctx: Ctx, userId: string, id: string, note: string | undefined, ip?: string) {
  const e = ownRow(ctx, userId, id);
  if (roleOf(e, userId) !== "seller") throw unprocessable("escrow_role", "Only the seller marks the deal delivered");
  expectStatus(e, ["funded"], "Only a funded deal can be marked delivered");
  const at = new Date(Date.now() + e.inspection_days * 24 * 3600_000).toISOString();
  setStatus(ctx, e, ["funded"], "delivered", { delivered_at: nowIso(), auto_release_at: at });
  logEvent(ctx, e.id, userId, "delivered", note?.trim() || null);
  audit(ctx, userId, "escrow.delivered", { escrow: e.id }, ip);
  tell(ctx, e.buyer_id, e, "Delivered: check it", `@${getUserRow(ctx, userId).handle} marked "${e.title}" delivered. Release the money, or raise a dispute by ${at.slice(0, 10)}; otherwise it's released to them then.`);
  return getEscrow(ctx, userId, e.id);
}

/** Pays `amount` (or all that's held) to the seller, less the escrow fee. Runs inside a transaction. */
function payOut(ctx: Ctx, e: EscrowRow, amount: number, actorId: string | null, why: string) {
  const fee = Math.min(amount, feeOn(ctx, amount));
  postJournal(ctx, {
    kind: "escrow_release",
    initiatorId: actorId ?? e.buyer_id,
    memo: `Escrow ${e.ref} · ${e.title}`,
    metadata: { escrowId: e.id, ref: e.ref, buyerId: e.buyer_id, why, fee },
    postings: [
      { accountId: systemAccount(ctx, "escrow", e.currency).id, amount: -amount, currency: e.currency },
      { accountId: userAccount(ctx, e.seller_id, e.currency).id, amount: amount - fee, currency: e.currency },
      ...(fee ? [{ accountId: systemAccount(ctx, "fees", e.currency).id, amount: fee, currency: e.currency }] : []),
    ],
  });
  run(ctx.db, "UPDATE escrows SET released = released + ?, fees = fees + ?, updated_at = ? WHERE id = ?", amount, fee, nowIso(), e.id);
  return fee;
}
/** Gives `amount` back to the buyer. Runs inside a transaction. */
function payBack(ctx: Ctx, e: EscrowRow, amount: number, actorId: string | null, why: string) {
  postJournal(ctx, {
    kind: "escrow_refund",
    initiatorId: actorId ?? e.seller_id,
    memo: `Escrow ${e.ref} refund · ${e.title}`,
    metadata: { escrowId: e.id, ref: e.ref, sellerId: e.seller_id, why },
    postings: [
      { accountId: systemAccount(ctx, "escrow", e.currency).id, amount: -amount, currency: e.currency },
      { accountId: userAccount(ctx, e.buyer_id, e.currency).id, amount, currency: e.currency },
    ],
  });
  run(ctx.db, "UPDATE escrows SET refunded = refunded + ?, updated_at = ? WHERE id = ?", amount, nowIso(), e.id);
}
/** Once nothing is held, the deal is closed: completed if anything was paid out, refunded if not. */
function closeIfDone(ctx: Ctx, id: string) {
  const e = getRow(ctx, id)!;
  if (held(e) > 0) return e;
  const status: EscrowStatus = e.released > 0 ? "completed" : "refunded";
  run(ctx.db, "UPDATE escrows SET status = ?, closed_at = ?, auto_release_at = NULL, updated_at = ? WHERE id = ?", status, nowIso(), nowIso(), e.id);
  return getRow(ctx, id)!;
}
function amountToMove(e: EscrowRow, requested: number | undefined) {
  const h = held(e);
  const amount = requested ?? h;
  if (amount <= 0) throw badRequest("Enter an amount");
  if (amount > h) throw badRequest(`Only ${money(h, e.currency)} is held in this escrow`);
  return amount;
}

/** The buyer releases the money (or part of it) to the seller. */
export function releaseEscrow(ctx: Ctx, userId: string, id: string, amountMinor: number | undefined, ip?: string) {
  const e = ownRow(ctx, userId, id);
  if (roleOf(e, userId) !== "buyer") throw unprocessable("escrow_role", "Only the buyer releases the money");
  expectStatus(e, ["funded", "delivered"], e.status === "disputed" ? "This deal is in dispute: an admin will decide" : "There's nothing to release");
  let fee = 0;
  let amount = 0;
  tx(ctx.db, () => {
    const fresh = getRow(ctx, e.id)!;
    if (!["funded", "delivered"].includes(fresh.status)) throw unprocessable("escrow_state", "This deal changed a moment ago. Refresh and try again.");
    amount = amountToMove(fresh, amountMinor);
    fee = payOut(ctx, fresh, amount, userId, "released by the buyer");
    closeIfDone(ctx, e.id);
  });
  logEvent(ctx, e.id, userId, "released", null, amount);
  audit(ctx, userId, "escrow.released", { escrow: e.id, amount, fee }, ip);
  tell(ctx, e.seller_id, e, "Escrow released", `@${getUserRow(ctx, userId).handle} released ${money(amount, e.currency)} for "${e.title}"${fee ? ` (${money(amount - fee, e.currency)} after the escrow fee)` : ""}. It's in your wallet.`, ["moneybag"]);
  return getEscrow(ctx, userId, e.id);
}

/** The seller refunds the buyer (all or part). Allowed while money is held, including in a dispute. */
export function refundEscrow(ctx: Ctx, userId: string, id: string, amountMinor: number | undefined, ip?: string) {
  const e = ownRow(ctx, userId, id);
  if (roleOf(e, userId) !== "seller") throw unprocessable("escrow_role", "Only the seller can refund. As the buyer, raise a dispute or claim a refund after the delivery date.");
  expectStatus(e, HOLDING, "There's nothing to refund");
  let amount = 0;
  tx(ctx.db, () => {
    const fresh = getRow(ctx, e.id)!;
    if (!HOLDING.includes(fresh.status)) throw unprocessable("escrow_state", "This deal changed a moment ago. Refresh and try again.");
    amount = amountToMove(fresh, amountMinor);
    payBack(ctx, fresh, amount, userId, "refunded by the seller");
    closeIfDone(ctx, e.id);
  });
  logEvent(ctx, e.id, userId, "refunded", null, amount);
  audit(ctx, userId, "escrow.refunded", { escrow: e.id, amount }, ip);
  tell(ctx, e.buyer_id, e, "Escrow refund", `${money(amount, e.currency)} from "${e.title}" is back in your wallet.`, ["moneybag"]);
  return getEscrow(ctx, userId, e.id);
}

/** The seller missed the delivery date and hasn't delivered: the buyer can take the money back. */
export function claimRefund(ctx: Ctx, userId: string, id: string, ip?: string) {
  const e = ownRow(ctx, userId, id);
  if (roleOf(e, userId) !== "buyer") throw unprocessable("escrow_role", "Only the buyer can claim a refund");
  expectStatus(e, ["funded"], e.status === "delivered" ? "The seller marked it delivered: release it, or raise a dispute" : "There's nothing to refund");
  if (!e.deliver_by || Date.parse(e.deliver_by) >= Date.now()) throw unprocessable("escrow_state", "You can claim a refund once the delivery date has passed without delivery");
  let amount = 0;
  tx(ctx.db, () => {
    const fresh = getRow(ctx, e.id)!;
    if (fresh.status !== "funded") throw unprocessable("escrow_state", "This deal changed a moment ago. Refresh and try again.");
    amount = held(fresh);
    payBack(ctx, fresh, amount, userId, "delivery date missed");
    closeIfDone(ctx, e.id);
  });
  logEvent(ctx, e.id, userId, "refunded", "The delivery date passed without delivery.", amount);
  audit(ctx, userId, "escrow.refund_claimed", { escrow: e.id, amount }, ip);
  tell(ctx, e.seller_id, e, "Escrow refunded", `"${e.title}" wasn't delivered by ${e.deliver_by.slice(0, 10)}, so @${getUserRow(ctx, userId).handle} took a refund.`);
  return getEscrow(ctx, userId, e.id);
}

// ---------------------------------------------------------------------------
// Disputes and notes
// ---------------------------------------------------------------------------
export function disputeEscrow(ctx: Ctx, userId: string, id: string, reason: string, ip?: string) {
  const e = ownRow(ctx, userId, id);
  expectStatus(e, ["funded", "delivered"], e.status === "disputed" ? "This deal is already in dispute" : "Only a funded deal can be disputed");
  setStatus(ctx, e, ["funded", "delivered"], "disputed", { disputed_by: userId, dispute_reason: reason.trim(), disputed_at: nowIso(), auto_release_at: null });
  logEvent(ctx, e.id, userId, "disputed", reason.trim());
  audit(ctx, userId, "escrow.disputed", { escrow: e.id }, ip);
  const me = getUserRow(ctx, userId);
  tell(ctx, other(e, userId), e, "Escrow dispute", `@${me.handle} raised a dispute on "${e.title}". The money stays held while Aurex looks into it. Add your side in the deal's notes.`, ["warning"]);
  notifyAdmins(ctx, `Escrow ${e.ref} (${money(held(e), e.currency)}) is in dispute: "${reason.trim().slice(0, 140)}". Admin → Escrow disputes.`);
  return getEscrow(ctx, userId, e.id);
}

export function addNote(ctx: Ctx, userId: string, id: string, text: string) {
  const e = ownRow(ctx, userId, id);
  expectStatus(e, OPEN, "This deal is closed");
  logEvent(ctx, e.id, userId, "note", text.trim());
  tell(ctx, other(e, userId), e, "Escrow note", `@${getUserRow(ctx, userId).handle} on "${e.title}": ${text.trim().slice(0, 140)}`);
  return getEscrow(ctx, userId, e.id);
}

// ---------------------------------------------------------------------------
// Admin
// ---------------------------------------------------------------------------
export function adminListEscrows(ctx: Ctx, status?: string) {
  const rows = status
    ? all<EscrowRow>(ctx.db, "SELECT * FROM escrows WHERE status = ? ORDER BY updated_at DESC LIMIT 200", status)
    : all<EscrowRow>(ctx.db, "SELECT * FROM escrows ORDER BY updated_at DESC LIMIT 200");
  const totals = all<{ currency: string; n: number; held: number }>(
    ctx.db,
    `SELECT currency, COUNT(*) AS n, SUM(funded - released - refunded) AS held FROM escrows WHERE status IN ('funded','delivered','disputed') GROUP BY currency`,
  ).map((t) => ({ currency: t.currency, deals: t.n, held: fromMinor(t.held, t.currency) }));
  return { totals, escrows: rows.map((r) => view(ctx, r, null)) };
}

export function adminGetEscrow(ctx: Ctx, id: string) {
  const e = getRow(ctx, id);
  if (!e) throw notFound("Escrow not found");
  return view(ctx, e, null, true);
}

/** Decides a dispute: how much of what's held goes to the seller, and how much back to the buyer. */
export function resolveDispute(ctx: Ctx, adminId: string, id: string, input: { toSellerMinor: number; toBuyerMinor: number; note: string }, ip?: string) {
  const e = getRow(ctx, id);
  if (!e) throw notFound("Escrow not found");
  if (e.buyer_id === adminId || e.seller_id === adminId) throw unprocessable("own_case", "You're part of this deal: another admin has to decide it");
  expectStatus(e, ["disputed"], "Only a deal in dispute can be decided");
  if (input.toSellerMinor < 0 || input.toBuyerMinor < 0) throw badRequest("Amounts can't be negative");
  if (input.toSellerMinor + input.toBuyerMinor !== held(e)) throw badRequest(`The two amounts must add up to what's held: ${money(held(e), e.currency)}`);
  tx(ctx.db, () => {
    const fresh = getRow(ctx, e.id)!;
    if (fresh.status !== "disputed" || held(fresh) !== held(e)) throw unprocessable("escrow_state", "This deal changed a moment ago. Refresh and try again.");
    if (input.toSellerMinor > 0) payOut(ctx, fresh, input.toSellerMinor, adminId, "dispute decided");
    if (input.toBuyerMinor > 0) payBack(ctx, getRow(ctx, e.id)!, input.toBuyerMinor, adminId, "dispute decided");
    run(ctx.db, "UPDATE escrows SET resolved_by = ?, resolution = ?, updated_at = ? WHERE id = ?", adminId, input.note.trim(), nowIso(), e.id);
    closeIfDone(ctx, e.id);
  });
  const message = `Decided: ${money(input.toSellerMinor, e.currency)} to the seller, ${money(input.toBuyerMinor, e.currency)} to the buyer. ${input.note.trim()}`;
  logEvent(ctx, e.id, adminId, "resolved", message);
  audit(ctx, adminId, "escrow.resolved", { escrow: e.id, toSeller: input.toSellerMinor, toBuyer: input.toBuyerMinor }, ip);
  for (const uid of [e.buyer_id, e.seller_id]) {
    addAlert(ctx, uid, "account", `Aurex decided the dispute on escrow ${e.ref} ("${e.title}"): ${money(input.toSellerMinor, e.currency)} to the seller and ${money(input.toBuyerMinor, e.currency)} to the buyer.`, ip);
  }
  return adminGetEscrow(ctx, e.id);
}

// ---------------------------------------------------------------------------
// Automatic release, account closure
// ---------------------------------------------------------------------------
/** Delivered deals whose checking time ran out without a dispute are released to the seller. */
export function releaseDue(ctx: Ctx, now = Date.now()) {
  let n = 0;
  for (const e of all<EscrowRow>(ctx.db, "SELECT * FROM escrows WHERE status = 'delivered' AND auto_release_at IS NOT NULL AND auto_release_at <= ?", new Date(now).toISOString())) {
    let amount = 0;
    try {
      tx(ctx.db, () => {
        const fresh = getRow(ctx, e.id)!;
        if (fresh.status !== "delivered") return;
        amount = held(fresh);
        if (amount > 0) payOut(ctx, fresh, amount, null, "checking time ended");
        closeIfDone(ctx, e.id);
      });
    } catch (err) {
      console.error(`[escrow] auto-release ${e.ref}: ${(err as Error).message}`);
      continue;
    }
    if (amount <= 0) continue;
    logEvent(ctx, e.id, null, "auto_released", `The buyer's ${e.inspection_days}-day checking time ended without a dispute.`, amount);
    tell(ctx, e.seller_id, e, "Escrow released", `${money(amount, e.currency)} for "${e.title}" was released to you: the buyer's checking time ended.`, ["moneybag"]);
    tell(ctx, e.buyer_id, e, "Escrow released", `Your checking time for "${e.title}" ended, so ${money(amount, e.currency)} was released to the seller.`);
    n++;
  }
  return n;
}

export function startEscrowJob(ctx: Ctx, everyMs = 10 * 60_000) {
  if (!escrowEnabled(ctx) || ctx.config.isTest) return () => undefined;
  const t = setInterval(() => {
    try {
      releaseDue(ctx);
    } catch (err) {
      console.error(`[escrow] ${(err as Error).message}`);
    }
  }, everyMs);
  t.unref();
  return () => clearInterval(t);
}

/** Open deals stop an account being closed. */
export function openEscrowCount(ctx: Ctx, userId: string) {
  return one<{ n: number }>(ctx.db, `SELECT COUNT(*) AS n FROM escrows WHERE (buyer_id = ? OR seller_id = ?) AND status IN (${OPEN.map(() => "?").join(",")})`, userId, userId, ...OPEN)!.n;
}

/** For the customer's data export. */
export function exportEscrows(ctx: Ctx, userId: string) {
  return all<EscrowRow>(ctx.db, "SELECT * FROM escrows WHERE buyer_id = ? OR seller_id = ? ORDER BY created_at", userId, userId).map((e) => {
    const v = view(ctx, e, userId, true);
    return { ...v, actions: undefined };
  });
}

import type { Ctx } from "../context.js";
import { all, nowIso, one, run, tx } from "../db/index.js";
import { badRequest, notFound, unprocessable } from "../lib/errors.js";
import { newId } from "../lib/ids.js";
import { assertCurrency, fromMinor } from "../lib/money.js";
import { businessName, isMerchant } from "./business.js";
import { assertIdentityCurrent } from "./kycRefresh.js";
import { InsufficientFundsError, postJournal, userAccount, walletAccount, walletBalance } from "./ledger.js";
import { monitor } from "./monitoring.js";
import { checkLimits, oneAtATime } from "./payments.js";
import { notify } from "./push.js";
import { underSanctionsReview } from "./sanctions.js";
import { audit, findUserByIdentifier, getUserRow, publicProfile, type UserRow } from "./users.js";

/**
 * The wallet system: wallets beside each customer's main wallet, each holding its money in its own
 * ledger accounts (see walletAccount in ledger.ts), so every move is a balanced, sealed journal.
 *
 *   savings  - one person's money set aside: a name, an optional goal, an optional lock date before
 *              which the money can't be moved out, and optional auto-save from the main wallet.
 *   group    - a chama: members pay in from their own wallets; money goes out only as a payout that
 *              other admins approve (approvals_needed of them, never the person asking).
 *   business - an approved business account's wallets (sales, payroll...) with a team: the owner,
 *              admins who can pay up to a limit, members who can only ask, and viewers.
 *   crypto   - one per customer, holding crypto assets (cryptoWallet.ts).
 *
 * No wallet pays interest or returns: savings wallets keep the customer's money aside, nothing more.
 */
export type WalletKind = "savings" | "group" | "business" | "crypto";
export type Role = "owner" | "admin" | "member" | "viewer";
type MemberStatus = "invited" | "active" | "declined" | "left" | "removed";
type Every = "day" | "week" | "month";

export interface WalletRow {
  id: string;
  kind: WalletKind;
  name: string;
  owner_id: string;
  currency: string;
  color: string;
  goal_amount: number | null;
  goal_date: string | null;
  locked_until: string | null;
  autosave_amount: number | null;
  autosave_every: Every | null;
  autosave_next_at: string | null;
  contribution_amount: number | null;
  contribution_every: "week" | "month" | null;
  approvals_needed: number;
  approval_over: number | null;
  status: "active" | "closed";
  created_at: string;
  updated_at: string;
  closed_at: string | null;
}
interface MemberRow {
  wallet_id: string;
  user_id: string;
  role: Role;
  status: MemberStatus;
  invited_by: string | null;
  created_at: string;
  updated_at: string;
}
interface RequestRow {
  id: string;
  wallet_id: string;
  requested_by: string;
  to_user_id: string;
  currency: string;
  amount: number;
  note: string | null;
  approvals_needed: number;
  status: "pending" | "paid" | "rejected" | "canceled";
  journal_id: string | null;
  created_at: string;
  decided_at: string | null;
}
interface EventRow {
  id: string;
  wallet_id: string;
  actor_id: string | null;
  kind: string;
  message: string | null;
  currency: string | null;
  amount: number | null;
  journal_id: string | null;
  created_at: string;
}

export const COLORS = ["gold", "green", "blue", "purple", "rose", "slate"] as const;
const MAX_MEMBERS = 50;
const MAX_LOCK_DAYS = 5 * 366;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export const walletsEnabled = (ctx: Ctx) => ctx.config.WALLETS_ENABLED;
function assertEnabled(ctx: Ctx) {
  if (!walletsEnabled(ctx)) throw unprocessable("wallets_off", "Wallets are switched off on this server");
}

/** "KES 32,500.00", as the app shows amounts. */
export const money = (minor: number, currency: string) => {
  const [whole, cents] = fromMinor(minor, currency).split(".");
  return `${currency} ${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}${cents === undefined ? "" : `.${cents}`}`;
};
const today = () => new Date().toISOString().slice(0, 10);
const isLocked = (w: Pick<WalletRow, "locked_until">) => Boolean(w.locked_until && w.locked_until > today());

function addPeriod(iso: string, every: Every): string {
  const d = new Date(iso);
  if (every === "day") d.setUTCDate(d.getUTCDate() + 1);
  else if (every === "week") d.setUTCDate(d.getUTCDate() + 7);
  else d.setUTCMonth(d.getUTCMonth() + 1);
  return d.toISOString();
}
/** Start of the current contribution period: Monday 00:00 UTC, or the 1st of the month. */
export function periodStart(every: "week" | "month", now = new Date()): string {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), every === "month" ? 1 : now.getUTCDate()));
  if (every === "week") d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString();
}

// ---------------------------------------------------------------------------
// Loading and access
// ---------------------------------------------------------------------------
export const getWalletRow = (ctx: Ctx, id: string) => one<WalletRow>(ctx.db, "SELECT * FROM wallets WHERE id = ?", id);
const memberRow = (ctx: Ctx, walletId: string, userId: string) =>
  one<MemberRow>(ctx.db, "SELECT * FROM wallet_members WHERE wallet_id = ? AND user_id = ?", walletId, userId);
const activeMembers = (ctx: Ctx, walletId: string) =>
  all<MemberRow>(ctx.db, "SELECT * FROM wallet_members WHERE wallet_id = ? AND status = 'active' ORDER BY created_at", walletId);
const approverIds = (ctx: Ctx, walletId: string) =>
  activeMembers(ctx, walletId)
    .filter((m) => m.role === "owner" || m.role === "admin")
    .map((m) => m.user_id);

/** The wallet and the viewer's membership; anyone who isn't an active member gets "not found". */
function access(ctx: Ctx, userId: string, id: string, opts: { allowClosed?: boolean } = {}) {
  const w = getWalletRow(ctx, id);
  const m = w ? memberRow(ctx, w.id, userId) : undefined;
  if (!w || w.kind === "crypto" || !m || m.status !== "active") throw notFound("Wallet not found");
  if (w.status !== "active" && !opts.allowClosed) throw unprocessable("wallet_closed", "This wallet is closed");
  return { w, m };
}
function requireRole(w: WalletRow, m: MemberRow, roles: Role[], message: string) {
  if (!roles.includes(m.role)) throw unprocessable("wallet_role", message);
}

/** Why this person can't use group or business wallets right now (empty when they can). */
function blockers(ctx: Ctx, u: UserRow, who: "you" | "them", shared: boolean) {
  const out: string[] = [];
  const you = who === "you";
  if (u.status !== "active") out.push(you ? "Your account is frozen." : "Their account can't use wallets right now.");
  if (u.closed_at) out.push(you ? "Your account is closed." : "Their account is closed.");
  if (shared && u.kyc_level < ctx.config.walletsMinKycLevel) {
    out.push(you ? `Verify your identity to level ${ctx.config.walletsMinKycLevel} first (Account → Verification).` : "They need to verify their identity first.");
  }
  if (underSanctionsReview(ctx, u.id)) out.push(you ? "Your account is being reviewed." : "Their account can't use wallets right now.");
  if (you && shared) {
    try {
      assertIdentityCurrent(ctx, u.id);
    } catch (e) {
      out.push((e as Error).message);
    }
  }
  return out;
}
export function assertCanUse(ctx: Ctx, u: UserRow, who: "you" | "them", shared: boolean) {
  const reasons = blockers(ctx, u, who, shared);
  if (reasons.length) throw unprocessable("wallet_not_allowed", reasons.join(" "));
}

export function logEvent(
  ctx: Ctx,
  walletId: string,
  actorId: string | null,
  kind: string,
  extra: { message?: string | null; currency?: string | null; amount?: number | null; journalId?: string | null } = {},
) {
  run(
    ctx.db,
    "INSERT INTO wallet_events (id, wallet_id, actor_id, kind, message, currency, amount, journal_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
    newId("wev"), walletId, actorId, kind, extra.message ?? null, extra.currency ?? null, extra.amount ?? null, extra.journalId ?? null, nowIso(),
  );
}
function tell(ctx: Ctx, userIds: string[], w: WalletRow, title: string, message: string, tags: string[] = ["moneybag"]) {
  for (const id of new Set(userIds)) void notify(ctx, id, { category: "payments", title, message, path: `/app/wallet/${w.id}`, tags });
}
const handleOf = (ctx: Ctx, userId: string) => `@${getUserRow(ctx, userId).handle}`;

// ---------------------------------------------------------------------------
// Views
// ---------------------------------------------------------------------------
function actionsFor(w: WalletRow, m: MemberRow) {
  const open = w.status === "active";
  const owner = m.role === "owner";
  const admin = owner || m.role === "admin";
  const k = w.kind;
  return {
    addMoney: open && (k === "savings" || (k === "business" && owner)),
    moveOut: open && (k === "savings" || (k === "business" && owner)) && !isLocked(w),
    contribute: open && k === "group" && m.role !== "viewer",
    pay: open && (k === "group" ? m.role !== "viewer" : k === "business" && m.role !== "viewer"),
    approve: open && (k === "group" || k === "business") && admin,
    invite: open && (k === "group" ? admin : k === "business" && owner),
    manageMembers: open && (k === "group" ? admin : k === "business" && owner),
    changeRoles: open && (k === "group" || k === "business") && owner,
    editSettings: open && (k === "savings" || admin),
    changeApprovals: open && (k === "group" || k === "business") && owner,
    leave: open && (k === "group" || k === "business") && !owner,
    close: open && owner,
  };
}

function requestView(ctx: Ctx, r: RequestRow, viewerId: string, viewerRole: Role | null) {
  const decisions = all<{ user_id: string; decision: "approve" | "reject"; created_at: string }>(
    ctx.db,
    "SELECT user_id, decision, created_at FROM wallet_approvals WHERE request_id = ? ORDER BY created_at",
    r.id,
  );
  const decided = decisions.some((d) => d.user_id === viewerId);
  return {
    id: r.id,
    by: publicProfile(getUserRow(ctx, r.requested_by)),
    to: publicProfile(getUserRow(ctx, r.to_user_id)),
    currency: r.currency,
    amount: fromMinor(r.amount, r.currency),
    amountMinor: r.amount,
    note: r.note,
    status: r.status,
    approvalsNeeded: r.approvals_needed,
    approvals: decisions.filter((d) => d.decision === "approve").length,
    decisions: decisions.map((d) => ({ user: publicProfile(getUserRow(ctx, d.user_id)), decision: d.decision, at: d.created_at })),
    canDecide: r.status === "pending" && (viewerRole === "owner" || viewerRole === "admin") && r.requested_by !== viewerId && !decided,
    canCancel: r.status === "pending" && (r.requested_by === viewerId || viewerRole === "owner"),
    createdAt: r.created_at,
    decidedAt: r.decided_at,
  };
}

function contributionView(ctx: Ctx, w: WalletRow) {
  if (w.kind !== "group" || !w.contribution_amount || !w.contribution_every) return null;
  const start = periodStart(w.contribution_every);
  const paid = new Map(
    all<{ actor_id: string; total: number }>(
      ctx.db,
      "SELECT actor_id, SUM(amount) AS total FROM wallet_events WHERE wallet_id = ? AND kind = 'contribution' AND created_at >= ? GROUP BY actor_id",
      w.id,
      start,
    ).map((r) => [r.actor_id, r.total]),
  );
  const members = activeMembers(ctx, w.id).filter((m) => m.role !== "viewer");
  return {
    amount: fromMinor(w.contribution_amount, w.currency),
    every: w.contribution_every,
    periodStart: start.slice(0, 10),
    paidUp: members.filter((m) => (paid.get(m.user_id) ?? 0) >= w.contribution_amount!).length,
    members: members.length,
    byMember: new Map(members.map((m) => [m.user_id, paid.get(m.user_id) ?? 0])),
  };
}

export function walletView(ctx: Ctx, w: WalletRow, viewerId: string, full = false) {
  const m = memberRow(ctx, w.id, viewerId);
  const role = m?.status === "active" ? m.role : null;
  const balance = walletBalance(ctx, w.id, w.currency);
  const members = activeMembers(ctx, w.id);
  const pending = all<RequestRow>(ctx.db, "SELECT * FROM wallet_requests WHERE wallet_id = ? AND status = 'pending' ORDER BY created_at", w.id);
  const contribution = contributionView(ctx, w);
  const base = {
    id: w.id,
    kind: w.kind,
    name: w.name,
    color: w.color,
    currency: w.currency,
    balance: fromMinor(balance, w.currency),
    balanceMinor: balance,
    status: w.status,
    role,
    owner: publicProfile(getUserRow(ctx, w.owner_id)),
    businessName: w.kind === "business" ? businessName(ctx, w.owner_id) : null,
    goal: w.goal_amount
      ? { amount: fromMinor(w.goal_amount, w.currency), amountMinor: w.goal_amount, date: w.goal_date, progress: Math.min(1, balance / w.goal_amount), reached: balance >= w.goal_amount }
      : null,
    lockedUntil: w.locked_until,
    locked: isLocked(w),
    autosave: w.autosave_amount && w.autosave_every ? { amount: fromMinor(w.autosave_amount, w.currency), every: w.autosave_every, nextAt: w.autosave_next_at } : null,
    contribution: contribution ? { amount: contribution.amount, every: contribution.every, periodStart: contribution.periodStart, paidUp: contribution.paidUp, members: contribution.members } : null,
    approvalsNeeded: w.kind === "group" ? w.approvals_needed : w.kind === "business" ? 1 : 0,
    approvalOver: w.kind === "business" && w.approval_over !== null ? fromMinor(w.approval_over, w.currency) : null,
    memberCount: members.length,
    pendingRequests: pending.length,
    waitingForYou: role === "owner" || role === "admin"
      ? pending.filter((r) => r.requested_by !== viewerId && !one(ctx.db, "SELECT 1 FROM wallet_approvals WHERE request_id = ? AND user_id = ?", r.id, viewerId)).length
      : 0,
    createdAt: w.created_at,
    closedAt: w.closed_at,
  };
  if (!full) return base;
  const invited = all<MemberRow>(ctx.db, "SELECT * FROM wallet_members WHERE wallet_id = ? AND status = 'invited' ORDER BY created_at", w.id);
  const requests = all<RequestRow>(ctx.db, "SELECT * FROM wallet_requests WHERE wallet_id = ? ORDER BY CASE status WHEN 'pending' THEN 0 ELSE 1 END, created_at DESC LIMIT 50", w.id);
  const events = all<EventRow>(ctx.db, "SELECT * FROM wallet_events WHERE wallet_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 100", w.id);
  return {
    ...base,
    actions: m && role ? actionsFor(w, m) : null,
    members: [...members, ...invited].map((x) => ({
      user: publicProfile(getUserRow(ctx, x.user_id)),
      role: x.role,
      status: x.status,
      since: x.updated_at,
      paidThisPeriod: contribution ? fromMinor(contribution.byMember.get(x.user_id) ?? 0, w.currency) : null,
    })),
    requests: requests.map((r) => requestView(ctx, r, viewerId, role)),
    events: events.map((e) => ({
      id: e.id,
      kind: e.kind,
      actor: e.actor_id ? publicProfile(getUserRow(ctx, e.actor_id)) : null,
      message: e.message,
      currency: e.currency,
      amount: e.amount !== null && e.currency ? fromMinor(e.amount, e.currency) : null,
      createdAt: e.created_at,
    })),
  };
}

export function listWallets(ctx: Ctx, userId: string) {
  const rows = all<WalletRow>(
    ctx.db,
    `SELECT w.* FROM wallets w JOIN wallet_members m ON m.wallet_id = w.id
     WHERE m.user_id = ? AND m.status = 'active' AND w.status = 'active' AND w.kind <> 'crypto'
     ORDER BY CASE w.kind WHEN 'savings' THEN 0 WHEN 'group' THEN 1 ELSE 2 END, w.created_at`,
    userId,
  );
  const invites = all<WalletRow & { invited_by: string | null; role: Role }>(
    ctx.db,
    `SELECT w.*, m.invited_by, m.role FROM wallets w JOIN wallet_members m ON m.wallet_id = w.id
     WHERE m.user_id = ? AND m.status = 'invited' AND w.status = 'active' ORDER BY m.created_at DESC`,
    userId,
  );
  const wallets = rows.map((w) => walletView(ctx, w, userId));
  return {
    enabled: walletsEnabled(ctx),
    minKycLevel: ctx.config.walletsMinKycLevel,
    canCreateBusiness: isMerchant(ctx, userId),
    wallets,
    invitations: invites.map((w) => ({
      walletId: w.id,
      kind: w.kind,
      name: w.name,
      currency: w.currency,
      role: w.role,
      businessName: w.kind === "business" ? businessName(ctx, w.owner_id) : null,
      invitedBy: w.invited_by ? publicProfile(getUserRow(ctx, w.invited_by)) : null,
      members: activeMembers(ctx, w.id).length,
    })),
    approvalsWaiting: wallets.reduce((n, w) => n + w.waitingForYou, 0),
  };
}

export function getWallet(ctx: Ctx, userId: string, id: string) {
  const { w } = access(ctx, userId, id, { allowClosed: true });
  return walletView(ctx, w, userId, true);
}

// ---------------------------------------------------------------------------
// Creating and changing wallets
// ---------------------------------------------------------------------------
export interface WalletSettings {
  name?: string;
  color?: string;
  goalAmountMinor?: number | null;
  goalDate?: string | null;
  lockedUntil?: string | null;
  autosave?: { amountMinor: number; every: Every } | null;
  contribution?: { amountMinor: number; every: "week" | "month" } | null;
  approvalsNeeded?: number;
  approvalOverMinor?: number | null;
}
export interface NewWallet extends WalletSettings {
  kind: "savings" | "group" | "business";
  name: string;
  currency: string;
}

function checkName(name: string) {
  const n = name.trim().replace(/\s+/g, " ");
  if (n.length < 1 || n.length > 40) throw badRequest("Give the wallet a name of up to 40 characters");
  return n;
}
function checkDate(d: string, label: string) {
  if (!DATE_RE.test(d) || Number.isNaN(Date.parse(`${d}T00:00:00Z`))) throw badRequest(`Use a ${label} like 2027-06-30`);
  return d;
}
function checkLock(d: string) {
  checkDate(d, "lock date");
  if (d <= today()) throw badRequest("Pick a lock date after today");
  if (Date.parse(`${d}T00:00:00Z`) - Date.now() > MAX_LOCK_DAYS * 86_400_000) throw badRequest("Lock a wallet for at most 5 years");
  return d;
}

export function createWallet(ctx: Ctx, userId: string, input: NewWallet, ip?: string) {
  assertEnabled(ctx);
  const user = getUserRow(ctx, userId);
  const shared = input.kind !== "savings";
  assertCanUse(ctx, user, "you", shared);
  const currency = assertCurrency(input.currency).code;
  const name = checkName(input.name);
  if (input.kind === "business" && !isMerchant(ctx, userId)) {
    throw unprocessable("not_business", "Business wallets are for approved business accounts. Apply under Account → Business account.");
  }
  const open = one<{ n: number }>(ctx.db, "SELECT COUNT(*) AS n FROM wallets WHERE owner_id = ? AND status = 'active' AND kind <> 'crypto'", userId)!.n;
  if (open >= ctx.config.WALLETS_MAX_PER_USER) throw unprocessable("too_many_wallets", `You can have up to ${ctx.config.WALLETS_MAX_PER_USER} wallets open. Close one first.`);
  const s = settingsFor(input.kind, input, currency);
  const id = newId("wal");
  const now = nowIso();
  tx(ctx.db, () => {
    run(
      ctx.db,
      `INSERT INTO wallets (id, kind, name, owner_id, currency, color, goal_amount, goal_date, locked_until, autosave_amount, autosave_every, autosave_next_at,
                            contribution_amount, contribution_every, approvals_needed, approval_over, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)`,
      id, input.kind, name, userId, currency, s.color ?? "gold", s.goal_amount ?? null, s.goal_date ?? null, s.locked_until ?? null,
      s.autosave_amount ?? null, s.autosave_every ?? null, s.autosave_every ? addPeriod(now, s.autosave_every) : null,
      s.contribution_amount ?? null, s.contribution_every ?? null, s.approvals_needed ?? (input.kind === "group" ? 1 : 0), s.approval_over ?? null, now, now,
    );
    run(ctx.db, "INSERT INTO wallet_members (wallet_id, user_id, role, status, invited_by, created_at, updated_at) VALUES (?, ?, 'owner', 'active', NULL, ?, ?)", id, userId, now, now);
    walletAccount(ctx, id, currency);
    logEvent(ctx, id, userId, "created", { message: `${name} created` });
  });
  audit(ctx, userId, "wallet.created", { wallet: id, kind: input.kind, currency }, ip);
  return getWallet(ctx, userId, id);
}

/** Turns requested settings into column values, checking each against the wallet's kind. */
function settingsFor(kind: WalletKind, s: WalletSettings, currency: string, current?: WalletRow) {
  const out: Partial<WalletRow> = {};
  if (s.color !== undefined) {
    if (!(COLORS as readonly string[]).includes(s.color)) throw badRequest(`Pick a colour: ${COLORS.join(", ")}`);
    out.color = s.color;
  }
  if (s.goalAmountMinor !== undefined || s.goalDate !== undefined) {
    if (kind !== "savings" && kind !== "group") throw badRequest("Only savings and group wallets have goals");
    if (s.goalAmountMinor !== undefined) {
      if (s.goalAmountMinor !== null && s.goalAmountMinor <= 0) throw badRequest("A goal must be more than zero");
      out.goal_amount = s.goalAmountMinor;
      if (s.goalAmountMinor === null) out.goal_date = null;
    }
    if (s.goalDate !== undefined) out.goal_date = s.goalDate === null ? null : checkDate(s.goalDate, "goal date");
  }
  if (s.lockedUntil !== undefined) {
    if (kind !== "savings") throw badRequest("Only savings wallets can be locked");
    if (s.lockedUntil === null) {
      if (current && isLocked(current)) throw unprocessable("wallet_locked", `This wallet is locked until ${current.locked_until}. A lock can't be removed early.`);
      out.locked_until = null;
    } else {
      const d = checkLock(s.lockedUntil);
      if (current && isLocked(current) && d < current.locked_until!) {
        throw unprocessable("wallet_locked", `This wallet is locked until ${current.locked_until}. You can extend a lock, not shorten it.`);
      }
      out.locked_until = d;
    }
  }
  if (s.autosave !== undefined) {
    if (kind !== "savings") throw badRequest("Only savings wallets can auto-save");
    if (s.autosave === null) {
      out.autosave_amount = null;
      out.autosave_every = null;
      out.autosave_next_at = null;
    } else {
      if (s.autosave.amountMinor <= 0) throw badRequest("Auto-save an amount more than zero");
      out.autosave_amount = s.autosave.amountMinor;
      out.autosave_every = s.autosave.every;
      if (current) out.autosave_next_at = addPeriod(nowIso(), s.autosave.every);
    }
  }
  if (s.contribution !== undefined) {
    if (kind !== "group") throw badRequest("Only group wallets have a contribution plan");
    out.contribution_amount = s.contribution?.amountMinor ?? null;
    out.contribution_every = s.contribution?.every ?? null;
    if (s.contribution && s.contribution.amountMinor <= 0) throw badRequest("Contributions must be more than zero");
  }
  if (s.approvalsNeeded !== undefined) {
    if (kind !== "group") throw badRequest("Only group wallets choose how many approvals a payout needs");
    if (!Number.isInteger(s.approvalsNeeded) || s.approvalsNeeded < 1 || s.approvalsNeeded > 10) {
      throw badRequest("A group payout needs between 1 and 10 approvals, so no one person can move the group's money");
    }
    out.approvals_needed = s.approvalsNeeded;
  }
  if (s.approvalOverMinor !== undefined) {
    if (kind !== "business") throw badRequest("Only business wallets have an approval limit");
    if (s.approvalOverMinor !== null && s.approvalOverMinor < 0) throw badRequest("The approval limit can't be negative");
    out.approval_over = s.approvalOverMinor;
  }
  void currency;
  return out;
}

export function updateWallet(ctx: Ctx, userId: string, id: string, input: WalletSettings, ip?: string) {
  const { w, m } = access(ctx, userId, id);
  const a = actionsFor(w, m);
  if (!a.editSettings) throw unprocessable("wallet_role", "Only the wallet's owner or an admin can change it");
  if ((input.approvalsNeeded !== undefined || input.approvalOverMinor !== undefined) && !a.changeApprovals) {
    throw unprocessable("wallet_role", "Only the owner can change how payouts are approved");
  }
  const changes: Partial<WalletRow> = settingsFor(w.kind, input, w.currency, w);
  if (input.name !== undefined) changes.name = checkName(input.name);
  const keys = Object.keys(changes) as (keyof WalletRow)[];
  if (!keys.length) return getWallet(ctx, userId, id);
  run(
    ctx.db,
    `UPDATE wallets SET ${keys.map((k) => `${k} = ?`).join(", ")}, updated_at = ? WHERE id = ? AND status = 'active'`,
    ...keys.map((k) => changes[k] as string | number | null), nowIso(), w.id,
  );
  const said: string[] = [];
  if (changes.name) said.push(`renamed to "${changes.name}"`);
  if ("goal_amount" in changes) said.push(changes.goal_amount ? `goal set to ${money(changes.goal_amount, w.currency)}` : "goal removed");
  if (changes.locked_until) said.push(`locked until ${changes.locked_until}`);
  if ("autosave_amount" in changes) said.push(changes.autosave_amount ? `auto-save ${money(changes.autosave_amount, w.currency)} every ${changes.autosave_every}` : "auto-save stopped");
  if ("contribution_amount" in changes) said.push(changes.contribution_amount ? `contribution set to ${money(changes.contribution_amount, w.currency)} a ${changes.contribution_every}` : "contribution plan removed");
  if (changes.approvals_needed !== undefined) said.push(`payouts now need ${changes.approvals_needed} approval${changes.approvals_needed === 1 ? "" : "s"}`);
  if ("approval_over" in changes) said.push(changes.approval_over === null ? "approval limit removed" : `payments over ${money(changes.approval_over!, w.currency)} need approval`);
  if (said.length) logEvent(ctx, w.id, userId, "settings", { message: said.join("; ") });
  audit(ctx, userId, "wallet.updated", { wallet: w.id, fields: keys }, ip);
  // Everyone in a shared wallet hears when the rules for moving money change.
  if (changes.approvals_needed !== undefined || "approval_over" in changes || "contribution_amount" in changes) {
    tell(ctx, activeMembers(ctx, w.id).map((x) => x.user_id).filter((u) => u !== userId), w, `${w.name}: rules changed`, `${handleOf(ctx, userId)} changed the wallet: ${said.join("; ")}.`, ["gear"]);
  }
  return getWallet(ctx, userId, id);
}

// ---------------------------------------------------------------------------
// Money in and out
// ---------------------------------------------------------------------------
function noMoney(currency: string, where: string, need: number) {
  return unprocessable("insufficient_funds", `There isn't ${money(need, currency)} in ${where}`);
}

function afterMoneyIn(ctx: Ctx, w: WalletRow, before: number) {
  if (!w.goal_amount) return;
  const after = walletBalance(ctx, w.id, w.currency);
  if (before < w.goal_amount && after >= w.goal_amount) {
    logEvent(ctx, w.id, null, "goal_reached", { message: `Goal of ${money(w.goal_amount, w.currency)} reached`, currency: w.currency, amount: w.goal_amount });
    if (w.autosave_amount) {
      run(ctx.db, "UPDATE wallets SET autosave_amount = NULL, autosave_every = NULL, autosave_next_at = NULL, updated_at = ? WHERE id = ?", nowIso(), w.id);
      logEvent(ctx, w.id, null, "settings", { message: "Auto-save stopped: the goal is reached" });
    }
    tell(ctx, activeMembers(ctx, w.id).map((x) => x.user_id), w, "Goal reached 🎉", `${w.name} has reached its goal of ${money(w.goal_amount, w.currency)}.`, ["tada"]);
  }
}

/** Moves money from the owner's main wallet into a savings or business wallet. */
export async function addMoney(ctx: Ctx, userId: string, id: string, amountMinor: number, ip?: string) {
  const { w, m } = access(ctx, userId, id);
  if (!actionsFor(w, m).addMoney) throw unprocessable("wallet_role", w.kind === "group" ? "Contribute to a group wallet instead" : "Only the owner can add money to this wallet");
  if (amountMinor <= 0) throw badRequest("Amount must be greater than zero");
  assertCanUse(ctx, getUserRow(ctx, userId), "you", false);
  const before = walletBalance(ctx, w.id, w.currency);
  await oneAtATime(userId, async () => {
    try {
      tx(ctx.db, () => {
        const j = postJournal(ctx, {
          kind: "wallet_move",
          initiatorId: userId,
          memo: `To ${w.name}`,
          metadata: { walletId: w.id, direction: "in" },
          postings: [
            { accountId: userAccount(ctx, userId, w.currency).id, amount: -amountMinor, currency: w.currency },
            { accountId: walletAccount(ctx, w.id, w.currency).id, amount: amountMinor, currency: w.currency },
          ],
        });
        logEvent(ctx, w.id, userId, "added", { currency: w.currency, amount: amountMinor, journalId: j.id });
      });
    } catch (err) {
      if (err instanceof InsufficientFundsError) throw noMoney(w.currency, `your main ${w.currency} wallet`, amountMinor);
      throw err;
    }
  });
  afterMoneyIn(ctx, w, before);
  audit(ctx, userId, "wallet.added", { wallet: w.id, amount: amountMinor, currency: w.currency }, ip);
  return getWallet(ctx, userId, id);
}

/** Moves money from a savings or business wallet back to the owner's main wallet (all of it when no amount). */
export async function moveOut(ctx: Ctx, userId: string, id: string, amountMinor: number | undefined, ip?: string) {
  const { w, m } = access(ctx, userId, id);
  if (w.kind === "savings" && isLocked(w)) throw unprocessable("wallet_locked", `This wallet is locked until ${w.locked_until}`);
  if (!actionsFor(w, m).moveOut) throw unprocessable("wallet_role", w.kind === "group" ? "Money leaves a group wallet only as an approved payout" : "Only the owner can move money out of this wallet");
  assertCanUse(ctx, getUserRow(ctx, userId), "you", false);
  const amount = amountMinor ?? walletBalance(ctx, w.id, w.currency);
  if (amount <= 0) throw badRequest(amountMinor === undefined ? "This wallet is empty" : "Amount must be greater than zero");
  await oneAtATime(userId, async () => {
    try {
      tx(ctx.db, () => {
        const j = postJournal(ctx, {
          kind: "wallet_move",
          initiatorId: userId,
          memo: `From ${w.name}`,
          metadata: { walletId: w.id, direction: "out" },
          postings: [
            { accountId: walletAccount(ctx, w.id, w.currency).id, amount: -amount, currency: w.currency },
            { accountId: userAccount(ctx, userId, w.currency).id, amount, currency: w.currency },
          ],
        });
        logEvent(ctx, w.id, userId, "moved_out", { currency: w.currency, amount, journalId: j.id });
      });
    } catch (err) {
      if (err instanceof InsufficientFundsError) throw noMoney(w.currency, w.name, amount);
      throw err;
    }
  });
  audit(ctx, userId, "wallet.moved_out", { wallet: w.id, amount, currency: w.currency }, ip);
  return getWallet(ctx, userId, id);
}

/** A group member pays into the group wallet from their main wallet. */
export async function contribute(ctx: Ctx, userId: string, id: string, amountMinor: number, ip?: string) {
  const { w, m } = access(ctx, userId, id);
  if (!actionsFor(w, m).contribute) throw unprocessable("wallet_role", w.kind === "group" ? "Viewers can't contribute" : "Only group wallets take contributions");
  if (amountMinor <= 0) throw badRequest("Amount must be greater than zero");
  assertCanUse(ctx, getUserRow(ctx, userId), "you", true);
  const before = walletBalance(ctx, w.id, w.currency);
  let journalId = "";
  await oneAtATime(userId, async () => {
    // Money leaving to a pot shared with other people counts toward the payment limits.
    await checkLimits(ctx, userId, w.currency, amountMinor);
    try {
      tx(ctx.db, () => {
        const j = postJournal(ctx, {
          kind: "wallet_contribution",
          initiatorId: userId,
          memo: `Contribution to ${w.name}`,
          metadata: { walletId: w.id, ownerId: w.owner_id },
          postings: [
            { accountId: userAccount(ctx, userId, w.currency).id, amount: -amountMinor, currency: w.currency },
            { accountId: walletAccount(ctx, w.id, w.currency).id, amount: amountMinor, currency: w.currency },
          ],
        });
        journalId = j.id;
        logEvent(ctx, w.id, userId, "contribution", { currency: w.currency, amount: amountMinor, journalId: j.id });
      });
    } catch (err) {
      if (err instanceof InsufficientFundsError) throw noMoney(w.currency, `your main ${w.currency} wallet`, amountMinor);
      throw err;
    }
  });
  afterMoneyIn(ctx, w, before);
  audit(ctx, userId, "wallet.contributed", { wallet: w.id, amount: amountMinor, currency: w.currency }, ip);
  await monitor(ctx, { kind: "transfer", userId, recipientId: w.owner_id, ref: journalId, currency: w.currency, amountMinor });
  tell(ctx, approverIds(ctx, w.id).filter((u) => u !== userId), w, `${w.name}: contribution`, `${handleOf(ctx, userId)} paid ${money(amountMinor, w.currency)} into ${w.name}.`);
  return getWallet(ctx, userId, id);
}

/** Pays from a group or business wallet to someone's main wallet. Runs inside a transaction. */
function postPayout(ctx: Ctx, w: WalletRow, toUserId: string, amount: number, actorId: string, note: string | null, requestId: string | null) {
  const j = postJournal(ctx, {
    kind: "wallet_payout",
    initiatorId: actorId,
    memo: note ? `${w.name}: ${note}` : `From ${w.name}`,
    metadata: { walletId: w.id, walletKind: w.kind, ownerId: w.owner_id, to: toUserId, requestId },
    postings: [
      { accountId: walletAccount(ctx, w.id, w.currency).id, amount: -amount, currency: w.currency },
      { accountId: userAccount(ctx, toUserId, w.currency).id, amount, currency: w.currency },
    ],
  });
  logEvent(ctx, w.id, actorId, "paid", { message: `To @${getUserRow(ctx, toUserId).handle}${note ? `: ${note}` : ""}`, currency: w.currency, amount, journalId: j.id });
  return j;
}

async function afterPayout(ctx: Ctx, w: WalletRow, toUserId: string, amount: number, journalId: string) {
  await monitor(ctx, { kind: "transfer", userId: w.owner_id, recipientId: toUserId, ref: journalId, currency: w.currency, amountMinor: amount });
  const from = w.kind === "business" ? (businessName(ctx, w.owner_id) ?? w.name) : w.name;
  void notify(ctx, toUserId, { category: "payments", title: "Money received", message: `${from} paid you ${money(amount, w.currency)}.`, path: "/app/wallet", tags: ["moneybag"] });
}

/** Business payments count toward the business's own payment limits. */
async function limitsForPayout(ctx: Ctx, w: WalletRow, amount: number) {
  if (w.kind === "business") await checkLimits(ctx, w.owner_id, w.currency, amount);
}

/**
 * Pays someone from a group or business wallet. Group payouts always wait for approvals. A business
 * owner or admin pays straight away up to the approval limit; members, payments over the limit and
 * admins paying themselves wait for one approval from another owner or admin.
 */
export async function pay(ctx: Ctx, userId: string, id: string, input: { to: string; amountMinor: number; note?: string }, ip?: string) {
  const { w, m } = access(ctx, userId, id);
  if (!actionsFor(w, m).pay) throw unprocessable("wallet_role", w.kind === "savings" ? "Move the money to your main wallet, then send it" : "Viewers can't make payments");
  if (input.amountMinor <= 0) throw badRequest("Amount must be greater than zero");
  const actor = getUserRow(ctx, userId);
  assertCanUse(ctx, actor, "you", true);
  const to = findUserByIdentifier(ctx, input.to);
  if (!to) throw notFound("No one found with that handle, email or account number");
  assertCanUse(ctx, to, "them", false);
  const note = input.note?.trim().slice(0, 140) || null;
  const balance = walletBalance(ctx, w.id, w.currency);
  if (input.amountMinor > balance) throw noMoney(w.currency, w.name, input.amountMinor);

  const needed = w.kind === "group" ? w.approvals_needed : 1;
  const immediate =
    w.kind === "business" &&
    (m.role === "owner" || m.role === "admin") &&
    (w.approval_over === null || input.amountMinor <= w.approval_over) &&
    (to.id !== userId || m.role === "owner");
  if (immediate) {
    let journalId = "";
    await oneAtATime(w.owner_id, async () => {
      await limitsForPayout(ctx, w, input.amountMinor);
      try {
        journalId = tx(ctx.db, () => postPayout(ctx, w, to.id, input.amountMinor, userId, note, null)).id;
      } catch (err) {
        if (err instanceof InsufficientFundsError) throw noMoney(w.currency, w.name, input.amountMinor);
        throw err;
      }
    });
    audit(ctx, userId, "wallet.paid", { wallet: w.id, to: to.id, amount: input.amountMinor, currency: w.currency }, ip);
    await afterPayout(ctx, w, to.id, input.amountMinor, journalId);
    return { paid: true, wallet: getWallet(ctx, userId, id) };
  }

  const available = approverIds(ctx, w.id).filter((u) => u !== userId);
  if (available.length < needed) {
    throw unprocessable(
      "not_enough_approvers",
      `Payouts from ${w.name} need ${needed} approval${needed === 1 ? "" : "s"} from ${w.kind === "group" ? "admins" : "the owner or an admin"} other than you, and there ${available.length === 1 ? "is" : "are"} only ${available.length}. ${w.kind === "group" ? "Make another member an admin first." : "Add an admin to the team first."}`,
    );
  }
  const rid = newId("wreq");
  tx(ctx.db, () => {
    run(
      ctx.db,
      "INSERT INTO wallet_requests (id, wallet_id, requested_by, to_user_id, currency, amount, note, approvals_needed, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)",
      rid, w.id, userId, to.id, w.currency, input.amountMinor, note, needed, nowIso(),
    );
    logEvent(ctx, w.id, userId, "payout_requested", { message: `To @${to.handle}${note ? `: ${note}` : ""}`, currency: w.currency, amount: input.amountMinor });
  });
  audit(ctx, userId, "wallet.payout_requested", { wallet: w.id, request: rid, to: to.id, amount: input.amountMinor, currency: w.currency }, ip);
  tell(ctx, available, w, `${w.name}: approval needed`, `${handleOf(ctx, userId)} asked to pay ${money(input.amountMinor, w.currency)} to @${to.handle}. Approve or reject it in Aurex.`, ["raised_hand"]);
  return { paid: false, requestId: rid, wallet: getWallet(ctx, userId, id) };
}

function pendingRequest(ctx: Ctx, w: WalletRow, requestId: string) {
  const r = one<RequestRow>(ctx.db, "SELECT * FROM wallet_requests WHERE id = ? AND wallet_id = ?", requestId, w.id);
  if (!r) throw notFound("Payout request not found");
  if (r.status !== "pending") throw unprocessable("request_closed", `This payout was already ${r.status}`);
  return r;
}

/** An owner or admin (never the person who asked) approves or rejects a payout. The last approval pays it. */
export async function decide(ctx: Ctx, userId: string, id: string, requestId: string, decision: "approve" | "reject", ip?: string) {
  const { w, m } = access(ctx, userId, id);
  if (!actionsFor(w, m).approve) throw unprocessable("wallet_role", "Only the owner or an admin can approve payouts");
  const r = pendingRequest(ctx, w, requestId);
  if (r.requested_by === userId) throw unprocessable("own_request", "Someone other than the person who asked has to approve a payout");
  if (one(ctx.db, "SELECT 1 FROM wallet_approvals WHERE request_id = ? AND user_id = ?", r.id, userId)) throw unprocessable("already_decided", "You've already decided on this payout");
  assertCanUse(ctx, getUserRow(ctx, userId), "you", true);

  if (decision === "reject") {
    tx(ctx.db, () => {
      run(ctx.db, "INSERT INTO wallet_approvals (request_id, user_id, decision, created_at) VALUES (?, ?, 'reject', ?)", r.id, userId, nowIso());
      const res = run(ctx.db, "UPDATE wallet_requests SET status = 'rejected', decided_at = ? WHERE id = ? AND status = 'pending'", nowIso(), r.id);
      if (res.changes === 0) throw unprocessable("request_closed", "This payout changed a moment ago. Refresh and try again.");
      logEvent(ctx, w.id, userId, "payout_rejected", { message: `To @${getUserRow(ctx, r.to_user_id).handle}`, currency: r.currency, amount: r.amount });
    });
    audit(ctx, userId, "wallet.payout_rejected", { wallet: w.id, request: r.id }, ip);
    tell(ctx, [r.requested_by], w, `${w.name}: payout rejected`, `${handleOf(ctx, userId)} rejected the payout of ${money(r.amount, r.currency)} to @${getUserRow(ctx, r.to_user_id).handle}.`, ["no_entry"]);
    return getWallet(ctx, userId, id);
  }

  const to = getUserRow(ctx, r.to_user_id);
  let paidJournal: string | null = null;
  await oneAtATime(w.owner_id, async () => {
    const approvalsSoFar = one<{ n: number }>(ctx.db, "SELECT COUNT(*) AS n FROM wallet_approvals WHERE request_id = ? AND decision = 'approve'", r.id)!.n;
    const completes = approvalsSoFar + 1 >= r.approvals_needed;
    if (completes) {
      assertCanUse(ctx, to, "them", false);
      await limitsForPayout(ctx, w, r.amount);
    }
    try {
      tx(ctx.db, () => {
        run(ctx.db, "INSERT INTO wallet_approvals (request_id, user_id, decision, created_at) VALUES (?, ?, 'approve', ?)", r.id, userId, nowIso());
        if (!completes) {
          logEvent(ctx, w.id, userId, "payout_approved", { message: `To @${to.handle} (${approvalsSoFar + 1} of ${r.approvals_needed})`, currency: r.currency, amount: r.amount });
          return;
        }
        const j = postPayout(ctx, w, to.id, r.amount, userId, r.note, r.id);
        const res = run(ctx.db, "UPDATE wallet_requests SET status = 'paid', journal_id = ?, decided_at = ? WHERE id = ? AND status = 'pending'", j.id, nowIso(), r.id);
        if (res.changes === 0) throw unprocessable("request_closed", "This payout changed a moment ago. Refresh and try again.");
        paidJournal = j.id;
      });
    } catch (err) {
      if (err instanceof InsufficientFundsError) {
        throw unprocessable("insufficient_funds", `${w.name} has ${money(walletBalance(ctx, w.id, w.currency), w.currency)}, not enough for this payout of ${money(r.amount, r.currency)}. It stays waiting until there's enough.`);
      }
      throw err;
    }
  });
  audit(ctx, userId, "wallet.payout_approved", { wallet: w.id, request: r.id, paid: Boolean(paidJournal) }, ip);
  if (paidJournal) {
    await afterPayout(ctx, w, to.id, r.amount, paidJournal);
    tell(ctx, [r.requested_by], w, `${w.name}: payout made`, `The payout of ${money(r.amount, r.currency)} to @${to.handle} was approved and paid.`);
  }
  return getWallet(ctx, userId, id);
}

export function cancelRequest(ctx: Ctx, userId: string, id: string, requestId: string, ip?: string) {
  const { w, m } = access(ctx, userId, id);
  const r = pendingRequest(ctx, w, requestId);
  if (r.requested_by !== userId && m.role !== "owner") throw unprocessable("wallet_role", "Only the person who asked, or the owner, can cancel a payout");
  run(ctx.db, "UPDATE wallet_requests SET status = 'canceled', decided_at = ? WHERE id = ? AND status = 'pending'", nowIso(), r.id);
  logEvent(ctx, w.id, userId, "payout_canceled", { message: `To @${getUserRow(ctx, r.to_user_id).handle}`, currency: r.currency, amount: r.amount });
  audit(ctx, userId, "wallet.payout_canceled", { wallet: w.id, request: r.id }, ip);
  return getWallet(ctx, userId, id);
}

// ---------------------------------------------------------------------------
// Members
// ---------------------------------------------------------------------------
const INVITABLE: Record<"group" | "business", Role[]> = { group: ["admin", "member"], business: ["admin", "member", "viewer"] };

export function invite(ctx: Ctx, userId: string, id: string, who: string, role: Role, ip?: string) {
  const { w, m } = access(ctx, userId, id);
  if (w.kind !== "group" && w.kind !== "business") throw unprocessable("wallet_kind", "Only group and business wallets have members");
  if (!actionsFor(w, m).invite) throw unprocessable("wallet_role", w.kind === "group" ? "Only the owner or an admin can invite people" : "Only the owner can add people to the team");
  if (!INVITABLE[w.kind].includes(role)) throw badRequest(`Invite them as ${INVITABLE[w.kind].join(" or ")}`);
  if (role === "admin" && m.role !== "owner") throw unprocessable("wallet_role", "Only the owner can invite admins");
  const u = findUserByIdentifier(ctx, who);
  if (!u) throw notFound("No one found with that handle, email or account number");
  if (u.id === userId) throw badRequest("You're already in this wallet");
  assertCanUse(ctx, u, "them", true);
  const existing = memberRow(ctx, w.id, u.id);
  if (existing?.status === "active") throw unprocessable("already_member", `@${u.handle} is already in ${w.name}`);
  if (existing?.status === "invited") throw unprocessable("already_invited", `@${u.handle} has already been invited`);
  const count = one<{ n: number }>(ctx.db, "SELECT COUNT(*) AS n FROM wallet_members WHERE wallet_id = ? AND status IN ('active','invited')", w.id)!.n;
  if (count >= MAX_MEMBERS) throw unprocessable("too_many_members", `A wallet can have up to ${MAX_MEMBERS} people`);
  const now = nowIso();
  if (existing) {
    run(ctx.db, "UPDATE wallet_members SET role = ?, status = 'invited', invited_by = ?, updated_at = ? WHERE wallet_id = ? AND user_id = ?", role, userId, now, w.id, u.id);
  } else {
    run(ctx.db, "INSERT INTO wallet_members (wallet_id, user_id, role, status, invited_by, created_at, updated_at) VALUES (?, ?, ?, 'invited', ?, ?, ?)", w.id, u.id, role, userId, now, now);
  }
  logEvent(ctx, w.id, userId, "invited", { message: `@${u.handle} as ${role}` });
  audit(ctx, userId, "wallet.invited", { wallet: w.id, user: u.id, role }, ip);
  void notify(ctx, u.id, {
    category: "payments",
    title: w.kind === "group" ? "Group wallet invitation" : "Business wallet invitation",
    message: `${handleOf(ctx, userId)} invited you to ${w.kind === "business" ? `${businessName(ctx, w.owner_id) ?? "their business"}'s` : "the group"} wallet "${w.name}" as ${role}.`,
    path: "/app/wallet",
    tags: ["envelope"],
  });
  return getWallet(ctx, userId, id);
}

export function respondToInvite(ctx: Ctx, userId: string, id: string, accept: boolean, ip?: string) {
  const w = getWalletRow(ctx, id);
  const m = w ? memberRow(ctx, w.id, userId) : undefined;
  if (!w || !m || m.status !== "invited" || w.status !== "active") throw notFound("Invitation not found");
  if (accept) assertCanUse(ctx, getUserRow(ctx, userId), "you", true);
  run(ctx.db, "UPDATE wallet_members SET status = ?, updated_at = ? WHERE wallet_id = ? AND user_id = ? AND status = 'invited'", accept ? "active" : "declined", nowIso(), w.id, userId);
  logEvent(ctx, w.id, userId, accept ? "joined" : "declined");
  audit(ctx, userId, accept ? "wallet.joined" : "wallet.declined", { wallet: w.id }, ip);
  tell(ctx, [m.invited_by ?? w.owner_id], w, `${w.name}: ${accept ? "joined" : "declined"}`, `${handleOf(ctx, userId)} ${accept ? "joined" : "declined to join"} ${w.name}.`, ["wave"]);
  return accept ? getWallet(ctx, userId, id) : { declined: true };
}

/** Cancels what a departing member asked for, so nothing they started can still be paid. */
function cancelRequestsBy(ctx: Ctx, walletId: string, userId: string) {
  run(ctx.db, "UPDATE wallet_requests SET status = 'canceled', decided_at = ? WHERE wallet_id = ? AND requested_by = ? AND status = 'pending'", nowIso(), walletId, userId);
}

export function setRole(ctx: Ctx, userId: string, id: string, memberId: string, role: Role, ip?: string) {
  const { w, m } = access(ctx, userId, id);
  if (!actionsFor(w, m).changeRoles) throw unprocessable("wallet_role", "Only the owner can change roles");
  if (w.kind !== "group" && w.kind !== "business") throw unprocessable("wallet_kind", "Only group and business wallets have roles");
  if (!INVITABLE[w.kind].includes(role)) throw badRequest(`Pick ${INVITABLE[w.kind].join(" or ")}`);
  const target = memberRow(ctx, w.id, memberId);
  if (!target || (target.status !== "active" && target.status !== "invited")) throw notFound("They're not in this wallet");
  if (target.role === "owner") throw unprocessable("wallet_role", "The owner's role can't change");
  run(ctx.db, "UPDATE wallet_members SET role = ?, updated_at = ? WHERE wallet_id = ? AND user_id = ?", role, nowIso(), w.id, memberId);
  logEvent(ctx, w.id, userId, "role_changed", { message: `@${getUserRow(ctx, memberId).handle} is now ${role}` });
  audit(ctx, userId, "wallet.role_changed", { wallet: w.id, user: memberId, role }, ip);
  tell(ctx, [memberId], w, `${w.name}: your role`, `${handleOf(ctx, userId)} made you ${role === "admin" ? "an admin" : `a ${role}`} of ${w.name}.`, ["bust_in_silhouette"]);
  return getWallet(ctx, userId, id);
}

export function removeMember(ctx: Ctx, userId: string, id: string, memberId: string, ip?: string) {
  const { w, m } = access(ctx, userId, id);
  if (!actionsFor(w, m).manageMembers) throw unprocessable("wallet_role", "Only the owner or an admin can remove people");
  const target = memberRow(ctx, w.id, memberId);
  if (!target || (target.status !== "active" && target.status !== "invited")) throw notFound("They're not in this wallet");
  if (target.role === "owner") throw unprocessable("wallet_role", "The owner can't be removed");
  if (memberId === userId) throw badRequest("Leave the wallet instead");
  if (target.role === "admin" && m.role !== "owner") throw unprocessable("wallet_role", "Only the owner can remove an admin");
  run(ctx.db, "UPDATE wallet_members SET status = 'removed', updated_at = ? WHERE wallet_id = ? AND user_id = ?", nowIso(), w.id, memberId);
  cancelRequestsBy(ctx, w.id, memberId);
  logEvent(ctx, w.id, userId, "removed", { message: `@${getUserRow(ctx, memberId).handle}${target.status === "invited" ? " (invitation cancelled)" : ""}` });
  audit(ctx, userId, "wallet.member_removed", { wallet: w.id, user: memberId }, ip);
  if (target.status === "active") tell(ctx, [memberId], w, `${w.name}`, `${handleOf(ctx, userId)} removed you from ${w.name}.`, ["wave"]);
  return getWallet(ctx, userId, id);
}

export function leaveWallet(ctx: Ctx, userId: string, id: string, ip?: string) {
  const { w, m } = access(ctx, userId, id);
  if (m.role === "owner") throw unprocessable("wallet_role", "The owner can't leave. Close the wallet once it's empty instead.");
  run(ctx.db, "UPDATE wallet_members SET status = 'left', updated_at = ? WHERE wallet_id = ? AND user_id = ?", nowIso(), w.id, userId);
  cancelRequestsBy(ctx, w.id, userId);
  logEvent(ctx, w.id, userId, "left");
  audit(ctx, userId, "wallet.left", { wallet: w.id }, ip);
  tell(ctx, approverIds(ctx, w.id), w, `${w.name}`, `${handleOf(ctx, userId)} left ${w.name}.`, ["wave"]);
  return { left: true };
}

export function closeWallet(ctx: Ctx, userId: string, id: string, ip?: string) {
  const { w, m } = access(ctx, userId, id);
  if (m.role !== "owner") throw unprocessable("wallet_role", "Only the owner can close the wallet");
  const left = all<{ currency: string; balance: number }>(ctx.db, "SELECT currency, balance FROM accounts WHERE owner_type = 'wallet' AND wallet_id = ? AND balance <> 0", w.id);
  if (left.length) {
    const what = left.map((a) => money(a.balance, a.currency)).join(", ");
    throw unprocessable(
      "wallet_not_empty",
      w.kind === "group" ? `Pay out the ${what} left in ${w.name} first.` : w.kind === "savings" && isLocked(w) ? `${w.name} still holds ${what} and is locked until ${w.locked_until}.` : `Move the ${what} left in ${w.name} out first.`,
    );
  }
  const members = activeMembers(ctx, w.id).map((x) => x.user_id);
  tx(ctx.db, () => {
    run(ctx.db, "UPDATE wallets SET status = 'closed', closed_at = ?, autosave_amount = NULL, autosave_every = NULL, autosave_next_at = NULL, updated_at = ? WHERE id = ?", nowIso(), nowIso(), w.id);
    run(ctx.db, "UPDATE wallet_requests SET status = 'canceled', decided_at = ? WHERE wallet_id = ? AND status = 'pending'", nowIso(), w.id);
    run(ctx.db, "UPDATE wallet_members SET status = 'declined', updated_at = ? WHERE wallet_id = ? AND status = 'invited'", nowIso(), w.id);
    logEvent(ctx, w.id, userId, "closed");
  });
  audit(ctx, userId, "wallet.closed", { wallet: w.id }, ip);
  tell(ctx, members.filter((u) => u !== userId), w, `${w.name} closed`, `${handleOf(ctx, userId)} closed ${w.name}.`, ["lock"]);
  return { closed: true };
}

// ---------------------------------------------------------------------------
// Auto-save
// ---------------------------------------------------------------------------
/** Runs every auto-save that's due. A save that can't be made (not enough money) is skipped, not retried. */
export function runAutosaves(ctx: Ctx, now = Date.now()) {
  const due = all<WalletRow>(
    ctx.db,
    "SELECT * FROM wallets WHERE status = 'active' AND kind = 'savings' AND autosave_next_at IS NOT NULL AND autosave_next_at <= ? ORDER BY autosave_next_at LIMIT 500",
    new Date(now).toISOString(),
  );
  let saved = 0;
  for (const w of due) {
    let next = addPeriod(w.autosave_next_at!, w.autosave_every!);
    while (Date.parse(next) <= now) next = addPeriod(next, w.autosave_every!);
    const owner = getUserRow(ctx, w.owner_id);
    const amount = w.autosave_amount!;
    const before = walletBalance(ctx, w.id, w.currency);
    let outcome: "saved" | "short" | "blocked" = "saved";
    try {
      tx(ctx.db, () => {
        const claimed = run(ctx.db, "UPDATE wallets SET autosave_next_at = ?, updated_at = ? WHERE id = ? AND autosave_next_at = ?", next, nowIso(), w.id, w.autosave_next_at);
        if (claimed.changes === 0) {
          outcome = "blocked";
          return;
        }
        if (owner.status !== "active" || owner.closed_at || underSanctionsReview(ctx, owner.id)) {
          outcome = "blocked";
          return;
        }
        try {
          tx(ctx.db, () => {
            const j = postJournal(ctx, {
              kind: "wallet_move",
              initiatorId: owner.id,
              memo: `Auto-save to ${w.name}`,
              metadata: { walletId: w.id, direction: "in", autosave: true },
              postings: [
                { accountId: userAccount(ctx, owner.id, w.currency).id, amount: -amount, currency: w.currency },
                { accountId: walletAccount(ctx, w.id, w.currency).id, amount, currency: w.currency },
              ],
            });
            logEvent(ctx, w.id, null, "autosave", { currency: w.currency, amount, journalId: j.id });
          });
        } catch (err) {
          if (!(err instanceof InsufficientFundsError)) throw err;
          outcome = "short";
          logEvent(ctx, w.id, null, "autosave_skipped", { message: `Not enough in your main ${w.currency} wallet`, currency: w.currency, amount });
        }
      });
    } catch (err) {
      console.error(`[wallets] auto-save ${w.id}: ${(err as Error).message}`);
      continue;
    }
    if (outcome === "saved") {
      saved++;
      afterMoneyIn(ctx, w, before);
    } else if (outcome === "short") {
      tell(ctx, [owner.id], w, "Auto-save skipped", `There wasn't ${money(amount, w.currency)} in your main ${w.currency} wallet, so nothing went to ${w.name}. The next auto-save is on ${next.slice(0, 10)}.`, ["warning"]);
    }
  }
  return saved;
}

export function startWalletJobs(ctx: Ctx, everyMs = 10 * 60_000) {
  if (!walletsEnabled(ctx) || ctx.config.isTest) return () => undefined;
  const t = setInterval(() => {
    try {
      runAutosaves(ctx);
    } catch (err) {
      console.error(`[wallets] ${(err as Error).message}`);
    }
  }, everyMs);
  t.unref();
  return () => clearInterval(t);
}

// ---------------------------------------------------------------------------
// Account closure, data export and admin
// ---------------------------------------------------------------------------
/** What in the wallet system stops this account from closing (empty when nothing does). */
export function walletClosureBlockers(ctx: Ctx, userId: string) {
  const out: string[] = [];
  const owned = all<WalletRow>(ctx.db, "SELECT * FROM wallets WHERE owner_id = ? AND status = 'active'", userId);
  const crypto = owned.find((w) => w.kind === "crypto");
  if (crypto && one(ctx.db, "SELECT 1 FROM accounts WHERE owner_type = 'wallet' AND wallet_id = ? AND balance <> 0", crypto.id)) {
    out.push("Sell or send the crypto in your crypto wallet first.");
  }
  const others = owned.filter((w) => w.kind !== "crypto");
  if (others.length) out.push(`Empty and close your ${others.length === 1 ? `wallet "${others[0].name}"` : `${others.length} wallets (${others.map((w) => w.name).join(", ")})`} first (Wallet).`);
  const groups = one<{ n: number }>(
    ctx.db,
    "SELECT COUNT(*) AS n FROM wallet_members m JOIN wallets w ON w.id = m.wallet_id WHERE m.user_id = ? AND m.status = 'active' AND m.role <> 'owner' AND w.status = 'active'",
    userId,
  )!.n;
  if (groups) out.push(`Leave the ${groups === 1 ? "group or business wallet you're in" : `${groups} group or business wallets you're in`} first (Wallet).`);
  return out;
}

export function exportWallets(ctx: Ctx, userId: string) {
  return all<WalletRow>(ctx.db, "SELECT w.* FROM wallets w JOIN wallet_members m ON m.wallet_id = w.id WHERE m.user_id = ? AND w.kind <> 'crypto' ORDER BY w.created_at", userId).map((w) => {
    const v = walletView(ctx, w, userId, true);
    return { ...v, actions: undefined };
  });
}

/** For the admin's customer page: every wallet the customer owns or belongs to. */
export function adminUserWallets(ctx: Ctx, userId: string) {
  return all<WalletRow & { role: Role; member_status: MemberStatus }>(
    ctx.db,
    "SELECT w.*, m.role, m.status AS member_status FROM wallets w JOIN wallet_members m ON m.wallet_id = w.id WHERE m.user_id = ? ORDER BY w.created_at",
    userId,
  ).map((w) => ({
    id: w.id,
    kind: w.kind,
    name: w.name,
    status: w.status,
    role: w.role,
    memberStatus: w.member_status,
    balances: all<{ currency: string; balance: number }>(ctx.db, "SELECT currency, balance FROM accounts WHERE owner_type = 'wallet' AND wallet_id = ? ORDER BY currency", w.id).map((a) => ({
      currency: a.currency,
      balance: fromMinor(a.balance, a.currency),
    })),
    lockedUntil: w.locked_until,
    createdAt: w.created_at,
  }));
}

import { useState, type FormEvent, type ReactNode } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api } from "../api";
import { Icon } from "../components/icons";
import { CurrencySelect, Empty, ErrorText, Field, Modal } from "../components/ui";
import { holding, money, pct, timeAgo, usd } from "../format";
import { useAuth, useLoad, useToast } from "../state";
import type { CryptoOverview, CryptoQuote, SubWallet, WalletColor, WalletKind, WalletList, WalletRole } from "../types";

/**
 * Savings, group (chama) and business wallets sit beside the main wallet, and the crypto wallet beside
 * them. Every one of them is customer money in Aurex's books; moving money between them and the main
 * wallet is free.
 */
export const COLORS: WalletColor[] = ["gold", "green", "blue", "purple", "rose", "slate"];
const KIND_TEXT: Record<WalletKind, string> = { savings: "Savings", group: "Group", business: "Business", crypto: "Crypto" };
const ROLE_TEXT: Record<WalletRole, string> = { owner: "Owner", admin: "Admin", member: "Member", viewer: "Viewer" };
const EVERY_TEXT = { day: "every day", week: "every week", month: "every month" } as const;
const today = () => new Date().toISOString().slice(0, 10);
const plus = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
const cleanAmount = (v: string) => v.replace(/[^\d.]/g, "");

function Progress({ value, label }: { value: number; label: string }) {
  const p = Math.round(Math.max(0, Math.min(1, value)) * 100);
  return (
    <div className="wallet-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={p} aria-label={label}>
      <span style={{ width: `${p}%` }} />
    </div>
  );
}

function ColorPicker({ value, onChange }: { value: WalletColor; onChange: (c: WalletColor) => void }) {
  return (
    <div className="row wrap" style={{ gap: 8 }} role="radiogroup" aria-label="Colour">
      {COLORS.map((c) => (
        <button key={c} type="button" role="radio" aria-checked={value === c} aria-label={c} className={`wallet-swatch c-${c}${value === c ? " on" : ""}`} onClick={() => onChange(c)} />
      ))}
    </div>
  );
}

/** A line about what makes the wallet special: its goal, lock, auto-save or rules. */
function walletFacts(w: SubWallet): string[] {
  const out: string[] = [];
  if (w.kind !== "savings") out.push(`${w.memberCount} ${w.memberCount === 1 ? "person" : "people"}`);
  if (w.locked && w.lockedUntil) out.push(`Locked until ${w.lockedUntil}`);
  if (w.autosave) out.push(`Saves ${money(w.autosave.amount, w.currency)} ${EVERY_TEXT[w.autosave.every]}`);
  if (w.contribution) out.push(`${money(w.contribution.amount, w.currency)} ${EVERY_TEXT[w.contribution.every]} · ${w.contribution.paidUp} of ${w.contribution.members} paid`);
  if (w.kind === "group") out.push(`${w.approvalsNeeded} approval${w.approvalsNeeded === 1 ? "" : "s"} per payout`);
  if (w.kind === "business" && w.approvalOver) out.push(`Second approval over ${money(w.approvalOver, w.currency)}`);
  return out;
}

// ---------------------------------------------------------------------------
// The wallets section on the Wallet page
// ---------------------------------------------------------------------------
export function WalletsSection({ onMoneyMoved }: { onMoneyMoved?: () => void }) {
  const toast = useToast();
  const navigate = useNavigate();
  const { data, reload } = useLoad(() => api.get<WalletList>("/api/wallets"));
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  if (!data) return <div className="card skeleton" style={{ height: 140, marginBottom: 16 }} />;
  if (!data.enabled) return null;

  async function respond(id: string, accept: boolean) {
    setBusy(id);
    try {
      await api.post(`/api/wallets/${id}/${accept ? "accept" : "decline"}`);
      toast(accept ? "You've joined the wallet" : "Invitation declined");
      await reload();
      if (accept) navigate(`/app/wallet/${id}`);
    } catch (err) {
      toast((err as Error).message, "error");
    } finally {
      setBusy(null);
    }
  }
  const showCrypto = data.crypto.enabled || data.crypto.walletId;
  return (
    <section className="card" style={{ marginBottom: 16 }} aria-labelledby="wallets-head">
      <div className="card-head">
        <div>
          <h2 id="wallets-head">Your wallets</h2>
          <p className="faint small" style={{ margin: "2px 0 0" }}>Put money aside for a goal, save with a group, or run your business's money apart from your own.</p>
        </div>
        <button className="btn sm" onClick={() => setCreating(true)}><Icon.Plus size={14} /> New wallet</button>
      </div>

      {data.approvalsWaiting > 0 && (
        <div className="banner info" role="status">
          <span><b>{data.approvalsWaiting} payout{data.approvalsWaiting === 1 ? " is" : "s are"} waiting for your approval.</b> Open the wallet marked below to approve or reject.</span>
        </div>
      )}
      {data.invitations.map((i) => (
        <div className="banner info wallet-invite" key={i.walletId}>
          <span className="grow">
            <b>{i.invitedBy ? `@${i.invitedBy.handle}` : "Someone"}</b> invited you to {i.kind === "business" ? `${i.businessName ?? "a business"}'s` : "the group"} wallet <b>{i.name}</b> ({i.currency}) as {ROLE_TEXT[i.role].toLowerCase()}. {i.members} {i.members === 1 ? "person is" : "people are"} in it.
          </span>
          <span className="row" style={{ gap: 6 }}>
            <button className="btn sm" disabled={busy === i.walletId} onClick={() => void respond(i.walletId, true)}>Join</button>
            <button className="btn ghost sm" disabled={busy === i.walletId} onClick={() => void respond(i.walletId, false)}>Decline</button>
          </span>
        </div>
      ))}

      {data.wallets.length === 0 && !showCrypto ? (
        <Empty>No wallets yet. Make one for school fees, rent, a chama or your shop.</Empty>
      ) : (
        <div className="wallet-grid">
          {data.wallets.map((w) => (
            <Link key={w.id} to={`/app/wallet/${w.id}`} className={`wallet-tile c-${w.color}`}>
              <div className="row between" style={{ gap: 8 }}>
                <span className="wallet-kind">{w.kind === "business" && w.businessName ? w.businessName : KIND_TEXT[w.kind]}</span>
                {w.waitingForYou > 0 ? <span className="pill warn">{w.waitingForYou} to approve</span> : w.locked ? <span className="pill">Locked</span> : w.role !== "owner" && w.role ? <span className="pill">{ROLE_TEXT[w.role]}</span> : null}
              </div>
              <div className="wallet-name">{w.name}</div>
              <div className="num wallet-balance">{money(w.balance, w.currency)}</div>
              {w.goal && (
                <>
                  <Progress value={w.goal.progress} label={`${w.name} goal`} />
                  <div className="faint xs">{w.goal.reached ? "Goal reached" : `${Math.round(w.goal.progress * 100)}% of ${money(w.goal.amount, w.currency)}`}{w.goal.date ? ` by ${w.goal.date}` : ""}</div>
                </>
              )}
              {!w.goal && walletFacts(w)[0] && <div className="faint xs">{walletFacts(w)[0]}</div>}
            </Link>
          ))}
          {showCrypto && (
            <Link to="/app/wallet/crypto" className="wallet-tile c-crypto">
              <div className="row between"><span className="wallet-kind">Crypto</span>{!data.crypto.enabled && <span className="pill">Sell only</span>}</div>
              <div className="wallet-name">Crypto wallet</div>
              <div className="num wallet-balance">{usd(Number(data.crypto.totalUsd))}</div>
              <div className="faint xs">{data.crypto.held.length ? data.crypto.held.join(" · ") : "Buy Bitcoin, Ether, Solana or dollar stablecoins"}</div>
            </Link>
          )}
        </div>
      )}

      {creating && (
        <NewWalletDialog
          data={data}
          onClose={() => setCreating(false)}
          onDone={(w) => {
            setCreating(false);
            toast(`${w.name} created`);
            void reload();
            onMoneyMoved?.();
            navigate(`/app/wallet/${w.id}`);
          }}
        />
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Creating a wallet
// ---------------------------------------------------------------------------
function NewWalletDialog({ data, onDone, onClose }: { data: WalletList; onDone: (w: SubWallet) => void; onClose: () => void }) {
  const { user } = useAuth();
  const [kind, setKind] = useState<"savings" | "group" | "business">("savings");
  const [f, setF] = useState({
    name: "",
    currency: user?.defaultCurrency ?? "KES",
    color: "gold" as WalletColor,
    goalAmount: "",
    goalDate: "",
    lock: false,
    lockedUntil: plus(90),
    autosave: false,
    autosaveAmount: "",
    autosaveEvery: "month" as "day" | "week" | "month",
    contribution: false,
    contributionAmount: "",
    contributionEvery: "month" as "week" | "month",
    approvalsNeeded: "1",
    approvalOver: "",
  });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof typeof f>(k: K) => (v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const shared = kind !== "savings";
  const kycShort = shared && (user?.kycLevel ?? 0) < data.minKycLevel;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const body: Record<string, unknown> = { kind, name: f.name.trim(), currency: f.currency, color: f.color };
      if (kind !== "business" && f.goalAmount) {
        body.goalAmount = f.goalAmount;
        if (f.goalDate) body.goalDate = f.goalDate;
      }
      if (kind === "savings") {
        if (f.lock) body.lockedUntil = f.lockedUntil;
        if (f.autosave && f.autosaveAmount) body.autosave = { amount: f.autosaveAmount, every: f.autosaveEvery };
      }
      if (kind === "group") {
        body.approvalsNeeded = Number(f.approvalsNeeded);
        if (f.contribution && f.contributionAmount) body.contribution = { amount: f.contributionAmount, every: f.contributionEvery };
      }
      if (kind === "business" && f.approvalOver) body.approvalOver = f.approvalOver;
      onDone(await api.post<SubWallet>("/api/wallets", body));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const kinds: { k: typeof kind; label: string; text: string }[] = [
    { k: "savings", label: "Savings", text: "Money set aside for a goal, just for you. Lock it if you'd rather not touch it." },
    { k: "group", label: "Group (chama)", text: "Members pay in; money leaves only when other admins approve. For chamas, harambees and shared bills." },
    ...(data.canCreateBusiness ? [{ k: "business" as const, label: "Business", text: "Your business's money, apart from yours. Add staff, and require a second approval for big payments." }] : []),
  ];
  return (
    <Modal title="New wallet" onClose={onClose} wide>
      <form className="stack" onSubmit={submit}>
        <div className="seg" role="radiogroup" aria-label="Kind of wallet">
          {kinds.map((k) => (
            <button key={k.k} type="button" role="radio" aria-checked={kind === k.k} className={kind === k.k ? "on" : ""} onClick={() => setKind(k.k)}>{k.label}</button>
          ))}
        </div>
        <p className="faint small" style={{ margin: 0 }}>
          {kinds.find((k) => k.k === kind)?.text}
          {!data.canCreateBusiness && " Business wallets are for approved business accounts (Account → Business account)."}
        </p>
        {kycShort && <div className="banner small">Group and business wallets need identity verification to level {data.minKycLevel}. Verify under Account → Verification first.</div>}
        <div className="grid grid-2">
          <Field label="Name">
            <input id="wallet-name" className="input" value={f.name} onChange={(e) => set("name")(e.target.value)} maxLength={40} required placeholder={kind === "savings" ? "School fees" : kind === "group" ? "Wamama Chama" : "Payroll"} />
          </Field>
          <Field label="Currency" hint="A wallet holds one currency.">
            <CurrencySelect value={f.currency} onChange={set("currency")} />
          </Field>
        </div>
        <Field label="Colour"><ColorPicker value={f.color} onChange={set("color")} /></Field>

        {kind !== "business" && (
          <div className="grid grid-2">
            <Field label="Goal (optional)" hint={kind === "group" ? "What the group is saving toward." : "How much you want to save."}>
              <input id="wallet-goal" className="input num" inputMode="decimal" value={f.goalAmount} onChange={(e) => set("goalAmount")(cleanAmount(e.target.value))} placeholder="0.00" />
            </Field>
            <Field label="By (optional)">
              <input id="wallet-goal-date" className="input" type="date" value={f.goalDate} min={today()} onChange={(e) => set("goalDate")(e.target.value)} disabled={!f.goalAmount} />
            </Field>
          </div>
        )}

        {kind === "savings" && (
          <>
            <label className="row" style={{ gap: 8 }}>
              <input type="checkbox" checked={f.lock} onChange={(e) => set("lock")(e.target.checked)} />
              <span>Lock it: no money comes out until a date</span>
            </label>
            {f.lock && (
              <Field label="Locked until" hint="You can extend a lock later, but not shorten or remove it. Up to 5 years.">
                <input id="wallet-lock" className="input" type="date" value={f.lockedUntil} min={plus(1)} max={plus(365 * 5)} onChange={(e) => set("lockedUntil")(e.target.value)} required />
              </Field>
            )}
            <label className="row" style={{ gap: 8 }}>
              <input type="checkbox" checked={f.autosave} onChange={(e) => set("autosave")(e.target.checked)} />
              <span>Auto-save from my main {f.currency} wallet</span>
            </label>
            {f.autosave && (
              <div className="grid grid-2">
                <Field label="Amount">
                  <input id="wallet-autosave" className="input num" inputMode="decimal" value={f.autosaveAmount} onChange={(e) => set("autosaveAmount")(cleanAmount(e.target.value))} required placeholder="0.00" />
                </Field>
                <Field label="How often" hint="If there isn't enough money that time, that save is skipped.">
                  <select id="wallet-autosave-every" className="input" value={f.autosaveEvery} onChange={(e) => set("autosaveEvery")(e.target.value as typeof f.autosaveEvery)}>
                    <option value="day">Every day</option>
                    <option value="week">Every week</option>
                    <option value="month">Every month</option>
                  </select>
                </Field>
              </div>
            )}
          </>
        )}

        {kind === "group" && (
          <>
            <Field label="Approvals per payout" hint="How many admins other than the person asking must approve before money leaves. With 1, you'll need at least one other admin.">
              <select id="wallet-approvals" className="input" value={f.approvalsNeeded} onChange={(e) => set("approvalsNeeded")(e.target.value)}>
                {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            </Field>
            <label className="row" style={{ gap: 8 }}>
              <input type="checkbox" checked={f.contribution} onChange={(e) => set("contribution")(e.target.checked)} />
              <span>Set a regular contribution so everyone can see who's paid</span>
            </label>
            {f.contribution && (
              <div className="grid grid-2">
                <Field label="Each member pays">
                  <input id="wallet-contribution" className="input num" inputMode="decimal" value={f.contributionAmount} onChange={(e) => set("contributionAmount")(cleanAmount(e.target.value))} required placeholder="0.00" />
                </Field>
                <Field label="How often">
                  <select id="wallet-contribution-every" className="input" value={f.contributionEvery} onChange={(e) => set("contributionEvery")(e.target.value as typeof f.contributionEvery)}>
                    <option value="week">Every week</option>
                    <option value="month">Every month</option>
                  </select>
                </Field>
              </div>
            )}
          </>
        )}

        {kind === "business" && (
          <Field label="Second approval over (optional)" hint="You and your admins pay straight away up to this amount; above it, another admin must approve. Leave empty for no limit.">
            <input id="wallet-approval-over" className="input num" inputMode="decimal" value={f.approvalOver} onChange={(e) => set("approvalOver")(cleanAmount(e.target.value))} placeholder="No limit" />
          </Field>
        )}

        <ErrorText error={error} />
        <div className="row" style={{ gap: 8 }}>
          <button className="btn" disabled={busy || kycShort}>{busy ? "Creating…" : "Create wallet"}</button>
          <button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
        </div>
      </form>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// One wallet
// ---------------------------------------------------------------------------
const EVENT_TEXT: Record<string, string> = {
  created: "created the wallet",
  added: "added money",
  moved_out: "moved money to their main wallet",
  autosave: "auto-saved",
  autosave_skipped: "skipped an auto-save:",
  contribution: "contributed",
  payout_requested: "asked for a payout",
  payout_approved: "approved a payout",
  payout_rejected: "rejected a payout",
  payout_canceled: "cancelled a payout",
  paid: "paid out",
  invited: "invited",
  joined: "joined",
  declined: "declined the invitation",
  left: "left",
  removed: "removed",
  role_changed: "changed a role:",
  settings: "changed the settings",
  closed: "closed the wallet",
  goal_reached: "reached the goal",
};

/** Events with no person behind them: Aurex did them on the wallet's schedule. */
const SYSTEM_EVENT: Record<string, string> = { goal_reached: "Goal reached", autosave: "Auto-saved", autosave_skipped: "Auto-save skipped", settings: "Settings changed" };

type Dialog = null | "add" | "move-out" | "contribute" | "pay" | "invite" | "settings" | "close";

export function WalletDetailPage() {
  const { id = "" } = useParams();
  const { user } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const { data: w, setData, error, reload } = useLoad(() => api.get<SubWallet>(`/api/wallets/${id}`), [id]);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [busy, setBusy] = useState<string | null>(null);

  async function act<T>(label: string, run: () => Promise<T>, done: string, after?: (r: T) => void) {
    setBusy(label);
    try {
      const r = await run();
      after?.(r);
      toast(done);
      setDialog(null);
    } catch (err) {
      toast((err as Error).message, "error");
    } finally {
      setBusy(null);
    }
  }
  if (error) return <div className="card"><p className="muted" style={{ margin: 0 }}>{error}</p><Link to="/app/wallet">Back to Wallet</Link></div>;
  if (!w) return <div className="card skeleton" style={{ height: 240 }} />;
  const a = w.actions;
  const pending = (w.requests ?? []).filter((r) => r.status === "pending");
  const past = (w.requests ?? []).filter((r) => r.status !== "pending");
  const closed = w.status === "closed";

  return (
    <>
      <div className="page-head">
        <div style={{ minWidth: 0 }}>
          <Link to="/app/wallet" className="small">← Wallet</Link>
          <h1 style={{ marginTop: 4 }}>{w.name}</h1>
          <p className="muted">
            {w.kind === "business" ? `${w.businessName ?? "Business"} wallet` : `${KIND_TEXT[w.kind]} wallet`} · {w.currency}
            {w.kind !== "savings" && ` · owned by @${w.owner.handle}${w.owner.id === user?.id ? " (you)" : ""}`}
            {w.role && w.role !== "owner" && ` · you're ${w.role === "admin" ? "an admin" : `a ${w.role}`}`}
          </p>
        </div>
        {a?.editSettings && <button className="btn secondary" onClick={() => setDialog("settings")}><Icon.Settings size={16} /> Settings</button>}
      </div>

      <div className="grid grid-2" style={{ alignItems: "start" }}>
        <div className="stack" style={{ gap: 16 }}>
          <div className={`card stack wallet-hero c-${w.color}`} style={{ gap: 12 }}>
            <div className="row between wrap" style={{ alignItems: "baseline", gap: 8 }}>
              <span className="num" style={{ fontSize: 32, fontWeight: 750 }}>{money(w.balance, w.currency)}</span>
              {closed ? <span className="pill">Closed</span> : w.locked ? <span className="pill warn">Locked until {w.lockedUntil}</span> : null}
            </div>
            {w.goal && (
              <div className="stack" style={{ gap: 6 }}>
                <Progress value={w.goal.progress} label="Goal" />
                <div className="small">
                  {w.goal.reached ? <b>Goal of {money(w.goal.amount, w.currency)} reached.</b> : <>{money(w.goal.amount, w.currency)} goal · {money(Math.max(0, Number(w.goal.amount) - Number(w.balance)).toFixed(2), w.currency)} to go</>}
                  {w.goal.date && ` · by ${w.goal.date}`}
                </div>
              </div>
            )}
            {walletFacts(w).length > 0 && <div className="faint small">{walletFacts(w).join(" · ")}</div>}
            {w.autosave?.nextAt && <div className="faint small">Next auto-save {w.autosave.nextAt.slice(0, 10)}.</div>}
            {a && (
              <div className="row wrap" style={{ gap: 8 }}>
                {a.addMoney && <button className="btn" onClick={() => setDialog("add")}><Icon.Plus size={16} /> Add money</button>}
                {a.contribute && <button className="btn" onClick={() => setDialog("contribute")}><Icon.Plus size={16} /> Contribute</button>}
                {a.moveOut && <button className="btn secondary" onClick={() => setDialog("move-out")}><Icon.ArrowDown size={16} /> To main wallet</button>}
                {a.pay && <button className="btn secondary" onClick={() => setDialog("pay")}><Icon.Send size={16} /> {w.kind === "group" ? "Ask for a payout" : "Pay someone"}</button>}
                {a.leave && <button className="btn ghost" disabled={!!busy} onClick={() => { if (confirm(`Leave ${w.name}? Payouts you asked for are cancelled.`)) void act("leave", () => api.post(`/api/wallets/${w.id}/leave`), `You left ${w.name}`, () => navigate("/app/wallet")); }}>Leave</button>}
                {a.close && <button className="btn ghost" onClick={() => setDialog("close")}>Close wallet</button>}
              </div>
            )}
            {w.kind === "group" && !closed && <p className="faint xs" style={{ margin: 0 }}>Money leaves this wallet only as a payout approved by {w.approvalsNeeded} admin{w.approvalsNeeded === 1 ? "" : "s"} other than whoever asked for it.</p>}
          </div>

          {(pending.length > 0 || past.length > 0) && (
            <div className="card stack" style={{ gap: 10 }}>
              <h2>Payouts</h2>
              {pending.length === 0 && <p className="faint small" style={{ margin: 0 }}>Nothing waiting.</p>}
              <div className="list">
                {[...pending, ...past.slice(0, 10)].map((r) => (
                  <div className="list-item" key={r.id} style={{ alignItems: "flex-start" }}>
                    <div className="grow" style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 600 }}>To @{r.to.handle}{r.note ? ` · ${r.note}` : ""}</div>
                      <div className="faint small">Asked by @{r.by.handle} · {timeAgo(r.createdAt)}{r.status === "pending" ? ` · ${r.approvals} of ${r.approvalsNeeded} approvals` : ""}</div>
                      {r.decisions.length > 0 && <div className="faint xs">{r.decisions.map((d) => `@${d.user.handle} ${d.decision === "approve" ? "approved" : "rejected"}`).join(", ")}</div>}
                      {(r.canDecide || r.canCancel) && (
                        <div className="row wrap" style={{ gap: 6, marginTop: 6 }}>
                          {r.canDecide && <button className="btn sm" disabled={!!busy} onClick={() => void act(`ok-${r.id}`, () => api.post<SubWallet>(`/api/wallets/${w.id}/requests/${r.id}/approve`), r.approvals + 1 >= r.approvalsNeeded ? "Approved and paid" : "Approved", setData)}>Approve</button>}
                          {r.canDecide && <button className="btn ghost sm" disabled={!!busy} onClick={() => void act(`no-${r.id}`, () => api.post<SubWallet>(`/api/wallets/${w.id}/requests/${r.id}/reject`), "Payout rejected", setData)}>Reject</button>}
                          {r.canCancel && <button className="btn ghost sm" disabled={!!busy} onClick={() => void act(`x-${r.id}`, () => api.post<SubWallet>(`/api/wallets/${w.id}/requests/${r.id}/cancel`), "Payout cancelled", setData)}>Cancel</button>}
                        </div>
                      )}
                    </div>
                    <div style={{ textAlign: "right" }}>
                      <div className="num" style={{ fontWeight: 600 }}>{money(r.amount, r.currency)}</div>
                      <span className={`pill ${r.status === "paid" ? "good" : r.status === "pending" ? "warn" : r.status === "rejected" ? "bad" : ""}`}>{r.status === "canceled" ? "cancelled" : r.status}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {w.kind !== "savings" && (
            <div className="card stack" style={{ gap: 10 }}>
              <div className="card-head" style={{ marginBottom: 0 }}>
                <h2>{w.kind === "business" ? "Team" : "Members"}</h2>
                {a?.invite && <button className="btn ghost sm" onClick={() => setDialog("invite")}><Icon.Plus size={14} /> Invite</button>}
              </div>
              <div className="list">
                {(w.members ?? []).map((m) => (
                  <div className="list-item" key={m.user.id}>
                    <div className="grow" style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 600 }}>{m.user.displayName}{m.user.id === user?.id ? " (you)" : ""}</div>
                      <div className="faint small">@{m.user.handle}{m.status === "invited" ? " · invited" : ""}{m.paidThisPeriod !== null && m.status === "active" && m.role !== "viewer" ? ` · paid ${money(m.paidThisPeriod, w.currency)} this ${w.contribution?.every ?? "period"}` : ""}</div>
                    </div>
                    {a?.changeRoles && m.role !== "owner" ? (
                      <select className="input" style={{ width: "auto" }} aria-label={`Role for @${m.user.handle}`} value={m.role} disabled={!!busy} onChange={(e) => void act(`role-${m.user.id}`, () => api.patch<SubWallet>(`/api/wallets/${w.id}/members/${m.user.id}`, { role: e.target.value }), "Role changed", setData)}>
                        {(w.kind === "business" ? ["admin", "member", "viewer"] : ["admin", "member"]).map((r) => <option key={r} value={r}>{ROLE_TEXT[r as WalletRole]}</option>)}
                      </select>
                    ) : (
                      <span className="pill">{ROLE_TEXT[m.role]}</span>
                    )}
                    {a?.manageMembers && m.role !== "owner" && m.user.id !== user?.id && (w.role === "owner" || m.role !== "admin") && (
                      <button className="btn ghost icon-btn" aria-label={`Remove @${m.user.handle}`} disabled={!!busy} onClick={() => { if (confirm(`Remove @${m.user.handle} from ${w.name}?`)) void act(`rm-${m.user.id}`, () => api.del<SubWallet>(`/api/wallets/${w.id}/members/${m.user.id}`), "Removed", setData); }}>
                        <Icon.X size={16} />
                      </button>
                    )}
                  </div>
                ))}
              </div>
              <p className="faint xs" style={{ margin: 0 }}>
                {w.kind === "group"
                  ? "Admins approve payouts and invite members. Members contribute and can ask for payouts."
                  : "Admins pay and approve; members ask for payments; viewers only see the balance and history."}
              </p>
            </div>
          )}
        </div>

        <div className="card stack" style={{ gap: 12 }}>
          <h2>History</h2>
          {(w.events ?? []).length === 0 ? <Empty>Nothing yet.</Empty> : (
            <ol className="escrow-timeline">
              {(w.events ?? []).map((ev) => (
                <li key={ev.id} className={ev.kind === "paid" ? "released" : ev.kind === "payout_rejected" ? "disputed" : ""}>
                  <div className="small">
                    {ev.actor ? <><b>{ev.actor.id === user?.id ? "You" : `@${ev.actor.handle}`}</b> {EVENT_TEXT[ev.kind] ?? ev.kind}</> : <b>{SYSTEM_EVENT[ev.kind] ?? ev.kind}</b>}
                    {ev.amount && ev.currency && <span className="num"> · {holding(ev.amount, ev.currency)}</span>}
                  </div>
                  {ev.message && <div className="small muted">{ev.message}</div>}
                  <div className="faint xs">{timeAgo(ev.createdAt)}</div>
                </li>
              ))}
            </ol>
          )}
        </div>
      </div>

      {(dialog === "add" || dialog === "move-out" || dialog === "contribute") && (
        <AmountDialog
          w={w}
          mode={dialog}
          busy={!!busy}
          onClose={() => setDialog(null)}
          onSubmit={(amount) =>
            void act(dialog, () => api.post<SubWallet>(`/api/wallets/${w.id}/${dialog}`, amount ? { amount } : {}), dialog === "move-out" ? "Moved to your main wallet" : dialog === "add" ? "Added" : "Contribution made", setData)
          }
        />
      )}
      {dialog === "pay" && (
        <PayDialog
          w={w}
          busy={!!busy}
          onClose={() => setDialog(null)}
          onSubmit={(body) =>
            void act("pay", () => api.post<{ paid: boolean; wallet: SubWallet }>(`/api/wallets/${w.id}/pay`, body), "Done", (r) => {
              setData(r.wallet);
              toast(r.paid ? "Paid" : "Sent for approval. The money moves once it's approved.");
            })
          }
        />
      )}
      {dialog === "invite" && (
        <InviteDialog
          w={w}
          busy={!!busy}
          onClose={() => setDialog(null)}
          onSubmit={(body) => void act("invite", () => api.post<SubWallet>(`/api/wallets/${w.id}/members`, body), `Invitation sent to ${body.who}`, setData)}
        />
      )}
      {dialog === "settings" && <SettingsDialog w={w} onClose={() => setDialog(null)} onDone={(x) => { setData(x); setDialog(null); toast("Saved"); }} />}
      {dialog === "close" && (
        <Modal title={`Close ${w.name}`} onClose={() => setDialog(null)}>
          <div className="stack">
            <p className="small" style={{ margin: 0 }}>
              {w.balanceMinor > 0
                ? w.kind === "group"
                  ? `There's still ${money(w.balance, w.currency)} in it. Pay it out before closing.`
                  : `There's still ${money(w.balance, w.currency)} in it. Move it to your main wallet first.`
                : "Closing ends auto-saves, cancels waiting payouts and invitations, and removes it from your list. Its history stays in your statements."}
            </p>
            <div className="row" style={{ gap: 8 }}>
              <button className="btn" disabled={!!busy || w.balanceMinor > 0} onClick={() => void act("close", () => api.post(`/api/wallets/${w.id}/close`), `${w.name} closed`, () => navigate("/app/wallet"))}>Close wallet</button>
              <button className="btn ghost" onClick={() => setDialog(null)}>Keep it</button>
            </div>
          </div>
        </Modal>
      )}
      {busy === null && closed && <p className="faint small">This wallet was closed. <button className="btn ghost sm" onClick={() => void reload()}>Refresh</button></p>}
    </>
  );
}

function AmountDialog({ w, mode, busy, onClose, onSubmit }: { w: SubWallet; mode: "add" | "move-out" | "contribute"; busy: boolean; onClose: () => void; onSubmit: (amount: string) => void }) {
  const [amount, setAmount] = useState(mode === "contribute" && w.contribution ? w.contribution.amount : "");
  const title = mode === "add" ? `Add money to ${w.name}` : mode === "move-out" ? "Move to your main wallet" : `Contribute to ${w.name}`;
  const text: ReactNode =
    mode === "add"
      ? `From your main ${w.currency} wallet. Free.`
      : mode === "move-out"
        ? `Back to your main ${w.currency} wallet. Leave it empty to move everything (${money(w.balance, w.currency)}).`
        : `From your main ${w.currency} wallet into the group's. It counts toward your payment limits, and only comes out as an approved payout.`;
  return (
    <Modal title={title} onClose={onClose}>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); onSubmit(amount); }}>
        <p className="small muted" style={{ margin: 0 }}>{text}</p>
        <Field label={`Amount (${w.currency})`}>
          <input id="wallet-amount" className="input num" inputMode="decimal" value={amount} onChange={(e) => setAmount(cleanAmount(e.target.value))} required={mode !== "move-out"} placeholder={mode === "move-out" ? w.balance : "0.00"} />
        </Field>
        <button className="btn" disabled={busy || (mode !== "move-out" && !Number(amount))} style={{ alignSelf: "flex-start" }}>
          {mode === "add" ? "Add" : mode === "move-out" ? (amount ? `Move ${money(amount, w.currency)}` : "Move everything") : "Contribute"}
        </button>
      </form>
    </Modal>
  );
}

function PayDialog({ w, busy, onClose, onSubmit }: { w: SubWallet; busy: boolean; onClose: () => void; onSubmit: (b: { to: string; amount: string; note?: string }) => void }) {
  const [f, setF] = useState({ to: "", amount: "", note: "" });
  const immediate = w.kind === "business" && (w.role === "owner" || w.role === "admin") && (!w.approvalOver || Number(f.amount) <= Number(w.approvalOver));
  return (
    <Modal title={w.kind === "group" ? "Ask for a payout" : "Pay from the business wallet"} onClose={onClose}>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); onSubmit({ to: f.to.trim(), amount: f.amount, note: f.note.trim() || undefined }); }}>
        <Field label="To" hint="Their @handle, email or Aurex account number. The money goes to their main wallet.">
          <input id="wallet-pay-to" className="input" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} required autoComplete="off" placeholder="@handle" />
        </Field>
        <Field label={`Amount (${w.currency})`} hint={`${money(w.balance, w.currency)} in ${w.name}`}>
          <input id="wallet-pay-amount" className="input num" inputMode="decimal" value={f.amount} onChange={(e) => setF({ ...f, amount: cleanAmount(e.target.value) })} required placeholder="0.00" />
        </Field>
        <Field label="What it's for (optional)">
          <input id="wallet-pay-note" className="input" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} maxLength={140} placeholder={w.kind === "group" ? "Merry-go-round: March" : "Salary, supplier, transport…"} />
        </Field>
        <p className="faint small" style={{ margin: 0 }}>
          {w.kind === "group"
            ? `${w.approvalsNeeded} admin${w.approvalsNeeded === 1 ? "" : "s"} other than you must approve before the money moves.`
            : immediate
              ? "Paid straight away (unless you're paying yourself as an admin)."
              : "Another admin must approve this before the money moves."}
        </p>
        <button className="btn" disabled={busy || !Number(f.amount) || !f.to.trim()} style={{ alignSelf: "flex-start" }}>{w.kind === "group" || !immediate ? "Send for approval" : `Pay ${f.amount ? money(f.amount, w.currency) : ""}`}</button>
      </form>
    </Modal>
  );
}

function InviteDialog({ w, busy, onClose, onSubmit }: { w: SubWallet; busy: boolean; onClose: () => void; onSubmit: (b: { who: string; role: WalletRole }) => void }) {
  const roles: WalletRole[] = w.kind === "business" ? ["member", "admin", "viewer"] : ["member", "admin"];
  const [f, setF] = useState({ who: "", role: "member" as WalletRole });
  return (
    <Modal title={w.kind === "business" ? "Add to the team" : "Invite a member"} onClose={onClose}>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); onSubmit({ who: f.who.trim(), role: f.role }); }}>
        <Field label="Who" hint="Their @handle, email or Aurex account number. They choose whether to join.">
          <input id="wallet-invite-who" className="input" value={f.who} onChange={(e) => setF({ ...f, who: e.target.value })} required autoComplete="off" placeholder="@handle" />
        </Field>
        <Field label="As" hint={w.role !== "owner" ? "Only the owner can invite admins." : f.role === "admin" ? "Admins approve payouts and manage members." : undefined}>
          <select id="wallet-invite-role" className="input" value={f.role} onChange={(e) => setF({ ...f, role: e.target.value as WalletRole })}>
            {roles.filter((r) => r !== "admin" || w.role === "owner").map((r) => <option key={r} value={r}>{ROLE_TEXT[r]}</option>)}
          </select>
        </Field>
        <button className="btn" disabled={busy || !f.who.trim()} style={{ alignSelf: "flex-start" }}>Send invitation</button>
      </form>
    </Modal>
  );
}

function SettingsDialog({ w, onClose, onDone }: { w: SubWallet; onClose: () => void; onDone: (w: SubWallet) => void }) {
  const owner = w.role === "owner";
  const [f, setF] = useState({
    name: w.name,
    color: w.color,
    goalAmount: w.goal?.amount ?? "",
    goalDate: w.goal?.date ?? "",
    lockedUntil: w.lockedUntil ?? "",
    autosaveAmount: w.autosave?.amount ?? "",
    autosaveEvery: w.autosave?.every ?? "month",
    contributionAmount: w.contribution?.amount ?? "",
    contributionEvery: w.contribution?.every ?? "month",
    approvalsNeeded: String(w.approvalsNeeded || 1),
    approvalOver: w.approvalOver ?? "",
  });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof typeof f>(k: K) => (v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const body: Record<string, unknown> = { name: f.name.trim(), color: f.color };
    if (w.kind === "savings" || w.kind === "group") {
      body.goalAmount = f.goalAmount || null;
      if (f.goalAmount) body.goalDate = f.goalDate || null;
    }
    if (w.kind === "savings") {
      if (f.lockedUntil !== (w.lockedUntil ?? "")) body.lockedUntil = f.lockedUntil || null;
      body.autosave = f.autosaveAmount ? { amount: f.autosaveAmount, every: f.autosaveEvery } : null;
    }
    if (w.kind === "group") {
      body.contribution = f.contributionAmount ? { amount: f.contributionAmount, every: f.contributionEvery } : null;
      if (owner) body.approvalsNeeded = Number(f.approvalsNeeded);
    }
    if (w.kind === "business" && owner) body.approvalOver = f.approvalOver || null;
    try {
      onDone(await api.patch<SubWallet>(`/api/wallets/${w.id}`, body));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal title="Wallet settings" onClose={onClose} wide>
      <form className="stack" onSubmit={submit}>
        <Field label="Name"><input id="wallet-set-name" className="input" value={f.name} onChange={(e) => set("name")(e.target.value)} maxLength={40} required /></Field>
        <Field label="Colour"><ColorPicker value={f.color} onChange={set("color")} /></Field>
        {(w.kind === "savings" || w.kind === "group") && (
          <div className="grid grid-2">
            <Field label="Goal" hint="Empty for no goal.">
              <input id="wallet-set-goal" className="input num" inputMode="decimal" value={f.goalAmount} onChange={(e) => set("goalAmount")(cleanAmount(e.target.value))} placeholder="No goal" />
            </Field>
            <Field label="By">
              <input id="wallet-set-goal-date" className="input" type="date" value={f.goalDate} onChange={(e) => set("goalDate")(e.target.value)} disabled={!f.goalAmount} />
            </Field>
          </div>
        )}
        {w.kind === "savings" && (
          <>
            <Field label="Locked until" hint={w.locked ? "You can extend the lock, not shorten or remove it." : "Empty for no lock. Once set, a lock can't be shortened or removed."}>
              <input id="wallet-set-lock" className="input" type="date" value={f.lockedUntil} min={w.locked ? w.lockedUntil ?? plus(1) : plus(1)} max={plus(365 * 5)} onChange={(e) => set("lockedUntil")(e.target.value)} />
            </Field>
            <div className="grid grid-2">
              <Field label="Auto-save" hint="Empty to stop auto-saving.">
                <input id="wallet-set-autosave" className="input num" inputMode="decimal" value={f.autosaveAmount} onChange={(e) => set("autosaveAmount")(cleanAmount(e.target.value))} placeholder="Off" />
              </Field>
              <Field label="How often">
                <select id="wallet-set-autosave-every" className="input" value={f.autosaveEvery} onChange={(e) => set("autosaveEvery")(e.target.value as typeof f.autosaveEvery)}>
                  <option value="day">Every day</option>
                  <option value="week">Every week</option>
                  <option value="month">Every month</option>
                </select>
              </Field>
            </div>
          </>
        )}
        {w.kind === "group" && (
          <>
            <div className="grid grid-2">
              <Field label="Contribution" hint="Empty for no regular contribution.">
                <input id="wallet-set-contribution" className="input num" inputMode="decimal" value={f.contributionAmount} onChange={(e) => set("contributionAmount")(cleanAmount(e.target.value))} placeholder="None" />
              </Field>
              <Field label="How often">
                <select id="wallet-set-contribution-every" className="input" value={f.contributionEvery} onChange={(e) => set("contributionEvery")(e.target.value as typeof f.contributionEvery)}>
                  <option value="week">Every week</option>
                  <option value="month">Every month</option>
                </select>
              </Field>
            </div>
            <Field label="Approvals per payout" hint={owner ? "Members are told when this changes." : "Only the owner can change this."}>
              <select id="wallet-set-approvals" className="input" value={f.approvalsNeeded} onChange={(e) => set("approvalsNeeded")(e.target.value)} disabled={!owner}>
                {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            </Field>
          </>
        )}
        {w.kind === "business" && (
          <Field label="Second approval over" hint={owner ? "Empty for no limit. Your team is told when this changes." : "Only the owner can change this."}>
            <input id="wallet-set-approval-over" className="input num" inputMode="decimal" value={f.approvalOver} onChange={(e) => set("approvalOver")(cleanAmount(e.target.value))} placeholder="No limit" disabled={!owner} />
          </Field>
        )}
        <ErrorText error={error} />
        <div className="row" style={{ gap: 8 }}>
          <button className="btn" disabled={busy}>{busy ? "Saving…" : "Save"}</button>
          <button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
        </div>
      </form>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// The crypto wallet
// ---------------------------------------------------------------------------
const CRYPTO_EVENT: Record<string, string> = { bought: "Bought", sold: "Sold", sent: "Sent", received: "Received" };

export function CryptoPage() {
  const toast = useToast();
  const { data, setData, error } = useLoad(() => api.get<CryptoOverview>("/api/wallets/crypto"));
  const [trade, setTrade] = useState<null | { side: "buy" | "sell" | "send"; asset: string }>(null);
  if (error) return <div className="card"><p className="muted" style={{ margin: 0 }}>{error}</p></div>;
  if (!data) return <div className="card skeleton" style={{ height: 240 }} />;
  const held = data.assets.filter((x) => x.balanceMinor > 0);
  return (
    <>
      <div className="page-head">
        <div>
          <Link to="/app/wallet" className="small">← Wallet</Link>
          <h1 style={{ marginTop: 4 }}>Crypto wallet</h1>
          <p className="muted">Buy and sell with money from your main wallet, and send crypto to other Aurex customers instantly.</p>
        </div>
        {data.enabled && <button className="btn" onClick={() => setTrade({ side: "buy", asset: "BTC" })}><Icon.Plus size={16} /> Buy</button>}
      </div>
      {!data.enabled && (
        <div className="banner" role="status">
          <span>Buying crypto isn't available on this server: holding crypto for customers needs a licensed custody partner.{held.length ? " You can still sell what you hold." : ""}</span>
        </div>
      )}
      <div className="grid grid-3" style={{ alignItems: "start" }}>
        <div className="card span-2 stack" style={{ gap: 12 }}>
          <div>
            <div className="stat-label">Total value</div>
            <div className="stat-value">{usd(Number(data.totalUsd))}</div>
          </div>
          <div className="table-wrap">
            <table className="table" data-stack>
              <thead><tr><th>Asset</th><th className="r">Price</th><th className="r">24h</th><th className="r">You hold</th><th className="r">Value</th><th /></tr></thead>
              <tbody>
                {data.assets.map((x) => (
                  <tr key={x.code}>
                    <td><b>{x.code}</b> <span className="faint small">{x.name}</span></td>
                    <td className="r num">{x.priceUsd !== null ? usd(x.priceUsd) : "—"}</td>
                    <td className={`r num ${x.changePct && x.changePct > 0 ? "good" : x.changePct && x.changePct < 0 ? "bad" : ""}`}>{x.changePct !== null && x.priceUsd !== 1 ? pct(x.changePct) : "—"}</td>
                    <td className="r num">{x.balanceMinor > 0 ? holding(x.balance, x.code) : "—"}</td>
                    <td className="r num">{x.valueUsd && x.balanceMinor > 0 ? usd(Number(x.valueUsd)) : "—"}</td>
                    <td className="r">
                      <span className="row" style={{ gap: 4, justifyContent: "flex-end" }}>
                        {data.enabled && <button className="btn ghost sm" onClick={() => setTrade({ side: "buy", asset: x.code })}>Buy</button>}
                        {x.balanceMinor > 0 && <button className="btn ghost sm" onClick={() => setTrade({ side: "sell", asset: x.code })}>Sell</button>}
                        {x.balanceMinor > 0 && data.enabled && <button className="btn ghost sm" onClick={() => setTrade({ side: "send", asset: x.code })}>Send</button>}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="faint xs" style={{ margin: 0 }}>
            {data.prices === "simulated" ? "Prices on this server are simulated, not real market prices." : "Prices are live market prices."} USDT and USDC count as one dollar. Buying and selling carry a {(data.feeBps / 100).toFixed(2).replace(/\.?0+$/, "")}% fee; sending to another Aurex customer is free. Crypto prices move a lot and you can lose money. Crypto isn't covered by safeguarding the way money in your wallet is, and there are no blockchain deposits or withdrawals yet.
          </p>
        </div>
        <div className="card stack" style={{ gap: 10 }}>
          <h2>Activity</h2>
          {data.activity.length === 0 ? <Empty>Nothing yet.</Empty> : (
            <div className="list">
              {data.activity.map((e) => (
                <div className="list-item" key={e.id}>
                  <span className={`tx-icon ${e.kind === "bought" || e.kind === "received" ? "in" : "out"}`}>
                    {e.kind === "bought" || e.kind === "received" ? <Icon.ArrowDown size={16} /> : <Icon.ArrowUp size={16} />}
                  </span>
                  <div className="grow" style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 600 }}>{CRYPTO_EVENT[e.kind] ?? e.kind} {e.amount && e.asset ? holding(e.amount, e.asset) : ""}</div>
                    <div className="faint small">{e.message ? `${e.message} · ` : ""}{timeAgo(e.createdAt)}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
      {trade && (
        <CryptoDialog
          data={data}
          side={trade.side}
          asset={trade.asset}
          onClose={() => setTrade(null)}
          onDone={(next, message) => {
            setData(next);
            setTrade(null);
            toast(message);
          }}
        />
      )}
    </>
  );
}

function CryptoDialog({ data, side: initialSide, asset: initialAsset, onClose, onDone }: { data: CryptoOverview; side: "buy" | "sell" | "send"; asset: string; onClose: () => void; onDone: (d: CryptoOverview, message: string) => void }) {
  const { user } = useAuth();
  const [side, setSide] = useState(initialSide);
  const [asset, setAsset] = useState(initialAsset);
  const [currency, setCurrency] = useState(user?.defaultCurrency ?? "USD");
  const [amount, setAmount] = useState("");
  const [to, setTo] = useState("");
  const [note, setNote] = useState("");
  const [quote, setQuote] = useState<CryptoQuote | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [key] = useState(() => crypto.randomUUID());
  const info = data.assets.find((x) => x.code === asset)!;
  const sides = (data.enabled ? ["buy", "sell", "send"] : ["sell"]) as ("buy" | "sell" | "send")[];

  async function getQuote() {
    setError(null);
    setQuote(null);
    if (side === "send" || !Number(amount || info.balance)) return;
    try {
      setQuote(await api.get<CryptoQuote>(`/api/wallets/crypto/quote?side=${side}&asset=${asset}&currency=${currency}&amount=${encodeURIComponent(amount || info.balance)}`));
    } catch (err) {
      setError((err as Error).message);
    }
  }
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (side === "buy") onDone(await api.post<CryptoOverview>("/api/wallets/crypto/buy", { asset, currency, amount, idempotencyKey: key }), `Bought ${asset}`);
      else if (side === "sell") onDone(await api.post<CryptoOverview>("/api/wallets/crypto/sell", { asset, currency, amount: amount || undefined, idempotencyKey: key }), `Sold ${asset}`);
      else onDone(await api.post<CryptoOverview>("/api/wallets/crypto/send", { to: to.trim(), asset, amount, note: note.trim() || undefined, idempotencyKey: key }), `Sent ${amount} ${asset}`);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const choose = (fn: () => void) => { fn(); setQuote(null); };
  return (
    <Modal title={side === "buy" ? `Buy ${asset}` : side === "sell" ? `Sell ${asset}` : `Send ${asset}`} onClose={onClose}>
      <form className="stack" onSubmit={submit}>
        {sides.length > 1 && (
          <div className="seg" role="radiogroup" aria-label="What to do">
            {sides.map((s) => <button key={s} type="button" role="radio" aria-checked={side === s} className={side === s ? "on" : ""} onClick={() => choose(() => { setSide(s); setAmount(""); })}>{s === "buy" ? "Buy" : s === "sell" ? "Sell" : "Send"}</button>)}
          </div>
        )}
        <div className="grid grid-2">
          <Field label="Asset">
            <select id="crypto-asset" className="input" value={asset} onChange={(e) => choose(() => setAsset(e.target.value))}>
              {data.assets.filter((x) => side === "buy" || x.balanceMinor > 0 || x.code === asset).map((x) => <option key={x.code} value={x.code}>{x.code} · {x.name}</option>)}
            </select>
          </Field>
          {side !== "send" && (
            <Field label={side === "buy" ? "Pay from" : "Get paid in"}>
              <CurrencySelect value={currency} onChange={(v) => choose(() => setCurrency(v))} />
            </Field>
          )}
        </div>
        {side === "send" && (
          <Field label="To" hint="Their @handle, email or Aurex account number. It arrives in their crypto wallet straight away.">
            <input id="crypto-to" className="input" value={to} onChange={(e) => setTo(e.target.value)} required autoComplete="off" placeholder="@handle" />
          </Field>
        )}
        <Field
          label={side === "buy" ? `Spend (${currency})` : `Amount (${asset})`}
          hint={side === "buy" ? `From your main ${currency} wallet, fee included.` : `You hold ${holding(info.balance, asset)}.${side === "sell" ? " Leave empty to sell it all." : ""}`}
        >
          <input id="crypto-amount" className="input num" inputMode="decimal" value={amount} onChange={(e) => { setAmount(cleanAmount(e.target.value)); setQuote(null); }} onBlur={() => void getQuote()} required={side !== "sell"} placeholder={side === "sell" ? info.balance : "0.00"} />
        </Field>
        {side === "send" && (
          <Field label="Note (optional)"><input id="crypto-note" className="input" value={note} onChange={(e) => setNote(e.target.value)} maxLength={140} /></Field>
        )}
        {quote && (
          <dl className="kv" style={{ margin: 0 }}>
            <div><span>Price</span><strong>{usd(quote.priceUsd)}</strong></div>
            <div><span>{side === "buy" ? "You get" : "You sell"}</span><strong>{holding(quote.quantity, quote.asset)}</strong></div>
            <div><span>Fee</span><strong>{money(quote.fee, quote.currency)}</strong></div>
            <div><span>{side === "buy" ? "You pay" : "You receive"}</span><strong>{money(quote.amount, quote.currency)}</strong></div>
          </dl>
        )}
        {side !== "send" && !quote && <button type="button" className="btn ghost sm" style={{ alignSelf: "flex-start" }} onClick={() => void getQuote()}>Get a quote</button>}
        {quote && <p className="faint xs" style={{ margin: 0 }}>The price can move before you confirm; you get the price at that moment.</p>}
        <ErrorText error={error} />
        <button className="btn" disabled={busy || (side !== "sell" && !Number(amount)) || (side === "send" && !to.trim())} style={{ alignSelf: "flex-start" }}>
          {busy ? "Working…" : side === "buy" ? `Buy ${asset}` : side === "sell" ? `Sell ${amount ? `${amount} ` : "all "}${asset}` : `Send ${asset}`}
        </button>
      </form>
    </Modal>
  );
}

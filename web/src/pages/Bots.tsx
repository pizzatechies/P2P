import { Link } from "react-router-dom";
import { Icon } from "../components/icons";
import { useAuth } from "../state";

interface Bot {
  name: string;
  markets: string;
  /** Who it suits: how much setup and coding it needs. */
  skill: string;
  ai?: string;
  about: string;
  note?: string;
  links: { label: string; href: string }[];
}

/**
 * Free trading bots: open-source software people install and run themselves. Aurex doesn't make,
 * check or support any of them, and none of them connects to Aurex; the page says so.
 */
const BOTS: Bot[] = [
  {
    name: "Freqtrade",
    markets: "Crypto",
    skill: "Some Python",
    ai: "FreqAI machine learning",
    about: "Free, open-source crypto bot with backtesting, a dry-run mode that uses no real money, and FreqAI for strategies that learn from data. Works with many large exchanges.",
    links: [
      { label: "Website", href: "https://www.freqtrade.io" },
      { label: "FreqAI", href: "https://www.freqtrade.io/en/stable/freqai/" },
      { label: "Code", href: "https://github.com/freqtrade/freqtrade" },
    ],
  },
  {
    name: "OctoBot",
    markets: "Crypto",
    skill: "Beginners: web interface",
    ai: "Strategies can use AI models",
    about: "Open-source bot you install yourself and run from a web page, with ready-made strategies, including some that ask an AI model for its view.",
    note: "The self-hosted version is free; its cloud plans are paid.",
    links: [
      { label: "Website", href: "https://www.octobot.cloud" },
      { label: "Code", href: "https://github.com/Drakkar-Software/OctoBot" },
    ],
  },
  {
    name: "Hummingbot",
    markets: "Crypto",
    skill: "Developers",
    about: "Open-source framework for market-making and arbitrage bots on many centralised and decentralised exchanges.",
    links: [
      { label: "Website", href: "https://hummingbot.org" },
      { label: "Code", href: "https://github.com/hummingbot/hummingbot" },
    ],
  },
  {
    name: "Jesse",
    markets: "Crypto",
    skill: "Some Python",
    about: "Python framework for researching, backtesting and running crypto strategies, with a simple way to write them.",
    note: "The open-source core is free; some extras are paid.",
    links: [
      { label: "Website", href: "https://jesse.trade" },
      { label: "Code", href: "https://github.com/jesse-ai/jesse" },
    ],
  },
  {
    name: "Lumibot",
    markets: "Stocks, options, crypto",
    skill: "Some Python",
    about: "Python library for trading bots on brokers such as Alpaca and Interactive Brokers, with backtesting on past prices.",
    links: [
      { label: "Docs", href: "https://lumibot.lumiwealth.com" },
      { label: "Code", href: "https://github.com/Lumiwealth/lumibot" },
    ],
  },
  {
    name: "LEAN",
    markets: "Stocks, options, futures, forex, crypto",
    skill: "Developers: Python or C#",
    about: "The open-source engine behind QuantConnect. Run it free on your own computer for backtests and live trading through many brokers.",
    note: "QuantConnect's website, which runs LEAN for you, has free and paid plans.",
    links: [
      { label: "Website", href: "https://www.lean.io" },
      { label: "Code", href: "https://github.com/QuantConnect/Lean" },
      { label: "QuantConnect", href: "https://www.quantconnect.com" },
    ],
  },
  {
    name: "NautilusTrader",
    markets: "Many markets",
    skill: "Professional developers",
    about: "High-performance open-source trading platform: the same strategy code runs in backtests and live.",
    links: [
      { label: "Website", href: "https://nautilustrader.io" },
      { label: "Code", href: "https://github.com/nautechsystems/nautilus_trader" },
    ],
  },
];

/** AI research projects: for learning how AI trading works, not ready-made bots. */
const RESEARCH: Bot[] = [
  {
    name: "TradingAgents",
    markets: "Stocks",
    skill: "Some Python",
    ai: "AI agents (needs an AI key)",
    about: "A team of AI agents (analysts, bull and bear researchers, a trader and a risk manager) debate each trade before deciding.",
    links: [{ label: "Code", href: "https://github.com/TauricResearch/TradingAgents" }],
  },
  {
    name: "FinRL",
    markets: "Stocks, crypto",
    skill: "Python and machine learning",
    ai: "Deep reinforcement learning",
    about: "Teaches an AI to trade by trial and error on past prices. From the AI4Finance Foundation, with tutorials.",
    links: [
      { label: "Docs", href: "https://finrl.readthedocs.io" },
      { label: "Code", href: "https://github.com/AI4Finance-Foundation/FinRL" },
    ],
  },
  {
    name: "Qlib",
    markets: "Stocks",
    skill: "Python and machine learning",
    ai: "Machine-learning models",
    about: "Microsoft's open-source platform for AI investment research: market data, models and backtests in one place.",
    links: [
      { label: "Docs", href: "https://qlib.readthedocs.io" },
      { label: "Code", href: "https://github.com/microsoft/qlib" },
    ],
  },
];

function BotCard({ bot }: { bot: Bot }) {
  return (
    <div className="card stack" style={{ gap: 8 }}>
      <h3 style={{ margin: 0 }}>{bot.name}</h3>
      <div className="row wrap" style={{ gap: 6 }}>
        <span className="pill">{bot.markets}</span>
        {bot.ai && <span className="pill brand"><Icon.Sparkle size={12} /> {bot.ai}</span>}
        <span className="pill">{bot.skill}</span>
      </div>
      <p className="small" style={{ margin: 0 }}>{bot.about}</p>
      {bot.note && <p className="faint small" style={{ margin: 0 }}>{bot.note}</p>}
      <div className="row wrap" style={{ gap: 6, marginTop: "auto" }}>
        {bot.links.map((l) => (
          <a key={l.href} className="btn ghost sm" href={l.href} target="_blank" rel="noopener noreferrer">{l.label} ↗</a>
        ))}
      </div>
    </div>
  );
}

export function BotsPage() {
  const { meta } = useAuth();
  const autopilotPro = Boolean(meta?.pro);
  const own = [
    { to: "/app/trading", title: "AI trading analyst", body: "Ask an AI model, or the offline rules, for a buy, sell or hold view on a stock, crypto or future, with its reasons.", tag: "Free" },
    {
      to: "/app/trading",
      title: "Autopilot",
      body: "Lets AI trade for you inside limits you set: which markets, how often and how much.",
      tag: autopilotPro ? "Aurex Pro" : "Free",
    },
    { to: "/app/learn", title: "Demo account", body: "Test any bot or strategy with virtual money before risking real money.", tag: "Free" },
    { to: "/app/ai", title: "AI Hub", body: "Talk a strategy through with AI models, or compare their answers side by side.", tag: "Free" },
  ];
  return (
    <>
      <div className="page-head">
        <div>
          <h1>Free trading bots</h1>
          <p className="muted">The AI trading tools in Aurex, and free open-source bots you can run yourself.</p>
        </div>
      </div>

      <div className="card stack" style={{ gap: 8, marginBottom: 16, borderColor: "var(--warn)" }}>
        <div className="row" style={{ gap: 8 }}>
          <span className="pill warn">Read first</span>
          <strong>No bot can promise you profit</strong>
        </div>
        <ul className="small" style={{ margin: 0, paddingLeft: 18, display: "grid", gap: 4 }}>
          <li>Every bot, AI or not, loses money at times, and many lose money overall when markets change.</li>
          <li>"AI trading bots" sold on WhatsApp, Telegram or TikTok that promise daily returns, or ask you to send money to join, are almost always scams. Real free bots are software you install and control yourself.</li>
          <li>Try a bot in its practice or dry-run mode first, with virtual money.</li>
          <li>If a bot asks for an exchange API key, make one that can trade but can't withdraw.</li>
          <li>The bots below connect to other exchanges and brokers, not to Aurex. Aurex didn't make them, hasn't checked them and can't support them.</li>
        </ul>
      </div>

      <h2 style={{ margin: "8px 0 12px" }}>Built into Aurex</h2>
      <div className="grid grid-2" style={{ marginBottom: 24 }}>
        {own.map((o) => (
          <Link key={o.title} to={o.to} className="card stack" style={{ gap: 6, color: "inherit", textDecoration: "none" }}>
            <div className="row between" style={{ gap: 8 }}>
              <h3 style={{ margin: 0 }}>{o.title}</h3>
              <span className={`pill ${o.tag === "Free" ? "good" : "brand"}`}>{o.tag}</span>
            </div>
            <p className="small muted" style={{ margin: 0 }}>{o.body}</p>
          </Link>
        ))}
      </div>

      <h2 style={{ margin: "8px 0 4px" }}>Free open-source bots</h2>
      <p className="muted small" style={{ margin: "0 0 12px" }}>Free to download and run on your own computer or server. Most need some setup, and some need coding.</p>
      <div className="grid grid-3" style={{ marginBottom: 24 }}>
        {BOTS.map((b) => <BotCard key={b.name} bot={b} />)}
      </div>

      <h2 style={{ margin: "8px 0 4px" }}>AI research projects</h2>
      <p className="muted small" style={{ margin: "0 0 12px" }}>For learning how AI trading works. These are experiments, not ready-made bots.</p>
      <div className="grid grid-3" style={{ marginBottom: 16 }}>
        {RESEARCH.map((b) => <BotCard key={b.name} bot={b} />)}
      </div>

      <p className="faint small">Education, not financial advice. Trading carries risk: you can lose money, and with futures more than you put in.</p>
    </>
  );
}

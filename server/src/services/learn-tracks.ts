import type { Lesson } from "./learn.js";

/**
 * Lessons beyond the core six: stocks, crypto, futures and "Building profit". They're optional (the
 * real-account upgrade counts only the core lessons). Facts and examples match the demo account:
 * futures use the same contract sizes and margin rates as services/trading/instruments.ts.
 */

export const STOCK_LESSONS: Lesson[] = [
  {
    id: "stocks-valuation",
    track: "stocks",
    optional: true,
    title: "Valuing a company: earnings and P/E",
    minutes: 5,
    summary: "Profit, the P/E ratio, and why cheap isn't always good.",
    sections: [
      {
        heading: "What drives a share price over years",
        body: [
          "Over months and years, share prices tend to follow a company's profits. A company whose earnings grow 15% a year for a decade is likely to be worth far more at the end of it. One whose profits shrink usually isn't, whatever the chart did along the way.",
          "Revenue is the money coming in from sales. Net income (profit, or earnings) is what's left after every cost and tax. Earnings per share (EPS) is that profit divided by the number of shares.",
        ],
      },
      {
        heading: "The P/E ratio",
        body: [
          "The price-to-earnings ratio is the share price divided by earnings per share. A $50 share with $2.50 of earnings per share has a P/E of 20: investors pay $20 for each $1 of yearly profit.",
          "A high P/E means investors expect fast growth. A low P/E means they expect little, or see risk. Compare a P/E with similar companies and with the company's own history, not with the whole market.",
        ],
      },
      {
        heading: "Cheap can be cheap for a reason",
        body: [
          "A low P/E isn't automatically a bargain. Profits may be about to fall, the company may carry heavy debt, or its industry may be shrinking. A stock that looks cheap and keeps getting cheaper is called a value trap.",
          "Check three things before calling a stock cheap: are sales and profits growing, is debt manageable compared with profits, and does the business produce real cash (free cash flow), not just accounting profit?",
        ],
      },
    ],
    quiz: [
      { question: "A share costs $60 and the company earned $3 per share last year. What's the P/E?", options: ["3", "20", "180"], answer: 1, explain: "$60 ÷ $3 = 20. Investors pay $20 for each $1 of yearly profit." },
      { question: "Over many years, what tends to drive a share price most?", options: ["The company's profits", "How often it's mentioned online", "The day of the week"], answer: 0, explain: "In the long run, prices tend to follow earnings." },
      { question: "A very low P/E most likely means…", options: ["The stock is certain to rise", "The company has no debt", "Investors expect little growth or see risk"], answer: 2, explain: "Low expectations are sometimes right. Find out why before buying." },
      { question: "What is a value trap?", options: ["A limit order that never fills", "A fee for selling early", "A stock that looks cheap but keeps falling because the business is getting worse"], answer: 2, explain: "Cheap stocks can stay cheap, or get cheaper, when the business is declining." },
      { question: "Free cash flow is…", options: ["Cash the business produces after paying for its investments", "Money the company borrows", "The share price times the number of shares"], answer: 0, explain: "Real cash coming in is harder to dress up than accounting profit." },
    ],
  },
  {
    id: "stocks-earnings-news",
    track: "stocks",
    optional: true,
    title: "Earnings, news and price gaps",
    minutes: 4,
    summary: "Why prices jump on results, and how to handle event risk.",
    sections: [
      {
        heading: "Earnings season",
        body: [
          "US companies report results every quarter. Each report is compared with what analysts expected. Beating or missing expectations, and what the company says about the coming months (its guidance), often moves the price more than the results themselves.",
          "Reports usually come out before the market opens or after it closes, so the price can gap: open far above or below the last close.",
        ],
      },
      {
        heading: "Gaps jump over stop-losses",
        body: [
          "A stop-loss can't protect you inside a gap. If your stop is at $95 and the stock opens at $80 after bad news, your sell fills near $80, not $95.",
          "So hold a smaller position through earnings, or close it before the report. Check the report date before you buy.",
        ],
      },
      {
        heading: "Trading the news",
        body: [
          "By the time news reaches you, the price has usually moved. Buying after a big jump often means buying from people who got in earlier. Let the price settle, and let your plan, not the headline, decide.",
          "Some events move the whole market: interest-rate decisions by the US Federal Reserve, inflation (CPI) figures and the monthly US jobs report.",
        ],
      },
    ],
    quiz: [
      { question: "Why can a stock open far below yesterday's close after earnings?", options: ["Results came out while the market was closed", "Exchanges lower prices every quarter", "Gaps only happen in crypto"], answer: 0, explain: "Results released outside market hours are priced in at the next open." },
      { question: "Your stop is at $95. Bad news comes overnight and the stock opens at $80. Roughly where does the stop sell?", options: ["$95", "It doesn't sell", "Near $80"], answer: 2, explain: "The stop triggers at the first price available, which is the gapped open." },
      { question: "What often moves a price most on earnings day?", options: ["The design of the report", "Results and guidance compared with expectations", "The number of shareholders"], answer: 1, explain: "Markets react to surprises, good or bad." },
      { question: "A sensible way to handle a coming earnings report is…", options: ["Double your position", "Hold a smaller position, or close it before the report", "Remove your stop-loss"], answer: 1, explain: "Smaller size limits the damage a gap can do." },
      { question: "Which of these can move the whole market?", options: ["A company changing its logo", "One shareholder selling 10 shares", "A Federal Reserve interest-rate decision"], answer: 2, explain: "Interest rates affect what every company and investment is worth." },
    ],
  },
  {
    id: "stocks-portfolio",
    track: "stocks",
    optional: true,
    title: "Building a portfolio: sectors, funds and rebalancing",
    minutes: 5,
    summary: "Spread risk, add money regularly and keep your mix on target.",
    sections: [
      {
        heading: "Sectors move together",
        body: [
          "Stocks in the same sector (technology, banks, energy, healthcare) tend to move together. Owning five chip makers isn't really diversified: one bad week for chips hits them all.",
          "Mix sectors, and consider broad index funds. SPY tracks the 500 large US companies in the S&P 500. QQQ tracks the Nasdaq-100, the 100 largest non-financial companies listed on Nasdaq.",
        ],
      },
      {
        heading: "Adding money regularly",
        body: [
          "Dollar-cost averaging means investing the same amount on a schedule, say $100 every month, whatever the price. You buy more shares when prices are low and fewer when they're high, and you never have to guess the perfect moment.",
          "Over long periods, regular investing in a broad, low-cost fund has been one of the most reliable ways for ordinary people to build wealth. The US market has returned roughly 10% a year on average over the long run, but with years of 20–40% falls along the way. Past returns don't guarantee future ones.",
        ],
      },
      {
        heading: "Rebalancing",
        body: [
          "Say you plan 60% stocks and 40% bonds (loans to governments and companies that pay interest). After a strong year, stocks might be 70%. Rebalancing means selling some of what grew and buying what lagged to get back to 60/40. It makes you trim winners and buy low by rule, not by feeling.",
        ],
      },
      {
        heading: "Core and satellite",
        body: [
          "Many investors keep most of their money in a diversified core (index funds held for years) and trade only a small satellite part actively. Losses in the satellite can't then sink the whole plan.",
        ],
      },
    ],
    quiz: [
      { question: "Which portfolio is most diversified?", options: ["Five chip-making companies", "An S&P 500 fund plus a few stocks from different sectors", "One company you like a lot"], answer: 1, explain: "Different sectors and a broad fund spread the risk." },
      { question: "Dollar-cost averaging means…", options: ["Investing a fixed amount on a regular schedule", "Buying only after a 10% drop", "Converting dollars to another currency"], answer: 0, explain: "A fixed amount on a schedule removes the need to time the market." },
      { question: "Your plan is 60% stocks and 40% bonds, and stocks have grown to 70%. Rebalancing means…", options: ["Buying more stocks", "Never changing anything", "Selling some stocks and buying bonds to get back to 60/40"], answer: 2, explain: "Rebalancing returns the mix to your plan by trimming what grew." },
      { question: "In a core-and-satellite approach, the actively traded part is…", options: ["Most of your money", "Borrowed money", "A small part, so losses there can't sink the plan"], answer: 2, explain: "Keeping the trading part small protects the long-term core." },
      { question: "The long-run average US stock return of roughly 10% a year…", options: ["Is guaranteed every year", "Came with some years of large falls, and isn't guaranteed", "Only applies to crypto"], answer: 1, explain: "Averages hide bad years, and the future may differ from the past." },
    ],
  },
  {
    id: "stocks-dividends-compounding",
    track: "stocks",
    optional: true,
    title: "Dividends and compounding",
    minutes: 4,
    summary: "How reinvested returns snowball, and the rule of 72.",
    sections: [
      {
        heading: "Dividends",
        body: [
          "Some companies pay part of their profit to shareholders as dividends, often every quarter. The dividend yield is the yearly dividend divided by the price: $2 a year on a $50 share is a 4% yield.",
          "A yield far above similar companies can be a warning. The price may have fallen because investors expect the dividend to be cut.",
        ],
      },
      {
        heading: "Compounding",
        body: [
          "Compounding means earning returns on your earlier returns. $1,000 growing 8% a year becomes $1,080 after one year, about $2,160 after ten and about $10,000 after thirty.",
          "The rule of 72 gives a quick estimate: divide 72 by the yearly return to get the years it takes to double. At 8% money doubles in about 9 years; at 6%, about 12.",
        ],
      },
      {
        heading: "What breaks compounding",
        body: [
          "Big losses, high fees and taking money out early. A 2% yearly fee looks small, but over 30 years at 8% it takes roughly 40% of your final balance.",
          "Reinvesting dividends (buying more shares with them) keeps the snowball rolling.",
        ],
      },
    ],
    quiz: [
      { question: "A $40 share pays $1.60 a year in dividends. What's the yield?", options: ["4%", "1.6%", "25%"], answer: 0, explain: "$1.60 ÷ $40 = 0.04, or 4%." },
      { question: "Using the rule of 72, how long does money take to double at 9% a year?", options: ["About 4 years", "About 8 years", "About 72 years"], answer: 1, explain: "72 ÷ 9 = 8 years." },
      { question: "A dividend yield far above similar companies may mean…", options: ["Free money with no risk", "The company has no shareholders", "The market expects the dividend to be cut"], answer: 2, explain: "A falling price pushes the yield up, often for a reason." },
      { question: "Which hurts compounding most over 30 years?", options: ["Reinvesting dividends", "A high yearly fee", "Holding a diversified fund"], answer: 1, explain: "Fees come out every year, and the money they take can't compound." },
      { question: "Compounding means…", options: ["Paying tax twice", "Trading more often", "Earning returns on your earlier returns"], answer: 2, explain: "Returns on returns are what make long holding periods powerful." },
    ],
  },
  {
    id: "stocks-swing-setups",
    track: "stocks",
    optional: true,
    title: "Swing trading: trends, support and breakouts",
    minutes: 6,
    summary: "Common setups for trades lasting days to weeks, with the exit planned first.",
    sections: [
      {
        heading: "Trade with the trend",
        body: [
          "Swing traders hold for days or weeks. The most common rule is to trade in the direction of the main trend: look for buys when the price is above a rising 50-day moving average, and stay out when it's below a falling one.",
        ],
      },
      {
        heading: "Support and resistance",
        body: [
          "Support is a price area where buyers have stepped in before; resistance is where sellers have. They're zones, not exact lines. A stock that bounces off the same support several times shows buyers defending it.",
        ],
      },
      {
        heading: "Two classic setups",
        body: [
          "The pullback: in an uptrend, wait for the price to dip back towards support or the moving average, then buy when it starts to turn up. The stop goes just below that support.",
          "The breakout: the price pushes above resistance on higher volume than usual. The stop goes back below the old resistance. Many breakouts fail, which is why the stop matters.",
        ],
      },
      {
        heading: "Plan every trade the same way",
        body: [
          "Before you buy, write down the entry, the stop, the target and the size. If the distance to the target isn't at least about twice the distance to the stop, many traders skip the trade. The Building profit lessons show why.",
        ],
      },
    ],
    quiz: [
      { question: "A trend-following swing trader looks for buys when the price is…", options: ["Below a falling 50-day average", "Above a rising 50-day average", "Exactly at yesterday's close"], answer: 1, explain: "Buying in the direction of the trend puts the odds on your side." },
      { question: "Support is…", options: ["A price area where buyers have stepped in before", "A floor the price can never break", "The broker's helpdesk"], answer: 0, explain: "Support is where demand has shown up before. It can still break." },
      { question: "In a pullback buy, where does the stop usually go?", options: ["Far above the entry", "There's no stop", "Just below the support the price bounced from"], answer: 2, explain: "If support breaks, the idea was wrong, so that's where you get out." },
      { question: "A breakout is more convincing when…", options: ["Volume is higher than usual", "Hardly anyone is trading", "It happens on a holiday"], answer: 0, explain: "Strong volume shows real buying behind the move." },
      { question: "Your stop is $2 below the entry and your target only $1 above it. Many traders would…", options: ["Double the size", "Skip it: the possible reward is smaller than the risk", "Move the stop further away"], answer: 1, explain: "Risking $2 to make $1 needs a very high win rate to pay off." },
    ],
  },
];

export const CRYPTO_LESSONS: Lesson[] = [
  {
    id: "crypto-value",
    track: "crypto",
    optional: true,
    title: "What gives a coin value?",
    minutes: 5,
    summary: "Bitcoin, Ether, stablecoins, and the supply numbers to check.",
    sections: [
      {
        heading: "Bitcoin",
        body: [
          "Bitcoin's rules cap its supply at 21 million coins. New coins come from mining, and roughly every four years the reward for mining halves (the halving; the most recent was in April 2024). Supporters see it as digital gold, and its price comes from demand for that idea.",
        ],
      },
      {
        heading: "Ether and platforms",
        body: [
          "Ethereum is a network that runs programs (smart contracts) for things like stablecoins, lending and NFTs. Ether pays the fees to use it, so its value is tied to how much the network is used. It has no fixed maximum supply.",
        ],
      },
      {
        heading: "Stablecoins",
        body: [
          "USDC and USDT aim to stay at $1, backed by cash and short-term government debt. They're for holding and moving dollars, not for profit. The backing matters: in 2022 the TerraUSD stablecoin, which relied on an algorithm instead of reserves, lost its peg and collapsed to almost nothing.",
        ],
      },
      {
        heading: "Check the supply before you buy",
        body: [
          "Market value (market cap) = price × coins in circulation. A coin at $0.01 isn't cheap if there are 500 billion of them: that's $5 billion.",
          "Also check how many more coins will be released (token unlocks). New supply arriving on the market can push the price down.",
        ],
      },
    ],
    quiz: [
      { question: "What is Bitcoin's maximum supply?", options: ["Unlimited", "21 million coins", "1 billion coins"], answer: 1, explain: "Bitcoin's rules cap the supply at 21 million." },
      { question: "A coin costs $0.01 and there are 500 billion in circulation. Its market cap is…", options: ["$5 billion", "$500 million", "$0.01"], answer: 0, explain: "$0.01 × 500 billion = $5 billion. A low price per coin doesn't make it cheap." },
      { question: "What are stablecoins such as USDC designed to do?", options: ["Double every year", "Track the price of Bitcoin", "Stay at $1"], answer: 2, explain: "They're built to hold a steady dollar value." },
      { question: "A large token unlock coming soon could…", options: ["Guarantee a price rise", "Add supply and push the price down", "Close the market"], answer: 1, explain: "More coins for sale with the same demand tends to lower the price." },
      { question: "What happened to TerraUSD in 2022?", options: ["It lost its $1 peg and collapsed", "It became the largest coin", "It was converted to gold"], answer: 0, explain: "Without solid reserves, the peg failed and the coin collapsed." },
    ],
  },
  {
    id: "crypto-volatility",
    track: "crypto",
    optional: true,
    title: "Trading crypto's big swings",
    minutes: 5,
    summary: "Smaller positions, wider stops, and why Bitcoin moves the rest.",
    sections: [
      {
        heading: "Size for the volatility",
        body: [
          "Bitcoin often moves 3–5% in a day, and smaller coins 10% or more. A stop 2% away on a coin that routinely swings 8% will be hit by normal noise.",
          "So use a wider stop and a smaller position, keeping the same money at risk. Risking $100 with a stop 10% away means a $1,000 position, not $5,000.",
        ],
      },
      {
        heading: "Measure normal movement",
        body: [
          "The average true range (ATR) is the average size of a day's move. A stop one and a half to two ATRs away stays outside everyday noise. If your chart doesn't show ATR, look at the size of recent daily candles.",
        ],
      },
      {
        heading: "Bitcoin leads",
        body: [
          "Most coins move with Bitcoin. When it falls hard, nearly everything falls with it, so ten different coins is far less diversified than it looks.",
        ],
      },
      {
        heading: "Thin markets, nights and weekends",
        body: [
          "Small coins can have few buyers. A large order moves the price against you (slippage), and in a crash you may not be able to sell near your stop.",
          "Crypto trades through nights and weekends, when fewer people trade and sharp moves can happen while you're away.",
        ],
      },
    ],
    quiz: [
      { question: "You'll risk $100 and your stop is 10% below the entry. What position size fits?", options: ["$100", "$1,000", "$10,000"], answer: 1, explain: "$100 ÷ 10% = $1,000." },
      { question: "Why does a very tight stop often fail in crypto?", options: ["Crypto doesn't allow stop-losses", "Exchanges ban tight stops", "Normal daily swings hit it"], answer: 2, explain: "Stops need to sit outside the coin's everyday movement." },
      { question: "ATR (average true range) measures…", options: ["The number of coins in circulation", "The average size of a day's move", "The exchange's fee"], answer: 1, explain: "ATR tells you how much a market normally moves." },
      { question: "Owning ten different smaller coins is…", options: ["Less diversified than it looks, because most coins follow Bitcoin", "Fully diversified", "Risk-free"], answer: 0, explain: "When Bitcoin falls, most coins fall with it." },
      { question: "In a small coin with few buyers, a big sell order…", options: ["Fills exactly at the last price", "Is always refused", "Can push the price down as it fills (slippage)"], answer: 2, explain: "Thin markets move against large orders." },
    ],
  },
  {
    id: "crypto-safety",
    track: "crypto",
    optional: true,
    title: "Keeping crypto safe: wallets and scams",
    minutes: 5,
    summary: "Recovery phrases, exchange risk, and the scams that target traders.",
    sections: [
      {
        heading: "Who holds the keys",
        body: [
          "Coins are controlled by private keys. On an exchange, the exchange holds them for you, and if it fails, as FTX did in 2022, customers can lose access to their coins. In your own wallet you hold them, usually as a 12- or 24-word recovery phrase.",
        ],
      },
      {
        heading: "Your recovery phrase is the money",
        body: [
          "Anyone with your recovery phrase can take everything. Write it on paper and keep it offline. Never type it into a website, a chat or a form, and never give it to 'support'.",
          "Aurex never asks for it. Web3 wallets in Aurex are watch-only and refuse anything that looks like a recovery phrase.",
        ],
      },
      {
        heading: "Common scams",
        body: [
          "Promises of guaranteed or fixed daily returns. 'Send 1 coin, get 2 back' giveaways using famous names. Fake support agents in direct messages.",
          "Pump-and-dumps, where a group hypes a small coin and then sells to the people who bought the hype. Look-alike addresses: check the whole address before you send, not just the first and last few characters. Crypto transfers can't be reversed.",
        ],
      },
      {
        heading: "Before you buy a new coin",
        body: [
          "Check who built it, whether its code has been audited, how much of the supply the founders hold, and whether you could actually sell it. Some scam tokens let you buy but not sell.",
        ],
      },
    ],
    quiz: [
      { question: "Someone from 'support' asks for your 12-word recovery phrase to fix your account. You…", options: ["Send it, since they're support", "Send only half the words", "Refuse: anyone with the phrase can take your coins"], answer: 2, explain: "No real support team ever needs your recovery phrase." },
      { question: "What happened to many FTX customers in 2022?", options: ["They lost access to coins the exchange held for them", "They got double their coins back", "Nothing; exchanges can't fail"], answer: 0, explain: "Coins held by an exchange are only as safe as the exchange." },
      { question: "An investment promises a guaranteed 2% every day. It's most likely…", options: ["A great deal", "A scam", "A stablecoin"], answer: 1, explain: "Guaranteed high returns are the classic sign of a scam." },
      { question: "Before sending crypto, you should check…", options: ["Only the first four characters of the address", "Nothing; transfers can be reversed", "The whole address"], answer: 2, explain: "Scammers create look-alike addresses, and transfers can't be undone." },
      { question: "In a pump-and-dump, who usually loses?", options: ["The people who buy after the hype", "The organisers", "Nobody"], answer: 0, explain: "The organisers sell into the buying they created." },
    ],
  },
  {
    id: "crypto-cycles",
    track: "crypto",
    optional: true,
    title: "Crypto cycles, buying in stages and taking profit",
    minutes: 4,
    summary: "Booms, 75–85% falls, and planning your exits on the way up.",
    sections: [
      {
        heading: "Boom and bust",
        body: [
          "Crypto has moved in large cycles. Bitcoin fell roughly 75–85% from its peaks in 2018 and 2022 before recovering, and many smaller coins never recovered at all. Plan for a fall that size before you buy.",
        ],
      },
      {
        heading: "Buying in stages",
        body: [
          "Buying a fixed amount on a schedule (dollar-cost averaging) smooths out the swings and avoids putting everything in at a top. It suits coins you'd be happy to hold for years, with money you can afford to lose.",
        ],
      },
      {
        heading: "Taking profit in stages",
        body: [
          "Gains can vanish fast. Many traders sell in stages as a coin rises, for example a quarter at each target, or use a trailing stop that moves up with the price and sells if it falls back by a set amount.",
          "Locking in some profit makes it easier to hold the rest calmly. Don't count on the past four-year pattern repeating; markets change.",
        ],
      },
    ],
    quiz: [
      { question: "Roughly how far did Bitcoin fall from its 2021 peak to its 2022 low?", options: ["About 10%", "It didn't fall", "About 75%"], answer: 2, explain: "It fell from about $69,000 to about $15,500, roughly 77%." },
      { question: "Taking profit in stages means…", options: ["Selling parts of a position at different targets as the price rises", "Never selling", "Selling everything at the first 1% gain"], answer: 0, explain: "Selling in parts locks in some gains while keeping some upside." },
      { question: "A trailing stop…", options: ["Stays fixed forever", "Moves up as the price rises and sells if it falls back by a set amount", "Buys more as the price falls"], answer: 1, explain: "It protects gains without capping how far a winner can run." },
      { question: "Dollar-cost averaging into crypto works best…", options: ["With money you need next week", "Using borrowed money", "In coins you'd hold for years, with money you can afford to lose"], answer: 2, explain: "Averaging in needs time, and crypto can fall a long way." },
      { question: "Will the four-year Bitcoin cycle always repeat?", options: ["No: past patterns may not repeat", "Yes, it's guaranteed", "Only on weekends"], answer: 0, explain: "Patterns in the past are no promise about the future." },
    ],
  },
];

export const FUTURES_LESSONS: Lesson[] = [
  {
    id: "futures-contracts",
    track: "futures",
    optional: true,
    title: "Reading a futures contract",
    minutes: 5,
    summary: "Multipliers, ticks, notional value, contract months and rolling over.",
    sections: [
      {
        heading: "Contract specs",
        body: [
          "Every contract has a multiplier (how many dollars one point of price is worth) and a tick (the smallest price step).",
          "E-mini S&P 500 (ES): $50 per point; a tick is 0.25 points, or $12.50. Micro E-mini (MES): $5 per point; a tick is $1.25. Crude oil (CL): 1,000 barrels, so each $1 a barrel is $1,000. Gold (GC): 100 ounces, so each $1 an ounce is $100.",
        ],
      },
      {
        heading: "Notional value",
        body: [
          "Notional value = price × multiplier. With the S&P 500 at 6,000, one ES controls $300,000 of the index and one MES $30,000. That's your real exposure, whatever margin you put up.",
        ],
      },
      {
        heading: "Contract months and rolling",
        body: [
          "Every contract expires. Letters code the month: H is March, M June, U September and Z December, so ESZ6 is the December 2026 E-mini. Aurex shows the front month on every futures quote.",
          "To keep a position past expiry, traders roll it: close the expiring contract and open the next one. The two months trade at different prices. When later months cost more (contango), long positions in some commodities lose a little at each roll.",
        ],
      },
    ],
    quiz: [
      { question: "The S&P 500 is at 6,000. What's the notional value of one MES contract ($5 per point)?", options: ["$6,000", "$30,000", "$300,000"], answer: 1, explain: "6,000 × $5 = $30,000." },
      { question: "Crude oil (CL) rises $1 a barrel. One long CL contract (1,000 barrels) gains…", options: ["$1", "$100", "$1,000"], answer: 2, explain: "$1 × 1,000 barrels = $1,000." },
      { question: "ESZ6 expires in…", options: ["December 2026", "June 2026", "March 2026"], answer: 0, explain: "Z is the code for December; 6 is the year." },
      { question: "Rolling a futures position means…", options: ["Doubling it every day", "Closing the expiring contract and opening the next month", "Converting it to shares"], answer: 1, explain: "Rolling keeps the same exposure in a later contract." },
      { question: "One tick on ES (0.25 points × $50) is worth…", options: ["$0.25", "$50", "$12.50"], answer: 2, explain: "0.25 × $50 = $12.50." },
    ],
  },
  {
    id: "futures-margin-math",
    track: "futures",
    optional: true,
    title: "Margin maths: sizing a futures trade",
    minutes: 6,
    summary: "Initial and maintenance margin, real leverage, and sizing from the stop.",
    sections: [
      {
        heading: "Initial and maintenance margin",
        body: [
          "Initial margin is the deposit needed to open a contract. Maintenance margin is the lower level your account must stay above.",
          "In the Aurex demo, index futures margin is about 6% of the notional value, and maintenance is 90% of that. With the S&P 500 at 6,000, one MES ($30,000) needs about $1,800.",
        ],
      },
      {
        heading: "Your size sets your leverage",
        body: [
          "Margin is the minimum, not what's sensible. Your real leverage is the total notional value divided by your account.",
          "One MES ($30,000) in a $10,000 account is 3x. One ES ($300,000) in the same account is 30x, and a 3.3% fall in the index wipes the account out.",
        ],
      },
      {
        heading: "Size from the stop",
        body: [
          "Work it out in points. You'll risk $150 and your stop is 10 points away. On MES that's 10 × $5 = $50 per contract, so 3 contracts. On ES the same stop costs $500 per contract, more than your whole budget, so you'd skip ES and use MES.",
          "Micro contracts exist so smaller accounts can size properly. Start with them.",
        ],
      },
      {
        heading: "Margin calls",
        body: [
          "If losses take your account below maintenance margin, the broker can close your positions at the market price without asking. Losses can be bigger than the margin you put up, so a stop-loss isn't optional.",
        ],
      },
    ],
    quiz: [
      { question: "With the S&P 500 at 6,000 and 6% margin, roughly how much margin does one MES need?", options: ["$360", "$30,000", "$1,800"], answer: 2, explain: "6,000 × $5 = $30,000 notional; 6% of that is $1,800." },
      { question: "One ES ($300,000 notional) in a $10,000 account is about…", options: ["3x leverage", "30x leverage", "No leverage"], answer: 1, explain: "$300,000 ÷ $10,000 = 30x." },
      { question: "You'll risk $150 and your stop is 10 MES points away ($5 per point). How many MES contracts?", options: ["3", "1", "15"], answer: 0, explain: "10 points × $5 = $50 per contract; $150 ÷ $50 = 3." },
      { question: "Which is true about futures margin?", options: ["It's the most you can lose", "It's a fee you never get back", "Your losses can be bigger than it"], answer: 2, explain: "Margin is a deposit. Losses aren't capped at it." },
      { question: "Why trade micro contracts in a small account?", options: ["They let you size positions to your risk", "They can't lose money", "They need no margin"], answer: 0, explain: "Smaller contracts let you risk a sensible amount per trade." },
    ],
  },
  {
    id: "futures-hedging",
    track: "futures",
    optional: true,
    title: "Hedging with futures",
    minutes: 4,
    summary: "Using a short contract to protect what you already own.",
    sections: [
      {
        heading: "What a hedge is",
        body: [
          "A hedge is a position that gains when something you own loses. Farmers sell grain futures to lock in a price before harvest. Airlines buy oil futures so a jump in fuel prices hurts less.",
        ],
      },
      {
        heading: "Hedging a stock portfolio",
        body: [
          "Say you own $60,000 of US stocks that move roughly like the S&P 500. You're worried about the next few weeks but don't want to sell. With the index at 6,000, one MES is $30,000, so going short 2 MES roughly offsets a fall.",
          "If the market drops 5% (300 points), your stocks lose about $3,000 and the 2 short MES gain 300 × $5 × 2 = $3,000.",
        ],
      },
      {
        heading: "The cost",
        body: [
          "A hedge also cancels gains: if the market rises, the short futures lose about what your stocks gain. It's insurance, not a profit strategy.",
          "It's only as good as the match. A portfolio of tech stocks moves more like the Nasdaq-100 (MNQ) than the S&P 500.",
        ],
      },
    ],
    quiz: [
      { question: "You own $60,000 of stocks that track the S&P 500 (at 6,000). About how many MES contracts would you short to hedge?", options: ["2", "6", "12"], answer: 0, explain: "Each MES is $30,000, so 2 cover $60,000." },
      { question: "If the market rises while you're hedged…", options: ["You gain twice", "The short futures lose roughly what the stocks gain", "Nothing happens"], answer: 1, explain: "A hedge gives up upside as the price of protection." },
      { question: "Why would a farmer sell wheat futures before harvest?", options: ["Because wheat always falls", "To buy more seed", "To lock in a price"], answer: 2, explain: "Selling ahead fixes the price the crop will fetch." },
      { question: "A portfolio of mostly tech stocks is best hedged with…", options: ["Gold futures", "Nasdaq-100 futures such as MNQ", "Corn futures"], answer: 1, explain: "Hedge with the index your holdings actually move like." },
      { question: "A hedge is best described as…", options: ["A guaranteed profit", "A way to double your returns", "Insurance that costs you some upside"], answer: 2, explain: "It limits losses and gains alike." },
    ],
  },
  {
    id: "futures-sessions-events",
    track: "futures",
    optional: true,
    title: "Futures hours, reports and fast markets",
    minutes: 4,
    summary: "Nearly 24-hour trading, scheduled reports, and why size comes down around them.",
    sections: [
      {
        heading: "Nearly 24 hours",
        body: [
          "Index futures on CME trade from Sunday 6 pm to Friday 5 pm New York time, with a one-hour break each afternoon. Overnight there are fewer traders, so prices can jump on news from Asia or Europe.",
        ],
      },
      {
        heading: "Scheduled reports",
        body: [
          "Some reports reliably move futures: the US jobs report (usually the first Friday of the month at 8:30 am New York time), inflation (CPI), Federal Reserve rate decisions, and the weekly US oil inventory report for crude.",
          "Know the calendar. Many traders cut their size or stay out ahead of a big release.",
        ],
      },
      {
        heading: "Fast markets",
        body: [
          "In a fast move, a stop can fill well past its price (slippage), in the same way a stock's stop can be jumped by a gap. Some contracts have daily price limits that pause or stop trading after a big move.",
          "A leveraged position caught the wrong way by a surprise can lose a large share of a small account in seconds, so trade smaller around events than on a quiet day.",
        ],
      },
    ],
    quiz: [
      { question: "When do CME index futures trade?", options: ["Only 9:30 am to 4 pm", "Sunday evening to Friday afternoon, with a daily break", "Weekends only"], answer: 1, explain: "They trade nearly around the clock on weekdays." },
      { question: "The US jobs report usually comes out…", options: ["The first Friday of the month at 8:30 am New York time", "Every day at noon", "Once a year"], answer: 0, explain: "It's one of the most market-moving monthly releases." },
      { question: "During a fast market, a stop order…", options: ["Always fills exactly at its price", "Is cancelled automatically", "Can fill well past its price"], answer: 2, explain: "When prices jump, the stop fills at the next available price." },
      { question: "Ahead of a major report, a careful trader…", options: ["Trades bigger for the excitement", "Cuts size or stays out", "Removes their stops"], answer: 1, explain: "Smaller size limits the damage from a surprise." },
      { question: "Daily price limits…", options: ["Can pause or stop trading after a big move", "Guarantee profits", "Only apply to crypto"], answer: 0, explain: "Exchanges use them to slow down extreme moves." },
    ],
  },
];

export const PROFIT_LESSONS: Lesson[] = [
  {
    id: "profit-evidence",
    track: "profit",
    optional: true,
    title: "What actually builds wealth",
    minutes: 5,
    summary: "The honest numbers on trading and investing, and where an edge comes from.",
    sections: [
      {
        heading: "The honest numbers",
        body: [
          "Most short-term traders lose money. A study of Brazilian futures day traders found that 97% of those who kept at it for more than 300 days lost money. When Europe's markets regulator (ESMA) studied leveraged CFD trading, 74–89% of retail accounts lost money.",
          "Professionals struggle too: over 15 years, roughly 9 in 10 US large-company funds did worse than the S&P 500 index (S&P's SPIVA reports).",
        ],
      },
      {
        heading: "What builds wealth most reliably",
        body: [
          "For most people: investing regularly in broad, low-cost index funds for many years, and not selling in a panic. It's slow, and it's what the evidence supports.",
          "Active trading can add to that, but only with an edge, small risk per trade and low costs. Keep most of your money in the long-term core, and trade with a part you can afford to lose.",
        ],
      },
      {
        heading: "Where an edge comes from",
        body: [
          "An edge is a repeatable reason your trades should make more than they lose, after costs: a tested setup, discipline others lack, or the patience to wait for good prices.",
          "If you can't explain your edge in one sentence and show it in your trade records, assume you don't have one yet. Keep practising in the demo account until you can.",
        ],
      },
      {
        heading: "Profit is a process",
        body: [
          "Profit comes from a good process repeated many times: positive expectancy, sensible position sizes and avoiding big losses. The next lessons cover each one.",
        ],
      },
    ],
    quiz: [
      { question: "In the study of Brazilian day traders who traded for more than 300 days, what share lost money?", options: ["About 10%", "About 50%", "About 97%"], answer: 2, explain: "Nearly all of them lost money. Short-term trading is hard." },
      { question: "For most people, the most reliable way to build wealth has been…", options: ["Day trading with leverage", "Regular investing in broad, low-cost index funds over many years", "Buying whatever is trending"], answer: 1, explain: "Low costs, diversification and time do most of the work." },
      { question: "An edge is…", options: ["A repeatable reason your trades should earn more than they lose after costs", "A feeling that a stock will go up", "A type of order"], answer: 0, explain: "An edge has to be repeatable and show up in your records." },
      { question: "Over 15 years, roughly how many US large-company funds beat the S&P 500?", options: ["Most of them", "All of them", "About 1 in 10"], answer: 2, explain: "Around 9 in 10 did worse than the index." },
      { question: "A sensible split for someone who wants to trade is…", options: ["Everything in active trades", "Most in a long-term core, a small part for trading", "Borrowing to trade more"], answer: 1, explain: "Losses in the trading part then can't sink your long-term plan." },
    ],
  },
  {
    id: "profit-expectancy",
    track: "profit",
    optional: true,
    title: "Expectancy: the maths of profitable trading",
    minutes: 5,
    summary: "Why you can win fewer than half your trades and still make money.",
    sections: [
      {
        heading: "Win rate isn't everything",
        body: [
          "Expectancy is what you make on average per trade: (win rate × average win) − (loss rate × average loss).",
          "Say you win 40% of trades, averaging $300, and lose 60%, averaging $100. Expectancy = 0.4 × $300 − 0.6 × $100 = $120 − $60 = $60 per trade. You lose more often than you win, and still make money.",
        ],
      },
      {
        heading: "The opposite trap",
        body: [
          "Win 80% of trades at $50 each but lose $300 on the other 20%: 0.8 × $50 − 0.2 × $300 = $40 − $60 = −$20 per trade.",
          "A high win rate with big losses still loses money. It's what happens when people grab small profits quickly but let losing trades run.",
        ],
      },
      {
        heading: "Costs count",
        body: [
          "Take fees, spreads and slippage off every trade. A strategy that makes $5 a trade before costs and pays $7 in costs loses $2 a trade, and trading more often only multiplies the costs.",
        ],
      },
      {
        heading: "Measure your own",
        body: [
          "You need many trades before the numbers mean much: 30 at the very least, 100 is better. Aurex records every fill with its realised profit or loss on the Trading page, so you can work out your own win rate and average win and loss.",
        ],
      },
    ],
    quiz: [
      { question: "Win rate 50%, average win $200, average loss $100. What's the expectancy per trade?", options: ["$50", "$100", "$150"], answer: 0, explain: "0.5 × $200 − 0.5 × $100 = $100 − $50 = $50." },
      { question: "Can a strategy that wins only 40% of the time be profitable?", options: ["No, never", "Only in crypto", "Yes, if the average win is big enough compared with the average loss"], answer: 2, explain: "Expectancy depends on the size of wins and losses, not just how often you win." },
      { question: "You win 80% of trades at $50 each and lose 20% at $300 each. What's the expectancy?", options: ["+$20 per trade", "−$20 per trade", "$0"], answer: 1, explain: "0.8 × $50 − 0.2 × $300 = $40 − $60 = −$20." },
      { question: "Your strategy makes $5 a trade before costs and pays $7 in costs. After costs it…", options: ["Loses $2 a trade", "Makes $12 a trade", "Breaks even"], answer: 0, explain: "$5 − $7 = −$2. Costs can turn a winning idea into a losing one." },
      { question: "How many trades should you record before trusting your numbers?", options: ["3", "At least 30, ideally 100 or more", "1"], answer: 1, explain: "A handful of trades is mostly luck." },
    ],
  },
  {
    id: "profit-reward-risk",
    track: "profit",
    optional: true,
    title: "Reward-to-risk: placing stops and targets",
    minutes: 5,
    summary: "R-multiples, break-even win rates, and letting winners run.",
    sections: [
      {
        heading: "Think in R",
        body: [
          "R is the amount you risk on a trade: the distance from entry to stop, times your size. If you risk $100 and make $250, that's a 2.5R win. Thinking in R lets you compare trades of any size.",
        ],
      },
      {
        heading: "The break-even win rate",
        body: [
          "If your target is R times your risk, you break even when your win rate is 1 ÷ (1 + R). At 1:1 you need to win 50% of trades; at 2:1, 33%; at 3:1, 25%.",
          "Bigger targets need fewer wins but are hit less often, so there's a balance to find, and your trade records show where yours is.",
        ],
      },
      {
        heading: "Where stops go",
        body: [
          "Put the stop where the trade idea is proven wrong: below support, below the last swing low, or a couple of ATRs away. Don't put it where the loss 'feels OK'.",
          "Set the stop first, then work out the position size from it, so the money at risk stays the same on every trade.",
        ],
      },
      {
        heading: "Cut losers, let winners run",
        body: [
          "Moving a stop further away to dodge a loss, or grabbing profit at the first small gain, turns a good system into a losing one. A trailing stop can let a winner run while protecting most of the gain.",
        ],
      },
    ],
    quiz: [
      { question: "You risk $80 on a trade and make $240. That's…", options: ["1R", "0.33R", "3R"], answer: 2, explain: "$240 ÷ $80 = 3R." },
      { question: "With a 2:1 reward-to-risk, what win rate breaks even?", options: ["About 33%", "50%", "67%"], answer: 0, explain: "1 ÷ (1 + 2) = 33%." },
      { question: "Where should a stop-loss go?", options: ["Wherever the loss feels small", "Where the trade idea is proven wrong", "Nowhere"], answer: 1, explain: "The stop marks the point where your reason for the trade no longer holds." },
      { question: "Moving your stop further away as a losing trade gets close to it…", options: ["Turns small losses into big ones", "Is good discipline", "Has no effect"], answer: 0, explain: "It breaks the plan exactly when the plan matters most." },
      { question: "The right order is…", options: ["Pick a size, then a stop", "Skip both", "Set the stop, then work out the size"], answer: 2, explain: "The stop decides how big the position can be for your chosen risk." },
    ],
  },
  {
    id: "profit-sizing-compounding",
    track: "profit",
    optional: true,
    title: "Position sizing, drawdowns and growing an account",
    minutes: 6,
    summary: "Why avoiding big losses matters more than chasing big wins.",
    sections: [
      {
        heading: "Losses are lopsided",
        body: [
          "A 10% loss needs an 11% gain to recover; 25% needs 33%; 50% needs 100%; 75% needs 300%. The deeper the hole, the harder the climb, so the first job is avoiding big drawdowns.",
        ],
      },
      {
        heading: "Fixed-fraction sizing",
        body: [
          "Risk the same share of your current account on each trade, say 1%. After wins your size grows with the account; after losses it shrinks automatically, which slows a losing streak. At 1% risk, ten losses in a row cost about 10%, which you can recover from.",
        ],
      },
      {
        heading: "Losing streaks are normal",
        body: [
          "Even a strategy that wins half its trades will often have six to eight losses in a row over a few hundred trades. Size so that a streak like that doesn't knock you out.",
        ],
      },
      {
        heading: "Don't over-bet",
        body: [
          "Betting maths (the Kelly criterion) shows that sizing too big lowers long-run growth even when you have an edge, and makes wiping out likely. Professionals bet a fraction of what the formula allows; risking 0.5–2% per trade is common.",
        ],
      },
      {
        heading: "How an account really grows",
        body: [
          "Steady small gains compound: 2% a month is about 27% a year. Anyone promising 2% a day is promising the impossible; over a year of trading days that would be more than 100 times your money.",
        ],
      },
    ],
    quiz: [
      { question: "After a 50% loss, what gain do you need to get back to where you started?", options: ["50%", "25%", "100%"], answer: 2, explain: "Half of what's left must double: $50 back to $100 is +100%." },
      { question: "With fixed-fraction sizing at 1%, your position size after a losing streak…", options: ["Shrinks with the account", "Doubles", "Stays the same in dollars"], answer: 0, explain: "1% of a smaller account is a smaller position." },
      { question: "A strategy wins 50% of the time. Over a few hundred trades, a run of 6 losses in a row is…", options: ["Impossible", "Quite normal", "Proof the strategy is broken"], answer: 1, explain: "Streaks like that happen by chance. Size for them." },
      { question: "Sizing much bigger than your edge supports…", options: ["Raises long-run growth", "Has no effect", "Lowers long-run growth and risks wiping you out"], answer: 2, explain: "Over-betting turns normal losing streaks into disasters." },
      { question: "Someone promises 2% a day. That's…", options: ["Impossible to keep up: over 100 times your money in a year", "Realistic", "Below average"], answer: 0, explain: "Compounded daily, 2% becomes absurd. It's a sign of a scam." },
    ],
  },
  {
    id: "profit-plan-journal",
    track: "profit",
    optional: true,
    title: "Your trading plan and journal",
    minutes: 4,
    summary: "Write the rules down, record every trade, review every week.",
    sections: [
      {
        heading: "A plan on one page",
        body: [
          "What you trade and which setups you take. How you enter, where the stop and target go, and how much you risk per trade (for example 1%). Your daily loss limit. And when you don't trade: before big reports, or when you're tired or upset.",
        ],
      },
      {
        heading: "Journal every trade",
        body: [
          "Record the setup, entry, stop, target, size, the result in R, and one line on how you felt. Aurex already records every fill and its realised profit or loss on the Trading page; add the reasons yourself.",
        ],
      },
      {
        heading: "Review every week",
        body: [
          "Which setups made money? Which rules did you break, and what did breaking them cost? Drop what doesn't work and do more of what does. Most improvement comes from removing repeated mistakes, not from finding a magic signal.",
        ],
      },
      {
        heading: "A daily loss limit",
        body: [
          "Stop for the day after losing a set amount, for example 3R or 3% of the account. Bad days get worse when you keep trading to win it back. Autopilot has the same rule built in.",
        ],
      },
    ],
    quiz: [
      { question: "Which belongs in a trading plan?", options: ["Tips from strangers", "Risk per trade and a daily loss limit", "Nothing; trade by feel"], answer: 1, explain: "Written rules for risk are the core of a plan." },
      { question: "The main purpose of a trading journal is…", options: ["To find out which setups and habits make or lose money", "To show off", "Only for tax"], answer: 0, explain: "The journal is how you find and keep your edge." },
      { question: "After hitting your daily loss limit you should…", options: ["Trade bigger to win it back", "Remove the limit", "Stop for the day"], answer: 2, explain: "The limit only works if you respect it." },
      { question: "Most improvement usually comes from…", options: ["Finding a secret indicator", "Removing repeated mistakes", "Trading more often"], answer: 1, explain: "Cutting out costly habits beats hunting for magic signals." },
      { question: "Measuring results in R lets you…", options: ["Compare trades of different sizes", "Avoid paying tax", "Skip stop-losses"], answer: 0, explain: "R puts every trade on the same scale: what you made relative to what you risked." },
    ],
  },
  {
    id: "profit-psychology",
    track: "profit",
    optional: true,
    title: "Trading psychology: FOMO, revenge and overtrading",
    minutes: 4,
    summary: "The habits that wreck good strategies, and how to stop them.",
    sections: [
      {
        heading: "Fear of missing out",
        body: [
          "FOMO makes people chase a price that has already run, buying late with a poor stop. If you missed the entry, let it go. There's always another trade.",
        ],
      },
      {
        heading: "Revenge trading",
        body: [
          "After a loss, the urge to win it back straight away leads to bigger, worse trades. A daily loss limit and a short break after any big loss stop the spiral.",
        ],
      },
      {
        heading: "Overtrading",
        body: [
          "More trades means more costs and more marginal setups. Waiting for the trades your plan describes is a skill: sitting out is a decision too.",
        ],
      },
      {
        heading: "Overconfidence and holding losers",
        body: [
          "After a winning streak people raise their size and loosen their rules. And people tend to hold losers hoping they'll come back while selling winners early to feel good, the opposite of what builds profit. Decide your exits before you enter, and keep your size steady.",
        ],
      },
    ],
    quiz: [
      { question: "You missed a breakout and the price is already up 15%. A disciplined trader…", options: ["Chases it with a big position", "Lets it go and waits for the next setup", "Bets against it out of frustration"], answer: 1, explain: "Chasing means a late entry and a poor stop." },
      { question: "Revenge trading is…", options: ["Reporting a broker", "A type of hedge", "Trading bigger to win back a loss quickly"], answer: 2, explain: "It's one of the fastest ways to turn a bad day into a terrible one." },
      { question: "A good defence against revenge trading is…", options: ["A daily loss limit and a break after big losses", "Turning off stop-losses", "Trading late at night"], answer: 0, explain: "Rules set in advance stop decisions made in the heat of the moment." },
      { question: "Overtrading mainly…", options: ["Guarantees more profit", "Raises costs and adds poor-quality trades", "Reduces risk"], answer: 1, explain: "Every extra trade costs money and is usually a weaker setup." },
      { question: "Selling winners early while holding losers…", options: ["Builds profit", "Is required by law", "Is a common habit that hurts results"], answer: 2, explain: "It shrinks average wins and grows average losses." },
    ],
  },
  {
    id: "profit-testing",
    track: "profit",
    optional: true,
    title: "Testing a strategy before risking money",
    minutes: 5,
    summary: "Backtests, overfitting, and proving it in the demo account.",
    sections: [
      {
        heading: "Backtesting",
        body: [
          "A backtest applies fixed rules to past prices to see how they would have done. Write the rules precisely enough that two people would take the same trades: what triggers the entry, where the stop and target go, and how big the position is.",
        ],
      },
      {
        heading: "The traps",
        body: [
          "Overfitting: tweaking rules until they fit the past perfectly, so they fail on new data. Look-ahead bias: using information you wouldn't have had at the time. Survivorship bias: testing only on companies that still exist, ignoring those that went bust. And leaving out costs and slippage.",
        ],
      },
      {
        heading: "Prove it in the demo",
        body: [
          "Then run the rules in the demo account for at least 30 trades, ideally 100, exactly as written. If the results roughly match the test, move to real money small: the same rules at a fraction of the size.",
        ],
      },
      {
        heading: "Know when to stop",
        body: [
          "Decide in advance what would show the strategy is broken, for example a drawdown twice as deep as the worst in testing. Markets change, and edges fade.",
        ],
      },
    ],
    quiz: [
      { question: "Overfitting means…", options: ["Using too few indicators", "Tuning rules to the past so closely they fail on new data", "Trading only one stock"], answer: 1, explain: "A perfect fit to the past usually means the rules learned noise." },
      { question: "Testing only on companies that exist today ignores the ones that failed. That's…", options: ["Survivorship bias", "Dollar-cost averaging", "Contango"], answer: 0, explain: "Leaving out the failures makes results look better than they were." },
      { question: "Before using a strategy with real money, run it in the demo for…", options: ["One trade", "One day", "At least 30 trades, ideally 100"], answer: 2, explain: "You need enough trades to tell skill from luck." },
      { question: "When you move to real money, you should start…", options: ["Small, with the same rules", "At full size", "With extra leverage"], answer: 0, explain: "Real money feels different. Start small and keep the rules." },
      { question: "Look-ahead bias is…", options: ["Looking at a chart before trading", "Setting a target price", "Using information you wouldn't have had at the time"], answer: 2, explain: "A test that peeks at the future can't be repeated live." },
    ],
  },
];

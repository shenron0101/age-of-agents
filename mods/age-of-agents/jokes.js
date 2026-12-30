// Crypto jokes. Fresh ones are patterns filled with today's market, fetched
// free and without a key; stored ones answer when the network does not.

export const STORED = [
  "I told my wife we'd be rich by spring. I did not say which spring.",
  "My portfolio is fully diversified. It loses money on four blockchains.",
  "A Bitcoiner walks into a bar. The price of the bar drops 12%.",
  "I bought the dip. Then the dip bought a smaller dip.",
  "What's a crypto trader's favourite exercise? The panic squat.",
  "I'm not a bag holder. I'm a long-term luggage enthusiast.",
  "My seed phrase is safe. So safe that nobody can find it, including me.",
  "How do you find the crypto investor at a feast? Wait nine seconds.",
  "The knight lost his private key. Now it's a very public castle.",
  "I asked the blockchain for forgiveness. It said nothing can be undone.",
  "Gas fees are so high, I sent my coins by horse.",
  "I put my life savings in a coin with a frog on it. The frog is doing fine.",
  "My stablecoin is like my uncle. Stable until somebody asks questions.",
  "What do you call a trader who sleeps well? Retired.",
  "I've been in crypto for ten years. That's about eighty in human years.",
  "The dragon used to hoard gold. Now it hoards cold wallets and won't stop talking.",
  "To the moon, they said. Nobody mentioned the return ticket.",
  "Why did the token cross the bridge? It didn't. The bridge got hacked.",
  "I use leverage because losing money slowly felt inefficient.",
  "My trading strategy is simple: buy high, sell low, blame whales.",
  "A smart contract walks into a tavern. It pays exactly once and can never leave.",
  "I told the bank I mine coins. They asked which dwarf I report to.",
  "I don't check the price every minute. Some minutes I check it twice.",
  "What's the difference between a meme coin and a lottery ticket? The ticket has regulations.",
  "I bought an NFT of a sword. The bandits were not impressed.",
  "Decentralised means no one's in charge, and it's everyone's fault.",
  "The whitepaper was forty pages. The roadmap was one arrow pointing up.",
  "Not your keys, not your coins. Not my keys either, apparently.",
  "He who controls the gas fees controls the realm.",
  "My hardware wallet is in a lake. So is my retirement.",
  "HODL is just a typo that ruined my kitchen renovation.",
  "I joined a DAO. We've voted eleven times on what to have for lunch.",
  "Our DAO reached consensus. We agreed to disagree on-chain, for forty dollars.",
  "What's a miner's favourite season? Whichever has cheap electricity.",
  "My mining rig heats the whole house. It's the only return I've had.",
  "I asked for a sign from the heavens. I got a red candle.",
  "Why don't blockchains play hide and seek? Everyone can see every move.",
  "The bear market ended yesterday. A new one starts today.",
  "I survived three bear markets. The bears send me birthday cards.",
  "Yield farming: all of the farming, none of the vegetables.",
  "I staked my tokens. I also staked my reputation. Both are locked for 21 days.",
  "The rug was lovely. Then somebody pulled it.",
  "What do you call an anonymous founder? A head start.",
  "I had a hot wallet. Then it was a cold trail.",
  "My coin does fifty thousand transactions a second. Forty-nine thousand are me.",
  "They said crypto never sleeps. Now neither do I.",
  "The court wizard predicts prices. He's wrong half the time, so he runs a fund.",
  "Technical analysis is astrology with a ruler.",
  "I drew a triangle on the chart. The chart did not notice.",
  "Head and shoulders? The pattern I see is mostly knees.",
  "I set a stop loss. The market set a better one.",
  "My exit strategy is a door. I keep walking past it.",
  "What's the fastest way to make a small fortune in crypto? Start with a large one.",
  "I wanted passive income. I got active anxiety.",
  "The airdrop was worth twelve pence. Claiming it cost thirty.",
  "Two blocks meet in a chain. One says, 'I feel like we've linked before.'",
  "Proof of work: my wife wants to see some.",
  "Proof of stake? I can prove the steak. We had it back when I had money.",
  "I'm bullish at breakfast, bearish by lunch and liquidated by supper.",
  "The whale sneezed. A thousand traders caught a cold.",
  "I trust the code. I've met the people who wrote it, and I trust the code.",
  "Audited twice, hacked once. That's still a winning record.",
  "Why was the ledger so calm? It had already balanced everything.",
  "I named my dog Satoshi. Nobody has seen him since 2010.",
  "Everyone claims to be Satoshi until somebody asks them to move a coin.",
  "I paid for a pizza in Bitcoin once. I still can't look at pizza.",
  "The most expensive pizza in history didn't even include a drink.",
  "I told my therapist about my altcoins. She doubled her rate and asked for cash.",
  "Crypto taught me patience. Also fear. Mostly fear.",
  "My friend went all in on a dog coin. Now he rents a kennel.",
  "The king put the treasury in crypto. We're now a much smaller kingdom.",
  "The tax collector asked for my records. I gave him a block explorer and wished him luck.",
  "My accountant and I have an agreement. I don't explain staking, and he doesn't cry.",
  "Halving day! I celebrated early. My portfolio halved in March.",
  "What did the validator say when it went offline? Slash, unfortunately.",
  "I wrote my seed phrase on parchment. The goat now owns two bitcoin.",
  "The goat is holding. Diamond hooves.",
  "Paper hands, diamond hands, and mine, which just shake.",
  "I asked an oracle for the price. It wanted a fee, then asked another oracle.",
  "Cross-chain bridge: like a real bridge, but the troll wins.",
  "Impermanent loss is what they call it before it becomes permanent.",
  "The liquidity pool closed. No lifeguard, no water, no pool.",
  "My coin is backed by strong community values. Specifically, nine people and a bot.",
  "Funds are safe. That is the scariest sentence in the realm.",
  "The exchange is down for maintenance. So is the price.",
  "Buy the rumour, sell the news, miss both, write a thread.",
  "I was early to one project. So early that it never launched.",
  "The influencer said it wasn't financial advice. He was right.",
  "Do your own research, they said. I found three videos and a triangle.",
  "I finally broke even! On the tax form for the losses.",
  "Layer two is where I keep my hope. Layer one is where I paid for it.",
  "A fork in the road? In crypto we take both and argue for years.",
  "My wallet address is longer than my list of winning trades.",
  "I sent coins to the wrong address. Somewhere, a stranger believes in miracles.",
  "What's round, gold and imaginary? My profits.",
  "The blacksmith takes crypto now. He quotes in horseshoes and settles in regret.",
  "I got into crypto for the technology. The technology got into my savings.",
  "Never invest more than you can explain to your mother.",
  "Knock knock. Who's there? Margin. Margin who? Margin call.",
  "The market can stay irrational longer than I can stay off my phone.",
];

// Patterns. `when` says which market it suits; `say` gets { name, pct, price, coin, mood, score }.
const up = (s) => s.move >= 0.5, down = (s) => s.move <= -0.5, flat = (s) => Math.abs(s.move) < 0.5;
const coin = [
  [up, (s) => `${s.name} is up ${s.pct} today. The blacksmith has already ordered a throne.`],
  [up, (s) => `${s.name} rose ${s.pct}. My cousin quit the mill. He owned four pounds of it.`],
  [up, (s) => `Up ${s.pct}! Everyone who sold ${s.name} yesterday is currently in the well.`],
  [up, (s) => `${s.name} gained ${s.pct}, and suddenly the whole tavern predicted it.`],
  [up, (s) => `${s.name} at ${s.price}. I'd celebrate, but I sold at breakfast.`],
  [up, (s) => `They say ${s.name} is up ${s.pct}. They say it loudly, and they won't leave.`],
  [up, (s) => `${s.name} up ${s.pct}: the goats are bullish, and that's confusing for everyone.`],
  [up, (s) => `The astrologer called ${s.name}'s ${s.pct} rise. He also called eleven that never came.`],
  [up, (s) => `${s.name} climbed ${s.pct}. At this pace I'll be back to even by the next ice age.`],
  [up, (s) => `${s.pct} up on ${s.name}! I've promoted myself to Lord. The paperwork is pending.`],
  [up, (s) => `${s.name} touched ${s.price}. The guard is now a macro analyst.`],
  [up, (s) => `Green day for ${s.name}: plus ${s.pct}. Please don't look at the rest of my portfolio.`],
  [down, (s) => `${s.name} fell ${s.pct}. The mead is now priced in tears.`],
  [down, (s) => `${s.name} is down ${s.pct}. It's not a loss until my wife reads the ledger.`],
  [down, (s) => `Down ${s.pct}! ${s.name} is on sale, says the man who has been on sale since March.`],
  [down, (s) => `${s.name} dropped ${s.pct}. The town crier has asked for the day off.`],
  [down, (s) => `${s.name} at ${s.price}. I bought the dip, and the dip had a cellar.`],
  [down, (s) => `${s.name} lost ${s.pct} today. So did my appetite.`],
  [down, (s) => `Minus ${s.pct} on ${s.name}. I'm calling it a strategic retreat.`],
  [down, (s) => `${s.name} is down ${s.pct}, but the community is strong. All six of them.`],
  [down, (s) => `With ${s.name} down ${s.pct}, my retirement castle is now a retirement shed.`],
  [down, (s) => `${s.name} slid ${s.pct}. The dragon checked its hoard and lay back down.`],
  [down, (s) => `Who sold ${s.name} at ${s.price}? Nobody will say, but the miller has a new hat.`],
  [down, (s) => `${s.name} minus ${s.pct}. My diamond hands are asking about paper.`],
  [flat, (s) => `${s.name} has barely moved all day. Even the well has more volatility.`],
  [flat, (s) => `${s.name} is flat at ${s.price}. Traders are being forced to meet their families.`],
  [flat, (s) => `${s.name} moved ${s.pct} today. I've seen glaciers with more ambition.`],
  [flat, (s) => `Nothing happened to ${s.name} today. Forty experts have explained why.`],
  [flat, (s) => `${s.name} is so quiet at ${s.price}, I checked it for a pulse.`],
  [flat, (s) => `${s.name} sideways again. My chart is just a road to the next village.`],
  [null, (s) => `One ${s.name} costs ${s.price}. The market stall would like to know if you have change.`],
  [null, (s) => `I asked for ${s.price} worth of turnips. The farmer said, "Or one ${s.name}, if you like regret."`],
  [null, (s) => `${s.name} is ${s.price}. I remember when it was cheaper. I remember it hourly.`],
  [null, (s) => `At ${s.price}, I can afford one whole look at ${s.name}.`],
  [null, (s) => `A pilgrim offered me ${s.name} at ${s.price}. I offered him directions.`],
];
const mood = [
  [(s) => s.score <= 25, (s) => `The Fear & Greed index says ${s.score}: ${s.mood}. Even the dragon is under the bed.`],
  [(s) => s.score <= 25, (s) => `${s.mood} in the market, ${s.score} out of 100. The tavern reports record bookings.`],
  [(s) => s.score <= 25, (s) => `Fear & Greed is at ${s.score}. They say be greedy when others are fearful. I'm others.`],
  [(s) => s.score <= 25, (s) => `The index reads ${s.score}. My knees could have told you that.`],
  [(s) => s.score > 25 && s.score < 45, (s) => `Fear & Greed stands at ${s.score}. Brave enough to look, not brave enough to click.`],
  [(s) => s.score > 25 && s.score < 45, (s) => `The market mood is "${s.mood}". So is mine, but mine has bills.`],
  [(s) => s.score >= 45 && s.score <= 55, (s) => `Fear & Greed: ${s.score}, neutral. The market has reached the shrug stage.`],
  [(s) => s.score >= 45 && s.score <= 55, (s) => `At ${s.score}, the market feels nothing. Finally, something we have in common.`],
  [(s) => s.score > 55, (s) => `The index says ${s.score}: ${s.mood}. My barber has started giving me tips.`],
  [(s) => s.score > 55, (s) => `${s.mood} at ${s.score}. The stable boy is explaining leverage to the horses.`],
  [(s) => s.score > 55, (s) => `Fear & Greed hit ${s.score}. This is usually where I buy, so be careful.`],
  [null, (s) => `The crypto mood today is "${s.mood}". The town crier read it out and sat down.`],
];
const trend = [
  [null, (s) => `Everyone's talking about ${s.coin}. Nobody can say what it does, but they say it with feeling.`],
  [null, (s) => `${s.coin} is trending. I'll buy it the moment it stops working.`],
  [null, (s) => `I asked the elder about ${s.coin}. He said, "Is that the one with the dog?"`],
  [null, (s) => `${s.coin} is trending today. My cousin became an expert at noon.`],
  [null, (s) => `The bard has written a song about ${s.coin}. It goes up, then it stops suddenly.`],
  [null, (s) => `${s.coin}? Never heard of it. Put me down for my whole harvest.`],
  [null, (s) => `A stranger at the gate is selling ${s.coin}. He's leaving at dawn, for no reason.`],
  [null, (s) => `${s.coin} is all the rage. So was the plague.`],
  [null, (s) => `I read the ${s.coin} whitepaper twice. Now I need a second opinion and a drink.`],
  [null, (s) => `They told me ${s.coin} was early. So is the undertaker.`],
  [null, (s) => `My advisor says to avoid ${s.coin}. My advisor is a goose, but he's up this year.`],
  [null, (s) => `${s.coin} is trending. Somewhere, a man who bought it last year is unbearable.`],
  [null, (s) => `The blacksmith accepts ${s.coin} now. He weighs it, and it weighs nothing.`],
];
export const PATTERNS = { coin, mood, trend };

const money = (n) => "$" + (n >= 100 ? Math.round(n).toLocaleString("en-US") : n >= 1 ? n.toFixed(2) : n.toPrecision(2));
const NAMES = { bitcoin: "Bitcoin", ethereum: "Ethereum", solana: "Solana", dogecoin: "Dogecoin" };

// Every joke today's market allows, as { id, text }. Missing data just means fewer.
export function fresh(market) {
  const out = [];
  const add = (group, state, tag) => PATTERNS[group].forEach(([when, say], i) => {
    if (!when || when(state)) out.push({ id: `${group}${i}-${tag}`, text: say(state) });
  });
  for (const [key, name] of Object.entries(NAMES)) {
    const c = market?.prices?.[key];
    if (!Number.isFinite(c?.usd) || !Number.isFinite(c?.usd_24h_change)) continue;
    add("coin", { name, move: c.usd_24h_change, pct: `${Math.abs(c.usd_24h_change).toFixed(1)}%`, price: money(c.usd) }, key);
  }
  if (Number.isFinite(market?.fear?.score) && market.fear.mood) add("mood", market.fear, "mood");
  for (const coinName of market?.trending ?? []) add("trend", { coin: coinName }, coinName);
  return out;
}

// Picks one not heard yet. `heard` is a list of ids; returns { text, heard }.
export function choose(pool, heard, random = Math.random) {
  let left = pool.filter((j) => !heard.includes(j.id));
  if (!left.length) { // all heard: start over, but not with the last one again
    const ids = new Set(pool.map((j) => j.id)), last = heard.at(-1);
    heard = heard.filter((id) => !ids.has(id));
    left = pool.length > 1 ? pool.filter((j) => j.id !== last) : pool;
  }
  const joke = left[Math.floor(random() * left.length)];
  return { text: joke.text, heard: [...heard, joke.id].slice(-600) };
}

export const stored = () => STORED.map((text, i) => ({ id: `s${i}`, text }));

const URLS = {
  prices: "https://api.coingecko.com/api/v3/simple/price?ids=bitcoin,ethereum,solana,dogecoin&vs_currencies=usd&include_24hr_change=true",
  trending: "https://api.coingecko.com/api/v3/search/trending",
  fear: "https://api.alternative.me/fng/",
};

// Today's market, whatever part of it answers. Rejects only when nothing does.
export async function readMarket(fetch) {
  const get = async (url) => { const r = await fetch(url); if (!r.ok) throw new Error(`${r.status}`); return JSON.parse(await r.text()); };
  const [prices, trending, fear] = await Promise.allSettled([get(URLS.prices), get(URLS.trending), get(URLS.fear)]);
  const m = {};
  if (prices.status === "fulfilled") m.prices = prices.value;
  if (trending.status === "fulfilled") m.trending = (trending.value.coins ?? []).map((c) => c?.item?.name).filter((n) => typeof n === "string" && /^[\w .&'-]{2,24}$/.test(n) && !/^(bitcoin|ethereum|solana|dogecoin)$/i.test(n)).slice(0, 7);
  const f = fear.status === "fulfilled" ? fear.value.data?.[0] : null;
  if (f) m.fear = { score: Number(f.value), mood: String(f.value_classification).slice(0, 20) };
  if (!fresh(m).length) throw new Error("no market data");
  return m;
}

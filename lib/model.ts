// The token launch radar model.
//
// Reads one DefiLlama snapshot and answers three questions with it:
//   1. Which protocols have real traction but no token yet? (the board)
//   2. What might such a token be worth on day one? (the implied value)
//   3. What would a sensible person actually do about it? (the farm plan)
//
// The implied value is anchored, not invented: protocols that already trade
// show what the market pays per dollar of TVL in each category, and a
// pre-token protocol is priced off its own category's multiple, nudged for
// its recent growth and for how long it has been running. Everything here is
// a pure function of the snapshot bytes, so the same input always produces
// the same board.

export interface Protocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: Protocol[];
  watchlist: string[];
}

export interface BoardRow {
  slug: string;
  name: string;
  rank: number;
  implied_value_usd: number;
  farm_steps: string[];
}

export interface RadarRow extends BoardRow {
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  age_days: number | null;
  multiple_used: number;
  growth_mult: number;
  maturity_mult: number;
  watchlist: boolean;
}

export interface LiveRow {
  slug: string;
  name: string;
  symbol: string | null;
  category: string | null;
  tvl_usd: number;
  mcap_usd: number | null;
  multiple: number | null;
}

export interface CategoryMultiple {
  category: string;
  multiple: number;
  samples: number;
}

export interface Multiples {
  byCategory: Record<string, number>;
  samples: Record<string, number>;
  global: number;
}

export interface Radar {
  as_of: string;
  floor_usd: number;
  counts: { protocols: number; pre_token: number; ranked: number; tokenized: number; watchlist: number };
  set_aside: { total: number; by_reason: { category: number; version: number; name: number; exchange: number } };
  multiples: CategoryMultiple[];
  rows: RadarRow[];
  live: LiveRow[];
}

// ------------------------------------------------------------------ parsing

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function bad(what: string): Error {
  return new Error(`snapshot: ${what}`);
}

function numOrNull(v: unknown): v is number | null {
  return v === null || (typeof v === 'number' && Number.isFinite(v));
}

function strOrNull(v: unknown): v is string | null {
  return v === null || typeof v === 'string';
}

/** Parse and validate a snapshot file's text; throws on anything off-shape. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw bad('not valid JSON');
  }
  if (!isRecord(raw)) throw bad('root is not an object');
  if (typeof raw.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(raw.as_of)) throw bad('as_of is not a YYYY-MM-DD date');
  if (typeof raw.source !== 'string' || raw.source.length === 0) throw bad('source is not a string');
  if (typeof raw.floor_usd !== 'number' || !Number.isFinite(raw.floor_usd) || raw.floor_usd < 0) throw bad('floor_usd is not a non-negative number');
  if (!Array.isArray(raw.protocols)) throw bad('protocols is not an array');
  if (!Array.isArray(raw.watchlist) || !raw.watchlist.every((s) => typeof s === 'string')) throw bad('watchlist is not a string array');

  const seen = new Set<string>();
  const protocols: Protocol[] = raw.protocols.map((entry, i) => {
    if (!isRecord(entry)) throw bad(`protocols[${i}] is not an object`);
    const p = entry;
    if (typeof p.slug !== 'string' || p.slug.length === 0) throw bad(`protocols[${i}].slug is not a string`);
    if (seen.has(p.slug)) throw bad(`duplicate slug ${p.slug}`);
    seen.add(p.slug);
    if (typeof p.name !== 'string' || p.name.length === 0) throw bad(`protocols[${i}].name is not a string`);
    if (!strOrNull(p.category)) throw bad(`protocols[${i}].category is not a string or null`);
    if (!Array.isArray(p.chains) || !p.chains.every((c) => typeof c === 'string')) throw bad(`protocols[${i}].chains is not a string array`);
    if (typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd) || p.tvl_usd < 0) throw bad(`protocols[${i}].tvl_usd is not a non-negative number`);
    if (!numOrNull(p.change_7d)) throw bad(`protocols[${i}].change_7d is not a number or null`);
    if (!numOrNull(p.mcap_usd)) throw bad(`protocols[${i}].mcap_usd is not a number or null`);
    if (!strOrNull(p.listed_at) || (p.listed_at !== null && !/^\d{4}-\d{2}-\d{2}$/.test(p.listed_at))) throw bad(`protocols[${i}].listed_at is not a date or null`);
    if (!strOrNull(p.gecko_id)) throw bad(`protocols[${i}].gecko_id is not a string or null`);
    if (!strOrNull(p.symbol)) throw bad(`protocols[${i}].symbol is not a string or null`);
    return {
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains.slice(),
      tvl_usd: p.tvl_usd,
      change_7d: p.change_7d,
      mcap_usd: p.mcap_usd,
      listed_at: p.listed_at,
      gecko_id: p.gecko_id,
      symbol: p.symbol,
    };
  });

  return { as_of: raw.as_of, source: raw.source, floor_usd: raw.floor_usd, protocols, watchlist: raw.watchlist.slice() };
}

// ------------------------------------------------------------------ helpers

export function clamp(x: number, lo: number, hi: number): number {
  return x < lo ? lo : x > hi ? hi : x;
}

function median(sorted: number[]): number {
  const n = sorted.length;
  if (n === 0) return 0;
  const mid = Math.floor(n / 2);
  return n % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

function round3(x: number): number {
  return Math.round(x * 1000) / 1000;
}

/** A protocol records no token yet when neither a Gecko id nor a ticker exists. */
export function isPreToken(p: Protocol): boolean {
  return p.gecko_id === null && p.symbol === null;
}

// ------------------------------------------------------------------ rankability

export type ExclusionReason = 'category' | 'version' | 'name' | 'exchange';

const EXCLUDED_CATEGORIES: ReadonlySet<string> = new Set([
  'Bridge',
  'Canonical Bridge',
  'Liquid Staking',
  'Liquid Restaking',
  'Restaked BTC',
  'CEX',
]);

const VERSION_SUFFIX = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;
const EXCHANGE_PREFIXES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];

/**
 * Why a pre-token protocol is set aside rather than ranked, or null when it
 * is rankable. These are the snapshot watchlist's own rules: a wrapped,
 * staked or bridged product of a token that already trades is not a launch
 * waiting to happen, and neither is a versioned duplicate of a protocol that
 * already launched or an exchange's own in-house product.
 */
export function rankExclusionReason(p: Protocol): ExclusionReason | null {
  if (p.category !== null && EXCLUDED_CATEGORIES.has(p.category)) return 'category';
  if (VERSION_SUFFIX.test(p.name)) return 'version';
  if (WRAPPED_WORD.test(p.name)) return 'name';
  if (EXCHANGE_PREFIXES.some((x) => p.name.startsWith(x))) return 'exchange';
  return null;
}

/** A pre-token protocol the board ranks: no token yet, and not set aside by the watchlist's rules. */
export function isRankable(p: Protocol): boolean {
  return rankExclusionReason(p) === null;
}

/** Whole UTC days from listedAt to asOf; null when the listing day is unknown. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const day = (s: string): number => {
    const y = Number(s.slice(0, 4));
    const m = Number(s.slice(5, 7));
    const d = Number(s.slice(8, 10));
    return Date.UTC(y, m - 1, d);
  };
  return Math.floor((day(asOf) - day(listedAt)) / 86_400_000);
}

// ------------------------------------------------------------------ the multiples

/**
 * What the market pays per dollar of TVL, learned from the protocols that
 * already trade. The global median anchors everything; a category with at
 * least three trading members earns its own median, shrunk toward the global
 * one so a small sample cannot shout. Every multiple is clamped to a sane
 * band so one absurd comp cannot price a whole category.
 */
export function categoryMultiples(snapshot: Snapshot): Multiples {
  const ratiosByCategory = new Map<string, number[]>();
  const all: number[] = [];
  for (const p of snapshot.protocols) {
    if (isPreToken(p)) continue;
    if (p.mcap_usd === null || p.mcap_usd <= 0 || p.tvl_usd <= 0) continue;
    const ratio = p.mcap_usd / p.tvl_usd;
    all.push(ratio);
    if (p.category !== null) {
      const list = ratiosByCategory.get(p.category);
      if (list === undefined) ratiosByCategory.set(p.category, [ratio]);
      else list.push(ratio);
    }
  }
  all.sort((a, b) => a - b);
  const globalRaw = all.length > 0 ? median(all) : 1;
  const global = clamp(globalRaw, 0.05, 20);

  const byCategory: Record<string, number> = {};
  const samples: Record<string, number> = {};
  for (const [category, ratios] of ratiosByCategory) {
    ratios.sort((a, b) => a - b);
    const n = ratios.length;
    samples[category] = n;
    const value = n >= 3 ? (n * median(ratios) + 3 * globalRaw) / (n + 3) : globalRaw;
    byCategory[category] = clamp(value, 0.05, 20);
  }
  return { byCategory, samples, global };
}

// ------------------------------------------------------------------ the value model

interface ValueParts {
  implied: number;
  multiple: number;
  growthMult: number;
  maturityMult: number;
  age: number | null;
}

function valueParts(p: Protocol, asOf: string, mults: Multiples): ValueParts {
  const multiple = p.category !== null && mults.byCategory[p.category] !== undefined ? mults.byCategory[p.category] : mults.global;
  const growthMult = p.change_7d === null ? 1 : clamp(1 + p.change_7d / 100, 0.6, 1.8);
  const age = ageDays(asOf, p.listed_at);
  // The maturity curve is floored at a zero-day track record: a listing day
  // after the snapshot's as_of (a data quirk, none in this snapshot) must not
  // push the factor below the 0.8 a brand-new protocol gets.
  const curveAge = age === null ? null : Math.max(0, age);
  const maturityMult = curveAge === null ? 0.9 : 0.8 + 0.4 * (1 - Math.exp(-curveAge / 720));
  const implied = Math.max(1, Math.round(p.tvl_usd * multiple * growthMult * maturityMult));
  return { implied, multiple, growthMult, maturityMult, age };
}

/** The model's estimate of what p's token would be worth if it launched today. */
export function impliedValue(p: Protocol, asOf: string, mults: Multiples): number {
  return valueParts(p, asOf, mults).implied;
}

// ------------------------------------------------------------------ farm plans

/** The gas line for a step, by the chain the plan runs on. */
function gasText(chain: string): string {
  if (chain === 'Ethereum') return 'budget $60-150 in total gas over the plan at typical mainnet fees';
  if (chain === 'Solana') return 'budget $2-10 in total fees, since transactions cost a fraction of a cent';
  if (['Base', 'Arbitrum', 'Optimism', 'zkSync', 'Linea', 'Scroll', 'Polygon'].includes(chain)) {
    return 'budget $5-20 in total gas, since transactions there cost a few cents';
  }
  return 'budget $20-60 in total network fees';
}

/** The working-capital line for a step, by the protocol's size. */
function capitalText(tvl: number): string {
  if (tvl >= 500_000_000) return '$2,000-$10,000 of working capital';
  if (tvl >= 100_000_000) return '$1,000-$5,000 of working capital';
  if (tvl >= 25_000_000) return '$500-$2,500 of working capital';
  return '$200-$1,000 of working capital';
}

/** The horizon line for a step, by the protocol's track record. */
function horizonText(age: number | null): string {
  if (age !== null && age >= 365) return '8-12 weeks';
  if (age !== null && age >= 90) return '6-10 weeks';
  return '4-8 weeks';
}

interface Playbook {
  /** The core loop, as a sentence fragment with the name and chain filled in. */
  first: (name: string, chain: string) => string;
  /** A second, different line of activity, as a sentence fragment. */
  second: (name: string, chain: string) => string;
}

const PLAYBOOKS: Record<string, Playbook> = {
  Dexs: {
    first: (n, c) => `swap $300-$800 a week through ${n}'s deepest pools on ${c}, favouring pairs you actually want exposure to`,
    second: (n) => `provide $500-$2,000 of liquidity to one of ${n}'s main pools and leave it in place rather than hopping between pools`,
  },
  Lending: {
    first: (n, c) => `supply $500-$2,000 of a blue-chip asset to ${n} on ${c} and keep it supplied, topping up on dips rather than withdrawing`,
    second: (n) => `take one modest, well-collateralised borrow against the supply on ${n} and repay it in full, showing both sides of the market`,
  },
  Bridge: {
    first: (n) => `bridge $300-$1,000 to a new chain through ${n} once a week, varying the routes and destination chains`,
    second: (n) => `bridge funds back through ${n} on a different corridor and hold the bridged assets at the destination instead of round-tripping instantly`,
  },
  'Canonical Bridge': {
    first: (n) => `deposit $300-$1,000 from Ethereum into ${n} on a regular cadence and keep the funds working on the destination chain`,
    second: (n) => `use dapps on the chain ${n} serves with the bridged funds, then withdraw a portion back through ${n} to complete the full cycle`,
  },
  Derivatives: {
    first: (n) => `open small, hedged perpetual positions on ${n} totalling $300-$1,000 of margin, and close them cleanly each week`,
    second: (n) => `trade a second market or expiry on ${n} so the activity is not one repeated pair, keeping leverage low throughout`,
  },
  Yield: {
    first: (n, c) => `deposit $500-$2,000 into ${n}'s flagship vault on ${c} and leave the position in place to compound`,
    second: (n) => `split a second deposit across another ${n} vault or strategy so the activity covers more than one product`,
  },
  'Liquid Staking': {
    first: (n, c) => `stake $500-$2,000 through ${n} on ${c} and hold the liquid staking token instead of selling it straight away`,
    second: () => `use the staking token in one DeFi position, a pool or a lending market, so it earns beyond the base staking yield`,
  },
  'Liquid Restaking': {
    first: (n) => `restake $500-$2,000 of ETH or a liquid staking token through ${n} and keep the position open across the whole horizon`,
    second: (n) => `top up or adjust the restake when ${n} adds a new operator or AVS, spreading exposure instead of concentrating it`,
  },
  CDP: {
    first: (n) => `open a vault on ${n} with $500-$2,000 of collateral at a conservative ratio and mint a modest amount of its stablecoin`,
    second: (n) => `use the minted stablecoin in one real payment or pool, then repay part of the debt so the ${n} vault shows a full borrow-repay cycle`,
  },
  RWA: {
    first: (n, c) => `buy $500-$2,000 of one of ${n}'s tokenised real-world assets on ${c} and hold it for the yield rather than flipping it`,
    second: (n) => `add a second asset or a second tranche on ${n} once the first position is seasoned, building a small ladder of maturities`,
  },
  'Risk Curators': {
    first: (n) => `allocate $500-$2,000 to a vault curated through ${n} and keep the allocation in place while the curator's strategy runs`,
    second: (n) => `follow the curator's rebalances and add a second curated vault on ${n} so the history spans more than one strategy`,
  },
  'Onchain Capital Allocator': {
    first: (n, c) => `allocate $500-$2,000 through ${n}'s main strategy on ${c} and leave the capital deployed instead of churning it`,
    second: (n) => `rotate a smaller second allocation into another ${n} strategy, noting why each allocation was chosen`,
  },
  'Leveraged Farming': {
    first: (n) => `open one leveraged farm on ${n} with $500-$1,500 of equity at low leverage and check the position's health every week`,
    second: (n) => `unwind and reopen the farm on ${n} once, mid-horizon, at a similar size, showing a full cycle rather than a single deposit`,
  },
  CEX: {
    first: (n) => `trade $300-$1,000 a week of spot volume on ${n}, using pairs you would trade anyway rather than churning`,
    second: (n) => `use one more ${n} product, such as earn or convert, so the account shows breadth, and keep a working balance on the exchange`,
  },
  Chain: {
    first: (n) => `be active on ${n} itself: hold a balance, make a few real transactions a week and try its flagship dapps`,
    second: (n) => `bridge a second asset onto ${n} and use a different category of dapp there, building history across the chain`,
  },
  Payments: {
    first: (n, c) => `route $200-$800 a month of real payments through ${n} on ${c}, paying actual bills or people where possible`,
    second: (n) => `hold a working balance with ${n} between payments and try one extra feature, such as a card payment or a cross-border transfer`,
  },
  Gaming: {
    first: (n) => `play ${n} in short sessions each week and make the small in-game purchases the game is built around`,
    second: (n) => `join ${n}'s seasonal events, quests or tournaments when they run, and hold on to any in-game assets earned`,
  },
};

const DEFAULT_PLAYBOOK: Playbook = {
  first: (n, c) => `use ${n}'s main product on ${c} every week with $300-$1,000 of real activity, the way a genuine user would`,
  second: (n) => `try a second feature of ${n} alongside the main one, so the history is not a single repeated action`,
};

/** Exactly five concrete steps a farmer can start this week, sized to the protocol. */
export function farmSteps(p: Protocol, age: number | null): string[] {
  const chain = p.chains[0] ?? 'Ethereum';
  const horizon = horizonText(age);
  const playbook = (p.category !== null ? PLAYBOOKS[p.category] : undefined) ?? DEFAULT_PLAYBOOK;
  return [
    `Use a fresh wallet for ${p.name} only. Fund it on ${chain} with ${capitalText(p.tvl_usd)} and ${gasText(chain)}, then bookmark the official app and verify contract addresses against the project docs before signing.`,
    `Build the core position: ${playbook.first(p.name, chain)}. Repeat on a weekly cadence and keep sizes steady instead of chasing one big week.`,
    `Add a second line of activity: ${playbook.second(p.name, chain)}. Rotate it in on alternate weeks so both lines show a real, ongoing pattern of use rather than a single burst.`,
    `Hold the position over the full ${horizon} horizon: vote in governance when polls open, finish official quests or seasonal tasks when ${p.name} offers them, and avoid sudden spikes or silent weeks that look farmed.`,
    `Check your points, tier or eligibility on ${p.name}'s official tracker once a month and keep your own records of deposits, volumes and dates. Exit rule: stop adding capital if ${p.name}'s TVL falls 30% from here or no points program appears within ${horizon}.`,
  ];
}

// ------------------------------------------------------------------ the board and the radar

/**
 * Score every rankable pre-token protocol and rank the board by implied
 * value. Pre-token protocols the watchlist's rules set aside (wrapped,
 * staked, bridged, versioned or exchange products) are not ranked: their
 * token story already trades or is not a launch of their own.
 */
export function buildBoard(snapshot: Snapshot): BoardRow[] {
  const mults = categoryMultiples(snapshot);
  const scored = snapshot.protocols
    .filter((p) => isPreToken(p) && isRankable(p))
    .map((p) => ({ p, parts: valueParts(p, snapshot.as_of, mults) }));
  scored.sort((a, b) => {
    if (b.parts.implied !== a.parts.implied) return b.parts.implied - a.parts.implied;
    if (b.p.tvl_usd !== a.p.tvl_usd) return b.p.tvl_usd - a.p.tvl_usd;
    return a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0;
  });
  return scored.map(({ p, parts }, i) => ({
    slug: p.slug,
    name: p.name,
    rank: i + 1,
    implied_value_usd: parts.implied,
    farm_steps: farmSteps(p, parts.age),
  }));
}

/** The tokenized protocols, biggest market cap first: the comparables the multiples come from. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  const rows = snapshot.protocols
    .filter((p) => !isPreToken(p))
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      symbol: p.symbol,
      category: p.category,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      multiple: p.mcap_usd !== null && p.tvl_usd > 0 ? Math.round((p.mcap_usd / p.tvl_usd) * 100) / 100 : null,
    }));
  rows.sort((a, b) => {
    const am = a.mcap_usd ?? -1;
    const bm = b.mcap_usd ?? -1;
    if (bm !== am) return bm - am;
    return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
  });
  return rows;
}

/** The board plus everything the dashboard needs, in one deterministic object. */
export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: Radar } {
  const mults = categoryMultiples(snapshot);
  const board = buildBoard(snapshot);
  const bySlug = new Map(snapshot.protocols.map((p) => [p.slug, p]));
  const watch = new Set(snapshot.watchlist);

  const rows: RadarRow[] = board.map((row) => {
    const p = bySlug.get(row.slug)!;
    const parts = valueParts(p, snapshot.as_of, mults);
    return {
      ...row,
      category: p.category,
      chains: p.chains.slice(),
      tvl_usd: p.tvl_usd,
      change_7d: p.change_7d,
      age_days: parts.age,
      multiple_used: round3(parts.multiple),
      growth_mult: round3(parts.growthMult),
      maturity_mult: round3(parts.maturityMult),
      watchlist: watch.has(row.slug),
    };
  });

  const multiples: CategoryMultiple[] = Object.keys(mults.byCategory)
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
    .map((category) => ({ category, multiple: round3(mults.byCategory[category]!), samples: mults.samples[category]! }));

  const pre = snapshot.protocols.filter(isPreToken).length;
  const byReason: { category: number; version: number; name: number; exchange: number } = {
    category: 0,
    version: 0,
    name: 0,
    exchange: 0,
  };
  let setAsideTotal = 0;
  for (const p of snapshot.protocols) {
    if (!isPreToken(p)) continue;
    const reason = rankExclusionReason(p);
    if (reason !== null) {
      byReason[reason] += 1;
      setAsideTotal += 1;
    }
  }
  const radar: Radar = {
    as_of: snapshot.as_of,
    floor_usd: snapshot.floor_usd,
    counts: {
      protocols: snapshot.protocols.length,
      pre_token: pre,
      ranked: board.length,
      tokenized: snapshot.protocols.length - pre,
      watchlist: snapshot.watchlist.length,
    },
    set_aside: { total: setAsideTotal, by_reason: byReason },
    multiples,
    rows,
    live: liveRows(snapshot),
  };
  return { board, radar };
}

/** The dashboard's data file: the whole radar on one window global. */
export function dataScript(radar: Radar): string {
  return `window.RADAR = ${JSON.stringify(radar)};\n`;
}

// ------------------------------------------------------------------ the self-check

/**
 * The board's own gate, mirrored: the first reason this board is not a board
 * the competition can take, or null when it is. main.ts refuses to write a
 * board this function complains about.
 */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) return `board holds ${board.length} rows, outside 100..4000`;
  const known = new Set(snapshot.protocols.map((p) => p.slug));
  const seen = new Set<string>();
  let previous = Number.POSITIVE_INFINITY;
  let first = 0;
  let allEqual = true;
  for (let i = 0; i < board.length; i++) {
    const row = board[i]!;
    if (seen.has(row.slug)) return `slug ${row.slug} appears twice`;
    seen.add(row.slug);
    if (!known.has(row.slug)) return `slug ${row.slug} is not in the snapshot`;
    if (row.rank !== i + 1) return `row ${row.slug} has rank ${row.rank}, expected ${i + 1}`;
    const v = row.implied_value_usd;
    if (!Number.isInteger(v) || v <= 0) return `row ${row.slug} has implied value ${v}, not a positive integer`;
    if (v > 1e14) return `row ${row.slug} has implied value ${v}, over 1e14`;
    if (v > previous) return `implied value rises at rank ${row.rank} (${previous} then ${v})`;
    if (i === 0) first = v;
    else if (v !== first) allEqual = false;
    previous = v;
    if (!Array.isArray(row.farm_steps) || row.farm_steps.length < 3 || row.farm_steps.length > 12) {
      return `row ${row.slug} has ${Array.isArray(row.farm_steps) ? row.farm_steps.length : 'no'} farm steps, outside 3..12`;
    }
    for (const step of row.farm_steps) {
      if (typeof step !== 'string') return `row ${row.slug} has a farm step that is not a string`;
      const len = step.trim().length;
      if (len < 20 || len > 600) return `row ${row.slug} has a farm step of ${len} characters, outside 20..600`;
    }
  }
  if (allEqual) return 'every row has the same implied value';
  for (const slug of snapshot.watchlist) {
    if (!seen.has(slug)) return `watchlist protocol ${slug} is missing from the board`;
  }
  return null;
}

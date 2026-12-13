/** F&O profit and loss: non-speculative business income. Each contract is matched FIFO, long or short. */
export interface FnoTrade {
  symbol: string;
  date: string;
  side: "BUY" | "SELL";
  qty: number;
  price: number;
}

export interface FnoReport {
  /** Realised P&L per contract. */
  bySymbol: { symbol: string; pnl: number; turnover: number; open: number }[];
  pnl: number;
  /** Tax-audit turnover: sum of absolute profit and loss of each closed trade. */
  turnover: number;
}

const r2 = (n: number) => Math.round(n * 100) / 100;

export function computeFno(trades: FnoTrade[]): FnoReport {
  const sorted = [...trades].sort((a, b) => a.date.localeCompare(b.date));
  const book = new Map<string, { qty: number; price: number }[]>(); // +qty long lots, -qty short lots
  const stats = new Map<string, { pnl: number; turnover: number }>();
  for (const t of sorted) {
    const lots = book.get(t.symbol) ?? [];
    book.set(t.symbol, lots);
    const st = stats.get(t.symbol) ?? { pnl: 0, turnover: 0 };
    stats.set(t.symbol, st);
    const dir = t.side === "BUY" ? 1 : -1;
    let left = t.qty;
    while (left > 0 && lots.length && Math.sign(lots[0]!.qty) === -dir) {
      const lot = lots[0]!;
      const q = Math.min(Math.abs(lot.qty), left);
      // Closing a long (dir -1): sell - buy. Closing a short (dir +1): sell(lot) - buy(now).
      const gain = dir === -1 ? q * (t.price - lot.price) : q * (lot.price - t.price);
      st.pnl += gain;
      st.turnover += Math.abs(gain);
      lot.qty += dir * q;
      left -= q;
      if (lot.qty === 0) lots.shift();
    }
    if (left > 0) lots.push({ qty: dir * left, price: t.price });
  }
  const bySymbol = [...stats.entries()].map(([symbol, s]) => ({
    symbol,
    pnl: r2(s.pnl),
    turnover: r2(s.turnover),
    open: (book.get(symbol) ?? []).reduce((n, l) => n + l.qty, 0),
  }));
  return {
    bySymbol,
    pnl: r2(bySymbol.reduce((n, s) => n + s.pnl, 0)),
    turnover: r2(bySymbol.reduce((n, s) => n + s.turnover, 0)),
  };
}

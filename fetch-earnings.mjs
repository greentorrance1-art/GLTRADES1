// Runs on GitHub every weekday morning (see .github/workflows/earnings.yml).
// Pulls the next 7 days of earnings from Finnhub, keeps only the big names that
// move SPY / QQQ / MNQ, and saves them to data/earnings.json for the dashboard.
// The Finnhub key lives in GitHub Secrets (FINNHUB_KEY), never in the website code.
import { writeFileSync, mkdirSync } from 'node:fs';

const KEY = process.env.FINNHUB_KEY;
if (!KEY) { console.error('FINNHUB_KEY secret is missing'); process.exit(1); }

// Biggest index movers = HIGH, other names you watch = MED
const HIGH = ['AAPL', 'MSFT', 'NVDA', 'AMZN', 'GOOGL', 'META', 'AVGO', 'TSLA'];
const MED = ['COST', 'NFLX', 'AMD', 'ADBE', 'PLTR', 'ORCL', 'CRM', 'MU', 'QCOM', 'INTC', 'TSM', 'JPM', 'PYPL', 'BABA'];

const day = n => { const d = new Date(); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const from = day(-1), to = day(8);

const res = await fetch(`https://finnhub.io/api/v1/calendar/earnings?from=${from}&to=${to}&token=${KEY}`);
if (!res.ok) { console.error('Finnhub error', res.status, await res.text()); process.exit(1); }
const data = await res.json();

const events = (data.earningsCalendar || [])
  .filter(e => HIGH.includes(e.symbol) || MED.includes(e.symbol))
  .map(e => ({
    date: e.date,
    when: e.hour === 'bmo' ? 'bmo' : e.hour === 'amc' ? 'amc' : 'tbd',
    symbol: e.symbol,
    impact: HIGH.includes(e.symbol) ? 'high' : 'med'
  }))
  .sort((a, b) => (a.date + a.symbol).localeCompare(b.date + b.symbol));

mkdirSync('data', { recursive: true });
writeFileSync('data/earnings.json', JSON.stringify({ updated: new Date().toISOString(), events }, null, 2) + '\n');
console.log(`Saved ${events.length} earnings from ${from} to ${to}`);

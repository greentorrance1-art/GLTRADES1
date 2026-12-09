// ─── GL Dashboard: today bar, trend check, calculator, game plan, movers, edge ──
// Loaded after app.js. Uses globals from app.js: db, currentUser, window.trades,
// window.userSettings, window.userDocData, escHtml, formatCurrency.

(function () {
  // ── Helpers ────────────────────────────────────────────────────────────────
  const $ = id => document.getElementById(id);
  const num = v => { const x = parseFloat(String(v == null ? '' : v).replace(/[$,\s]/g, '')); return isNaN(x) ? 0 : x; };
  const money = n => '$' + Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const signed = n => (n < 0 ? '−' : '') + money(n);

  function etNow() {
    const p = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/New_York', hour12: false, year: 'numeric', month: '2-digit',
      day: '2-digit', hour: '2-digit', minute: '2-digit', weekday: 'short'
    }).formatToParts(new Date()).reduce((o, x) => (o[x.type] = x.value, o), {});
    const h = p.hour === '24' ? 0 : +p.hour;
    return { date: `${p.year}-${p.month}-${p.day}`, mins: h * 60 + (+p.minute), weekday: p.weekday };
  }
  const addDays = (dateStr, n) => {
    const d = new Date(dateStr + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  };
  const toMins = t => { const [h, m] = String(t || '0:0').split(':').map(Number); return h * 60 + (m || 0); };
  const fmtTime = mins => {
    const h = Math.floor(mins / 60), m = mins % 60, ap = h >= 12 ? 'PM' : 'AM';
    return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${ap}`;
  };
  const fmtDay = dateStr => new Date(dateStr + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });

  const doc = () => (window.userDocData = window.userDocData || {});
  function saveUserDoc(partial) {
    Object.assign(doc(), partial);
    if (typeof currentUser === 'undefined' || !currentUser) return;
    db.collection('users').doc(currentUser).set(partial, { merge: true })
      .catch(err => console.error('Dashboard save failed:', err));
  }
  function saveSetting(key, value) {
    window.userSettings = { ...(window.userSettings || {}), [key]: value };
    saveUserDoc({ settings: { [key]: value } });
  }
  let saveTimer = null;
  const debounce = fn => { clearTimeout(saveTimer); saveTimer = setTimeout(fn, 600); };

  // ── Settings with defaults ─────────────────────────────────────────────────
  function cfg() {
    const s = window.userSettings || {};
    // One balance for the whole site: Account section "Current Balance"
    const bal = doc().currentBalance != null ? doc().currentBalance : s.accountSize;
    return {
      account: bal != null && bal !== '' ? String(bal) : '',
      riskPct: s.riskPct != null ? s.riskPct : '5',
      goal: num(s.dailyGoal) || 150,
      maxTrades: num(s.maxTrades) || 2
    };
  }
  const maxRisk = () => { const c = cfg(); return num(c.account) * num(c.riskPct) / 100; };

  // ── Trade numbering: 1st, 2nd, 3rd trade of each day ───────────────────────
  window.getTradeNumbers = function () {
    const byDay = {};
    (window.trades || []).forEach(t => { if (t.date) (byDay[t.date] = byDay[t.date] || []).push(t); });
    const out = {};
    Object.values(byDay).forEach(list => {
      list.sort((a, b) => String(a.entryTime || '').localeCompare(String(b.entryTime || '')));
      list.forEach((t, i) => { out[t.id] = i + 1; });
    });
    return out;
  };

  // ── Market movers ──────────────────────────────────────────────────────────
  // Earnings come from data/earnings.json, refreshed every weekday by a GitHub job
  let earnings = [];
  let earningsLoaded = false;
  function loadEarnings() {
    if (earningsLoaded) return;
    earningsLoaded = true;
    fetch('data/earnings.json?v=' + Date.now())
      .then(r => r.ok ? r.json() : { events: [] })
      .then(d => {
        earnings = (d.events || []).map(e => ({
          date: e.date,
          time: e.when === 'bmo' ? '08:00' : e.when === 'amc' ? '16:05' : '12:00',
          label: e.when === 'bmo' ? 'Before open' : e.when === 'amc' ? 'After close' : 'Time TBD',
          name: `${e.symbol} earnings`, impact: e.impact === 'high' ? 'high' : 'med', earnings: true
        }));
        renderMovers(); renderToday();
      })
      .catch(() => {});
  }

  function allEvents() {
    const custom = (doc().customEvents || []).map((e, i) => ({ ...e, custom: true, idx: i }));
    return (window.OFFICIAL_CATALYSTS || []).concat(earnings, custom)
      .sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
  }
  function noTradeWindows(events) {
    // In-session big events: stop 5 min before, wait 45 min after. Overlaps merge.
    const win = events.filter(e => e.impact === 'high' && !e.earnings && toMins(e.time) >= 570 && toMins(e.time) < 960)
      .map(e => [toMins(e.time) - 5, toMins(e.time) + 45]).sort((a, b) => a[0] - b[0]);
    const merged = [];
    win.forEach(w => { const last = merged[merged.length - 1]; if (last && w[0] <= last[1]) last[1] = Math.max(last[1], w[1]); else merged.push(w.slice()); });
    return merged;
  }

  // ── Today bar + headline ───────────────────────────────────────────────────
  function renderToday() {
    const now = etNow(), c = cfg();
    const today = (window.trades || []).filter(t => t.date === now.date);
    const pl = today.reduce((s, t) => s + (t.pl || 0), 0);
    const dailyMax = maxRisk() * c.maxTrades;
    const left = Math.max(0, dailyMax - Math.max(0, -pl));
    // Rule: done after max trades, after the first win, or when the daily loss limit is used up
    const locked = today.length >= c.maxTrades || today.some(t => (t.pl || 0) > 0) || (dailyMax > 0 && left <= 0);

    const evToday = allEvents().filter(e => e.date === now.date);
    const windows = noTradeWindows(evToday);
    const upcoming = allEvents().filter(e => e.impact === 'high' && (e.date > now.date || (e.date === now.date && toMins(e.time) >= now.mins)));
    const next = upcoming[0];

    // Headline in plain words
    let head;
    const bigToday = evToday.find(e => e.impact === 'high' && !e.earnings && toMins(e.time) >= 570 && toMins(e.time) < 960);
    const bigPre = evToday.find(e => e.impact === 'high' && !e.earnings && toMins(e.time) < 570);
    const tomorrowBig = allEvents().find(e => e.impact === 'high' && !e.earnings && e.date === addDays(now.date, 1));
    const liveWin = windows.find(w => now.mins >= w[0] && now.mins < w[1]);
    const nextWin = windows.find(w => now.mins < w[0]);
    if (locked) head = "You're done for today. Protect what you made.";
    else if (liveWin) head = `${bigToday ? bigToday.name : 'Big news'} is live. No trades until ${fmtTime(liveWin[1])}.`;
    else if (bigToday && nextWin) head = `${bigToday.name} at ${fmtTime(toMins(bigToday.time))}. Be out of all trades by ${fmtTime(nextWin[0])}.`;
    else if (bigToday && windows.length && now.mins < 960) head = `${bigToday.name} is done. Trade only clean setups until the close.`;
    else if (bigPre) head = `${bigPre.name} at ${fmtTime(toMins(bigPre.time))}. Let the first 5-minute candle close before you trade.`;
    else if (tomorrowBig) head = `Quiet day. Tomorrow: ${tomorrowBig.name} at ${fmtTime(toMins(tomorrowBig.time))}.`;
    else head = 'No big events today. Follow your plan.';
    const session = now.mins < 570 ? 'Before the open' : now.mins < 960 ? 'Market open' : 'After the close';
    $('dash-date').textContent = `${fmtDay(now.date)} · ${fmtTime(now.mins)} ET · ${session}`;
    $('dash-headline').textContent = head;

    // P&L ring
    const pct = Math.max(0, Math.min(1, pl / c.goal));
    const C = 2 * Math.PI * 31;
    const ring = `<svg width="72" height="72" viewBox="0 0 76 76" role="img" aria-label="${Math.round(pct * 100)} percent of daily goal">
      <circle cx="38" cy="38" r="31" fill="none" stroke="var(--border-color)" stroke-width="9"></circle>
      <circle cx="38" cy="38" r="31" fill="none" stroke="${pl < 0 ? '#ef4444' : '#10b981'}" stroke-width="9" stroke-linecap="round"
        stroke-dasharray="${Math.max(4, pct * C)} ${C}" transform="rotate(-90 38 38)"></circle></svg>`;

    const boxes = Array.from({ length: c.maxTrades }, (_, i) => {
      const t = today[i];
      const cls = !t ? 'empty' : t.pl >= 0 ? 'win' : 'loss';
      return `<span class="gd-box ${cls}"></span>`;
    }).join('');

    let evCard;
    if (next) {
      const t = next.label || fmtTime(toMins(next.time));
      const when = next.date === now.date ? t : `${fmtDay(next.date)} · ${t}`;
      const sub = next.date === now.date && windows.length ? `No trades ${windows.map(w => `${fmtTime(w[0])}–${fmtTime(w[1])}`).join(', ')}` : 'Times in ET';
      evCard = `<div class="gd-label warn">NEXT BIG EVENT</div><div class="gd-big warn">${escHtml(next.name)}</div><div class="gd-sub warn">${when} · ${sub}</div>`;
    } else {
      evCard = `<div class="gd-label">NEXT BIG EVENT</div><div class="gd-big">None scheduled</div><div class="gd-sub">Add one in Market movers</div>`;
    }

    $('dash-today').innerHTML = `
      <div class="gd-card gd-row">${ring}<div><div class="gd-label">TODAY</div><div class="gd-big ${pl < 0 ? 'neg' : ''}">${signed(pl)}</div><div class="gd-sub">Goal ${money(c.goal).replace('.00', '')}</div>
        ${maxRisk() > 0 ? `<div class="gd-sub">Good day at your size: ${money(2 * maxRisk()).replace('.00', '')}–${money(4 * maxRisk()).replace('.00', '')}</div>` : ''}</div></div>
      <div class="gd-card ${locked ? 'gd-locked' : ''}"><div class="gd-label">TRADES</div><div class="gd-row tight">${boxes}<span class="gd-big">${today.length} of ${c.maxTrades}</span></div>
        <div class="gd-sub">${locked ? 'Done for today. Walk away.' : `Done after ${c.maxTrades} trades or 1 win`}</div></div>
      <div class="gd-card ${dailyMax > 0 && left <= 0 ? 'gd-locked' : ''}"><div class="gd-label">DAILY LOSS LIMIT</div><div class="gd-big">${dailyMax > 0 ? money(left) + ' left' : 'Add balance'}</div>
        <div class="gd-sub">${dailyMax > 0 ? `Stop for the day if you lose ${money(dailyMax).replace('.00', '')} (${c.maxTrades} trades × ${money(maxRisk()).replace('.00', '')})` : 'Enter your account balance first'}</div></div>
      <div class="gd-card ${next ? 'gd-warn' : ''}">${evCard}</div>`;
  }

  // ── My account: the one number everything else uses ────────────────────────
  function buildAccountCard() {
    const el = $('dash-account');
    if (!el || el.dataset.built) return;
    el.dataset.built = '1';
    el.innerHTML = `
      <div class="gd-label">MY ACCOUNT</div>
      <div class="gd-row">
        <label>BALANCE $<input id="acct-balance" inputmode="decimal" placeholder="1000"></label>
        <label>RISK %<input id="acct-risk" inputmode="decimal" placeholder="2"></label>
      </div>
      <div class="gd-sub" id="acct-line"></div>`;
    const onChange = () => {
      const bal = $('acct-balance').value, risk = $('acct-risk').value;
      doc().currentBalance = num(bal);
      window.userSettings = { ...(window.userSettings || {}), riskPct: risk };
      updateAccountLine(); renderToday(); computeCalc();
      debounce(() => {
        saveUserDoc({ currentBalance: num(bal), settings: { riskPct: risk } });
        if (typeof loadAccountData === 'function') setTimeout(loadAccountData, 400);
      });
    };
    $('acct-balance').addEventListener('input', onChange);
    $('acct-risk').addEventListener('input', onChange);
    refreshAccountCard();
  }
  function updateAccountLine() {
    const c = cfg(), mr = maxRisk();
    $('acct-line').textContent = mr > 0
      ? `Max loss per trade: ${money(mr)} · per day: ${money(mr * c.maxTrades)}`
      : 'Enter your trading account balance.';
  }
  window.refreshAccountCard = function () {
    if (!$('acct-balance')) return;
    const c = cfg();
    if (document.activeElement !== $('acct-balance')) $('acct-balance').value = c.account;
    if (document.activeElement !== $('acct-risk')) $('acct-risk').value = c.riskPct;
    updateAccountLine();
    if ($('dash-today')) { renderToday(); if ($('calc-entry')) computeCalc(); }
  };

  // ── Trend check ────────────────────────────────────────────────────────────
  const TFS = [['daily', 'Daily · 100 EMA'], ['15m', '15m · 8 & 21'], ['5m', '5m · 8 & 21'], ['1m', '1m · 8 & 21']];
  function plan() {
    const p = doc().dailyPlan || {};
    return { date: p.date || '', trend: p.trend || {}, levels: Array.isArray(p.levels) ? p.levels : [] };
  }
  function savePlan(p) { saveUserDoc({ dailyPlan: { date: etNow().date, trend: p.trend, levels: p.levels } }); }

  function renderTrend() {
    const p = plan();
    $('dash-trend').innerHTML = TFS.map(([k, label]) => {
      const v = p.trend[k];
      const cls = v === 'up' ? 'up' : v === 'down' ? 'down' : '';
      const word = v === 'up' ? 'Uptrend' : v === 'down' ? 'Downtrend' : 'Tap to set';
      return `<button class="gd-trend ${cls}" data-tf="${k}"><span>${label}</span><strong>${word}</strong></button>`;
    }).join('');
    $('dash-trend').querySelectorAll('button').forEach(b => b.addEventListener('click', () => {
      const p2 = plan(); const cur = p2.trend[b.dataset.tf];
      p2.trend = { ...p2.trend, [b.dataset.tf]: cur === 'up' ? 'down' : cur === 'down' ? '' : 'up' };
      savePlan(p2); renderTrend();
    }));
  }

  // ── Trade calculator ───────────────────────────────────────────────────────
  const calc = { inst: 'QQQ', mode: 'shares' };
  const MULT = { MNQ: 2, NQ: 20, MES: 5, ES: 50 };

  function buildCalc() {
    const el = $('dash-calc');
    if (!el || el.dataset.built) return;
    el.dataset.built = '1';
    const c = cfg();
    el.innerHTML = `
      <div class="gd-pills" id="calc-inst">${['QQQ', 'SPY', 'MNQ'].map(k => `<button data-v="${k}">${k}</button>`).join('')}
        <span class="gd-divider" id="calc-mode-sep"></span>
        <span id="calc-mode">${[['shares', 'Shares'], ['options', 'Options']].map(([k, l]) => `<button data-v="${k}">${l}</button>`).join('')}</span></div>
      <div class="gd-grid2">
        <label>ENTRY<input id="calc-entry" inputmode="decimal" placeholder="652.15"></label>
        <label><span id="calc-size-label">SHARES</span><input id="calc-size" inputmode="decimal" value="1"></label>
        <label class="pos">TARGET<input id="calc-target" inputmode="decimal" placeholder="654.50"></label>
        <label class="neg">STOP<input id="calc-stop" inputmode="decimal" placeholder="650.90"></label>
        <label class="opt">DELTA<input id="calc-delta" inputmode="decimal" placeholder="0.50"></label>
        <label class="opt">PRICE PAID PER CONTRACT<input id="calc-premium" inputmode="decimal" placeholder="1.80"></label>
      </div>
      <div class="gd-grid2 gd-results">
        <div class="gd-result win"><div class="gd-label">IF TARGET HITS</div><div class="gd-big" id="calc-gain">$0.00</div><div class="gd-sub" id="calc-gain-sub"></div></div>
        <div class="gd-result loss"><div class="gd-label">IF STOP HITS</div><div class="gd-big" id="calc-loss">$0.00</div><div class="gd-sub" id="calc-loss-sub"></div></div>
      </div>
      <div class="gd-verdict" id="calc-verdict"></div>
      <div class="gd-maxloss" id="calc-maxline"></div>`;
    el.querySelectorAll('#calc-inst > button').forEach(b => b.addEventListener('click', () => { calc.inst = b.dataset.v; computeCalc(); }));
    el.querySelectorAll('#calc-mode > button').forEach(b => b.addEventListener('click', () => { calc.mode = b.dataset.v; computeCalc(); }));
    el.querySelectorAll('input').forEach(i => i.addEventListener('input', computeCalc));
  }

  function computeCalc() {
    const isFut = calc.inst === 'MNQ', isOpt = !isFut && calc.mode === 'options';
    document.querySelectorAll('#calc-inst > button').forEach(b => b.classList.toggle('on', b.dataset.v === calc.inst));
    document.querySelectorAll('#calc-mode > button').forEach(b => b.classList.toggle('on', b.dataset.v === calc.mode));
    $('calc-mode').style.display = $('calc-mode-sep').style.display = isFut ? 'none' : '';
    document.querySelectorAll('#dash-calc .opt').forEach(l => { l.style.display = isOpt ? '' : 'none'; });
    $('calc-size-label').textContent = isFut || isOpt ? 'CONTRACTS' : 'SHARES';

    const entry = num($('calc-entry').value), target = num($('calc-target').value), stop = num($('calc-stop').value);
    const size = num($('calc-size').value), delta = num($('calc-delta').value), premium = num($('calc-premium').value);
    const per = isFut ? MULT[calc.inst] : isOpt ? delta * 100 : 1;
    const fee = isFut ? ((window.userSettings && window.userSettings.commissionPerSide != null) ? num(window.userSettings.commissionPerSide) : 0.94) * 2 * size : 0;
    const move = Math.abs(target - entry), risk = Math.abs(entry - stop);
    let gain = move * per * size - fee, loss = risk * per * size + fee;
    if (isOpt && premium > 0) loss = Math.min(loss, premium * 100 * size);
    const mr = maxRisk(), cc = cfg();
    $('calc-maxline').innerHTML = mr > 0
      ? `Max loss per trade: <b>${money(mr)}</b> (${escHtml(String(cc.riskPct))}% of ${money(num(cc.account)).replace('.00', '')})`
      : 'Add your balance in <b>My account</b> at the top to check risk.';

    const ready = entry && target && stop && size && per;
    $('calc-gain').textContent = ready ? '+' + money(gain) : '$0.00';
    $('calc-loss').textContent = ready ? '−' + money(loss) : '$0.00';
    const pts = v => v.toFixed(2).replace(/\.00$/, '');
    const ptWord = v => (Math.abs(v - 1) < 1e-9 ? 'point' : 'points');
    $('calc-gain-sub').textContent = !ready ? '' : isFut ? `${pts(move)} ${ptWord(move)} move · after fees` : `$${move.toFixed(2)} move${isOpt ? ' · estimate' : ''}`;
    $('calc-loss-sub').textContent = !ready ? '' : (isFut ? `${pts(risk)} ${ptWord(risk)} against you` : `$${risk.toFixed(2)} against you`) + (isOpt && premium > 0 ? ` · max ${money(premium * 100 * size)}` : '');

    const v = $('calc-verdict');
    if (!ready) { v.className = 'gd-verdict'; v.innerHTML = 'Enter entry, target, stop and size.'; return; }
    if (target === entry || stop === entry || (target - entry) * (stop - entry) > 0) {
      v.className = 'gd-verdict warn'; v.innerHTML = '<b>Check your numbers.</b> Target and stop must be on opposite sides of your entry.'; return;
    }
    const rr = loss > 0 ? gain / loss : 0;
    const fit = risk * per > 0 ? Math.floor((mr - 0.0001) / (risk * per + (isFut ? fee / Math.max(size, 1) : 0))) : 0;
    const unit = isFut || isOpt ? 'contract' : 'share';
    if (mr > 0 && loss > mr) {
      v.className = 'gd-verdict warn';
      v.innerHTML = `<b>Too much risk.</b> Your stop costs ${money(loss)}. Your max is ${money(mr)}. ` +
        (fit >= 1 ? `Use ${fit} ${unit}${fit === 1 ? '' : 's'} or a tighter stop.` : 'Tighten your stop or skip this trade.');
    } else if (rr < 1.5) {
      v.className = 'gd-verdict warn'; v.innerHTML = `<b>Not worth it.</b> You make $${rr.toFixed(2)} for every $1 you risk. Aim for $1.50 or more.`;
    } else {
      v.className = 'gd-verdict good'; v.innerHTML = `<b>Good trade.</b> You make $${rr.toFixed(2)} for every $1 you risk${mr > 0 ? ', and the stop fits your max loss' : ''}.`;
    }
  }

  window.loadIntoCalc = function (entry, target, stop) {
    if (calc.inst === 'MNQ') calc.inst = 'QQQ';
    $('calc-entry').value = entry; $('calc-target').value = target; $('calc-stop').value = stop;
    computeCalc();
    $('dash-calc').scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  // ── Game plan ──────────────────────────────────────────────────────────────
  function renderPlan() {
    const p = plan(), today = etNow().date;
    const old = p.levels.length && p.date && p.date !== today;
    $('plan-note').textContent = old ? `These levels are from ${fmtDay(p.date)}. Update them for today.` : 'Set before the open. Then just follow it.';
    const rows = p.levels.map((l, i) => `
      <tr>
        <td><div class="gd-level">${escHtml(l.level)}</div><div class="gd-mini">${escHtml(l.kind || '')}</div></td>
        <td>${escHtml(l.cond || '')}</td>
        <td><span class="gd-do ${l.act === 'short' ? 'short' : 'long'}">${l.act === 'short' ? 'Short / Puts' : 'Long / Calls'}</span></td>
        <td>${escHtml(l.stop || '')}</td>
        <td>${escHtml(l.target || '')}</td>
        <td class="gd-actions"><button class="gd-btn-sm" data-calc="${i}">Calculate</button><button class="gd-x" data-del="${i}" aria-label="Remove level">×</button></td>
      </tr>`).join('');
    $('plan-body').innerHTML = rows || '<tr><td colspan="6" class="gd-empty">No levels yet. Add your levels before the open.</td></tr>';
    $('plan-body').querySelectorAll('[data-calc]').forEach(b => b.addEventListener('click', () => {
      const l = plan().levels[b.dataset.calc]; window.loadIntoCalc(l.level, l.target, l.stop);
    }));
    $('plan-body').querySelectorAll('[data-del]').forEach(b => b.addEventListener('click', () => {
      const p2 = plan(); p2.levels.splice(+b.dataset.del, 1); savePlan(p2); renderPlan();
    }));
  }
  function setupPlanForm() {
    const f = $('plan-form');
    if (!f || f.dataset.ready) return;
    f.dataset.ready = '1';
    $('plan-add-btn').addEventListener('click', () => { f.hidden = !f.hidden; });
    f.addEventListener('submit', e => {
      e.preventDefault();
      const v = id => $(id).value.trim();
      if (!v('pl-level')) return;
      const p = plan();
      p.levels.push({ level: v('pl-level'), kind: v('pl-kind'), cond: v('pl-cond'), act: v('pl-act'), stop: v('pl-stop'), target: v('pl-target') });
      p.levels.sort((a, b) => num(b.level) - num(a.level));
      savePlan(p); f.reset(); f.hidden = true; renderPlan();
    });
    $('plan-clear-btn').addEventListener('click', () => {
      if (!confirm('Clear all levels and trend for a new day?')) return;
      savePlan({ trend: {}, levels: [] }); renderPlan(); renderTrend();
    });
  }


  // ── "Tell it your plan": turn a plain sentence into a game plan level ──────
  // Example: "652.15 resistance. If it breaks above and the retest holds, long. Stop 650.90, target 654.50"
  // One level per line (or separate levels with ";").
  const NUM = '(\\d{1,6}(?:,\\d{3})*(?:\\.\\d+)?)';
  function parsePlanLine(line) {
    const text = line.trim();
    if (!text) return null;
    const lower = text.toLowerCase();
    const grab = re => { const m = lower.match(re); return m ? m[1].replace(/,/g, '') : ''; };
    const stop = grab(new RegExp('(?:stop(?:\\s*loss)?|sl)\\s*(?:at|is|:|=|@)?\\s*' + NUM));
    const target = grab(new RegExp('(?:target|tgt|tp|take\\s*profit|exit)\\s*(?:at|is|:|=|@)?\\s*' + NUM));
    // Level = the first number that isn't the stop or target
    const used = [stop, target];
    // Skip timeframes and percents like 15m, 5 min, 2%
    const nums = [...lower.matchAll(/\d{1,6}(?:,\d{3})*(?:\.\d+)?(?!\d|\s*(?:m\b|min|minute|sec|%|x\b))/g)].map(m => m[0].replace(/,/g, ''));
    const level = nums.find(n => !used.includes(n) && parseFloat(n) >= 10) || '';
    if (!level) return { error: `Couldn't find a price level in: "${text}"` };
    const short = /\b(short|shorts|puts?|sell|selling|bearish)\b/.test(lower);
    const kinds = [['prev day high', 'PREV DAY HIGH'], ['pdh', 'PREV DAY HIGH'], ['prev day low', 'PREV DAY LOW'], ['pdl', 'PREV DAY LOW'],
      ['supply', 'SUPPLY ZONE'], ['demand', 'DEMAND ZONE'], ['resistance', 'RESISTANCE'], ['support', 'SUPPORT']];
    const kind = (kinds.find(([k]) => lower.includes(k)) || [null, short ? 'RESISTANCE' : 'SUPPORT'])[1];
    // Condition = the words after "if", up to the action / stop / target
    let cond = '';
    const m = text.match(/\bif\b\s+(.+?)(?=[,.;]?\s*(?:then\b|\b(?:i'?ll|go|take)\b|\blong\b|\bshort\b|\bcalls?\b|\bputs?\b|\bbuy\b|\bsell\b|\bstop\b|\btarget\b|$))/i);
    if (m) cond = m[1].replace(/^(?:it|price|we)\s+/i, '').replace(/[,.;\s]+$/, '');
    cond = cond.charAt(0).toUpperCase() + cond.slice(1);
    return { level, kind, cond: cond.slice(0, 60), act: short ? 'short' : 'long', stop, target };
  }

  function setupPlanText() {
    const box = $('plan-text'), btn = $('plan-text-btn'), msg = $('plan-text-msg');
    if (!box || box.dataset.ready) return;
    box.dataset.ready = '1';
    btn.addEventListener('click', () => {
      const lines = box.value.split(/\n|;/).map(x => x.trim()).filter(Boolean);
      if (!lines.length) { msg.textContent = 'Type your plan first.'; msg.className = 'gd-sub warn-text'; return; }
      const p = plan(); const added = []; const problems = [];
      lines.forEach(l => {
        const r = parsePlanLine(l);
        if (!r) return;
        if (r.error) { problems.push(r.error); return; }
        p.levels = p.levels.filter(x => x.level !== r.level); // same level again = update it
        p.levels.push(r);
        added.push(r);
        if (!r.stop || !r.target) problems.push(`${r.level} has no ${!r.stop ? 'stop' : 'target'}. Type that line again with "${!r.stop ? 'stop' : 'target'}" and a price.`);
      });
      p.levels.sort((a, b) => num(b.level) - num(a.level));
      if (added.length) { savePlan(p); renderPlan(); box.value = ''; }
      msg.className = problems.length ? 'gd-sub warn-text' : 'gd-sub good-text';
      msg.textContent = (added.length ? `Added ${added.map(a => `${a.level} (${a.act === 'short' ? 'short' : 'long'})`).join(', ')}. ` : '') + problems.join(' ');
    });
  }
  window.__parsePlanLine = parsePlanLine;

  // Why each event matters, in plain words
  function whyItMatters(e) {
    const n = e.name.toLowerCase();
    if (e.earnings) return e.label === 'After close'
      ? 'Big tech results move the whole Nasdaq. Expect a gap at tomorrow\'s open.'
      : e.label === 'Before open' ? 'Big tech results move the whole Nasdaq. Expect a fast open.'
      : 'Big tech results move the whole Nasdaq.';
    if (n.includes('fed rate')) return 'Sets interest rates. Higher rates hurt tech (QQQ, MNQ). Expect big swings both ways.';
    if (n.includes('fed chair')) return 'Hints at future rates. Can flip the 2:00 move in seconds.';
    if (n.includes('cpi')) return 'Inflation. Hotter than expected = stocks drop. Cooler = stocks rally.';
    if (n.includes('jobs')) return 'Hiring. A big surprise either way changes rate bets and moves the open.';
    if (n.includes('ppi')) return 'Business-level inflation. An early hint for CPI. Usually a smaller move.';
    if (n.includes('pce')) return 'The Fed\'s favorite inflation number. Hot = rate fears = selling.';
    if (n.includes('gdp (first')) return 'How fast the economy grew. A big surprise moves the whole market.';
    if (n.includes('gdp')) return 'Revised growth number. Usually a smaller move unless it changes a lot.';
    return '';
  }

  // ── Market movers ──────────────────────────────────────────────────────────
  function renderMovers() {
    const now = etNow();
    const evs = allEvents();
    const todays = evs.filter(e => e.date === now.date);
    const later = evs.filter(e => e.date > now.date && e.date <= addDays(now.date, 7) && e.impact === 'high').slice(0, 4);
    const row = (e, showDay) => `
      <li class="gd-ev ${e.impact === 'high' ? 'high' : ''}">
        <span class="gd-ev-time">${showDay ? fmtDay(e.date).split(',')[0] + '<br>' : ''}${e.label || fmtTime(toMins(e.time))}</span>
        <span class="gd-ev-name">${escHtml(e.name)}${whyItMatters(e) ? `<span class="gd-ev-why">${escHtml(whyItMatters(e))}</span>` : ''}</span>
        <span class="gd-ev-tag">${e.impact === 'high' ? 'HIGH' : e.impact === 'med' ? 'MED' : 'LOW'}</span>
        ${e.custom ? `<button class="gd-x" data-del-ev="${e.idx}" aria-label="Remove event">×</button>` : ''}
      </li>`;
    $('movers-today').innerHTML = todays.length ? todays.map(e => row(e, false)).join('') : '<li class="gd-empty">Nothing big today.</li>';
    $('movers-next').innerHTML = later.length ? later.map(e => row(e, true)).join('') : '<li class="gd-empty">Nothing big in the next 7 days.</li>';
    document.querySelectorAll('[data-del-ev]').forEach(b => b.addEventListener('click', () => {
      const list = (doc().customEvents || []).slice(); list.splice(+b.dataset.delEv, 1);
      saveUserDoc({ customEvents: list }); renderMovers(); renderToday();
    }));
  }
  function setupMoversForm() {
    const f = $('ev-form');
    if (!f || f.dataset.ready) return;
    f.dataset.ready = '1';
    $('ev-add-btn').addEventListener('click', () => { f.hidden = !f.hidden; if (!$('ev-date').value) $('ev-date').value = etNow().date; });
    f.addEventListener('submit', e => {
      e.preventDefault();
      if (!$('ev-name').value.trim() || !$('ev-date').value || !$('ev-time').value) return;
      const list = (doc().customEvents || []).concat([{ date: $('ev-date').value, time: $('ev-time').value, name: $('ev-name').value.trim(), impact: $('ev-impact').value }]);
      saveUserDoc({ customEvents: list }); f.reset(); f.hidden = true; renderMovers(); renderToday();
    });
  }

  // ── Your edge (from your own trades) ───────────────────────────────────────
  function renderEdge() {
    const trades = window.trades || [], c = cfg();
    const el = $('dash-edge');
    if (trades.length < 5) { el.innerHTML = '<div class="gd-empty">Log or import at least 5 trades to see your edge.</div>'; return; }
    const nums = window.getTradeNumbers();
    const days = {};
    trades.forEach(t => { if (!t.date) return; const d = days[t.date] = days[t.date] || { n: 0, pl: 0 }; d.n++; d.pl += t.pl || 0; });
    const dv = Object.values(days);
    const small = dv.filter(d => d.n <= c.maxTrades), big = dv.filter(d => d.n > c.maxTrades);
    const sum = a => a.reduce((s, d) => s + d.pl, 0);
    const green = a => a.length ? Math.round(a.filter(d => d.pl > 0).length / a.length * 100) : 0;
    const wr = list => list.length ? Math.round(list.filter(t => t.pl > 0).length / list.length * 100) : 0;
    const first = trades.filter(t => nums[t.id] === 1), extra = trades.filter(t => nums[t.id] > c.maxTrades);
    const wins = trades.filter(t => t.pl > 0), losses = trades.filter(t => t.pl < 0);
    const avgW = wins.length ? wins.reduce((s, t) => s + t.pl, 0) / wins.length : 0;
    const avgL = losses.length ? Math.abs(losses.reduce((s, t) => s + t.pl, 0) / losses.length) : 0;
    const tile = (big_, cls, sub) => `<div class="gd-tile"><div class="gd-big ${cls}">${big_}</div><div class="gd-sub">${sub}</div></div>`;
    el.innerHTML =
      tile(signed(sum(small)), sum(small) >= 0 ? 'pos' : 'neg', `Days with 1–${c.maxTrades} trades · ${green(small)}% green`) +
      tile(signed(sum(big)), sum(big) >= 0 ? 'pos' : 'neg', `Days with ${c.maxTrades + 1}+ trades · ${green(big)}% green`) +
      tile(`${wr(first)}% → ${wr(extra)}%`, '', `Win rate: 1st trade vs. trade ${c.maxTrades + 1}+`) +
      tile(`${money(avgW).replace('.00', '')} / ${money(avgL).replace('.00', '')}`, '', avgW >= avgL ? 'Avg win / avg loss' : 'Avg win / avg loss · hold winners to target');
    $('edge-count').textContent = `${trades.length} trades`;
  }

  // ── Entry point (called by updateDashboard in app.js) ──────────────────────
  window.renderDashboard = function () {
    if (!$('dash-today')) return;
    buildAccountCard(); buildCalc(); setupPlanForm(); setupPlanText(); setupMoversForm(); loadEarnings();
    renderToday(); renderTrend(); computeCalc(); renderPlan(); renderMovers(); renderEdge();
    const hm = $('heatmap-details');
    if (hm && !hm.dataset.ready) {
      hm.dataset.ready = '1';
      hm.addEventListener('toggle', () => { if (hm.open && typeof renderHeatmap === 'function') renderHeatmap(); });
    }
  };

  // Keep the clock and countdowns fresh while the page is open
  setInterval(() => { if ($('dash-today') && document.getElementById('dashboard-page').classList.contains('active')) renderToday(); }, 60000);
})();

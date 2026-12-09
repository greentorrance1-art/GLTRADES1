// ─── Market Movers: official release schedule (all times Eastern) ─────────────
// Sources:
//   Fed (FOMC):  federalreserve.gov, revised 2027 schedule announced Nov 12, 2026.
//                Decision 2:00 PM, Fed Chair press conference 2:30 PM, on day 2.
//                Oct 26-27, 2027 is a strategy meeting with NO rate decision, so it is left out.
//   BLS:         bls.gov/schedule/2027 (CPI, Jobs report, PPI), 8:30 AM.
//   BEA:         bea.gov/news/schedule (GDP, PCE), 8:30 AM.
// Update once a year when the agencies publish next year's dates.
// Add one-off events (like earnings) from the dashboard with "+ Add event".

(function () {
  const ev = [];
  const add = (dates, time, name, impact) => dates.forEach(d => ev.push({ date: d, time, name, impact }));

  // Fed rate decisions (+ press conference 30 min later)
  const fed = ['2026-12-09', '2027-01-27', '2027-03-17', '2027-04-28', '2027-06-09',
               '2027-07-28', '2027-09-15', '2027-11-17', '2028-01-26'];
  add(fed, '14:00', 'Fed rate decision', 'high');
  add(fed, '14:30', 'Fed Chair speaks', 'high');

  // CPI (inflation)
  add(['2026-12-10', '2027-01-13', '2027-02-11', '2027-03-10', '2027-04-13', '2027-05-12',
       '2027-06-10', '2027-07-14', '2027-08-11', '2027-09-14', '2027-10-14', '2027-11-10',
       '2027-12-10'], '08:30', 'CPI (inflation)', 'high');

  // Jobs report (Employment Situation)
  add(['2027-01-08', '2027-02-05', '2027-03-05', '2027-04-02', '2027-05-07', '2027-06-04',
       '2027-07-02', '2027-08-06', '2027-09-03', '2027-10-08', '2027-11-05', '2027-12-03'],
      '08:30', 'Jobs report', 'high');

  // PPI (producer prices)
  add(['2027-01-14', '2027-02-12', '2027-03-12', '2027-04-14', '2027-05-13', '2027-06-11',
       '2027-07-15', '2027-08-10', '2027-09-10', '2027-10-15', '2027-11-12', '2027-12-15'],
      '08:30', 'PPI (producer prices)', 'med');

  // GDP and PCE (BEA "Personal Income and Outlays" holds PCE inflation), 8:30 AM.
  // Source: bea.gov/news/schedule (Dec 2026 + 2027 schedule).
  const gdpAdvance = ['2027-01-28', '2027-04-29', '2027-07-29', '2027-10-28'];
  const gdpLater   = ['2026-12-23', '2027-02-25', '2027-03-31', '2027-05-27', '2027-06-25',
                      '2027-08-25', '2027-09-30', '2027-11-24', '2027-12-22'];
  add(gdpAdvance, '08:30', 'GDP (first estimate)', 'high');
  add(gdpLater,   '08:30', 'GDP (update)', 'med');
  add(['2026-12-23', '2027-01-28', '2027-02-25', '2027-03-31', '2027-04-29', '2027-05-27',
       '2027-06-25', '2027-07-29', '2027-08-25', '2027-09-30', '2027-10-28', '2027-11-24',
       '2027-12-22'], '08:30', 'PCE (Fed\'s inflation gauge)', 'high');

  window.OFFICIAL_CATALYSTS = ev;
})();

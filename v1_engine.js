// EP34 — wrong build #1 (the innocent prompt: "tell me which hours cost more than they bring in").
// Every bug intact, deliberately: floats everywhere, silent drops, guessed shifts, ignored breaks/OT,
// daily averages that bury the hour pattern. DO NOT FIX — this file is part of the episode.
(function (root) {
  function run(salesText, tsText) {
    const sLines = String(salesText).trim().split(/\r?\n/).slice(1);
    const tLines = String(tsText).trim().split(/\r?\n/).slice(1);
    const daySales = {}; // date -> dollars
    let droppedS = 0;
    for (const l of sLines) {
      const [d, h, v] = l.split(",");
      const dt = new Date(d);
      const val = parseFloat(v);
      const hour = parseFloat(h); // "7 PM" -> 7, oops
      if (isNaN(dt.getTime()) || isNaN(val) || isNaN(hour)) { droppedS++; continue; }
      daySales[d] = (daySales[d] || 0) + Math.max(0, val); // refunds clamped to zero, oops
    }
    const dayLabor = {}; let droppedT = 0;
    for (const l of tLines) {
      const f = l.split(",");
      const rate = parseFloat(f[2]);
      if (isNaN(rate)) { droppedT++; continue; } // "$15.75/hr" silently gone
      const tin = new Date(f[3].replace(" ", "T"));
      let tout = new Date(f[4] ? f[4].replace(" ", "T") : "");
      if (isNaN(tin.getTime())) { droppedT++; continue; }
      if (isNaN(tout.getTime())) tout = new Date(tin.getTime() + 8 * 3600e3); // assume 8h, oops
      const hours = (tout - tin) / 3600e3; // break counted as paid, OT ignored, oops
      const d = f[3].slice(0, 10);
      dayLabor[d] = (dayLabor[d] || 0) + hours * rate;
    }
    const days = Object.keys(daySales).sort();
    const perDay = days.map(d => {
      const s = daySales[d] || 0, lab = dayLabor[d] || 0;
      return { date: d, sales: s, labor: lab, pct: s > 0 ? lab / s * 100 : 0 };
    });
    const totS = perDay.reduce((a, x) => a + x.sales, 0);
    const totL = perDay.reduce((a, x) => a + x.labor, 0);
    const avg = totS > 0 ? totL / totS * 100 : 0;
    const worst = perDay.slice().sort((a, b) => b.pct - a.pct)[0];
    // weekday rollup (the closest it gets to "hours")
    const wdName = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
    const byWd = {};
    for (const x of perDay) {
      const w = wdName[new Date(x.date + "T12:00:00").getDay()];
      byWd[w] = byWd[w] || { sales: 0, labor: 0 };
      byWd[w].sales += x.sales; byWd[w].labor += x.labor;
    }
    return {
      avgPct: avg, totalSales: totS, totalLabor: totL,
      verdict: avg <= 35 ? "Your labor is healthy" : "Your labor runs hot",
      worstDay: worst, byWeekday: byWd, dropped: { sales: droppedS, timesheet: droppedT },
      perDay
    };
  }
  root.SHFv1 = { run };
})(typeof window !== "undefined" ? window : globalThis);

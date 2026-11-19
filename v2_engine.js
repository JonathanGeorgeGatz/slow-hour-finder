// EP34 — wrong build #2 (the rules prompt, rebuilt). Looks housebroken; still wrong in four ways,
// all real output of the second session: weeks start Sunday, overtime multiplies whole shifts,
// the unpaid break all comes off the last hour, and a missing clock-out is still guessed at 8 hours.
// DO NOT FIX — this file is part of the episode.
(function (root) {
  const divHU = (num, den) => num >= 0 ? Math.floor((2 * num + den) / (2 * den)) : -Math.floor((2 * (-num) + den) / (2 * den));
  const MONTH_DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  function validDate(s) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s); if (!m) return null;
    const y = +m[1], mo = +m[2], d = +m[3];
    if (mo < 1 || mo > 12 || d < 1) return null;
    let dim = MONTH_DAYS[mo - 1];
    if (mo === 2 && ((y % 4 === 0 && y % 100 !== 0) || y % 400 === 0)) dim = 29;
    if (d > dim) return null;
    return { y, mo, d };
  }
  function epochDay(y, mo, d) {
    y -= mo <= 2 ? 1 : 0;
    const era = Math.floor((y >= 0 ? y : y - 399) / 400);
    const yoe = y - era * 400;
    const doy = Math.floor((153 * (mo + (mo > 2 ? -3 : 9)) + 2) / 5) + d - 1;
    return era * 146097 + yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy - 719468;
  }
  const weekday = ed => ((ed % 7) + 10) % 7; // Mon=0
  function parseMoney(s) {
    const m = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(String(s).trim()); if (!m) return null;
    const c = +m[2] * 100 + (m[3] ? +((m[3] + "0").slice(0, 2)) : 0);
    return m[1] === "-" ? -c : c;
  }
  function parseStamp(s) {
    const m = /^(\d{4}-\d{2}-\d{2}) (\d{2}):(\d{2})$/.exec(String(s).trim()); if (!m) return null;
    const dt = validDate(m[1]); if (!dt) return null;
    if (+m[2] > 23 || +m[3] > 59) return null;
    return epochDay(dt.y, dt.mo, dt.d) * 1440 + (+m[2]) * 60 + (+m[3]);
  }
  function run(salesText, tsText, dials) {
    const bp = Math.round(((dials && dials.targetPct) || 30) * 100);
    const minStaff = (dials && dials.minStaff) || 1;
    const otThresholdMin = ((dials && dials.otThreshold) || 40) * 60;
    const multTenths = Math.round(((dials && dials.otMult) || 1.5) * 10);
    const refusals = { sales: [], timesheet: [] };
    const sRows = String(salesText).replace(/\r/g, "").split("\n").slice(1).filter(x => x !== "").map(l => l.split(","));
    const seen = new Map(); const sParsed = [];
    sRows.forEach((f, i) => {
      const row = i + 2;
      if (f.length !== 3) { refusals.sales.push(row); return; }
      const dt = validDate(f[0].trim()); if (!dt) { refusals.sales.push(row); return; }
      const ht = f[1].trim(); if (!/^\d{1,2}$/.test(ht) || +ht > 23) { refusals.sales.push(row); return; }
      const cents = parseMoney(f[2]); if (cents === null) { refusals.sales.push(row); return; }
      const ed = epochDay(dt.y, dt.mo, dt.d); const key = ed + ":" + (+ht);
      sParsed.push({ ed, hour: +ht, cents, key });
      seen.set(key, (seen.get(key) || 0) + 1);
    });
    const sAccepted = sParsed.filter(r => seen.get(r.key) === 1);
    sParsed.forEach((r, i) => { if (seen.get(r.key) > 1) refusals.sales.push(-1); });
    const tRows = String(tsText).replace(/\r/g, "").split("\n").slice(1).filter(x => x !== "").map(l => l.split(","));
    const shifts = [];
    tRows.forEach((f, i) => {
      const row = i + 2;
      if (f.length !== 6) { refusals.timesheet.push(row); return; }
      const m = /^(\d+)(?:\.(\d{1,2}))?$/.exec(f[2].trim());
      if (!m) { refusals.timesheet.push(row); return; }
      const rate = +m[1] * 100 + (m[2] ? +((m[2] + "0").slice(0, 2)) : 0);
      const tin = parseStamp(f[3]);
      let tout = parseStamp(f[4]);
      if (tin === null) { refusals.timesheet.push(row); return; }
      if (tout === null) tout = tin + 8 * 60; // still guessing, oops
      if (tout <= tin || tout - tin > 16 * 60) { refusals.timesheet.push(row); return; }
      const brk = /^\d+$/.test(f[5].trim()) ? +f[5].trim() : 0;
      shifts.push({ row, emp: f[0].trim(), rate, tin, tout, brk });
    });
    // buckets: break all off the LAST bucket, oops
    for (const sh of shifts) {
      const buckets = [];
      let m = sh.tin;
      while (m < sh.tout) {
        const edge = (Math.floor(m / 60) + 1) * 60;
        const end = Math.min(edge, sh.tout);
        buckets.push({ ed: Math.floor(m / 1440), hour: Math.floor(m / 60) % 24, paid: end - m });
        m = end;
      }
      let left = sh.brk;
      for (let i = buckets.length - 1; i >= 0 && left > 0; i--) {
        const take = Math.min(left, buckets[i].paid);
        buckets[i].paid -= take; left -= take; // spill just vanishes if the last bucket is short
      }
      sh.buckets = buckets;
      sh.paidMin = buckets.reduce((a, b) => a + b.paid, 0);
    }
    // weeks start SUNDAY, whole-shift OT multiplier, oops twice
    const byEmp = new Map();
    shifts.forEach(sh => { if (!byEmp.has(sh.emp)) byEmp.set(sh.emp, []); byEmp.get(sh.emp).push(sh); });
    for (const list of byEmp.values()) {
      list.sort((a, b) => a.tin - b.tin || a.row - b.row);
      const wk = new Map();
      for (const sh of list) {
        const ed = Math.floor(sh.tin / 1440);
        const sunday = ed - ((weekday(ed) + 1) % 7);
        const cum = (wk.get(sunday) || 0) + sh.paidMin;
        wk.set(sunday, cum);
        sh.otWhole = cum > otThresholdMin; // whole shift flips to OT once the week crosses
      }
    }
    let laborTotal = 0;
    const win = new Map();
    let minEd = Infinity, maxEd = -Infinity;
    for (const r of sAccepted) { if (r.ed < minEd) minEd = r.ed; if (r.ed > maxEd) maxEd = r.ed; }
    const occ = [0, 0, 0, 0, 0, 0, 0];
    if (minEd <= maxEd) for (let ed = minEd; ed <= maxEd; ed++) occ[weekday(ed)]++;
    for (const r of sAccepted) {
      const k = weekday(r.ed) * 24 + r.hour;
      const w = win.get(k) || { sales: 0, labor: 0 }; w.sales += r.cents; win.set(k, w);
    }
    for (const sh of shifts) {
      for (const b of sh.buckets) {
        const c = sh.otWhole ? divHU(sh.rate * b.paid * multTenths, 600) : divHU(sh.rate * b.paid, 60);
        laborTotal += c;
        if (b.ed < minEd || b.ed > maxEd) continue;
        const k = weekday(b.ed) * 24 + b.hour;
        const w = win.get(k) || { sales: 0, labor: 0 }; w.labor += c; win.set(k, w);
      }
    }
    let lowRate = null;
    for (const sh of shifts) if (lowRate === null || sh.rate < lowRate) lowRate = sh.rate;
    const floorPerHour = (lowRate || 0) * minStaff;
    const windows = [];
    for (const [k, w] of [...win.entries()].sort((a, b) => a[0] - b[0])) {
      const wd = Math.floor(k / 24), hour = k % 24;
      if (w.sales === 0 && w.labor === 0) continue;
      const occs = occ[wd] || 0;
      const floorCap = divHU(floorPerHour * occs * 105, 100);
      let verdict;
      if (w.sales === 0 && w.labor > 0) verdict = "prep";
      else if (w.labor === 0) verdict = "healthy";
      else {
        const heavy = w.sales <= 0 ? true : w.labor * 10000 > w.sales * bp;
        const slow = w.sales <= 0 ? true : w.labor * 10000 > w.sales * bp * 2;
        if (heavy && w.labor <= floorCap) verdict = "floor";
        else if (slow) verdict = "slow"; else if (heavy) verdict = "heavy"; else verdict = "healthy";
      }
      const targetC = w.sales > 0 ? divHU(w.sales * bp, 10000) : 0;
      const over = (verdict === "slow" || verdict === "heavy") ? Math.max(0, w.labor - targetC) : 0;
      windows.push({ wd, hour, sales: w.sales, labor: w.labor, verdict, over });
    }
    const slowOver = windows.filter(w => w.verdict === "slow").reduce((a, w) => a + w.over, 0);
    return { windows, laborTotal, slowOver,
      stuckOver: windows.reduce((a, w) => a + w.over, 0),
      counts: windows.reduce((a, w) => (a[w.verdict] = (a[w.verdict] || 0) + 1, a), {}) };
  }
  root.SHFv2 = { run };
})(typeof window !== "undefined" ? window : globalThis);

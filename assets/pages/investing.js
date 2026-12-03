// Monthly investing: a fixed amount bought on the first trading day of every month, valued at each month-end.
(function () {
  const { pct, spct, parseMonth, parseDay, fmtMonth, fmtDay, signClass } = MH;
  MH.shell("investing");
  const $ = (id) => document.getElementById(id);
  const usd = (x, d = 0) => (x == null ? "–" : (x < 0 ? "−$" : "$") + Math.abs(x).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d }));
  const susd = (x) => (x == null ? "–" : (x > 0 ? "+" : "") + usd(x));

  Promise.all([MH.load("markets"), MH.load("macro")]).then(([M, macro]) => {
    const byId = Object.fromEntries(M.assets.map((a) => [a.id, a]));
    const recessions = macro.recessions.map(([a, b]) => [parseMonth(a), b ? parseMonth(b) : new Date()]);
    $("updated").textContent = `Data through ${fmtDay(parseDay(M.updated))}.`;

    const sel = $("asset-select"), fromSel = $("from-select"), amt = $("amount");
    for (const g of M.groups) {
      const og = document.createElement("optgroup");
      og.label = g.name;
      for (const a of M.assets.filter((x) => x.group === g.id)) og.append(new Option(a.name, a.id));
      sel.append(og);
    }
    const q = new URLSearchParams(location.search);
    sel.value = byId[q.get("asset")] ? q.get("asset") : "spy";
    if (+q.get("amt") > 0) amt.value = Math.round(+q.get("amt"));
    let wantFrom = +q.get("from") || 2000;

    function years(a) {
      // A start year needs its January contribution, so the first year counts only if the series has it.
      const first = a.firstDay[0][0];
      const y0 = +first.slice(0, 4) + (first.slice(5, 7) === "01" ? 0 : 1);
      const y1 = +a.firstDay.at(-1)[0].slice(0, 4);
      return d3.range(y1, y0 - 1, -1);
    }
    function fillYears() {
      const ys = years(byId[sel.value]);
      fromSel.replaceChildren(...ys.map((y) => new Option(y, y)));
      fromSel.value = ys.includes(wantFrom) ? wantFrom : ys.includes(2000) ? 2000 : ys.at(-1);
    }
    sel.addEventListener("change", () => { fillYears(); draw(); });
    fromSel.addEventListener("change", () => { wantFrom = +fromSel.value; draw(); });
    amt.addEventListener("input", () => { if (+amt.value > 0) draw(); });
    fillYears();
    draw();

    /** Money-weighted annual return: the rate that discounts every flow to zero. */
    function xirr(flows) {
      const t0 = flows[0][0];
      const f = (r) => d3.sum(flows, ([d, v]) => v / (1 + r) ** ((d - t0) / (365.25 * 864e5)));
      let lo = -0.99, hi = 1;
      if (f(lo) * f(hi) > 0) return null;
      for (let i = 0; i < 200; i++) {
        const mid = (lo + hi) / 2;
        if (f(lo) * f(mid) <= 0) hi = mid; else lo = mid;
      }
      return (lo + hi) / 2;
    }

    function simulate(a, from, amount) {
      const buys = a.firstDay.filter(([d]) => +d.slice(0, 4) >= from);
      const ends = a.monthly.filter(([m]) => +m.slice(0, 4) >= from);
      let shares = 0, put = 0, i = 0;
      const path = [];
      for (const [m, close] of ends) {
        while (i < buys.length && buys[i][0].slice(0, 7) <= m) { shares += amount / buys[i][1]; put += amount; i++; }
        if (!put) continue;
        path.push({ m, date: parseMonth(m), put, value: shares * close, gain: shares * close / put - 1 });
      }
      const value = shares * a.last.value;
      const flows = buys.map(([d]) => [parseDay(d), -amount]).concat([[parseDay(a.last.date), value]]);
      return { buys, path, put, value, shares, irr: xirr(flows) };
    }

    function draw() {
      const a = byId[sel.value], from = +fromSel.value, amount = Math.round(+amt.value) || 100;
      history.replaceState(null, "", `?asset=${a.id}&amt=${amount}&from=${from}`);
      const s = simulate(a, from, amount);
      if (!s.path.length) return;
      const n = s.buys.length, gain = s.value - s.put;
      const worst = d3.least(s.path, (p) => p.gain), best = d3.greatest(s.path, (p) => p.gain);
      const under = s.path.filter((p) => p.gain < 0).length;

      const tiles = [
        ["Money put in", usd(s.put), `${n.toLocaleString("en-US")} contributions of ${usd(amount)}`],
        ["Worth today", usd(s.value), `on ${fmtDay(parseDay(a.last.date))}`],
        ["Gain or loss", `<span class="${signClass(gain)}">${susd(gain)}</span>`, "value minus money put in"],
        ["Return on money put in", `<span class="${signClass(gain)}">${spct(s.value / s.put - 1, 0)}</span>`, `the value is ${(s.value / s.put).toFixed(2)}× the money put in`],
        ["Annualized return", `<span class="${signClass(s.irr)}">${spct(s.irr)}</span>`, "per year, money-weighted"],
        ["Worst moment", `<span class="${signClass(worst.gain)}">${spct(worst.gain, 0)}</span>`, `${fmtMonth(worst.date)}, ${usd(worst.value)} for ${usd(worst.put)} put in`],
        ["Months below cost", `${under} of ${s.path.length}`, under ? "month-ends with a loss on the total" : "never below the money put in"],
      ];
      $("stats").innerHTML = tiles.map(([l, v, d]) => `<div class="tile"><p class="label">${l}</p><div class="value">${v}</div><div class="delta"><span>${d}</span></div></div>`).join("");

      $("value-title").textContent = `${a.short}: ${usd(amount)} on the first trading day of each month since January ${from}`;
      const sv = [
        { id: "value", name: "Value", short: "Value", color: "var(--s1)", values: s.path.map((p) => [p.date, p.value]) },
        { id: "put", name: "Money put in", short: "Put in", color: "var(--muted)", dash: "4 3", values: s.path.map((p) => [p.date, p.put]) },
      ];
      MH.lineChart($("value"), {
        series: sv, height: 400, label: "Value against money put in", baseline: 0, recessions,
        yFormat: (v) => (v >= 1e6 ? `$${v / 1e6}M` : v >= 1000 ? `$${v / 1000}k` : `$${v}`), tipFormat: (v) => usd(v),
      });
      $("value-legend").innerHTML = sv.map((x) => `<span class="key"><span class="ln" style="background:${x.color}"></span>${x.name}</span>`).join("");

      MH.lineChart($("gain"), {
        series: [{ id: "gain", name: "Gain on money put in", color: best.gain >= 0 ? "var(--s1)" : "var(--neg-ink)", values: s.path.map((p) => [p.date, p.gain]) }],
        area: true, baseline: 0, height: 260, label: "Gain or loss on the money put in", recessions,
        yFormat: (v) => pct(v, 0), tipFormat: (v) => spct(v, 1), endLabels: false, reserveRight: true,
      });

      table(a, s, from);
    }

    function table(a, s, from) {
      $("table-sub").textContent = `At the last close of each year (${a.ytdYear ? `${a.ytdYear} to date` : "the latest year so far"}). "${a.short}" is the asset's own return that calendar year.`;
      const byYear = d3.rollups(s.path, (v) => v.at(-1), (p) => +p.m.slice(0, 4));
      let prevPut = 0;
      const rows = byYear.map(([y, p]) => {
        const r = { y, added: p.put - prevPut, put: p.put, value: p.value, gain: p.value - p.put, pct: p.gain, ret: a.annual[y] };
        prevPut = p.put;
        return r;
      }).reverse();
      $("table").innerHTML = `
        <thead><tr><th>Year</th><th>Added</th><th>Total put in</th><th>Value</th><th>Gain or loss</th><th>On money put in</th><th>${a.short}</th></tr></thead>
        <tbody>${rows.map((r) => `<tr>
          <td>${r.y}${r.y === a.ytdYear ? ' <span class="ytd-mark">YTD</span>' : ""}</td>
          <td>${usd(r.added)}</td><td>${usd(r.put)}</td><td>${usd(r.value)}</td>
          <td class="${signClass(r.gain)}">${susd(r.gain)}</td>
          <td class="${signClass(r.pct)}">${spct(r.pct, 1)}</td>
          <td class="${signClass(r.ret)}">${r.ret == null ? "–" : spct(r.ret, 1)}</td></tr>`).join("")}</tbody>`;
    }
  }).catch(MH.fail);
})();

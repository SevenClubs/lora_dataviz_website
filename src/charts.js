const palette = {
  navy: "#173f5f",
  blue: "#2f6b9a",
  lightBlue: "#8db5d0",
  teal: "#4f8a8b",
  gold: "#bd9147",
  slate: "#8297a8",
  pale: "#eaf0f5",
  ink: "#243447",
  orange: "#C58606",
  red: "#944030"
};

const LEVELS = ["Low", "Medium", "High"];
const levelColors = { Low: palette.lightBlue, Medium: palette.blue, High: palette.navy };
const STATUSES = ["Unchanged", "Modified", "Replaced"];
const statusColors = { Unchanged: "#9bbbd0", Modified: palette.teal, Replaced: palette.gold };

const formatPct = d3.format(".1f");

// Below this chart width (px) the bar charts switch to a horizontal layout,
// the heatmap gets tighter margins and the labels are made smaller.
const COMPACT_BP = 620;

const tooltip = d3.select("body").append("div")
  .attr("class", "tooltip")
  .style("opacity", 0);

// Shows the tooltip next to the pointer and keeps it inside the visible screen.
function showTooltip(event, html) {
  tooltip.html(html).style("left", "0px").style("top", "0px").style("opacity", 1);
  const box = tooltip.node();
  const w = box.offsetWidth, h = box.offsetHeight;
  const minLeft = window.scrollX + 8;
  const maxLeft = window.scrollX + document.documentElement.clientWidth - w - 8;
  const left = Math.max(minLeft, Math.min(event.pageX + 12, maxLeft));
  // Prefer showing it above the pointer (a finger would cover it otherwise).
  let top = event.pageY - h - 16;
  if (top < window.scrollY + 8) top = event.pageY + 20;
  tooltip.style("left", left + "px").style("top", top + "px");
  tooltipScrollY = window.scrollY;
}
function hideTooltip() { tooltip.style("opacity", 0); }

// Version stamp + optional on-screen log. Open the page with ?debug=1 on a phone
// (for example index.html?debug=1) to check that this file is the one being loaded
// and to see which touch events reach the charts.
const CHARTS_VERSION = "mobile-3";
const DEBUG = new URLSearchParams(location.search).has("debug");
const debugLines = [];
function debugLog(message) {
  if (!DEBUG) return;
  debugLines.push(message);
  if (debugLines.length > 7) debugLines.shift();
  let box = document.querySelector("#chart-debug");
  if (!box) {
    box = document.createElement("pre");
    box.id = "chart-debug";
    box.style.cssText = "position:fixed;left:0;right:0;bottom:0;z-index:99;margin:0;padding:6px 8px;" +
      "font:11px/1.35 monospace;color:#fff;background:rgba(16,42,67,.92);pointer-events:none;white-space:pre-wrap";
    document.body.appendChild(box);
  }
  box.textContent = debugLines.join("\n");
}
debugLog(`charts.js ${CHARTS_VERSION} loaded`);

// Mouse: tooltip follows the pointer. Touch: tap an element to open it,
// tap anywhere else (or scroll) to close it.
// Three touch paths are listened to (pointerup, click, touchend) because mobile
// browsers differ; opening the same tooltip twice is harmless.
function addTooltip(selection, htmlFor) {
  let touchStart = null;
  const open = (event, d, source, point) => {
    debugLog(`${source} -> tooltip`);
    showTooltip(point || event, htmlFor(d));
  };
  selection.classed("tip-target", true)
    .on("pointerenter pointermove", (event, d) => {
      if (event.pointerType === "touch") return;
      showTooltip(event, htmlFor(d));
    })
    .on("pointerleave", event => { if (event.pointerType !== "touch") hideTooltip(); })
    .on("pointerup", (event, d) => {
      if (event.pointerType === "mouse") return;
      open(event, d, `pointerup(${event.pointerType})`);
    })
    .on("click", (event, d) => {
      if (event.pointerType === "mouse") return;
      open(event, d, "click");
    })
    .on("touchstart", event => {
      const t = event.touches[0];
      touchStart = t ? { x: t.pageX, y: t.pageY } : null;
    }, { passive: true })
    .on("touchend", (event, d) => {
      const t = event.changedTouches && event.changedTouches[0];
      // Ignore the end of a swipe/scroll: only a (nearly) stationary touch is a tap.
      if (!t || !touchStart || Math.hypot(t.pageX - touchStart.x, t.pageY - touchStart.y) > 10) return;
      open(event, d, "touchend", { pageX: t.pageX, pageY: t.pageY });
    });
}
document.addEventListener("pointerdown", event => {
  if (!event.target.closest || !event.target.closest(".tip-target")) hideTooltip();
});
// Close the tooltip when the page is really scrolled, but ignore the tiny scroll
// events mobile browsers fire right after a tap (they would close it immediately).
let tooltipScrollY = 0;
window.addEventListener("scroll", () => {
  if (Math.abs(window.scrollY - tooltipScrollY) > 15) hideTooltip();
}, { passive: true });

function chartWidth(node, fallback = 900) {
  return Math.max(260, Math.min(node.clientWidth || fallback, 1000));
}
// Splits long axis labels over several lines (used on the narrow, horizontal charts).
function wrapAxisLabels(axisGroup, maxChars) {
  axisGroup.selectAll(".tick text").each(function () {
    const text = d3.select(this);
    const words = text.text().split(/\s+/);
    const lines = [];
    let current = "";
    words.forEach(word => {
      if (current && (current + " " + word).length > maxChars) { lines.push(current); current = word; }
      else current = current ? current + " " + word : word;
    });
    lines.push(current);
    const x = text.attr("x");
    text.text(null).attr("dy", 0);
    lines.forEach((line, i) => text.append("tspan").attr("x", x)
      .attr("dy", i === 0 ? `${0.32 - (lines.length - 1) * 0.55}em` : "1.1em").text(line));
  });
}
function addLegend(container, entries) {
  const legend = d3.select(container).append("div").attr("class", "legend");
  entries.forEach(([label, color]) => {
    const item = legend.append("span").attr("class", "legend-item");
    item.append("i").attr("class", "legend-swatch").style("background", color);
    item.append("span").text(label);
  });
}
function makeSvg(selector, width, height, margin) {
  const svg = d3.select(selector).html("")
    .append("svg")
    .attr("viewBox", `0 0 ${width} ${height}`)
    .attr("width", "100%")
    .attr("height", height);
  return svg.append("g").attr("transform", `translate(${margin.left},${margin.top})`);
}

// 01. Bar chart: mean job loss due to AI, by industry.
// Wide screens: vertical bars. Narrow screens: horizontal bars with value labels.
function drawBarChart(data) {
  const node = document.querySelector("#bar-chart");
  const width = chartWidth(node);
  data = [...data].sort((a, b) => b.loss - a.loss);
  const tipHtml = d => `<strong>${d.industry}</strong><br>Mean job loss: ${formatPct(d.loss)}%`;
  const indust_set = new Set(["Manufacturing", "Automotive"])
    
  if (width < COMPACT_BP) {
    const margin = { top: 6, right: 46, bottom: 26, left: 92 };
    const rowH = 34;
    const innerW = width - margin.left - margin.right, innerH = data.length * rowH;
    const g = makeSvg("#bar-chart", width, margin.top + innerH + margin.bottom, margin);
    const y = d3.scaleBand().domain(data.map(d => d.industry)).range([0, innerH]).padding(.25);
    const x = d3.scaleLinear().domain([0, d3.max(data, d => d.loss)]).nice().range([0, innerW]);
    g.append("g").attr("class", "grid").attr("transform", `translate(0,${innerH})`)
      .call(d3.axisBottom(x).ticks(4).tickSize(-innerH).tickFormat(""));
    const bars = g.selectAll("rect.bar").data(data).join("rect")
      .attr("class", "bar").attr("x", 0).attr("y", d => y(d.industry))
      .attr("width", d => x(d.loss)).attr("height", y.bandwidth()).attr("rx", 4)
      .attr("fill", d => indust_set.has(d.industry) ? palette.red : palette.navy);
    addTooltip(bars, tipHtml);
    g.selectAll("text.bar-label").data(data).join("text")
      .attr("class", "bar-label").attr("x", d => x(d.loss) + 6)
      .attr("y", d => y(d.industry) + y.bandwidth() / 2).attr("dy", ".35em")
      .text(d => `${formatPct(d.loss)}%`);
    g.append("g").attr("class", "axis").call(d3.axisLeft(y).tickSize(0).tickPadding(8)).select(".domain").remove();
    g.append("g").attr("class", "axis").attr("transform", `translate(0,${innerH})`)
      .call(d3.axisBottom(x).ticks(4).tickFormat(d => d + "%"));
    return;
  }

  const margin = { top: 12, right: 24, bottom: 85, left: 55 };
  const height = 420;
  const innerW = width - margin.left - margin.right;
  const innerH = height - margin.top - margin.bottom;
  const g = makeSvg("#bar-chart", width, height, margin);
  const x = d3.scaleBand().domain(data.map(d => d.industry)).range([0, innerW]).padding(.2);
  const y = d3.scaleLinear().domain([0, d3.max(data, d => d.loss)]).nice().range([innerH, 0]);

  g.append("g").attr("class", "grid")
    .call(d3.axisLeft(y).ticks(5).tickSize(-innerW).tickFormat(""));
  const bars = g.selectAll("rect.bar").data(data).join("rect")
    .attr("class", "bar").attr("x", d => x(d.industry))
    .attr("y", d => y(d.loss)).attr("width", x.bandwidth())
    .attr("height", d => innerH - y(d.loss)).attr("rx", 4)
    .attr("fill", d => indust_set.has(d.industry) ? palette.red : palette.navy);
  addTooltip(bars, tipHtml);
  g.append("g").attr("class", "axis").attr("transform", `translate(0,${innerH})`)
    .call(d3.axisBottom(x).tickSize(0))
    .selectAll("text").attr("transform", "rotate(-35)").style("text-anchor", "end").attr("dx", "-.6em").attr("dy", ".2em");
  g.append("g").attr("class", "axis").call(d3.axisLeft(y).ticks(5).tickFormat(d => d + "%"));
}

// 02. Grouped bar chart: salary change by industry, grouped by AI adoption level.
function drawGroupedChart(data) {
  const node = document.querySelector("#grouped-chart");
  const width = chartWidth(node);
  const colors = LEVELS.map(l => levelColors[l]);
  const maxVal = d3.max(data, d => d3.max(LEVELS, k => d[k]));
  const tipHtml = d => `<strong>${d.industry}</strong><br>${d.key} AI adoption<br>Salary change: +${formatPct(d.value)}%`;
  const toBars = d => LEVELS.map(key => ({ key, value: d[key], industry: d.industry }));

  if (width < COMPACT_BP) {
    const margin = { top: 6, right: 40, bottom: 26, left: 84 };
    const rowH = 60;
    const innerW = width - margin.left - margin.right, innerH = data.length * rowH;
    const g = makeSvg("#grouped-chart", width, margin.top + innerH + margin.bottom, margin);
    const y0 = d3.scaleBand().domain(data.map(d => d.industry)).range([0, innerH]).padding(.16);
    const y1 = d3.scaleBand().domain(LEVELS).range([0, y0.bandwidth()]).padding(.08);
    const x = d3.scaleLinear().domain([0, maxVal]).nice().range([0, innerW]);
    g.append("g").attr("class", "grid").attr("transform", `translate(0,${innerH})`)
      .call(d3.axisBottom(x).ticks(4).tickSize(-innerH).tickFormat(""));
    const industry = g.selectAll(".industry-group").data(data).join("g")
      .attr("class", "industry-group").attr("transform", d => `translate(0,${y0(d.industry)})`);
    const bars = industry.selectAll("rect").data(toBars).join("rect")
      .attr("x", 0).attr("y", d => y1(d.key))
      .attr("width", d => x(d.value)).attr("height", y1.bandwidth())
      .attr("rx", 2).attr("fill", d => levelColors[d.key]);
    addTooltip(bars, tipHtml);
    industry.selectAll("text.bar-label").data(toBars).join("text")
      .attr("class", "bar-label bar-label-sm").attr("x", d => x(d.value) + 5)
      .attr("y", d => y1(d.key) + y1.bandwidth() / 2).attr("dy", ".35em")
      .text(d => `+${formatPct(d.value)}%`);
    g.append("g").attr("class", "axis").call(d3.axisLeft(y0).tickSize(0).tickPadding(8)).select(".domain").remove();
    g.append("g").attr("class", "axis").attr("transform", `translate(0,${innerH})`)
      .call(d3.axisBottom(x).ticks(4).tickFormat(d => d + "%"));
    addLegend("#grouped-chart", LEVELS.map((l, i) => [`${l} AI adoption`, colors[i]]));
    return;
  }

  const margin = { top: 15, right: 22, bottom: 85, left: 55 };
  const height = 410;
  const innerW = width - margin.left - margin.right, innerH = height - margin.top - margin.bottom;
  const g = makeSvg("#grouped-chart", width, height, margin);
  const x0 = d3.scaleBand().domain(data.map(d => d.industry)).range([0, innerW]).padding(.22);
  const x1 = d3.scaleBand().domain(LEVELS).range([0, x0.bandwidth()]).padding(.08);
  const y = d3.scaleLinear().domain([0, maxVal]).nice().range([innerH, 0]);
  g.append("g").attr("class", "grid").call(d3.axisLeft(y).ticks(6).tickSize(-innerW).tickFormat(""));
  const industry = g.selectAll(".industry-group").data(data).join("g")
    .attr("class", "industry-group").attr("transform", d => `translate(${x0(d.industry)},0)`);
  const bars = industry.selectAll("rect").data(toBars)
    .join("rect").attr("x", d => x1(d.key)).attr("y", d => y(d.value))
    .attr("width", x1.bandwidth()).attr("height", d => innerH - y(d.value))
    .attr("rx", 2).attr("fill", d => levelColors[d.key]);
  addTooltip(bars, tipHtml);
  g.append("g").attr("class", "axis").attr("transform", `translate(0,${innerH})`)
    .call(d3.axisBottom(x0).tickSize(0))
    .selectAll("text").attr("transform", "rotate(-30)").style("text-anchor", "end").attr("dx", "-.6em").attr("dy", ".2em");
  g.append("g").attr("class", "axis").call(d3.axisLeft(y).ticks(6).tickFormat(d => d + "%"));
  addLegend("#grouped-chart", LEVELS.map((l, i) => [`${l} AI adoption`, colors[i]]));
}

// 03. Heatmap: average productivity change by industry and country.
// Narrow screens: smaller cells, labels and margins so the whole grid fits without sideways scrolling.
function drawHeatmap(data) {
  const node = document.querySelector("#heatmap");
  const industries = [...new Set(data.map(d => d.Industry))];
  const countries = [...new Set(data.map(d => d.Country))];
  const width = chartWidth(node);
  const compact = width < COMPACT_BP;
  const rowH = compact ? 24 : 28;
  const margin = compact
    ? { top: 6, right: 6, bottom: 96, left: 80 }
    : { top: 10, right: 10, bottom: 125, left: 115 };
  const labelSize = compact ? "10px" : "12px";
  const innerW = width - margin.left - margin.right, innerH = industries.length * rowH;
  const height = margin.top + innerH + margin.bottom;
  const g = makeSvg("#heatmap", width, height, margin);
  const x = d3.scaleBand().domain(countries).range([0, innerW]).padding(.01);
  const y = d3.scaleBand().domain(industries).range([0, innerH]).padding(.01);
  const [vMin, vMax] = d3.extent(data, d => d.Value);
  const color = d3.scaleSequential().interpolator(d3.interpolateBlues).domain([vMin, vMax]);

  const cells = g.selectAll("rect").data(data).join("rect")
    .attr("x", d => x(d.Country)).attr("y", d => y(d.Industry))
    .attr("width", x.bandwidth()).attr("height", y.bandwidth()).attr("rx", compact ? 3 : 5)
    .attr("fill", d => color(d.Value))
    .attr("stroke", "#fff");
  addTooltip(cells, d => `<strong>${d.Industry}</strong><br>${d.Country}<br>Productivity change: ${formatPct(d.Value)}%`);

  g.append("g").attr("class", "axis").attr("transform", `translate(0,${innerH})`)
    .call(d3.axisBottom(x).tickSize(0).tickPadding(8)).select(".domain").remove();
  g.select(".axis").selectAll("text")
    .attr("transform", compact ? "rotate(-45)" : "rotate(-35)")
    .style("text-anchor", "end").attr("dx", "-.5em").attr("dy", ".1em");
  g.append("g").attr("class", "axis")
    .call(d3.axisLeft(y).tickSize(0).tickPadding(8)).select(".domain").remove();
  g.selectAll(".axis text").style("font-size", labelSize);

  // Colour legend sampled from the same colour scale.
  const legendW = compact ? Math.min(170, innerW) : 200;
  const defs = g.append("defs");
  const gradient = defs.append("linearGradient").attr("id", "heat-gradient");
  d3.range(0, 101, 5).forEach(p => gradient.append("stop").attr("offset", `${p}%`)
    .attr("stop-color", color(vMin + (vMax - vMin) * p / 100)));
  const legend = g.append("g")
    .attr("transform", `translate(${Math.max(0, innerW - legendW)},${innerH + (compact ? 66 : 88)})`);
  legend.append("rect").attr("width", legendW).attr("height", 10).attr("rx", 5).attr("fill", "url(#heat-gradient)");
  legend.append("text").attr("y", 26).attr("fill", "#65778a").style("font-size", "10px").text(`${formatPct(vMin)}%`);
  legend.append("text").attr("x", legendW).attr("y", 26).attr("text-anchor", "end").attr("fill", "#65778a").style("font-size", "10px").text(`${formatPct(vMax)}%`);
}

// 04. 100% stacked bar chart: exposure to job replacement by AI per profession.
// Narrow screens: horizontal bars with wrapped profession names.
// Click a legend item to hide/show a category; the visible ones re-stack.
const TOOL_COLORS = [palette.navy, palette.blue, palette.lightBlue, palette.slate, palette.orange, palette.red];

// true  -> value axis rescales to the visible total (easier to compare a single category)
// false -> value axis stays fixed at 0-100%
const RESCALE_AXIS = true;

// Lives outside the function so the selection survives redraws (e.g. on window resize)
const stackedHidden = new Set();

function drawStackedChart(rows) {
  const node = document.querySelector("#stacked-chart");
  const width = chartWidth(node);
  const keys = [...new Set(rows.map(d => d.exposure))];
  const industries = [...new Set(rows.map(d => d.profession))].sort();

  // Color is tied to the category, so it stays the same when others are hidden
  const color = d3.scaleOrdinal().domain(keys).range(TOOL_COLORS);

  const data = industries.map(profession => {
    const items = rows.filter(r => r.profession === profession);
    const total = d3.sum(items, r => r.perc);
    const row = { Profession: profession };
    keys.forEach(k => { row[k] = 0; });                // avoid NaN for missing combinations
    items.forEach(r => { row[r.exposure] = r.perc / total * 100; });
    return row;
  });

  const cellsOf = d => d.map(v => ({ ...v, key: d.key, profession: v.data.Profession }));
  const tipHtml = d => `<strong>${d.profession}</strong><br>${d.key}: ${formatPct(d[1] - d[0])}%`;
  const safe = v => isNaN(v) ? 0 : v;

  // Drop hidden keys that no longer exist; never start with everything hidden
  [...stackedHidden].forEach(k => { if (!keys.includes(k)) stackedHidden.delete(k); });
  if (stackedHidden.size >= keys.length) stackedHidden.clear();

  // Shared join: series groups keyed by category, rects keyed by profession.
  // `init` sets the starting geometry of new rects, `move` is applied in a transition.
  function drawBars(layer, series, init, move, tr) {
    layer.selectAll(".series")
      .data(series, d => d.key)
      .join(
        enter => enter.append("g").attr("class", "series").attr("fill", d => color(d.key)),
        update => update,
        exit => exit.remove()
      )
      .selectAll("rect")
      .data(cellsOf, d => d.profession)
      .join(
        enter => {
          const r = init(enter.append("rect").attr("stroke", "#fff").attr("stroke-width", 1));
          addTooltip(r, tipHtml);
          return r;
        },
        update => update
      )
      .transition(tr)
      .call(move);
  }

  // `render(series, top, tr)` is defined by whichever layout applies
  let render;

  if (width < COMPACT_BP) {
    // ---------- Narrow screens: horizontal bars ----------
    const margin = { top: 6, right: 14, bottom: 26, left: 104 };
    const rowH = 42;
    const innerW = width - margin.left - margin.right, innerH = industries.length * rowH;
    const g = makeSvg("#stacked-chart", width, margin.top + innerH + margin.bottom, margin);
    const y = d3.scaleBand().domain(industries).range([0, innerH]).padding(.22);
    const x = d3.scaleLinear().domain([0, 100]).range([0, innerW]);

    const gridG = g.append("g").attr("class", "grid").attr("transform", `translate(0,${innerH})`);
    const layer = g.append("g");
    const yAxis = g.append("g").attr("class", "axis")
      .call(d3.axisLeft(y).tickSize(0).tickPadding(8));
    yAxis.select(".domain").remove();
    wrapAxisLabels(yAxis, 17);
    const xAxisG = g.append("g").attr("class", "axis").attr("transform", `translate(0,${innerH})`);

    render = (series, top, tr) => {
      x.domain([0, top]);
      gridG.transition(tr).call(d3.axisBottom(x).ticks(4).tickSize(-innerH).tickFormat(""));
      xAxisG.transition(tr).call(d3.axisBottom(x).ticks(4).tickFormat(d => d + "%"));
      drawBars(layer, series,
        sel => sel.attr("y", d => y(d.profession)).attr("height", y.bandwidth())
                  .attr("x", d => x(d[0])).attr("width", 0),
        t => t.attr("x", d => x(d[0])).attr("width", d => safe(x(d[1]) - x(d[0]))),
        tr);
    };
  } else {
    // ---------- Wide screens: vertical bars ----------
    const margin = { top: 12, right: 25, bottom: 95, left: 55 };
    const height = 440;
    const innerW = width - margin.left - margin.right, innerH = height - margin.top - margin.bottom;
    const g = makeSvg("#stacked-chart", width, height, margin);
    const x = d3.scaleBand().domain(industries).range([0, innerW]).padding(.2);
    const y = d3.scaleLinear().domain([0, 100]).range([innerH, 0]);

    const gridG = g.append("g").attr("class", "grid");
    const layer = g.append("g");
    g.append("g").attr("class", "axis").attr("transform", `translate(0,${innerH})`)
      .call(d3.axisBottom(x).tickSize(0))
      .selectAll("text").attr("transform", "rotate(-35)").style("text-anchor", "end").attr("dx", "-.6em").attr("dy", ".2em");
    const yAxisG = g.append("g").attr("class", "axis");

    render = (series, top, tr) => {
      y.domain([0, top]);
      gridG.transition(tr).call(d3.axisLeft(y).ticks(5).tickSize(-innerW).tickFormat(""));
      yAxisG.transition(tr).call(d3.axisLeft(y).ticks(5).tickFormat(d => d + "%"));
      drawBars(layer, series,
        sel => sel.attr("x", d => x(d.profession)).attr("width", x.bandwidth())
                  .attr("y", d => y(d[0])).attr("height", 0),
        t => t.attr("y", d => y(d[1])).attr("height", d => safe(y(d[0]) - y(d[1]))),
        tr);
    };
  }

  // ---------- Interactive legend (replaces addLegend) ----------
  d3.select(node).selectAll(".legend-interactive").remove();
  const legend = d3.select(node).append("div").attr("class", "legend-interactive")
    .style("display", "flex").style("flex-wrap", "wrap").style("align-items", "center")
    .style("gap", "6px 14px").style("margin-top", "8px");

  const items = legend.selectAll("button.legend-item").data(keys).join("button")
    .attr("type", "button").attr("class", "legend-item")
    .style("display", "inline-flex").style("align-items", "center").style("gap", "6px")
    .style("background", "none").style("border", "none").style("padding", "4px 6px")
    .style("cursor", "pointer").style("font", "inherit").style("color", "inherit")
    .on("click", (event, k) => {
      if (stackedHidden.has(k)) {
        stackedHidden.delete(k);
      } else {
        if (keys.length - stackedHidden.size === 1) return;   // keep at least one visible
        stackedHidden.add(k);
      }
      update(true);
    });
  items.append("span")
    .style("width", "12px").style("height", "12px").style("border-radius", "2px")
    .style("display", "inline-block").style("background", k => color(k));
  items.append("span").text(k => k);

  const showAll = legend.append("button").attr("type", "button").text("Show all")
    .style("background", "none").style("border", "1px solid currentColor").style("border-radius", "4px")
    .style("padding", "2px 8px").style("cursor", "pointer").style("font", "inherit").style("color", "inherit")
    .on("click", () => { stackedHidden.clear(); update(true); });

  // ---------- Update: re-stack the visible categories ----------
  function update(animate) {
    const activeKeys = keys.filter(k => !stackedHidden.has(k));   // keeps original order
    const series = d3.stack().keys(activeKeys)(data);

    const total = d3.max(series[series.length - 1], d => d[1]) || 0;
    const top = RESCALE_AXIS ? Math.min(100, Math.max(5, Math.ceil(total / 5) * 5)) : 100;

    const tr = d3.transition().duration(animate ? 450 : 0).ease(d3.easeCubicOut);
    render(series, top, tr);

    items.style("opacity", k => stackedHidden.has(k) ? 0.35 : 1)
      .style("text-decoration", k => stackedHidden.has(k) ? "line-through" : "none")
      .attr("aria-pressed", k => !stackedHidden.has(k));
    showAll.style("display", stackedHidden.size ? null : "none");
  }

  update(false);   // first render without animation, like the original
}

// 05. Pictogram waffle chart: 100 icons (10 rows) showing Unchanged / Modified / Replaced
// for the selected adoption level. Icons fill from the bottom-left, row by row.
// Icons are drawn as inline SVG (24x24 viewBox), so no icon font or library is needed.
const WAFFLE_ICONS = {
  // person
  Unchanged: `<circle cx="12" cy="6.5" r="4.2"/><path d="M3.5 22v-4.2c0-3.3 3.8-5.3 8.5-5.3s8.5 2 8.5 5.3V22z"/>`,
  // human head on a machine body: work modified by AI
  Modified: `<circle cx="12" cy="6.5" r="4.2"/><rect x="4" y="12.5" width="16" height="9.5" rx="3"/><circle cx="9" cy="17" r="1.5" fill="#fff"/><circle cx="15" cy="17" r="1.5" fill="#fff"/>`,
  // robot
  Replaced: `<rect x="4" y="8" width="16" height="13" rx="3.5"/><line x1="12" y1="8" x2="12" y2="3.8" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="3.2" r="1.9"/><circle cx="9" cy="14" r="1.8" fill="#fff"/><circle cx="15" cy="14" r="1.8" fill="#fff"/>`
};

function addIconLegend(container, entries) {
  const legend = d3.select(container).append("div").attr("class", "legend");
  entries.forEach(([label, key]) => {
    const item = legend.append("span").attr("class", "legend-item");
    item.append("svg").attr("viewBox", "0 0 24 24").attr("width", 22).attr("height", 22)
      .attr("aria-hidden", "true")
      .append("use").attr("href", `#waffle-icon-${key}`)
      .attr("fill", statusColors[key]).style("color", statusColors[key]);
    item.append("span").text(label);
  });
}

function drawWaffle(data, selectedLevel) {
  const row = data.find(d => d.Level === selectedLevel) || data[0];
  const node = document.querySelector("#waffle-chart");
  const width = chartWidth(node, 700);
  const compact = width < COMPACT_BP;
  const margin = { top: 10, right: compact ? 4 : 20, bottom: 8, left: compact ? 4 : 20 };
  const cols = 10, rows = 10, gap = compact ? 3 : 4;
  const cell = Math.min(30, (width - margin.left - margin.right - gap * (cols - 1)) / cols);
  const gridH = rows * (cell + gap) - gap;
  const height = margin.top + gridH + margin.bottom;
  const g = makeSvg("#waffle-chart", width, height, margin);

  // One reusable symbol per category.
  const defs = d3.select(g.node().ownerSVGElement).append("defs");
  STATUSES.forEach(k => {
    defs.append("symbol").attr("id", `waffle-icon-${k}`).attr("viewBox", "0 0 24 24")
      .html(WAFFLE_ICONS[k]);
  });

  // make_proportional: exactly 100 icons, whatever the rounding.
  let counts = STATUSES.map(k => Math.round(row[k]));
  counts[d3.maxIndex(counts)] += 100 - d3.sum(counts);
  const icons = [];
  STATUSES.forEach((key, i) => {
    for (let j = 0; j < counts[i]; j++) icons.push({ category: key, index: icons.length });
  });

  const startX = Math.max(0, (width - margin.left - margin.right - (cols * (cell + gap) - gap)) / 2);
  const iconSel = g.selectAll("use.icon").data(icons).join("use")
    .attr("class", "icon")
    .attr("href", d => `#waffle-icon-${d.category}`)
    .attr("x", d => startX + (d.index % cols) * (cell + gap))
    // flip = TRUE: fill from the bottom row upwards
    .attr("y", d => (rows - 1 - Math.floor(d.index / cols)) * (cell + gap))
    .attr("width", cell).attr("height", cell)
    .attr("fill", d => statusColors[d.category])
    .style("color", d => statusColors[d.category]);
  addTooltip(iconSel, d => `<strong>${row.Level} AI adoption</strong><br>${d.category}<br>${formatPct(row[d.category])}% of workers`);

  // The caption is HTML (not SVG text) so it wraps on narrow screens.
  d3.select("#waffle-chart").append("p").attr("class", "chart-caption")
    .text(`${row.Level} AI adoption · ${row.Number_of_Employees} employees in dataset · 1 icon = 1% of workers`);
  addIconLegend("#waffle-chart", STATUSES.map(k => [`${k}: ${formatPct(row[k])}%`, k]));
}


// 06. Line chart: share of AI job postings over time, one line per country.
// The countries to highlight are chosen with the select menus above the chart (one per
// colour slot). All the other entities are drawn in light grey as context.
// Names must match the "Entity" column of the CSV exactly.
const DEFAULT_HIGHLIGHT = ["Italy"];
const LINE_COLORS = [palette.navy];

function drawLineChart(data) {
  const node = document.querySelector("#line-chart");
  const width = chartWidth(node);
  const compact = width < COMPACT_BP;
  const margin = {top: 10, right: compact ? 10 : 30, bottom: 38, left: compact ? 45 : 65};
  const height = compact ? 320 : 420;
  const innerW = width - margin.left - margin.right;
  const innerH = height - margin.top - margin.bottom;
  const g = makeSvg("#line-chart", width, height, margin);

  const series = d3.groups(data, d => d.entity)
    .map(([entity, values]) => ({ entity, values: values.sort((a, b) => a.year - b.year) }));

  const isHighlighted = e => e !== "" && DEFAULT_HIGHLIGHT.includes(e);
  const colorOf = e => isHighlighted(e) ? LINE_COLORS[DEFAULT_HIGHLIGHT.indexOf(e)] : palette.lightBlue;

  const x = d3.scaleLinear().domain(d3.extent(data, d => d.year)).range([0, innerW]);
  const y = d3.scaleLinear().domain([0, d3.max(data, d => d.share)]).nice().range([innerH, 0]);

  g.append("g").attr("class", "grid")
    .call(d3.axisLeft(y).ticks(5).tickSize(-innerW).tickFormat(""));
  g.append("g").attr("class", "axis").attr("transform", `translate(0,${innerH})`)
    .call(d3.axisBottom(x).ticks(compact ? 5 : 8).tickFormat(d3.format("d")));
  g.append("g").attr("class", "axis")
    .call(d3.axisLeft(y).ticks(5).tickFormat(d => formatPct(d) + "%"));

  const line = d3.line().x(d => x(d.year)).y(d => y(d.share));

  // Grey lines first, highlighted ones on top.
  const ordered = [
    ...series.filter(s => !isHighlighted(s.entity)),
    ...series.filter(s => isHighlighted(s.entity))
  ];
  g.selectAll("path.line").data(ordered).join("path")
    .attr("class", "line").attr("fill", "none")
    .attr("stroke", d => colorOf(d.entity))
    .attr("stroke-width", d => isHighlighted(d.entity) ? 2.5 : 1.2)
    .attr("stroke-opacity", 0)
    .attr("d", d => line(d.values))
    .transition().duration(350)
    .attr("stroke-opacity", d => isHighlighted(d.entity) ? 1 : .7);

  // Points with tooltip (also gives touch users something to tap).
  const points = ordered.flatMap(s => s.values);
  const dots = g.selectAll("circle.dot").data(points).join("circle")
    .attr("class", "dot")
    .attr("cx", d => x(d.year)).attr("cy", d => y(d.share))
    .attr("r", d => isHighlighted(d.entity) ? 4 : 3)
    .attr("fill", d => colorOf(d.entity))
    .attr("fill-opacity", d => isHighlighted(d.entity) ? 1 : 0);
  addTooltip(dots, d => `<strong>${d.entity}</strong><br>${d.year}<br>Share of AI job postings: ${formatPct(d.share)}%`);

  const legendEntries = DEFAULT_HIGHLIGHT
    .map((e, i) => [e, LINE_COLORS[i]])
    .filter(([e]) => e !== "");
  if (legendEntries.length) addLegend("#line-chart", legendEntries);
  else d3.select("#line-chart").append("p").attr("class", "chart-caption")
    .text("No country highlighted: pick one from the menu above.");
}

// Builds the select menus (one per colour slot)
// Called on every (re)draw, but the DOM is created and the events are bound only once.
function initLineControls(data) {
  const box = document.querySelector("#line-selects");
  const entities = [...new Set(data.map(d => d.entity))].sort();

  // Each country can be used in one slot only: disable it in the other menus.
  function syncOptions() {
    box.querySelectorAll("select").forEach((select, slot) => {
      select.value = DEFAULT_HIGHLIGHT[slot];
      select.querySelectorAll("option").forEach(option => {
        option.disabled = option.value !== "" && DEFAULT_HIGHLIGHT.includes(option.value) && DEFAULT_HIGHLIGHT[slot] !== option.value;
      });
    });
  }

  if (!box.dataset.bound) {
    box.dataset.bound = "1";
    LINE_COLORS.forEach((color, slot) => {
      const wrap = d3.select(box).append("label").attr("class", "glass-select");
      wrap.append("i").attr("class", "glass-select-dot").style("background", color);
      const select = wrap.append("select").attr("aria-label", `Highlighted country ${slot + 1}`);
      select.append("option").attr("value", "").text("None");
      entities.forEach(e => select.append("option").attr("value", e).text(e));
      select.on("change", function () {
        DEFAULT_HIGHLIGHT[slot] = this.value;
        syncOptions();
        hideTooltip();
        redrawers["#line-chart"]();
      });
    });
  }
  syncOptions();
}

// 07. Line chart: average salary of AI job postings by years of experience, one line per required
// education level. The x axis is not time: years of experience is an ordered number, so lines are fine.
// The level chosen in the menu above the chart is highlighted; the others stay faded as context.
// Names must match the "education" column of the CSV exactly.
const EDUCATION_LEVELS = ["Associate", "Bachelor", "Master", "PhD"];
const educationColors = { Associate: palette.lightBlue, Bachelor: palette.teal, Master: palette.gold, PhD: palette.navy };
const EXPERIENCE_STEPS = [2, 5, 10];      // where the pay jumps (guide lines)
let EDUCATION_HIGHLIGHT = "";             // "" = all four levels in full colour
const formatUsd = d3.format("$,.0f");

function drawSalaryLineChart(data) {
  const node = document.querySelector("#salary-line-chart");
  const width = chartWidth(node);
  const compact = width < COMPACT_BP;
  const margin = {top: 22, right: compact ? 10 : 30, bottom: 44, left: compact ? 50 : 70};
  const height = compact ? 320 : 420;
  const innerW = width - margin.left - margin.right;
  const innerH = height - margin.top - margin.bottom;
  const g = makeSvg("#salary-line-chart", width, height, margin);

  const series = EDUCATION_LEVELS.map(level => ({
    level, values: data.filter(d => d.education === level).sort((a, b) => a.years - b.years)
  }));
  const isFaded = level => EDUCATION_HIGHLIGHT !== "" && level !== EDUCATION_HIGHLIGHT;

  // The axis starts at zero on purpose: the four lines are close together, and they should look that way.
  const x = d3.scaleLinear().domain(d3.extent(data, d => d.years)).range([0, innerW]);
  const y = d3.scaleLinear().domain([0, d3.max(data, d => d.avg)]).nice().range([innerH, 0]);

  g.append("g").attr("class", "grid")
    .call(d3.axisLeft(y).ticks(5).tickSize(-innerW).tickFormat(""));
  g.append("g").attr("class", "axis").attr("transform", `translate(0,${innerH})`)
    .call(d3.axisBottom(x).ticks(compact ? 5 : 10).tickFormat(d3.format("d")));
  g.append("g").attr("class", "axis")
    .call(d3.axisLeft(y).ticks(5).tickFormat(d => d === 0 ? "$0" : d3.format("$.2s")(d)));
  g.append("text").attr("class", "axis-title").attr("x", innerW / 2).attr("y", innerH + 38)
    .attr("text-anchor", "middle").attr("fill", palette.ink).style("font-size", "12px")
    .text("Years of experience required");

  // Dashed guide lines where the pay jumps.
  const steps = g.selectAll("g.step").data(EXPERIENCE_STEPS).join("g").attr("class", "step");
  steps.append("line").attr("x1", d => x(d)).attr("x2", d => x(d)).attr("y1", 0).attr("y2", innerH)
    .attr("stroke", palette.slate).attr("stroke-dasharray", "3 4").attr("stroke-opacity", .7);
  steps.append("text").attr("x", d => x(d) + 4).attr("y", -8).attr("fill", palette.slate)
    .style("font-size", "11px").text(d => `${d} years`);

  const line = d3.line().x(d => x(d.years)).y(d => y(d.avg));

  // Faded lines first, the highlighted ones on top.
  const ordered = [...series.filter(s => isFaded(s.level)), ...series.filter(s => !isFaded(s.level))];
  g.selectAll("path.line").data(ordered).join("path")
    .attr("class", "line").attr("fill", "none")
    .attr("stroke", d => isFaded(d.level) ? palette.lightBlue : educationColors[d.level])
    .attr("stroke-width", d => EDUCATION_HIGHLIGHT === d.level ? 3 : 2)
    .attr("stroke-opacity", 0)
    .attr("d", d => line(d.values))
    .transition().duration(350)
    .attr("stroke-opacity", d => isFaded(d.level) ? .45 : .9);

  // Points with tooltip (also gives touch users something to tap). Faded lines keep invisible tappable dots.
  const points = ordered.flatMap(s => s.values);
  const dots = g.selectAll("circle.dot").data(points).join("circle")
    .attr("class", "dot")
    .attr("cx", d => x(d.years)).attr("cy", d => y(d.avg)).attr("r", 3.5)
    .attr("fill", d => educationColors[d.education])
    .attr("fill-opacity", d => isFaded(d.education) ? 0 : 1);
  addTooltip(dots, d => `<strong>${d.education}</strong><br>${d.years} years of experience<br>` +
    `Average salary: ${formatUsd(d.avg)}<br>(${d.postings} postings)`);

  addLegend("#salary-line-chart", EDUCATION_HIGHLIGHT === ""
    ? EDUCATION_LEVELS.map(l => [l, educationColors[l]])
    : [[EDUCATION_HIGHLIGHT, educationColors[EDUCATION_HIGHLIGHT]], ["Other levels", palette.lightBlue]]);
}

// Builds the select menu (education level to highlight). The DOM and the event are created only once.
function initSalaryControls() {
  const box = document.querySelector("#salary-selects");
  if (box.dataset.bound) return;
  box.dataset.bound = "1";
  const wrap = d3.select(box).append("label").attr("class", "glass-select");
  wrap.append("i").attr("class", "glass-select-dot").style("background", palette.navy);
  const select = wrap.append("select").attr("aria-label", "Highlighted education level");
  select.append("option").attr("value", "").text("All education levels");
  EDUCATION_LEVELS.forEach(level => select.append("option").attr("value", level).text(level));
  select.property("value", EDUCATION_HIGHLIGHT);
  select.on("change", function () {
    EDUCATION_HIGHLIGHT = this.value;
    hideTooltip();
    redrawers["#salary-line-chart"]();
  });
}

// 08. Boxplot: AI occupational exposure (AIOE) per occupation category. Only the outliers are drawn as points.
// Wide screens: vertical boxes. Narrow screens (< COMPACT_BP): horizontal boxes with wrapped
// category names, same switch as the 100% stacked bar chart (section 04).

// ---- Box colors: edit only this block ----------------------------------------------------
// Each group colors a subset of categories (box, whiskers, median and outliers).
// `categories` must match the names in category_exposure.csv exactly. A category listed in
// no group gets BOXPLOT_DEFAULT; if listed twice, the first group wins. Typos are reported
// in the browser console. With an empty list every box uses the default color and no legend is shown.
const BOXPLOT_DEFAULT = { label: "Other categories", color: palette.navy };
const BOXPLOT_GROUPS = [
  // EXAMPLE groups: replace labels, colors and categories with the ones for your narration.
  { label: "Technical occupations", color: palette.red,
    categories: ["Computer science and mathematics", "Business and finance", "Legal", "Management", "Office and administrative support"] },
  { label: "Manual occupations", color: palette.teal,
    categories: ["Construction and extraction", "Cleaning and maintenance", "Farming, fishing and forestry", "Transportation", "Installation, maintenance and repair", "Production"] }
];
// -------------------------------------------------------------------------------------------

function drawBoxplot(data) {
  const node = document.querySelector("#boxplot");

  const width = chartWidth(node);
  const horizontal = width < COMPACT_BP;
  const fmt = d3.format(".2f");

  // ---- Summary statistics per category (Tukey boxplot) ----
  // Box = Q1..Q3, line = median. Whiskers reach the most extreme value still inside
  // 1.5 x IQR from the box; points beyond that are outliers.
  const points = data.filter(d => d.category && Number.isFinite(d.aioe));
  if (!points.length) return;

  const stats = Array.from(d3.group(points, d => d.category), ([category, pts]) => {
    const v = pts.map(p => p.aioe).sort(d3.ascending);
    const q1 = d3.quantile(v, 0.25), median = d3.quantile(v, 0.5), q3 = d3.quantile(v, 0.75);
    const lowFence = q1 - 1.5 * (q3 - q1), highFence = q3 + 1.5 * (q3 - q1);
    return {
      category, n: v.length, q1, median, q3, lowFence, highFence,
      lo: d3.min(v.filter(x => x >= lowFence)), hi: d3.max(v.filter(x => x <= highFence))
    };
  }).sort((a, b) => d3.descending(a.median, b.median));          // most exposed first
  const statsByCategory = new Map(stats.map(s => [s.category, s]));
  const order = stats.map(s => s.category);
  const outliers = points.filter(p => {
    const s = statsByCategory.get(p.category);
    return p.aioe < s.lowFence || p.aioe > s.highFence;
  });

  // ---- Colors per category ----
  const groupOf = new Map();
  BOXPLOT_GROUPS.forEach(group => group.categories.forEach(c => {
    if (!statsByCategory.has(c)) console.warn(`Boxplot: "${c}" (group "${group.label}") is not a category in the data.`);
    else if (!groupOf.has(c)) groupOf.set(c, group);
  }));
  const colorOf = c => (groupOf.get(c) || BOXPLOT_DEFAULT).color;

  // ---- Layout ----
  const margin = horizontal
    ? { top: 6, right: 14, bottom: 26, left: 104 }
    : { top: 12, right: 25, bottom: 150, left: 55 };
  const innerW = width - margin.left - margin.right;
  const innerH = horizontal ? order.length * 40 : 520 - margin.top - margin.bottom;
  const height = margin.top + innerH + margin.bottom;
  const g = makeSvg("#boxplot", width, height, margin);

  // band = categories, val = AIOE values. Their pixel ranges swap with the orientation.
  const band = d3.scaleBand().domain(order).range([0, horizontal ? innerH : innerW]).padding(0.3);
  const val = d3.scaleLinear().domain(d3.extent(points, d => d.aioe)).nice()
    .range(horizontal ? [0, innerW] : [innerH, 0]);

  // Helpers that hide the orientation: pt() gives the [x, y] of a value `v` in category `c`,
  // shifted by `off` pixels across the category axis.
  const mid = c => band(c) + band.bandwidth() / 2;
  const pt = (c, v, off = 0) => horizontal ? [val(v), mid(c) + off] : [mid(c) + off, val(v)];
  const segment = (sel, ends) => sel
    .attr("x1", d => ends(d)[0][0]).attr("y1", d => ends(d)[0][1])
    .attr("x2", d => ends(d)[1][0]).attr("y2", d => ends(d)[1][1]);
  const boxHalf = band.bandwidth() / 2;
  const capHalf = boxHalf * 0.5;

  // ---- Grid and zero line (AIOE is standardised, so 0 is the average) ----
  const grid = g.append("g").attr("class", "grid");
  if (horizontal) {
    grid.attr("transform", `translate(0,${innerH})`)
      .call(d3.axisBottom(val).ticks(4).tickSize(-innerH).tickFormat(""));
  } else {
    grid.call(d3.axisLeft(val).ticks(6).tickSize(-innerW).tickFormat(""));
  }
  if (val.domain()[0] < 0 && val.domain()[1] > 0) {
    segment(g.append("line"), () => horizontal
      ? [[val(0), 0], [val(0), innerH]]
      : [[0, val(0)], [innerW, val(0)]])
      .attr("stroke", palette.slate).attr("stroke-width", 1).attr("stroke-dasharray", "4 3");
  }

  // ---- Whiskers, caps, boxes, medians ----
  const whiskers = g.append("g").attr("stroke-width", 1.2);
  segment(whiskers.selectAll(".whisker").data(stats).join("line").attr("class", "whisker"),
    s => [pt(s.category, s.lo), pt(s.category, s.hi)])
    .attr("stroke", s => colorOf(s.category));
  ["lo", "hi"].forEach(end => {
    segment(whiskers.selectAll(`.cap-${end}`).data(stats).join("line").attr("class", `cap-${end}`),
      s => [pt(s.category, s[end], -capHalf), pt(s.category, s[end], capHalf)])
      .attr("stroke", s => colorOf(s.category));
  });

  const boxes = g.selectAll(".box").data(stats).join("rect").attr("class", "box")
    .each(function (s) {
      const a = pt(s.category, s.q1, -boxHalf), b = pt(s.category, s.q3, boxHalf);
      d3.select(this)
        .attr("x", Math.min(a[0], b[0])).attr("y", Math.min(a[1], b[1]))
        .attr("width", Math.abs(b[0] - a[0])).attr("height", Math.abs(b[1] - a[1]));
    })
    .attr("fill", s => colorOf(s.category)).attr("fill-opacity", 0.35)
    .attr("stroke", s => colorOf(s.category)).attr("stroke-width", 1.2);

  segment(g.selectAll(".median").data(stats).join("line").attr("class", "median"),
    s => [pt(s.category, s.median, -boxHalf), pt(s.category, s.median, boxHalf)])
    .attr("stroke", s => colorOf(s.category)).attr("stroke-width", 2.5);

  // ---- Outliers (the only individual points shown) ----
  const dots = g.selectAll(".outlier").data(outliers).join("circle").attr("class", "outlier")
    .attr("cx", p => pt(p.category, p.aioe)[0])
    .attr("cy", p => pt(p.category, p.aioe)[1])
    .attr("r", 3.2)
    .attr("fill", p => colorOf(p.category)).attr("fill-opacity", 0.85)
    .attr("stroke", "#fff").attr("stroke-width", 0.6);

  addTooltip(boxes, s => `<strong>${s.category}</strong><br>Median: ${fmt(s.median)}` +
    `<br>Q1 to Q3: ${fmt(s.q1)} to ${fmt(s.q3)}<br>Whiskers: ${fmt(s.lo)} to ${fmt(s.hi)}<br>n = ${s.n}`);
  addTooltip(dots, p => `<strong>${p.category}</strong><br>AIOE: ${fmt(p.aioe)} (outlier)`);

  // ---- Axes ----
  if (horizontal) {
    const yAxis = g.append("g").attr("class", "axis")
      .call(d3.axisLeft(band).tickSize(0).tickPadding(8));
    yAxis.select(".domain").remove();
    wrapAxisLabels(yAxis, 17);
    g.append("g").attr("class", "axis").attr("transform", `translate(0,${innerH})`)
      .call(d3.axisBottom(val).ticks(4));
  } else {
    g.append("g").attr("class", "axis").attr("transform", `translate(0,${innerH})`)
      .call(d3.axisBottom(band).tickSize(0))
      .selectAll("text").attr("transform", "rotate(-40)").style("text-anchor", "end").attr("dx", "-.6em").attr("dy", ".2em");
    g.append("g").attr("class", "axis").call(d3.axisLeft(val).ticks(6));
  }

  // ---- Legend: one entry per color group that has at least one category in the data ----
  if (BOXPLOT_GROUPS.length) {
    const used = [...BOXPLOT_GROUPS, BOXPLOT_DEFAULT]
      .filter(group => order.some(c => (groupOf.get(c) || BOXPLOT_DEFAULT) === group));
    addLegend("#boxplot", used.map(group => [group.label, group.color]));
  }
}

// 09. Map: how people work with Claude, by country (Anthropic Economic Index, Claude.ai).
// Colour = share of conversations in the AUTOMATION bucket (Claude does the task with little back-and-forth);
// the rest is AUGMENTATION (person and Claude work on it together). Both always add up to 100%.
// Data: data/automation_by_country.csv + data/world_countries.geojson, both made by prepare_map_data.py.
// index.html needs <div id="map"></div>. The occupation menu goes in #map-controls (created above #map if missing).
// Layout: the zoomable map (its own <svg>), then an <svg> with the legend and two ranked lists of countries
// (most automation / most augmentation).
// Zoom and pan: + / - buttons, double-click, drag, pinch on touch screens, Ctrl + scroll on desktop (plain
// scrolling keeps scrolling the page). On touch screens a one-finger drag scrolls the page until the map is zoomed.
// Projection: Equal Earth (equal-area, so colour areas are comparable and high latitudes are not inflated).

const MAP_ALL = "All conversations";   // group name used by prepare_map_data.py for the overall figures
const MAP_MID = "#f2efe8";             // colour at 50% (balanced); augmentation side = blue, automation side = gold
const MAP_MAX_ZOOM = 12;               // maximum zoom factor
const LOW_VOLUME_PCT = 0.05;           // below this share (%) of all Claude.ai conversations, the tooltip warns
const MAP_SOURCE = "Data: Anthropic Economic Index, Claude.ai (CC-BY). Country shapes: Natural Earth.";
let mapGroup = MAP_ALL;                // selected occupation group
let mapView = { t: d3.zoomIdentity, width: 0 };   // zoom/pan is kept when the menu changes, reset when the width changes

const worldShapes = d3.json("data/world_countries.geojson");
worldShapes.catch(() => {});           // drawMap reports the error; this only avoids a duplicate console warning

function parseMapRow(d) {
  const num = v => (v === "" || v == null) ? NaN : +v;    // "" must not become 0
  return {
    month: d.month, geo: d.geo_id, group: d.group, auto: num(d.automation_pct),
    coursework: num(d.coursework_pct), share: num(d.group_share_pct),
    usage: num(d.usage_pct), index: num(d.usage_index)
  };
}

// Occupation menu: built once, only its value is synced on redraws.
function initMapControls(rows) {
  const node = document.querySelector("#map");
  if (!node) return;
  let box = document.querySelector("#map-controls");
  if (!box) {
    box = document.createElement("div");
    box.id = "map-controls";
    node.parentNode.insertBefore(box, node);
  }
  if (!box.dataset.bound) {
    box.dataset.bound = "1";
    const counts = d3.rollup(rows.filter(r => r.geo !== "GLOBAL" && Number.isFinite(r.auto)), v => v.length, r => r.group);
    const groups = [...counts.keys()].filter(g => g !== MAP_ALL).sort(d3.ascending);
    const wrap = d3.select(box).append("label").attr("class", "glass-select");
    wrap.append("i").attr("class", "glass-select-dot").style("background", palette.gold);
    const select = wrap.append("select").attr("aria-label", "Occupation group");
    [MAP_ALL, ...groups].forEach(g => select.append("option").attr("value", g)
      .text(g === MAP_ALL ? g : `${g} (${counts.get(g)} countries)`));
    select.on("change", function () {
      mapGroup = this.value;
      hideTooltip();
      redrawers["#map"]();
    });
  }
  box.querySelector("select").value = mapGroup;
}

function drawMap(rows) {
  const node = document.querySelector("#map");
  if (!node) { console.warn("Map: no element with id 'map' found in the page."); return; }
  hideTooltip();
  worldShapes.then(
    shapes => renderMap(node, rows, shapes),
    error => showLoadError("#map", "world_countries.geojson", error));
}

// Diagonal hatch used for countries without published data.
function addHatch(defs, id) {
  const hatch = defs.append("pattern").attr("id", id).attr("width", 6).attr("height", 6)
    .attr("patternUnits", "userSpaceOnUse").attr("patternTransform", "rotate(45)");
  hatch.append("rect").attr("width", 6).attr("height", 6).attr("fill", "#fbfcfd");
  hatch.append("line").attr("x1", 0).attr("y1", 0).attr("x2", 0).attr("y2", 6)
    .attr("stroke", "#c9d4de").attr("stroke-width", 1.5);
}

function renderMap(node, rows, shapes) {
  const width = chartWidth(node);
  const compact = width < COMPACT_BP;
  const fmt2 = d3.format(".2f");

  // ---- Data of the selected occupation group ----
  const selected = rows.some(r => r.group === mapGroup) ? mapGroup : MAP_ALL;
  const inGroup = rows.filter(r => r.group === selected && Number.isFinite(r.auto));
  const cells = new Map(inGroup.filter(r => r.geo !== "GLOBAL").map(r => [r.geo, r]));
  const worldRow = inGroup.find(r => r.geo === "GLOBAL");
  const names = new Map(shapes.features.map(f => [f.properties.iso3, f.properties.name]));
  const noShape = [...cells.keys()].filter(geo => !names.has(geo));
  if (noShape.length) console.warn(`Map: no country shape for ${noShape.join(", ")} (they are not drawn).`);
  const month = d3.timeParse("%Y-%m")(rows.length ? rows[0].month : "");

  // ---- Colour: diverging around 50%, wide enough for the selected group ----
  const values = [...cells.values()].map(r => r.auto);
  const reach = Math.max(10, Math.ceil((d3.max(values, v => Math.abs(v - 50)) || 0) / 5) * 5);
  const color = d3.scaleDiverging().domain([50 - reach, 50, 50 + reach]).clamp(true)
    .interpolator(t => t < 0.5
      ? d3.interpolateLab(palette.blue, MAP_MID)(t * 2)
      : d3.interpolateLab(MAP_MID, palette.gold)((t - 0.5) * 2));

  // ---- Tooltip text ----
  const recordOf = geo => ({ name: names.get(geo) || geo, row: cells.get(geo) });
  const tipOf = ({ name, row }) => {
    if (!row) return `<strong>${name}</strong><br>No data published`;
    let html = `<strong>${name}</strong><br>Automation ${formatPct(row.auto)}% · Augmentation ${formatPct(100 - row.auto)}%`;
    if (selected !== MAP_ALL && Number.isFinite(row.share)) html += `<br>${formatPct(row.share)}% of conversations are in this group`;
    if (Number.isFinite(row.index)) html += `<br>Usage index: ${fmt2(row.index)}`;
    const volume = row.usage * (Number.isFinite(row.share) ? row.share : 100) / 100;
    if (volume < LOW_VOLUME_PCT) html += "<br><em>Low volume: interpret with caution</em>";
    return html;
  };

  // ---- Ranked lists ----
  const sorted = [...cells.values()].sort((a, b) => a.auto - b.auto);
  const listN = Math.min(8, Math.floor(sorted.length / 2));
  const lists = [["Most automation", sorted.slice(-listN).reverse()], ["Most augmentation", sorted.slice(0, listN)]];
  const ROW_H = 20, LIST_HEAD = 22, LIST_GAP = 10;
  const listsH = lists.reduce((h, [, items]) => h + LIST_HEAD + items.length * ROW_H + LIST_GAP, 0);

  // ---- Projection: Equal Earth fitted to the full width ----
  const PAD = 2;
  const projection = d3.geoEqualEarth().fitWidth(width - 2 * PAD, { type: "Sphere" });
  const [tx, ty] = projection.translate();
  projection.translate([tx + PAD, ty + PAD]);
  const path = d3.geoPath(projection);
  const mapH = Math.ceil(path.bounds({ type: "Sphere" })[1][1]) + PAD;

  // =================== Map <svg> (zoomable) ===================
  const viewport = makeSvg("#map", width, mapH, { top: 0, right: 0, bottom: 0, left: 0 });
  // Whatever the page CSS says about svg overflow, nothing of the zoomed map may be drawn or clicked outside
  // its own box (it would cover the legend and the lists): clip it, and force overflow hidden.
  const svg = d3.select(viewport.node().ownerSVGElement)
    .style("display", "block").style("overflow", "hidden", "important");
  const mapDefs = svg.append("defs");
  addHatch(mapDefs, "map-no-data");
  mapDefs.append("clipPath").attr("id", "map-clip").append("rect").attr("width", width).attr("height", mapH);
  viewport.attr("clip-path", "url(#map-clip)");     // a fixed (not zoomed) group, so the clip never moves
  const layer = viewport.append("g");               // the group that is zoomed

  // vector-effect keeps borders thin however far the map is zoomed.
  layer.append("path").datum({ type: "Sphere" }).attr("d", path)
    .attr("fill", "#eef3f7").attr("stroke", "#d5dee6").attr("stroke-width", 1)
    .style("vector-effect", "non-scaling-stroke");

  const countries = layer.append("g").selectAll("path").data(shapes.features).join("path")
    .attr("d", path)
    .attr("fill", f => cells.has(f.properties.iso3) ? color(cells.get(f.properties.iso3).auto) : "url(#map-no-data)")
    .attr("stroke", "#fff").attr("stroke-width", 0.5).style("vector-effect", "non-scaling-stroke")
    .on("pointerenter.hl", function () { d3.select(this).attr("stroke", palette.navy).attr("stroke-width", 1.2); })
    .on("pointerleave.hl", function () { d3.select(this).attr("stroke", "#fff").attr("stroke-width", 0.5); });
  addTooltip(countries, f => tipOf(recordOf(f.properties.iso3)));

  // Tiny countries (Singapore, Malta, ...) get a dot so they can be seen and tapped. The dots live outside the
  // zoomed group (they keep their size, and are clipped to the map like everything else) and disappear once zooming has made the country itself big enough.
  const tinyArea = compact ? 12 : 25;
  const tiny = shapes.features.filter(f => cells.has(f.properties.iso3))
    .map(f => { const [x, y] = path.centroid(f); return { f, x, y, area: path.area(f) }; })
    .filter(d => d.area < tinyArea && Number.isFinite(d.x) && Number.isFinite(d.y));
  const dots = viewport.append("g").selectAll("circle").data(tiny).join("circle")
    .attr("r", compact ? 3 : 4)
    .attr("fill", d => color(cells.get(d.f.properties.iso3).auto))
    .attr("stroke", palette.ink).attr("stroke-width", 0.8);
  addTooltip(dots, d => tipOf(recordOf(d.f.properties.iso3)));

  // ---- Zoom buttons (not part of the zoomed group) ----
  const makeButton = (row, label, aria, w, onClick) => {
    const b = svg.append("g").attr("class", "map-btn").attr("role", "button").attr("tabindex", 0)
      .attr("aria-label", aria).style("cursor", "pointer")
      .attr("transform", `translate(${width - w - 6},${6 + row * 32})`);
    b.append("title").text(aria);
    b.append("rect").attr("width", w).attr("height", 28).attr("rx", 6)
      .attr("fill", "#fff").attr("fill-opacity", 0.92).attr("stroke", "#c9d4de");
    b.append("text").attr("x", w / 2).attr("y", 19).attr("text-anchor", "middle")
      .style("font-size", label.length > 1 ? "11px" : "17px").style("font-weight", 600)
      .style("user-select", "none").attr("fill", palette.ink).text(label);
    b.on("click", onClick).on("keydown", event => {
      if (event.key === "Enter" || event.key === " ") { event.preventDefault(); onClick(); }
    });
    return b;
  };

  // ---- Zoom behaviour ----
  let moving = false;                    // true while the user drags/pinches/scrolls the map
  const zoom = d3.zoom()
    .scaleExtent([1, MAP_MAX_ZOOM])
    .extent([[0, 0], [width, mapH]])
    .translateExtent([[0, 0], [width, mapH]])
    // Ctrl + scroll (also a trackpad pinch) zooms; plain scrolling must keep scrolling the page.
    .wheelDelta(event => -event.deltaY * (event.deltaMode === 1 ? 0.05 : event.deltaMode ? 1 : 0.002)
      * (Math.abs(event.deltaY) < 40 ? 10 : 3))
    .filter(event => {
      if (event.target.closest && event.target.closest(".map-btn")) return false;
      if (event.type === "wheel") return event.ctrlKey || event.metaKey;
      return !event.ctrlKey && !event.button;
    })
    .on("zoom", event => {
      const t = event.transform;
      mapView.t = t;
      layer.attr("transform", t);
      dots.attr("cx", d => t.applyX(d.x)).attr("cy", d => t.applyY(d.y))
        .style("display", d => d.area * t.k * t.k < tinyArea ? null : "none");
      // One finger scrolls the page while the map is not zoomed; once zoomed, it pans the map.
      svg.style("touch-action", t.k > 1.001 ? "none" : "pan-y");
      zoomInButton.style("opacity", t.k >= MAP_MAX_ZOOM - 0.01 ? 0.4 : 1);
      zoomOutButton.style("opacity", t.k <= 1.001 ? 0.4 : 1);
      resetButton.style("display", t.k > 1.001 ? null : "none");
      if (event.sourceEvent && !moving) {   // no tooltips while the map is being moved
        moving = true;
        countries.style("pointer-events", "none");
        dots.style("pointer-events", "none");
        hideTooltip();
      }
    })
    .on("end", () => {
      if (!moving) return;
      moving = false;
      countries.style("pointer-events", null);
      dots.style("pointer-events", null);
      setTimeout(hideTooltip, 0);           // a touch drag can end with a stray tap tooltip
    });

  const zoomBy = factor => svg.transition().duration(250).call(zoom.scaleBy, factor);
  const zoomInButton = makeButton(0, "+", "Zoom in", 28, () => zoomBy(1.8));
  const zoomOutButton = makeButton(1, "−", "Zoom out", 28, () => zoomBy(1 / 1.8));
  const resetButton = makeButton(2, "Reset", "Reset zoom", 46,
    () => svg.transition().duration(300).call(zoom.transform, d3.zoomIdentity));

  svg.call(zoom);
  const start = mapView.width === width ? mapView.t : d3.zoomIdentity;
  mapView.width = width;
  svg.call(zoom.transform, start);

  // =================== Legend and ranked lists <svg> ===================
  const HINT_H = 18, LEGEND_H = 80, INFO_PAD = 4;
  const innerW = width - 2 * INFO_PAD;
  const infoH = HINT_H + LEGEND_H + listsH;
  const infoSvg = d3.select(node).append("svg").style("display", "block").style("overflow", "hidden", "important")
    .attr("viewBox", `0 0 ${width} ${infoH}`).attr("width", "100%").attr("height", infoH);
  const g = infoSvg.append("g").attr("transform", `translate(${INFO_PAD},0)`);

  const defs = infoSvg.append("defs");
  addHatch(defs, "map-no-data-key");
  const gradient = defs.append("linearGradient").attr("id", "map-gradient");
  d3.range(0, 1.01, 0.1).forEach(t => gradient.append("stop")
    .attr("offset", `${Math.round(t * 100)}%`).attr("stop-color", color(50 - reach + 2 * reach * t)));

  const small = sel => sel.style("font-size", "11px").attr("fill", palette.ink);
  const touchScreen = window.matchMedia && window.matchMedia("(pointer: coarse)").matches;
  small(g.append("text").attr("x", innerW / 2).attr("y", 12).attr("text-anchor", "middle")
    .text(touchScreen ? "Pinch or use + / − to zoom · drag to move" : "Zoom: + / −, double-click or Ctrl + scroll · drag to move"))
    .attr("fill", palette.slate);

  // ---- Legend: gradient bar, world value, "no data" key ----
  const barW = Math.min(280, innerW - 20);
  const lx = d3.scaleLinear().domain([50 - reach, 50 + reach]).range([0, barW]);
  const lg = g.append("g").attr("transform", `translate(${(innerW - barW) / 2},${HINT_H + 18})`);
  small(lg.append("text").attr("y", 0).text("More augmentation"));
  small(lg.append("text").attr("x", barW).attr("y", 0).attr("text-anchor", "end").text("More automation"));
  lg.append("rect").attr("y", 6).attr("width", barW).attr("height", 10).attr("rx", 2).attr("fill", "url(#map-gradient)");
  if (worldRow) {
    const wx = lx(Math.max(50 - reach, Math.min(50 + reach, worldRow.auto)));
    lg.append("line").attr("x1", wx).attr("x2", wx).attr("y1", 3).attr("y2", 19)
      .attr("stroke", palette.navy).attr("stroke-width", 2);
  }
  lg.append("g").attr("class", "axis").attr("transform", "translate(0,16)")
    .call(d3.axisBottom(lx).tickValues([50 - reach, 50, 50 + reach]).tickSize(4).tickFormat(d => d + "%"))
    .select(".domain").remove();
  lg.append("rect").attr("y", 44).attr("width", 12).attr("height", 12).attr("fill", "url(#map-no-data-key)").attr("stroke", "#c9d4de");
  small(lg.append("text").attr("x", 18).attr("y", 54).text("No data published"));
  if (worldRow) small(lg.append("text").attr("x", barW).attr("y", 54).attr("text-anchor", "end")
    .text(`Navy tick: world ${formatPct(worldRow.auto)}%`));

  // ---- Ranked lists: bars start at 50% and go left (augmentation) or right (automation) ----
  const labelW = 112, valueW = 34;
  const lxList = d3.scaleLinear().domain([50 - reach, 50 + reach]).range([0, innerW - labelW - 2 * valueW]);
  const origin = labelW + valueW;
  const short = s => s.length > 20 ? s.slice(0, 19) + "…" : s;
  let y = HINT_H + LEGEND_H;
  lists.forEach(([title, items]) => {
    g.append("text").attr("x", 0).attr("y", y + 12).style("font-size", "12px").style("font-weight", 600)
      .attr("fill", palette.ink).text(title);
    const first = y + LIST_HEAD;
    g.append("line").attr("x1", origin + lxList(50)).attr("x2", origin + lxList(50))
      .attr("y1", first - 4).attr("y2", first + items.length * ROW_H - 4)
      .attr("stroke", palette.slate).attr("stroke-dasharray", "3 2");
    const rowsG = g.selectAll(null).data(items).join("g")
      .attr("transform", (r, i) => `translate(0,${first + i * ROW_H})`);
    rowsG.append("text").attr("x", labelW).attr("y", 4).attr("text-anchor", "end")
      .style("font-size", "11px").attr("fill", palette.ink).text(r => short(recordOf(r.geo).name));
    rowsG.append("rect").attr("x", r => origin + Math.min(lxList(50), lxList(r.auto)))
      .attr("y", -7).attr("height", 14).attr("rx", 2)
      .attr("width", r => Math.abs(lxList(r.auto) - lxList(50))).attr("fill", r => color(r.auto));
    rowsG.append("text").attr("y", 4).style("font-size", "11px").attr("fill", palette.ink)
      .attr("x", r => origin + lxList(r.auto) + (r.auto >= 50 ? 4 : -4))
      .attr("text-anchor", r => r.auto >= 50 ? "start" : "end").text(r => formatPct(r.auto) + "%");
    addTooltip(rowsG, r => tipOf(recordOf(r.geo)));
    y += LIST_HEAD + items.length * ROW_H + LIST_GAP;
  });
}

// Each chart loads its own CSV, so a missing file only affects that chart.
function showLoadError(selector, file, error) {
  console.error(`Could not draw the chart from data/${file}:`, error);
  const message = location.protocol === "file:"
    ? "This chart cannot load when index.html is opened by double-click. Start a local server (python3 -m http.server) and open http://localhost:8000."
    : `Could not load data/${file}. Check that the file is inside the data folder and that its name is spelled exactly like this.`;
  d3.select(selector).html("").append("p").attr("class", "no-data").text(message);
}

// Every loaded chart registers a function that redraws it, so a resize or a
// phone rotation can redraw the charts without reloading the page.
const redrawers = {};

function loadChart(selector, file, parse, draw) {
  return d3.csv(`data/${file}`, parse)
    .then(data => {
      redrawers[selector] = () => draw(data);
      draw(data);
    })
    .catch(error => showLoadError(selector, file, error));
}

// 01. Bar chart
loadChart("#bar-chart", "mean_job_loss_per_industry.csv",
  d => ({ industry: d.industry, loss: +d.loss_percentage }),
  drawBarChart);

// 02. Grouped bar chart
loadChart("#grouped-chart", "salary_change_by_industry_adoption.csv",
  d => ({ industry: d.Industry, Low: +d.Low, Medium: +d.Medium, High: +d.High }),
  drawGroupedChart);

// 03. Heatmap: wide CSV (one column per country) -> long format: Industry, Country, Value.
loadChart("#heatmap", "productivity_by_industry_country.csv", null,
  rows => drawHeatmap(rows.flatMap(r => Object.keys(r).filter(k => k !== "Industry")
    .map(k => ({ Industry: r.Industry, Country: k, Value: +r[k] })))));

// 04. 100% stacked bar chart
loadChart("#stacked-chart", "profession_exposure.csv",
  d => ({ profession: d.profession, exposure: d.exposure, perc: +d.percentage }),
  drawStackedChart);

// 05. Waffle chart (with the adoption-level menu)
let currentLevel = "High";
loadChart("#waffle-chart", "job_status_by_adoption.csv",
  d => ({
    Level: d.AI_Adoption_Level, Unchanged: +d.Unchanged, Modified: +d.Modified,
    Replaced: +d.Replaced, Number_of_Employees: +d.Number_of_Employees
  }),
  status => {
    const glassSwitch = document.querySelector("#adoption-switch");
    const options = glassSwitch.querySelectorAll(".glass-option");

    function updateAdoptionLevel(level) {
      currentLevel = level;
      const index = LEVELS.indexOf(level);
      glassSwitch.dataset.active = index;
      options.forEach(button => {
        const selected = button.dataset.level === level;
        button.classList.toggle("active", selected);
        button.setAttribute("aria-pressed", String(selected));
      });
      hideTooltip();
      drawWaffle(status, level);
    }

    // Bind the buttons only once, even when the chart is redrawn on resize.
    if (!glassSwitch.dataset.bound) {
      glassSwitch.dataset.bound = "1";
      options.forEach(button => {
        button.addEventListener("click", () => updateAdoptionLevel(button.dataset.level));
      });
    }
    updateAdoptionLevel(currentLevel);
  });

// 06. Line chart
loadChart("#line-chart", "share-artificial-intelligence-job-postings.csv",
  d => ({ entity: d.Entity, year: +d.Year, share: +d.Share }),
  data => { initLineControls(data); drawLineChart(data); });

// 07. Line chart: average salary of AI jobs by years of experience and education (with the education menu)
// The cleaned dataset (one row per job posting) is averaged here, in the browser.
loadChart("#salary-line-chart", "ai_job_dataset_clean.csv",
  d => ({ years: +d.years_experience, education: d.education_required, salary: +d.salary_usd }),
  rows => {
    const data = d3.rollups(rows, v => ({ avg: d3.mean(v, d => d.salary), postings: v.length }),
        d => d.years, d => d.education)
      .flatMap(([years, byEducation]) => byEducation.map(([education, m]) =>
        ({ years, education, avg: m.avg, postings: m.postings })));
    initSalaryControls();
    drawSalaryLineChart(data);
  });

// 08. Boxplot
loadChart("#boxplot", "category_exposure.csv",
  d => ({ category: d.category, aioe: +d.aioe }),
  drawBoxplot);

// 09. Map: automation vs augmentation by country (with the occupation-group menu)
loadChart("#map", "automation_by_country.csv", parseMapRow,
  rows => { initMapControls(rows); drawMap(rows); });

// Redraw the charts when the window width changes (rotation, split screen, desktop resize).
// Height-only changes are ignored: mobile browsers fire them whenever the address bar
// shows or hides while scrolling, and redrawing then would make the page jump.
let resizeTimer;
let lastWidth = window.innerWidth;
window.addEventListener("resize", () => {
  if (window.innerWidth === lastWidth) return;
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    lastWidth = window.innerWidth;
    hideTooltip();
    Object.values(redrawers).forEach(redraw => redraw());
  }, 200);
});

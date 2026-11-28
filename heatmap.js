// Heatmap explorer: how AI relates to productivity, pay, job change and satisfaction
// Reads data/heatmap_explorer.csv (columns: metric, dimension, industry, group, value, sd, n)

const METRICS = {
  productivity: {
    label: "Productivity change",
    legend: "Average productivity change (%)",
    decimals: 1,
    unit: "%",
    spread: "percentage points"
  },
  salary: {
    label: "Salary change",
    legend: "Average salary change (%)",
    decimals: 1,
    unit: "%",
    spread: "percentage points"
  },
  affected: {
    label: "Jobs modified or replaced",
    legend: "Workers whose job was modified or replaced (%)",
    decimals: 1,
    unit: "%",
    spread: "percentage points"
  },
  satisfaction: {
    label: "Job satisfaction",
    legend: "Average job satisfaction score",
    decimals: 2,
    unit: "",
    spread: "points"
  }
};

const DIMENSIONS = {
  education: { label: "education level", order: ["High School", "Bachelor", "Master", "PhD"] },
  adoption: { label: "AI adoption level", order: ["Low", "Medium", "High"] },
  risk: { label: "automation risk", order: ["Low", "Medium", "High"] }
};

const DEFAULT_READOUT = "Hover over or focus a cell to see its details.";

// Respect people whose device is set to reduce motion
const REDUCE_MOTION =
  window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const speed = ms => (REDUCE_MOTION ? 0 : ms);

d3.csv("data/heatmap_explorer.csv", d3.autoType).then(rows => {
  // ---------- 1. Layout ----------
  const W = 860;
  const H = 600;
  const margin = { top: 112, right: 150, bottom: 112, left: 130 };
  const innerW = W - margin.left - margin.right;
  const innerH = H - margin.top - margin.bottom;
  const COL_BAR_BASE = 64;   // baseline of the bars above the grid
  const COL_BAR_MAX = 42;    // tallest bar above the grid
  const ROW_BAR_MAX = 92;    // longest bar on the right of the grid

  const state = {
    metric: "productivity",
    dimension: "education",
    sortByValue: true,
    showMarks: true
  };

  // ---------- 2. Static drawing layers ----------
  const svg = d3.select("#heatmap").attr("viewBox", `0 0 ${W} ${H}`);

  const gradient = svg.append("defs")
    .append("linearGradient")
      .attr("id", "legend-gradient");

  const colBarsLayer = svg.append("g").attr("transform", `translate(${margin.left},0)`);
  const colLabelsLayer = svg.append("g").attr("transform", `translate(${margin.left},${margin.top})`);
  const rowLabelsLayer = svg.append("g").attr("transform", `translate(${margin.left},${margin.top})`);
  const cellsLayer = svg.append("g").attr("transform", `translate(${margin.left},${margin.top})`);
  const rowBarsLayer = svg.append("g")
    .attr("transform", `translate(${margin.left + innerW + 14},${margin.top})`);

  svg.append("text")
    .attr("class", "caption")
    .attr("x", margin.left - 12)
    .attr("y", COL_BAR_BASE - 6)
    .attr("text-anchor", "end")
    .text("Column average");

  svg.append("text")
    .attr("class", "caption")
    .attr("x", margin.left + innerW + 14)
    .attr("y", margin.top - 14)
    .text("Row average");

  // Legend
  const legendW = 280;
  const legendX = margin.left + (innerW - legendW) / 2;
  const legendY = H - 66;
  const legend = svg.append("g").attr("class", "legend");

  legend.append("rect")
    .attr("class", "legend-bar")
    .attr("x", legendX)
    .attr("y", legendY)
    .attr("width", legendW)
    .attr("height", 12)
    .attr("fill", "url(#legend-gradient)");

  const legendAxis = legend.append("g")
    .attr("class", "axis")
    .attr("transform", `translate(0,${legendY + 12})`);

  const legendTitle = legend.append("text")
    .attr("class", "legend-title")
    .attr("x", legendX + legendW / 2)
    .attr("y", legendY - 8);

  const markKey = svg.append("g")
    .attr("class", "mark-key")
    .attr("transform", `translate(${margin.left},${H - 16})`);

  markKey.append("circle").attr("class", "mark visible").attr("cx", 6).attr("cy", -4).attr("r", 5);
  markKey.append("text")
    .attr("class", "caption")
    .attr("x", 18)
    .attr("y", 0)
    .text("differs from the overall average by more than 2 standard errors (about 1 cell in 20 is marked by chance)");

  // Tooltip (drawn inside the SVG, so it is styled with CSS like everything else)
  const TIP_W = 214;
  const TIP_H = 92;
  const tooltip = svg.append("g").attr("class", "tooltip");
  tooltip.append("rect").attr("width", TIP_W).attr("height", TIP_H).attr("rx", 8);
  const tipLines = [0, 1, 2, 3].map(i =>
    tooltip.append("text")
      .attr("class", i === 0 ? "tip-title" : "tip-line")
      .attr("x", 12)
      .attr("y", 22 + i * 20));

  // ---------- 3. Data for the current choice ----------
  function weightedMean(cells) {
    return d3.sum(cells, d => d.value * d.n) / d3.sum(cells, d => d.n);
  }

  function buildView() {
    const cells = rows
      .filter(r => r.metric === state.metric && r.dimension === state.dimension)
      .map(r => ({ industry: r.industry, group: r.group, value: r.value, sd: r.sd, n: r.n }));

    const overall = weightedMean(cells);
    cells.forEach(c => {
      c.delta = c.value - overall;
      c.flag = Math.abs(c.delta / (c.sd / Math.sqrt(c.n))) > 2;
    });

    const rowMeans = new Map(d3.rollups(cells, weightedMean, d => d.industry));
    const colMeans = new Map(d3.rollups(cells, weightedMean, d => d.group));
    const industries = [...rowMeans.keys()];
    industries.sort(state.sortByValue
      ? (a, b) => d3.descending(rowMeans.get(a), rowMeans.get(b))
      : d3.ascending);

    return {
      cells,
      overall,
      rowMeans,
      colMeans,
      industries,
      groups: DIMENSIONS[state.dimension].order
    };
  }

  let view = buildView();
  let x, y, color;

  // ---------- 4. Drawing (also used for every change of choice) ----------
  function render({ intro = false } = {}) {
    const metric = METRICS[state.metric];
    const fmt = d3.format(`.${metric.decimals}f`);
    view = buildView();

    x = d3.scaleBand().domain(view.groups).range([0, innerW]).padding(0.05);
    y = d3.scaleBand().domain(view.industries).range([0, innerH]).padding(0.05);

    const [minValue, maxValue] = d3.extent(view.cells, d => d.value);
    color = d3.scaleSequential(d3.interpolateViridis).domain([minValue, maxValue]);

    const move = d3.transition().duration(speed(750)).ease(d3.easeCubicInOut);
    const wave = d => speed(
      (view.industries.indexOf(d.industry) + view.groups.indexOf(d.group)) * (intro ? 90 : 25));

    svg.attr("aria-label",
      `Heatmap of ${metric.label.toLowerCase()} by industry and ${DIMENSIONS[state.dimension].label}`);

    // --- cells ---
    const cellSel = cellsLayer.selectAll("g.cell")
      .data(view.cells, d => `${d.industry}|${d.group}`)
      .join(
        enter => {
          const g = enter.append("g")
            .attr("class", "cell")
            .attr("tabindex", 0)
            .attr("transform", d => `translate(${x(d.group)},${y(d.industry)})`);
          g.append("rect")
            .attr("x", x.bandwidth() / 2)
            .attr("y", y.bandwidth() / 2)
            .attr("width", 0)
            .attr("height", 0)
            .attr("fill", "#dddddd");
          g.append("text").attr("class", "cell-label").attr("opacity", 0);
          g.append("circle").attr("class", "mark").attr("r", 5);
          return g;
        },
        update => update,
        exit => exit.transition().duration(speed(250)).attr("opacity", 0).remove()
      );

    cellSel
      .attr("aria-label", d =>
        `${d.industry}, ${d.group}: ${fmt(d.value)}${metric.unit}, ${d.n} workers`)
      .transition("move").delay(wave).duration(speed(700)).ease(d3.easeCubicInOut)
        .attr("transform", d => `translate(${x(d.group)},${y(d.industry)})`);

    cellSel.select("rect")
      .transition("size").delay(wave).duration(speed(700)).ease(d3.easeBackOut.overshoot(1.3))
        .attr("x", 0)
        .attr("y", 0)
        .attr("width", x.bandwidth())
        .attr("height", y.bandwidth());

    cellSel.select("rect")
      .transition("fill").delay(wave).duration(speed(700)).ease(d3.easeCubicOut)
        .attr("fill", d => color(d.value));

    cellSel.select("text")
      .attr("class", d =>
        d3.lab(color(d.value)).l < 55 ? "cell-label light" : "cell-label dark")
      .attr("x", x.bandwidth() / 2)
      .attr("y", y.bandwidth() / 2)
      .transition("count").delay(d => wave(d) + speed(200)).duration(speed(700))
        .attr("opacity", 1)
        .textTween(function (d) {
          const from = parseFloat(this.textContent) || 0;
          const count = d3.interpolateNumber(from, d.value);
          return t => fmt(count(t));
        });

    cellSel.select("circle")
      .attr("cx", x.bandwidth() - 11)
      .attr("cy", 11)
      .classed("visible", d => state.showMarks && d.flag);

    cellSel
      .on("mouseenter focus", (event, d) => focusCell(d))
      .on("mouseleave blur", clearFocus);

    // --- row and column labels ---
    rowLabelsLayer.selectAll("text.row-label")
      .data(view.industries, d => d)
      .join(
        enter => enter.append("text")
          .attr("class", "row-label")
          .attr("x", -12)
          .attr("y", d => y(d) + y.bandwidth() / 2)
          .attr("opacity", 0)
          .text(d => d),
        update => update,
        exit => exit.remove())
      .transition(move)
        .attr("y", d => y(d) + y.bandwidth() / 2)
        .attr("opacity", 1);

    colLabelsLayer.selectAll("text.col-label")
      .data(view.groups, d => d)
      .join(
        enter => enter.append("text")
          .attr("class", "col-label")
          .attr("x", d => x(d) + x.bandwidth() / 2)
          .attr("y", -12)
          .attr("opacity", 0)
          .text(d => d),
        update => update,
        exit => exit.remove())
      .transition(move)
        .attr("x", d => x(d) + x.bandwidth() / 2)
        .attr("opacity", 1);

    // --- marginal bars: column averages (top) and row averages (right) ---
    const colScale = d3.scaleLinear()
      .domain([0, d3.max([...view.colMeans.values()])])
      .range([0, COL_BAR_MAX]);
    const rowScale = d3.scaleLinear()
      .domain([0, d3.max([...view.rowMeans.values()])])
      .range([0, ROW_BAR_MAX]);

    const colData = view.groups.map(g => ({ group: g, value: view.colMeans.get(g) }));
    colBarsLayer.selectAll("g.col-bar")
      .data(colData, d => d.group)
      .join(
        enter => {
          const g = enter.append("g").attr("class", "col-bar");
          g.append("rect")
            .attr("x", d => x(d.group))
            .attr("width", x.bandwidth())
            .attr("y", COL_BAR_BASE)
            .attr("height", 0);
          g.append("text")
            .attr("class", "bar-value")
            .attr("text-anchor", "middle")
            .attr("x", d => x(d.group) + x.bandwidth() / 2)
            .attr("y", COL_BAR_BASE - 4)
            .attr("opacity", 0);
          return g;
        },
        update => update,
        exit => exit.remove())
      .each(function (d) {
        d3.select(this).select("rect").transition(move)
          .attr("x", x(d.group))
          .attr("width", x.bandwidth())
          .attr("y", COL_BAR_BASE - colScale(d.value))
          .attr("height", colScale(d.value));
        d3.select(this).select("text").transition(move)
          .attr("x", x(d.group) + x.bandwidth() / 2)
          .attr("y", COL_BAR_BASE - colScale(d.value) - 5)
          .attr("opacity", 1)
          .textTween(function () {
            const from = parseFloat(this.textContent) || 0;
            const count = d3.interpolateNumber(from, d.value);
            return t => fmt(count(t));
          });
      });

    const rowData = view.industries.map(i => ({ industry: i, value: view.rowMeans.get(i) }));
    rowBarsLayer.selectAll("g.row-bar")
      .data(rowData, d => d.industry)
      .join(
        enter => {
          const g = enter.append("g").attr("class", "row-bar");
          g.append("rect")
            .attr("x", 0)
            .attr("y", d => y(d.industry) + y.bandwidth() * 0.25)
            .attr("height", y.bandwidth() * 0.5)
            .attr("width", 0);
          g.append("text")
            .attr("class", "bar-value")
            .attr("x", 6)
            .attr("y", d => y(d.industry) + y.bandwidth() / 2)
            .attr("opacity", 0);
          return g;
        },
        update => update,
        exit => exit.remove())
      .each(function (d) {
        d3.select(this).select("rect").transition(move)
          .attr("y", y(d.industry) + y.bandwidth() * 0.25)
          .attr("height", y.bandwidth() * 0.5)
          .attr("width", rowScale(d.value));
        d3.select(this).select("text").transition(move)
          .attr("x", rowScale(d.value) + 6)
          .attr("y", y(d.industry) + y.bandwidth() / 2)
          .attr("opacity", 1)
          .textTween(function () {
            const from = parseFloat(this.textContent) || 0;
            const count = d3.interpolateNumber(from, d.value);
            return t => fmt(count(t));
          });
      });

    // --- legend ---
    gradient.selectAll("stop")
      .data(d3.range(0, 1.01, 0.1))
      .join("stop")
        .attr("offset", t => `${t * 100}%`)
        .transition(move)
        .attr("stop-color", t => color(minValue + t * (maxValue - minValue)));

    const legendScale = d3.scaleLinear()
      .domain([minValue, maxValue])
      .range([legendX, legendX + legendW]);
    legendAxis.transition(move).call(d3.axisBottom(legendScale).ticks(5).tickSize(4));
    legendTitle.text(metric.legend);

    markKey.classed("visible", state.showMarks);

    // --- text summary under the chart ---
    const hi = d3.greatest(view.cells, d => d.value);
    const lo = d3.least(view.cells, d => d.value);
    const flagged = view.cells.filter(d => d.flag).length;
    const expected = (view.cells.length * 0.0455).toFixed(1);
    d3.select("#insight").text(
      `Highest: ${hi.industry}, ${hi.group} (${fmt(hi.value)}${metric.unit}, ${hi.n} workers). ` +
      `Lowest: ${lo.industry}, ${lo.group} (${fmt(lo.value)}${metric.unit}, ${lo.n} workers). ` +
      `The gap between them is ${fmt(hi.value - lo.value)} ${metric.spread}; ` +
      `the average for all workers is ${fmt(view.overall)}${metric.unit}. ` +
      `${flagged} of ${view.cells.length} cells differ from that average by more than 2 standard errors; ` +
      `about ${expected} would be expected by chance alone.`);

    if (intro) {
      // soft entrance of the supporting elements
      [legend, colBarsLayer, rowBarsLayer].forEach(layer => {
        layer.interrupt().attr("opacity", 0)
          .transition().delay(speed(300)).duration(speed(600)).attr("opacity", 1);
      });
    }
  }

  // ---------- 5. Hover, keyboard focus and tooltip ----------
  const readout = d3.select("#readout");

  function focusCell(d) {
    const metric = METRICS[state.metric];
    const fmt = d3.format(`.${metric.decimals}f`);
    const sameRowOrColumn = c => c.industry === d.industry || c.group === d.group;

    cellsLayer.selectAll("g.cell")
      .classed("dimmed", c => !sameRowOrColumn(c))
      .classed("active", c => c === d);
    rowBarsLayer.selectAll("g.row-bar").classed("dimmed", r => r.industry !== d.industry);
    colBarsLayer.selectAll("g.col-bar").classed("dimmed", c => c.group !== d.group);
    rowLabelsLayer.selectAll("text").classed("axis-active", t => t === d.industry);
    colLabelsLayer.selectAll("text").classed("axis-active", t => t === d.group);

    readout.text(
      `${d.industry}, ${d.group}: ${metric.label.toLowerCase()} ${fmt(d.value)}${metric.unit} ` +
      `(${d.n} workers)`);

    // tooltip text
    const sign = d.delta >= 0 ? "+" : "\u2212";
    tipLines[0].text(`${d.industry} \u00b7 ${d.group}`);
    tipLines[1].text(`${metric.label}: ${fmt(d.value)}${metric.unit}`);
    tipLines[2].text(`${d.n} workers`);
    tipLines[3].text(
      `${sign}${fmt(Math.abs(d.delta))} vs all workers${d.flag && state.showMarks ? "  \u25CF stands out" : ""}`);

    // tooltip position: above the cell, or below it near the top edge
    const cx = margin.left + x(d.group) + x.bandwidth() / 2;
    const top = margin.top + y(d.industry);
    const tx = Math.max(6, Math.min(W - TIP_W - 6, cx - TIP_W / 2));
    let ty = top - TIP_H - 6;
    if (ty < 6) ty = top + y.bandwidth() + 6;
    tooltip.attr("transform", `translate(${tx},${ty})`).classed("visible", true);
  }

  function clearFocus() {
    cellsLayer.selectAll("g.cell").classed("dimmed", false).classed("active", false);
    rowBarsLayer.selectAll("g.row-bar").classed("dimmed", false);
    colBarsLayer.selectAll("g.col-bar").classed("dimmed", false);
    rowLabelsLayer.selectAll("text").classed("axis-active", false);
    colLabelsLayer.selectAll("text").classed("axis-active", false);
    tooltip.classed("visible", false);
    readout.text(DEFAULT_READOUT);
  }

  // ---------- 6. Controls ----------
  function wireSegmented(attribute, key) {
    const buttons = d3.selectAll(`button[${attribute}]`);
    buttons.on("click", function () {
      state[key] = this.getAttribute(attribute);
      buttons.attr("aria-pressed", function () {
        return String(this.getAttribute(attribute) === state[key]);
      });
      clearFocus();
      render();
    });
  }
  wireSegmented("data-metric", "metric");
  wireSegmented("data-dimension", "dimension");

  d3.select("#sort-toggle").on("click", function () {
    state.sortByValue = !state.sortByValue;
    d3.select(this).text(state.sortByValue ? "Rows: by value" : "Rows: A\u2013Z");
    clearFocus();
    render();
  });

  d3.select("#toggle-marks").on("change", function () {
    state.showMarks = this.checked;
    cellsLayer.selectAll("g.cell circle")
      .classed("visible", d => state.showMarks && d.flag);
    markKey.classed("visible", state.showMarks);
  });

  d3.select("#replay").on("click", () => {
    clearFocus();
    [cellsLayer, rowLabelsLayer, colLabelsLayer, colBarsLayer, rowBarsLayer]
      .forEach(layer => layer.selectAll("*").interrupt().remove());
    render({ intro: true });
  });

  clearFocus();
  render({ intro: true });
});

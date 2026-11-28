// D3 visualisations for "Can AI replace artists?"
// The CSV files are loaded from the ./data folder (created by CVSgenerator.py).

const palette = {
  navy: "#173f5f",
  blue: "#2f6b9a",
  lightBlue: "#8db5d0",
  teal: "#4f8a8b",
  gold: "#bd9147",
  slate: "#8297a8",
  pale: "#eaf0f5",
  ink: "#243447"
};

const LEVELS = ["Low", "Medium", "High"];
const levelColors = { Low: palette.lightBlue, Medium: palette.blue, High: palette.navy };
const STATUSES = ["Unchanged", "Modified", "Replaced"];
const statusColors = { Unchanged: "#9bbbd0", Modified: palette.teal, Replaced: palette.gold };

const formatPct = d3.format(".1f");
const tooltip = d3.select("body").append("div")
  .attr("class", "tooltip")
  .style("opacity", 0);

function showTooltip(event, html) {
  tooltip.html(html)
    .style("left", (event.pageX + 12) + "px")
    .style("top", (event.pageY - 28) + "px")
    .style("opacity", 1);
}
function hideTooltip() { tooltip.style("opacity", 0); }

function chartWidth(node, fallback = 900) {
  return Math.max(320, Math.min(node.clientWidth || fallback, 1000));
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
function drawBarChart(data) {
  const node = document.querySelector("#bar-chart");
  const margin = { top: 12, right: 24, bottom: 85, left: 55 };
  const width = chartWidth(node), height = 420;
  const innerW = width - margin.left - margin.right;
  const innerH = height - margin.top - margin.bottom;
  const g = makeSvg("#bar-chart", width, height, margin);
  data = [...data].sort((a, b) => b.loss - a.loss);
  const x = d3.scaleBand().domain(data.map(d => d.industry)).range([0, innerW]).padding(.2);
  const y = d3.scaleLinear().domain([0, d3.max(data, d => d.loss)]).nice().range([innerH, 0]);

  g.append("g").attr("class", "grid")
    .call(d3.axisLeft(y).ticks(5).tickSize(-innerW).tickFormat(""));
  g.selectAll("rect.bar").data(data).join("rect")
    .attr("class", "bar").attr("x", d => x(d.industry))
    .attr("y", d => y(d.loss)).attr("width", x.bandwidth())
    .attr("height", d => innerH - y(d.loss)).attr("rx", 4)
    .attr("fill", palette.navy)
    .on("mousemove", (event, d) => showTooltip(event, `<strong>${d.industry}</strong><br>Mean job loss: ${formatPct(d.loss)}%`))
    .on("mouseleave", hideTooltip);
  g.append("g").attr("class", "axis").attr("transform", `translate(0,${innerH})`)
    .call(d3.axisBottom(x).tickSize(0))
    .selectAll("text").attr("transform", "rotate(-35)").style("text-anchor", "end").attr("dx", "-.6em").attr("dy", ".2em");
  g.append("g").attr("class", "axis").call(d3.axisLeft(y).ticks(5).tickFormat(d => d + "%"));
}

// 02. Grouped bar chart: salary change by industry, grouped by AI adoption level.
function drawGroupedChart(data) {
  const node = document.querySelector("#grouped-chart");
  const margin = { top: 15, right: 22, bottom: 85, left: 55 };
  const width = chartWidth(node), height = 410;
  const innerW = width - margin.left - margin.right, innerH = height - margin.top - margin.bottom;
  const g = makeSvg("#grouped-chart", width, height, margin);
  const colors = LEVELS.map(l => levelColors[l]);
  const x0 = d3.scaleBand().domain(data.map(d => d.industry)).range([0, innerW]).padding(.22);
  const x1 = d3.scaleBand().domain(LEVELS).range([0, x0.bandwidth()]).padding(.08);
  const maxVal = d3.max(data, d => d3.max(LEVELS, k => d[k]));
  const y = d3.scaleLinear().domain([0, maxVal]).nice().range([innerH, 0]);
  g.append("g").attr("class", "grid").call(d3.axisLeft(y).ticks(6).tickSize(-innerW).tickFormat(""));
  const industry = g.selectAll(".industry-group").data(data).join("g")
    .attr("class", "industry-group").attr("transform", d => `translate(${x0(d.industry)},0)`);
  industry.selectAll("rect").data(d => LEVELS.map(key => ({ key, value: d[key], industry: d.industry })))
    .join("rect").attr("x", d => x1(d.key)).attr("y", d => y(d.value))
    .attr("width", x1.bandwidth()).attr("height", d => innerH - y(d.value))
    .attr("rx", 2).attr("fill", d => levelColors[d.key])
    .on("mousemove", (event, d) => showTooltip(event, `<strong>${d.industry}</strong><br>${d.key} AI adoption<br>Salary change: +${formatPct(d.value)}%`))
    .on("mouseleave", hideTooltip);
  g.append("g").attr("class", "axis").attr("transform", `translate(0,${innerH})`)
    .call(d3.axisBottom(x0).tickSize(0))
    .selectAll("text").attr("transform", "rotate(-30)").style("text-anchor", "end").attr("dx", "-.6em").attr("dy", ".2em");
  g.append("g").attr("class", "axis").call(d3.axisLeft(y).ticks(6).tickFormat(d => d + "%"));
  addLegend("#grouped-chart", LEVELS.map((l, i) => [`${l} AI adoption`, colors[i]]));
}

// 03. Heatmap: average productivity change by industry and country.
// Inferno colour scale, tightly packed cells with a white outline, values in the tooltip.
function drawHeatmap(data) {
  const node = document.querySelector("#heatmap");
  const industries = [...new Set(data.map(d => d.Industry))];
  const countries = [...new Set(data.map(d => d.Country))];
  const rowH = 28;
  const margin = { top: 10, right: 10, bottom: 125, left: 115 };
  const width = chartWidth(node);
  const innerW = width - margin.left - margin.right, innerH = industries.length * rowH;
  const height = margin.top + innerH + margin.bottom;
  const g = makeSvg("#heatmap", width, height, margin);
  const x = d3.scaleBand().domain(countries).range([0, innerW]).padding(.01);
  const y = d3.scaleBand().domain(industries).range([0, innerH]).padding(.01);
  const [vMin, vMax] = d3.extent(data, d => d.Value);
  const color = d3.scaleSequential().interpolator(d3.interpolateBlues).domain([vMin, vMax]);

  g.selectAll("rect").data(data).join("rect")
    .attr("x", d => x(d.Country)).attr("y", d => y(d.Industry))
    .attr("width", x.bandwidth()).attr("height", y.bandwidth()).attr("rx", 5)
    .attr("fill", d => color(d.Value))
    .attr("stroke", "#fff")
    .on("mousemove", (event, d) => showTooltip(event, `<strong>${d.Industry}</strong><br>${d.Country}<br>Productivity change: ${formatPct(d.Value)}%`))
    .on("mouseleave", hideTooltip);

  g.append("g").attr("class", "axis").attr("transform", `translate(0,${innerH})`)
    .call(d3.axisBottom(x).tickSize(0).tickPadding(8)).select(".domain").remove();
  g.select(".axis").selectAll("text")
    .attr("transform", "rotate(-35)").style("text-anchor", "end").attr("dx", "-.5em").attr("dy", ".1em");
  g.append("g").attr("class", "axis")
    .call(d3.axisLeft(y).tickSize(0).tickPadding(8)).select(".domain").remove();
  g.selectAll(".axis text").style("font-size", "12px");

  // Colour legend sampled from the same Inferno scale.
  const defs = g.append("defs");
  const gradient = defs.append("linearGradient").attr("id", "heat-gradient");
  d3.range(0, 101, 5).forEach(p => gradient.append("stop").attr("offset", `${p}%`)
    .attr("stop-color", color(vMin + (vMax - vMin) * p / 100)));
  const legend = g.append("g").attr("transform", `translate(${Math.max(0, innerW - 200)},${innerH + 88})`);
  legend.append("rect").attr("width", 200).attr("height", 10).attr("rx", 5).attr("fill", "url(#heat-gradient)");
  legend.append("text").attr("y", 26).attr("fill", "#65778a").style("font-size", "10px").text(`${formatPct(vMin)}%`);
  legend.append("text").attr("x", 200).attr("y", 26).attr("text-anchor", "end").attr("fill", "#65778a").style("font-size", "10px").text(`${formatPct(vMax)}%`);
}

// 04. 100% stacked bar chart: distribution of AI tools within each industry.
const TOOL_COLORS = [palette.navy, palette.blue, palette.teal, palette.lightBlue, palette.gold, palette.slate];

function drawStackedChart(rows) {
  const node = document.querySelector("#stacked-chart");
  const margin = { top: 12, right: 25, bottom: 95, left: 55 };
  const width = chartWidth(node), height = 440;
  const innerW = width - margin.left - margin.right, innerH = height - margin.top - margin.bottom;
  const g = makeSvg("#stacked-chart", width, height, margin);
  const keys = [...new Set(rows.map(d => d.ai_tool))];
  const industries = [...new Set(rows.map(d => d.industry))].sort();
  // Long format (industry, tool, perc) -> one row per industry, rescaled so each bar is exactly 100%.
  const data = industries.map(industry => {
    const items = rows.filter(r => r.industry === industry);
    const total = d3.sum(items, r => r.perc);
    const row = { Industry: industry };
    items.forEach(r => { row[r.ai_tool] = r.perc / total * 100; });
    return row;
  });
  const x = d3.scaleBand().domain(industries).range([0, innerW]).padding(.2);
  const y = d3.scaleLinear().domain([0, 100]).range([innerH, 0]);
  g.append("g").attr("class", "grid").call(d3.axisLeft(y).ticks(5).tickSize(-innerW).tickFormat(""));
  const series = d3.stack().keys(keys)(data);
  g.selectAll(".series").data(series).join("g").attr("class", "series")
    .attr("fill", (d, i) => TOOL_COLORS[i % TOOL_COLORS.length])
    .selectAll("rect").data(d => d.map(v => ({ ...v, key: d.key, industry: v.data.Industry })))
    .join("rect").attr("x", d => x(d.industry)).attr("y", d => y(d[1]))
    .attr("height", d => y(d[0]) - y(d[1])).attr("width", x.bandwidth())
    .attr("stroke", "#fff").attr("stroke-width", 1)
    .on("mousemove", (event, d) => showTooltip(event, `<strong>${d.industry}</strong><br>${d.key}: ${formatPct(d[1] - d[0])}%`))
    .on("mouseleave", hideTooltip);
  g.append("g").attr("class", "axis").attr("transform", `translate(0,${innerH})`)
    .call(d3.axisBottom(x).tickSize(0))
    .selectAll("text").attr("transform", "rotate(-35)").style("text-anchor", "end").attr("dx", "-.6em").attr("dy", ".2em");
  g.append("g").attr("class", "axis").call(d3.axisLeft(y).ticks(5).tickFormat(d => d + "%"));
  addLegend("#stacked-chart", keys.map((k, i) => [k, TOOL_COLORS[i % TOOL_COLORS.length]]));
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
  const margin = { top: 10, right: 20, bottom: 14, left: 20 };
  const cols = 10, rows = 10, gap = 4;
  const cell = Math.min(30, (width - margin.left - margin.right - gap * (cols - 1)) / cols);
  const gridH = rows * (cell + gap) - gap;
  const height = margin.top + gridH + 34 + margin.bottom;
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
  g.selectAll("use.icon").data(icons).join("use")
    .attr("class", "icon")
    .attr("href", d => `#waffle-icon-${d.category}`)
    .attr("x", d => startX + (d.index % cols) * (cell + gap))
    // flip = TRUE: fill from the bottom row upwards
    .attr("y", d => (rows - 1 - Math.floor(d.index / cols)) * (cell + gap))
    .attr("width", cell).attr("height", cell)
    .attr("fill", d => statusColors[d.category])
    .style("color", d => statusColors[d.category])
    .on("mousemove", (event, d) => showTooltip(event, `<strong>${row.Level} AI adoption</strong><br>${d.category}<br>${formatPct(row[d.category])}% of workers`))
    .on("mouseleave", hideTooltip);

  g.append("text").attr("x", startX).attr("y", gridH + 26).attr("fill", palette.ink)
    .style("font-family", "Space Grotesk, sans-serif").style("font-weight", 600).style("font-size", "14px")
    .text(`${row.Level} AI adoption · ${row.Number_of_Employees} employees in dataset · 1 icon = 1% of workers`);
  addIconLegend("#waffle-chart", STATUSES.map(k => [`${k}: ${formatPct(row[k])}%`, k]));
}

// Each chart loads its own CSV, so a missing file only affects that chart.
function showLoadError(selector, file, error) {
  console.error(`Could not draw the chart from data/${file}:`, error);
  const message = location.protocol === "file:"
    ? "This chart cannot load when index.html is opened by double-click. Start a local server (python3 -m http.server) and open http://localhost:8000."
    : `Could not load data/${file}. Check that the file is inside the data folder and that its name is spelled exactly like this.`;
  d3.select(selector).html("").append("p").attr("class", "no-data").text(message);
}

function loadChart(selector, file, parse, draw) {
  return d3.csv(`data/${file}`, parse)
    .then(draw)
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
loadChart("#stacked-chart", "potential.csv",
  d => ({ industry: d.industry, ai_tool: d.ai_tool, perc: +d.perc }),
  drawStackedChart);

// 05. Waffle chart (with the adoption-level menu)
loadChart("#waffle-chart", "job_status_by_adoption.csv",
  d => ({
    Level: d.AI_Adoption_Level, Unchanged: +d.Unchanged, Modified: +d.Modified,
    Replaced: +d.Replaced, Number_of_Employees: +d.Number_of_Employees
  }),
  status => {
    const glassSwitch = document.querySelector("#adoption-switch");
    const options = glassSwitch.querySelectorAll(".glass-option");

    function updateAdoptionLevel(level) {
      const index = LEVELS.indexOf(level);
      glassSwitch.dataset.active = index;
      options.forEach(button => {
        const selected = button.dataset.level === level;
        button.classList.toggle("active", selected);
        button.setAttribute("aria-pressed", String(selected));
      });
      drawWaffle(status, level);
    }

    options.forEach(button => {
      button.addEventListener("click", () => updateAdoptionLevel(button.dataset.level));
    });
    updateAdoptionLevel("High");
  });

// Redraw charts when the viewport changes.
let resizeTimer;
window.addEventListener("resize", () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    // Reloading recalculates SVG dimensions consistently.
    location.reload();
  }, 250);
});

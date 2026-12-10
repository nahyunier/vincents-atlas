/* Vincent’s Atlas
   Data: data/paintings.json (paintings, places, museums, periods)
   Map:  D3 + TopoJSON (Natural Earth land, via world-atlas)            */

(async function () {
  "use strict";

  /* ---------- helpers ---------- */
  const $ = (sel) => document.querySelector(sel);
  const commons = (file, width) =>
    "https://commons.wikimedia.org/wiki/Special:FilePath/" + encodeURIComponent(file) + (width ? "?width=" + width : "");
  const commonsPage = (file) => "https://commons.wikimedia.org/wiki/File:" + encodeURIComponent(file);
  const fmt = new Intl.NumberFormat("en-US");

  function km(a, b) {
    const R = 6371, rad = Math.PI / 180;
    const dLat = (b.lat - a.lat) * rad, dLon = (b.lon - a.lon) * rad;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
    return Math.round(2 * R * Math.asin(Math.sqrt(h)));
  }
  const plural = (n, word) => n + " " + word + (n === 1 ? "" : "s");

  /* ---------- data ---------- */
  let data, topo;
  try {
    [data, topo] = await Promise.all([d3.json("data/paintings.json"), d3.json("data/land-50m.json")]);
  } catch (err) {
    document.querySelector(".map-wrap").innerHTML =
      '<p style="padding:32px">The map data could not be loaded. If you opened index.html directly from your computer, ' +
      'run it through a local server (for example VS Code “Live Server”) or open the deployed Vercel link.</p>';
    console.error(err);
    return;
  }
  const { places, museums, periods } = data;
  const paintings = data.paintings.map((p) => ({
    ...p,
    from: places[p.place],
    to: museums[p.museum],
    distance: km(places[p.place], museums[p.museum]),
  }));
  const periodOf = Object.fromEntries(periods.map((p) => [p.id, p]));

  // if a picture cannot load, say so instead of showing a broken image
  ["#img-then", "#img-now"].forEach((sel) => {
    const img = document.querySelector(sel);
    img.addEventListener("error", () => { if (img.getAttribute("src")) img.classList.add("is-broken"); });
    img.addEventListener("load", () => img.classList.remove("is-broken"));
  });
  const land = topojson.feature(topo, topo.objects.land);

  /* ---------- localStorage: remember what the visitor has seen ----------
     vincentsAtlas.seen   → JSON list of painting ids opened in the detail view
     vincentsAtlas.period → last period filter
     vincentsAtlas.view   → last map view (all / europe / america)
     Every call is wrapped in try/catch: storage can be blocked (private mode). */
  const KEY_SEEN = "vincentsAtlas.seen";
  const KEY_PERIOD = "vincentsAtlas.period";
  const KEY_VIEW = "vincentsAtlas.view";
  const store = {
    get(key) { try { return localStorage.getItem(key); } catch (e) { return null; } },
    set(key, value) { try { localStorage.setItem(key, value); } catch (e) { /* storage unavailable */ } },
    remove(key) { try { localStorage.removeItem(key); } catch (e) { /* storage unavailable */ } },
  };
  function loadSeen() {
    try { return new Set(JSON.parse(store.get(KEY_SEEN)) || []); } catch (e) { return new Set(); }
  }
  const seen = loadSeen();
  function markSeen(id) {
    if (seen.has(id)) return;
    seen.add(id);
    store.set(KEY_SEEN, JSON.stringify([...seen]));
  }
  function resetSeen() {
    seen.clear();
    store.remove(KEY_SEEN);
    render();
  }

  /* ---------- state ---------- */
  const savedPeriod = store.get(KEY_PERIOD);
  const state = { period: periodOf[savedPeriod] ? savedPeriod : null, museum: null, selected: null, hover: null };
  const visible = () =>
    paintings.filter((p) => (!state.period || p.period === state.period) && (!state.museum || p.museum === state.museum));

  /* ---------- map setup ---------- */
  const svg = d3.select("#map");
  const wrap = document.querySelector(".map-wrap");
  const tooltip = $("#tooltip");

  const gBase = svg.append("g");
  const ocean = gBase.append("rect").attr("class", "ocean");
  const gZoom = gBase.append("g");
  const landPath = gZoom.append("path").datum(land).attr("class", "land");
  const gRoutes = svg.append("g");
  const gHits = svg.append("g");
  const gInset = svg.append("g");
  const gMarkers = svg.append("g");
  const gLabels = svg.append("g");

  const projection = d3.geoNaturalEarth1().rotate([40, 0]);
  const path = d3.geoPath(projection);
  const insetProjection = d3.geoMercator();
  const insetPath = d3.geoPath(insetProjection);

  let W = 0, H = 0, T = d3.zoomIdentity, inset = null;
  const EXTENT = {
    all: [[-123, 26], [40, 60]],
    europe: [[-5, 42.5], [13, 54]],
    america: [[-122, 31], [-69, 46]],
  };

  const zoom = d3.zoom()
    .scaleExtent([1, 16])
    .on("zoom", (e) => { T = e.transform; gZoom.attr("transform", T); drawOverlay(); });
  svg.call(zoom).on("dblclick.zoom", null);
  svg.on("click", (e) => { if (e.target === ocean.node() || e.target === landPath.node()) clearSelection(); });

  function layout() {
    W = wrap.clientWidth; H = wrap.clientHeight;
    svg.attr("viewBox", [0, 0, W, H]);
    ocean.attr("width", W).attr("height", H);
    const pad = Math.min(W, H) * 0.06;
    projection.fitExtent([[pad, pad * 1.2], [W - pad, H - pad]], bboxFeature(EXTENT.all));
    landPath.attr("d", path);

    // Tokyo inset in the bottom-right corner
    const iw = Math.max(130, Math.min(190, W * 0.16)), ih = iw * 0.82;
    inset = { x: W - iw - 20, y: H - ih - 44, w: iw, h: ih };
    insetProjection.fitExtent([[inset.x + 8, inset.y + 22], [inset.x + iw - 8, inset.y + ih - 8]], bboxFeature([[129.5, 31], [142.5, 41.5]]))
      .clipExtent([[inset.x, inset.y], [inset.x + iw, inset.y + ih]]);
    gInset.selectAll("*").remove();
    gInset.append("rect").attr("class", "inset-box").attr("x", inset.x).attr("y", inset.y).attr("width", iw).attr("height", ih);
    gInset.append("path").datum(land).attr("class", "land").attr("d", insetPath);
    gInset.append("text").attr("class", "inset-title").attr("x", inset.x + 8).attr("y", inset.y + 15).text("Japan · inset");

    svg.call(zoom.transform, d3.zoomIdentity);
    document.querySelectorAll("[data-view]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.view === "all")));
    drawOverlay();
    // bring back the map view saved in localStorage
    const savedView = store.get(KEY_VIEW);
    if (savedView && savedView !== "all") zoomToExtent(savedView, false);
  }

  function bboxFeature([[x0, y0], [x1, y1]]) {
    return { type: "Feature", geometry: { type: "MultiPoint", coordinates: [[x0, y0], [x1, y0], [x0, y1], [x1, y1], [(x0 + x1) / 2, y1]] } };
  }

  // screen position of a place or museum (Tokyo lives in the inset)
  function pos(loc) {
    if (loc.inset) return insetProjection([loc.lon, loc.lat]);
    return T.apply(projection([loc.lon, loc.lat]));
  }

  // curved journey line from A to B; k spreads lines that share both ends
  function curve(a, b, k) {
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const len = Math.hypot(dx, dy) || 1;
    let nx = -dy / len, ny = dx / len;
    if (ny > 0) { nx = -nx; ny = -ny; }          // always bow upwards, like a thrown line
    const bend = Math.max(len * 0.2, 26) + k * 9;
    const cx = (a[0] + b[0]) / 2 + nx * bend, cy = (a[1] + b[1]) / 2 + ny * bend;
    return `M${a[0]},${a[1]} Q${cx},${cy} ${b[0]},${b[1]}`;
  }

  // index of each painting among those sharing the same origin and museum
  const pairIndex = new Map();
  {
    const seen = {};
    paintings.forEach((p) => {
      const key = p.place + ">" + p.museum;
      seen[key] = (seen[key] || 0);
      pairIndex.set(p.id, seen[key]++);
    });
  }

  /* ---------- overlay: routes, markers, labels ---------- */
  function drawOverlay() {
    if (!W) return;
    const vis = new Set(visible().map((p) => p.id));

    const routes = gRoutes.selectAll("path.route").data(paintings, (d) => d.id)
      .join("path").attr("class", "route")
      .attr("d", (d) => curve(pos(d.from), pos(d.to), pairIndex.get(d.id)));
    routes
      .classed("is-dim", (d) => !vis.has(d.id))
      .classed("is-seen", (d) => seen.has(d.id))
      .classed("is-hover", (d) => d.id === state.hover && d.id !== state.selected)
      .classed("is-selected", (d) => d.id === state.selected);
    routes.filter((d) => d.id === state.selected).raise();

    gHits.selectAll("path.route-hit").data(paintings.filter((p) => vis.has(p.id)), (d) => d.id)
      .join("path").attr("class", "route-hit")
      .attr("d", (d) => curve(pos(d.from), pos(d.to), pairIndex.get(d.id)))
      .on("mouseenter", (e, d) => { setHover(d.id); showTip(e, `<strong>${d.title}</strong>${d.from.name} → ${d.to.city} · ${fmt.format(d.distance)} km`); })
      .on("mousemove", moveTip)
      .on("mouseleave", () => { setHover(null); hideTip(); })
      .on("click", (e, d) => { e.stopPropagation(); openDetail(d.id); });

    // origins
    const originData = Object.entries(places).map(([id, pl]) => {
      const list = paintings.filter((p) => p.place === id);
      return { id, ...pl, list, live: list.some((p) => vis.has(p.id)) };
    });
    gMarkers.selectAll("circle.origin").data(originData, (d) => d.id)
      .join("circle").attr("class", "origin")
      .attr("cx", (d) => pos(d)[0]).attr("cy", (d) => pos(d)[1])
      .attr("r", (d) => 4 + Math.sqrt(d.list.length) * 2.2)
      .classed("marker-dim", (d) => !d.live)
      .on("mouseenter", (e, d) => {
        const m = new Set(d.list.map((p) => p.museum)), c = new Set(d.list.map((p) => p.to.country));
        showTip(e, `<strong>${d.name}</strong>${plural(d.list.length, "painting")} on this map → now in ${plural(m.size, "museum")}, ${plural(c.size, "country").replace("countrys", "countries")}`);
      })
      .on("mousemove", moveTip).on("mouseleave", hideTip)
      .on("click", (e, d) => {
        e.stopPropagation();
        const per = d.list[0] && d.list[0].period;
        setPeriod(state.period === per ? null : per);
      });

    // museums (diamonds)
    const museumData = Object.entries(museums).map(([id, m]) => {
      const list = paintings.filter((p) => p.museum === id);
      return { id, ...m, list, live: list.some((p) => vis.has(p.id)) };
    });
    gMarkers.selectAll("rect.museum").data(museumData, (d) => d.id)
      .join("rect").attr("class", "museum")
      .attr("width", 8).attr("height", 8)
      .attr("transform", (d) => { const [x, y] = pos(d); return `translate(${x},${y}) rotate(45) translate(-4,-4)`; })
      .classed("marker-dim", (d) => !d.live)
      .classed("is-active", (d) => d.id === state.museum)
      .on("mouseenter", (e, d) => showTip(e, `<strong>${d.name}</strong>${d.city}, ${d.country}<br>${d.list.map((p) => p.title).join(" · ")}`))
      .on("mousemove", moveTip).on("mouseleave", hideTip)
      .on("click", (e, d) => { e.stopPropagation(); setMuseum(state.museum === d.id ? null : d.id); });
    gMarkers.selectAll("circle.origin").raise();

    // labels: placed in order of importance, skipped when they would overlap
    const candidates = [];
    originData.forEach((d) => {
      const [x, y] = pos(d);
      const left = d.id === "antwerp" || d.id === "arles" || d.id === "paris";
      candidates.push({ key: "o-" + d.id, x: x + (left ? -12 : 12), y: y + 6, anchor: left ? "end" : "start",
        text: d.name.replace(" (Montmartre)", ""), cls: "label label--origin", dim: !d.live, size: 17,
        priority: 1000 + d.list.length + (d.live ? 500 : 0) });
    });
    for (const [city, ms] of d3.group(museumData, (d) => d.city)) {
      const [x, y] = pos(ms[0]);
      const n = d3.sum(ms, (d) => d.list.length);
      const live = ms.some((d) => d.live);
      candidates.push({ key: "m-" + city, x: x + 8, y: y - 6, anchor: "start",
        text: `${city}${n > 1 ? " (" + n + ")" : ""}`, cls: "label label--muted", dim: !live, size: 12,
        priority: n + (live ? 500 : 0) });
    }
    const placed = [];
    const labelData = candidates.sort((a, b) => b.priority - a.priority).filter((c) => {
      const w = c.text.length * c.size * 0.55, h = c.size;
      const x0 = c.anchor === "end" ? c.x - w : c.x;
      const box = [x0 - 2, c.y - h, x0 + w + 2, c.y + 3];
      if (box[2] < 0 || box[0] > W || box[3] < 0 || box[1] > H) return false;
      if (placed.some((p) => box[0] < p[2] && box[2] > p[0] && box[1] < p[3] && box[3] > p[1])) return false;
      placed.push(box);
      return true;
    });
    gLabels.selectAll("text").data(labelData, (d) => d.key)
      .join("text")
      .attr("class", (d) => d.cls)
      .attr("x", (d) => d.x).attr("y", (d) => d.y)
      .attr("text-anchor", (d) => d.anchor)
      .attr("opacity", (d) => (d.dim ? 0.3 : 1))
      .text((d) => d.text);
  }

  /* ---------- tooltip ---------- */
  function showTip(e, html) { tooltip.innerHTML = html; tooltip.hidden = false; moveTip(e); }
  function moveTip(e) {
    const r = wrap.getBoundingClientRect();
    let x = e.clientX - r.left + 14, y = e.clientY - r.top + 14;
    if (x + 270 > r.width) x -= 290;
    tooltip.style.left = x + "px"; tooltip.style.top = y + "px";
  }
  function hideTip() { tooltip.hidden = true; }

  /* ---------- side panel ---------- */
  const chipBox = $("#period-chips");
  function renderChips() {
    const all = [{ id: null, label: "All", years: "" }, ...periods];
    d3.select(chipBox).selectAll("button").data(all)
      .join("button").attr("type", "button").attr("class", "chip")
      .attr("aria-pressed", (d) => String(state.period === d.id))
      .html((d) => `${d.label}${d.years ? `<span>${d.years}</span>` : ""}`)
      .on("click", (e, d) => setPeriod(d.id));
  }

  function renderSummary() {
    const vis = visible();
    const mus = new Set(vis.map((p) => p.museum));
    const countries = new Set(vis.map((p) => p.to.country));
    const total = d3.sum(vis, (p) => p.distance);
    let line;
    if (state.museum) {
      const m = museums[state.museum];
      const towns = new Set(vis.map((p) => p.from.name.replace(" (Montmartre)", "")));
      line = `${m.name}, ${m.city}: ${plural(vis.length, "painting")} from ${[...towns].join(", ")}`;
    } else if (state.period) {
      const per = periodOf[state.period];
      line = `Painted in ${per.label}, ${per.years}\nNow in ${plural(mus.size, "museum")} in ${countries.size} ${countries.size === 1 ? "country" : "countries"}`;
    } else {
      line = `${vis.length} paintings from 6 towns\nNow in ${mus.size} museums in ${countries.size} countries`;
    }
    $("#summary-line").textContent = line;
    // two big figures: total distance and the farthest painting
    const statsBox = $("#summary-stats");
    statsBox.replaceChildren();
    if (vis.length) {
      const far = d3.greatest(vis, (p) => p.distance);
      [[`${fmt.format(total)} km`, "travelled in total"], [`${fmt.format(far.distance)} km`, `farthest · ${far.title}`]]
        .forEach(([num, label]) => {
          const stat = document.createElement("span");
          stat.className = "stat";
          const n = document.createElement("span"); n.className = "stat__num"; n.textContent = num;
          const l = document.createElement("span"); l.className = "stat__label"; l.textContent = label;
          stat.append(n, l);
          statsBox.append(stat);
        });
    }
    const seenCount = paintings.filter((p) => seen.has(p.id)).length;
    $("#progress-text").textContent = seenCount
      ? `You have seen ${seenCount} of ${paintings.length} paintings`
      : `Open a painting to start your own trail — your progress is saved in this browser`;
    $("#progress-bar").style.width = (seenCount / paintings.length) * 100 + "%";
    $("#reset-seen").hidden = seenCount === 0;
    const clear = $("#clear-museum");
    clear.hidden = !state.museum;
    if (state.museum) clear.textContent = `× Show all museums`;
  }
  $("#clear-museum").addEventListener("click", () => setMuseum(null));
  $("#reset-seen").addEventListener("click", resetSeen);

  function renderList() {
    const vis = visible();
    d3.select("#painting-list").selectAll("li").data(vis, (d) => d.id)
      .join((enter) => {
        const li = enter.append("li");
        const b = li.append("button").attr("type", "button");
        b.append("img").attr("loading", "lazy").attr("alt", "").attr("width", 56).attr("height", 56)
          .attr("src", (d) => commons(d.image, 120))
          .on("error", function () { this.replaceWith(Object.assign(document.createElement("span"), { className: "thumb-fallback" })); });
        const t = b.append("span");
        t.append("span").attr("class", "t").text((d) => d.title);
        t.append("span").attr("class", "m").text((d) => `${d.date} · ${d.from.name.replace(" (Montmartre)", "")} → ${d.to.city}`);
        t.append("span").attr("class", "seen-mark").text("✓ seen");
        return li;
      })
      .select("button")
      .classed("is-seen", (d) => seen.has(d.id))
      .classed("is-hover", (d) => d.id === state.hover)
      .on("mouseenter", (e, d) => setHover(d.id))
      .on("mouseleave", () => setHover(null))
      .on("focus", (e, d) => setHover(d.id))
      .on("blur", () => setHover(null))
      .on("click", (e, d) => openDetail(d.id));
  }

  function render() { renderChips(); renderSummary(); renderList(); drawOverlay(); }

  function setPeriod(id) {
    state.period = id; state.museum = null;
    state.selected = null;   // a new filter clears the last selected journey
    if (id) store.set(KEY_PERIOD, id); else store.remove(KEY_PERIOD);
    render();
  }
  function setMuseum(id) { state.museum = id; render(); }
  function setHover(id) {
    state.hover = id;
    gRoutes.selectAll("path.route").classed("is-hover", (d) => d.id === id && d.id !== state.selected);
    d3.selectAll("#painting-list button").classed("is-hover", (d) => d.id === id);
  }
  function clearSelection() { state.selected = null; drawOverlay(); }

  /* ---------- selected line is drawn like one pen stroke ---------- */
  function drawStroke(id) {
    const el = gRoutes.selectAll("path.route").filter((d) => d.id === id).node();
    if (!el || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const L = el.getTotalLength();
    d3.select(el).attr("stroke-dasharray", `${L} ${L}`).attr("stroke-dashoffset", L)
      .transition().duration(Math.min(1800, 500 + L * 1.6)).ease(d3.easeCubicInOut)
      .attr("stroke-dashoffset", 0)
      .on("end", function () { d3.select(this).attr("stroke-dasharray", null).attr("stroke-dashoffset", null); });
  }

  /* ---------- detail view ---------- */
  const dialog = $("#detail");
  const frame = $("#frame");
  let current = null;

  function openDetail(id) {
    const p = paintings.find((x) => x.id === id);
    if (!p) return;
    current = p;
    state.selected = id;
    markSeen(id);
    renderSummary();
    renderList();
    drawOverlay();
    drawStroke(id);

    $("#detail-date").textContent = `${p.date} · ${periodOf[p.period].label} period`;
    $("#detail-title").textContent = p.title;
    $("#detail-from").textContent = `${p.from.name}, ${p.from.country}`;
    $("#detail-to").textContent = `${p.to.name}, ${p.to.city} (${p.to.country})`;
    $("#detail-km").textContent = `${fmt.format(p.distance)} km`;
    $("#detail-note").textContent = p.note;

    const imgThen = $("#img-then");
    imgThen.src = commons(p.image, 1000);
    imgThen.alt = `${p.title} by Vincent van Gogh, ${p.date}`;

    const hasNow = Boolean(p.now);
    frame.classList.toggle("no-photo", !hasNow);
    const imgNow = $("#img-now");
    if (hasNow) {
      imgNow.src = commons(p.now.file, 1000);
      imgNow.alt = `The place today: ${p.spot ? p.spot.label : p.from.name}`;
    } else {
      imgNow.removeAttribute("src"); imgNow.alt = "";
    }
    const spot = p.spot || p.from;
    $("#now-maps").href = `https://www.google.com/maps/search/?api=1&query=${spot.lat},${spot.lon}`;
    $("#detail-now-caption").textContent = hasNow ? p.now.caption : "";
    document.querySelector('[data-mode="compare"]').disabled = !hasNow;

    let credit = `Painting: <a href="${commonsPage(p.image)}" target="_blank" rel="noopener">public domain, via Wikimedia Commons</a>.`;
    if (hasNow) credit += `<br>Photo: ${p.now.author}, <a href="${commonsPage(p.now.file)}" target="_blank" rel="noopener">${p.now.license}, via Wikimedia Commons</a>.`;
    $("#detail-credit").innerHTML = credit;

    setMode("then");
    updateNav();
    if (!dialog.open) dialog.showModal();
  }

  function setMode(mode) {
    frame.dataset.mode = mode;
    document.querySelectorAll(".mode-switch .chip").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.mode === mode)));
    if (mode === "compare") setSplit($("#compare-range").value);
  }
  function setSplit(v) { frame.style.setProperty("--split", v + "%"); }

  document.querySelectorAll(".mode-switch .chip").forEach((b) => b.addEventListener("click", () => setMode(b.dataset.mode)));
  $("#compare-range").addEventListener("input", (e) => setSplit(e.target.value));

  function updateNav() {
    const vis = visible();
    const i = vis.findIndex((x) => x.id === current.id);
    $("#prev").disabled = i <= 0;
    $("#next").disabled = i < 0 || i >= vis.length - 1;
  }
  function step(dir) {
    const vis = visible();
    const i = vis.findIndex((x) => x.id === current.id);
    const n = vis[i + dir];
    if (n) openDetail(n.id);
  }
  $("#prev").addEventListener("click", () => step(-1));
  $("#next").addEventListener("click", () => step(1));
  $("#detail-close").addEventListener("click", () => dialog.close());
  dialog.addEventListener("click", (e) => { if (e.target === dialog) dialog.close(); });
  dialog.addEventListener("keydown", (e) => {
    if (e.key === "ArrowRight" && e.target.type !== "range") step(1);
    if (e.key === "ArrowLeft" && e.target.type !== "range") step(-1);
  });

  /* ---------- map view buttons ---------- */
  function zoomToExtent(name, animate = true) {
    if (!EXTENT[name]) name = "all";
    store.set(KEY_VIEW, name);
    document.querySelectorAll("[data-view]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.view === name)));
    const target = animate ? svg.transition().duration(900) : svg;
    if (name === "all") { target.call(zoom.transform, d3.zoomIdentity); return; }
    const [[x0, y0], [x1, y1]] = EXTENT[name];
    const pts = [[x0, y0], [x1, y0], [x0, y1], [x1, y1]].map((c) => projection(c));
    const [minX, maxX] = d3.extent(pts, (p) => p[0]), [minY, maxY] = d3.extent(pts, (p) => p[1]);
    const k = Math.min(16, 0.9 / Math.max((maxX - minX) / W, (maxY - minY) / H));
    const t = d3.zoomIdentity.translate(W / 2, H / 2).scale(k).translate(-(minX + maxX) / 2, -(minY + maxY) / 2);
    target.call(zoom.transform, t);
  }
  document.querySelectorAll("[data-view]").forEach((b) => b.addEventListener("click", () => zoomToExtent(b.dataset.view)));

  /* ---------- go ---------- */
  new ResizeObserver(() => { if (Math.abs(wrap.clientWidth - W) > 2 || Math.abs(wrap.clientHeight - H) > 2) layout(); }).observe(wrap);
  layout();
  render();
})();

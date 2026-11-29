/* SafePilot ADAS dashboard – front-end logic (no build step) */
(() => {
"use strict";
const $  = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const RC = {CRITICAL:"#ff3b4e", WARNING:"#ff9a1f", CAUTION:"#f5d90a", SAFE:"#2ee59d"};
const RANK = {CRITICAL:0, WARNING:1, CAUTION:2, SAFE:3};
const LS = { get(k,d){try{return localStorage.getItem(k) ?? d}catch{return d}}, set(k,v){try{localStorage.setItem(k,v)}catch{}} };
const clamp = (v,a,b) => Math.min(b, Math.max(a, v));
const fmtT = s => { s = Math.max(0, s|0); return `${(s/60)|0}:${String(s%60).padStart(2,"0")}`; };
const api = (url, body) => fetch(url, body === undefined ? {} : {method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify(body)}).then(r => r.json()).catch(() => ({}));

let tel = null, st = null, settings = {}, selected = null;
let sound = LS.get("sound","0") === "1";
let riskFilter = "ALL", sort = {key:"dist", dir:1};
let scrubbing = false, lastTableT = 0, lastChartT = 0, lastImgT = 0, tStart = performance.now();
let recSince = null;
const history = new Map();   // id -> [{t,d,ttc}]

/* ───────────────────────── connection ───────────────────────── */
let es;
function connect(){
  es = new EventSource("/api/stream");
  es.onopen = () => setConn(true);
  es.onerror = () => setConn(false);
  es.onmessage = e => { setConn(true); const p = JSON.parse(e.data); if (p.state) onState(p.state); if (p.tel) onTel(p.tel); if (p.events?.length) onEvents(p.events); };
}
function setConn(ok){ const c = $("#conn"); c.classList.toggle("ok", ok); $("span", c).textContent = ok ? "live" : "offline"; }

/* ───────────────────────── state ───────────────────────── */
function onState(s){
  st = s;
  if (!Object.keys(settings).length || !document.activeElement?.closest?.("#drawer")) { settings = s.settings; syncSettings(); }
  selected = s.selected;
  const paused = s.paused || s.ended;
  $("#icoPause").hidden = paused; $("#icoPlay").hidden = !paused;
  const dot = $("#liveDot"); dot.className = "dot " + (s.source.type === "none" ? "" : paused ? "paused" : "live");
  $("#srcName").textContent = s.source.name || "No source";
  const lb = $("#liveBadge"), file = s.source.type === "file";
  lb.textContent = s.ended ? "ENDED" : s.paused ? "PAUSED" : file ? "PLAYING" : s.source.type === "none" ? "IDLE" : "LIVE";
  lb.classList.toggle("paused", paused);
  const seekable = !!s.source.seekable;
  const sc = $("#scrub"); sc.disabled = !seekable;
  if (!scrubbing) sc.value = Math.round((s.progress || 0) * 1000);
  $("#tPos").textContent = seekable ? fmtT(s.pos_frame / s.src_fps) : "LIVE";
  $("#tDur").textContent = seekable ? fmtT(s.total_frames / s.src_fps) : "";
  $("#stepBtn").disabled = !seekable;
  $("#speedSel").disabled = !seekable;
  if (document.activeElement !== $("#speedSel")) $("#speedSel").value = String(settings.speed ?? 1);
  // recording
  const rb = $("#recBtn");
  rb.classList.toggle("on", !!s.recording);
  $("#recBadge").hidden = !s.recording;
  if (s.recording && !recSince) recSince = performance.now();
  if (!s.recording && recSince) { recSince = null; loadRecordings(); }
  if (s.source.type !== "browser" && camStream) stopCam();
}
setInterval(() => {
  if (recSince) $("#recTime").textContent = "REC " + fmtT((performance.now() - recSince)/1000);
  $("#tSess").textContent = fmtT((performance.now() - tStart)/1000);
}, 500);

/* ───────────────────────── telemetry ───────────────────────── */
function onTel(t){
  tel = t;
  $("#tFps").textContent = t.fps.toFixed(1);
  $("#tLat").innerHTML = `${Math.round(t.latency_ms)}<small>ms</small>`;
  $("#tDev").textContent = t.device;
  $("#resBadge").textContent = `${t.frame_w}×${t.frame_h}`;

  // risk
  const lvl = t.worst, card = $("#riskCard");
  card.dataset.level = lvl;
  $("#riskLevel").textContent = lvl;
  const near = t.nearest_m, ttc = t.min_ttc;
  $("#riskNote").textContent = t.obj_count ? (near != null ? `nearest ${near.toFixed(1)} m` : `${t.obj_count} objects`) : "no objects";
  const cs = settings.caution_dist || 25;
  let score = {SAFE:6, CAUTION:35, WARNING:65, CRITICAL:92}[lvl];
  if (near != null) score = Math.max(score, clamp((1 - near/cs) * 100, 0, 100));
  $("#gVal").setAttribute("stroke-dasharray", `${score} 100`);
  $$("#riskSplit > div").forEach(d => $("b", d).textContent = t.risk_counts[d.dataset.r]);
  $("#alertFlash").classList.toggle("on", lvl === "CRITICAL");

  // kpis
  $("#kObj").textContent = t.obj_count;
  const uniq = Object.values(t.total_unique).reduce((a,b)=>a+b, 0);
  $("#kUniq").textContent = uniq;
  const kn = $("#kNear");
  kn.textContent = near != null ? near.toFixed(1) : "—";
  kn.parentElement.className = "card kpi " + (near == null ? "" : near < settings.danger_dist ? "crit" : near < settings.warn_dist ? "warn" : near < cs ? "caut" : "safe");
  const kt = $("#kTtc");
  kt.textContent = ttc != null ? ttc.toFixed(1) : "—";
  kt.parentElement.className = "card kpi " + (ttc == null ? "" : ttc < settings.ttc_warn ? "crit" : ttc < settings.ttc_caution ? "warn" : "safe");
  $("#kObjSub").textContent = Object.entries(t.class_counts).map(([k,v]) => `${v} ${k.toLowerCase()}`).join(" · ") || "tracked now";

  // lane
  const lane = t.lane, dep = lane.state.includes("DEPARTURE");
  $("#laneState").textContent = lane.detected ? lane.state : "SEARCHING…";
  $("#laneCard").classList.toggle("dep", dep);
  $("#laneCar").style.transform = `translateX(${lane.offset * 55}px)`;
  $("#laneBar").style.left = `${50 + lane.offset * 45}%`;
  $("#laneOff").textContent = `offset ${(lane.offset * 100).toFixed(0)}%`;

  // depth status
  const dm = $("#depthMsg"), d = t.depth;
  if (d.on && d.loading) { dm.hidden = false; dm.textContent = "Loading MiDaS depth model… first run downloads ~80 MB"; dm.style.cursor = "default"; }
  else if (d.on && d.error) { dm.hidden = false; dm.textContent = "MiDaS unavailable (offline?) — using geometric distance estimate · click to retry"; dm.style.cursor = "pointer"; }
  else if (!d.on) { dm.hidden = false; dm.textContent = "Distance: geometric estimate (MiDaS off)"; dm.style.cursor = "default"; }
  else dm.hidden = true;

  // history per object
  const now = performance.now();
  t.objects.forEach(o => {
    let h = history.get(o.id); if (!h) history.set(o.id, h = []);
    h.push({t:now, d:o.dist, ttc:o.ttc}); if (h.length > 90) h.shift();
  });
  for (const [id,h] of history) if (now - h[h.length-1].t > 6000) history.delete(id);

  bevData(t);
  if (now - lastTableT > 220) { lastTableT = now; renderTable(); renderDetail(); }
  if (now - lastChartT > 500) { lastChartT = now; pushCharts(t); }
  if (now - lastImgT > 700) {
    lastImgT = now;
    const on = t.depth.on && t.depth.ready;
    $("#depthImg").src = "/api/depth.jpg?" + (now|0);
    $("#pcImg").src = "/api/pointcloud.jpg?" + (now|0);
    $("#depthImg").parentElement.classList.toggle("off", !t.depth.on);
    $("#depthEmpty").textContent = t.depth.on ? (t.depth.error ? "MiDaS unavailable" : "Waiting for depth…") : "Depth disabled";
    $("#depthToggle").classList.toggle("on", t.depth.on); $("#depthToggle").textContent = t.depth.on ? "On" : "Off";
  }
}
$("#depthMsg").onclick = () => { if (tel?.depth?.error) api("/api/control", {action:"retry_depth"}); };

/* ───────────────────────── events ───────────────────────── */
let lastBeep = 0;
function onEvents(list){
  const ul = $("#events");
  $("#evEmpty").hidden = true;
  list.forEach(e => {
    const li = document.createElement("li");
    li.className = e.level;
    li.innerHTML = `<span class="lv">${e.level}</span><span></span><time>${e.time}</time>`;
    li.children[1].textContent = e.msg;
    ul.prepend(li);
    if (e.level === "CRITICAL") {
      toast(`⚠ ${e.msg}`, true);
      if (sound && performance.now() - lastBeep > 1200) { beep(); lastBeep = performance.now(); }
    }
  });
  while (ul.children.length > 200) ul.lastChild.remove();
}
$("#evClear").onclick = () => { $("#events").innerHTML = ""; $("#evEmpty").hidden = false; };
function toast(msg, crit){
  const d = document.createElement("div"); d.className = "toast" + (crit ? " crit" : ""); d.textContent = msg;
  $("#toasts").append(d); setTimeout(() => d.remove(), crit ? 2600 : 2200);
  while ($("#toasts").children.length > 3) $("#toasts").firstChild.remove();
}
let actx;
function beep(){ try { actx ||= new AudioContext(); const o = actx.createOscillator(), g = actx.createGain();
  o.type = "square"; o.frequency.value = 880; g.gain.value = .06; o.connect(g); g.connect(actx.destination);
  o.start(); o.frequency.setValueAtTime(660, actx.currentTime + .12); o.stop(actx.currentTime + .24); } catch {} }
$("#soundBtn").onclick = () => { sound = !sound; LS.set("sound", sound ? "1" : "0"); $("#soundBtn").setAttribute("aria-pressed", sound); toast(sound ? "Sound alerts on" : "Sound alerts off"); if (sound) beep(); };
$("#soundBtn").setAttribute("aria-pressed", sound);

/* ───────────────────────── charts ───────────────────────── */
Chart.defaults.color = "#5d6f85"; Chart.defaults.font.family = "ui-monospace,Menlo,Consolas,monospace"; Chart.defaults.font.size = 10;
const N = 90, labels = Array(N).fill("");
const mk = (id, cfg) => new Chart($(id), {...cfg, options:{animation:false, responsive:true, maintainAspectRatio:false, interaction:{mode:"index", intersect:false},
  plugins:{legend:{display:cfg.legend !== false, labels:{boxWidth:8, boxHeight:8, usePointStyle:true}}, tooltip:{backgroundColor:"#0a1018", borderColor:"#2a3a4e", borderWidth:1, titleColor:"#e6edf5", bodyColor:"#93a4b8"}},
  elements:{point:{radius:0}, line:{tension:.3, borderWidth:2}}, ...cfg.options}});
const grid = {color:"rgba(255,255,255,.05)"};
const arr = () => Array(N).fill(null);
const chPerf = mk("#chPerf", {type:"line", data:{labels, datasets:[
  {label:"FPS", data:arr(), borderColor:"#22d3ee", backgroundColor:"rgba(34,211,238,.12)", fill:true, yAxisID:"y"},
  {label:"Latency ms", data:arr(), borderColor:"#a78bfa", yAxisID:"y1"}]},
  options:{scales:{x:{display:false}, y:{grid, beginAtZero:true, position:"left"}, y1:{grid:{display:false}, beginAtZero:true, position:"right"}}}});
const chRisk = mk("#chRisk", {type:"line", data:{labels, datasets:["CRITICAL","WARNING","CAUTION","SAFE"].map(k => ({label:k.toLowerCase(), data:arr(), borderColor:RC[k], backgroundColor:RC[k]+"55", fill:true, stack:"s", borderWidth:1.5}))},
  options:{scales:{x:{display:false}, y:{grid, stacked:true, beginAtZero:true, ticks:{precision:0}}}}});
const chDist = mk("#chDist", {type:"line", data:{labels, datasets:[
  {label:"Nearest m", data:arr(), borderColor:"#2ee59d", backgroundColor:"rgba(46,229,157,.1)", fill:true, yAxisID:"y"},
  {label:"Min TTC s", data:arr(), borderColor:"#ff9a1f", borderDash:[4,3], yAxisID:"y1"}]},
  options:{scales:{x:{display:false}, y:{grid, beginAtZero:true}, y1:{grid:{display:false}, beginAtZero:true, position:"right", suggestedMax:10}}}});
const chCls = mk("#chCls", {type:"doughnut", data:{labels:[], datasets:[{data:[], backgroundColor:["#e879f9","#a3e635","#22d3ee","#34d399","#fb923c","#f87171"], borderColor:"#0d141d", borderWidth:3}]},
  options:{cutout:"66%", scales:{}, interaction:{}, plugins:{legend:{position:"right", labels:{boxWidth:8, usePointStyle:true}}}}});
function pushCharts(t){
  const push = (ch, vals) => { ch.data.datasets.forEach((d, i) => { d.data.push(vals[i]); d.data.shift(); }); ch.update("none"); };
  push(chPerf, [t.fps, t.latency_ms]);
  push(chRisk, ["CRITICAL","WARNING","CAUTION","SAFE"].map(k => t.risk_counts[k]));
  push(chDist, [t.nearest_m, t.min_ttc != null ? Math.min(t.min_ttc, 30) : null]);
  const e = Object.entries(t.total_unique);
  chCls.data.labels = e.map(x => x[0]); chCls.data.datasets[0].data = e.map(x => x[1]); chCls.update("none");
}

/* ───────────────────────── table + detail ───────────────────────── */
function renderTable(){
  if (!tel) return;
  let rows = tel.objects.filter(o => riskFilter === "ALL" || o.risk === riskFilter);
  const k = sort.key, d = sort.dir;
  rows.sort((a,b) => {
    const va = k === "risk" ? RANK[a.risk] : k === "ttc" ? (a.ttc ?? 1e9) : a[k], vb = k === "risk" ? RANK[b.risk] : k === "ttc" ? (b.ttc ?? 1e9) : b[k];
    return (va < vb ? -1 : va > vb ? 1 : 0) * d;
  });
  $("#objTable tbody").innerHTML = rows.map(o => `<tr data-id="${o.id}" class="${o.id === selected ? "sel" : ""}">
    <td class="mono">#${o.id}</td><td>${o.cls[0] + o.cls.slice(1).toLowerCase()}</td>
    <td class="num mono">${o.dist.toFixed(1)}</td><td class="num mono">${o.ttc ?? "—"}</td>
    <td class="num mono">${o.closing > 0 ? "+" : ""}${o.closing.toFixed(1)}</td>
    <td class="num mono">${Math.round(o.conf*100)}%</td><td><span class="pill ${o.risk}">${o.risk}</span></td></tr>`).join("");
  $("#objEmpty").hidden = rows.length > 0;
  $("#objTable").hidden = rows.length === 0;
}
$("#objTable tbody").addEventListener("mousedown", e => { const tr = e.target.closest("tr"); if (tr) select(+tr.dataset.id === selected ? null : +tr.dataset.id); });
$$("#objTable th").forEach(th => th.onclick = () => {
  const k = th.dataset.s; sort = {key:k, dir: sort.key === k ? -sort.dir : 1};
  $$("#objTable th").forEach(x => x.classList.remove("sorted","asc")); th.classList.add("sorted"); if (sort.dir < 0) th.classList.add("asc"); renderTable();
});
$("th[data-s=dist]").classList.add("sorted");
$("#riskFilter").onclick = e => { const b = e.target.closest("[data-f]"); if (!b) return; riskFilter = b.dataset.f; $$("#riskFilter .chip").forEach(c => c.classList.toggle("on", c === b)); renderTable(); };
function select(id){ selected = id; api("/api/select", {id}); renderTable(); renderDetail(); }
$("#dClear").onclick = () => select(null);

function renderDetail(){
  const box = $("#detail"), o = tel?.objects.find(x => x.id === selected);
  if (!o) { box.hidden = true; return; }
  box.hidden = false;
  $("#dTitle").innerHTML = `${o.cls} #${o.id} <span class="pill ${o.risk}">${o.risk}</span>`;
  $("#dStats").innerHTML = `<dt>Distance</dt><dd>${o.dist.toFixed(1)} m</dd><dt>TTC</dt><dd>${o.ttc ?? "—"} s</dd><dt>Closing speed</dt><dd>${o.closing.toFixed(2)} m/s</dd><dt>Confidence</dt><dd>${Math.round(o.conf*100)}%</dd>`;
  const c = $("#dSpark"), r = devicePixelRatio || 1, w = c.clientWidth, h = 70;
  c.width = w * r; c.height = h * r; const x = c.getContext("2d"); x.scale(r, r); x.clearRect(0,0,w,h);
  const hs = history.get(o.id) || []; if (hs.length < 2) return;
  const ds = hs.map(p => p.d), lo = Math.min(...ds) - 1, hi = Math.max(...ds) + 1;
  x.strokeStyle = RC[o.risk]; x.lineWidth = 2; x.beginPath();
  hs.forEach((p, i) => { const px = i / (hs.length - 1) * (w - 4) + 2, py = h - 6 - (p.d - lo) / (hi - lo) * (h - 14); i ? x.lineTo(px, py) : x.moveTo(px, py); }); x.stroke();
  x.fillStyle = "#5d6f85"; x.font = "10px ui-monospace,monospace"; x.fillText(`${hi.toFixed(0)}m`, 2, 9); x.fillText(`${lo.toFixed(0)}m`, 2, h - 1);
}

/* ───────────────────────── video interaction ───────────────────────── */
const vid = $("#video"), vwrap = $("#videoWrap"), vtip = $("#vidTip");
function frameRect(){
  const r = vid.getBoundingClientRect(), fw = tel?.frame_w || vid.naturalWidth || 16, fh = tel?.frame_h || vid.naturalHeight || 9;
  const sc = Math.min(r.width / fw, r.height / fh);
  return {x: r.left + (r.width - fw*sc)/2, y: r.top + (r.height - fh*sc)/2, sc, fw, fh};
}
function objAt(ev){
  if (!tel) return null;
  const f = frameRect(), px = (ev.clientX - f.x) / f.sc, py = (ev.clientY - f.y) / f.sc;
  let best = null, area = 1e12;
  tel.objects.forEach(o => { const [x1,y1,x2,y2] = o.box; if (px>=x1 && px<=x2 && py>=y1 && py<=y2) { const a=(x2-x1)*(y2-y1); if (a<area) { area=a; best=o; } } });
  return best;
}
const tipHtml = o => `<b style="color:${RC[o.risk]}">${o.cls} #${o.id} · ${o.risk}</b>${o.dist.toFixed(1)} m · TTC ${o.ttc ?? "—"} s<br>closing ${o.closing.toFixed(1)} m/s · ${Math.round(o.conf*100)}%`;
vwrap.addEventListener("mousemove", ev => {
  const o = objAt(ev); vwrap.style.cursor = o ? "pointer" : "crosshair";
  if (!o) { vtip.hidden = true; return; }
  const wr = vwrap.getBoundingClientRect(); vtip.hidden = false; vtip.innerHTML = tipHtml(o);
  vtip.style.left = ev.clientX - wr.left + "px"; vtip.style.top = ev.clientY - wr.top + "px";
});
vwrap.addEventListener("mouseleave", () => vtip.hidden = true);
vwrap.addEventListener("click", ev => { const o = objAt(ev); select(o && o.id !== selected ? o.id : null); });
vwrap.addEventListener("dblclick", () => toggleFS());

/* ───────────────────────── BEV (canvas, animated) ───────────────────────── */
const bev = $("#bev"), bctx = bev.getContext("2d"), bevTip = $("#bevTip");
let bevRange = +LS.get("bevRange", 50); $("#bevRange").value = bevRange; $("#bevRangeV").textContent = bevRange + " m";
$("#bevRange").oninput = e => { bevRange = +e.target.value; $("#bevRangeV").textContent = bevRange + " m"; LS.set("bevRange", bevRange); };
const bevObjs = new Map();   // id -> {x,y,tx,ty,o,seen,alpha}
const SIZE = {PEDESTRIAN:[.7,.7], CYCLIST:[.8,1.8], MOTORCYCLE:[.9,2.0], CAR:[1.9,4.4], BUS:[2.6,11], TRUCK:[2.5,7.5]};
const EGO = {x: bev.width/2, y: bev.height - 40};
function bevData(t){
  const now = performance.now(), ppm = (bev.height - 90) / bevRange;
  t.objects.forEach(o => {
    const lat = ((o.box[0] + o.box[2]) / 2 / t.frame_w - .5) * 2, latM = lat * o.dist * .45;
    const tx = EGO.x + latM * ppm, ty = EGO.y - o.dist * ppm;
    let b = bevObjs.get(o.id); if (!b) bevObjs.set(o.id, b = {x:tx, y:ty, alpha:0});
    Object.assign(b, {tx, ty, o, seen:now});
  });
}
function drawBev(){
  const W = bev.width, H = bev.height, ppm = (H - 90) / bevRange, now = performance.now();
  const g = bctx.createLinearGradient(0, 0, 0, H); g.addColorStop(0, "#07121c"); g.addColorStop(1, "#050a10");
  bctx.fillStyle = g; bctx.fillRect(0, 0, W, H);
  // FOV cone
  bctx.fillStyle = "rgba(34,211,238,.045)"; bctx.beginPath(); bctx.moveTo(EGO.x, EGO.y);
  const fovx = bevRange * .45 * ppm * 1.0; bctx.lineTo(EGO.x - fovx*1.15, EGO.y - bevRange*ppm); bctx.lineTo(EGO.x + fovx*1.15, EGO.y - bevRange*ppm); bctx.fill();
  // range rings
  const step = bevRange <= 30 ? 5 : 10;
  bctx.lineWidth = 1; bctx.font = "10px ui-monospace,monospace"; bctx.textAlign = "left";
  for (let m = step; m <= bevRange; m += step) {
    const y = EGO.y - m * ppm; bctx.strokeStyle = "rgba(120,160,200,.13)"; bctx.beginPath(); bctx.moveTo(0, y); bctx.lineTo(W, y); bctx.stroke();
    bctx.fillStyle = "#4a5d73"; bctx.fillText(m + " m", 8, y - 4);
  }
  for (let x = EGO.x % (ppm*5); x < W; x += ppm*5) { bctx.strokeStyle = "rgba(120,160,200,.05)"; bctx.beginPath(); bctx.moveTo(x, 0); bctx.lineTo(x, H); bctx.stroke(); }
  // danger zones
  const zone = (m, col) => { bctx.fillStyle = col; bctx.beginPath(); bctx.moveTo(EGO.x - 90, EGO.y); bctx.lineTo(EGO.x - 90, EGO.y - m*ppm); bctx.lineTo(EGO.x + 90, EGO.y - m*ppm); bctx.lineTo(EGO.x + 90, EGO.y); bctx.fill(); };
  if (settings.warn_dist) zone(Math.min(settings.warn_dist, bevRange), "rgba(255,154,31,.06)");
  if (settings.danger_dist) zone(Math.min(settings.danger_dist, bevRange), "rgba(255,59,78,.12)");
  // ego
  bctx.fillStyle = "#2ee59d"; bctx.beginPath(); bctx.roundRect?.(EGO.x - 11, EGO.y - 20, 22, 40, 6); bctx.fill();
  bctx.fillStyle = "#050a10"; bctx.fillRect(EGO.x - 7, EGO.y - 13, 14, 8);
  bctx.fillStyle = "#2ee59d"; bctx.textAlign = "center"; bctx.fillText("EGO", EGO.x, EGO.y + 34);
  // objects
  bevObjs.forEach((b, id) => {
    const age = now - b.seen; if (age > 600) { bevObjs.delete(id); return; }
    b.x += (b.tx - b.x) * .25; b.y += (b.ty - b.y) * .25; b.alpha = Math.min(1, b.alpha + .12) * (age > 250 ? .5 : 1);
    const o = b.o, col = RC[o.risk], [sw, sl] = SIZE[o.cls] || [1.8, 4], w = Math.max(8, sw * ppm), h = Math.max(8, sl * ppm);
    if (b.y < 0) return;
    bctx.globalAlpha = b.alpha;
    const sel = id === selected;
    if (o.risk === "CRITICAL" || sel) { const p = (now / 500) % 1; bctx.strokeStyle = sel ? "#22d3ee" : col; bctx.lineWidth = 2; bctx.globalAlpha = b.alpha * (1 - p); bctx.beginPath(); bctx.arc(b.x, b.y, 14 + p * 22, 0, 7); bctx.stroke(); bctx.globalAlpha = b.alpha; }
    bctx.fillStyle = col + "cc"; bctx.strokeStyle = sel ? "#22d3ee" : col; bctx.lineWidth = sel ? 3 : 1.5;
    bctx.beginPath(); bctx.roundRect ? bctx.roundRect(b.x - w/2, b.y - h/2, w, h, 3) : bctx.rect(b.x - w/2, b.y - h/2, w, h); bctx.fill(); bctx.stroke();
    bctx.fillStyle = "#e6edf5"; bctx.textAlign = "center"; bctx.font = "600 10px ui-monospace,monospace";
    bctx.fillText(`${o.cls.slice(0,3)} #${id}`, b.x, b.y - h/2 - 14); bctx.fillStyle = col; bctx.fillText(o.dist.toFixed(0) + "m", b.x, b.y - h/2 - 3);
    bctx.globalAlpha = 1;
  });
  requestAnimationFrame(drawBev);
}
requestAnimationFrame(drawBev);
function bevHit(ev){
  const r = bev.getBoundingClientRect(), x = (ev.clientX - r.left) * bev.width / r.width, y = (ev.clientY - r.top) * bev.height / r.height;
  let best = null, bd = 28; bevObjs.forEach((b, id) => { const d = Math.hypot(b.x - x, b.y - y); if (d < bd) { bd = d; best = b.o; } }); return best;
}
bev.addEventListener("mousemove", ev => { const o = bevHit(ev); bev.style.cursor = o ? "pointer" : "default"; if (!o) { bevTip.hidden = true; return; }
  const wr = bev.parentElement.getBoundingClientRect(); bevTip.hidden = false; bevTip.innerHTML = tipHtml(o); bevTip.style.left = ev.clientX - wr.left + "px"; bevTip.style.top = ev.clientY - wr.top + "px"; });
bev.addEventListener("mouseleave", () => bevTip.hidden = true);
bev.addEventListener("click", ev => { const o = bevHit(ev); select(o && o.id !== selected ? o.id : null); });

/* ───────────────────────── player controls ───────────────────────── */
const ctl = a => api("/api/control", a).then(s => s.source && onState({...st, ...s}));
$("#playBtn").onclick = () => ctl({action: "toggle"});
$("#stepBtn").onclick = () => ctl({action: "step"});
$("#restartBtn").onclick = () => ctl({action: "restart"});
const sc = $("#scrub");
sc.addEventListener("input", () => { scrubbing = true; if (st?.total_frames) $("#tPos").textContent = fmtT(sc.value / 1000 * st.total_frames / st.src_fps); });
sc.addEventListener("change", () => { ctl({action:"seek", pos: sc.value / 1000}); setTimeout(() => scrubbing = false, 250); });
$("#speedSel").onchange = e => setSetting("speed", +e.target.value);
$("#snapBtn").onclick = () => { const a = document.createElement("a"); a.href = "/api/snapshot"; a.click(); toast("Snapshot saved"); };
$("#recBtn").onclick = async () => { const on = !st?.recording; const r = await api("/api/record", {on}); toast(on ? "Recording started" : `Saved ${r.name || ""}`); };
function toggleFS(){ const c = $("#videoCard"); document.fullscreenElement ? document.exitFullscreen() : c.requestFullscreen?.(); }
$("#fsBtn").onclick = toggleFS;

/* ───────────────────────── settings ───────────────────────── */
let postT;
function setSetting(k, v){ settings[k] = v; clearTimeout(postT); postT = setTimeout(() => api("/api/settings", {[k]: v}), 120); syncSettings(); }
function postNow(obj){ Object.assign(settings, obj); api("/api/settings", obj); syncSettings(); }
function syncSettings(){
  $$("#drawer input[data-k]").forEach(el => {
    const v = settings[el.dataset.k]; if (v === undefined) return;
    if (el.type === "checkbox") el.checked = !!v; else if (document.activeElement !== el) el.value = v;
    const out = $("#v_" + el.dataset.k); if (out) out.textContent = v;
  });
  $$(".chip[data-k]").forEach(c => { if (settings[c.dataset.k] !== undefined && c.id !== "depthToggle") c.classList.toggle("on", !!settings[c.dataset.k]); });
  $$("#classChips .chip").forEach(c => c.classList.toggle("on", (settings.classes || []).includes(+c.dataset.c)));
  if (document.activeElement !== $("#speedSel")) $("#speedSel").value = String(settings.speed ?? 1);
}
$$("#drawer input[data-k]").forEach(el => el.addEventListener("input", () => setSetting(el.dataset.k, el.type === "checkbox" ? el.checked : +el.value)));
$$("#layerBar .chip").forEach(c => c.onclick = () => setSetting(c.dataset.k, !settings[c.dataset.k]));
$("#depthToggle").onclick = () => setSetting("depth_enabled", !settings.depth_enabled);
$("#classChips").onclick = e => { const b = e.target.closest("[data-c]"); if (!b) return; const id = +b.dataset.c, cur = new Set(settings.classes || []);
  cur.has(id) ? cur.delete(id) : cur.add(id); if (!cur.size) return toast("Keep at least one class"); postNow({classes:[...cur]}); };
const PRESETS = {perf:{process_size:640, depth_interval:4, seg_enabled:false, jpeg_quality:65}, bal:{process_size:960, depth_interval:2, seg_enabled:true, jpeg_quality:80}, qual:{process_size:1280, depth_interval:1, seg_enabled:true, jpeg_quality:90}};
$$("[data-preset]").forEach(b => b.onclick = () => { postNow(PRESETS[b.dataset.preset]); toast(`${b.textContent} preset applied`); });
function drawer(open){ $("#drawer").classList.toggle("open", open); $("#scrim").classList.toggle("on", open); $("#drawer").setAttribute("aria-hidden", !open); if (open) loadRecordings(); }
$("#setBtn").onclick = () => drawer(true); $("#drawerClose").onclick = () => drawer(false); $("#scrim").onclick = () => drawer(false);
async function loadRecordings(){ const l = await api("/api/recordings"); $("#recList").innerHTML = (Array.isArray(l) && l.length) ? l.map(r => `<li><a href="/recordings/${encodeURIComponent(r.name)}">${r.name}</a> <span class="muted">${r.size_mb} MB</span></li>`).join("") : `<li class="muted">None yet — press ● to record the annotated feed</li>`; }

/* ───────────────────────── source modal ───────────────────────── */
const srcModal = $("#srcModal");
$("#srcBtn").onclick = openSrc;
async function openSrc(){ srcModal.showModal(); $("#srcErr").hidden = true; loadLib(); }
async function loadLib(){
  const d = await api("/api/samples"), cur = st?.source?.name;
  const sect = (title, items, kind) => items.length ? `<h5>${title}</h5>` + items.map(f => `<button data-k="${kind}" data-n="${f.name}" class="${f.name === cur ? "cur" : ""}"><span>${f.name}</span><small>${f.size_mb} MB</small></button>`).join("") : "";
  $("#libList").innerHTML = sect("SAMPLES", d.samples || [], "samples") + sect("YOUR UPLOADS", d.uploads || [], "uploads") || `<p class="muted">No videos yet — upload one.</p>`;
}
$("#libList").onclick = e => { const b = e.target.closest("button"); if (b) setSource({type:b.dataset.k, name:b.dataset.n}); };
async function setSource(body){
  const r = await api("/api/source", body);
  if (r.ok) { srcModal.close(); if (r.state) onState(r.state); toast("Source loaded"); history.clear?.(); resetClientCharts(); }
  else { const e = $("#srcErr"); e.hidden = false; e.textContent = r.error || "Could not open source"; }
}
function resetClientCharts(){ [chPerf, chRisk, chDist].forEach(c => { c.data.datasets.forEach(d => d.data = arr()); c.update("none"); }); }
$$("#srcTabs .tab").forEach(t => t.onclick = () => { $$("#srcTabs .tab").forEach(x => x.classList.toggle("on", x === t)); $$(".tabpane").forEach(p => p.hidden = p.dataset.p !== t.dataset.t); $("#srcErr").hidden = true; });
$("#startCam").onclick = () => setSource({type:"camera", index:+$("#camIdx").value});
$("#startRtsp").onclick = () => setSource({type:"rtsp", url:$("#rtspUrl").value});

// upload
function upload(file){
  if (!file) return;
  const prog = $("#upProg"); prog.hidden = false; $("i", prog).style.width = "0";
  if (!srcModal.open) { toast(`Uploading ${file.name}…`); }
  const x = new XMLHttpRequest(), fd = new FormData(); fd.append("file", file);
  x.upload.onprogress = e => { if (e.lengthComputable) $("i", prog).style.width = (e.loaded / e.total * 100) + "%"; };
  x.onload = () => { prog.hidden = true; let r = {}; try { r = JSON.parse(x.responseText); } catch {}
    if (r.ok) { if (srcModal.open) srcModal.close(); toast(`Analysing ${r.name}`); resetClientCharts(); } else { toast(r.error || "Upload failed"); const e = $("#srcErr"); e.hidden = false; e.textContent = r.error || "Upload failed"; } };
  x.onerror = () => { prog.hidden = true; toast("Upload failed"); };
  x.open("POST", "/api/upload"); x.send(fd);
}
$("#fileIn").onchange = e => upload(e.target.files[0]);
const dz = $("#dropzone");
["dragenter","dragover"].forEach(n => dz.addEventListener(n, e => { e.preventDefault(); dz.classList.add("over"); }));
["dragleave","drop"].forEach(n => dz.addEventListener(n, e => { e.preventDefault(); dz.classList.remove("over"); }));
dz.addEventListener("drop", e => upload(e.dataTransfer.files[0]));
let dragDepth = 0;
addEventListener("dragenter", e => { if (e.dataTransfer?.types?.includes("Files")) { dragDepth++; vwrap.classList.add("dragging"); } });
addEventListener("dragleave", () => { if (--dragDepth <= 0) { dragDepth = 0; vwrap.classList.remove("dragging"); } });
addEventListener("dragover", e => e.preventDefault());
addEventListener("drop", e => { e.preventDefault(); dragDepth = 0; vwrap.classList.remove("dragging"); if (e.target.closest?.("#dropzone")) return; const f = e.dataTransfer?.files?.[0]; if (f && f.type.startsWith("video")) upload(f); });

// browser webcam
let camStream = null, camBusy = false, camTimer;
async function startCam(){
  if (!navigator.mediaDevices?.getUserMedia) { const e = $("#srcErr"); e.hidden = false; e.textContent = "Camera needs a secure context — open the app via http://localhost:5000 or HTTPS."; return; }
  try { camStream = await navigator.mediaDevices.getUserMedia({video:{width:{ideal:960}, height:{ideal:540}, facingMode:"environment"}, audio:false}); }
  catch (err) { const e = $("#srcErr"); e.hidden = false; e.textContent = "Camera permission denied or unavailable."; return; }
  const v = $("#camVid"); v.srcObject = camStream; await v.play();
  const r = await api("/api/source", {type:"browser"}); if (!r.ok) return stopCam();
  onState(r.state); srcModal.close(); toast("Webcam streaming");
  const cv = document.createElement("canvas"), cx = cv.getContext("2d");
  const tick = async () => {
    if (!camStream) return;
    if (!camBusy && v.videoWidth) {
      camBusy = true; const sc = Math.min(1, 960 / v.videoWidth); cv.width = v.videoWidth * sc; cv.height = v.videoHeight * sc; cx.drawImage(v, 0, 0, cv.width, cv.height);
      const blob = await new Promise(res => cv.toBlob(res, "image/jpeg", .75));
      try { await fetch("/api/frame", {method:"POST", body:blob}); } catch {}
      camBusy = false;
    }
    camTimer = setTimeout(tick, 30);
  };
  tick();
}
function stopCam(){ clearTimeout(camTimer); camStream?.getTracks().forEach(t => t.stop()); camStream = null; }
$("#startBrowserCam").onclick = startCam;

/* ───────────────────────── help + keyboard ───────────────────────── */
$("#helpBtn").onclick = () => $("#helpModal").showModal();
addEventListener("keydown", e => {
  if (e.target.matches("input[type=text],input[type=number],textarea") || e.ctrlKey || e.metaKey || e.altKey) return;
  const k = e.key, L = {b:"show_boxes", i:"show_info", t:"show_trails", l:"show_lanes", g:"show_seg", h:"show_hud", w:"show_banner"};
  if (k === " " && e.target.tagName !== "BUTTON") { e.preventDefault(); $("#playBtn").click(); }
  else if (k === ".") $("#stepBtn").click();
  else if (k === "Home") $("#restartBtn").click();
  else if (k === "ArrowRight" || k === "ArrowLeft") { if (e.target === sc) return; if (st?.total_frames) { const d = (k === "ArrowRight" ? 5 : -5) * st.src_fps / st.total_frames; ctl({action:"seek", pos: clamp((st.progress || 0) + d, 0, 1)}); } }
  else if (k === "?" ) $("#helpBtn").click();
  else if (k === "Escape") { if (selected !== null) select(null); drawer(false); }
  else if ("sSrRfFmMcCoO".includes(k)) ({s:()=>$("#snapBtn").click(), r:()=>$("#recBtn").click(), f:toggleFS, m:()=>$("#soundBtn").click(), c:()=>drawer(!$("#drawer").classList.contains("open")), o:openSrc})[k.toLowerCase()]();
  else if (L[k.toLowerCase()]) setSetting(L[k.toLowerCase()], !settings[L[k.toLowerCase()]]);
});

/* ───────────────────────── boot ───────────────────────── */
$("#events").addEventListener("click", () => {});
api("/api/state").then(s => { if (s.source) { onState(s); onEvents(s.events || []); } });
connect();
})();

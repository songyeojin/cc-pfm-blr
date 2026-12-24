/* 보고 자료 페이지: 암호화된 data.bin 을 비밀번호로 풀어서 보여줍니다.
   내용은 이 파일이나 저장소에 없고, 비밀번호를 아는 사람의 브라우저 안에서만 풀립니다. */

const ITER = 600000;            // 비밀번호 → 열쇠 변환 반복 횟수 (tools/encrypt.mjs 와 같아야 함)
const DATA_URL = "data.bin?v=3";
const PASS_KEY = "report-pass";

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const uniq = (a) => [...new Set(a.filter((x) => x !== undefined && x !== ""))];
const num = (s) => Number(String(s).replace(/,/g, ""));
const isNum = (s) => /^-?\d[\d,]*$/.test(String(s));
const fmt = (s) => (isNum(s) ? num(s).toLocaleString("ko-KR") : s);

/* ── 잠금 풀기 ── */
const dataPromise = fetch(DATA_URL, { cache: "no-cache" }).then((r) => {
  if (!r.ok) throw new Error("load");
  return r.arrayBuffer();
});

async function decrypt(buf, pass) {
  const b = new Uint8Array(buf);
  if (String.fromCharCode(...b.slice(0, 4)) !== "LCK1") throw new Error("format");
  const salt = b.slice(4, 20), iv = b.slice(20, 32), ct = b.slice(32);
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(pass), "PBKDF2", false, ["deriveKey"]);
  const key = await crypto.subtle.deriveKey({ name: "PBKDF2", salt, iterations: ITER, hash: "SHA-256" }, base, { name: "AES-GCM", length: 256 }, false, ["decrypt"]);
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, ct);
  return JSON.parse(new TextDecoder().decode(plain));
}

async function unlock(pass, remember, silent) {
  const btn = $("unlockBtn"), msg = $("lockMsg");
  btn.disabled = true; btn.textContent = "여는 중…"; msg.textContent = "";
  try {
    const data = await decrypt(await dataPromise, pass);
    (remember ? localStorage : sessionStorage).setItem(PASS_KEY, pass);
    start(data);
  } catch (e) {
    localStorage.removeItem(PASS_KEY); sessionStorage.removeItem(PASS_KEY);
    if (!silent) {
      msg.textContent = e.name === "OperationError" ? "비밀번호가 맞지 않아요." :
        !window.crypto?.subtle ? "이 브라우저에서는 열 수 없어요. 크롬, 엣지, 사파리 최신 버전으로 열어 주세요." :
        "자료를 불러오지 못했어요. 인터넷 연결을 확인하고 다시 눌러 주세요.";
      $("pass").select();
    }
  } finally {
    btn.disabled = false; btn.textContent = "열기";
  }
}

$("lockForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const pass = $("pass").value.trim();
  if (pass) unlock(pass, $("remember").checked);
});
$("lockBtn").addEventListener("click", () => {
  localStorage.removeItem(PASS_KEY); sessionStorage.removeItem(PASS_KEY);
  location.replace(location.pathname);
});
const saved = sessionStorage.getItem(PASS_KEY) || localStorage.getItem(PASS_KEY);
if (saved) unlock(saved, !!localStorage.getItem(PASS_KEY), true);

/* ── 공통 ── */
let D = null;
const F = {
  tasks: { stage: null, part: "", prio: "", kind: "", q: "" },
  gantt: { stage: "", prio: "", q: "" },
  partners: { channel: "", pet: "", q: "", sort: "members" },
  plan: { cat: "", how: "", q: "" },
};

const STATUS_CLS = { 대기: "todo", 미착수: "todo", 미점검: "todo", "진행 중": "doing", 진행중: "doing", 보류: "hold", "재시험 / 보류": "hold", 완료: "done", 적합: "done", 제외: "skip" };
const chip = (t, cls) => `<span class="chip ${cls || STATUS_CLS[t] || ""}">${esc(t)}</span>`;
const PRIO_CLS = { 핵심: "p-core", 실행: "p-run", 선택: "p-opt" };
const KIND_CLS = { 신규: "k-new", 보완: "k-fix", 복합: "k-mix", "상태 상충": "k-warn", "제품 맞춤": "k-fit", 일치: "k-same", 기존: "k-old" };

// [수수료] 같은 머리말은 꼬리표, 주소는 링크로
function rich(s) {
  return esc(s)
    .replace(/\[([^\]\n]{1,12})\]/g, '<span class="tag">$1</span>')
    .replace(/https?:\/\/[^\s<]+/g, (u) => `<a href="${u}" target="_blank" rel="noopener noreferrer">${u}</a>`);
}
function mark(s, q) {
  const t = esc(s);
  if (!q) return t;
  const re = new RegExp(esc(q).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi");
  return t.replace(re, (m) => `<mark>${m}</mark>`);
}
const wk = (n) => (n === "" || n === undefined ? "" : +n < 0 ? `${n}주` : +n === 0 ? "런칭 주" : `+${n}주`);
const dd = (n) => (n === "" || n === undefined ? "" : +n < 0 ? `D${n}` : +n === 0 ? "D-DAY" : `D+${n}`);
const desc = (label, html) => `<p class="desc"><span class="lbl">${esc(label)}</span><span class="val">${html}</span></p>`;
const select = (id, label, opts, cur) =>
  `<label class="fld"><span>${esc(label)}</span><select id="${id}"><option value="">전체</option>${opts.map((o) => {
    const [v, t] = Array.isArray(o) ? o : [o, o];
    return `<option value="${esc(v)}"${v === cur ? " selected" : ""}>${esc(t)}</option>`;
  }).join("")}</select></label>`;
const search = (id, ph, cur) => `<label class="fld grow"><span>검색</span><input id="${id}" type="search" placeholder="${esc(ph)}" value="${esc(cur)}"></label>`;

function start(data) {
  D = data;
  document.title = D.title || "보고 자료";
  $("lock").hidden = true;
  $("app").hidden = false;
  $("title").textContent = D.title;
  $("meta").innerHTML = `자료 기준 <b>${esc(D.asOf)}</b> · 런칭일 <b>${esc(D.launch)}</b>`;
  $("foot").textContent = "엑셀 보고 자료를 그대로 옮긴 화면입니다. 원본이 바뀌면 다시 반영해야 합니다.";
  $("tabs").innerHTML = D.tabs.map((t) => `<button type="button" class="tab" role="tab" data-tab="${t.id}">${esc(t.name)}</button>`).join("");
  $("tabs").addEventListener("click", (e) => {
    const b = e.target.closest(".tab");
    if (b) go(b.dataset.tab);
  });
  window.addEventListener("hashchange", () => show(location.hash.slice(1)));
  show(location.hash.slice(1));
}

function go(id) {
  history.replaceState(null, "", "#" + id);
  show(id);
  scrollTo({ top: 0 });
}

function show(id) {
  const [tid, sub] = (id || "").split("-");
  const tab = D.tabs.find((t) => t.id === tid) || D.tabs[0];
  if (tab.id === "tasks" && sub) F.tasks.stage = sub === "all" ? "" : stageList().find((x) => x.startsWith(sub)) ?? F.tasks.stage;
  document.querySelectorAll(".tab").forEach((b) => b.setAttribute("aria-selected", b.dataset.tab === tab.id));
  const bar = $("tabs"), cur = bar.querySelector('[aria-selected="true"]');
  if (cur.offsetLeft < bar.scrollLeft || cur.offsetLeft + cur.offsetWidth > bar.scrollLeft + bar.clientWidth) bar.scrollLeft = cur.offsetLeft - 16;
  const v = $("view");
  v.dataset.tab = tab.id;
  const head = `<div class="tab-head"><h2>${esc(tab.title && tab.title !== D.title ? tab.title : tab.name)}</h2></div>`;
  const R = { tasks: renderTasks, gantt: renderGantt, partners: renderPartners, plan: renderPlan };
  v.innerHTML = head + `<div id="tabBody"></div>`;
  (R[tab.id] || renderBlocksTab)(tab, $("tabBody"));
}

/* ── 표·메모·숫자 카드 (런칭 현황, 타임라인, 제품 점검) ── */
function cellText(v) { return typeof v === "string" ? v : v.t; }
function cellHTML(v, col, b) {
  const t = cellText(v);
  if (t === "") return `<span class="empty">–</span>`;
  if (typeof v === "object" && v.href) return `<a href="${esc(v.href)}" target="_blank" rel="noopener noreferrer">${esc(t)} ↗</a>`;
  if (b.weeks && col === b.columns[0] && isNum(t)) return `<b>${esc(wk(t))}</b>`;
  if (b.weeks && col === "런칭일 기준") return esc(t);
  if (STATUS_CLS[t]) return chip(t);
  if (b.progress && col === "완료율") {
    const p = Math.max(0, Math.min(100, parseFloat(t) || 0));
    return `<span class="pbar"><i style="width:${p}%"></i></span><span class="pnum">${esc(/%$/.test(t) ? t : p + "%")}</span>`;
  }
  return esc(fmt(t)).replace(/\n/g, "<br>");
}
function tableBlock(b) {
  const numeric = b.columns.map((c, i) => i > 0 && b.rows.every((r) => { const t = cellText(r[i]); return t === "" || isNum(t) || /^\d+%$/.test(t) || t === "미정"; }));
  const tr = (r, cls) => `<tr class="${cls || ""}${b.weeks && cellText(r[0]) === "0" ? " launch" : ""}">${r.map((v, i) =>
    `<${i === 0 ? "th scope=\"row\"" : "td"} class="${numeric[i] ? "num" : ""}${b.progress && b.columns[i] === "완료율" ? " prog" : ""}">${cellHTML(v, b.columns[i], b)}</${i === 0 ? "th" : "td"}>`).join("")}</tr>`;
  return `<section class="block">${b.title ? `<h3>${esc(b.title)}</h3>` : ""}
    <div class="tbl-wrap"><table class="tbl${b.weeks ? " weeks" : ""}">
      <thead><tr>${b.columns.map((c, i) => `<th class="${numeric[i] ? "num" : ""}">${esc(c)}</th>`).join("")}</tr></thead>
      <tbody>${b.rows.map((r) => tr(r)).join("")}</tbody>
      ${b.total ? `<tfoot>${tr(b.total, "total")}</tfoot>` : ""}
    </table></div></section>`;
}
function notesBlock(b) {
  const items = (b.items || []).filter(Boolean);
  return items.length ? `<section class="block notes"><ul>${items.map((t) => `<li>${rich(t)}</li>`).join("")}</ul></section>` : "";
}
function kpisBlock(b) {
  return `<section class="block">${b.title ? `<h3>${esc(b.title)}</h3>` : ""}<div class="kpis">${b.items.map((k) =>
    `<div class="kpi"><span class="kpi-label">${esc(k.label)}</span><b class="kpi-value${String(k.value).length > 10 ? " long" : ""}">${k.value === "" ? '<span class="empty">–</span>' : esc(fmt(k.value))}</b>${k.sub ? `<span class="kpi-sub">${esc(k.sub)}</span>` : ""}</div>`).join("")}</div></section>`;
}
function blocksHTML(blocks) {
  return blocks.map((b) => (b.type === "table" ? tableBlock(b) : b.type === "notes" ? notesBlock(b) : b.type === "kpis" ? kpisBlock(b) : "")).join("");
}
function renderBlocksTab(tab, el) { el.innerHTML = blocksHTML(tab.blocks || []); }

/* ── 전체 체크 ── */
const stageList = () => uniq(D.tasks.map((t) => t.stage)).sort();
function taskMatch(t, f) {
  const q = f.q.toLowerCase();
  return (!f.stage || t.stage === f.stage) && (!f.part || t.part === f.part) && (!f.prio || t.prio === f.prio) &&
    (!f.kind || t.kind === f.kind) &&
    (!q || [t.item, t.done, t.memo, t.part, t.sub, t.owner, t.channel].join(" ").toLowerCase().includes(q));
}
// 런칭 단계 탭: 엑셀 "분야별 진행 상황" 표의 대상·완료율·핵심 잔여·완료 기준을 함께 보여 줌
function stageRow(stage) {
  const b = D.tabs.find((t) => t.id === "overview").blocks.find((x) => x.progress && x.columns[0] === "분야");
  const r = stage ? b.rows.find((x) => cellText(x[0]) === stage) : b.total;
  const col = (name) => (r ? cellText(r[b.columns.indexOf(name)]) : "");
  return { total: col("대상"), rate: col("완료율"), core: col("핵심 잔여"), goal: stage ? col("분야별 완료 기준") : "" };
}
function stageKey(stage) { return stage ? stage.slice(0, 2) : "all"; }
function renderTasks(tab, el) {
  const f = F.tasks;
  if (f.stage === null) f.stage = stageList()[0];
  el.innerHTML = `<div class="stabs" id="sTabs" role="tablist" aria-label="런칭 단계"></div>
    <section class="spanel" id="sPanel">
      <div class="spanel-head" id="sHead"></div>
      <div class="filters">
        <span id="fPartBox"></span>
        ${select("fPrio", "우선도", ["핵심", "실행", "선택"].filter((p) => D.tasks.some((t) => t.prio === p)), f.prio)}
        ${select("fKind", "반영 구분", uniq(D.tasks.map((t) => t.kind)), f.kind)}
        ${search("fQ", "업무 이름, 완료 기준, 담당", f.q)}
      </div>
      <p class="legend">우선도 ${chip("핵심", "p-core")} 다음 단계 전에 꼭 확인 ${chip("실행", "p-run")} 일반 업무 ${chip("선택", "p-opt")} 채널·계약에 따라 결정</p>
      <div id="tList"></div>
    </section>`;
  $("sTabs").addEventListener("click", (e) => {
    const b = e.target.closest(".stab");
    if (!b || b.dataset.stage === f.stage) return;
    f.stage = b.dataset.stage;
    history.replaceState(null, "", "#tasks-" + stageKey(f.stage));
    renderTaskList();
    const top = $("sTabs").getBoundingClientRect().top;
    if (top < 50) scrollBy({ top: top - 56 });
  });
  bindFilters(f, { fPrio: "prio", fKind: "kind", fQ: "q" }, renderTaskList);
  renderTaskList();
}
function renderTaskList() {
  const f = F.tasks;
  const filtering = !!(f.part || f.prio || f.kind || f.q);
  // 단계 탭 (검색·거르기 중이면 탭마다 맞는 개수)
  const tabs = [...stageList(), ""];
  $("sTabs").innerHTML = tabs.map((st) => {
    const all = D.tasks.filter((t) => !st || t.stage === st);
    const n = filtering ? all.filter((t) => taskMatch(t, { ...f, stage: st })).length : all.length;
    const no = st ? st.slice(0, 2) : "", name = st ? st.slice(3) : "전체";
    return `<button type="button" class="stab${filtering && !n ? " zero" : ""}" role="tab" data-stage="${esc(st)}" aria-selected="${st === f.stage}">
      <span class="stab-top"><span class="stab-no">${no || "ALL"}</span><span class="stab-n">${n}</span></span><span class="stab-name">${esc(name)}</span></button>`;
  }).join("");
  const bar = $("sTabs"), cur = bar.querySelector('[aria-selected="true"]');
  if (cur && (cur.offsetLeft < bar.scrollLeft || cur.offsetLeft + cur.offsetWidth > bar.scrollLeft + bar.clientWidth)) bar.scrollLeft = cur.offsetLeft - 24;

  // 단계 머리말
  const st = stageRow(f.stage), rate = parseFloat(st.rate) || 0;
  $("sHead").innerHTML = `<div class="spanel-title">${f.stage ? `<span class="spanel-no">${esc(f.stage.slice(0, 2))}</span>` : ""}<h3>${esc(f.stage ? f.stage.slice(3) : "전체 단계")}</h3></div>
    ${st.goal ? `<p class="spanel-goal"><span class="lbl">완료 기준</span>${esc(st.goal)}</p>` : ""}
    <div class="spanel-stats">
      <span><b>${esc(st.total)}</b>개 업무</span>
      <span>핵심 잔여 <b>${esc(st.core)}</b></span>
      <span class="spanel-rate">완료율 <span class="pbar"><i style="width:${rate}%"></i></span><b>${esc(st.rate)}</b></span>
    </div>`;

  // 부문 (이 단계에 있는 것만)
  const parts = uniq(D.tasks.filter((t) => !f.stage || t.stage === f.stage).map((t) => t.part));
  if (f.part && !parts.includes(f.part)) f.part = "";
  $("fPartBox").outerHTML = `<span id="fPartBox" class="fld-box">${select("fPart", "부문", parts, f.part)}</span>`;
  bindFilters(f, { fPart: "part" }, renderTaskList);

  // 목록 (엑셀 순서 그대로)
  const list = D.tasks.filter((t) => taskMatch(t, f));
  const groups = new Map();
  list.forEach((t) => (groups.get(t.stage) || groups.set(t.stage, []).get(t.stage)).push(t));
  const count = filtering ? `<p class="count">조건에 맞는 업무 ${list.length}개</p>` : "";
  $("tList").innerHTML = count + (!list.length ? `<p class="empty-msg">조건에 맞는 업무가 없어요.</p>` :
    f.stage ? `<div class="cards">${list.map((t) => taskCard(t, f.q)).join("")}</div>` :
    [...groups].map(([stage, items]) => `
    <section class="group"><h3>${esc(stage)} <span>${items.length}개 · 핵심 ${items.filter((t) => t.prio === "핵심").length}</span></h3>
    <div class="cards">${items.map((t) => taskCard(t, f.q)).join("")}</div></section>`).join(""));
}
function taskCard(t, q) {
  return `<article class="card task">
    <div class="card-main">
      <div class="card-top">${t.prio ? chip(t.prio, PRIO_CLS[t.prio]) : ""}<span class="crumb">${esc([t.part, t.sub].filter(Boolean).join(" · "))}</span>${t.kind && t.kind !== "기존" ? chip(t.kind, KIND_CLS[t.kind]) : ""}</div>
      <h4>${mark(t.item, q)}</h4>
      ${t.done ? desc("완료 기준", mark(t.done.replace(/\s*\n\s*/g, " "), q)) : ""}
      ${t.memo ? desc("메모", rich(t.memo)) : ""}
    </div>
    <div class="card-side">
      ${t.sw !== undefined ? `<div class="when"><b>${esc(wk(t.sw))}${t.ew !== t.sw ? ` → ${esc(wk(t.ew))}` : ""}</b><span>${esc(dd(t.sd))}${t.ed ? ` ~ ${esc(dd(t.ed))}` : ""}</span></div>` : ""}
      <div class="side-row">${chip(t.status)}${t.owner ? `<span class="who">담당 ${esc(t.owner)}</span>` : ""}</div>
      ${t.channel ? `<div class="side-row muted">${esc(t.channel)}</div>` : ""}
      ${t.refRow ? `<button type="button" class="ref" data-row="${t.refRow}">플랜 ${esc(t.ref)}번 보기${t.orig ? ` · 원본 ${esc(t.orig)}` : ""}</button>` : ""}
    </div>
  </article>`;
}

function bindFilters(f, map, rerender) {
  Object.entries(map).forEach(([id, key]) => {
    const el = $(id);
    let timer;
    const apply = () => { f[key] = el.value.trim(); rerender(); };
    if (el.tagName === "INPUT") el.addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(apply, 150); });
    else el.addEventListener("change", apply);
  });
}

// 플랜 번호를 누르면 플랜 대조의 해당 줄로
$("view").addEventListener("click", (e) => {
  const b = e.target.closest(".ref");
  if (!b) return;
  Object.assign(F.plan, { cat: "", how: "", q: "" });
  go("plan");
  const row = document.querySelector(`[data-sheet-row="${b.dataset.row}"]`);
  if (row) { row.scrollIntoView({ block: "center" }); row.classList.add("flash"); }
});

/* ── 업무별 일정 (막대) ── */
function renderGantt(tab, el) {
  const f = F.gantt;
  el.innerHTML = `${notesBlock({ items: tab.notes })}<div class="filters">
      ${select("gStage", "런칭 단계", stageList(), f.stage)}
      ${select("gPrio", "우선도", ["핵심", "실행", "선택"], f.prio)}
      ${search("gQ", "업무 이름", f.q)}
    </div>
    <p class="legend">막대 색 ${chip("핵심", "p-core")} ${chip("실행", "p-run")} ${chip("선택", "p-opt")} · 세로 강조선은 런칭 주</p>
    <div id="gList"></div>`;
  bindFilters(f, { gStage: "stage", gPrio: "prio", gQ: "q" }, renderGanttList);
  renderGanttList();
}
function renderGanttList() {
  const f = F.gantt;
  const all = D.tasks.filter((t) => t.sw !== undefined && t.ew !== undefined);
  const lo = Math.min(...all.map((t) => +t.sw)), hi = Math.max(...all.map((t) => +t.ew));
  const weeks = Array.from({ length: hi - lo + 1 }, (_, i) => lo + i);
  const list = D.tasks.filter((t) => taskMatch(t, { stage: f.stage, part: "", prio: f.prio, kind: "", q: f.q }));
  const cols = `grid-template-columns: var(--gname) repeat(${weeks.length}, minmax(var(--gcol), 1fr)); min-width: calc(var(--gname) + ${weeks.length} * var(--gcol))`;
  const dcol = weeks.indexOf(0) + 2;
  const groups = new Map();
  list.forEach((t) => (groups.get(t.stage) || groups.set(t.stage, []).get(t.stage)).push(t));
  const head = `<div class="g-row g-head" style="${cols}"><div class="g-name">업무</div>${weeks.map((w) => `<div class="g-wk${w === 0 ? " d" : ""}">${w === 0 ? "D" : w > 0 ? "+" + w : w}</div>`).join("")}</div>`;
  const rows = [...groups].map(([stage, items]) => `<div class="g-group">${esc(stage)} <span>${items.length}</span></div>` + items.map((t) => {
    const has = t.sw !== undefined && t.ew !== undefined;
    const s = has ? Math.min(+t.sw, +t.ew) - lo + 2 : 0, e = has ? Math.max(+t.sw, +t.ew) - lo + 3 : 0;
    return `<div class="g-row" style="${cols}">
      <div class="g-name" title="${esc(t.item)}">${mark(t.item, f.q)}</div>
      <i class="g-d" style="grid-column:${dcol}"></i>
      ${has ? `<i class="g-bar ${PRIO_CLS[t.prio] || ""}" style="grid-column:${s} / ${e}" title="${esc(`${wk(t.sw)} ~ ${wk(t.ew)} · ${dd(t.sd)} ~ ${dd(t.ed)}`)}"></i>` : `<span class="g-none">일정 미정</span>`}
    </div>`;
  }).join("")).join("");
  $("gList").innerHTML = `<p class="count">${list.length}개 업무 · ${wk(lo)} ~ ${wk(hi)}</p>` +
    (list.length ? `<div class="gantt">${head}${rows}</div>` : `<p class="empty-msg">조건에 맞는 업무가 없어요.</p>`);
}

/* ── 제휴 후보 ── */
function renderPartners(tab, el) {
  const f = F.partners;
  const channels = uniq(D.partners.map((p) => p.channel));
  el.innerHTML = `${notesBlock({ items: tab.notes })}
    <div class="seg-row" id="pChannel">${[["", "전체", D.partners.length], ...channels.map((c) => [c, c, D.partners.filter((p) => p.channel === c).length])]
      .map(([v, t, n]) => `<button type="button" data-v="${esc(v)}" aria-pressed="${f.channel === v}">${esc(t)} <span>${n}</span></button>`).join("")}</div>
    <div class="filters">
      ${select("pPet", "반려 유형", uniq(D.partners.map((p) => p.pet)), f.pet)}
      <label class="fld"><span>정렬</span><select id="pSort"><option value="members"${f.sort === "members" ? " selected" : ""}>회원·구독자 많은 순</option><option value="src"${f.sort === "src" ? " selected" : ""}>원본 순서</option></select></label>
      ${search("pQ", "이름, 검색어, 분야, 견적", f.q)}
    </div>
    <div id="pList"></div>`;
  $("pChannel").addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    f.channel = b.dataset.v;
    $("pChannel").querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", x === b));
    renderPartnerList();
  });
  bindFilters(f, { pPet: "pet", pSort: "sort", pQ: "q" }, renderPartnerList);
  renderPartnerList();
}
function renderPartnerList() {
  const f = F.partners, q = f.q.toLowerCase();
  let list = D.partners.filter((p) => (!f.channel || p.channel === f.channel) && (!f.pet || p.pet === f.pet) &&
    (!q || [p.name, p.keyword, p.size, p.grade, p.note, p.state].join(" ").toLowerCase().includes(q)));
  if (f.sort === "members") list = [...list].sort((a, b) => (num(b.members) || 0) - (num(a.members) || 0));
  const C = [
    ["channel", "채널"], ["name", "이름 / 계정"], ["pet", "반려 유형"], ["members", "회원·구독자"], ["size", "크기 / 품종 / 분류"],
    ["keyword", "검색어 / 분야"], ["grade", "등급 / 반응 / 견적"], ["state", "섭외 상태"], ["price", "제안 단가(원)"], ["note", "협의 메모"],
  ].filter(([k]) => D.partners.some((p) => p[k]));
  const td = (p, k) => {
    const v = p[k] || "";
    if (!v) return `<span class="empty">–</span>`;
    if (k === "name") return p.link ? `<a href="${esc(p.link)}" target="_blank" rel="noopener noreferrer">${mark(v, f.q)} ↗</a>` : mark(v, f.q);
    if (k === "members" || k === "price") return esc(fmt(v));
    if (k === "channel") return chip(v, "ch");
    return mark(v, f.q).replace(/\n/g, "<br>");
  };
  $("pList").innerHTML = `<p class="count">${list.length}곳</p>` + (list.length ? `<div class="tbl-wrap"><table class="tbl partners">
      <thead><tr>${C.map(([k, t]) => `<th class="${k === "members" || k === "price" ? "num" : ""}">${esc(t)}</th>`).join("")}<th>원본</th></tr></thead>
      <tbody>${list.map((p) => `<tr>${C.map(([k, t]) => `<td data-label="${esc(t)}" class="c-${k}${k === "members" || k === "price" ? " num" : ""}${p[k] ? "" : " is-empty"}">${td(p, k)}</td>`).join("")}
        <td data-label="원본" class="c-src">${p.srcHref ? `<a href="${esc(p.srcHref)}" target="_blank" rel="noopener noreferrer">${esc(p.srcTab || "")} ${esc(p.srcRow || "")} ↗</a>` : esc([p.srcTab, p.srcRow].filter(Boolean).join(" "))}</td></tr>`).join("")}</tbody>
    </table></div>` : `<p class="empty-msg">조건에 맞는 후보가 없어요.</p>`);
}

/* ── 플랜 대조 ── */
function renderPlan(tab, el) {
  const f = F.plan;
  el.innerHTML = `${notesBlock({ items: tab.notes })}<div class="filters">
      ${select("qCat", "분류", uniq(D.plan.map((p) => p.cat)), f.cat)}
      ${select("qHow", "반영 방식", uniq(D.plan.map((p) => p.how)), f.how)}
      ${search("qQ", "플랜 항목, 연결된 업무, 조건", f.q)}
    </div><div id="qList"></div>`;
  bindFilters(f, { qCat: "cat", qHow: "how", qQ: "q" }, renderPlanList);
  renderPlanList();
}
function renderPlanList() {
  const f = F.plan, q = f.q.toLowerCase();
  const list = D.plan.filter((p) => (!f.cat || p.cat === f.cat) && (!f.how || p.how === f.how) &&
    (!q || [p.item, p.linked, p.detail, p.cond, p.memo, p.media].join(" ").toLowerCase().includes(q)));
  $("qList").innerHTML = `<p class="count">${list.length}개 항목</p>` + (list.length ? `<div class="cards">${list.map((p) => `
    <article class="card plan" data-sheet-row="${p.sheetRow}">
      <div class="card-main">
        <div class="card-top"><span class="crumb">원본 ${esc(p.src)} · ${esc([p.cat, p.media].filter(Boolean).join(" · "))}</span>${p.how ? chip(p.how, KIND_CLS[p.how]) : ""}${p.orig ? chip("원본 " + p.orig, STATUS_CLS[p.orig]) : ""}</div>
        <h4>${mark(p.item || p.linked, f.q)}</h4>
        ${p.linked && p.item ? desc("연결된 실행 항목", mark(p.linked, f.q)) : ""}
        ${p.detail ? desc("세부 내용", rich(p.detail)) : ""}
        ${p.cond ? desc("조건 및 확인 사항", rich(p.cond)) : ""}
        ${p.memo ? desc("참고 메모", rich(p.memo)) : ""}
      </div>
      ${p.srcHref ? `<div class="card-side"><a class="src" href="${esc(p.srcHref)}" target="_blank" rel="noopener noreferrer">원본 시트 ↗</a></div>` : ""}
    </article>`).join("")}</div>` : `<p class="empty-msg">조건에 맞는 항목이 없어요.</p>`);
}

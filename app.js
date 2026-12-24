/* 보고 자료 페이지: 암호화된 data.bin 을 비밀번호로 풀어서 보여줍니다.
   내용은 이 파일이나 저장소에 없고, 비밀번호를 아는 사람의 브라우저 안에서만 풀립니다. */

const ITER = 600000;            // 비밀번호 → 열쇠 변환 반복 횟수 (tools/encrypt.mjs 와 같아야 함)
const DATA_URL = "data.bin?v=7";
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
  tasks: { stage: null, cols: {} },
  gantt: { stage: "", prio: "", q: "" },
  partners: { channel: "", pet: "", q: "", sort: "members" },
  plan: { cat: "", how: "", q: "" },
};

const STATUS_CLS = { 대기: "todo", 미착수: "todo", 미점검: "todo", "진행 중": "doing", 진행중: "doing", 보류: "hold", "재시험 / 보류": "hold", 완료: "done", 적합: "done", 제외: "skip" };
const chip = (t, cls) => `<span class="chip ${cls || STATUS_CLS[t] || ""}">${esc(t)}</span>`;
const PRIO_CLS = { 핵심: "p-core", 실행: "p-run", 선택: "p-opt" };
const KIND_CLS = { 신규: "k-new", 보완: "k-fix", 복합: "k-mix", "상태 상충": "k-warn", "제품 맞춤": "k-fit", 일치: "k-same", 기존: "k-old", 추가: "k-add" };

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
// 엑셀 표시 형식 그대로: 전체 체크 "18주 전 / 런칭일 / 후 1주", 주차별 타임라인 "… / 출시 후 1주"
const wk = (n) => (n === "" || n === undefined ? "" : +n < 0 ? `${-n}주 전` : +n === 0 ? "런칭일" : `후 ${n}주`);
const wkTL = (n) => (n === "" || n === undefined ? "" : +n < 0 ? `${-n}주 전` : +n === 0 ? "런칭일" : `출시 후 ${n}주`);
const dd = (n) => (n === "" || n === undefined ? "" : +n < 0 ? `D${n}` : +n === 0 ? "D-DAY" : `D+${n}`);
const desc = (label, html) => `<p class="desc"><span class="lbl">${esc(label)}</span><span class="val">${html}</span></p>`;
/* ── 런칭일·오늘: 엑셀 수식 그대로 계산 ──
   런칭 현황 C5(런칭일 입력), E5(=TODAY()), 전체 체크 K·L(시작일·마감일), M(일정),
   업무별 일정 F(기간 점검)를 같은 규칙으로 계산합니다. 런칭일과 상태는 아래 '저장'에서 모두와 나눕니다. */
const LAUNCH_KEY = "report-launch";
const DAY = 86400000;
const dnum = (s) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || ""); return m && +m[1] >= 2000 && +m[1] <= 2099 ? Date.UTC(+m[1], +m[2] - 1, +m[3]) / DAY : null; };
const dstr = (n) => (n === null || n === undefined ? "" : new Date(n * DAY).toISOString().slice(0, 10));
const todayNum = () => { const d = new Date(); return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY; };
let LAUNCH = null;
function setLaunch(s) {
  const n = s ? dnum(s) : null;
  if (s && n === null) return false; // 2000년 이전 등 엑셀에서도 막는 값
  if (n === LAUNCH) return true;
  LAUNCH = n;
  saveLaunch();
  return true;
}

/* ── 상태: 엑셀 전체 체크 G열 목록 그대로. 바꾸면 모든 표가 같이 다시 계산됩니다 ── */
const STATUSES = ["대기", "진행 중", "보류", "완료", "제외"];
const active = (t) => t.status !== "제외"; // 엑셀: 제외는 대상에서 뺌
const rate = (done, total) => (total ? Math.round((done / total) * 100) + "%" : "n.a."); // =IFERROR(완료/대상,"n.a.")

/* ── 저장: 구글 앱스 스크립트의 '스크립트 속성'에 상태·런칭일을 저장해서 모두가 같은 화면을 봅니다.
   시트에는 쓰지 않습니다. 스크립트가 아직 이 기능을 모르면 이 기기에만 저장합니다. ── */
const LOCAL_STATUS_KEY = "report-status";
// mode: wait(불러오는 중) | shared(모두에게 저장) | local(이 기기에만) | offline(연결 안 됨)
const SYNC = { mode: "wait", pending: 0, chain: Promise.resolve(), launchTimer: null, launchWait: false, told: false, canSet: false };
// 입력 칸 값 (재고, 배정 비율 등): 스크립트 버전 4부터 모두에게 저장, 그 전에는 이 기기에만
const VALUES_KEY = "report-values";
let VALS = {};
const localValues = () => { try { return JSON.parse(localStorage.getItem(VALUES_KEY) || "{}") || {}; } catch (e) { return {}; } };
const sameObj = (a, b) => Object.keys(a).length === Object.keys(b).length && Object.keys(a).every((k) => a[k] === b[k]);
const MODE_LABEL = { wait: "불러오는 중…", shared: "모두와 같이 보는 중", local: "이 기기에만 저장 중", offline: "연결 안 됨" };
const canEdit = () => SYNC.mode === "shared" || SYNC.mode === "local";
const launchNote = () => ({ shared: "바꾸면 모두에게 저장됩니다", local: "이 기기에만 저장됩니다", offline: "연결이 안 돼서 지금은 바꿀 수 없어요", wait: "불러오는 중…" }[SYNC.mode]);

async function api(body) {
  const r = await fetch(D.sync.url, { method: "POST", body: JSON.stringify({ ...body, key: D.sync.key }) });
  if (!r.ok) throw new Error("HTTP " + r.status);
  return r.json();
}
function localState() {
  let status = {};
  try { status = JSON.parse(localStorage.getItem(LOCAL_STATUS_KEY) || "{}") || {}; } catch (e) { /* 깨진 값은 무시 */ }
  return { launch: localStorage.getItem(LAUNCH_KEY), status };
}
// 저장된 값 적용: 줄 번호와 항목 이름이 둘 다 맞을 때만 (엑셀이 바뀌어 줄이 밀리면 원래 상태로)
function applyState(state) {
  const vals = SYNC.mode === "shared" && SYNC.canSet ? Object.assign({}, state.values || {}) : localValues();
  const values = !sameObj(vals, VALS);
  VALS = vals;
  let status = values && mergeAdded(); // 전체 체크에 추가한 항목
  for (const t of D.tasks) {
    const o = state.status && state.status[t.row];
    const s = o && o.i === t.item.slice(0, 300) && STATUSES.includes(o.s) ? o.s : t.base;
    if (t.status !== s) { t.status = s; status = true; }
  }
  const L = state.launch === null || state.launch === undefined ? dnum(D.launch) : dnum(state.launch);
  const launch = L !== LAUNCH;
  LAUNCH = L;
  return { status, launch, values };
}
function setMode(m) {
  SYNC.mode = m;
  const el = $("syncState");
  if (el) { el.textContent = MODE_LABEL[m]; el.className = "sync " + m; }
  const msg = $("launchMsg"), inp = $("launchInput");
  if (msg) msg.textContent = launchNote();
  if (inp) inp.disabled = !canEdit();
  document.querySelectorAll("[data-inv], [data-invk]").forEach((el) => (el.disabled = !canEdit()));
  if ($("allocSave")) $("allocSave").textContent = valuesNote();
  if (m === "local" && !SYNC.told) { SYNC.told = true; toast("저장 기능이 연결되기 전이라, 바꾼 내용은 이 기기에만 저장돼요"); }
}
async function pull() {
  if (!D.sync || !D.sync.url) { if (SYNC.mode === "wait") { setMode("local"); rerender(applyState(localState())); } return; }
  if (SYNC.pending) return; // 저장 중에는 다음 기회에
  try {
    const r = await api({ action: "report-get" });
    if (SYNC.pending) return;
    if (r && r.ok && r.state) {
      SYNC.canSet = +r.version >= 4;
      const up = SYNC.canSet ? localToUpload(r.state.values || {}) : null;
      if (up) r.state.values = Object.assign({}, r.state.values, up); // 올리는 동안에도 화면에서 사라지지 않게
      if (SYNC.mode !== "shared") setMode("shared");
      else if ($("allocSave")) $("allocSave").textContent = valuesNote();
      rerender(applyState(r.state));
      if (up) uploadLocal(up);
    }
    else if (SYNC.mode === "wait" || SYNC.mode === "offline") { setMode("local"); rerender(applyState(localState())); } // 스크립트가 옛 버전이거나 키가 다름
  } catch (e) {
    if (SYNC.mode === "wait") setMode("offline");
  }
}
/* 스크립트가 버전 4가 되기 전에 이 기기에만 저장해 둔 값(재고·비율·추가 항목)은 한 번 모두에게 올립니다.
   이미 모두에게 저장된 이름은 그쪽을 따릅니다. 다 올리면 이 기기 사본은 지웁니다. */
function localToUpload(shared) {
  const local = localValues(), up = {};
  for (const n of Object.keys(local)) {
    const v = local[n] == null ? "" : String(local[n]);
    if (!(n in shared) && /^[a-z][a-z0-9:_-]{0,39}$/.test(n) && v.length <= 500) up[n] = v;
  }
  if (Object.keys(up).length) return up;
  if (Object.keys(local).length) localStorage.removeItem(VALUES_KEY); // 남은 것은 모두 이미 저장된 이름
  return null;
}
async function uploadLocal(up) {
  const names = Object.keys(up);
  const res = await Promise.all(names.map((name) => write({ action: "report-set", name, value: up[name] })));
  const failed = {};
  names.forEach((n, i) => { if (!res[i]) failed[n] = up[n]; });
  if (Object.keys(failed).length) localStorage.setItem(VALUES_KEY, JSON.stringify(failed)); // 다음에 다시 올림
  else localStorage.removeItem(VALUES_KEY);
  const n = names.length - Object.keys(failed).length;
  if (n) toast("이 기기에만 있던 입력을 모두에게 저장했어요");
}
// 저장은 한 번에 하나씩 차례로 (빠르게 여러 번 눌러도 순서가 섞이지 않게)
function write(body) {
  SYNC.pending++;
  const run = SYNC.chain.then(async () => {
    try {
      const r = await api(body);
      if (!r || !r.ok) throw new Error((r && r.error) || "save");
      return r;
    } catch (e) { return null; }
  });
  SYNC.chain = run;
  return run.then((r) => {
    SYNC.pending--;
    if (r && r.state && !SYNC.pending) rerender(applyState(r.state)); // 다른 사람이 바꾼 것도 함께 반영
    return !!r;
  });
}
async function saveStatus(t) {
  if (SYNC.mode === "local") {
    const s = localState().status;
    if (t.status === t.base) delete s[t.row]; else s[t.row] = { i: t.item.slice(0, 300), s: t.status };
    localStorage.setItem(LOCAL_STATUS_KEY, JSON.stringify(s));
    toast(`'${t.status}'(으)로 바꿨어요 · 이 기기에만 저장`);
    return true;
  }
  toast("저장 중…");
  const ok = await write({ action: "report-status", row: t.row, item: t.item, status: t.status });
  toast(ok ? `'${t.status}'(으)로 저장했어요` : "저장하지 못했어요. 인터넷 연결을 확인하고 다시 눌러 주세요", !ok);
  return ok;
}
function saveLaunch() {
  const v = LAUNCH === null ? "" : dstr(LAUNCH);
  if (SYNC.mode === "local") { localStorage.setItem(LAUNCH_KEY, v); return; }
  if (SYNC.mode !== "shared") return;
  clearTimeout(SYNC.launchTimer);
  if (!SYNC.launchWait) { SYNC.launchWait = true; SYNC.pending++; } // 날짜를 고르는 동안 불러오기가 덮어쓰지 않게
  SYNC.launchTimer = setTimeout(() => {
    const done = write({ action: "report-launch", launch: LAUNCH === null ? "" : dstr(LAUNCH) });
    SYNC.launchWait = false; SYNC.pending--;
    done.then((ok) => toast(ok ? "런칭일을 저장했어요" : "런칭일을 저장하지 못했어요. 다시 넣어 주세요", !ok));
  }, 700);
}
// 입력 칸 값 저장: 치는 동안은 0.8초 기다렸다가, 칸을 벗어나면 바로
const valTimers = {};
const valuesShared = () => SYNC.mode === "shared" && SYNC.canSet;
const valuesNote = () => (valuesShared() ? "입력하면 모두에게 저장돼요." : SYNC.mode === "shared" ? "재고·비율은 저장 스크립트를 새 버전으로 바꾸기 전까지 이 기기에만 저장돼요." : SYNC.mode === "local" ? "이 기기에만 저장돼요." : "");
function saveValue(name) {
  if (!valuesShared()) {
    const all = localValues();
    all[name] = VALS[name];
    localStorage.setItem(VALUES_KEY, JSON.stringify(all));
    return;
  }
  if (valTimers[name]) clearTimeout(valTimers[name]);
  else SYNC.pending++; // 치는 동안 불러오기가 덮어쓰지 않게
  valTimers[name] = setTimeout(() => flushValue(name), 800);
}
function flushValue(name) {
  if (!valTimers[name]) return;
  clearTimeout(valTimers[name]);
  delete valTimers[name];
  const done = write({ action: "report-set", name, value: VALS[name] });
  SYNC.pending--;
  done.then((ok) => toast(ok ? "저장했어요" : "저장하지 못했어요. 인터넷 연결을 확인하고 다시 넣어 주세요", !ok));
}
function toast(msg, bad) {
  let el = $("toast");
  if (!el) {
    el = document.createElement("div");
    el.id = "toast"; el.setAttribute("role", "status"); el.setAttribute("aria-live", "polite");
    document.body.appendChild(el);
  }
  if (!bad && performance.now() < (toast.badUntil || 0)) return; // 방금 뜬 빨간 안내를 늦게 온 '저장했어요'가 덮지 않게
  toast.badUntil = bad ? performance.now() + 1500 : 0;
  el.textContent = msg;
  el.className = "toast show" + (bad ? " bad" : "");
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => el.classList.remove("show"), bad ? 5000 : 2200);
}
// 전체 체크 M열 "일정"
function sched(t) {
  if (t.status === "제외") return "";
  if (!isNum(t.sd) || !isNum(t.ed)) return "날짜 누락";
  if (+t.ed < +t.sd) return "기간 오류";
  if (t.status === "완료" || LAUNCH === null) return "";
  const T = todayNum(), K = LAUNCH + +t.sd, L = LAUNCH + +t.ed;
  return L < T ? "지연" : L === T ? "오늘 마감" : K <= T ? "작업 기간" : "예정";
}
// 업무별 일정 F열 "기간 점검"
function gcheck(t) {
  if (t.status === "제외") return "";
  if (!isNum(t.sw) || !isNum(t.ew) || +t.ed < +t.sd) return "확인";
  if (+t.sd < -126 || +t.ed > 30) return "범위 밖";
  return "";
}
// 업무 값 (시작일·마감일·일정은 계산)
function tval(t, k) {
  if (k === "sdate") return LAUNCH !== null && isNum(t.sd) ? dstr(LAUNCH + +t.sd) : "";
  if (k === "edate") return LAUNCH !== null && isNum(t.ed) ? dstr(LAUNCH + +t.ed) : "";
  if (k === "sched") return sched(t);
  return t[k] ?? "";
}
const delayed = (pred) => D.tasks.filter((t) => pred(t) && sched(t) === "지연").length;
// 숫자 칸 (런칭 현황·타임라인 5행)
function dyn(key) {
  const n = (x) => ({ v: String(x), alert: x > 0 });
  switch (key) {
    case "today": return { v: dstr(todayNum()) };
    case "launchShow": return { v: LAUNCH === null ? "미정" : dstr(LAUNCH) };
    case "core": return { v: String(D.tasks.filter((t) => t.status !== "제외" && t.status !== "완료" && t.prio === "핵심" && isNum(t.ed) && +t.ed < 0).length) };
    case "overdue": return LAUNCH === null ? { v: "미정" } : n(delayed(() => true));
    case "basis": return { v: LAUNCH === null ? "연도를 포함한 런칭일을 입력하세요" : "시작일과 마감일을 계산했습니다" };
    case "check": return n(D.tasks.filter((t) => gcheck(t)).length);
    default: return { v: "" };
  }
}
// 2026-09-28 (월)
const dlabel = (n) => `${dstr(n)} (${"일월화수목금토"[new Date(n * DAY).getUTCDay()]})`;
// "D-126 ~ D-120" → [-126, -120]
function weekRange(s) {
  const m = String(s).match(/D[+-]\d+|D-DAY/g);
  if (!m) return null;
  const v = m.map((x) => (x === "D-DAY" ? 0 : +x.slice(1)));
  return [v[0], v[v.length - 1]];
}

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
  D.tasks.forEach((t) => (t.base = t.status)); // 엑셀에 적힌 상태 (저장된 값이 없을 때 씀)
  D.baseTasks = D.tasks.slice();                 // 엑셀 업무 (추가한 항목은 이 사이에 끼워 넣음)
  if (D.tiktok) setTikTok(tiktokFromCSV(D.tiktok.csv || ""), "loading");
  LAUNCH = dnum(D.launch);
  $("meta").innerHTML = `자료 기준 <b>${esc(D.asOf)}</b> · 런칭일 <b id="metaLaunch"></b> · <span id="syncState" class="sync wait">${MODE_LABEL.wait}</span>`;
  $("metaLaunch").textContent = dyn("launchShow").v;
  $("foot").textContent = "엑셀 보고 자료를 옮긴 화면입니다. 상태와 런칭일은 이 화면에서 바꿀 수 있고, 그 밖의 내용은 원본이 바뀌면 다시 반영해야 합니다.";
  $("tabs").innerHTML = D.tabs.map((t) => `<button type="button" class="tab" role="tab" data-tab="${t.id}">${esc(t.name)}</button>`).join("");
  $("tabs").addEventListener("click", (e) => {
    const b = e.target.closest(".tab");
    if (b) go(b.dataset.tab);
  });
  const setBarH = () => document.documentElement.style.setProperty("--tabbar-h", document.querySelector(".tabbar").offsetHeight + "px");
  setBarH();
  window.addEventListener("resize", setBarH);
  window.addEventListener("hashchange", () => show(location.hash.slice(1)));
  show(location.hash.slice(1));
  pull();
  loadTikTok();
  setInterval(() => { if (!document.hidden) pull(); }, 60000); // 다른 사람이 바꾼 내용을 1분마다 반영
  document.addEventListener("visibilitychange", () => { if (!document.hidden) pull(); });
}

// 저장된 값을 불러온 뒤: 지금 보고 있는 탭만 다시 그림 (입력 중인 칸은 그대로)
function rerender(ch) {
  if (!ch || (!ch.status && !ch.launch && !ch.values) || !curTab) return;
  if ($("allocTable")) refreshAlloc();
  $("metaLaunch").textContent = dyn("launchShow").v;
  if (curTab.id === "tasks") ch.launch ? renderStage() : refreshRows();
  else if (curTab.id === "gantt") refreshGantt();
  else if (curTab.blocks) {
    refreshLive();
    const inp = $("launchInput");
    if (inp && document.activeElement !== inp) { inp.value = LAUNCH === null ? "" : dstr(LAUNCH); $("launchClear").hidden = LAUNCH === null; }
  }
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
  curTab = tab;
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
  if (b.weeks && col === b.columns[0] && isNum(t)) return `<b>${esc(wkTL(t))}</b>`;
  if (b.weeks && col === "런칭일 기준") return esc(t);
  if (STATUS_CLS[t]) return chip(t);
  if (b.progress && col === "완료율") {
    const p = Math.max(0, Math.min(100, parseFloat(t) || 0));
    return `<span class="pbar"><i style="width:${p}%"></i></span><span class="pnum">${esc(/%$/.test(t) || !isNum(t) ? t : p + "%")}</span>`;
  }
  return esc(fmt(t)).replace(/\n/g, "<br>");
}
// 표마다 한 줄에 해당하는 업무 (엑셀 COUNTIFS 조건): 분야 = 런칭 단계, 세부 분류 = 마케팅의 세부 분류, 채널 = 채널 / 유형
function rowTasks(b, key) {
  switch (b.columns[0]) {
    case "분야": return D.tasks.filter((t) => t.stage === key);
    case "세부 분류": return D.tasks.filter((t) => t.part === "마케팅" && t.sub === key);
    case "채널": return D.tasks.filter((t) => t.channel === key);
    default: return null;
  }
}
// 상태·런칭일·오늘에 따라 바뀌는 칸을 엑셀 수식 그대로 다시 계산
//  대상(제외 뺌), 대기~제외, 완료율, 핵심 잔여, 지연, 주간 시작·종료, 착수·마감·미완료. 합계 줄은 위 줄들의 합
function liveRow(b, r, isTotal) {
  const out = r.slice();
  const key = cellText(r[0]);
  const set = (name, v) => { const i = b.columns.indexOf(name); if (i > 0) out[i] = String(v); };
  const list = rowTasks(b, null) === null ? null : isTotal ? b.rows.flatMap((x) => rowTasks(b, cellText(x[0]))) : rowTasks(b, key);
  if (list) {
    const n = (f) => list.filter(f).length;
    set("대상", n(active));
    STATUSES.forEach((s) => set(s, n((t) => t.status === s)));
    set("완료율", rate(n((t) => t.status === "완료"), n(active)));
    set("핵심 잔여", n((t) => active(t) && t.status !== "완료" && t.prio === "핵심"));
    set("지연", LAUNCH === null ? "미정" : b.columns[0] === "채널" && isTotal ? "" : n((t) => sched(t) === "지연"));
  }
  if (b.weeks && (isTotal || isNum(key))) {
    const weeks = new Set(b.rows.map((x) => cellText(x[0])).filter(isNum).map(Number));
    const hit = (v) => isNum(v) && (isTotal ? weeks.has(+v) : +v === +key);
    const L = D.tasks.filter(active);
    set("착수", L.filter((t) => hit(t.sw)).length);
    set("마감", L.filter((t) => hit(t.ew)).length);
    set("미완료", L.filter((t) => hit(t.ew) && t.status !== "완료").length);
  }
  let now = false;
  const si = b.columns.indexOf("주간 시작"), ei = b.columns.indexOf("주간 종료");
  if (b.weeks && si > 0 && !isTotal) {
    const w = weekRange(cellText(r[b.columns.indexOf("런칭일 기준")]));
    if (w && LAUNCH !== null) {
      out[si] = dlabel(LAUNCH + w[0]); out[ei] = dlabel(LAUNCH + w[1]);
      const T = todayNum();
      now = LAUNCH + w[0] <= T && T <= LAUNCH + w[1];
    } else { out[si] = ""; out[ei] = ""; }
  }
  return { cells: out, now };
}
function tableBlock(b) {
  const numeric = b.columns.map((c, i) => i > 0 && c !== "주간 시작" && c !== "주간 종료" && (c === "지연" || b.rows.every((r) => { const t = cellText(r[i]); return t === "" || isNum(t) || /^\d+%$/.test(t) || t === "미정"; })));
  const tr = (r, cls) => {
    const { cells, now } = liveRow(b, r, cls === "total");
    return `<tr class="${cls || ""}${now ? " now" : ""}">${cells.map((v, i) => {
      const c = b.columns[i], t = cellText(v);
      const alert = (c === "지연" || (c === "보류" && b.progress)) && isNum(t) && +t > 0; // 엑셀 조건부 서식: 0보다 크면 빨강
      return `<${i === 0 ? "th scope=\"row\"" : "td"} class="${numeric[i] ? "num" : ""}${b.progress && c === "완료율" ? " prog" : ""}${alert ? " alert" : ""}${b.weeks && (c === "주간 시작" || c === "주간 종료") ? " date" : ""}">${cellHTML(v, c, b)}</${i === 0 ? "th" : "td"}>`;
    }).join("")}</tr>`;
  };
  return `<section class="block">${b.title ? `<h3>${esc(b.title)}</h3>` : ""}
    ${b.weeks && LAUNCH === null ? `<p class="tbl-hint">런칭일을 넣으면 주간 시작·주간 종료에 날짜가 나와요.</p>` : ""}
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
function kpiCard(k) {
  if (k.dyn === "launch" || k.dyn === "launchShow") { // 런칭 현황·주차별 타임라인 모두 달력으로 입력
    return `<div class="kpi kpi-input"><label class="kpi-label" for="launchInput">${esc(k.label)}</label>
      <div class="date-row"><input type="date" id="launchInput" min="2000-01-01" max="2099-12-31" value="${LAUNCH === null ? "" : dstr(LAUNCH)}"${canEdit() ? "" : " disabled"}>
      <button type="button" id="launchClear" class="clear"${LAUNCH === null ? " hidden" : ""}>지우기</button></div>
      <span class="kpi-sub" id="launchMsg">${esc(launchNote())}</span></div>`;
  }
  const r = k.dyn ? dyn(k.dyn) : { v: k.value };
  return `<div class="kpi${r.alert ? " alert" : ""}"><span class="kpi-label">${esc(k.label)}</span><b class="kpi-value${String(r.v).length > 10 ? " long" : ""}"${k.dyn ? ` data-dyn="${k.dyn}"` : ""}>${r.v === "" ? '<span class="empty">–</span>' : esc(fmt(r.v))}</b>${k.sub ? `<span class="kpi-sub">${esc(k.sub)}</span>` : ""}</div>`;
}
function kpisBlock(b) {
  const hasInput = b.items.some((k) => k.dyn === "launch" || k.dyn === "launchShow"); // 바로 입력할 수 있으면 '입력하러 가기'는 뺌
  return `<section class="block">${b.title ? `<h3>${esc(b.title)}</h3>` : ""}<div class="kpis">${b.items.map(kpiCard).join("")}</div>
    ${b.link && !hasInput ? `<button type="button" class="golaunch">${esc(b.link)} →</button>` : ""}</section>`;
}
/* ── 런칭 전 물량 배정 (제품 점검): 컬러별 누적 입고 → 수량
   엑셀 수식 그대로: 판매 가능 I = 누적 입고 − (불량~사은품), 미배정 K = 판매 가능 − 판매 배정, 점검 결과 L 단계 문구.
   불량/격리·체험용·교환용·사은품은 비율(누적 입고 대비 %, 소수점 아래 버림),
   촬영용·판매 배정은 컬러별 개수. 미배정에 개수를 넣으면 판매 배정 = 판매 가능 − 미배정 으로 거꾸로 계산 ── */
const A_COLS = "BCDEFGHIJKL".split("");  // 엑셀 열 (품목 ~ 점검 결과)
const A_PCT = ["D", "F", "G", "H"];       // 비율(%)로 채우는 칸
const A_CNT = ["E", "J"];                 // 컬러별 개수로 넣는 칸
const A_LESS = ["D", "E", "F", "G", "H"]; // 판매 가능에서 빼는 칸
const filled = (v) => v !== undefined && v !== null && String(v).trim() !== "";
const pctOk = (v) => !filled(v) || (/^\d+(\.\d+)?$/.test(String(v).trim()) && +v <= 100);
const stockOk = (v) => !filled(v) || /^\d+$/.test(String(v).trim()); // 엑셀 데이터 유효성: 0 이상의 정수
const allocDef = () => D.tabs.find((t) => t.id === "product")?.blocks.find((b) => b.type === "alloc");
function invDefault(name) {
  const m = /^inv:stock:(.+)$/.exec(name), c = m && allocDef()?.colors.find((x) => x.key === m[1]);
  return c ? String(c.stock) : "";
}
const invVal = (name) => (name in VALS ? VALS[name] : invDefault(name));
const pctOf = (k) => invVal("inv:pct:" + k.toLowerCase());
const cntName = (k, color) => `inv:cnt:${k.toLowerCase()}:${color}`;
// 엑셀 L8
const allocResult = (q) => (q.I === null ? "입고 내역 입력" : q.I < 0 ? "차감량 확인" : q.J === null ? "배정 수량 입력" : q.K < 0 ? "초과 배정" : q.I === 0 ? "판매 재고 없음" : q.K === 0 ? "배정 완료" : "잔량 확인");
function allocFinish(q) {
  q.I = ["C", ...A_LESS].every((k) => q[k] !== null) ? q.C - A_LESS.reduce((a, k) => a + q[k], 0) : null; // 엑셀 I8
  q.K = q.I !== null && q.J !== null ? q.I - q.J : null; // 엑셀 K8
  q.L = allocResult(q);
  return q;
}
function allocRows() {
  const b = allocDef();
  const P = Object.fromEntries(A_PCT.map((k) => [k, pctOf(k)]));
  const pOk = (k) => filled(P[k]) && pctOk(P[k]);
  const rows = b.colors.map((c) => {
    const s = invVal("inv:stock:" + c.key);
    const q = { C: filled(s) && stockOk(s) ? +s : null };
    A_PCT.forEach((k) => (q[k] = q.C !== null && pOk(k) ? Math.floor((q.C * +P[k]) / 100 + 1e-9) : null));
    A_CNT.forEach((k) => { const v = invVal(cntName(k, c.key)); q[k] = filled(v) && stockOk(v) ? +v : null; });
    return { key: c.key, q: allocFinish(q) };
  });
  const sum = (k) => (rows.every((r) => r.q[k] !== null) ? rows.reduce((a, r) => a + r.q[k], 0) : null);
  const tq = { C: sum("C") };
  [...A_LESS, "J"].forEach((k) => (tq[k] = sum(k)));
  rows.push({ key: "total", q: allocFinish(tq) });
  const bad = A_PCT.some((k) => !pctOk(P[k]));
  const anyP = A_PCT.some(pOk), tot = A_PCT.filter(pOk).reduce((a, k) => a + +P[k], 0);
  const hint = bad ? "0~100 사이 숫자로 넣어 주세요" : tot > 100 ? "비율 합이 100%를 넘어요" : anyP ? `비율 합 ${+tot.toFixed(2)}%` : "비율을 넣으면 수량이 채워져요";
  return { rows, ratio: { hint, warn: bad || tot > 100 } };
}
const nfmt = (n) => (n === null ? '<span class="empty">–</span>' : esc(n.toLocaleString("ko-KR")));
function allocBlock(b) {
  const dis = canEdit() ? "" : " disabled";
  const inp = (attr, val, mode, label) => `<input type="text" inputmode="${mode}" autocomplete="off" ${attr} value="${esc(val)}" aria-label="${esc(label)}"${dis}>`;
  const colName = (k) => b.columns[A_COLS.indexOf(k)];
  const td = (k, html, cls = "num") => `<td class="${cls}${html ? " inp" : ""}" data-k="${k}">${html}</td>`;
  const ratioCell = (k) => A_PCT.includes(k)
    ? td(k, `<span class="pct">${inp(`data-inv="pct:${k.toLowerCase()}"`, pctOf(k), "decimal", colName(k) + " 비율(%)")}<i>%</i></span>`)
    : k === "C" ? `<td class="num muted">100%</td>`
    : A_CNT.includes(k) || k === "K" ? `<td class="num"><span class="cnt-hint">↓ 개수 입력</span></td>`
    : `<td class="${k === "L" ? "res" : "num"}" data-k="${k}"></td>`;
  const colorCell = (c, k) => k === "C" ? td(k, inp(`data-inv="stock:${c.key}"`, invVal("inv:stock:" + c.key), "numeric", `${b.item} ${c.name} 누적 입고`))
    : A_CNT.includes(k) ? td(k, inp(`data-inv="${cntName(k, c.key).slice(4)}"`, invVal(cntName(k, c.key)), "numeric", `${b.item} ${c.name} ${colName(k)} 개수`))
    : k === "K" ? td(k, inp(`data-invk="${c.key}"`, "", "numeric", `${b.item} ${c.name} 미배정 개수`))
    : `<td class="${k === "L" ? "res" : "num"}" data-k="${k}"></td>`;
  return `<section class="block alloc">${b.title ? `<h3>${esc(b.title)}</h3>` : ""}
    <div class="tbl-wrap"><table class="tbl alloc" id="allocTable">
      <thead><tr>${b.columns.map((c, i) => `<th class="${i > 0 && i < 10 ? "num" : ""}">${esc(c)}</th>`).join("")}</tr></thead>
      <tbody>
        <tr class="ratio" data-row="ratio"><th scope="row">배정 비율<small>누적 입고 대비 %</small></th>${A_COLS.slice(1).map(ratioCell).join("")}</tr>
        ${b.colors.map((c) => `<tr data-row="${c.key}"><th scope="row">${esc(b.item)} <span class="chip col-${esc(c.key)}">${esc(c.name)}</span></th>${A_COLS.slice(1).map((k) => colorCell(c, k)).join("")}</tr>`).join("")}
      </tbody>
      <tfoot><tr class="total" data-row="total"><th scope="row">합계</th>${A_COLS.slice(1).map((k) => `<td class="${k === "L" ? "res" : "num"}" data-k="${k}"></td>`).join("")}</tr></tfoot>
    </table></div>
    <p class="alloc-msg">불량/격리·체험용·교환용·사은품은 누적 입고 대비 비율로 계산해요 (소수점 아래는 버림). 촬영용·판매 배정은 개수를 넣고, 미배정에 개수를 넣으면 판매 배정이 거꾸로 계산돼요. <b id="allocSave">${esc(valuesNote())}</b></p>
    ${notesBlock({ items: b.notes })}</section>`;
}
// 계산 칸만 다시 채움 (입력 중인 칸은 건드리지 않음)
function refreshAlloc() {
  const t = $("allocTable");
  if (!t) return;
  const { rows, ratio } = allocRows();
  rows.forEach(({ key, q }) => t.querySelectorAll(`tr[data-row="${key}"] td[data-k]`).forEach((td) => {
    const k = td.dataset.k, kIn = td.querySelector("[data-invk]");
    if (kIn) { if (document.activeElement !== kIn) { kIn.value = q.K === null ? "" : String(q.K); kIn.classList.remove("bad"); } }
    else if (!td.querySelector("input")) td.innerHTML = k === "L" ? esc(q.L) : nfmt(q[k]);
    td.classList.toggle("alert", (k === "I" && q.I !== null && q.I < 0) || ((k === "K" || k === "L") && (q.L === "초과 배정" || q.L === "차감량 확인"))); // 엑셀 조건부 서식
  }));
  const hint = t.querySelector('tr[data-row="ratio"] td[data-k="L"]');
  if (hint) { hint.textContent = ratio.hint; hint.classList.toggle("alert", ratio.warn); }
  t.querySelectorAll("[data-inv]").forEach((el) => {
    if (document.activeElement === el) return;
    el.value = invVal("inv:" + el.dataset.inv);
    el.classList.remove("bad");
  });
}
function setInv(name, v, final) {
  if (invVal(name) !== v) { VALS[name] = v; refreshAlloc(); saveValue(name); }
  if (final) { flushValue(name); refreshAlloc(); }
}
function onInv(el, final) {
  if (!canEdit()) return;
  const name = "inv:" + el.dataset.inv, isPct = name.startsWith("inv:pct:");
  const v = el.value.replace(/[,\s%]/g, "");
  const good = isPct ? pctOk(v) : stockOk(v);
  el.classList.toggle("bad", !good);
  if (!good) { if (final) toast(isPct ? "비율은 0~100 사이 숫자로 넣어 주세요" : "개수는 0 이상의 정수로 넣어 주세요", true); return; }
  setInv(name, v, final);
}
// 미배정에 넣은 개수 → 판매 배정 = 판매 가능 − 미배정 (엑셀 K8 = I8 − J8 이 늘 맞게)
function onInvK(el, final) {
  if (!canEdit()) return;
  const key = el.dataset.invk, v = el.value.replace(/[,\s]/g, "");
  const q = allocRows().rows.find((r) => r.key === key).q;
  let msg = stockOk(v) ? "" : "개수는 0 이상의 정수로 넣어 주세요", J = "";
  if (!msg && filled(v)) {
    if (q.I === null) msg = "판매 가능이 먼저 계산돼야 미배정을 넣을 수 있어요";
    else if (+v > q.I) msg = "미배정은 판매 가능보다 클 수 없어요";
    else J = String(q.I - +v);
  }
  el.classList.toggle("bad", !!msg);
  if (msg) { if (final) toast(msg, true); return; }
  setInv(cntName("J", key), J, final);
}
$("view").addEventListener("input", (e) => { const el = e.target.closest("[data-inv]"), k = e.target.closest("[data-invk]"); if (el) onInv(el, false); if (k) onInvK(k, false); });
$("view").addEventListener("change", (e) => { const el = e.target.closest("[data-inv]"), k = e.target.closest("[data-invk]"); if (el) onInv(el, true); if (k) onInvK(k, true); });

function blockHTML(b) { return b.type === "table" ? tableBlock(b) : b.type === "notes" ? notesBlock(b) : b.type === "kpis" ? kpisBlock(b) : b.type === "alloc" ? allocBlock(b) : ""; }
function blocksHTML(blocks) { return blocks.map(blockHTML).join(""); }
let curTab = null;
function renderBlocksTab(tab, el) {
  el.innerHTML = (tab.blocks || []).map((b, i) => `<div class="blk" data-i="${i}">${blockHTML(b)}</div>`).join("");
  refreshAlloc();
}
// 런칭일을 바꾸면: 입력칸은 그대로 두고 나머지 숫자·표만 다시 계산
function refreshLive() {
  $("metaLaunch").textContent = dyn("launchShow").v;
  if (!curTab || !curTab.blocks) return;
  document.querySelectorAll("#tabBody .blk").forEach((div) => {
    const b = curTab.blocks[+div.dataset.i];
    if (b.type === "table") div.innerHTML = tableBlock(b);
    if (b.type === "kpis") div.querySelectorAll("[data-dyn]").forEach((el) => {
      const r = dyn(el.dataset.dyn);
      el.textContent = r.v;
      el.classList.toggle("long", r.v.length > 10);
      el.closest(".kpi").classList.toggle("alert", !!r.alert);
    });
  });
}
// 날짜를 고르는 즉시(input) 반영, 지우거나 잘못 넣은 값은 칸을 벗어날 때(change) 처리
function applyLaunch(v, final) {
  if (!canEdit()) return;
  if (v && !dnum(v)) { if (final) $("launchMsg").textContent = "2000년 이후 날짜를 연도까지 넣어 주세요"; return; }
  if (!v && !final) return;
  const before = LAUNCH;
  setLaunch(v);
  $("launchMsg").textContent = launchNote();
  $("launchClear").hidden = LAUNCH === null;
  if (LAUNCH !== before) refreshLive();
}
$("view").addEventListener("input", (e) => { if (e.target.id === "launchInput") applyLaunch(e.target.value, false); });
$("view").addEventListener("change", (e) => { if (e.target.id === "launchInput") applyLaunch(e.target.value, true); });
$("view").addEventListener("click", (e) => {
  if (e.target.closest("#launchClear")) {
    if (!canEdit()) return;
    setLaunch("");
    $("launchInput").value = "";
    $("launchClear").hidden = true;
    refreshLive();
  }
  if (e.target.closest(".golaunch")) {
    go("overview");
    const inp = $("launchInput");
    if (inp) { inp.scrollIntoView({ block: "center" }); inp.focus(); }
  }
});

/* ── 전체 체크: 엑셀 표처럼 칸마다 필터 ── */
const stageList = () => uniq(D.tasks.map((t) => t.stage)).sort();
// 엑셀 열 순서 그대로 (시작일·마감일·일정은 런칭일과 오늘로 계산)
const TCOLS = [
  { k: "part", t: "부문", w: 58, f: "sel" },
  { k: "sub", t: "세부 분류", w: 66, f: "sel" },
  { k: "item", t: "실행 항목", w: 142, f: "text", sticky: true },
  { k: "sw", t: "착수 주", w: 56, f: "sel", num: true },
  { k: "ew", t: "마감 주", w: 56, f: "sel", num: true },
  { k: "status", t: "상태", w: 60, f: "sel" },
  { k: "owner", t: "담당", w: 58, f: "sel" },
  { k: "sd", t: "시작 D", w: 52, f: "sel", num: true },
  { k: "ed", t: "마감 D", w: 52, f: "sel", num: true },
  { k: "sdate", t: "시작일", w: 80, f: "sel" },
  { k: "edate", t: "마감일", w: 80, f: "sel" },
  { k: "sched", t: "일정", w: 64, f: "sel" },
  { k: "prio", t: "우선도", w: 52, f: "sel" },
  { k: "channel", t: "채널 / 유형", w: 66, f: "sel" },
  { k: "done", t: "완료 기준", w: 152, f: "text" },
  { k: "memo", t: "메모 / 증빙", w: 76, f: "text" },
  { k: "stage", t: "런칭 단계", w: 78, f: "sel", allOnly: true },
  { k: "kind", t: "반영 구분", w: 56, f: "sel" },
  { k: "ref", t: "참고 행", w: 52, f: "has" },
  { k: "orig", t: "원본 상태", w: 58, f: "sel" },
];
// 엑셀 조건부 서식: 지연·날짜 누락·기간 오류 빨강, 오늘 마감 노랑
const SCHED_CLS = { 지연: "s-warn", "날짜 누락": "s-warn", "기간 오류": "s-warn", "오늘 마감": "s-today" };
const TCOL = Object.fromEntries(TCOLS.map((c) => [c.k, c]));
const EMPTY = "∅";
const showVal = (k, v) => (k === "sw" || k === "ew" ? wk(v) : k === "sd" || k === "ed" ? dd(v) : v);

function taskMatch(t, f, stage = f.stage) {
  if (stage && t.stage !== stage) return false;
  for (const [k, v] of Object.entries(f.cols)) {
    if (!v) continue;
    const tv = String(tval(t, k)), c = TCOL[k];
    if (c.f === "text") { if (!tv.toLowerCase().includes(v.toLowerCase())) return false; }
    else if (c.f === "has") { if ((v === "있음") !== !!tv) return false; }
    else if (v === EMPTY ? tv !== "" : tv !== v) return false;
  }
  return true;
}
const filtering = () => Object.values(F.tasks.cols).some(Boolean);

// 런칭 단계 탭 머리말: 엑셀 "분야별 진행 상황" 표의 대상·완료율·핵심 잔여·완료 기준 (상태에 따라 다시 계산)
function stageRow(stage) {
  const b = D.tabs.find((t) => t.id === "overview").blocks.find((x) => x.progress && x.columns[0] === "분야");
  const r = stage ? b.rows.find((x) => cellText(x[0]) === stage) : b.total;
  const cells = r ? liveRow(b, r, !stage).cells : [];
  const col = (name) => (r ? cellText(cells[b.columns.indexOf(name)]) : "");
  return { total: col("대상"), rate: col("완료율"), core: col("핵심 잔여"), goal: stage ? col("분야별 완료 기준") : "" };
}
function stageKey(stage) { return stage ? stage.slice(0, 2) : "all"; }

function renderTasks(tab, el) {
  const f = F.tasks;
  if (f.stage === null) f.stage = stageList()[0];
  el.innerHTML = `<div class="stabs" id="sTabs" role="tablist" aria-label="런칭 단계"></div>
    <section class="spanel" id="sPanel">
      <div class="spanel-head" id="sHead"></div>
      <p class="legend">우선도 ${chip("핵심", "p-core")} 다음 단계 전에 꼭 확인 ${chip("실행", "p-run")} 일반 업무 ${chip("선택", "p-opt")} 채널·계약에 따라 결정 · 머리줄의 칸을 눌러 엑셀처럼 거를 수 있어요</p>
      <div id="tAdd"></div>
      <div id="tList"></div>
    </section>`;
  addFormStage = undefined; // 탭을 다시 열면 추가 칸도 다시 그림
  $("sTabs").addEventListener("click", (e) => {
    const b = e.target.closest(".stab");
    if (!b || b.dataset.stage === f.stage) return;
    f.stage = b.dataset.stage;
    history.replaceState(null, "", "#tasks-" + stageKey(f.stage));
    renderStage();
    const top = $("sTabs").getBoundingClientRect().top;
    if (top < 50) scrollBy({ top: top - 56 });
  });
  $("sHead").addEventListener("click", (e) => {
    if (!e.target.closest("#fClear")) return;
    Object.keys(f.cols).forEach((k) => (f.cols[k] = ""));
    renderStage();
  });
  // 상태 버튼: 한 번 누르면 바로 바뀌고 저장. 그 줄과 단계 탭·머리말 숫자만 고쳐서 보던 자리가 그대로
  $("tAdd").addEventListener("submit", (e) => { e.preventDefault(); addTask(e.target); });
  $("tAdd").addEventListener("change", (e) => {
    if (e.target.id === "addStage") { addFormStage = null; renderAddForm(e.target.value); }
    if (e.target.id === "addPart") fillSubs();
  });
  $("tList").addEventListener("click", (e) => {
    const del = e.target.closest(".del[data-del]");
    if (del) { deleteTask(D.tasks.find((x) => x.row === +del.dataset.del)); return; }
    const b = e.target.closest(".stsel button");
    if (!b) return;
    const t = D.tasks.find((x) => x.row === +b.closest("tr").dataset.row);
    changeStatus(t, b.dataset.st);
  });
  let timer;
  $("tList").addEventListener("change", (e) => {
    const el = e.target.closest("select[data-col]");
    if (!el) return;
    f.cols[el.dataset.col] = el.value;
    el.closest("th").classList.toggle("on", !!el.value);
    refreshRows();
  });
  $("tList").addEventListener("input", (e) => {
    const el = e.target.closest("input[data-col]");
    if (!el) return;
    clearTimeout(timer);
    timer = setTimeout(() => {
      f.cols[el.dataset.col] = el.value.trim();
      el.closest("th").classList.toggle("on", !!el.value.trim());
      refreshRows();
    }, 150);
  });
  renderStage();
}


/* ── 전체 체크: 새 항목 추가 ──
   엑셀처럼 부문·세부 분류·실행 항목·완료 기준·시작 D·마감 D·우선도를 넣으면 같은 세부 분류 맨 아래에 들어가고,
   착수 주·마감 주(엑셀 E·F: SIGN(D)×ROUNDUP(|D|/7)), 시작일·마감일·일정과 모든 집계에 같이 반영됩니다.
   담당·채널 / 유형은 같은 세부 분류에서 가장 많이 쓴 값을 따릅니다. 입력 칸 값('task:번호')으로 저장 ── */
const TASK_RE = /^task:(\d+)$/;
let addFormStage;
const wkOf = (d) => (d === "" ? "" : String(Math.sign(+d) * Math.ceil(Math.abs(+d) / 7) || 0));
const dOk = (v) => v === "" || (/^-?\d+$/.test(v) && Math.abs(+v) <= 3650); // 엑셀 데이터 유효성: 정수
function addedTasks() {
  const stages = new Set(D.baseTasks.map((t) => t.stage));
  return Object.keys(VALS).filter((k) => TASK_RE.test(k) && VALS[k]).map((k) => {
    let o;
    try { o = JSON.parse(VALS[k]); } catch (e) { return null; }
    if (!o || !o.item || !stages.has(o.stage)) return null;
    const sd = dOk(String(o.sd ?? "")) ? String(o.sd ?? "") : "", ed = dOk(String(o.ed ?? "")) ? String(o.ed ?? "") : "";
    return { row: +TASK_RE.exec(k)[1], added: true, stage: o.stage, part: o.part || "", sub: o.sub || "", item: o.item, done: o.done || "",
      sd, ed, sw: wkOf(sd), ew: wkOf(ed), prio: o.prio || "실행", owner: o.owner || "", channel: o.channel || "공통", kind: "추가", status: "대기", base: "대기" };
  }).filter(Boolean).sort((a, b) => a.row - b.row);
}
// 엑셀 업무 사이에 끼워 넣기: 같은 단계·부문·세부 분류 맨 아래 → 없으면 같은 부문 → 없으면 단계 맨 아래
function mergeAdded() {
  const old = new Map(D.tasks.filter((t) => t.added).map((t) => [t.row, t]));
  const list = D.baseTasks.slice();
  for (const a of addedTasks()) {
    if (old.has(a.row)) a.status = old.get(a.row).status;
    const last = (f) => { for (let j = list.length - 1; j >= 0; j--) if (f(list[j])) return j; return -1; };
    let i = last((t) => t.stage === a.stage && t.part === a.part && t.sub === a.sub);
    if (i < 0) i = last((t) => t.stage === a.stage && t.part === a.part);
    if (i < 0) i = last((t) => t.stage === a.stage);
    list.splice(i < 0 ? list.length : i + 1, 0, a);
  }
  const sig = (l) => l.map((t) => t.row).join(",");
  const changed = sig(list) !== sig(D.tasks);
  D.tasks = list;
  return changed;
}
const mostUsed = (arr) => { const c = {}; arr.filter(Boolean).forEach((v) => (c[v] = (c[v] || 0) + 1)); return Object.keys(c).sort((a, b) => c[b] - c[a])[0] || ""; };
function renderAddForm(pick) {
  const f = F.tasks;
  addFormStage = f.stage;
  const st = f.stage || pick || stageList()[0];
  const parts = uniq(D.tasks.filter((t) => t.stage === st).map((t) => t.part));
  $("tAdd").innerHTML = `<form class="addrow" id="addForm" autocomplete="off">
    <b class="addrow-t">새 항목 추가</b>
    ${f.stage ? "" : `<select name="stage" id="addStage" aria-label="런칭 단계">${stageList().map((s) => `<option${s === st ? " selected" : ""}>${esc(s)}</option>`).join("")}</select>`}
    <select name="part" id="addPart" aria-label="부문">${parts.map((p) => `<option>${esc(p)}</option>`).join("")}</select>
    <input name="sub" id="addSub" list="addSubs" placeholder="세부 분류" maxlength="30" aria-label="세부 분류"><datalist id="addSubs"></datalist>
    <input name="item" class="grow" placeholder="실행 항목 (예: 상세페이지 수정)" maxlength="120" aria-label="실행 항목">
    <input name="done" class="grow" placeholder="완료 기준 (선택)" maxlength="200" aria-label="완료 기준">
    <input name="sd" class="dnum" inputmode="numeric" placeholder="시작 D" maxlength="5" aria-label="시작 D (런칭일 기준, 전이면 -)">
    <input name="ed" class="dnum" inputmode="numeric" placeholder="마감 D" maxlength="5" aria-label="마감 D (런칭일 기준, 전이면 -)">
    <select name="prio" aria-label="우선도"><option>핵심</option><option selected>실행</option><option>선택</option></select>
    <button type="submit">추가</button>
  </form>
  <p class="addrow-help">시작 D·마감 D는 런칭일 기준 날짜예요 (예: 30일 전 = -30, 당일 = 0). 비워 두면 일정이 '날짜 누락'으로 보여요.</p>`;
  fillSubs();
}
function fillSubs() {
  const form = $("addForm");
  if (!form) return;
  const st = form.stage ? form.stage.value : F.tasks.stage, part = form.part.value;
  const subs = uniq([...D.tasks.filter((t) => t.stage === st && t.part === part), ...D.tasks.filter((t) => t.part === part)].map((t) => t.sub));
  $("addSubs").innerHTML = subs.map((s) => `<option value="${esc(s)}">`).join("");
  form.sub.value = subs[0] || "";
}
function addTask(form) {
  if (!canEdit()) { toast(SYNC.mode === "wait" ? "불러오는 중이에요. 잠시 후 다시 눌러 주세요" : "연결이 안 돼서 추가할 수 없어요", true); return; }
  const v = (n) => (form[n] ? form[n].value.replace(/\s+/g, " ").trim() : "");
  const o = { stage: form.stage ? v("stage") : F.tasks.stage, part: v("part"), sub: v("sub").slice(0, 30), item: v("item").slice(0, 120), done: v("done").slice(0, 200), sd: v("sd").replace(/^\+/, ""), ed: v("ed").replace(/^\+/, ""), prio: v("prio") };
  if (!o.item) { toast("실행 항목을 넣어 주세요", true); form.item.focus(); return; }
  if (!dOk(o.sd) || !dOk(o.ed)) { toast("시작 D·마감 D는 숫자로 넣어 주세요 (예: -30)", true); (dOk(o.sd) ? form.ed : form.sd).focus(); return; }
  const grp = D.tasks.filter((t) => t.stage === o.stage && t.part === o.part && t.sub === o.sub);
  const near = grp.length ? grp : D.tasks.filter((t) => t.stage === o.stage && t.part === o.part);
  o.owner = mostUsed(near.map((t) => t.owner));
  o.channel = mostUsed(near.map((t) => t.channel)) || "공통";
  const id = Math.max(Date.now(), ...D.tasks.filter((t) => t.added).map((t) => t.row + 1)), name = "task:" + id; // 번호는 늘 새것
  VALS[name] = JSON.stringify(o);
  mergeAdded();
  ["item", "done", "sd", "ed"].forEach((n) => (form[n].value = ""));
  refreshRows();
  const tr = $("tBody").querySelector(`tr[data-row="${id}"]`);
  if (tr) { tr.scrollIntoView({ block: "center" }); tr.classList.add("flash"); }
  saveValue(name);
  flushValue(name);
  if (!valuesShared()) toast(tr ? "추가했어요 · 이 기기에만 저장" : "추가했어요 · 지금 필터에 맞지 않아 안 보여요");
  else if (!tr) toast("추가했어요 · 지금 필터에 맞지 않아 안 보여요");
}
function deleteTask(t) {
  if (!t || !t.added || !canEdit()) return;
  if (!confirm(`'${t.item}' 항목을 지울까요?`)) return;
  const name = "task:" + t.row;
  VALS[name] = "";
  mergeAdded();
  refreshRows();
  saveValue(name);
  flushValue(name);
  if (!valuesShared()) toast("지웠어요 · 이 기기에만 저장");
}

function visibleCols() { return TCOLS.filter((c) => !c.allOnly || !F.tasks.stage); }

// 단계를 바꿀 때: 머리줄(필터 목록)까지 다시 그림
function renderStage() {
  const f = F.tasks;
  if (addFormStage !== f.stage) renderAddForm();
  const scope = D.tasks.filter((t) => !f.stage || t.stage === f.stage);
  const cols = visibleCols();
  const width = cols.reduce((a, c) => a + c.w, 0);
  const opts = (c) => {
    if (c.f === "has") return ["있음", "없음"].map((v) => [v, v]);
    if (c.k === "status") return STATUSES.map((v) => [v, v]); // 상태는 바뀌므로 엑셀 목록 5개를 늘 보여 줌
    let vals = uniq(scope.map((t) => String(tval(t, c.k))));
    if (c.num) vals.sort((a, b) => a - b);
    else if (c.k === "sdate" || c.k === "edate") vals.sort();
    const sel = f.cols[c.k];
    if (sel && sel !== EMPTY && !vals.includes(sel)) vals.push(sel);
    const out = vals.map((v) => [v, showVal(c.k, v)]);
    if (scope.some((t) => !tval(t, c.k))) out.push([EMPTY, "(빈 칸)"]);
    return out;
  };
  const control = (c) => c.f === "text"
    ? `<input type="search" data-col="${c.k}" placeholder="검색" aria-label="${esc(c.t)} 검색" value="${esc(f.cols[c.k] || "")}">`
    : `<select data-col="${c.k}" aria-label="${esc(c.t)} 거르기"><option value="">전체</option>${opts(c).map(([v, t]) =>
        `<option value="${esc(v)}"${v === f.cols[c.k] ? " selected" : ""}>${esc(t)}</option>`).join("")}</select>`;
  $("tList").innerHTML = `<div class="ttable" id="tTable"><table style="--minw:${width}px">
      <colgroup>${cols.map((c) => `<col style="width:${((c.w / width) * 100).toFixed(2)}%">`).join("")}</colgroup>
      <thead><tr>${cols.map((c) => `<th class="c-${c.k}${c.sticky ? " stick" : ""}${f.cols[c.k] ? " on" : ""}" scope="col"><div class="th-t">${esc(c.t)}</div>${control(c)}</th>`).join("")}</tr></thead>
      <tbody id="tBody"></tbody>
    </table></div>`;
  refreshRows();
}

// 필터를 바꿀 때: 탭 개수, 머리말, 줄만 다시 그림
function refreshRows() {
  renderStabs();
  renderHead();
  renderBody();
}
function renderStabs() {
  const f = F.tasks, on = filtering();
  $("sTabs").innerHTML = [...stageList(), ""].map((st) => {
    const all = D.tasks.filter((t) => !st || t.stage === st);
    const n = on ? all.filter((t) => taskMatch(t, f, st)).length : all.length;
    return `<button type="button" class="stab${on && !n ? " zero" : ""}" role="tab" data-stage="${esc(st)}" aria-selected="${st === f.stage}">
      <span class="stab-top"><span class="stab-no">${st ? st.slice(0, 2) : "ALL"}</span><span class="stab-n">${n}</span></span><span class="stab-name">${esc(st ? st.slice(3) : "전체")}</span></button>`;
  }).join("");
  const bar = $("sTabs"), cur = bar.querySelector('[aria-selected="true"]');
  if (cur && (cur.offsetLeft < bar.scrollLeft || cur.offsetLeft + cur.offsetWidth > bar.scrollLeft + bar.clientWidth)) bar.scrollLeft = cur.offsetLeft - 24;
}
function renderHead() {
  const f = F.tasks, on = filtering();
  const n = on ? D.tasks.filter((t) => taskMatch(t, f)).length : 0;
  const st = stageRow(f.stage), pct = parseFloat(st.rate) || 0;
  $("sHead").innerHTML = `<div class="spanel-title">${f.stage ? `<span class="spanel-no">${esc(f.stage.slice(0, 2))}</span>` : ""}<h3>${esc(f.stage ? f.stage.slice(3) : "전체 단계")}</h3></div>
    ${st.goal ? `<p class="spanel-goal"><span class="lbl">완료 기준</span>${esc(st.goal)}</p>` : ""}
    <div class="spanel-stats">
      <span><b>${esc(st.total)}</b>개 업무</span>
      <span>핵심 잔여 <b>${esc(st.core)}</b></span>
      <span class="spanel-rate">완료율 <span class="pbar"><i style="width:${pct}%"></i></span><b>${esc(st.rate)}</b></span>
      ${on ? `<span class="hit">조건에 맞는 업무 <b>${n}</b>개</span><button type="button" id="fClear" class="clear">필터 지우기</button>` : ""}
    </div>`;
}
// 상태 칸: 엑셀 목록 5개를 세로로. 고른 것은 업무별 일정 막대와 같은 색
const statusPicker = (t) => `<div class="stsel" role="group" aria-label="${esc(t.item)} 상태">${STATUSES.map((s) =>
  `<button type="button" data-st="${esc(s)}" aria-pressed="${t.status === s}">${esc(s)}</button>`).join("")}</div>`;
function taskCell(t, c) {
  const f = F.tasks, q = (k) => (TCOL[k].f === "text" ? f.cols[k] : "");
  if (c.k === "status") return statusPicker(t);
  const v = tval(t, c.k);
  if (v === "") return "";
  switch (c.k) {
    case "item": return mark(v, q("item"));
    case "sw": case "ew": return esc(wk(v));
    case "sd": case "ed": return esc(dd(v));
    case "sdate": case "edate": return `<span class="dt" title="${esc(v)}"><small>${esc(v.slice(0, 4))}</small>${esc(v.slice(5))}</span>`;
    case "sched": return SCHED_CLS[v] ? chip(v, SCHED_CLS[v]) : esc(v);
    case "prio": return chip(v, PRIO_CLS[v]);
    case "kind": return v === "기존" ? `<span class="muted">${esc(v)}</span>` : chip(v, KIND_CLS[v]) + (t.added ? `<button type="button" class="del" data-del="${t.row}" title="추가한 항목 지우기">지우기</button>` : "");
    case "orig": return chip(v, STATUS_CLS[v] || "");
    case "ref": return t.refRow ? `<button type="button" class="ref" data-row="${t.refRow}" title="플랜 대조 ${esc(v)}행 보기">${esc(v)}</button>` : esc(v);
    case "done": return mark(v.replace(/\s*\n\s*/g, " "), q("done"));
    case "memo": return rich(v);
    default: return esc(v);
  }
}
// 줄 (엑셀 순서 그대로, 부문이 바뀌는 곳에 굵은 선)
function renderBody() {
  const f = F.tasks, cols = visibleCols();
  const list = D.tasks.filter((t) => taskMatch(t, f));
  let prev = null;
  $("tBody").innerHTML = list.length ? list.map((t) => {
    const sep = prev !== null && t.part !== prev;
    prev = t.part;
    return `<tr data-row="${t.row}"${sep ? ' class="sep"' : ""}>${cols.map((c) => `<td class="c-${c.k}${c.sticky ? " stick" : ""}">${taskCell(t, c)}</td>`).join("")}</tr>`;
  }).join("") : `<tr><td colspan="${cols.length}" class="none">조건에 맞는 업무가 없어요.</td></tr>`;
}
// 상태를 바꾸면: 그 줄의 상태·일정 칸, 단계 탭 숫자, 머리말(대상·핵심 잔여·완료율)만 고침.
// 필터가 걸려 있어도 방금 누른 줄은 사라지지 않게 그대로 둠 (다음에 필터를 만지면 다시 거름)
function afterStatus(t) {
  if (!curTab || curTab.id !== "tasks" || !$("tBody")) return;
  const tr = $("tBody").querySelector(`tr[data-row="${t.row}"]`);
  if (tr) {
    tr.querySelectorAll(".stsel button").forEach((b) => b.setAttribute("aria-pressed", b.dataset.st === t.status));
    const sc = tr.querySelector("td.c-sched");
    if (sc) sc.innerHTML = taskCell(t, TCOL.sched);
  }
  renderStabs();
  renderHead();
}
async function changeStatus(t, st) {
  if (!t || t.status === st || !STATUSES.includes(st)) return;
  if (!canEdit()) {
    toast(SYNC.mode === "wait" ? "저장된 상태를 불러오는 중이에요. 잠시 후 다시 눌러 주세요" : "연결이 안 돼서 바꿀 수 없어요. 인터넷 연결을 확인해 주세요", true);
    return;
  }
  const prev = t.status;
  t.status = st;
  afterStatus(t);
  const ok = await saveStatus(t);
  if (!ok && t.status === st) { t.status = prev; afterStatus(t); } // 저장 실패 → 원래대로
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

/* ── 업무별 일정 (엑셀: 실행 항목 / 착수 / 마감 / 상태 / 기간 점검 / -18 ~ +5주, 막대 색 = 상태) ── */
const GSTATUS = { 대기: ["#BBD5E2", "#233B50"], "진행 중": ["#3477A6", "#fff"], 보류: ["#BF593C", "#fff"], 완료: ["#2B806C", "#fff"], 제외: ["#E3E7E9", "#647481"] };
const G_LO = -18, G_HI = 5;
// 엑셀 업무별 일정 6행: 상태별 업무 수
const gcounts = (tab) => `<span class="lbl">${esc(tab.countLabel || "상태별 업무 수")}</span>${STATUSES.map((st) =>
  `<span class="gc"><i style="background:${GSTATUS[st][0]}"></i>${esc(st)} <b>${D.tasks.filter((t) => t.status === st).length}</b></span>`).join("")}`;
function refreshGantt() { $("gCounts").innerHTML = gcounts(curTab); renderGanttList(); }
function renderGantt(tab, el) {
  const f = F.gantt;
  el.innerHTML = `${notesBlock({ items: tab.notes })}
    <div class="gcounts" id="gCounts">${gcounts(tab)}</div>
    <div class="filters">
      ${select("gStage", "런칭 단계", stageList(), f.stage)}
      ${select("gPrio", "우선도", ["핵심", "실행", "선택"], f.prio)}
      ${search("gQ", "업무 이름", f.q)}
    </div>
    <div id="gList"></div>`;
  bindFilters(f, { gStage: "stage", gPrio: "prio", gQ: "q" }, renderGanttList);
  renderGanttList();
}
function renderGanttList() {
  const f = F.gantt;
  const weeks = Array.from({ length: G_HI - G_LO + 1 }, (_, i) => G_LO + i);
  const gq = f.q.toLowerCase();
  const list = D.tasks.filter((t) => (!f.stage || t.stage === f.stage) && (!f.prio || t.prio === f.prio) && (!gq || t.item.toLowerCase().includes(gq)));
  const FIX = 5; // 실행 항목, 착수, 마감, 상태, 기간 점검
  const cols = `grid-template-columns: var(--gname) var(--gfix) repeat(${weeks.length}, minmax(var(--gcol), 1fr)); min-width: calc(var(--gname) + var(--gfixw) + ${weeks.length} * var(--gcol))`;
  const wcol = (w) => FIX + 1 + (w - G_LO);
  const head = `<div class="g-row g-head" style="${cols}"><div class="g-name">실행 항목</div><div class="g-c">착수</div><div class="g-c">마감</div><div class="g-c">상태</div><div class="g-c">기간 점검</div>${weeks.map((w) =>
    `<div class="g-wk${w === 0 ? " d" : ""}">${w === 0 ? "D" : w > 0 ? "+" + w : w}</div>`).join("")}</div>`;
  const rows = list.map((t) => {
    const chk = gcheck(t), col = GSTATUS[t.status] || GSTATUS["대기"];
    const s = Math.max(+t.sw, G_LO), e = Math.min(+t.ew, G_HI);
    const bar = chk !== "확인" && s <= e ? `<i class="g-bar" style="grid-column:${wcol(s)} / ${wcol(e) + 1};background:${col[0]}" title="${esc(`${wk(t.sw)} ~ ${wk(t.ew)} · ${dd(t.sd)} ~ ${dd(t.ed)}`)}"></i>` : "";
    return `<div class="g-row" style="${cols}">
      <div class="g-name" title="${esc(t.item)}">${mark(t.item, f.q)}</div>
      <div class="g-c">${esc(wk(t.sw))}</div><div class="g-c">${esc(wk(t.ew))}</div>
      <div class="g-c"><span class="g-st" style="background:${col[0]};color:${col[1]}">${esc(t.status || "")}</span></div>
      <div class="g-c">${chk ? chip(chk, "s-warn") : ""}</div>
      <i class="g-d" style="grid-column:${wcol(0)}"></i>${bar}
    </div>`;
  }).join("");
  $("gList").innerHTML = `<p class="count">${list.length}개 업무</p>` +
    (list.length ? `<div class="gantt">${head}${rows}</div>` : `<p class="empty-msg">조건에 맞는 업무가 없어요.</p>`);
}

/* ── 제휴 후보: 틱톡은 구글 시트 '틱톡 인플루언서' 탭에서 바로 불러옴 (강아지·고양이 표가 나란히 있는 탭).
   못 불러오면 자료에 넣어 둔 사본을 씀. 연락처 칸은 보여 주지 않음 ── */
let TT_STATE = "";
function parseCSV(t) {
  const R = []; let r = [], c = "", q = false;
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (q) { if (ch === '"') { if (t[i + 1] === '"') { c += '"'; i++; } else q = false; } else c += ch; }
    else if (ch === '"') q = true;
    else if (ch === ",") { r.push(c); c = ""; }
    else if (ch === "\n" || ch === "\r") { if (ch === "\r" && t[i + 1] === "\n") i++; r.push(c); R.push(r); r = []; c = ""; }
    else c += ch;
  }
  if (c || r.length) { r.push(c); R.push(r); }
  return R;
}
// 68.8K → 68800, 2.5M → 2500000, 9,535 → 9535
function kNum(s) {
  const m = /^([\d.,]+)\s*([KkMm만]?)/.exec(String(s).trim());
  if (!m) return "";
  const n = parseFloat(m[1].replace(/,/g, "")) * ({ K: 1e3, M: 1e6, 만: 1e4 }[m[2].toUpperCase()] || 1);
  return isFinite(n) ? String(Math.round(n)) : "";
}
function tiktokFromCSV(text) {
  const R = parseCSV(text || "");
  const hi = R.findIndex((r) => r.map((x) => x.trim()).includes("번호") && r.map((x) => x.trim()).includes("채널명"));
  if (hi < 0) return [];
  const H = R[hi].map((x) => x.trim()), top = R[hi - 1] || [];
  const starts = H.map((h, i) => (h === "번호" ? i : -1)).filter((i) => i >= 0);
  const out = [];
  starts.forEach((s, n) => {
    const e = n + 1 < starts.length ? starts[n + 1] : H.length;
    const col = (names) => { for (let i = s; i < e; i++) if (names.includes(H[i])) return i; return -1; };
    const C = { name: col(["채널명"]), link: col(["주소"]), mem: col(["팔로워", "팔로워 수", "구독자 수"]), size: col(["크기"]), breed: col(["견종", "묘종"]), grade: col(["등급"]), contact: col(["컨텍 포인트", "컨택 포인트"]) };
    const memo = C.contact >= 0 && C.contact + 1 < e && !H[C.contact + 1] ? C.contact + 1 : -1; // 머리말 없는 메모 칸
    const pet = String(top[s] || "").trim() || (C.breed >= 0 && H[C.breed] === "묘종" ? "고양이" : "강아지");
    for (let r = hi + 1; r < R.length; r++) {
      const g = (i) => (i >= 0 ? String(R[r][i] || "").trim() : "");
      const name = g(C.name);
      if (!name) continue;
      const row = { channel: "틱톡", name, pet, members: kNum(g(C.mem)), size: [g(C.size), g(C.breed)].filter(Boolean).join(" · "),
        grade: [g(C.grade) ? "등급 " + g(C.grade) : "", g(memo)].filter(Boolean).join(" · "), link: /^https?:\/\//.test(g(C.link)) ? g(C.link) : "",
        srcTab: D.tiktok.tab, srcRow: String(r + 1), srcHref: s < 26 ? `${D.tiktok.edit}&range=${String.fromCharCode(65 + s)}${r + 1}` : D.tiktok.edit };
      out.push(Object.fromEntries(Object.entries(row).filter(([, v]) => v !== "")));
    }
  });
  return out;
}
// 틱톡 줄만 바꿔 끼움 (원래 틱톡이 있던 자리에)
function setTikTok(list, state) {
  TT_STATE = state;
  if (!list.length) return false;
  const at = D.partners.findIndex((p) => p.channel === "틱톡");
  const before = at < 0 ? D.partners.length : D.partners.slice(0, at).filter((p) => p.channel !== "틱톡").length;
  const base = D.partners.filter((p) => p.channel !== "틱톡");
  D.partners = [...base.slice(0, before), ...list, ...base.slice(before)];
  return true;
}
async function loadTikTok() {
  if (!D.tiktok || !D.tiktok.url) return;
  let ok = false;
  try {
    const r = await fetch(D.tiktok.url, { cache: "no-store" });
    const text = r.ok ? await r.text() : "";
    ok = !/^\s*</.test(text) && setTikTok(tiktokFromCSV(text), "live"); // 로그인 화면 등은 무시
  } catch (e) { /* 사본 그대로 */ }
  if (!ok) TT_STATE = "snap";
  if (curTab && curTab.id === "partners") {
    const typing = document.activeElement && document.activeElement.id === "pQ";
    if (typing) renderPartnerList(); else renderPartners(curTab, $("tabBody"));
  }
}
const ttNote = () => (TT_STATE === "live" ? "틱톡은 구글 시트 '틱톡 인플루언서' 탭에서 바로 불러온 목록이에요. 시트에 추가하면 여기에도 나와요."
  : TT_STATE === "snap" ? "틱톡은 구글 시트 '틱톡 인플루언서' 탭의 사본이에요. 지금은 시트를 불러오지 못했어요." : "틱톡 목록을 구글 시트에서 불러오는 중이에요…");

/* ── 제휴 후보 ── */
function renderPartners(tab, el) {
  const f = F.partners;
  const channels = uniq(D.partners.map((p) => p.channel));
  el.innerHTML = `${notesBlock({ items: [...(tab.notes || []), D.tiktok ? ttNote() : ""] })}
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

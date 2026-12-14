/* ============================================================
   단계 흐름과 왼쪽 안내
   - 흐름은 FLOW 배열 하나로 정해져요. 단계를 추가·삭제·순서 변경하려면 여기만 고치면 돼요.
   - 화면 전환은 <body data-step="..."> 값 하나로 CSS가 처리해요.
   - 오른쪽 베틀(loom.js): 쓰기 단계에서 키마다 한 올씩 엮이고, 확인 단계에서 남은 올이 다 엮이고,
     출력하면 띠가 앞사람들 곁으로 가서 쌓여요.
   ============================================================ */

// enabled:false 인 단계는 건너뛰어요. 새 단계를 만들 땐 index.html 에 <section class="copy" data-copy="새id"> 를 하나 추가하면 돼요.
const FLOW = [
  { id: "intro",    onEnter: enterIntro, onLeave: () => Drift.stop() },
  { id: "slot-a",   enabled: false },
  { id: "type",     onEnter: enterType, onLeave: leaveType },
  { id: "slot-b",   enabled: false },
  { id: "preview",  onEnter: enterPreview },
  { id: "printing", onEnter: enterPrinting },
  { id: "slot-c",   enabled: false },
  { id: "done",     onEnter: enterDone, onLeave: leaveDone },
];
if (params.has("slots")) FLOW.forEach((s) => { if (s.id.startsWith("slot-")) s.enabled = true; });

const state = { index: 0, text: "", plan: null, weave: null, canvas: null, printError: null };
$("#max").textContent = CONFIG.maxChars;

/* ---------- 흐름 이동 ---------- */
const isOn = (s) => s.enabled !== false;
const current = () => FLOW[state.index];

function goTo(id) {
  const next = FLOW.findIndex((s) => s.id === id);
  if (next < 0) return;
  const prev = current();
  prev.onLeave && prev.onLeave();
  state.index = next;

  document.body.dataset.step = id;
  document.querySelectorAll(".copy").forEach((el) => el.classList.toggle("active", el.dataset.copy === id));
  renderProgress(id);

  current().onEnter && current().onEnter();
  renderDevbar();
  bumpIdle();
}

function step(dir) {
  let i = state.index + dir;
  while (FLOW[i] && !isOn(FLOW[i])) i += dir;
  if (FLOW[i]) goTo(FLOW[i].id);
}

function restart() {
  state.text = "";
  state.plan = state.weave = state.canvas = state.printError = null;
  Loom.typing = false;
  Loom.reset();
  goTo("intro");
}

// 진행 표시: 쓰기 / 확인 / 출력 (실 세 가닥)
function renderProgress(id) {
  const order = FLOW.map((s) => s.id);
  const pos = order.indexOf(id);
  document.querySelectorAll(".progress li").forEach((li) => {
    const ids = li.dataset.for.split(" ");
    const first = Math.min(...ids.map((x) => order.indexOf(x)));
    const now = ids.includes(id);
    li.classList.toggle("now", now);
    li.classList.toggle("past", !now && first < pos);
    li.toggleAttribute("aria-current", now);
  });
}

document.addEventListener("click", (e) => {
  const btn = e.target.closest("[data-action]");
  if (!btn || btn.disabled) return;
  const a = btn.dataset.action;
  if (a === "next" || a === "print") step(1);
  else if (a === "back") step(-1);
  else if (a === "restart") restart();
});

document.addEventListener("keydown", (e) => {
  bumpIdle();
  if (e.key === "Escape") { restart(); return; }   // 운영자용 초기화
  const id = current().id;
  const plainKey = !e.metaKey && !e.ctrlKey && !e.altKey && e.key !== "Tab";
  if (id === "intro") {
    // 대기 화면은 시작 버튼으로만 넘어가요 (버튼에 커서가 있어 Enter·Space로도 눌려요)
    if (document.activeElement !== $("#start")) $("#start").focus();
  } else if (id === "type" && e.key === "Enter" && !e.isComposing && e.keyCode !== 229) {
    e.preventDefault();
    if (state.text.trim()) step(1);
    else showNotice("한 글자 이상 엮어 주세요");
  } else if (id === "preview" && e.key === "Enter" && !e.repeat && !e.target.closest("button")) {
    e.preventDefault();
    step(1);
  } else if (id === "preview" && e.key === "Backspace") {
    e.preventDefault();
    step(-1);                                   // 고쳐 쓰기
  }
});

/* ---------- 시작 ---------- */
function enterIntro() {
  Loom.typing = false;
  Loom.listening = false;
  Drift.start();                                  // 앞사람들의 띠가 떠다녀요
  setTimeout(() => $("#start").focus({ preventScroll: true }), 0);
}

/* ---------- 쓰기 ---------- */
let noticeTimer;
function enterType() {
  Loom.listening = false;
  Loom.resume();
  Loom.typing = true;
  Loom.focus();
  syncText(Loom.text());
}
function leaveType() { Loom.typing = false; }

// 쓰기 단계에선 어디를 눌러도 입력칸으로 커서가 돌아와요 (키오스크용)
document.addEventListener("pointerdown", (e) => {
  if (!e.target.closest("button, #devbar")) { e.preventDefault(); if (Loom.typing || Loom.listening) Loom.focus(); else if (current().id === "intro") $("#start").focus(); }
});

function showNotice(msg) {
  $("#notice").textContent = msg;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => ($("#notice").textContent = ""), 2500);
}
Loom.onReject = (why) => showNotice(why === "full" ? `${CONFIG.maxChars}자까지 엮을 수 있습니다` : "한글, 숫자, 쉼표, 마침표만 쓸 수 있습니다");
Loom.onChange = syncText;

function syncText(t) {
  state.text = t;
  const n = [...t].length;
  $("#count").textContent = n;
  $("#typed").textContent = t;
  $(".counter").classList.toggle("full", n >= CONFIG.maxChars);
  $("#to-preview").disabled = t.trim().length === 0;
  renderMeter(n);

  // 쓰는 동안 영수증 길이를 알려주고, 최대 길이를 넘으면 글자가 줄어든다고 알려줘요
  const live = $("#fit-live");
  if (!live) return;   // 길이 안내는 지금 뺐어요
  if (n === 0) { live.textContent = ""; live.classList.remove("shrink"); return; }
  const fit = planStrip(t);
  live.textContent = fitLiveMessage(fit);
  live.classList.toggle("shrink", isShrunk(fit));
}

// 글자 수 = 모듈 칸. 38칸이 한 글자씩 채워져요
function renderMeter(n) {
  const m = $("#meter");
  if (!m) return;   // 네모칸 표시는 지금 뺐어요
  if (m.children.length !== CONFIG.maxChars) {
    m.replaceChildren(...Array.from({ length: CONFIG.maxChars }, () => document.createElement("i")));
  }
  [...m.children].forEach((el, i) => el.classList.toggle("on", i < n));
}

/* ---------- 확인 ---------- */
async function enterPreview() {
  Loom.typing = false;
  await fontsReady();
  if (current().id !== "preview") return;
  state.weave = Loom.weave();                      // 화면에 엮인 띠와 같은 난수로 영수증을 그려요
  state.plan = planStrip(state.text);
  showPreview();
  await Loom.complete();                           // 남은 올을 북이 다 엮어요
}

// 실제로 나올 영수증을 작게 보여줘요
function showPreview() {
  state.canvas = renderStrip(state.plan, state.weave);
  $("#fit-note").textContent = state.printError || "";
  const box = $("#receipt");
  box.replaceChildren();                       // 예전 캔버스 크기에 칸이 끌려가지 않게, 비운 채로 재요
  const r = box.getBoundingClientRect();
  // 모든 영수증을 같은 비율(축척)로: 가장 긴 영수증(CONFIG.maxLengthMm)이 칸 높이에 꼭 맞는 축척.
  // 짧게 쓰면 영수증도 짧게 보여요. 폭은 칸을 넘지 않게.
  const boxH = r.height || innerHeight * 0.32, boxW = r.width || 300;
  const perDot = Math.min(boxH / (CONFIG.maxLengthMm * CONFIG.dotsPerMm), boxW / state.canvas.width);
  state.canvas.style.width = Math.round(state.canvas.width * perDot) + "px";
  state.canvas.style.height = Math.round(state.canvas.height * perDot) + "px";
  box.append(state.canvas);
  renderDevbar();
}

// 화면 크기가 바뀌면 미리보기 영수증 크기도 다시 맞춰요
addEventListener("resize", () => { if (current().id === "preview" && state.plan) showPreview(); });

/* ---------- 출력 ---------- */
async function enterPrinting() {
  Loom.typing = false;
  state.printError = null;
  await fontsReady();
  if (!state.canvas) {                                 // 개발 바로 바로 들어온 경우
    state.weave = Loom.weave();
    state.plan = planStrip(state.text || "엮다");
    state.canvas = renderStrip(state.plan, state.weave);
  }
  const img = $("#print-img");
  img.src = state.canvas.toDataURL("image/png");
  await img.decode().catch(() => {});
  setPageSize();

  if (CONFIG.printMode === "server") {
    try { await sendToPrinter(state.canvas); }
    catch (e) {
      console.error(e);
      if (current().id !== "printing") return;
      state.printError = `출력되지 않았습니다. 프린터 전원과 용지를 확인한 뒤 다시 눌러 주세요. (${e.message})`;
      goTo("preview");
      return;
    }
  }
  if (CONFIG.printMode === "dialog") window.print();   // 인쇄창이 닫힐 때까지 여기서 멈춰요
  if (current().id !== "printing") return;

  await Loom.release();                                // 띠가 아래로 빠졌다가 앞사람들 곁에 내려앉아요
  if (current().id === "printing") step(1);
}

/* ---------- 완료 ---------- */
let doneTimer;
function enterDone() {
  let left = CONFIG.doneResetSec;
  $("#done-count").textContent = left;
  doneTimer = setInterval(() => {
    left -= 1;
    $("#done-count").textContent = left;
    if (left <= 0) restart();
  }, 1000);
}
function leaveDone() { clearInterval(doneTimer); }

/* ---------- 무입력 자동 초기화: 치다 만 글은 한 자씩 풀고 처음으로 ---------- */
let idleTimer;
function bumpIdle() {
  clearTimeout(idleTimer);
  if (["intro", "printing", "done"].includes(current().id)) return;
  idleTimer = setTimeout(async () => {
    if (current().id === "type" && state.text) await Loom.unravel();
    restart();
  }, CONFIG.idleResetSec * 1000);
}

/* ---------- 개발 바 (?dev) ---------- */
const SIDE_LABEL = { top: "위끼리", bottom: "아래끼리", random: "랜덤" };
function renderDevbar() {
  if (!params.has("dev")) return;
  const bar = $("#devbar");
  bar.hidden = false;
  const w = CONFIG.weave;
  const now = Loom.weave();
  bar.innerHTML = `<span>${CONFIG.printMode} · 쌓인 띠 ${Loom.savedCount()}</span>` + FLOW.map((s, i) =>
    `<button data-dev="${s.id}" class="${i === state.index ? "on" : ""} ${isOn(s) ? "" : "off"}">${s.id}</button>`
  ).join("") +
    `<span>위빙</span>` +
    `<button data-weave="side">맞대기: ${SIDE_LABEL[w.side]}${w.side === "random" ? ` (이번 ${SIDE_LABEL[now.side]})` : ""}</button>` +
    `<button data-weave="blend">겹친 곳: ${w.blend === "xor" ? "비우기" : "검정"}</button>` +
    `<button data-weave="vary">한 줄 변주: ${w.vary.enabled ? "켜짐" : "꺼짐"}</button>` +
    `<button data-weave="roll">다시 뽑기 (겹침 ${Math.round(now.overlap * 100)}%)</button>`;
}
$("#devbar").addEventListener("click", (e) => {
  e.stopPropagation();
  const b = e.target.closest("[data-dev]");
  if (b) { goTo(b.dataset.dev); return; }
  const t = e.target.closest("[data-weave]");
  if (!t) return;
  const w = CONFIG.weave;
  const k = t.dataset.weave;
  if (k === "side") w.side = { random: "top", top: "bottom", bottom: "random" }[w.side];
  if (k === "blend") w.blend = w.blend === "xor" ? "union" : "xor";
  if (k === "vary") w.vary.enabled = !w.vary.enabled;
  const next = k === "roll" ? rollWeave() : { ...Loom.weave(), side: pickSide(), blend: w.blend };
  Loom.setWeave(next);
  if (current().id === "preview" && state.plan) { state.weave = next; showPreview(); }
  else renderDevbar();
});

/* 버튼마다 둘레 홈질(땀) SVG를 넣어요. 모양·색은 style.css 의 .btn .stitch */
function stitchButtons() {
  const NS = "http://www.w3.org/2000/svg";
  for (const b of document.querySelectorAll(".btn")) {
    if (b.querySelector(".stitch")) continue;
    const svg = document.createElementNS(NS, "svg");
    svg.setAttribute("class", "stitch");
    svg.setAttribute("aria-hidden", "true");
    const g = document.createElementNS(NS, "g");
    g.setAttribute("class", "sewn");
    const rect = (cls) => { const r = document.createElementNS(NS, "rect"); r.setAttribute("class", cls); return r; };
    svg.append(rect("hole"), g);
    g.append(rect("shade"), rect("thread"), rect("sheen"));
    // 시작 버튼: 올리면 아래에서부터 씨실이 한 줄씩 짜여 올라와요 (줄마다 북이 지나가는 방향이 바뀌어요)
    if (b.classList.contains("idle-start")) {
      const weft = document.createElement("span");
      weft.className = "weft";
      weft.setAttribute("aria-hidden", "true");
      const ROWS = 7;
      for (let k = 0; k < ROWS; k++) {
        const i = document.createElement("i");
        i.style.setProperty("--k", k);
        weft.append(i);
      }
      weft.style.setProperty("--rows", ROWS);
      b.prepend(weft);
    }
    b.append(svg);
  }
}
stitchButtons();

goTo("intro");

/* ============================================================
   타이핑 → 영수증 출력 MVP
   - 흐름은 FLOW 배열 하나로 정해져요. 단계를 추가·삭제·순서 변경하려면 여기만 고치면 돼요.
   - 화면 전환은 <body data-step="..."> 값 하나로 CSS가 처리해요.
   - 출력물: 입력한 글자가 옆으로 누운 채, 용지 길이 방향으로 한 줄로 길게 찍혀요.
   - 주소 옵션:  ?dev  개발 바 표시 / ?slots  빈 슬롯 단계 켜기 / ?sim  인쇄창 대신 가짜 출력
   ============================================================ */

const params = new URLSearchParams(location.search);

const CONFIG = {
  paperWidthMm: 80,          // 실제 영수증 용지 폭. 58mm 프린터면 58로
  printWidthMm: 64,          // 용지 폭 중 글자를 찍는 폭 (양옆 여백을 뺀 값). B300II 인쇄 가능 폭은 72mm
  dotsPerMm: 180 / 25.4,     // 출력 이미지 해상도. 빅솔론 SRP-B300II = 180dpi(약 7점/mm), 헤드 512점·인쇄폭 72mm
  stripPadMm: 10,            // 출력물 앞뒤 빈 여백
  maxLengthMm: 250,          // 한 사람이 가져가는 영수증 최대 길이. 넘으면 글자를 줄여서 이 길이에 맞춰요
  maxLines: 2,               // 글자가 작아지면 최대 몇 줄까지 나눠 찍을지
  minFontMm: 12,             // 가장 작아져도 이 크기는 지켜요. 최대 글자 수가 여기서 정해져요 (아래 maxChars)

  // 후가공: 줄마다 위아래 반전한 복사본을 맞대 붙여서 위빙처럼 보이게 해요
  weave: {
    enabled: true,
    side: "random",          // "top": 위(초성 쪽)끼리 / "bottom": 아래(받침 쪽)끼리 / "random": 장마다 둘 중 하나
    topChance: 0.5,          // side 가 "random" 일 때 위끼리가 나올 확률 (0~1)
    overlapBasePct: 0,       // 기본 겹침 (글자 크기의 %). 0 = 딱 붙음
    overlapRandomPct: 15,    // 여기에 0 ~ 이 값 사이 난수를 더해요. 영수증 한 장마다 새로 뽑아요
    blend: "union",          // "union": 겹친 곳도 검정 / "xor": 겹친 곳은 하얗게 비우기
    pairGapEm: 0.3,          // 두 줄일 때 반전 쌍끼리 사이 간격 (글자 크기 배수)

    // 한 줄(실) 안에서 글자를 따라가며 생기는 변주
    vary: {
      enabled: true,
      overlapSwingPct: 8,    // 겹침이 장 기본값에서 ± 이만큼 출렁여요 (글자 크기의 %)
      smooth: 0.7,           // 0 = 글자마다 제각각 튐, 1에 가까울수록 부드러운 물결
      maxOverlapPct: 35,     // 아무리 출렁여도 이보다 많이 겹치진 않아요 (0 아래로는 안 내려가요)
      sideSwitchChance: 0.18, // 글자를 지날 때마다 맞대는 방향이 바뀔 확률 (바뀌면 그 방향이 이어져요)
    },
  },
  endingAt: 0.85,            // 이 비율을 넘으면 종이에 분홍 줄 (롤 끝 표시)
  previewMinWidthPx: 110,    // 미리보기 종이가 이보다 가늘어지면 대신 화면 아래로 길게 늘어져요
  idleResetSec: 90,          // 아무 입력이 없으면 처음으로 (시작·출력·완료 화면 제외)
  doneResetSec: 8,           // 완료 화면에서 자동 복귀까지
  printMode: params.has("sim") ? "simulate" : "dialog", // dialog: 브라우저 인쇄창 / simulate: 가짜 출력
  demoLines: ["국민대 시각디자인", "글자가 블록이 돼요", "한 글자씩 쳐 보세요"],
};

// enabled:false 인 단계는 건너뛰어요. 추가 UX가 정해지면 slot을 켜거나 새 단계를 끼워 넣으면 돼요.
// 새 단계를 만들 땐 index.html 에 <section class="copy" data-copy="새id"> 를 하나 추가하면 돼요.
const FLOW = [
  { id: "intro",    onEnter: startDemo, onLeave: stopDemo },
  { id: "slot-a",   enabled: false },
  { id: "type",     onEnter: enterType },
  { id: "slot-b",   enabled: false },
  { id: "preview",  onEnter: enterPreview },
  { id: "printing", onEnter: enterPrinting },
  { id: "slot-c",   enabled: false },
  { id: "done",     onEnter: enterDone, onLeave: leaveDone },
];
// 최대 글자 수: 모든 줄을 다 써도 글자가 minFontMm 보다 작아지지 않는 만큼 (한글 한 글자 = 글자 크기 1칸)
// 80mm 용지·25cm·여백 1cm·최소 12mm·2줄이면 (250 - 20) / 12 × 2 = 38자
CONFIG.maxChars = Math.floor(((CONFIG.maxLengthMm - CONFIG.stripPadMm * 2) / CONFIG.minFontMm) * CONFIG.maxLines);

if (params.has("slots")) FLOW.forEach((s) => { if (s.id.startsWith("slot-")) s.enabled = true; });

// 폰트에 있는 글자만 받아요: 한글 음절·자모, 숫자, 공백, 쉼표, 마침표 (출력이 한 줄이라 줄바꿈은 없어요)
const ALLOWED = /[가-힣ㄱ-ㅎㅏ-ㅣᄀ-ᇿ0-9 ,.]/;

/* ---------- 상태 ---------- */
const state = { index: 0, text: "" };

const $ = (sel) => document.querySelector(sel);
const input = $("#input");
const paper = $("#paper");
const feed = $(".feed");
document.documentElement.style.setProperty("--paper-width", CONFIG.paperWidthMm + "mm");
$("#max").textContent = CONFIG.maxChars;

let printAnim = null;   // 출력 중 화면 속 종이 애니메이션
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const pxToMm = (px) => (px * 25.4) / 96;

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
  state.plan = state.weave = state.canvas = null;
  input.value = "";
  resetPaper();
  syncInput();
  goTo("intro");
}

// 상단 진행 표시: 쓰기 / 확인 / 출력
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
  if (id === "intro" && !e.metaKey && !e.ctrlKey && !e.altKey && e.key !== "Tab") {
    e.preventDefault();
    step(1);
  } else if (id === "preview" && e.key === "Enter" && !e.repeat && !e.target.closest("button")) {
    e.preventDefault();
    step(1);
  }
});

/* ---------- 시작 화면: 저절로 쳐지는 데모 ---------- */
let demoTimer;
function startDemo() {
  const el = $("#demo");
  let line = 0, i = 0, dir = 1;
  const tick = () => {
    const chars = [...CONFIG.demoLines[line]];
    el.textContent = chars.slice(0, i).join("");
    showTyped(el.textContent);
    let wait = 140 + Math.random() * 120;
    if (dir === 1 && i === chars.length) { dir = -1; wait = 2200; }
    else if (dir === -1 && i === 0) { dir = 1; line = (line + 1) % CONFIG.demoLines.length; wait = 500; }
    else { i += dir; if (dir === -1) wait = 45; }
    demoTimer = setTimeout(tick, wait);
  };
  el.textContent = "";
  showTyped("");
  demoTimer = setTimeout(tick, 1100); // 종이가 다 나온 뒤 시작
}
function stopDemo() { clearTimeout(demoTimer); }

/* ---------- 보통 글자 ↔ 서체 대응 표시 ---------- */
// 프린터 위 입력 줄에는 친 글을, 왼쪽 카드에는 마지막 글자 하나를 보여줘요
let lastPair = "";
function showTyped(text) {
  $("#typed-text").textContent = text;
  const last = [...text.replace(/[\s,.]/g, "")].pop() || "가";
  if (last === lastPair) return;
  lastPair = last;
  $("#pair-plain").textContent = last;
  $("#pair-geo").textContent = last;
  const pair = $(".pair");
  pair.classList.remove("bump");
  void pair.offsetWidth;               // 애니메이션 다시 시작
  pair.classList.add("bump");
}

/* ---------- 타이핑 ---------- */
let composing = false;
let noticeTimer;

function enterType() {
  resetPaper();
  input.readOnly = false;
  input.value = state.text;
  syncInput();
  setTimeout(() => { input.focus(); input.setSelectionRange(input.value.length, input.value.length); }, 0);
}

// 쓰기 단계에선 어디를 눌러도 입력칸으로 커서가 돌아와요 (키오스크용)
document.addEventListener("pointerup", (e) => {
  if (current().id === "type" && !e.target.closest("button")) input.focus();
});

function showNotice(msg) {
  $("#notice").textContent = msg;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => ($("#notice").textContent = ""), 2500);
}

function sanitize() {
  const before = input.value;
  const noBreaks = before.replace(/\r?\n/g, "");   // 줄바꿈은 조용히 빼요
  let clean = [...noBreaks].filter((ch) => ALLOWED.test(ch)).join("");
  let msg = "";
  if (clean.length !== noBreaks.length) msg = "한글, 숫자, 쉼표, 마침표만 쓸 수 있어요";
  if ([...clean].length > CONFIG.maxChars) {
    clean = [...clean].slice(0, CONFIG.maxChars).join("");
    msg = `${CONFIG.maxChars}자까지 쓸 수 있어요`;
  }
  if (clean !== before) {
    input.value = clean;
    input.setSelectionRange(clean.length, clean.length);
  }
  if (msg) showNotice(msg);
}

function autosize() {
  input.style.height = "auto";
  input.style.height = input.scrollHeight + "px";
}

function syncInput() {
  state.text = input.value;
  const n = [...state.text].length;
  $("#count").textContent = n;
  $(".counter").classList.toggle("full", n >= CONFIG.maxChars);
  $(".p-body").classList.toggle("empty", n === 0);
  paper.classList.toggle("ending", n >= CONFIG.maxChars * CONFIG.endingAt);
  $("#to-preview").disabled = state.text.trim().length === 0;
  showTyped(state.text);
  autosize();

  // 쓰는 동안 영수증 길이를 알려주고, 최대 길이를 넘으면 글자가 줄어든다고 알려줘요
  const live = $("#fit-live");
  if (current().id !== "type" || n === 0) { live.textContent = ""; live.classList.remove("shrink"); return; }
  const fit = planStrip(state.text);
  live.textContent = fitLiveMessage(fit);
  live.classList.toggle("shrink", isShrunk(fit));
}

input.addEventListener("compositionstart", () => (composing = true));
input.addEventListener("compositionend", () => { composing = false; sanitize(); syncInput(); });
input.addEventListener("input", () => { if (!composing) sanitize(); syncInput(); bumpIdle(); });
input.addEventListener("keydown", (e) => {
  // Enter = 다 썼어요 (한글 조합 중 Enter 는 글자 확정만 하게 두어요)
  if (e.key !== "Enter" || e.isComposing || e.keyCode === 229) return;
  e.preventDefault();
  if (!$("#to-preview").disabled) step(1);
});

/* ---------- 출력물: 옆으로 누운 글 + 위빙 후가공 ---------- */

// 글자 길이를 글자 크기 단위(em)로 재요. 이 폰트는 한글 한 글자가 정확히 1em 이에요.
const measureCtx = document.createElement("canvas").getContext("2d");
function emWidth(s) {
  measureCtx.font = '100px "Geodeup2"';
  return measureCtx.measureText(s).width / 100;
}
const fontsReady = () => document.fonts.load('10px "Geodeup2"').then(() => document.fonts.ready);

// 줄 하나가 용지 폭 방향으로 차지하는 칸 수 (글자 크기 배수). 위빙이면 원본 + 반전본 = 2칸 (겹침 0 기준)
const bandEm = () => (CONFIG.weave.enabled ? 2 : 1);
const pairGapEm = () => (CONFIG.weave.enabled ? CONFIG.weave.pairGapEm : 0.15);
// 줄 수에 따라 용지 폭에 들어가는 최대 글자 크기
const maxFontFor = (nLines) => CONFIG.printWidthMm / (nLines * bandEm() + (nLines - 1) * pairGapEm());

// 한 줄로 찍을지, 두 줄로 나눠 찍을지 정하고 글자 크기와 길이를 계산해요.
//  - 한 줄: 25cm 안에서, 용지 폭이 허락하는 만큼 크게
//  - 여러 줄: 줄 길이가 최대한 비슷하게 나누고, 비슷하면 띄어쓰기 자리에서 나눠요
//  - 둘 중 글자가 더 크게 나오는 쪽을 골라요
function planStrip(text) {
  const t = text.trim();
  const pad = CONFIG.stripPadMm * 2;
  const room = CONFIG.maxLengthMm - pad;   // 여백 뺀 글자 길이 한도
  const widestOf = (lines) => Math.max(...lines.map(emWidth), 0.01);
  const fontFor = (lines) => Math.min(maxFontFor(lines.length), room / widestOf(lines));

  let best = { lines: [t], font: fontFor([t]) };
  const chars = [...t];
  if (CONFIG.maxLines >= 2 && chars.length > 1) {
    const splits = [];
    for (let i = 1; i < chars.length; i++) {
      const a = chars.slice(0, i).join("").trim();
      const b = chars.slice(i).join("").trim();
      if (!a || !b) continue;
      splits.push({ lines: [a, b], w: Math.max(emWidth(a), emWidth(b)), atSpace: chars[i] === " " || chars[i - 1] === " " });
    }
    if (splits.length) {
      const minW = Math.min(...splits.map((s) => s.w));
      const even = splits.find((s) => s.w === minW);
      const spaced = splits.filter((s) => s.atSpace && s.w <= minW * 1.15).sort((x, y) => x.w - y.w)[0];
      let pick = even;
      if (spaced && fontFor(spaced.lines) >= CONFIG.minFontMm) pick = spaced;
      const two = { lines: pick.lines, font: fontFor(pick.lines) };
      if (two.font > best.font) best = two;
    }
  }
  best.lengthMm = pad + widestOf(best.lines) * best.font;
  return best;
}

// 영수증 한 장마다 새로 뽑아요: 겹침 = 기본값 + 0 ~ 랜덤 범위, 맞대는 방향 = 설정값 또는 랜덤,
// 그리고 한 줄 안 변주에 쓸 난수 시드. 시드가 같으면 미리보기와 출력이 똑같이 그려져요.
const pickSide = () => {
  const w = CONFIG.weave;
  if (w.side !== "random") return w.side;
  return Math.random() < w.topChance ? "top" : "bottom";
};
function rollWeave() {
  const w = CONFIG.weave;
  const pct = w.overlapBasePct + Math.random() * w.overlapRandomPct;
  return { overlap: pct / 100, side: pickSide(), blend: w.blend, seed: (Math.random() * 2 ** 32) >>> 0 };
}

// 시드로 항상 같은 순서의 난수를 내는 작은 난수 생성기 (mulberry32)
function seededRandom(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// 한 줄의 글자마다 겹침(0~1, 글자 크기 대비)과 맞대는 방향을 정해요.
//  - 겹침: 장 기본값 중심으로 부드럽게 출렁이는 물결 (앞 글자 값을 이어받아요)
//  - 방향: 장 기본 방향에서 시작해, 글자마다 일정 확률로 바뀌고 바뀐 방향이 이어져요
function varyLine(count, weave, rand) {
  const v = CONFIG.weave.vary;
  const out = [];
  let wave = 0;
  let side = weave.side;
  const keep = Math.sqrt(1 - v.smooth * v.smooth);  // 물결 크기가 smooth 와 상관없이 비슷하게
  for (let i = 0; i < count; i++) {
    if (!v.enabled) { out.push({ overlap: weave.overlap, side: weave.side }); continue; }
    wave = v.smooth * wave + keep * (rand() * 2 - 1);
    const pct = weave.overlap * 100 + wave * v.overlapSwingPct;
    if (i > 0 && rand() < v.sideSwitchChance) side = side === "top" ? "bottom" : "top";
    out.push({ overlap: Math.min(Math.max(pct, 0), v.maxOverlapPct) / 100, side });
  }
  return out;
}

// 출력 이미지를 그려요. 결과는 용지 방향(세로로 긴) 캔버스이고, 1mm = dotsPerMm 픽셀이에요.
function renderStrip(plan, weave) {
  const k = CONFIG.dotsPerMm;
  const f = plan.font * k;                        // 글자 크기 (px)
  const pad = CONFIG.stripPadMm * k;
  const paperW = Math.round(CONFIG.paperWidthMm * k);
  const lenPx = Math.round(plan.lengthMm * k);
  const w = CONFIG.weave.enabled ? weave : null;
  const bandH = w ? 2 * f : f;                    // 겹침 0 기준 한 줄 폭 (글자 크기 계산과 같은 기준)
  const gap = pairGapEm() * f;
  const used = plan.lines.length * bandH + (plan.lines.length - 1) * gap;
  const ASC = 0.4;                                // 폰트 윗선 = 기준선 위 0.4em (ascender 800 / 2000)

  // 1) 글 방향(가로)으로 그려요: 가로 = 영수증 길이, 세로 = 용지 폭
  const text = document.createElement("canvas");
  text.width = lenPx;
  text.height = paperW;
  const c = text.getContext("2d");
  c.font = `${f}px "Geodeup2"`;
  c.textBaseline = "alphabetic";
  c.fillStyle = "#000";
  if (w && w.blend === "xor") c.globalCompositeOperation = "xor";   // 겹친 곳은 비워요

  const rand = seededRandom(w ? w.seed : 1);
  let y = (paperW - used) / 2;                    // 용지 폭 가운데 정렬
  for (const line of plan.lines) {
    if (!w) { c.fillText(line, pad, y + ASC * f); y += bandH + gap; continue; }

    // 실의 가운데 축. 원본과 반전본이 이 축을 기준으로 함께 모였다 벌어졌다 해요
    const axis = y + f;
    const chars = [...line];
    const looks = varyLine(chars.length, w, rand);
    let x = pad;
    chars.forEach((ch, i) => {
      const o = looks[i].overlap * f;
      // bottom: 원본이 위, 반전본이 아래 (받침 쪽끼리 맞닿음) / top: 원본이 아래 (초성 쪽끼리 맞닿음)
      const top = looks[i].side === "bottom" ? axis - f + o / 2 : axis - o / 2;
      c.fillText(ch, x, top + ASC * f);
      c.save();
      c.translate(0, 2 * axis);
      c.scale(1, -1);                             // 축 기준 위아래 반전 (롤지 기준으로는 좌우반전)
      c.fillText(ch, x, top + ASC * f);
      c.restore();
      x += c.measureText(ch).width;
    });
    y += bandH + gap;
  }

  // 2) 용지 방향으로 돌려요: 시계 방향 90°, 첫 줄이 오른쪽에 와요
  const out = document.createElement("canvas");
  out.width = paperW;
  out.height = lenPx;
  const p = out.getContext("2d");
  p.fillStyle = "#fff";
  p.fillRect(0, 0, paperW, lenPx);
  p.translate(paperW, 0);
  p.rotate(Math.PI / 2);
  p.drawImage(text, 0, 0);
  return out;
}

const cm = (mm) => (mm / 10).toFixed(1).replace(/\.0$/, "");
const maxCm = cm(CONFIG.maxLengthMm);
const isShrunk = ({ lines, font }) => lines.length > 1 || font < maxFontFor(1) - 0.01;

// 확인 화면 안내
function fitMessage({ lines, font, lengthMm }) {
  if (lines.length > 1) return `${maxCm}cm에 맞추려고 ${lines.length}줄로 나눠, 글자를 약 ${cm(font)}cm 크기로 찍어요.`;
  if (isShrunk({ lines, font })) return `${maxCm}cm에 맞추려고 글자를 약 ${cm(font)}cm 크기로 줄였어요.`;
  return `영수증 길이는 약 ${Math.round(lengthMm / 10)}cm예요.`;
}

// 쓰기 화면 안내
function fitLiveMessage({ lines, font, lengthMm }) {
  if (lines.length > 1) return `${lines.length}줄로 나눠 찍혀요 (글자 약 ${cm(font)}cm)`;
  if (isShrunk({ lines, font })) return `${maxCm}cm를 넘어서 글자가 작아져요 (글자 약 ${cm(font)}cm)`;
  return `영수증 길이 약 ${Math.round(lengthMm / 10)}cm / 최대 ${maxCm}cm`;
}

// 화면 속 종이를 처음(가로쓰기 입력칸) 모양으로 되돌려요
function resetPaper() {
  printAnim && printAnim.cancel();
  printAnim = null;
  paper.classList.remove("strip-mode", "torn");
  feed.style.width = "";
  $("#p-strip").replaceChildren();
  $(".stage").scrollTo(0, 0);
}

async function enterPreview() {
  input.readOnly = true;
  input.blur();
  await fontsReady();
  if (current().id !== "preview") return;
  if (!paper.classList.contains("strip-mode")) state.previewMaxW = feed.getBoundingClientRect().width; // 쓰기 단계 종이 폭

  state.plan = planStrip(state.text);
  state.weave = rollWeave();                      // 미리보기에 들어올 때마다 새로 뽑아요
  showPreview();
}

// 출력 이미지를 그려서, 화면에 맞게 같은 비율로 줄여 보여줘요
function showPreview() {
  state.canvas = renderStrip(state.plan, state.weave);
  $("#fit-note").textContent = fitMessage(state.plan);
  paper.classList.add("strip-mode");
  $("#p-strip").replaceChildren(state.canvas);

  const mmToPx = (mm) => (mm * 96) / 25.4;
  const realW = mmToPx(CONFIG.paperWidthMm);
  const realH = mmToPx(state.plan.lengthMm);
  const availH = window.innerHeight - feed.getBoundingClientRect().top - 40;
  let scale = Math.min(state.previewMaxW / realW, availH / realH);
  scale = Math.max(scale, CONFIG.previewMinWidthPx / realW);
  state.canvas.style.width = realW * scale + "px";
  feed.style.width = realW * scale + "px";
  renderDevbar();
}

/* ---------- 출력 ---------- */
function setPageSize() {
  // 감열 프린터는 길이가 자유라서, 출력 이미지 실제 길이에 맞춰 용지 크기를 지정해요.
  // 용지를 세로(폭 < 길이)로 정해두면 크롬은 인쇄창에서 가로/세로 선택을 숨기고 세로로만 찍어요.
  // 이미지보다 용지가 조금이라도 짧으면 빈 두 번째 페이지가 생기니, 픽셀 높이로 올림해요.
  const hMm = Math.ceil(state.canvas.height / CONFIG.dotsPerMm);
  $("#page-size").textContent = `@page { size: ${CONFIG.paperWidthMm}mm ${hMm}mm; margin: 0; }`;
  document.documentElement.style.setProperty("--page-h", hMm + "mm");
  return hMm;
}

async function enterPrinting() {
  input.readOnly = true;
  await fontsReady();
  if (!state.canvas) {                                 // 개발 바로 바로 들어온 경우
    state.plan = planStrip(state.text);
    state.weave = rollWeave();
    state.canvas = renderStrip(state.plan, state.weave);
  }
  // 미리보기와 똑같은 이미지(같은 겹침값)를 인쇄용으로 넣어요
  const img = $("#print-img");
  img.src = state.canvas.toDataURL("image/png");
  await img.decode().catch(() => {});
  const lenMm = setPageSize();

  // TODO(프린터 확정 후): 여기서 실제 출력 방식으로 교체
  //  - 크롬 키오스크 무음 인쇄(--kiosk-printing)면 window.print() 그대로 (바로 돌아와요)
  //  - ESC/POS(WebUSB·로컬 서버)면 state.canvas 픽셀을 래스터 명령으로 보내면 돼요
  if (CONFIG.printMode === "dialog") window.print();   // 인쇄창이 닫힐 때까지 여기서 멈춰요
  if (current().id !== "printing") return;             // 그 사이 Esc로 초기화된 경우

  $(".stage").scrollTo({ top: 0, behavior: "smooth" }); // 길게 내려 봤다면 프린터가 보이게
  // 화면 속 종이: 프린터 안으로 들어갔다가, 출력물 길이에 비례해 뚝뚝 끊기며 나와요
  const dur = Math.min(6000, Math.max(1800, lenMm * 5));
  printAnim = paper.animate(
    [{ transform: "translateY(-100%)" }, { transform: "none" }],
    { duration: dur, easing: `steps(${Math.round(dur / 110)})`, fill: "forwards" }
  );
  try { await printAnim.finished; } catch { return; }  // 취소되면 여기서 끝
  if (current().id !== "printing") return;

  printAnim.cancel();
  printAnim = null;
  paper.classList.add("torn");                          // 종이가 찢겨 떨어지고
  await wait(900);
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

/* ---------- 무입력 자동 초기화 ---------- */
let idleTimer;
function bumpIdle() {
  clearTimeout(idleTimer);
  if (["intro", "printing", "done"].includes(current().id)) return;
  idleTimer = setTimeout(restart, CONFIG.idleResetSec * 1000);
}
document.addEventListener("pointerdown", bumpIdle);

/* ---------- 개발 바 ---------- */
const SIDE_LABEL = { top: "위끼리", bottom: "아래끼리", random: "랜덤" };
function renderDevbar() {
  if (!params.has("dev")) return;
  const bar = $("#devbar");
  bar.hidden = false;
  const w = CONFIG.weave;
  const pct = state.weave ? Math.round(state.weave.overlap * 100) : "-";
  bar.innerHTML = `<span>${CONFIG.printMode}</span>` + FLOW.map((s, i) =>
    `<button data-dev="${s.id}" class="${i === state.index ? "on" : ""} ${isOn(s) ? "" : "off"}">${s.id}</button>`
  ).join("") +
    `<span>위빙</span>` +
    `<button data-weave="enabled">${w.enabled ? "켜짐" : "꺼짐"}</button>` +
    `<button data-weave="side">맞대기: ${SIDE_LABEL[w.side]}${w.side === "random" && state.weave ? ` (이번 장 ${SIDE_LABEL[state.weave.side]})` : ""}</button>` +
    `<button data-weave="blend">겹친 곳: ${w.blend === "xor" ? "비우기" : "검정"}</button>` +
    `<button data-weave="vary">한 줄 변주: ${w.vary.enabled ? "켜짐" : "꺼짐"}</button>` +
    `<button data-weave="roll">겹침 다시 뽑기 (지금 ${pct}%)</button>`;
}
$("#devbar").addEventListener("click", (e) => {
  e.stopPropagation();
  const b = e.target.closest("[data-dev]");
  if (b) {
    paper.classList.remove("torn");
    goTo(b.dataset.dev);
    return;
  }
  // 위빙 설정 바꿔 보기: 미리보기 화면이면 바로 다시 그려요
  const t = e.target.closest("[data-weave]");
  if (!t) return;
  const w = CONFIG.weave;
  const k = t.dataset.weave;
  if (k === "enabled") w.enabled = !w.enabled;
  if (k === "side") w.side = { random: "top", top: "bottom", bottom: "random" }[w.side];   // 랜덤 → 위 → 아래 → 랜덤
  if (k === "blend") w.blend = w.blend === "xor" ? "union" : "xor";
  if (k === "vary") w.vary.enabled = !w.vary.enabled;
  if (state.weave) { state.weave.side = pickSide(); state.weave.blend = w.blend; }
  if (k === "roll" || !state.weave) state.weave = rollWeave();
  if (current().id === "preview" && state.plan) {
    state.plan = planStrip(state.text);   // 위빙을 켜고 끄면 글자 크기가 달라져요
    showPreview();
  } else {
    renderDevbar();
  }
});

goTo("intro");

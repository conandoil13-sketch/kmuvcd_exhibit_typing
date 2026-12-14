/* ============================================================
   출력 쪽: 설정(CONFIG), 글자 거르기, 영수증 길이 계산, 위빙 후가공, 출력 이미지, 프린터로 보내기
   화면(베틀)은 loom.js, 단계 흐름과 안내 문구는 app.js 가 맡아요.
   주소 옵션:  ?dev  점검 바 / ?slots  빈 슬롯 단계 켜기 / ?sim  가짜 출력 / ?dialog  인쇄창으로 출력 / ?reset  쌓인 띠 지우기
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
  idleResetSec: 90,          // 아무 입력이 없으면 처음으로 (시작·출력·완료 화면 제외). 치다 만 글은 한 자씩 풀려요
  doneResetSec: 8,           // 완료 화면에서 자동 복귀까지
  // dialog: 브라우저 인쇄창 / simulate: 가짜 출력 / server: 로컬 출력 서버(tools/print-server.js)로 바로 보내기
  // 출력 서버로 열면 시작할 때 자동으로 server 로 바뀌어요
  printMode: params.has("sim") ? "simulate" : "dialog",
  printer: {
    headDots: 512,           // SRP-B300II 헤드 점 수 (인쇄 가능 폭 72mm). 이미지 가운데를 이 폭만큼 잘라 보내요
    threshold: 128,          // 이보다 어두운 점만 찍어요 (감열 프린터는 검정·흰색 두 가지뿐)
    feedMm: 4,               // 자르기 전에 더 내보내는 길이
    cut: true,               // 다 찍고 자동으로 자르기
  },
};

// 최대 글자 수: 모든 줄을 다 써도 글자가 minFontMm 보다 작아지지 않는 만큼 (한글 한 글자 = 글자 크기 1칸)
// 80mm 용지·25cm·여백 1cm·최소 12mm·2줄이면 (250 - 20) / 12 × 2 = 38자
CONFIG.maxChars = Math.floor(((CONFIG.maxLengthMm - CONFIG.stripPadMm * 2) / CONFIG.minFontMm) * CONFIG.maxLines);

// 폰트에 있는 글자만 받아요: 한글 음절·자모, 숫자, 공백, 쉼표, 마침표 (출력이 한 줄이라 줄바꿈은 없어요)
const ALLOWED = /[가-힣ㄱ-ㅎㅏ-ㅣᄀ-ᇿ0-9 ,.]/;

const $ = (sel) => document.querySelector(sel);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
document.documentElement.style.setProperty("--paper-width", CONFIG.paperWidthMm + "mm");

/* ---------- 출력물: 옆으로 누운 글 + 위빙 후가공 ---------- */

// 글자 길이를 글자 크기 단위(em)로 재요. 이 폰트는 한글 한 글자가 정확히 1em 이에요.
const measureCtx = document.createElement("canvas").getContext("2d");
function emWidth(s) {
  measureCtx.font = '100px "Geodeup2"';
  return measureCtx.measureText(s).width / 100;
}
// 글자가 위에서부터 쓰는 모듈 줄 수 (한 줄 = 1/6em). 이 서체는 초성·중성이 위 절반, 받침이 아래 절반이라
// 받침 없는 글자·공백은 3, 받침 있는 글자는 6이에요. 화면 띠의 간격과 영수증 위빙 맞대기에 같이 써요
const ROWS = 6;
const rowCache = new Map();
function rowsOf(ch) {
  if (rowCache.has(ch)) return rowCache.get(ch);
  measureCtx.font = '100px "Geodeup2"';
  const m = measureCtx.measureText(ch);
  const bottom = (m.fontBoundingBoxAscent + m.actualBoundingBoxDescent) / 100;   // 글자 위에서 잉크 아래 끝까지 (em)
  const rows = Math.min(ROWS, Math.max(1, Math.ceil(bottom * ROWS - 0.15)));
  if (document.fonts.check('10px "Geodeup2"')) rowCache.set(ch, rows);
  return rows;
}

// 화면 띠의 글자 한 칸 = 영수증 한 글자를 용지 방향으로 본 모양이에요.
// 영수증은 글을 옆으로 눕혀 쓰고(글자 윗부분이 오른쪽) 위아래 반전본을 맞댄 뒤 90° 돌려요.
// 그걸 용지 방향에서 보면: 시계 방향으로 누운 글자 + 그 좌우 반전본이 폭 2칸 띠 안에 나란히 있어요.
// 칸 길이는 글자 폭(한글 = 1칸). 아래 자리 계산은 renderStrip 을 돌린 결과와 같아요 (단위: 글자 크기 배수)
const picksFor = (ch) => Math.max(1, Math.round(emWidth(ch) * ROWS));   // 띠에서 글자가 차지하는 올 수
function cellPlace(ch, look) {
  const o = look.overlap;
  if (look.side !== "bottom") return { a: o / 2, b: 1 - o / 2 };
  const e = 1 - rowsOf(ch) / ROWS;                // 받침 없는 글자는 빈 아래쪽만큼 축 쪽으로 당겨요 (영수증과 같아요)
  return { a: 1 - o / 2 - e, b: o / 2 + e };
}
// 캔버스에 한 칸 그리기. (x0, y0) = 띠 왼쪽 위, s = 글자 크기(px)
function drawCell(g, ch, look, s, x0, y0) {
  const p = cellPlace(ch, look);
  g.save(); g.translate(x0 + (p.a + 1) * s, y0); g.rotate(Math.PI / 2); g.fillText(ch, 0, 0.4 * s); g.restore();
  g.save(); g.translate(x0 + p.b * s, y0); g.scale(-1, 1); g.rotate(Math.PI / 2); g.fillText(ch, 0, 0.4 * s); g.restore();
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
      // 아래(받침 쪽)끼리 맞댈 때 받침 없는 글자는 아래 절반이 비어 있어요. 그만큼 축 쪽으로 당겨 잉크끼리 맞닿게 해요
      const empty = (1 - rowsOf(ch) / ROWS) * f;
      const top = looks[i].side === "bottom" ? axis - f + o / 2 + empty : axis - o / 2;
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
  if (lines.length > 1) return `${maxCm}cm에 맞추려고 ${lines.length}줄로 나눠, 글자를 약 ${cm(font)}cm 크기로 찍습니다.`;
  if (isShrunk({ lines, font })) return `${maxCm}cm에 맞추려고 글자를 약 ${cm(font)}cm 크기로 줄였습니다.`;
  return `영수증 길이는 약 ${Math.round(lengthMm / 10)}cm입니다.`;
}

// 쓰기 화면 안내
function fitLiveMessage({ lines, font, lengthMm }) {
  if (lines.length > 1) return `${lines.length}줄로 나눠 찍힙니다 (글자 약 ${cm(font)}cm)`;
  if (isShrunk({ lines, font })) return `${maxCm}cm를 넘어서 글자가 작아집니다 (글자 약 ${cm(font)}cm)`;
  return `영수증 길이 약 ${Math.round(lengthMm / 10)}cm / 최대 ${maxCm}cm`;
}


/* ---------- 출력 ---------- */
// 캔버스를 ESC/POS 래스터 명령(GS v 0)으로 바꿔요. 드라이버 없이 프린터가 바로 알아듣는 형식이에요.
function toEscPos(canvas) {
  const P = CONFIG.printer;
  const W = P.headDots, bytesW = W / 8;
  const x0 = Math.round((canvas.width - W) / 2);       // 80mm 이미지 가운데 72mm(512점)만
  const H = canvas.height;
  const px = canvas.getContext("2d").getImageData(0, 0, canvas.width, H).data;
  const bits = new Uint8Array(bytesW * H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const sx = x + x0;
      if (sx < 0 || sx >= canvas.width) continue;
      const i = (y * canvas.width + sx) * 4;
      const lum = (px[i] * 299 + px[i + 1] * 587 + px[i + 2] * 114) / 1000;
      const dark = px[i + 3] > 0 && lum < P.threshold;
      if (dark) bits[y * bytesW + (x >> 3)] |= 0x80 >> (x & 7);
    }
  }
  const parts = [[0x1b, 0x40]];                         // ESC @ 초기화
  const band = 256;                                     // 한 번에 보내는 줄 수
  for (let y = 0; y < H; y += band) {
    const h = Math.min(band, H - y);
    parts.push([0x1d, 0x76, 0x30, 0, bytesW & 255, bytesW >> 8, h & 255, h >> 8]);
    parts.push(bits.subarray(y * bytesW, (y + h) * bytesW));
  }
  const feedDots = Math.round(P.feedMm * CONFIG.dotsPerMm);
  parts.push([0x1b, 0x4a, Math.min(255, feedDots)]);    // ESC J n: n점 내보내기
  if (P.cut) parts.push([0x1d, 0x56, 0x42, 0]);         // GS V 66 0: 자르기 위치까지 보내고 자르기
  const total = parts.reduce((n, a) => n + a.length, 0);
  const out = new Uint8Array(total);
  let o = 0;
  for (const a of parts) { out.set(a, o); o += a.length; }
  return out;
}

async function sendToPrinter(canvas) {
  const res = await fetch("../api/print", {
    method: "POST",
    headers: { "Content-Type": "application/octet-stream" },
    body: toEscPos(canvas),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok || !j.ok) throw new Error(j.error || `출력 서버 응답 ${res.status}`);
}

// 출력 서버(tools/print-server.js)로 열렸으면 인쇄창 대신 프린터로 바로 보내요
async function detectPrintServer() {
  if (params.has("sim") || params.has("dialog")) return;
  try {
    const r = await fetch("../api/printer", { cache: "no-store" });
    if (!r.ok) return;
    const j = await r.json();
    CONFIG.printMode = "server";
    if (!j.ok) console.warn("프린터 확인 필요:", j);
    if (typeof renderDevbar === "function") renderDevbar();
  } catch { /* 정적 호스팅(GitHub Pages 등)이면 그대로 인쇄창 */ }
}
detectPrintServer();

function setPageSize() {
  // 감열 프린터는 길이가 자유라서, 출력 이미지 실제 길이에 맞춰 용지 크기를 지정해요.
  // 용지를 세로(폭 < 길이)로 정해두면 크롬은 인쇄창에서 가로/세로 선택을 숨기고 세로로만 찍어요.
  // 이미지보다 용지가 조금이라도 짧으면 빈 두 번째 페이지가 생기니, 픽셀 높이로 올림해요.
  const hMm = Math.ceil(state.canvas.height / CONFIG.dotsPerMm);
  $("#page-size").textContent = `@page { size: ${CONFIG.paperWidthMm}mm ${hMm}mm; margin: 0; }`;
  document.documentElement.style.setProperty("--page-h", hMm + "mm");
  return hMm;
}


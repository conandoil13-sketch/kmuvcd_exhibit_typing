/* ============================================================
   베틀: 키를 칠 때마다 글자가 실 한 올씩 엮여요 (친구 버전 typing 2/weave.js 에서 옮겨 왔어요)
   - 한 사람 = 세로 띠 하나. 첫 글자가 맨 위, 새 글자는 그 아래에 놓여요.
   - 친 글은 먼저 밑그림으로 놓이고, 키를 칠 때마다 서체 픽셀 한 줄(한 올)이 위에서부터 짜여요. 북(커서)은 올마다 좌우를 번갈아 지나가요.
   - 한 올 = 서체 모듈 한 줄(1/6em). 받침 있는 글자는 6올, 받침 없는 글자·공백은 위 절반만 쓰니 3올이에요.
     띠에서도 글자가 차지하는 만큼만 내려가서, 받침 없는 글자 뒤가 비어 보이지 않아요 (영수증 출력 간격은 그대로)
   - Backspace: 마지막 글자를 지우고, 그 글자의 올은 마지막 올부터 거꾸로 풀려요.
   - 다 쓰면(확인 단계) 남은 올을 북이 자동으로 다 짜 넣고, 출력하면 띠가 아래로 빠졌다가 왼쪽 앞사람들 곁에 내려앉아요.
   - 띠의 글자 모양(겹침·맞대는 방향)은 영수증과 같은 난수(weave)를 써요. 화면에 짜인 띠 = 출력되는 영수증이에요.
   단계 흐름(app.js)이 Loom.typing 을 켜고 끄고, complete() / release() / reset() 을 불러요.
   ============================================================ */

const LOOM = {
  edges: [0, 0.17, 0.33, 0.5, 0.67, 0.83, 1],  // 한 글자 안 올 경계 (글자 위에서부터, em)
  stepMs: 30,            // 키를 쳐서 한 올 짤 때 북이 끊어 움직이는 간격
  autoTotalMs: 2600,     // 확인 단계에서 남은 올을 다 짜는 데 쓰는 시간 (올이 많아도 이 안에서)
  charsTall: 8,          // 화면 높이에 들어갈 글자 수. 커서가 화면 아래에 닿으면 띠가 한 글자씩 위로 올라가요
  eraseGapMs: 90,        // 치다 만 글을 풀 때 한 글자 풀린 뒤 쉬는 시간
  keepCols: 60,          // 저장해 둘 앞사람 띠 수
  dropSteps: 8, dropStepMs: 55,     // 왼쪽 칸에 내려앉을 때 끊는 횟수·간격
  feedStepMs: 70,                    // 출력 뒤 띠가 글자 한 칸씩 끊어 내려가는 간격
  shiftSteps: 3, shiftStepMs: 60,    // 앞사람 띠들이 한 칸 물러날 때
  glideSteps: 6, glideStepMs: 35,    // 북이 처음 자리로 미끄러져 돌아갈 때
  colGapEm: 0.5,         // 띠 사이 간격 (글자 크기 배수)
  storeKey: "typing-cols",
  // 앞사람 띠 색: 띠마다 칩 하나 (같은 띠는 늘 같은 색). 쌓이면 여러 색이 섞여 지의류 군락처럼 보여요
  clothChips: ["--chip-sky", "--chip-cyan", "--chip-lilac", "--chip-periwinkle", "--chip-blue", "--chip-teal"],
};
const PER = LOOM.edges.length - 1;   // 받침 있는 글자의 올 수 = 6 (서체 모듈 한 줄 = 한 올 = 1/6em)

const Loom = (() => {
  const root = document.documentElement.style;
  const input = $("#input");
  const patternEl = $("#pattern"), wovenEl = $("#woven"), wind = $("#wind");
  const shuttle = $("#shuttle"), nowCol = $("#now"), colsEl = $("#cols"), plainEl = $("#plain");
  if (params.has("reset")) localStorage.removeItem(LOOM.storeKey);

  const api = {
    typing: false,                 // 쓰기 단계에서만 키를 받아요
    onChange: () => {},            // 글이 바뀌면 app.js 가 안내 문구를 고쳐요
    onReject: () => {},            // 못 쓰는 글자·글자 수 초과
  };

  /* ---------- 크기 ---------- */
  let F = 0, M = 0, nowX = 0;
  function layout() {
    F = Math.floor((innerHeight * 0.95) / (LOOM.charsTall + 0.4));
    F -= F % 2;
    M = Math.round(F * 0.16);
    root.setProperty("--f", F + "px");
    root.setProperty("--m", M + "px");
    const side = Math.max(Math.round(innerWidth * 0.05), Math.round(2.45 * F));  // 북이 오른쪽에서 쉴 자리 + 세로 한글 자리
    nowX = innerWidth - side - 2 * F;
    nowCol.style.left = nowX + "px";
    colsEl.style.right = innerWidth - nowX + F * 1.6 + "px";
    const lefts = [nowX];
    for (let k = 0; k < colsFit(); k++) lefts.push(nowX - F * 1.6 - 2 * F - k * F * (2 + LOOM.colGapEm));
    $("#warp").replaceChildren(...lefts.filter((x) => x > -2 * F).map((x, i) => {
      const el = document.createElement("i");
      el.style.left = x + "px";
      if (i === 0) el.className = "here";
      return el;
    }));
    root.setProperty("--now-x", nowX + "px");
    trimCols();
    applyClip();
  }
  addEventListener("resize", layout);

  /* ---------- 글자 (선 글자 + 좌우 반전본) ---------- */
  // 영수증의 위/아래 맞대기를 세로 띠에서는 오른쪽/왼쪽 맞대기로: bottom → 반전본이 오른쪽, top → 왼쪽
  function makeChar(ch, look) {
    const el = document.createElement("span");
    el.className = "st";
    el.style.height = rowsOf(ch) / PER + "em";
    const o = look.overlap;
    const right = look.side === "bottom";
    el.style.setProperty("--la", (right ? o / 2 : 1 - o / 2) + "em");
    el.style.setProperty("--lb", (right ? 1 - o / 2 : o / 2) + "em");
    const a = document.createElement("i"), b = document.createElement("i");
    a.className = "a"; b.className = "b";
    a.textContent = b.textContent = ch;
    el.append(a, b);
    return el;
  }
  function fillLayer(layer, t, weave) {
    const chars = [...t];
    const looks = varyLine(chars.length, weave, seededRandom(weave.seed));
    layer.replaceChildren(...chars.map((ch, i) => makeChar(ch, looks[i])));
  }

  /* ---------- 상태 ---------- */
  let weave = rollWeave();
  let text = "";          // 밑그림 (친 글)
  let wovenText = "";     // 짜인 층이 그리는 글. 지운 글자는 올이 다 풀릴 때까지 여기 남아요
  let target = 0;         // 짜야 할 올 수
  let shownW = 0;         // 화면에 짜인 올 수
  const picksOf = (t) => [...t].reduce((n, ch) => n + rowsOf(ch), 0);
  const totalPicks = () => picksOf(text);
  const emOf = (k) => k / PER;                    // 위에서 k올까지의 깊이 (em)
  const emLen = (t) => picksOf(t) / PER;          // 글 전체 길이 (em)

  function renderText(t) {
    text = t;
    fillLayer(patternEl, text, weave);
    if (shownW <= picksOf(text)) { wovenText = text; fillLayer(wovenEl, wovenText, weave); }
    renderPlain();
    target = Math.min(target, totalPicks());
    kick();
    applyClip();
    api.onChange(text);
  }

  // 친 글을 읽히는 한글로 띠 오른쪽에 세로로 (지금은 #plain 을 뺐어요. 다시 넣으면 살아나요)
  function renderPlain() {
    const chars = [...text];
    let at = 0;
    if (plainEl) plainEl.replaceChildren(...chars.map((ch) => {
      const sp = document.createElement("span");
      sp.textContent = ch;
      sp.style.top = (emOf(at) + 0.25 - 0.13) * F + "px";   // 글자 위 절반(초성·중성) 높이에 맞춰요
      at += rowsOf(ch);
      return sp;
    }));
    shuttle.style.width = shuttleLen() + "px";
  }
  // 북 길이 = 남은 글자 수 (빈 칸 1.5em → 다 치면 모듈 한 칸)
  const shuttleLen = () => {
    const left = Math.max(0, CONFIG.maxChars - [...text].length);
    return Math.round(M + (1.5 * F - M) * (left / CONFIG.maxChars));
  };

  /* ---------- 짜인 범위 그리기 ---------- */
  // 올마다 북이 지나가는 방향. 첫 올은 오른쪽 → 왼쪽이라, 처음(빈 띠)에는 북이 오른쪽에서 기다려요
  const ltrPick = (k) => k % 2 === 1;
  const poly = (pts) => `polygon(${pts.map(([x, y]) => `${x}px ${y}px`).join(",")})`;
  function applyClip(k = shownW, frac = 0) {
    const H = emLen(wovenText) * F, W = 2 * F;
    const y1 = emOf(k) * F;
    if (!frac || k >= picksOf(wovenText)) {
      wovenEl.style.clipPath = `inset(0 0 ${Math.max(0, H - y1)}px 0)`;
      if (!animating && !gliding) placeShuttle(k);
    } else {
      const y0 = emOf(k + 1) * F;
      const xf = Math.round(W * frac);
      wovenEl.style.clipPath = ltrPick(k)
        ? poly([[0, 0], [W, 0], [W, y1], [xf, y1], [xf, y0], [0, y0]])
        : poly([[0, 0], [W, 0], [W, y0], [W - xf, y0], [W - xf, y1], [0, y1]]);
      placeShuttle(k, frac);
    }
    windTo(k);
  }

  // 북 = 커서. 쉴 때는 다음에 짤 올 옆 띠 밖에서 깜빡이고, 키를 치면 띠를 가로질러 반대편으로 건너가요
  function placeShuttle(k, frac) {
    const L = shuttleLen(), W = 2 * F;
    const moving = frac != null && frac > 0;
    if (!moving) k = Math.min(shownW, Math.max(totalPicks() - 1, 0));
    const y1 = emOf(k) * F, y0 = emOf(k + 1) * F;
    const ltr = ltrPick(k);
    const t = moving ? frac : 0;
    const sx = ltr ? -L + t * (W + L) : W - t * (W + L);
    shuttle.style.transform = `translate(${Math.round(sx)}px, ${Math.round((y1 + y0) / 2 - M / 2)}px)`;
    shuttle.classList.toggle("rest", !moving);
    drawThread(k, moving ? (ltr ? sx : sx + L) : null, t);
  }

  /* ---------- 실 (화면 연출만) ----------
     북의 꼬리(띠 쪽 끝)에서 나온 실이 아래로 늘어졌다가 화면 밖 오른쪽 아래로 빠져요.
     북이 건너는 동안은 끊어 움직일 때마다 늘어진 실이 좌우로 흔들려요 */
  const threadEl = $("#thread");
  const livePath = threadEl.querySelector("path");
  let lastThread = [0, null, 0];
  function drawThread(k, tailX, frac = 0) {
    lastThread = [k, tailX, frac];
    const off = shuttle.classList.contains("away") || shuttle.style.visibility === "hidden";
    if (off) { livePath.setAttribute("d", ""); return; }
    const r = shuttle.getBoundingClientRect();
    const strip = nowCol.getBoundingClientRect().left;
    const moving = tailX != null;
    // 붙는 자리: 건널 때는 북의 꼬리, 쉴 때는 띠 쪽 끝
    const x = moving ? (ltrPick(k) ? r.left : r.right) : (r.right <= strip + 1 ? r.right : r.left);
    const y = r.top + r.height / 2;
    const ax = innerWidth + F * 0.5, ay = innerHeight + F * 0.5;   // 화면 밖 오른쪽 아래 실 끝
    const sign = Math.round(frac * 6) % 2 ? 1 : -1;
    const sway = moving ? sign * M * 1.5 * (1 - frac * 0.6) : 0;
    const hang = Math.max(F * 1.5, (ay - y) * 0.75);              // 북 아래로 늘어지는 깊이
    const c1x = x + sway, c1y = y + hang;                          // 북에서 거의 곧장 아래로 처지고
    const c2x = x + (ax - x) * 0.45, c2y = ay;                     // 바닥 근처를 지나 오른쪽 아래로 빠져요
    livePath.setAttribute("d", `M${x.toFixed(1)} ${y.toFixed(1)}C${c1x.toFixed(1)} ${c1y.toFixed(1)} ${c2x.toFixed(1)} ${c2y.toFixed(1)} ${ax.toFixed(1)} ${ay.toFixed(1)}`);
  }

  // 글 아래 끝(em)이 화면 아래에 닿으면 띠를 반 글자씩 끌어 올려요
  const windFor = (em) => Math.max(0, Math.ceil((em * F + 2 * M - innerHeight * 0.96) / (F / 2)) * (F / 2));
  function windTo(k = shownW) {
    const kk = Math.min(k, picksOf(wovenText) - 1);
    const d = windFor(Math.max(emLen(text), kk >= 0 ? emOf(kk + 1) + 0.5 : 0));
    wind.style.transform = d ? `translateY(${-d}px)` : "";
    drawThread(...lastThread);                    // 띠가 올라가면 북 자리도 바뀌니 실을 다시 그려요
  }

  /* ---------- 짜기 / 풀기 (화면이 목표 올 수를 따라가요) ---------- */
  let animating = false;
  let gen = 0;
  async function kick(autoMs) {
    if (animating) return;
    animating = true;
    while (gliding) await wait(10);
    const g = gen;
    while (shownW !== target) {
      if (target > shownW) {
        const k = shownW;
        if (autoMs) { applyClip(k, 0.5); await wait(autoMs); if (g !== gen) break; }
        else {
          for (let s = 1; s <= 3; s++) {
            if (shownW > k) break;
            applyClip(k, s / 3);
            await wait(LOOM.stepMs);
            if (g !== gen) break;
          }
          if (g !== gen) break;
        }
        shownW = Math.max(shownW, Math.min(k + 1, totalPicks()));
      } else {
        const k = shownW - 1;
        for (let s = 2; s >= 1 && g === gen; s--) { applyClip(k, s / 3); await wait(LOOM.stepMs); }
        if (g !== gen) break;
        shownW = k;
        if (shownW <= totalPicks() && wovenText !== text) { wovenText = text; fillLayer(wovenEl, wovenText, weave); }
      }
      applyClip();
    }
    animating = false;
    if (g !== gen) { kick(); return; }
    applyClip();
    placeShuttle(shownW);
  }

  // 키 한 번 = 지금 치는 글자(마지막 글자)의 한 올. 앞 글자에 남은 올은 바로 채워요
  function keyPick() {
    const chars = [...text];
    renderPlain();
    if (!chars.length) return;
    const last = rowsOf(chars[chars.length - 1]);
    const base = totalPicks() - last;             // 마지막 글자가 시작하는 올
    if (shownW < base) { shownW = base; applyClip(); }
    target = Math.min(Math.max(target, base) + 1, base + last);
    kick();
  }

  function nudge() {
    shuttle.classList.remove("nudge");
    void shuttle.offsetWidth;
    shuttle.classList.add("nudge");
    shuttle.addEventListener("animationend", () => shuttle.classList.remove("nudge"), { once: true });
  }

  /* ---------- 입력: 키 한 번 = 한 올 ---------- */
  let composing = false;
  function sanitize() {
    const before = input.value;
    const noBreaks = before.replace(/\r?\n/g, "");
    let clean = [...noBreaks].filter((ch) => ALLOWED.test(ch)).join("");
    let why = clean.length !== noBreaks.length ? "chars" : "";
    if ([...clean].length > CONFIG.maxChars) { clean = [...clean].slice(0, CONFIG.maxChars).join(""); why = "full"; }
    if (clean !== before) { input.value = clean; input.setSelectionRange(clean.length, clean.length); }
    if (why) { nudge(); api.onReject(why); }
    return !!why;
  }
  input.addEventListener("compositionstart", () => (composing = true));
  input.addEventListener("compositionend", () => { composing = false; if (!api.typing) return; sanitize(); renderText(input.value); });
  input.addEventListener("input", (e) => {
    if (!api.typing) return;
    // 다 채우면 입력을 막아요. 한글 조합 중 넘치는 글자가 생기려 하면 조합을 끊고 되돌려요
    if ([...input.value].length > CONFIG.maxChars) {
      input.value = [...input.value].slice(0, CONFIG.maxChars).join("");
      if (composing) { composing = false; input.blur(); keepFocus(); }
      renderText(input.value);
      nudge();
      api.onReject("full");
      return;
    }
    const rejected = composing ? false : sanitize();
    renderText(input.value);
    if (!rejected && e.inputType && e.inputType.startsWith("insert")) keyPick();
  });
  const keepFocus = () => { if (document.activeElement !== input) input.focus({ preventScroll: true }); };
  input.addEventListener("blur", () => setTimeout(() => { if (api.typing || api.listening) keepFocus(); }, 0));

  /* ---------- Backspace: 한 글자의 올이 다 풀려야 다음 글자 ----------
     톡 = 한 글자. 꾹 = 운영체제 키 반복을 따라 한 글자씩, 풀던 글자가 다 풀리기 전의 반복 신호는 건너뛰어요.
     한글 조합 중(각→가)의 Backspace는 입력기에 맡겨요. */
  const unweaving = () => shownW > picksOf(text) || wovenText !== text;
  function deleteOne() {
    if (!input.value) return;
    input.value = [...input.value].slice(0, -1).join("");
    renderText(input.value);
  }
  function settleUnweave() {
    if (!unweaving()) return;
    gen += 1;
    shownW = Math.min(shownW, picksOf(text));
    target = Math.min(target, picksOf(text));
    wovenText = text;
    fillLayer(wovenEl, wovenText, weave);
    applyClip();
  }
  document.addEventListener("keydown", (e) => {
    if (!api.typing) return;
    if (e.key === "Backspace" && !e.isComposing && e.keyCode !== 229) {
      e.preventDefault();
      if (!e.repeat) { settleUnweave(); deleteOne(); }
      else if (!unweaving()) deleteOne();
      return;
    }
    if (e.key !== "Backspace") settleUnweave();      // 새 글자보다 지우기를 먼저 끝내요
    // 다 찼으면 조합이 아닌 글자 키(숫자·쉼표·공백 등)는 눌리는 순간 막아요
    if (!e.isComposing && e.keyCode !== 229 && e.key.length === 1 && !e.metaKey && !e.ctrlKey
        && [...input.value].length >= CONFIG.maxChars) { e.preventDefault(); nudge(); api.onReject("full"); }
  }, true);

  /* ---------- 앞사람들의 띠 ---------- */
  function loadCols() { try { return JSON.parse(localStorage.getItem(LOOM.storeKey)) || []; } catch { return []; } }
  function saveCol(rec) {
    try { localStorage.setItem(LOOM.storeKey, JSON.stringify([...loadCols(), rec].slice(-LOOM.keepCols))); } catch {}
  }
  function makeCol(rec) {
    const col = document.createElement("div");
    col.className = "col";
    const chips = LOOM.clothChips;
    col.style.setProperty("--cloth-c", `var(${chips[Math.abs(Math.floor(rec.w.seed)) % chips.length]})`);
    const w = document.createElement("div");
    w.className = "wind";
    const layer = document.createElement("div");
    layer.className = "layer woven";
    fillLayer(layer, rec.t, rec.w);
    const d = windFor(emLen(rec.t));
    if (d) w.style.transform = `translateY(${-d}px)`;
    w.append(layer);
    col.append(w);
    return col;
  }
  const colsFit = () => Math.max(1, Math.floor((nowX - F * 1.6) / (F * (2 + LOOM.colGapEm))) + 1);
  function trimCols() { while (colsEl.children.length > colsFit()) colsEl.lastElementChild.remove(); }

  // 출력 뒤: 다 짠 띠가 아래로 끊어 내려가 화면 밖으로 빠지고 → 앞사람 띠들이 한 칸 물러나고
  // → 옅은 천이 된 띠가 빈 왼쪽 칸에 위에서부터 내려앉아요
  async function dropToLeft(rec) {
    shuttle.style.visibility = "hidden";
    const H = innerHeight + F;
    const d0 = windFor(emLen(text));
    const top0 = nowCol.getBoundingClientRect().top - d0;
    const feed = Math.ceil((innerHeight - top0) / F);
    for (let s = 1; s <= feed; s++) {
      wind.style.transform = `translateY(${-d0 + s * F}px)`;
      await wait(LOOM.feedStepMs);
    }
    clearNow();
    const slot = (2 + LOOM.colGapEm) * F;
    for (let s = 1; s <= LOOM.shiftSteps; s++) {
      colsEl.style.transform = `translateX(${Math.round((-slot * s) / LOOM.shiftSteps)}px)`;
      await wait(LOOM.shiftStepMs);
    }
    const col = makeCol(rec);
    const w = col.querySelector(".wind");
    const dEnd = windFor(emLen(rec.t));
    w.style.transform = `translateY(${-dEnd - H}px)`;
    colsEl.style.transform = "";
    colsEl.prepend(col);
    trimCols();
    for (let s = 1; s <= LOOM.dropSteps; s++) {
      w.style.transform = `translateY(${Math.round(-dEnd - H + (H * s) / LOOM.dropSteps)}px)`;
      await wait(LOOM.dropStepMs);
    }
    w.style.transform = dEnd ? `translateY(${-dEnd}px)` : "";
    shuttle.style.visibility = "";
  }

  // 지금 칸을 비워요 (새 사람을 위해 새 난수)
  function clearNow() {
    gen += 1;
    input.value = "";
    shownW = target = 0;
    wovenText = "";
    weave = rollWeave();
    renderText("");
  }

  // 지금 칸을 한 번에 비우고, 북은 처음 자리까지 끊어 미끄러져 돌아가요
  let gliding = false;
  async function glideHome() {
    const r0 = shuttle.getBoundingClientRect();
    gliding = true;
    clearNow();
    placeShuttle(0);
    const r1 = shuttle.getBoundingClientRect();
    const [x1, y1] = shuttle.style.transform.match(/-?[\d.]+/g).map(Number);
    const dx = r0.left - r1.left, dy = r0.top - r1.top;
    shuttle.classList.remove("rest");
    for (let s = 1; s <= LOOM.glideSteps; s++) {
      const t = 1 - s / LOOM.glideSteps;
      shuttle.style.transform = `translate(${Math.round(x1 + dx * t)}px, ${Math.round(y1 + dy * t)}px)`;
      await wait(LOOM.glideStepMs);
    }
    gliding = false;
    if (!animating) placeShuttle(shownW);
  }

  /* ---------- app.js 가 부르는 것들 ---------- */
  api.listening = false;           // 시작 화면: 첫 키를 받으려고 입력칸에 커서를 두어요
  api.focus = keepFocus;
  api.text = () => text;
  api.weave = () => weave;
  api.setWeave = (w) => { weave = w; fillLayer(patternEl, text, weave); fillLayer(wovenEl, wovenText, weave); applyClip(); };
  api.setText = (t) => { input.value = t; renderText(t); };
  // 남은 올을 북이 좌우를 번갈아 자동으로 다 짜 넣어요 (확인 단계)
  api.complete = async () => {
    while (animating) await wait(10);
    const left = totalPicks() - shownW;
    target = totalPicks();
    if (left > 0) await kick(Math.max(12, Math.min(80, Math.round(LOOM.autoTotalMs / left))));
    shuttle.classList.add("away");                 // 다 짜면 북은 잠시 쉬어요
    drawThread(shownW, null);
  };
  api.resume = () => { shuttle.classList.remove("away"); applyClip(); };
  // 출력 뒤: 띠를 앞사람들 곁으로 보내고 지금 칸을 비워요
  api.release = async () => {
    const rec = { t: text, w: weave, at: Date.now() };
    saveCol(rec);
    await dropToLeft(rec);
    shuttle.classList.remove("away");
  };
  // 치다 만 글은 Backspace를 누른 것처럼 마지막 글자부터 한 자씩 풀어요
  api.unravel = async () => {
    const was = api.typing;
    api.typing = false;
    while (input.value) {
      input.value = [...input.value].slice(0, -1).join("");
      renderText(input.value);
      await wait(10);
      while (animating) await wait(10);
      await wait(LOOM.eraseGapMs);
    }
    api.typing = was;
  };
  api.reset = () => { shuttle.classList.remove("away"); shuttle.style.visibility = ""; glideHome(); };
  api.savedCount = () => loadCols().length;
  api.savedCols = loadCols;                       // 대기 화면에서 떠다닐 띠를 고를 때 써요

  /* ---------- 북 그래픽: assets/shuttle.svg 가 있으면 막대 대신 그 그림 ---------- */
  { const probe = new Image(); probe.onload = () => shuttle.classList.add("img"); probe.src = "../assets/shuttle.svg"; }

  layout();
  fontsReady().then(() => {
    loadCols().slice(-colsFit()).forEach((rec) => colsEl.prepend(makeCol(rec)));
    trimCols();
    renderText("");
  });
  return api;
})();

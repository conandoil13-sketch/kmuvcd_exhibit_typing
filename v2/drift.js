/* ============================================================
   대기 화면: 앞사람들이 엮은 띠 몇 개가 화면보호기처럼 궤적을 그리며 떠다녀요 (v2)
   - 쌓인 띠 중에서 무작위로 몇 개를 골라요. 모자라면 예시 문장으로 채워요.
   - 문장은 여러 번 이어 붙여 긴 띠로 만들어요.
   - 띠 두 가닥을 한 길 위에 나란히 겹쳐 하나의 모듈로 움직여요. 가닥은 옆으로 DRIFT.gap 만큼,
     길 방향으로 DRIFT.shift 만큼 어긋나 있어요.
   - 띠 머리는 자동차처럼 움직여요: 일정한 빠르기로 나아가며, 정해진 반지름보다 급하게는 돌지 않아요.
     가끔 화면 안의 새 목표 지점을 골라 그쪽으로 천천히 방향을 틀어요. 나머지 글자는 머리가 지나간 길을 그대로 따라와요.
   - 굵은 모듈이 DRIFT.thin.minThick 개 이상이면 아주 가는 한 가닥 실들도 섞여 굵기 대비를 줘요.
   - 글자 모양(맞대기·겹침)과 색은 베틀 위의 그 띠와 같아요.
   - 대기 화면에서만 돌고, 다른 단계에서는 멈춰요. 오래된 컴퓨터를 생각해서 1초에 DRIFT.fps 번만 그려요.
   ============================================================ */

const DRIFT = {
  count: 3,              // 떠다니는 모듈 수 (모듈 하나 = 띠 strands 가닥을 나란히 겹친 한 줄)
  strands: 2,            // 모듈 하나에 겹치는 띠 가닥 수
  gap: 0.9,              // 가닥 사이 옆 간격 (글자 크기 배수). 띠 폭이 2라서 2보다 작으면 겹쳐요. 0이면 완전히 포개져요
  shift: 0.5,            // 가닥끼리 길 방향으로 어긋나는 정도 (글자 크기 배수). 글자가 딱 맞물리지 않게
  sizeRatio: 0.42,       // 글자 크기 = 베틀 글자 크기 × 이 값
  fps: 30,
  repeat: 4,             // 문장을 최소 몇 번 이어 붙일지
  repeatExtra: [0, 3],   // 모듈마다 무작위로 더 이어 붙이는 횟수 (길이 변주)
  sizeVary: [0.6, 1.4],  // 모듈마다 글자 크기에 곱하는 범위 (크기 변주). 작은 모듈은 조금 느리고 뒤에 그려져요
  minChars: 28,          // 이어 붙인 띠가 적어도 이만큼은 되게 (짧은 문장은 더 반복)
  speed: [30, 95],       // 모듈마다 나아가는 빠르기 범위 (px/초)
  surge: 0.25,           // 빠르기가 시간에 따라 천천히 오르내리는 폭 (0.25 = ±25%)
  turnRadius: 0.34,      // 가장 급하게 돌 때의 반지름 = 화면 짧은 변 × 이 값. 클수록 크게 돌아요
  retarget: [6, 12],     // 몇 초마다 새 목표 지점을 고를지
  palette: ["--chip-sky", "--chip-cyan", "--chip-lilac", "--chip-periwinkle", "--chip-blue", "--chip-teal", "--chip-navy"],
  minLightGap: 25,       // 한 모듈 안 가닥끼리 밝기(L*, 0~100) 차이가 적어도 이만큼 나게 → 밝은 실 + 어두운 실로 짝지어져요
  alpha: [0.35, 0.95],   // 모듈마다 투명도 범위. 작은 모듈일수록 옅은 쪽으로 기울어요
  thin: {               // 굵은 모듈이 minThick 개 이상이면, 아주 가는 실도 섞어 굵기 대비를 줘요
    minThick: 3,         // 굵은 모듈이 이 수 이상일 때만
    count: 5,            // 가는 실 수 (한 가닥짜리)
    sizeVary: [0.13, 0.24],  // 글자 크기 배수 (굵은 모듈은 0.6~1.4)
    repeatExtra: [3, 7], // 가늘어서 짧아 보이니 더 길게 이어 붙여요
    alpha: [0.55, 0.9],
    speed: [0.7, 1.1],   // 빠르기에 곱하는 값
    palette: ["--chip-blue", "--chip-teal", "--chip-navy", "--chip-periwinkle"],   // 가늘어도 보이게 진한 쪽 위주
  },
  texture: {             // 대기 화면 바탕의 은은한 직조 무늬 (거듭 폰트처럼 작은 네모 모듈로 짠 평직)
    unit: 5,             // 모듈 네모 한 칸 (px)
    cells: 12,           // 무늬 한 장의 가로·세로 칸 수 (한 칸 = 실 한 올이 위로 지나는 자리)
    alpha: 0.045,        // 진하기
    miss: 0.12,          // 모듈이 군데군데 빠지는 비율 (지의류처럼 성기게)
  },
  fillers: ["거듭나다", "실과 실 사이", "한 올씩 엮다", "다시 태어나는 글자", "돌 위에 피는 꽃"],
};

const Drift = (() => {
  const canvas = $("#drift");
  const ctx = canvas.getContext("2d");
  let strips = [], raf = 0, last = 0, running = false, W = 0, H = 0, dpr = 1;

  const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const rand = (a, b) => a + Math.random() * (b - a);

  function resize() {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    W = innerWidth; H = innerHeight;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
  }

  // 글자 하나 = 선 글자 + 좌우 반전본 (베틀의 makeChar 와 같은 배치)를 미리 그려 둔 그림
  function sprite(ch, look, s, color) {
    const c = document.createElement("canvas");
    c.width = Math.ceil(2 * s * dpr); c.height = Math.ceil(s * dpr);
    const g = c.getContext("2d");
    g.scale(dpr, dpr);
    g.font = `${s}px "Geodeup2"`;
    g.fillStyle = color;
    const o = look.overlap, right = look.side === "bottom";
    const la = (right ? o / 2 : 1 - o / 2) * s, lb = (right ? 1 - o / 2 : o / 2) * s;
    g.fillText(ch, la, 0.4 * s);
    g.save(); g.translate(lb + s, 0); g.scale(-1, 1); g.fillText(ch, 0, 0.4 * s); g.restore();
    return c;
  }

  function pick(n = DRIFT.count * DRIFT.strands) {
    const saved = Loom.savedCols().filter((r) => r && r.t && r.t.trim());
    for (let i = saved.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [saved[i], saved[j]] = [saved[j], saved[i]]; }
    const recs = saved.slice(0, n);
    let k = 0;
    while (recs.length < n) recs.push({ t: DRIFT.fillers[k++ % DRIFT.fillers.length], w: rollWeave() });
    return recs;
  }

  // 색의 밝기 L* (0 검정 ~ 100 흰색)
  function lightness(hex) {
    const n = parseInt(hex.replace("#", ""), 16);
    const lin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
    const Y = 0.2126 * lin(n >> 16) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
    return Y > 0.008856 ? 116 * Math.cbrt(Y) - 16 : 903.3 * Y;
  }

  // 모듈 하나의 가닥 색 고르기
  // - 가닥끼리 밝기 차이가 DRIFT.minLightGap 이상 (비슷한 색끼리 겹쳐 뭉개지지 않게)
  // - 다른 모듈이 안 쓴 색을 먼저 (화면 전체에 색이 고루 퍼지게)
  // - 첫 가닥은 되도록 그 띠가 베틀에서 받은 색 그대로
  function pickColors(recs, taken) {
    const pal = DRIFT.palette.map((name) => ({ name, hex: css(name) })).filter((c) => c.hex)
      .map((c) => ({ ...c, L: lightness(c.hex) }));
    const out = [];
    recs.forEach((rec, j) => {
      const fits = (c) => out.every((o) => Math.abs(o.L - c.L) >= DRIFT.minLightGap) && !out.includes(c);
      let pool;
      if (j === 0) {
        const own = pal.find((c) => c.name === LOOM.clothChips[Math.abs(Math.floor(rec.w.seed)) % LOOM.clothChips.length]);
        pool = own && !taken.has(own.name) ? [own] : pal.filter((c) => !taken.has(c.name));
      } else {
        pool = pal.filter((c) => fits(c) && !taken.has(c.name));
        if (!pool.length) pool = pal.filter(fits);
      }
      if (!pool.length) {   // 조건을 다 맞출 수 없으면 밝기 차이가 가장 큰 색
        const gap = (c) => Math.min(...out.map((o) => Math.abs(o.L - c.L)), 100);
        pool = [pal.filter((c) => !out.includes(c)).sort((a, b) => gap(b) - gap(a))[0]];
      }
      const c = pool[Math.floor(Math.random() * pool.length)];
      out.push(c); taken.add(c.name);
    });
    return out.map((c) => c.hex);
  }

  // 모듈 하나 만들기: 가닥들(recs)을 같은 크기로 그려 한 길 위에 나란히 놓아요
  function makeModule(mine, colors, o) {
    const s = Math.max(4, Math.round(o.base * o.scale));
    const group = mine.map((rec, j) => {
      const one = rec.t.trim();
      const reps = Math.max(DRIFT.repeat, Math.ceil(DRIFT.minChars / ([...one].length + 1))) + o.extra;
      const chars = [...Array(reps).fill(one).join(" ")];
      const looks = varyLine(chars.length, rec.w, seededRandom(rec.w.seed));
      // 글자마다 길 위의 자리: 받침 없는 글자는 반 칸만 차지해요 (베틀과 같은 촘촘한 간격)
      let at = 0;
      const cells = chars.map((ch, i) => {
        const h = (rowsOf(ch) / ROWS) * s;
        const cell = { img: sprite(ch, looks[i], s, colors[j]), at: at + h / 2, h };
        at += h;
        return cell;
      });
      return { cells, len: at };
    });
    const len = Math.max(...group.map((g, j) => g.len + j * DRIFT.shift * s));
    // 가닥마다 옆 간격(가운데 기준)과 길 방향 어긋남
    group.forEach((g, j) => {
      g.off = (j - (group.length - 1) / 2) * DRIFT.gap * s;
      g.lag = j * DRIFT.shift * s;
    });
    const v = rand(...DRIFT.speed) * o.speedMul;
    const st = { group, len, s, scale: o.scale, v, v0: v, alpha: o.alpha, surgeF: rand(0.05, 0.12), surgeP: rand(0, Math.PI * 2), x: rand(0.2, 0.8) * W, y: rand(0.2, 0.8) * H, dir: rand(0, Math.PI * 2), tx: 0, ty: 0, until: 0, clock: 0, path: [] };
    st.path.push({ x: st.x, y: st.y });
    // 띠 길이만큼 미리 움직여서, 처음부터 긴 띠가 자연스럽게 휘어진 채로 보이게 해요
    const pre = (len + s) / v;
    for (let t = 0; t < pre; t += 0.05) step(st, 0.05);
    return st;
  }

  function build() {
    const F = parseFloat(css("--f")) || 100;
    const base = F * DRIFT.sizeRatio;
    const recs = pick();
    const taken = new Set();   // 다른 모듈이 이미 쓴 색
    strips = [];
    // 굵은 모듈: 두 가닥씩, 크기·길이·투명도·빠르기를 모듈마다 달리
    for (let k = 0; k < recs.length; k += DRIFT.strands) {
      const scale = rand(...DRIFT.sizeVary);
      const mine = recs.slice(k, k + DRIFT.strands);
      const near = (scale - DRIFT.sizeVary[0]) / (DRIFT.sizeVary[1] - DRIFT.sizeVary[0]);
      const fade = Math.min(1, Math.max(0, 0.7 * near + rand(0, 0.3)));   // 작을수록 옅게, 조금 흔들어서
      strips.push(makeModule(mine, pickColors(mine, taken), {
        base, scale,
        extra: Math.floor(rand(DRIFT.repeatExtra[0], DRIFT.repeatExtra[1] + 1)),
        alpha: DRIFT.alpha[0] + (DRIFT.alpha[1] - DRIFT.alpha[0]) * fade,
        speedMul: Math.sqrt(scale),
      }));
    }
    // 가는 실: 한 가닥씩
    const T = DRIFT.thin;
    if (strips.length >= T.minThick) {
      const pal = T.palette.map(css).filter(Boolean);
      for (const rec of pick(T.count)) {
        strips.push(makeModule([rec], [pal[Math.floor(Math.random() * pal.length)]], {
          base, scale: rand(...T.sizeVary),
          extra: Math.floor(rand(T.repeatExtra[0], T.repeatExtra[1] + 1)),
          alpha: rand(...T.alpha),
          speedMul: rand(...T.speed),
        }));
      }
    }
    strips.sort((a, b) => a.scale - b.scale);   // 작은(가는) 것이 뒤에
  }

  // 한 걸음: 목표 쪽으로 방향을 틀되, 1초에 v/반지름 라디안보다 급하게는 안 돌아요
  function step(st, dt) {
    st.clock += dt;
    // 빠르기가 천천히 오르내려요 (모듈마다 다른 주기)
    st.v = st.v0 * (1 + DRIFT.surge * Math.sin(st.surgeF * 2 * Math.PI * st.clock + st.surgeP));
    if (st.clock >= st.until) {
      st.tx = rand(0.15, 0.85) * W; st.ty = rand(0.15, 0.85) * H;
      st.until = st.clock + rand(...DRIFT.retarget);
    }
    const R = Math.max(160, DRIFT.turnRadius * Math.min(W, H));
    const maxTurn = (st.v / R) * dt;
    let want = Math.atan2(st.ty - st.y, st.tx - st.x) - st.dir;
    want = Math.atan2(Math.sin(want), Math.cos(want));   // -π..π 로
    st.dir += Math.max(-maxTurn, Math.min(maxTurn, want * 0.6 * dt * 2));
    st.x += Math.cos(st.dir) * st.v * dt;
    st.y += Math.sin(st.dir) * st.v * dt;
    const last = st.path[st.path.length - 1];
    if (Math.hypot(st.x - last.x, st.y - last.y) >= 2) st.path.push({ x: st.x, y: st.y });
    // 띠 길이보다 오래된 길은 버려요
    let d = 0;
    for (let i = st.path.length - 1; i > 0; i--) {
      d += Math.hypot(st.path[i].x - st.path[i - 1].x, st.path[i].y - st.path[i - 1].y);
      if (d > st.len + st.s * 2) { st.path.splice(0, i - 1); break; }
    }
  }

  // 머리에서 거꾸로 길을 따라가며, 오름차순 거리 목록 각각의 자리(점과 진행 방향)를 구해요
  function along(st, dists) {
    const out = [], path = st.path;
    let k = 0, dist = 0, px = st.x, py = st.y;
    for (let i = path.length - 1; i >= 0 && k < dists.length; i--) {
      const { x, y } = path[i];
      const seg = Math.hypot(x - px, y - py);
      while (k < dists.length && dists[k] <= dist + seg) {
        const f = seg ? (dists[k] - dist) / seg : 0;
        out.push({ x: px + (x - px) * f, y: py + (y - py) * f, ang: Math.atan2(py - y, px - x) });
        k++;
      }
      dist += seg; px = x; py = y;
    }
    return out;
  }

  function draw(now) {
    const dt = Math.min(0.1, (now - (last || now)) / 1000);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    for (const st of strips) {
      if (dt > 0) step(st, dt);
      const s = st.s;
      ctx.globalAlpha = st.alpha;
      for (const g of st.group) {
        const spots = along(st, g.cells.map((c) => c.at + g.lag));
        spots.forEach((p, i) => {
          const c = g.cells[i];
          const nx = -Math.sin(p.ang), ny = Math.cos(p.ang);   // 진행 방향의 옆쪽
          ctx.save();
          ctx.translate(p.x + nx * g.off, p.y + ny * g.off);
          ctx.rotate(p.ang + Math.PI / 2);   // 아래쪽이 꼬리 쪽을 향해요
          ctx.drawImage(c.img, -s, -c.h / 2, 2 * s, s);
          ctx.restore();
        });
      }
    }
    ctx.globalAlpha = 1;
  }

  function loop(now) {
    if (!running) return;
    raf = requestAnimationFrame(loop);
    if (now - last < 1000 / DRIFT.fps) return;
    draw(now);
    last = now;
  }

  // 바탕 무늬: 칸마다 날실(세로)과 씨실(가로)이 번갈아 위로 올라와요. 위로 온 실을 모듈 네모 3개로 그려요
  let textured = false;
  function texture() {
    if (textured) return;
    textured = true;
    const T = DRIFT.texture, u = T.unit, c = u * 4, n = T.cells, size = c * n;
    const cv = document.createElement("canvas");
    const r = Math.min(2, window.devicePixelRatio || 1);
    cv.width = cv.height = size * r;
    const g = cv.getContext("2d");
    g.scale(r, r);
    g.fillStyle = css("--ink");
    g.globalAlpha = T.alpha;
    const rnd = seededRandom(7);
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const weft = (i + j) % 2 === 0;   // 평직: 체크무늬처럼 번갈아
      for (let k = 0; k < 3; k++) {
        if (rnd() < T.miss) continue;
        const along = u * 0.5 + k * u * 1.25, mid = u * 1.5;   // 칸 안에서 실 방향 자리, 가운데 자리
        if (weft) g.fillRect(c * i + along, c * j + mid, u, u);   // 가로로 지나는 씨실
        else g.fillRect(c * i + mid, c * j + along, u, u);        // 세로로 지나는 날실
      }
    }
    const idle = document.querySelector(".idle");
    idle.style.backgroundImage = `url(${cv.toDataURL()})`;
    idle.style.backgroundSize = `${size}px ${size}px`;
  }

  function start() {
    if (running) return;
    running = true;
    texture();
    resize();
    fontsReady().then(() => {
      if (!running) return;
      build();
      last = 0;
      raf = requestAnimationFrame(loop);
    });
  }
  function stop() {
    running = false;
    cancelAnimationFrame(raf);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
  }
  addEventListener("resize", () => { if (running) { resize(); build(); } });
  return { start, stop };
})();

// 전시용 로컬 서버: 웹페이지를 열어 주고, 영수증 출력 요청을 프린터로 바로 보내요.
// 프린터 드라이버를 거치지 않고 ESC/POS 명령(이미지)을 그대로 보내서, 드라이버 종류와 상관없이 찍혀요.
//
// 실행:  node tools/print-server.js            → http://localhost:5173
// 옵션:  PORT=5173  PRINTER=BIXOLON_SRP_B300II  (프린터 이름은 터미널에서 `lpstat -p` 로 확인)
const http = require("http");
const fs = require("fs");
const path = require("path");
const { execFile, spawn } = require("child_process");

const root = path.join(__dirname, "..");
const PORT = Number(process.env.PORT || 5173);
const PRINTER = process.env.PRINTER || "BIXOLON_SRP_B300II";
const MAX_BYTES = 2 * 1024 * 1024;   // 영수증 한 장 이미지는 보통 0.2MB 안쪽이에요

const TYPES = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".otf": "font/otf", ".json": "application/json",
  ".png": "image/png", ".svg": "image/svg+xml",
};

function send(res, code, body, type = "application/json; charset=utf-8") {
  res.writeHead(code, { "Content-Type": type, "Cache-Control": "no-store" });
  res.end(typeof body === "string" || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}

// 프린터가 등록돼 있고 멈춰 있지 않은지
function printerStatus(cb) {
  execFile("lpstat", ["-p", PRINTER], { env: { ...process.env, LANG: "C" } }, (err, out) => {
    if (err) return cb({ ok: false, printer: PRINTER, error: "프린터를 찾지 못했어요" });
    cb({ ok: !/disabled|비활성/i.test(out), printer: PRINTER, status: out.trim() });
  });
}

// 받은 ESC/POS 바이트를 드라이버 없이(raw) 프린터 대기열에 넣어요
function printRaw(buf, cb) {
  const lp = spawn("lp", ["-d", PRINTER, "-o", "raw"]);
  let out = "", errOut = "";
  lp.stdout.on("data", (d) => (out += d));
  lp.stderr.on("data", (d) => (errOut += d));
  lp.on("error", (e) => cb(e));
  lp.on("close", (code) => (code === 0 ? cb(null, out.trim()) : cb(new Error(errOut.trim() || `lp 종료 코드 ${code}`))));
  lp.stdin.end(buf);
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, "http://localhost");

  if (url.pathname === "/api/printer" && req.method === "GET") {
    return printerStatus((s) => send(res, 200, s));
  }

  if (url.pathname === "/api/print" && req.method === "POST") {
    const chunks = [];
    let size = 0;
    req.on("data", (c) => {
      size += c.length;
      if (size > MAX_BYTES) { send(res, 413, { ok: false, error: "출력 데이터가 너무 커요" }); req.destroy(); return; }
      chunks.push(c);
    });
    req.on("end", () => {
      if (res.headersSent) return;
      const buf = Buffer.concat(chunks);
      if (!buf.length) return send(res, 400, { ok: false, error: "출력 데이터가 비어 있어요" });
      printRaw(buf, (err, job) => {
        if (err) { console.error("출력 실패:", err.message); return send(res, 500, { ok: false, error: err.message }); }
        console.log(`출력 보냄: ${job} (${(buf.length / 1024).toFixed(0)}KB)`);
        send(res, 200, { ok: true, job });
      });
    });
    return;
  }

  if (req.method !== "GET" && req.method !== "HEAD") return send(res, 405, { error: "지원하지 않는 요청" });

  // 정적 파일
  let p = decodeURIComponent(url.pathname);
  if (p.endsWith("/")) p += "index.html";
  const file = path.normalize(path.join(root, p));
  if (!file.startsWith(root + path.sep) || file.includes(`${path.sep}.`)) return send(res, 403, "막힌 경로", "text/plain; charset=utf-8");
  fs.readFile(file, (err, data) => {
    if (err) return send(res, 404, "없는 파일", "text/plain; charset=utf-8");
    send(res, 200, data, TYPES[path.extname(file).toLowerCase()] || "application/octet-stream");
  });
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`열렸어요: http://localhost:${PORT}   프린터: ${PRINTER}`);
  printerStatus((s) => console.log(s.ok ? "프린터 연결 확인" : `프린터 확인 필요: ${s.error || s.status}`));
});

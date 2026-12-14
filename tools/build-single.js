// 폰트(전체)·CSS·JS를 모두 넣은 단일 HTML 파일을 만들어요.
// 이 파일 하나만 보내면 다른 사람도 모든 한글을 쳐 볼 수 있어요.
// 실행:  node tools/build-single.js   →  dist/typing-test.html
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");
const read = (p) => fs.readFileSync(path.join(root, p), "utf8");

let html = read("index.html");
let css = read("style.css");
const scripts = ["print.js", "loom.js", "drift.js", "app.js"];

// CSS 안의 폰트 주소를 찾아 그 파일 전체를 base64로 넣어요 (일부만 넣지 않아요)
const m = css.match(/url\("(assets\/fonts\/[^"]+)"\)/);
if (!m) throw new Error("style.css 에서 폰트 주소를 찾지 못했어요");
const fontPath = path.join(root, decodeURIComponent(m[1]));
const font = fs.readFileSync(fontPath);
css = css.replace(m[0], () => `url(data:font/otf;base64,${font.toString("base64")})`);

// 타이틀 뒤 유리 마스크(svg)도 파일째 넣어요
const mask = read("title-glass-mask.svg");
css = css.split('url("title-glass-mask.svg")').join(`url("data:image/svg+xml;base64,${Buffer.from(mask).toString("base64")}")`);

html = html.replace('<link rel="stylesheet" href="style.css">', () => `<style>\n${css}\n</style>`);
html = scripts.reduce((h, f) => h.replace(`<script src="${f}"></script>`, () => `<script>\n${read(f)}\n</script>`), html);

if (html.includes('href="style.css"') || /<script src=/.test(html)) {
  throw new Error("CSS나 JS를 넣지 못했어요. index.html 의 태그 모양이 바뀌었는지 확인하세요");
}

const out = path.join(root, "dist", "typing-test.html");
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, html);
console.log(`만들었어요: ${path.relative(root, out)} (${(fs.statSync(out).size / 1024 / 1024).toFixed(2)}MB, 폰트 ${font.length} bytes 전체 포함)`);

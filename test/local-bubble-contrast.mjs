// Local check (not part of `npm test`): computes WCAG contrast of the chat bubbles in real Chrome for every
// skin x theme x sender kind, own and others'. Run: node test/local-bubble-contrast.mjs  (needs google-chrome on PATH)
// Fails when body text or sender name is under 4.5:1, or another sender's left edge is under 3:1 against its bubble.
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import fs from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../public");
const MIME = { ".css": "text/css", ".html": "text/html", ".js": "text/javascript", ".woff2": "font/woff2" };
const PAGE = `<!doctype html><html lang="ko"><head><meta charset="utf-8">
<link rel="stylesheet" href="/css/tokens.css"><link rel="stylesheet" href="/css/styles.css"><link rel="stylesheet" href="/css/chat-skins.css">
</head><body><div class="app-shell"><main class="chat-pane"><div class="messages-scroll" id="scroll"></div></main></div>
<script>
// null은 data-kind가 없는 기본 행: 어떤 kind 스타일도 안 타는 기본 말풍선도 같은 기준을 지켜야 한다.
const KINDS=["human","claude","chatgpt","gemini","pickle","hark","vooy","cue","keyring","muse","instinct","other",null];
const SKINS=["pickle","arsen","sunlit","sky","workspace","forest"];
const cv=document.createElement("canvas");cv.width=cv.height=1;const cx=cv.getContext("2d",{willReadFrequently:true});
function rgba(c){cx.clearRect(0,0,1,1);cx.fillStyle="#000";cx.fillStyle=c;cx.fillRect(0,0,1,1);const d=cx.getImageData(0,0,1,1).data;return[d[0],d[1],d[2],d[3]/255];}
function lum([r,g,b]){const f=v=>{v/=255;return v<=.03928?v/12.92:Math.pow((v+.055)/1.055,2.4)};return .2126*f(r)+.7152*f(g)+.0722*f(b);}
function over(fg,bg){const a=fg[3];return[0,1,2].map(i=>fg[i]*a+bg[i]*(1-a));}
function ratio(a,b){const x=lum(a),y=lum(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);}
function solidBg(el){let n=el;while(n){const c=rgba(getComputedStyle(n).backgroundColor);if(c[3]>0.99)return c;if(c[3]>0){return over(c,solidBg(n.parentElement)).concat([1]);}n=n.parentElement;}return[255,255,255,1];}
const out=[];
for(const theme of["light","dark"])for(const skin of SKINS){
 document.documentElement.dataset.theme=theme;document.documentElement.dataset.chatSkin=skin;
 const s=document.getElementById("scroll");s.innerHTML="";
 for(const mine of [false,true])for(const k of KINDS){
  const row=document.createElement("article");row.className="msg-row"+(mine?" is-mine":"");
  if(k!==null)row.dataset.kind=k;
  row.innerHTML='<div class="msg-col"><span class="sender-name"'+(k===null?"":' data-kind="'+k+'"')+'>이름</span><div class="msg-bubble"><p>본문</p></div></div>';
  s.appendChild(row);
  const bub=row.querySelector(".msg-bubble"),name=row.querySelector(".sender-name"),cs=getComputedStyle(bub);
  const bg=solidBg(bub),pane=solidBg(s);
  out.push({theme,skin,kind:k===null?"(default)":k,mine,
   text:ratio(over(rgba(cs.color),bg),bg),
   name:mine?null:ratio(over(rgba(getComputedStyle(name).color),pane),pane),
   edge:mine?null:ratio(over(rgba(cs.borderLeftColor),pane),bg)});
 }
}
document.body.insertAdjacentHTML("beforeend","<pre id=res></pre>");document.getElementById("res").textContent=JSON.stringify(out);
</script></body></html>`;

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://x");
  if (url.pathname === "/_check.html") return res.writeHead(200, { "content-type": "text/html" }).end(PAGE);
  try {
    const file = path.join(root, path.normalize(url.pathname));
    if (!file.startsWith(root)) throw new Error("outside");
    const data = await fs.readFile(file);
    res.writeHead(200, { "content-type": MIME[path.extname(file)] ?? "application/octet-stream" }).end(data);
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const { port } = server.address();
// Async on purpose: a blocking spawn would stop this process from serving the page to Chrome.
const run = await promisify(execFile)("google-chrome", ["--headless=new", "--no-sandbox", "--disable-gpu", "--virtual-time-budget=5000",
  "--dump-dom", `http://127.0.0.1:${port}/_check.html`], { maxBuffer: 64 * 1024 * 1024 }).catch((e) => ({ stdout: e.stdout, stderr: e.stderr }));
server.close();
const match = /<pre id="res">([\s\S]*?)<\/pre>/.exec(run.stdout ?? "");
if (!match) {
  console.error("no result from Chrome", run.stderr?.slice(0, 500));
  process.exit(2);
}
const rows = JSON.parse(match[1].replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">"));
const bad = rows.filter((r) => r.text < 4.5 || (r.name !== null && r.name < 4.5) || (r.edge !== null && r.edge < 3));
const min = (key, own) => Math.min(...rows.filter((r) => r.mine === own && r[key] !== null).map((r) => r[key])).toFixed(2);
console.log(`${rows.length} bubbles checked. min text: others ${min("text", false)}, own ${min("text", true)}; min name ${min("name", false)}; min edge ${min("edge", false)}`);
if (bad.length) {
  for (const r of bad.slice(0, 20)) console.error("FAIL", JSON.stringify(r));
  process.exit(1);
}
console.log("ok");

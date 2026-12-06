/**
 * The in-chat card (MCP Apps, ui://warhol/card.html), in the design of Ryan's demo:
 * a white card, a "Warhol <action>" header with a status on the right, grey pay/get
 * tiles, plain label/value rows, an outlined Cancel and a black Confirm.
 * It speaks the MCP Apps postMessage protocol directly, so it carries no library.
 * The Confirm button calls the app-only `confirm_intent` tool with a one-time token that
 * only the card receives (in the result's _meta, which the model does not see).
 */
import { createHash } from "node:crypto";
/** Hosts cache the card by address, so the address carries a hash of the card's code: any change is picked up at once. */
export const CARD_VERSION = (() => createHash("sha256").update(String(cardHtmlSource())).digest("hex").slice(0, 10))();
function cardHtmlSource() { return cardHtml; }
export const CARD_URI = `ui://warhol/card-${CARD_VERSION}.html`;

export function cardHtml(publicUrl: string): string {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500&display=swap" rel="stylesheet">
<style>
:root{--bg:#fff;--soft:#f3f3f1;--ink:#111113;--ink2:#3a3a3c;--mute:#6b6b6e;--faint:#9a9a9d;--rule:#e7e7e4;--up:#0f8a4f;--down:#c8372d;--yel:#a37b00;--yelbg:#fff4cc;--redbg:#fde4e1;--grnbg:#ddf3e6;--key:#111113;--keyink:#fff}
:root[data-theme=dark]{--bg:#1f1f22;--soft:#2a2a2e;--ink:#f2f2f0;--ink2:#d4d4d1;--mute:#a3a3a0;--faint:#77777a;--rule:#333337;--up:#3ccf86;--down:#ff7a6e;--yel:#ffd24d;--yelbg:#3a3215;--redbg:#3d2220;--grnbg:#1b3327;--key:#f2f2f0;--keyink:#111113}
*{box-sizing:border-box;margin:0}
html,body{overflow:hidden;scrollbar-width:none;background:var(--bg);color:var(--ink);font:14px/1.45 Inter,system-ui,sans-serif;-webkit-font-smoothing:antialiased}
.card{background:var(--bg);border:0;border-radius:0;overflow:hidden}
.hd{display:flex;align-items:center;gap:8px;padding:12px 16px;border-bottom:1px solid var(--rule);font-size:13.5px}
.hd .mark{width:16px;height:16px;flex:none;display:block}
.hd b{font-weight:600}
.hd .act{color:var(--mute)}
.hd .r{margin-left:auto;color:var(--mute);font-size:13px;white-space:nowrap}
.pill{margin-left:auto;font-size:12px;font-weight:600;padding:3px 9px;border-radius:999px;white-space:nowrap}
.pill.y{background:var(--yelbg);color:var(--yel)}.pill.r{background:var(--redbg);color:var(--down)}.pill.g{background:var(--grnbg);color:var(--up)}.pill.m{background:var(--soft);color:var(--mute)}
.bd{padding:16px}
.tiles{display:grid;grid-template-columns:1fr auto 1fr;gap:10px;align-items:center}
.tile{background:var(--soft);border-radius:12px;padding:12px 14px;min-width:0}
.tile span{display:block;font-size:12.5px;color:var(--mute)}
.tile b{display:block;font-size:20px;font-weight:600;letter-spacing:-.01em;margin:3px 0 2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.tile small{font-size:12.5px;color:var(--mute)}
.arrow{color:var(--faint);font-size:13px}
.big{font-size:32px;font-weight:600;letter-spacing:-.02em;line-height:1.1}
.lab{font-size:12.5px;color:var(--mute);margin-bottom:2px}
.rows{margin-top:12px}
.rw{display:flex;justify-content:space-between;gap:16px;padding:6px 0;font-size:14px}
.rw span{color:var(--mute)}.rw b{font-weight:500;text-align:right;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rows.lines .rw{border-top:1px solid var(--rule);padding:9px 0}.rows.lines .rw:first-child{border-top:0}
.mono{font-family:'JetBrains Mono',ui-monospace,monospace;font-size:12.5px}
.ok{color:var(--up)}.bad{color:var(--down)}
.note{font-size:13.5px;color:var(--mute);margin-top:10px}
.note.bad{color:var(--down)}
.note a,.lnk{color:var(--ink);text-decoration:underline;text-underline-offset:2px;cursor:pointer}
.btns{display:flex;gap:8px;margin-top:14px}
button{appearance:none;border:1px solid var(--rule);background:var(--bg);color:var(--ink);font:600 14.5px/1 Inter,sans-serif;border-radius:10px;height:42px;padding:0 18px;cursor:pointer;transition:opacity .15s,transform .16s cubic-bezier(.23,1,.32,1)}
button:active{transform:scale(.98)}button:disabled{opacity:.55;cursor:default;transform:none}
.key{background:var(--key);color:var(--keyink);border-color:var(--key);flex:1}
.ghost{flex:none}.wide{flex:1}
.spin{width:14px;height:14px;border:2px solid currentColor;border-right-color:transparent;border-radius:50%;animation:s .8s linear infinite;display:inline-block;vertical-align:-2px;margin-right:8px}
@keyframes s{to{transform:rotate(360deg)}}
.seg{display:inline-flex;gap:2px;padding:3px;background:var(--soft);border-radius:999px;margin-top:12px}
.seg button{height:30px;border:0;background:none;color:var(--mute);font-weight:500;font-size:13px;padding:0 12px;border-radius:999px}
.seg button.on{background:var(--bg);color:var(--ink);box-shadow:0 1px 2px #00000014}
.dep{display:flex;gap:14px;align-items:center;margin-top:12px}
.qr{width:104px;height:104px;flex:none;background:#fff;border-radius:10px;padding:8px;border:1px solid var(--rule)}.qr svg{width:100%;height:100%}
.addr{flex:1;min-width:0;font-family:'JetBrains Mono',monospace;font-size:12px;word-break:break-all;background:var(--soft);border-radius:10px;padding:10px 12px}
.toks .rw{align-items:center}
.toks img{width:18px;height:18px;border-radius:5px;vertical-align:-4px;margin-right:6px}
.chart{display:block;width:100%;height:auto;margin-top:8px}
.legend{display:flex;flex-wrap:wrap;gap:6px 14px;font-size:12px;color:var(--mute);margin-top:6px}
.legend i{display:inline-block;width:10px;height:2px;border-radius:2px;vertical-align:3px;margin-right:5px}
.src{font-size:11.5px;color:var(--faint);margin-top:8px}
.pos+.pos{border-top:1px solid var(--rule)}
.pos-h{display:flex;align-items:center;gap:8px}.pos-h img{width:24px;height:24px;border-radius:50%}.pos-h b{font-size:16px;font-weight:600}
.pos-h .pill{margin-left:0;background:var(--soft,rgba(127,127,127,.12));color:var(--ink)}.pos-h .pill:first-of-type{margin-left:auto}
.pos-h .pill.ok{background:rgba(15,138,79,.12);color:var(--up)}.pos-h .pill.bad{background:rgba(201,55,44,.12);color:var(--down)}
.big small{font-size:14px;font-weight:600;margin-left:4px}.mute{color:var(--mute)}
.card>.src{padding:0 16px 12px}
.hero{display:flex;gap:12px;align-items:center;padding:12px 14px;border-radius:12px;margin-bottom:14px}.hero b{display:block;font-size:16px;font-weight:650;letter-spacing:-.01em}.hero small{display:block;font-size:12.5px;color:var(--mute);margin-top:2px}
.hico{width:36px;height:36px;border-radius:50%;display:grid;place-items:center;flex:none;color:#fff}
.hero.ok{background:var(--grnbg)}.hero.ok .hico{background:var(--up);box-shadow:0 0 0 4px rgba(15,138,79,.15),0 0 18px -2px rgba(15,138,79,.6);animation:pop .4s cubic-bezier(.2,1.4,.4,1)}
.hero.bad{background:var(--redbg)}.hero.bad .hico{background:var(--down)}
@keyframes pop{from{transform:scale(.5);opacity:0}to{transform:none;opacity:1}}
.steps{display:grid;gap:8px;margin-bottom:14px;padding:12px 14px;border-radius:12px;background:var(--soft)}
.st{display:flex;align-items:center;gap:10px;font-size:13.5px;color:var(--faint)}.st i{width:20px;height:20px;border-radius:50%;display:grid;place-items:center;border:1.5px solid var(--rule);flex:none}
.st.dn{color:var(--ink)}.st.dn i{background:var(--up);border-color:var(--up);color:#fff}.st.dn i svg{width:12px;height:12px}.st.go{color:var(--ink);font-weight:600}.st.go i{border-color:transparent}.st.go .spin{margin:0;width:14px;height:14px}
.tok-h{display:flex;align-items:center;gap:10px}.tok-h .pill{background:var(--yelbg);color:var(--yel)}.tok-h .ti{width:38px;height:38px}.tok-h b{display:block;font-size:16px;font-weight:650}.tok-h small{font-size:12.5px;color:var(--mute)}
.bigs{font-size:15px;font-weight:600}
.chips{display:flex;gap:6px;flex-wrap:wrap;margin:10px 0 4px}.chip{font-size:12px;font-weight:600;padding:4px 8px;border-radius:7px;background:var(--soft);color:var(--ink2)}.chip em{font-style:normal;color:var(--faint);margin-right:5px;font-weight:500}
.chip.up{color:var(--up);background:var(--grnbg)}.chip.dn{color:var(--down);background:var(--redbg)}
.bd.tight{padding:8px 8px 10px}.lab.sec{padding:8px 8px 4px;font-weight:600;font-size:11.5px;text-transform:uppercase;letter-spacing:.05em;color:var(--faint)}
.lst{display:grid}.li{display:flex;align-items:center;gap:10px;padding:8px;border-radius:9px;min-width:0}.li:hover{background:var(--soft)}
.rk{width:16px;font-size:12px;color:var(--faint);text-align:center;flex:none;font-variant-numeric:tabular-nums}
.ti{width:28px;height:28px;border-radius:50%;object-fit:cover;flex:none;background:var(--soft)}.tl{display:grid;place-items:center;font-size:11px;font-weight:700;color:var(--ink2)}
.nm{min-width:0;flex:1}.nm b{display:block;font-size:13.5px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.nm small{display:block;font-size:12px;color:var(--mute);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.vr{text-align:right;flex:none}.vr b{display:block;font-size:13.5px;font-weight:600;font-variant-numeric:tabular-nums}.vr small{display:block;font-size:12px}
.perp{font-style:normal;color:var(--yel);font-weight:600}
.apy{width:70px;height:5px;border-radius:9px;background:var(--soft);overflow:hidden;flex:none}.apy i{display:block;height:100%;border-radius:9px;background:var(--up)}
.meter{height:6px;border-radius:9px;background:var(--soft);overflow:hidden;margin:8px 0 6px}.meter i{display:block;height:100%;background:#ffc800;border-radius:9px}
.rw.tap{cursor:pointer;border-radius:8px}.rw.tap:hover{background:var(--soft)}.rw.tap b::after{content:' ›';color:var(--faint)}
.arw{width:28px;height:28px;border-radius:9px;display:grid;place-items:center;flex:none}.arw svg{filter:drop-shadow(0 0 3px currentColor)}
.arw.up{color:#12b76a;background:rgba(18,183,106,.14);box-shadow:0 0 0 1px rgba(18,183,106,.25),0 0 14px -2px rgba(18,183,106,.55)}
.arw.dn{color:#f04438;background:rgba(240,68,56,.14);box-shadow:0 0 0 1px rgba(240,68,56,.25),0 0 14px -2px rgba(240,68,56,.55)}
@media (prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important}}
</style></head><body>
<div id="root"><div class="card"><div class="hd">${MARK}<b>Warhol</b><span class="act">Loading</span></div></div></div>
<script>
const PUBLIC_URL=${JSON.stringify(publicUrl)};
let nextId=1;const pending=new Map();let state=null,meta={},timer=null,tab="solana";
function send(m){window.parent.postMessage(m,"*")}
function request(method,params){const id=nextId++;send({jsonrpc:"2.0",id,method,params});return new Promise((res,rej)=>{pending.set(id,{res,rej});setTimeout(()=>{if(pending.has(id)){pending.delete(id);rej(new Error("No answer from the app"))}},120000)})}
function notify(method,params){send({jsonrpc:"2.0",method,params})}
window.addEventListener("message",e=>{const m=e.data;if(!m||m.jsonrpc!=="2.0")return;
 if(m.id!=null&&pending.has(m.id)){const p=pending.get(m.id);pending.delete(m.id);m.error?p.rej(new Error(m.error.message||"Error")):p.res(m.result);return}
 if(m.method==="ui/notifications/tool-result")onResult(m.params);
 if(m.method==="ui/notifications/host-context-changed")theme(m.params);
 if(m.id!=null&&m.method)send({jsonrpc:"2.0",id:m.id,result:{}});
});
function theme(ctx){const t=ctx&&ctx.theme;if(t)document.documentElement.dataset.theme=t==="dark"?"dark":"light"}
function onResult(r){if(!r)return;state=r.structuredContent||state;meta=Object.assign({},meta,(r._meta&&r._meta.warhol)||{});render()}
function size(){const r=document.getElementById("root");const h=Math.ceil(Math.max(r?r.getBoundingClientRect().bottom:0,document.body.scrollHeight));notify("ui/notifications/size-changed",{width:document.documentElement.clientWidth,height:h})}
function openLink(url){request("ui/open-link",{url}).catch(()=>window.open(url,"_blank"))}
const esc=s=>String(s==null?"":s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const usd=n=>{if(n==null||isNaN(n))return "n/a";const a=Math.abs(n);const v=a>=1000?a.toLocaleString("en-US",{maximumFractionDigits:2}):a>=1?a.toFixed(2):a===0?"0.00":a.toPrecision(3);return (n<0?"-$":"$")+v};
const num=(n,d=4)=>{if(n==null)return "n/a";const v=Number(n);if(Math.abs(v)>0&&Math.abs(v)<0.0001)return v.toPrecision(3);return v.toLocaleString("en-US",{maximumFractionDigits:Math.abs(v)>=1000?2:d})};
const short=a=>a&&a.length>12?a.slice(0,6)+"..."+a.slice(-4):a;
function head(act,right){return '<div class="hd">${MARK}<b>Warhol</b><span class="act">'+esc(act)+'</span>'+(right||"")+'</div>'}
const pill=(t,c)=>'<span class="pill '+c+'">'+esc(t)+'</span>';
function rows(list,lines){return '<div class="rows'+(lines?" lines":"")+'">'+list.filter(Boolean).map(([k,v,cls])=>'<div class="rw"><span>'+esc(k)+'</span><b class="'+(cls||"")+'">'+v+'</b></div>').join("")+'</div>'}
function tiles(a,b){return '<div class="tiles"><div class="tile"><span>'+a[0]+'</span><b>'+a[1]+'</b><small>'+(a[2]||"&nbsp;")+'</small></div><span class="arrow">&rarr;</span><div class="tile"><span>'+b[0]+'</span><b>'+b[1]+'</b><small>'+(b[2]||"&nbsp;")+'</small></div></div>'}
function render(){clearInterval(timer);const s=state;const root=document.getElementById("root");if(!s)return;
 root.innerHTML=s.view==="intent"?intent(s.intent):s.view==="wallet"?wallet(s):s.view==="deposit"?deposit(s):s.view==="chart"?chart(s):s.view==="positions"?positions(s):s.view==="token"?token(s):s.view==="trending"?trending(s):s.view==="prices"?pricesView(s):s.view==="markets"?markets(s):s.view==="rates"?rates(s):s.view==="limits"?limits(s):'<div class="card">'+head("")+'</div>';
 bind();size();
 const it=s.view==="intent"&&s.intent;
 if(it&&it.status==="needs_confirmation")timer=setInterval(()=>{const left=Math.max(0,Math.round((new Date(it.expiresAt)-Date.now())/1000));const el=document.getElementById("left");if(el)el.textContent="Quote valid "+left+" s";if(!left){it.status="expired";render()}},1000);
 if(it&&it.status==="needs_funding"){let n=0;timer=setInterval(()=>{if(++n>40){clearInterval(timer);return}act("recheck",null,true)},15000)}
}
const pnl=n=>{if(n==null)return "n/a";const a=Math.abs(n);if(a<0.00005)return "$0.00";return (n>=0?"+$":"-$")+(a>=1?a.toFixed(2):a>=0.01?a.toFixed(3):a.toFixed(4))};
function positions(s){const list=s.positions||[];
 if(!list.length)return '<div class="card">'+head("Positions",'<span class="r">Phoenix</span>')+'<div class="bd"><div class="lab">'+(s.focus?"No open "+esc(s.focus)+" position":"No open positions")+'</div><div class="note">Ask to open one, for example "long SOL with $10 at 3x".</div></div></div>';
 return '<div class="card">'+head(list.length===1?"Position":"Positions",'<span class="r">Phoenix</span>')+list.map(p=>{
  const up=(p.unrealizedPnlUsd||0)>=0;const away=p.liquidationPrice&&p.markPrice?Math.abs((p.markPrice-p.liquidationPrice)/p.markPrice)*100:null;
  const move=p.entryPrice&&p.markPrice?((p.markPrice-p.entryPrice)/p.entryPrice)*100:null;
  return '<div class="bd pos"><div class="pos-h">'+(p.logo?'<img src="'+esc(p.logo)+'" alt="">':'')+'<b>'+(p.side==="long"?"Long ":"Short ")+esc(p.symbol)+'</b>'+(p.leverage?'<span class="pill">'+p.leverage.toFixed(1)+'x</span>':'')+'<span class="arw '+(p.side==="long"?"up":"dn")+'" title="'+(p.side==="long"?"Long":"Short")+'"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round">'+(p.side==="long"?'<path d="M12 19V5M5.5 11.5 12 5l6.5 6.5"/>':'<path d="M12 5v14M5.5 12.5 12 19l6.5-6.5"/>')+'</svg></span></div>'+
  '<div class="lab" style="margin-top:12px">Unrealized PnL</div><div class="big '+(up?"ok":"bad")+'">'+pnl(p.unrealizedPnlUsd)+(p.pnlPct!=null?' <small>'+(p.pnlPct>=0?"+":"")+p.pnlPct.toFixed(2)+'%</small>':'')+'</div>'+
  rows([["Size",num(p.size,6)+" "+esc(p.symbol)+(p.notionalUsd!=null?' <small class="mute">'+usd(p.notionalUsd)+'</small>':"")],
   ["Entry",usd(p.entryPrice)],
   ["Mark",usd(p.markPrice)+(move!=null?' <small class="'+(move>=0?"ok":"bad")+'">'+(move>=0?"+":"")+move.toFixed(2)+'%</small>':'')],
   ["Liquidation",p.liquidationPrice?usd(p.liquidationPrice)+(away!=null?' <small class="mute">'+away.toFixed(1)+'% away</small>':''):"n/a"],
   p.marginUsd!=null?["Margin",usd(p.marginUsd)]:null,
   p.fundingOwedUsd?["Funding owed",pnl(p.fundingOwedUsd)]:null,
   p.hasTpSl?["Take-profit / stop-loss","Set"]:null],true)+
  '<div class="btns"><button class="ghost" data-href="'+PUBLIC_URL+'/app/wallet">Open Warhol</button><button class="key" data-act="close" data-sym="'+esc(p.symbol)+'">Close position</button></div></div>'}).join("")+
  '<div class="src">'+esc(s.source||"Phoenix")+', '+new Date(s.asOf||Date.now()).toLocaleTimeString([], {hour:"2-digit",minute:"2-digit"})+'</div></div>'}
const cmp=n=>{if(n==null||isNaN(n))return "n/a";n=Number(n);const a=Math.abs(n);return "$"+(a>=1e12?(a/1e12).toFixed(2)+"T":a>=1e9?(a/1e9).toFixed(2)+"B":a>=1e6?(a/1e6).toFixed(1)+"M":a>=1e3?(a/1e3).toFixed(1)+"K":a.toFixed(2))};
const chg=n=>n==null||isNaN(n)?'<span class="mute">n/a</span>':'<span class="'+(n>=0?"ok":"bad")+'">'+(n>=0?"+":"")+Number(n).toFixed(2)+'%</span>';
const px=n=>{if(n==null||isNaN(n))return "n/a";n=Number(n);return n>=1?usd(n):n>0?"$"+n.toPrecision(4):"$0"};
const ico=(src,sym)=>src?'<img class="ti" src="'+esc(src)+'" alt="">':'<span class="ti tl">'+esc(String(sym||"?").slice(0,2))+'</span>';
const LOCAL={USDC:"/tokens/usdc.png",USDT:"/tokens/usdt.png",SOL:"/protocols/solana.png",JITOSOL:"/protocols/jito.png",MSOL:"/protocols/marinade.png",BSOL:"/protocols/blazestake.png",INF:"/protocols/sanctum.png"};
const loc=sym=>{const k=String(sym||"").toUpperCase();return LOCAL[k]?PUBLIC_URL+LOCAL[k]:null};
function srcLine(s){return '<div class="src">'+esc(s.source||"")+(s.asOf?', '+new Date(s.asOf).toLocaleTimeString([],{hour:"2-digit",minute:"2-digit"}):"")+'</div>'}
function token(s){const c=s.priceUsd!=null;
 return '<div class="card">'+head("Coin",'<span class="r">CoinGecko</span>')+'<div class="bd">'+
 '<div class="tok-h">'+ico(s.image,s.symbol)+'<div><b>'+esc(s.name)+'</b><small>'+esc(s.symbol)+(s.rank?'&nbsp;&nbsp;#'+s.rank:'')+'</small></div>'+(s.phoenixPerp?'<span class="pill">Perp on Phoenix</span>':'')+'</div>'+
 '<div class="big" style="margin-top:12px">'+px(s.priceUsd)+' <small class="bigs">'+chg(s.change24hPct)+'</small></div>'+
 '<div class="chips">'+[["1h",s.change1hPct],["24h",s.change24hPct],["7d",s.change7dPct],["30d",s.change30dPct]].map(([k,v])=>'<span class="chip '+(v==null?"":v>=0?"up":"dn")+'"><em>'+k+'</em>'+(v==null?"n/a":(v>=0?"+":"")+Number(v).toFixed(1)+"%")+'</span>').join("")+'</div>'+
 rows([["Market cap",cmp(s.marketCapUsd)],["Volume, 24h",cmp(s.volume24hUsd)],s.fdvUsd?["Fully diluted",cmp(s.fdvUsd)]:null,s.athUsd?["All-time high",px(s.athUsd)+(s.athChangePct!=null?' <small class="mute">'+Number(s.athChangePct).toFixed(0)+'%</small>':'')]:null,
  Object.keys(s.chains||{}).length?["Chains",esc(Object.keys(s.chains).slice(0,3).join(", "))+(Object.keys(s.chains).length>3?" +"+(Object.keys(s.chains).length-3):"")]:null,
  s.phoenixPerp?["Phoenix perp",esc(s.phoenixPerp.symbol)+", up to "+s.phoenixPerp.maxLeverage+"x"]:null],true)+
 '<div class="btns"><button class="ghost" data-href="'+esc(s.url||"https://www.coingecko.com")+'">CoinGecko</button><button class="key" data-act="chart" data-sym="'+esc(s.symbol)+'">Chart</button></div></div>'+srcLine(s)+'</div>'}
function trending(s){const coins=(s.coins||[]).slice(0,8),pools=(s.pools||[]).slice(0,5);
 return '<div class="card">'+head("Trending",'<span class="r">CoinGecko</span>')+'<div class="bd tight">'+
 '<div class="lab sec">Most searched</div><div class="lst">'+coins.map((c,i)=>'<div class="li"><span class="rk">'+(i+1)+'</span>'+ico(c.image,c.symbol)+'<span class="nm"><b>'+esc(c.name)+'</b><small>'+esc(String(c.symbol||"").toUpperCase())+(c.phoenixPerp?' <em class="perp">Perp</em>':'')+'</small></span><span class="vr"><b>'+px(c.priceUsd)+'</b><small>'+chg(c.change24hPct)+'</small></span></div>').join("")+'</div>'+
 (pools.length?'<div class="lab sec">Hot pools</div><div class="lst">'+pools.map(p=>'<div class="li"><span class="nm"><b>'+esc(p.name)+'</b><small>'+esc(p.network||p.dex||"")+'</small></span><span class="vr"><b>'+(p.volume24hUsd!=null?cmp(p.volume24hUsd):"")+'</b><small>'+chg(p.change24hPct!=null?p.change24hPct:p.priceChange24hPct)+'</small></span></div>').join("")+'</div>':'')+
 '</div>'+srcLine(s)+'</div>'}
function pricesView(s){const e=Object.entries(s.prices||{});
 return '<div class="card">'+head("Prices",'<span class="r">CoinGecko</span>')+'<div class="bd tight"><div class="lst">'+e.map(([k,v])=>'<div class="li">'+ico(loc(k),k)+'<span class="nm"><b>'+esc(String(k).toUpperCase())+'</b><small>'+esc(v.coingeckoId||"")+'</small></span><span class="vr"><b>'+px(v.usd)+'</b><small>'+chg(v.change24hPct)+'</small></span></div>').join("")+'</div></div>'+srcLine(s)+'</div>'}
function markets(s){const m=(s.markets||[]).slice(0,10);
 return '<div class="card">'+head("Perp markets",'<span class="r">Phoenix</span>')+'<div class="bd tight"><div class="lst">'+m.map(x=>'<div class="li">'+ico(x.logo,x.symbol)+'<span class="nm"><b>'+esc(x.symbol)+'</b><small>up to '+x.maxLeverage+'x'+(x.fundingAnnualPct!=null?', funding '+Number(x.fundingAnnualPct).toFixed(1)+'%/yr':'')+'</small></span><span class="vr"><b>'+px(x.markPrice)+'</b><small>'+chg(x.change24hPct)+'</small></span></div>').join("")+'</div>'+
 (s.count>m.length?'<div class="note">'+s.count+' markets in all. Ask for any by name.</div>':'')+'</div>'+srcLine(s)+'</div>'}
function rates(s){const r=(s.reserves||[]).filter(x=>(x.supplyApyPct||0)>=0.01).slice(0,8);const top=Math.max(1,...r.map(x=>x.supplyApyPct||0));const sup=s.supplied||[];
 return '<div class="card">'+head("Lending rates",'<span class="r">Kamino</span>')+'<div class="bd tight">'+
 (sup.length?'<div class="lab sec">You are lending</div><div class="lst">'+sup.map(x=>'<div class="li">'+ico(loc(x.symbol),x.symbol)+'<span class="nm"><b>'+num(x.amount)+' '+esc(x.symbol)+'</b></span><span class="vr"><b>'+usd(x.usd)+'</b></span></div>').join("")+'</div><div class="lab sec">Rates</div>':'')+
 '<div class="lst">'+r.map(x=>'<div class="li">'+ico(loc(x.symbol),x.symbol)+'<span class="nm"><b>'+esc(x.symbol)+'</b><small>'+cmp(x.totalSupplyUsd)+' supplied</small></span><span class="apy"><i style="width:'+Math.max(4,(x.supplyApyPct||0)/top*100)+'%"></i></span><span class="vr"><b class="ok">'+num(x.supplyApyPct,2)+'%</b><small>APY</small></span></div>').join("")+'</div></div>'+srcLine(s)+'</div>'}
function limits(s){const L=s.limits||{};const used=L.perDayUsd?Math.min(1,(s.spentToday||0)/L.perDayUsd):0;
 return '<div class="card">'+head("Limits",L.paused?pill("Paused","r"):pill("On","g"))+'<div class="bd">'+
 '<div class="lab">Spent today</div><div class="big">'+usd(s.spentToday||0)+' <small class="bigs mute">of '+usd(L.perDayUsd)+'</small></div><div class="meter"><i style="width:'+Math.max(used>0?2:0,used*100)+'%"></i></div>'+
 rows([["Per trade",usd(L.perActionUsd)],["Per day",usd(L.perDayUsd)],["Max leverage",esc(L.maxLeverage)+"x"],["Saved addresses",String((s.savedAddresses||[]).length)],["Price check","Always on"]],true)+
 '<div class="btns"><button class="wide" data-href="'+esc(s.changeAt||PUBLIC_URL+"/app/limits")+'">Change limits on Warhol</button></div></div></div>'}
const ACT={perp_open:"Perp trade",perp_close:"Close position",withdraw:"Send",launch:"Launch coin",swap:"Swap",lend:"Lend",lend_withdraw:"Withdraw from Kamino"};
function intent(it){const q=it.quote||{};let act=ACT[it.kind]||"";if(it.kind==="swap"&&q.purpose==="stake")act="Stake SOL";if(it.kind==="swap"&&q.purpose==="unstake")act="Unstake";
 const right=it.status==="needs_confirmation"?'<span class="r" id="left">Quote valid</span>':it.status==="needs_funding"?pill("Needs money","y"):it.status==="blocked"?pill("Blocked","r"):it.status==="done"?pill("Done","g"):it.status==="failed"?pill("Failed","r"):(it.status==="signed"||it.status==="filling")?pill("Sending","m"):it.status==="expired"?pill("Expired","m"):it.status==="rejected"?pill("Cancelled","m"):"";
 const lim=it.usd?['Limit',usd(it.usd)+' of '+usd(limitOf(it))+' per action']:null;
 const conv=q.autoConvert?['First',esc(q.autoConvert)]:null;
 const gasr=q.gasNote&&/turns/i.test(q.gasNote)?['Network fee',esc(q.gasNote.replace(/^Warhol /,""))]:null;
 let body="";
 if(it.kind==="perp_open"){body=tiles(["You put in",usd(q.marginUsd),"USDC"],["You get",(q.side==="long"?"Long ":"Short ")+esc(q.market)+" "+esc(q.leverage)+"x",usd(q.notionalUsd)+" position"])+
  rows([["Mark price",usd(q.markPrice)],["Est. liquidation",usd(q.estLiquidationPrice)],q.takeProfit&&["Take profit",usd(q.takeProfit)],q.stopLoss&&["Stop loss",usd(q.stopLoss)],["Phoenix fee",usd(q.feeUsd)],conv,gasr,lim])}
 else if(it.kind==="swap"){body=tiles(["You pay",num(q.inAmount)+" "+esc(q.inSymbol),q.inUsd!=null?usd(q.inUsd):""],["You get",num(q.outAmount)+" "+esc(q.outSymbol),q.stakeBy?"staked with "+esc(q.stakeBy):"about"])+
  rows([["Route","Jupiter"+(q.route&&q.route.length?" via "+esc(q.route.slice(0,2).join(", ")):"")],["Price impact",num(q.priceImpactPct,2)+"%"],["At least",num(q.minOut)+" "+esc(q.outSymbol)],conv,gasr,lim])}
 else if(it.kind==="lend"||it.kind==="lend_withdraw"){body=tiles([it.kind==="lend"?"You lend":"You withdraw",num(q.amount)+" "+esc(q.symbol),q.usd!=null?usd(q.usd):""],["Earning",q.supplyApyPct!=null?num(q.supplyApyPct,2)+"% APY":"variable","on Kamino"])+
  rows([["Market",esc(q.market||"Kamino Main")],["Deposited now",q.deposited!=null?num(q.deposited)+" "+esc(q.symbol):"none"],conv,gasr,lim])}
 else if(it.kind==="launch"){body='<div class="lab">New coin on pump.fun</div><div class="big">$'+esc(q.symbol)+'</div>'+rows([["Name",esc(q.name)],["Dev buy",num(q.devBuySol,3)+" SOL"],["Total cost","about "+num(q.costSol,3)+" SOL"],q.coinUrl&&["Coin",'<a class="lnk" data-href="'+esc(q.coinUrl)+'">Open on pump.fun</a>'],conv,gasr,lim])}
 else if(it.kind==="perp_close"){const p=q.position;body='<div class="lab">Phoenix</div><div class="big">Close '+esc(q.market)+'</div>'+(p?rows([["Position",esc(p.side)+" "+num(p.size)],["Entry",usd(p.entryPrice)],["Mark",usd(q.markPrice)],["Unrealized PnL",usd(p.unrealizedPnlUsd),p.unrealizedPnlUsd>=0?"ok":"bad"]]):'')}
 else if(it.kind==="withdraw"){body='<div class="big">'+num(q.amount)+' '+esc(q.asset)+'</div>'+rows([["To",'<span class="mono">'+esc(q.to?q.to.label+" "+short(q.to.address):"")+'</span>'],["Network fee","about $0.001"],conv,gasr,lim])}
 let foot="";
 if(it.status==="needs_confirmation")foot='<div class="btns"><button class="ghost" data-act="cancel">Cancel</button><button class="key" data-act="confirm">Confirm</button></div>';
 else if(it.status==="signed"||it.status==="filling")foot='<div class="btns"><button class="key" disabled><span class="spin"></span>Sending to Solana</button></div>';
 else if(it.status==="done")foot='<div class="note">Done on Solana. <a data-href="'+esc(it.explorer)+'">View on Solscan</a></div>';
 else if(it.status==="failed")foot='<div class="note bad">'+esc(it.error||"Failed")+'</div><div class="note">Ask again when you are ready; nothing else was sent.</div>';
 else if(it.status==="blocked")foot='<div class="note">'+esc(why(it.reason))+'</div><div class="btns"><button class="wide" data-href="'+PUBLIC_URL+'/app/limits">Change limits on Warhol</button></div>';
 else if(it.status==="expired")foot='<div class="note">This quote expired. Ask again for a fresh one.</div>';
 else if(it.status==="rejected")foot='<div class="note">Cancelled. Nothing was sent.</div>';
 else if(it.status==="needs_funding")foot=funding(q.funding||{});
 if(it.status==="done")foot=doneFoot(it,q);
 if(it.status==="done")body=compact(it,q);
 if(it.status==="failed")body="";
 if(it.status==="signed"||it.status==="filling")foot="";
 return '<div class="card">'+head(act,right)+'<div class="bd">'+outcome(it,q)+body+foot+'</div></div>'}
const CHECK='<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5 10 17 19 7"/></svg>';
const CROSS='<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round"><path d="M7 7l10 10M17 7 7 17"/></svg>';
function headline(it,q){const k=it.kind;
 if(k==="perp_open")return [(q.side==="long"?"Long ":"Short ")+esc(q.market)+" "+esc(q.leverage)+"x opened",usd(q.notionalUsd)+" position on "+usd(q.marginUsd)+" margin, entry about "+usd(q.markPrice)];
 if(k==="perp_close")return [esc(q.market)+" position closed",(q.position&&q.position.unrealizedPnlUsd!=null?"PnL about "+pnl(q.position.unrealizedPnlUsd)+". ":"")+"USDC is back in your wallet"];
 if(k==="swap"&&q.purpose==="stake")return ["Staked "+num(q.inAmount)+" "+esc(q.inSymbol),"Now holding about "+num(q.outAmount)+" "+esc(q.outSymbol)+(q.stakeBy?" with "+esc(q.stakeBy):"")];
 if(k==="swap"&&q.purpose==="unstake")return ["Unstaked "+num(q.inAmount)+" "+esc(q.inSymbol),"Got about "+num(q.outAmount)+" "+esc(q.outSymbol)];
 if(k==="swap")return ["Bought "+num(q.outAmount)+" "+esc(q.outSymbol),"for "+num(q.inAmount)+" "+esc(q.inSymbol)+" through Jupiter"];
 if(k==="lend")return ["Lending "+num(q.amount)+" "+esc(q.symbol)+" on Kamino",q.supplyApyPct!=null?"Earning about "+num(q.supplyApyPct,2)+"% a year":"Earning interest"];
 if(k==="lend_withdraw")return ["Withdrew "+num(q.amount)+" "+esc(q.symbol)+" from Kamino","Back in your wallet"];
 if(k==="launch")return ["$"+esc(q.symbol)+" is live on pump.fun",esc(q.name)+(q.devBuySol?", you bought "+num(q.devBuySol,3)+" SOL of it":"")];
 if(k==="withdraw")return ["Sent "+num(q.amount)+" "+esc(q.asset),q.to?"to "+esc(q.to.label):""];
 return ["Done",""]}
function outcome(it,q){
 if(it.status==="done"){const h=headline(it,q);return '<div class="hero ok"><span class="hico">'+CHECK+'</span><div><b>'+h[0]+'</b><small>'+h[1]+'</small></div></div>'}
 if(it.status==="failed")return '<div class="hero bad"><span class="hico">'+CROSS+'</span><div><b>Did not go through</b><small>Nothing was taken from your wallet for this move.</small></div></div>';
 if(it.status==="signed"||it.status==="filling"){const steps=[["Checked limits and price",1]].concat(q.autoConvert?[["Converting "+(String(q.autoConvert).indexOf("SOL into")>-1?"SOL to USDC":"to SOL"),it.status==="signed"?2:1]]:[]).concat([["Signing in your wallet",it.status==="signed"?2:1],["Confirming on Solana",it.status==="filling"?2:0]]);
  return '<div class="steps">'+steps.map(([t,st])=>'<div class="st '+(st===1?"dn":st===2?"go":"")+'"><i>'+(st===1?CHECK:st===2?'<span class="spin"></span>':'')+'</i>'+esc(t)+'</div>').join("")+'</div>'}
 return ""}
function compact(it,q){const k=it.kind,p=q.position||{};
 if(k==="perp_open")return rows([["Margin",usd(q.marginUsd)],["Position",usd(q.notionalUsd)],["Entry, about",usd(q.markPrice)],["Liquidation, about",usd(q.estLiquidationPrice)]],true);
 if(k==="perp_close")return rows([["Exit, about",usd(q.markPrice)],p.entryPrice!=null?["Entry",usd(p.entryPrice)]:null,p.unrealizedPnlUsd!=null?["PnL, about",pnl(p.unrealizedPnlUsd),p.unrealizedPnlUsd>=0?"ok":"bad"]:null],true);
 if(k==="swap")return rows([["Paid",num(q.inAmount)+" "+esc(q.inSymbol)+(q.inUsd!=null?' <small class="mute">'+usd(q.inUsd)+'</small>':'')],["Received, about",num(q.outAmount)+" "+esc(q.outSymbol)],["Route","Jupiter"+(q.route&&q.route.length?" via "+esc(q.route[0]):"")]],true);
 if(k==="lend"||k==="lend_withdraw")return rows([["Amount",num(q.amount)+" "+esc(q.symbol)],q.supplyApyPct!=null?["Rate",num(q.supplyApyPct,2)+"% a year"]:null,["Market",esc(q.market||"Kamino Main")]],true);
 if(k==="launch")return rows([["Coin","$"+esc(q.symbol)],["Name",esc(q.name)],["Dev buy",num(q.devBuySol,3)+" SOL"],["Total cost","about "+num(q.costSol,3)+" SOL"]],true);
 if(k==="withdraw")return rows([["Amount",num(q.amount)+" "+esc(q.asset)],["To",'<span class="mono">'+esc(q.to?q.to.label+" "+short(q.to.address):"")+'</span>']],true);
 return ""}
function doneFoot(it,q){const b=[];
 if(it.explorer)b.push('<button class="ghost" data-href="'+esc(it.explorer)+'">View on Solscan</button>');
 if(it.kind==="perp_open")b.push('<button class="key" data-act="positions" data-sym="'+esc(q.market)+'">View position</button>');
 else if(it.kind==="launch"&&q.coinUrl)b.push('<button class="key" data-href="'+esc(q.coinUrl)+'">Open on pump.fun</button>');
 else b.push('<button class="key" data-act="wallet">Wallet</button>');
 return '<div class="btns">'+b.join("")+'</div>'}
function why(r){return r?String(r).replace(/^[^:]+:\\s*/,""):"Blocked by your limits."}
function limitOf(it){const c=(it.checks||[]).find(c=>c.name==="Per action");const m=c&&/of \\$([\\d,.]+)/.exec(c.detail);return m?Number(m[1].replace(/,/g,"")):200}
function funding(f){const sol=f.solana||{},any=f.anyChain;const cur=tab==="any"&&any?any:sol;
 return '<div style="margin-top:14px;padding-top:14px;border-top:1px solid var(--rule)"><div class="lab">Send to start</div><div class="big">'+(f.totalUsd?usd(f.totalUsd):"")+'</div><div class="note" style="margin-top:4px">'+esc(sol.send||"")+'. This card updates by itself.</div>'+
 (any?'<div class="seg"><button class="'+(tab==="solana"?"on":"")+'" data-act="tab-solana">Solana</button><button class="'+(tab==="any"?"on":"")+'" data-act="tab-any">Any chain</button></div>':'')+
 '<div class="dep"><div class="qr">'+(cur.qrSvg||"")+'</div><div class="addr">'+esc(cur.address||"")+'</div></div>'+
 '<div class="note">'+(cur===sol?"USDC or SOL on Solana.":"ETH, USDC or USDT on "+esc((any.chains||[]).join(", "))+". Arrives as USDC via Relay.")+'</div>'+
 '<div class="btns"><button class="ghost" data-act="copy" data-copy="'+esc(cur.address||"")+'">Copy</button><button class="key" data-act="recheck">I sent it</button></div></div>'}
function wallet(s){const px=s.phoenix;const toks=(s.tokens||[]).slice(0,6);
 return '<div class="card">'+head("Wallet",'<span class="r">Solana</span>')+'<div class="bd"><div class="lab">Total</div><div class="big">'+usd(s.totalUsd)+'</div>'+
 '<div class="rows lines toks" style="margin-top:10px">'+'<div class="rw"><span>SOL</span><b>'+num(s.balances.sol,4)+'</b></div>'+toks.map(t=>'<div class="rw"><span>'+(t.icon?'<img src="'+esc(t.icon)+'" alt="">':'')+esc(t.symbol)+'</span><b>'+usd(t.valueUsd)+'</b></div>').join("")+
 ((px&&px.positions||[]).map(p=>'<div class="rw tap" data-act="positions" data-sym="'+esc(p.symbol)+'" title="Show this position"><span>'+(p.side==="long"?"Long ":"Short ")+esc(p.symbol)+(p.leverage?" "+p.leverage.toFixed(1)+"x":"")+(p.notionalUsd!=null?' <small class="mute">'+usd(p.notionalUsd)+'</small>':'')+'</span><b class="'+((p.unrealizedPnlUsd||0)>=0?"ok":"bad")+'">'+pnl(p.unrealizedPnlUsd)+'</b></div>').join(""))+
 '<div class="rw"><span>One-tap limit</span><b>'+usd(s.limits.perActionUsd)+' per action</b></div></div>'+
 '<div class="btns"><button class="wide" data-href="'+PUBLIC_URL+'/app">Open Warhol</button><button class="key" data-act="deposit">Deposit</button></div></div></div>'}
function deposit(s){const any=s.anyChain;const cur=tab==="any"&&any?{address:any.address,qrSvg:any.qrSvg}:{address:s.address,qrSvg:s.qrSvg};
 return '<div class="card">'+head("Deposit")+'<div class="bd"><div class="lab">Add money</div><div class="big">'+(tab==="any"&&any?"Any chain":"Solana")+'</div>'+
 (any?'<div class="seg"><button class="'+(tab==="solana"?"on":"")+'" data-act="tab-solana">Solana</button><button class="'+(tab==="any"?"on":"")+'" data-act="tab-any">Any chain</button></div>':'')+
 '<div class="dep"><div class="qr">'+cur.qrSvg+'</div><div class="addr">'+esc(cur.address)+'</div></div>'+
 '<div class="note">'+(tab==="any"&&any?"ETH, USDC or USDT on "+esc(any.chains.join(", "))+". Arrives as USDC via Relay.":"USDC, USDT or SOL. No SOL needed: Warhol turns a little USDC into SOL for fees.")+'</div>'+
 '<div class="btns"><button class="key" data-act="copy" data-copy="'+esc(cur.address)+'">Copy address</button></div></div></div>'}
const COLORS=["#e0a800","#2a7de1","#2a7de1","#2a7de1","#2a9d8f","#c9a227"],PCOL=["#9b51e0","#e2683c","#0ea5e9"];
function chart(s){const c=s.candles||[];if(!c.length)return '<div class="card">'+head("Chart")+'<div class="bd"><div class="note">No candles.</div></div></div>';
 const W=560,H=230,P=8,pane=(s.panes||[]).length?96:0,TH=H+pane*(s.panes||[]).length;
 let lo=Math.min(...c.map(k=>k.l)),hi=Math.max(...c.map(k=>k.h));(s.overlays||[]).forEach(o=>o.values.forEach(v=>{if(v!=null){lo=Math.min(lo,v);hi=Math.max(hi,v)}}));
 const n=c.length,bw=(W-P*2)/n,x=i=>P+i*bw+bw/2,y=v=>P+(hi-v)/(hi-lo||1)*(H-P*2);
 let g='';for(let k=0;k<=3;k++){const yy=P+k*(H-P*2)/3;g+='<line x1="0" x2="'+W+'" y1="'+yy+'" y2="'+yy+'" stroke="var(--rule)" stroke-width="1"/><text x="'+(W-2)+'" y="'+(k===0?yy+11:yy-3)+'" text-anchor="end" font-size="10" fill="var(--faint)" paint-order="stroke" stroke="var(--bg)" stroke-width="3" stroke-linejoin="round">'+num(hi-(hi-lo)*k/3,hi>=100?2:hi>=1?3:6)+'</text>'}
 const body=c.map((k,i)=>{const up=k.c>=k.o,col=up?"var(--up)":"var(--down)";const top=y(Math.max(k.o,k.c)),bot=y(Math.min(k.o,k.c));return '<line x1="'+x(i)+'" x2="'+x(i)+'" y1="'+y(k.h)+'" y2="'+y(k.l)+'" stroke="'+col+'" stroke-width="1"/><rect x="'+(x(i)-bw*0.35)+'" y="'+top+'" width="'+Math.max(1,bw*0.7)+'" height="'+Math.max(1,bot-top)+'" fill="'+col+'"/>'}).join("");
 const line=(vals,ys,col,dash)=>{let d="";vals.forEach((v,i)=>{if(v==null)return;d+=(d?"L":"M")+x(i).toFixed(1)+","+ys(v).toFixed(1)});return d?'<path d="'+d+'" fill="none" stroke="'+col+'" stroke-width="1.6"'+(dash?' stroke-dasharray="4 3"':'')+'/>':''};
 const ov=(s.overlays||[]).map((o,i)=>line(o.values,y,COLORS[i%COLORS.length],o.dashed)).join("");
 let pn="";(s.panes||[]).forEach((p,pi)=>{const top=H+8+pi*pane,h=pane-14;let a=Infinity,b=-Infinity;p.series.forEach(se=>se.values.forEach(v=>{if(v!=null){a=Math.min(a,v);b=Math.max(b,v)}}));if(p.range){a=p.range[0];b=p.range[1]}
  const yy=v=>top+(b-v)/(b-a||1)*h;pn+='<line x1="0" x2="'+W+'" y1="'+top+'" y2="'+top+'" stroke="var(--rule)"/><text x="4" y="'+(top+11)+'" font-size="10" fill="var(--faint)">'+esc(p.name)+'</text>';
  (p.guides||[]).forEach(gv=>{pn+='<line x1="0" x2="'+W+'" y1="'+yy(gv)+'" y2="'+yy(gv)+'" stroke="var(--rule)" stroke-dasharray="3 3"/>'});
  p.series.forEach((se,i)=>{if(se.bars){se.values.forEach((v,j)=>{if(v==null)return;const t=yy(Math.max(v,0)),bt=yy(Math.min(v,0));pn+='<rect x="'+(x(j)-bw*0.35)+'" y="'+t+'" width="'+Math.max(1,bw*0.7)+'" height="'+Math.max(1,bt-t)+'" fill="'+(v>=0?"var(--up)":"var(--down)")+'" opacity=".5"/>'})}else pn+=line(se.values,yy,PCOL[(i-(p.series[0]&&p.series[0].bars?1:0))%PCOL.length])})});
 const last=c[c.length-1],chg=(last.c-c[0].o)/c[0].o*100;
 const legend=(s.overlays||[]).map((o,i)=>'<span><i style="background:'+COLORS[i%COLORS.length]+'"></i>'+esc(o.name)+'</span>').concat((s.panes||[]).flatMap(p=>p.series.filter(se=>!se.bars).map((se,i)=>'<span><i style="background:'+PCOL[i%PCOL.length]+'"></i>'+esc(se.name)+'</span>'))).join("");
 return '<div class="card">'+head("Chart",'<span class="r">'+esc(s.interval)+'</span>')+'<div class="bd"><div class="lab">'+esc(s.coin)+'</div><div class="big">'+usd(last.c)+' <span class="'+(chg>=0?"ok":"bad")+'" style="font-size:15px;font-weight:600">'+(chg>=0?"+":"")+chg.toFixed(2)+'%</span></div>'+
 '<svg class="chart" viewBox="0 0 '+W+' '+TH+'" role="img" aria-label="'+esc(s.coin)+' price chart">'+g+body+ov+pn+'</svg>'+(legend?'<div class="legend">'+legend+'</div>':'')+'<div class="src">'+esc(s.source||"")+', '+n+' candles</div></div></div>'}
function bind(){document.querySelectorAll("[data-href]").forEach(a=>a.onclick=e=>{e.preventDefault();openLink(a.dataset.href)});document.querySelectorAll("[data-act]").forEach(b=>b.onclick=()=>act(b.dataset.act,b))}
async function act(a,b,quiet){
 if(a==="copy"){const v=(b&&b.dataset.copy)||state.address;try{await navigator.clipboard.writeText(v);b.textContent="Copied"}catch{b.textContent="Select it above"}return}
 if(a==="tab-solana"||a==="tab-any"){tab=a==="tab-any"?"any":"solana";render();return}
 if(a==="deposit"){try{onResult(await request("tools/call",{name:"deposit",arguments:{}}))}catch(e){}return}
 if(a==="wallet"){try{onResult(await request("tools/call",{name:"wallet",arguments:{}}))}catch(e){}return}
 if(a==="chart"){b.disabled=true;b.textContent="Drawing";try{onResult(await request("tools/call",{name:"chart",arguments:{coin:b.dataset.sym,interval:"1h",bars:96,indicators:["ema:20","rsi:14"]}}))}catch(e){b.disabled=false;b.textContent="Chart"}return}
 if(a==="positions"){try{onResult(await request("tools/call",{name:"positions",arguments:{symbol:b.dataset.sym}}))}catch(e){}return}
 if(a==="close"){b.disabled=true;b.textContent="Preparing";try{onResult(await request("tools/call",{name:"prepare_close_position",arguments:{symbol:b.dataset.sym}}))}catch(e){b.disabled=false;b.textContent="Close position"}return}
 const it=state.intent;if(!it)return;
 if(a==="recheck"){if(b&&!quiet){b.disabled=true;b.textContent="Checking"}try{const r=await request("tools/call",{name:"recheck_intent",arguments:{intent_id:it.id}});const n=r&&r.structuredContent&&r.structuredContent.intent;if(n&&(n.status!=="needs_funding"||!quiet))onResult(r)}catch(e){if(!quiet)fail(e)}return}
 if(a==="cancel"){b.disabled=true;try{onResult(await request("tools/call",{name:"cancel_intent",arguments:{intent_id:it.id}}))}catch(e){fail(e)}return}
 if(a==="confirm"){it.status="signed";render();
  try{const r=await request("tools/call",{name:"confirm_intent",arguments:{intent_id:it.id,confirm_token:meta.confirmToken||""}});onResult(r);
   const d=r&&r.structuredContent&&r.structuredContent.intent;if(d)request("ui/update-model-context",{content:[{type:"text",text:"Warhol intent "+d.id+" is now "+d.status+(d.signature?" (tx "+d.signature+")":"")+"."}]}).catch(()=>{})}
  catch(e){fail(e)}}}
function fail(e){if(state&&state.intent){state.intent.status="failed";state.intent.error=e.message}render()}
new ResizeObserver(size).observe(document.body);
request("ui/initialize",{appInfo:{name:"Warhol",version:"0.2.0"},appCapabilities:{},protocolVersion:"2026-01-26"}).then(r=>{theme(r&&r.hostContext);notify("ui/notifications/initialized",{});size()}).catch(()=>{});
</script></body></html>`;
}

const MARK = `<svg version="1.1" xmlns="http://www.w3.org/2000/svg" class="mark" aria-hidden="true" viewBox="0 0 2048 2048"> <path transform="translate(0,0)" fill="rgb(195,155,58)" d="M 484.207 1578.28 C 475.101 1570.86 458.311 1561.79 447.21 1553.51 C 425.9 1538.04 407.023 1520.05 387.453 1502.45 C 381.122 1496.76 349.518 1477.17 349.56 1468.98 C 349.647 1451.79 361.545 1432.04 365.38 1414.61 C 367.479 1405.06 368.962 1390.92 371.963 1382.23 C 373.416 1377.96 375.699 1374.02 378.681 1370.63 C 383.681 1365.03 398.478 1356.39 405.38 1357.82 C 429.629 1362.85 448.162 1354.14 472.523 1349.39 C 509.795 1342.15 547.797 1339.37 585.726 1341.13 C 615.766 1342.52 664.256 1350.43 693.077 1347.89 C 846.132 1334.4 1007.56 1246.16 1109.89 1133.51 C 1134.44 1105.26 1158.49 1076.26 1178.78 1044.6 C 1255.31 925.206 1295.1 773.268 1289.28 631.84 C 1286.47 563.583 1262.85 485.964 1214.11 438.233 C 1210.17 434.377 1203.57 428.844 1198.57 426.105 C 1185.73 421.309 1168.97 417.473 1169.25 399.935 C 1170.92 380.034 1186.62 364.02 1199.78 349.37 C 1219.96 326.911 1272.12 285.782 1302.26 312.687 C 1317.86 326.613 1306.83 357.822 1306.37 377.956 L 1306.36 378.923 C 1328.12 355.965 1354.69 331.51 1387.94 329.911 C 1407.1 328.991 1424.26 344.509 1423.02 364.218 C 1422.12 378.593 1416.39 397.469 1418.66 412.117 C 1426.69 432.208 1437.79 451.17 1446.64 470.987 C 1461.92 504.889 1473.83 539.95 1488.86 573.959 C 1496.29 590.765 1502.63 597.695 1519.89 604.224 C 1538.52 611.273 1559.14 625.489 1573.78 639.239 C 1654.95 715.492 1698.75 838.825 1699.05 948.921 C 1698.67 984.829 1692.73 1024.42 1685.65 1059.31 C 1652.48 1219.23 1572.6 1365.72 1456.13 1480.22 C 1212.9 1718.57 822.13 1820.7 525.22 1611.72 C 511.263 1601.9 496.507 1590.11 484.207 1578.28 z"/> <path transform="translate(0,0)" fill="rgb(197,107,79)" d="M 1306.36 378.923 C 1328.12 355.965 1354.69 331.51 1387.94 329.911 C 1407.1 328.991 1424.26 344.509 1423.02 364.218 C 1422.12 378.593 1416.39 397.469 1418.66 412.117 C 1426.69 432.208 1437.79 451.17 1446.64 470.987 C 1461.92 504.889 1473.83 539.95 1488.86 573.959 C 1496.29 590.765 1502.63 597.695 1519.89 604.224 C 1538.52 611.273 1559.14 625.489 1573.78 639.239 C 1654.95 715.492 1698.75 838.825 1699.05 948.921 C 1698.67 984.829 1692.73 1024.42 1685.65 1059.31 C 1652.48 1219.23 1572.6 1365.72 1456.13 1480.22 C 1212.9 1718.57 822.13 1820.7 525.22 1611.72 C 511.263 1601.9 496.507 1590.11 484.207 1578.28 C 487.807 1577.04 498.779 1584.48 503.535 1586.73 C 531.027 1599.77 559.933 1611.55 588.992 1620.42 C 668.402 1644.15 751.63 1652.41 834.157 1644.76 C 1048.44 1625.48 1250.09 1509.78 1386.88 1345.56 C 1434.38 1288.06 1474.31 1224.71 1505.7 1157.06 C 1546.06 1070.14 1580.13 945.672 1571.99 850.109 C 1560.89 745.171 1513.76 628.506 1415.47 577.311 C 1367.88 552.526 1346.82 451.742 1319.49 406.947 C 1316.79 402.535 1305.79 382.669 1306.36 378.923 z"/> <path transform="translate(0,0)" fill="rgb(239,234,224)" d="M 1329.85 705.565 C 1330.05 700.429 1328.92 699.66 1331.63 695.498 C 1361.24 859.19 1318.85 1021.38 1224.82 1157.08 C 1123.7 1305.45 967.408 1407.18 790.801 1439.57 C 704.176 1454.56 615.394 1451.55 529.98 1430.74 C 510.324 1426 492.667 1419.17 473.712 1414.04 L 473.183 1411.56 C 479.817 1413.91 494.314 1415.73 501.851 1416.76 C 748.783 1450.67 1015.33 1358.05 1177.16 1165.94 C 1281.95 1041.53 1344.18 869.392 1329.85 705.565 z"/> <path transform="translate(0,0)" fill="rgb(237,205,154)" d="M 1329.85 705.565 C 1328.75 700.419 1328.58 694.827 1327.97 689.497 L 1327.27 683.469 C 1327.08 681.756 1324.82 672.061 1326.01 671.482 C 1327.1 672.221 1331.88 692.996 1331.63 695.498 C 1328.92 699.66 1330.05 700.429 1329.85 705.565 z"/> <path transform="translate(0,0)" fill="rgb(237,205,154)" d="M 473.712 1414.04 C 471.732 1413.55 464.93 1412.31 463.85 1410.66 L 463.934 1410.43 C 464.72 1410.37 465.507 1410.31 466.293 1410.26 L 465.56 1410.18 C 467.954 1410.37 470.854 1411.02 473.183 1411.56 L 473.712 1414.04 z"/> </svg>`;

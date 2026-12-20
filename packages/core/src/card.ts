/**
 * The in-chat card (MCP Apps, ui://warhol/card.html), in the design of Ryan's demo:
 * a white card, a "Warhol <action>" header with a status on the right, grey pay/get
 * tiles, plain label/value rows, an outlined Cancel and a black Confirm.
 * It speaks the MCP Apps postMessage protocol directly, so it carries no library.
 * The Confirm button calls the app-only `confirm_intent` tool with a one-time token that
 * only the card receives (in the result's _meta, which the model does not see).
 */
import { createHash } from "node:crypto";
import { CARD_I18N_JSON } from "./card-i18n";
/** Hosts cache the card by address, so the address carries a hash of the card's code: any change is picked up at once. */
export const CARD_VERSION = (() => createHash("sha256").update(String(cardHtmlSource())).digest("hex").slice(0, 10))();
function cardHtmlSource() { return cardHtml; }
export const CARD_URI = `ui://warhol/card-${CARD_VERSION}.html`;

export function cardHtml(publicUrl: string): string {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500&display=swap" rel="stylesheet" media="print" onload="this.media='all'">
<style>
:root{--bg:#fff;--soft:#f3f3f1;--ink:#111113;--ink2:#3a3a3c;--mute:#6b6b6e;--faint:#9a9a9d;--rule:#e7e7e4;--up:#0f8a4f;--down:#c8372d;--yel:#a37b00;--yelbg:#fff4cc;--redbg:#fde4e1;--grnbg:#ddf3e6;--key:#111113;--keyink:#fff}
:root[data-theme=dark]{--bg:#1f1f22;--soft:#2a2a2e;--ink:#f2f2f0;--ink2:#d4d4d1;--mute:#a3a3a0;--faint:#77777a;--rule:#333337;--up:#3ccf86;--down:#ff7a6e;--yel:#ffd24d;--yelbg:#3a3215;--redbg:#3d2220;--grnbg:#1b3327;--key:#f2f2f0;--keyink:#111113}
*{box-sizing:border-box;margin:0}
html,body{overflow:hidden;scrollbar-width:none;background:var(--bg);color:var(--ink);font:14px/1.45 Inter,system-ui,sans-serif;-webkit-font-smoothing:antialiased}
.card{background:var(--bg);border:0;border-radius:0;overflow:hidden}
.hd{display:flex;align-items:center;gap:8px;padding:12px 16px;border-bottom:1px solid var(--rule);font-size:13.5px}
.hd .mark{width:16px;height:16px;flex:none;display:block}
.hd b{font-weight:600}
.addr{word-break:break-all;font-size:12px;line-height:1.45;display:block;background:none!important;padding:0!important;text-align:right}
.imgpick{display:flex;align-items:center;gap:10px;margin:0 0 12px;padding:10px 12px;border-radius:10px;background:var(--soft)}.imgpick span{flex:1;min-width:0;font-size:12.5px;color:var(--mute)}.imgpick button{height:34px;padding:0 12px;flex:none}
.save{margin:12px 0 0;padding:10px 12px;border-radius:10px;background:var(--soft)}.save span{display:block;font-size:12px;color:var(--mute);margin-bottom:6px}.save div{display:flex;gap:8px}.save input{flex:1;min-width:0;height:36px;padding:0 10px;border-radius:8px;border:1px solid var(--rule);background:var(--bg);color:var(--ink);font:inherit;font-size:13.5px}.save button{height:36px;padding:0 14px;flex:none}
.tobox{margin:12px 0 2px;padding:10px 12px;border-radius:10px;background:var(--soft)}
.tobox span{display:block;font-size:11.5px;color:var(--mute);margin-bottom:3px}
.tobox code{display:block;word-break:break-all;font:500 13.5px/1.4 ui-monospace,SFMono-Regular,Menlo,monospace;color:var(--ink)}
.tobox .autoh{display:block;font-size:14px;font-weight:600}.tobox .autos{color:var(--mute)!important}
.tobox small{display:block;margin-top:6px;font-size:11.5px;color:var(--yel)}
.beta{font-size:9.5px;font-weight:650;letter-spacing:.08em;text-transform:uppercase;padding:2px 6px;border-radius:999px;background:var(--yelbg);color:var(--yel)}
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
.rw b:has(.addr){white-space:normal;word-break:break-all;max-width:75%}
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
.pcard{display:flex;align-items:center;gap:12px}.pcard img{width:44px;height:44px;border-radius:12px;object-fit:cover}.pcard .pcl{width:44px;height:44px;border-radius:12px;flex:none;display:grid;place-items:center;font-weight:700;font-size:18px;background:rgba(127,127,127,.15)}.pc-t{flex:1;display:flex;flex-direction:column}.pc-t small{color:var(--mute);font-size:12px}.pc-line{margin:12px 0 4px;font-size:13.5px;line-height:1.5}.pc-try{display:flex;flex-wrap:wrap;gap:6px}.pc-try span{padding:5px 10px;border-radius:999px;background:var(--soft);font-size:12.5px}.pli{width:28px;height:28px;border-radius:8px;object-fit:cover;flex:none}span.pli{display:grid;place-items:center;font-weight:700;font-size:13px;background:rgba(127,127,127,.15)}.ptbig{display:flex;flex-direction:column;align-items:center;margin:4px 0 12px}.ptbig b{font-size:36px;font-weight:700;letter-spacing:-.03em}.ptbig small{color:var(--mute)}.rk{width:20px;text-align:center;color:var(--mute);font-weight:600}
.chainrow{display:flex;flex-wrap:wrap;gap:6px;margin-top:10px}.pickc{display:grid;gap:8px;margin-top:12px}.pickc button{all:unset;cursor:pointer;display:block;padding:10px 12px;border:1px solid var(--rule);border-radius:12px}.pickc button:hover{background:var(--soft)}.pickc .chainrow{margin-top:0}.pickc small{display:block;margin-top:6px;font-size:12px;color:var(--mute)}.netv{display:inline-flex;align-items:center;gap:6px;flex-wrap:wrap;justify-content:flex-end}.netv img{width:16px;height:16px;border-radius:50%;flex:none}.cchip{display:inline-flex;align-items:center;gap:5px;padding:3px 8px 3px 4px;border-radius:999px;background:var(--soft);font-size:12px}.cchip img{width:16px;height:16px;border-radius:50%}
.qr{width:104px;height:104px;flex:none;background:#fff;border-radius:10px;padding:8px;border:1px solid var(--rule)}.qr svg{width:100%;height:100%}
.addr{flex:1;min-width:0;font-family:'JetBrains Mono',monospace;font-size:12px;word-break:break-all;background:var(--soft);border-radius:10px;padding:10px 12px}
.toks .rw{align-items:center}
.toks img{width:18px;height:18px;border-radius:5px;vertical-align:-4px;margin-right:6px}
.chart{display:block;width:100%;height:auto;margin-top:8px}
.legend{display:flex;flex-wrap:wrap;gap:6px 14px;font-size:12px;color:var(--mute);margin-top:6px}
.legend i{display:inline-block;width:10px;height:2px;border-radius:2px;vertical-align:3px;margin-right:5px}
.gp{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.gp .sd{background:var(--soft);border-radius:12px;padding:12px 13px;min-width:0}
.gp .sh{display:flex;align-items:center;gap:7px;font-size:12.5px;color:var(--mute)}.gp .sh img{width:16px;height:16px;border-radius:50%}
.gp .pp{font:650 28px/1.1 Inter,sans-serif;letter-spacing:-.02em;margin-top:6px}.gp .pp small{font:500 12.5px Inter,sans-serif;color:var(--mute);margin-left:5px;letter-spacing:0}
.gp .sl{font-size:12.5px;color:var(--mute);margin-top:4px;line-height:1.4}
.gb{position:relative;height:8px;border-radius:99px;background:var(--soft);margin:18px 2px 8px}
.gb .fill{position:absolute;top:0;bottom:0;border-radius:99px;background:var(--yelbg);border:1px solid var(--yel)}
.gb .mk{position:absolute;top:-5px;width:3px;height:18px;border-radius:2px;background:var(--ink)}.gb .mk.ph{background:var(--up)}
.gl{display:flex;justify-content:space-between;font-size:11.5px;color:var(--faint)}
.gv{font-size:14px;line-height:1.45;margin-top:12px;color:var(--ink2)}.gv b{color:var(--ink)}
.legs{display:grid;gap:8px;margin:12px 0 6px}.leg{display:flex;gap:10px;align-items:center;background:var(--soft);border-radius:12px;padding:10px 12px}
.leg img{width:22px;height:22px;border-radius:50%;flex:none}.leg div{min-width:0;flex:1}.leg b{display:block;font-size:14px}.leg small{display:block;color:var(--mute);font-size:12.5px}.leg .la{font-weight:600;font-size:14px;flex:none}
.stackgap{height:12px;background:var(--soft)}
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
.pmr{cursor:pointer}.pmr.on{background:var(--soft)}.pmr:focus-visible{outline:2px solid var(--ink);outline-offset:-2px}
.pmx{padding:6px 8px 12px;display:flex;flex-direction:column;gap:8px}.pma{display:flex;gap:6px}.pmb{display:flex;gap:8px}
.pmx button.pmamt{height:30px;padding:0 12px;font-size:13px;border-radius:8px;flex:none}.pmx button.pmamt.on{background:var(--key);color:var(--keyink);border-color:var(--key)}
.pmx .pmb button{flex:1;height:38px;font-size:14px}.pmx button.pmyes{background:var(--grnbg);color:var(--up);border-color:transparent}.pmx button.pmno{background:var(--redbg);color:var(--down);border-color:transparent}
.pmx button:disabled{opacity:.45;cursor:default}.pmh{font-size:11.5px;color:var(--faint)}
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
/* card B: one soft sheet, coin + app logo, details, hold to confirm */
.sheet{margin:1px 1px 12px;border-radius:20px;background:var(--bg);border:1px solid var(--rule);box-shadow:0 10px 26px -20px rgba(0,0,0,.5);padding:16px 16px 12px}
.sth{display:flex;justify-content:flex-end;margin:-4px -4px 8px}.sth .pill{margin-left:0}
.top{display:flex;align-items:center;gap:12px;min-width:0}
.av{position:relative;width:42px;height:42px;flex:none}
.av .coin{width:42px;height:42px;border-radius:50%;object-fit:cover;background:var(--soft);display:grid;place-items:center;font-weight:700;font-size:15px;color:var(--ink2)}
.av .coin.yes{background:var(--grnbg);color:var(--up);font-size:12px;letter-spacing:.02em}.av .coin.no{background:var(--redbg);color:var(--down);font-size:12px;letter-spacing:.02em}
.av .app{position:absolute;right:-4px;bottom:-4px;width:20px;height:20px;border-radius:6px;object-fit:cover;border:2px solid var(--bg);background:var(--bg)}
.pair{position:relative;width:48px;height:42px;flex:none}.pair .c{position:absolute;width:30px;height:30px;border-radius:50%;border:2px solid var(--bg);object-fit:cover;background:var(--soft);display:grid;place-items:center;font-size:11px;font-weight:700;color:var(--ink2)}
.pair .c1{left:0;top:0}.pair .c2{right:0;bottom:0}
.tt{min-width:0;flex:1}.t1{font-weight:600;font-size:15px;letter-spacing:-.005em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.t2{color:var(--mute);font-size:12.5px;display:flex;align-items:center;gap:5px;margin-top:1px;min-width:0}.t2 span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.t2 img{width:13px;height:13px;border-radius:3px;flex:none}
.amt{text-align:right;flex:none}.amt b{display:block;font-size:20px;font-weight:650;letter-spacing:-.02em;font-variant-numeric:tabular-nums;white-space:nowrap}.amt small{color:var(--mute);font-size:12px;white-space:nowrap}
.kv{display:grid;grid-template-columns:auto 1fr;gap:7px 14px;margin:14px 0 2px;font-size:13px;font-variant-numeric:tabular-nums}.kv dt{color:var(--mute);white-space:nowrap}.kv dd{margin:0;text-align:right;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.kv dd.ok{color:var(--up)}.kv dd.bad{color:var(--down)}
.hold{position:relative;display:flex;align-items:center;justify-content:center;gap:10px;width:100%;margin-top:14px;height:46px;border-radius:23px;background:var(--key);color:var(--keyink);border:0;font-weight:600;font-size:14px;user-select:none;-webkit-user-select:none;touch-action:none;-webkit-touch-callout:none}
.hold svg{width:22px;height:22px;flex:none}.hold:active{transform:scale(.985)}
.hint{display:flex;justify-content:space-between;align-items:center;gap:10px;font-size:12px;color:var(--mute);margin-top:8px;padding:0 4px}
.hint button{height:auto;padding:2px 0;border:0;background:none;color:var(--mute);font:500 12px Inter,sans-serif;text-decoration:underline;text-underline-offset:2px}
.via{display:flex;justify-content:space-between;align-items:center;margin-top:12px;padding-top:10px;border-top:1px solid var(--rule);font-size:11.5px;color:var(--mute)}
.via span{display:flex;align-items:center;gap:5px}.via .vr{gap:12px}.via img{width:12px;height:12px;border-radius:3px}.via .mark{width:12px;height:12px}
.sheet .hero{margin:14px 0 0}.sheet .steps{margin:14px 0 0}.sheet .btns{margin-top:12px}
@media (prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important}}
</style></head><body>
<div id="root"><div class="card"><div class="hd">${MARK}<b>Warhol</b><span class="beta">Beta</span><span class="act">Loading</span></div></div></div>
<script type="application/json" id="i18n">${CARD_I18N_JSON}</script>
<script>
const PUBLIC_URL=${JSON.stringify(publicUrl)};
let nextId=1;const pending=new Map();let state=null,meta={},timer=null,tab="solana",pmSel=null,pmAmt=1;
function send(m){window.parent.postMessage(m,"*")}
function request(method,params){const id=nextId++;send({jsonrpc:"2.0",id,method,params});return new Promise((res,rej)=>{pending.set(id,{res,rej});setTimeout(()=>{if(pending.has(id)){pending.delete(id);rej(new Error("No answer from the app"))}},120000)})}
function notify(method,params){send({jsonrpc:"2.0",method,params})}
document.addEventListener("error",e=>{const t=e.target;if(!t||t.tagName!=="IMG"||t.dataset.f)return;t.dataset.f="1";if(t.classList.contains("app")){t.style.display="none";return}const row=t.closest(".li"),bt=row&&row.querySelector("b");const l=(t.getAttribute("data-l")||(bt?bt.textContent:"")||"?").replace(/^[$]/,"").trim().slice(0,1).toUpperCase();const sp=document.createElement("span");sp.className=t.className;sp.textContent=l;t.replaceWith(sp)},true);
window.addEventListener("message",e=>{const m=e.data;if(!m||m.jsonrpc!=="2.0")return;
 if(m.id!=null&&pending.has(m.id)){const p=pending.get(m.id);pending.delete(m.id);m.error?p.rej(new Error(m.error.message||"Error")):p.res(m.result);return}
 if(m.method==="ui/notifications/tool-result")onResult(m.params);
 if(m.method==="ui/notifications/host-context-changed")theme(m.params);
 if(m.id!=null&&m.method)send({jsonrpc:"2.0",id:m.id,result:{}});
});
function theme(ctx){const t=ctx&&ctx.theme;if(t)document.documentElement.dataset.theme=t==="dark"?"dark":"light";if(ctx&&ctx.locale)setLang(ctx.locale)}
// The card in the host's language (zh, es, fr, ja, ko): a text node is swapped only when it is exactly a known label or fits a pattern, so numbers, names and server details stay as written.
const I18N=JSON.parse(document.getElementById("i18n").textContent||"{}"),LANGS=["zh","es","fr","ja","ko"],TAGS=["zh-CN","es","fr","ja","ko"];
const BS=String.fromCharCode(92),PATS=(I18N.p||[]).map(([k,v])=>{const names=[];let src="^";for(const part of k.split(/({x}|{y})/)){if(part==="{x}"||part==="{y}"){names.push(part);src+="(.+?)"}else src+=part.split("").map(c=>".*+?^$()|[]{}/".includes(c)?BS+c:c).join("")}return [new RegExp(src+"$"),names,v]});
let LI=-1;
function setLang(l){l=String(l||"").toLowerCase();const k=LANGS.findIndex(p=>l===p||l.startsWith(p+"-")||l.startsWith(p+"_"));if(k===LI)return;LI=k;document.documentElement.lang=k<0?"en":TAGS[k];if(k>=0)trIn(document.body)}
function trS(s){if(LI<0||!s)return null;const t=s.trim();if(!t||t.length>120)return null;const w=I18N.w&&I18N.w[t];if(w)return w[LI]?s.replace(t,w[LI]):null;for(const [re,names,o] of PATS){const m=o[LI]&&t.match(re);if(m&&m.slice(1).every(v=>v.split(" ").length<=2&&!v.includes(", "))){let out=o[LI];names.forEach((nm,k)=>{out=out.replace(nm,m[k+1])});return s.replace(t,out)}}if(t.includes(" · ")){const parts=t.split(" · "),tp=parts.map(x=>{const r=trS(x);return r==null?x:r});if(tp.some((x,k)=>x!==parts[k])&&tp.every((x,k)=>x!==parts[k]||!/(^|[^A-Za-z])[a-z]{3,}/.test(x)))return s.replace(t,tp.join(" · "))}return null}
function trN(n){const p=n.parentNode;if(!p||p.nodeName==="SCRIPT"||p.nodeName==="STYLE"||p.closest&&p.closest("[data-no-tr]"))return;const r=trS(n.nodeValue);if(r!=null&&r!==n.nodeValue)n.nodeValue=r}
function trA(el){for(const a of ["placeholder","aria-label","title"]){const v=el.getAttribute&&el.getAttribute(a);if(v){const r=trS(v);if(r!=null&&r!==v)el.setAttribute(a,r)}}}
function trIn(root){if(LI<0||!root)return;if(root.nodeType===3)return trN(root);if(root.nodeType!==1)return;trA(root);const w=document.createTreeWalker(root,4);let n;while((n=w.nextNode()))trN(n);root.querySelectorAll("[placeholder],[aria-label],[title]").forEach(trA)}
new MutationObserver(ms=>{if(LI<0)return;for(const m of ms){if(m.type==="characterData")trN(m.target);else if(m.type==="attributes")trA(m.target);else m.addedNodes.forEach(trIn)}}).observe(document.documentElement,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:["placeholder","aria-label","title"]});
setLang(navigator.language||"");
function onResult(r){if(!r)return;if(r.structuredContent&&r.structuredContent.view==="deposit"&&r.structuredContent.defaultTab)tab=r.structuredContent.defaultTab;const keep=state&&state.parentGap,keepL=state&&state.parentList;state=r.structuredContent||state;if(keep&&state&&state.view==="intent"&&!state.parentGap)state.parentGap=keep;if(keepL&&state&&state.view==="intent"&&!state.parentList)state.parentList=keepL;meta=Object.assign({},meta,(r._meta&&r._meta.warhol)||{});render()}
function size(){const r=document.getElementById("root");const h=Math.ceil(Math.max(r?r.getBoundingClientRect().bottom:0,document.body.scrollHeight));notify("ui/notifications/size-changed",{width:document.documentElement.clientWidth,height:h})}
function openLink(url){request("ui/open-link",{url}).catch(()=>window.open(url,"_blank"))}
const esc=s=>String(s==null?"":s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const usd=n=>{if(n==null||isNaN(n))return "n/a";const a=Math.abs(n);const v=a>=1000?a.toLocaleString("en-US",{maximumFractionDigits:2}):a>=1?a.toFixed(2):a===0?"0.00":a.toPrecision(3);return (n<0?"-$":"$")+v};
const num=(n,d=4)=>{if(n==null)return "n/a";const v=Number(n);if(Math.abs(v)>0&&Math.abs(v)<0.0001)return v.toPrecision(3);return v.toLocaleString("en-US",{maximumFractionDigits:Math.abs(v)>=1000?2:d})};
const short=a=>a&&a.length>12?a.slice(0,6)+"..."+a.slice(-4):a;
function head(act,right){return '<div class="hd">${MARK}<b>Warhol</b><span class="beta">Beta</span><span class="act">'+esc(act)+'</span>'+(right||"")+'</div>'}
// a 15-minute market needs the time, a year-end one only the date
const closes=t=>{const d=new Date(t);return d-Date.now()<2*864e5?d.toLocaleString([],{month:"short",day:"numeric",hour:"numeric",minute:"2-digit"}):d.toLocaleDateString([],{month:"short",day:"numeric",year:"numeric"})};
const pill=(t,c)=>'<span class="pill '+c+'">'+esc(t)+'</span>';
function rows(list,lines){return '<div class="rows'+(lines?" lines":"")+'">'+list.filter(Boolean).map(([k,v,cls])=>'<div class="rw"><span>'+esc(k)+'</span><b class="'+(cls||"")+'">'+v+'</b></div>').join("")+'</div>'}
function tiles(a,b){return '<div class="tiles"><div class="tile"><span>'+a[0]+'</span><b>'+a[1]+'</b><small>'+(a[2]||"&nbsp;")+'</small></div><span class="arrow">&rarr;</span><div class="tile"><span>'+b[0]+'</span><b>'+b[1]+'</b><small>'+(b[2]||"&nbsp;")+'</small></div></div>'}
function render(){clearInterval(timer);const s=state;const root=document.getElementById("root");if(!s)return;
 root.innerHTML=s.view==="intent"?(s.parentGap?gap(s.parentGap,true)+'<div class="stackgap"></div>':s.parentList?predict(s.parentList)+'<div class="stackgap"></div>':'')+intent(s.intent):s.view==="wallet"?wallet(s):s.view==="deposit"?deposit(s):s.view==="chart"?chart(s):s.view==="positions"?positions(s):s.view==="token"?token(s):s.view==="trending"?trending(s):s.view==="memes"?memes(s):s.view==="predict"?predict(s):s.view==="gap"?gap(s):s.view==="prices"?pricesView(s):s.view==="markets"?markets(s):s.view==="rates"?rates(s):s.view==="limits"?limits(s):s.view==="partner"?partner(s):s.view==="list"?listView(s):s.view==="partners"?partners(s):s.view==="points"?pointsView(s):'<div class="card">'+head("")+'</div>';
 bind();bindHold();size();
 const it=s.view==="intent"&&s.intent;
 if(it&&it.status==="needs_confirmation")timer=setInterval(()=>{const left=Math.max(0,Math.round((new Date(it.expiresAt)-Date.now())/1000));const el=document.getElementById("left");if(el)el.textContent="Checked against your limits, valid "+left+" s";if(!left){it.status="expired";render()}},1000);
 if(it&&it.status==="needs_funding"){let n=0;timer=setInterval(()=>{if(++n>40){clearInterval(timer);return}act("recheck",null,true)},15000)}
}
const pnl=n=>{if(n==null)return "n/a";const a=Math.abs(n);if(a<0.00005)return "$0.00";return (n>=0?"+$":"-$")+(a>=1?a.toFixed(2):a>=0.01?a.toFixed(3):a.toFixed(4))};
function betsBlock(s){const bs=s.bets||[],fs=s.ft||[];if(!bs.length&&!fs.length)return "";
 return (fs.length?'<div class="bd tight"><div class="lab sec">Predictions on 42</div><div class="lst">'+fs.map(f=>'<div class="li'+(f.claimable?' tap" data-act="ftclaim" data-id="'+esc(f.marketId)+'" title="Claim this win':'')+'"><span class="nm"><b>'+esc(f.outcome)+" · "+esc(f.title)+'</b><small>'+num(f.shares,2)+' tokens, cost '+usd(f.costUsd)+(f.claimable?", won, tap to claim":f.result==="won"?", won, claimed":f.result==="lost"?", lost":f.result==="pending"?", result pending":"")+'</small></span><span class="vr"><b>'+usd(f.valueUsd)+'</b><small class="'+((f.pnlUsd||0)>=0?"ok":"bad")+'">'+pnl(f.pnlUsd)+'</small></span></div>').join("")+'</div><div class="note">42 API, '+esc(String(fs[0].asOf||"").slice(11,16))+' UTC</div></div>':"")+(!bs.length?"":'<div class="bd tight"><div class="lab sec">Predictions on World</div><div class="lst">'+bs.map(b=>'<div class="li"><span class="nm"><b>'+esc(String(b.side).toUpperCase())+" · "+esc(b.title||b.marketId)+'</b><small>'+num(b.contracts,2)+' contracts'+(b.eventTitle?", "+esc(b.eventTitle):"")+'</small></span><span class="vr"><b>'+(b.valueUsd!=null?usd(b.valueUsd):"")+'</b><small class="'+((b.pnlUsd||0)>=0?"ok":"bad")+'">'+(b.pnlUsd!=null?pnl(b.pnlUsd):"")+'</small></span></div>').join("")+'</div></div>')}
function positions(s){const list=s.positions||[];const VN=[...new Set(list.map(p=>p.venue||"Phoenix"))].join(", ")||"Phoenix";
 if(!list.length&&((s.bets||[]).length||(s.ft||[]).length))return '<div class="card">'+head("Positions",'<span class="r">'+((s.bets||[]).length&&(s.ft||[]).length?"World, 42":(s.ft||[]).length?"42":"World")+'</span>')+betsBlock(s)+'</div>';
 if(!list.length)return '<div class="card">'+head("Positions",'<span class="r">Phoenix</span>')+'<div class="bd"><div class="lab">'+(s.focus?"No open "+esc(s.focus)+" position":"No open positions")+'</div><div class="note">Ask to open one, for example "long SOL with $10 at 3x".</div></div></div>';
 return '<div class="card">'+head(list.length===1?"Position":"Positions",'<span class="r">'+esc(VN)+'</span>')+list.map(p=>{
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
  '<div class="btns"><button class="ghost" data-href="'+PUBLIC_URL+'/app/wallet">Open Warhol</button><button class="key" data-act="close" data-sym="'+esc(p.symbol)+'"'+(p.venue?' data-venue="'+esc(p.venue.toLowerCase())+'" data-side="'+esc(p.side)+'"':'')+'>Close position</button></div></div>'}).join("")+betsBlock(s)+
  '<div class="src">'+esc(s.source||"Phoenix")+', '+new Date(s.asOf||Date.now()).toLocaleTimeString([], {hour:"2-digit",minute:"2-digit"})+'</div></div>'}
const cmp=n=>{if(n==null||isNaN(n))return "n/a";n=Number(n);const a=Math.abs(n);return "$"+(a>=1e12?(a/1e12).toFixed(2)+"T":a>=1e9?(a/1e9).toFixed(2)+"B":a>=1e6?(a/1e6).toFixed(1)+"M":a>=1e3?(a/1e3).toFixed(1)+"K":a.toFixed(2))};
const chg=n=>n==null||isNaN(n)?'<span class="mute">n/a</span>':'<span class="'+(n>=0?"ok":"bad")+'">'+(n>=0?"+":"")+Number(n).toFixed(2)+'%</span>';
const px=n=>{if(n==null||isNaN(n))return "n/a";n=Number(n);return n>=1?usd(n):n>0?"$"+n.toPrecision(4):"$0"};
const ico=(src,sym)=>src?'<img class="ti" src="'+esc(im(src))+'" alt="">':'<span class="ti tl">'+esc(String(sym||"?").slice(0,2))+'</span>';
const LOCAL={ETH:"/tokens/eth.png",WETH:"/tokens/eth.png",BNB:"/tokens/bnb.png",WBNB:"/tokens/bnb.png",USD1:"/tokens/usd1.png",FDUSD:"/tokens/fdusd.png",USDG:"/tokens/usdg.png",USDC:"/tokens/usdc.png",USDT:"/tokens/usdt.png",SOL:"/protocols/solana.png",JITOSOL:"/protocols/jito.png",MSOL:"/protocols/marinade.png",BSOL:"/protocols/blazestake.png",INF:"/protocols/sanctum.png"};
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
 ((s.headlines||[]).length?'<div class="lab" style="margin-top:12px">In the news</div><div class="lst">'+s.headlines.map(h=>'<div class="li" data-href="'+esc(h.url)+'" style="cursor:pointer;padding:6px 0"><span class="nm"><b>'+esc(h.title)+'</b><small>'+esc(h.source)+', '+esc(h.ago)+'</small></span></div>').join("")+'</div>':'')+
 '<div class="btns"><button class="ghost" data-href="'+esc(s.url||"https://www.coingecko.com")+'">CoinGecko</button><button class="key" data-act="chart" data-sym="'+esc(s.symbol)+'">Chart</button></div></div>'+srcLine(s)+'</div>'}
function trending(s){const coins=(s.coins||[]).slice(0,8),pools=(s.pools||[]).slice(0,5);
 return '<div class="card">'+head("Trending",'<span class="r">CoinGecko</span>')+'<div class="bd tight">'+
 '<div class="lab sec">Most searched</div><div class="lst">'+coins.map((c,i)=>'<div class="li"><span class="rk">'+(i+1)+'</span>'+ico(c.image,c.symbol)+'<span class="nm"><b>'+esc(c.name)+'</b><small>'+esc(String(c.symbol||"").toUpperCase())+(c.phoenixPerp?' <em class="perp">Perp</em>':'')+'</small></span><span class="vr"><b>'+px(c.priceUsd)+'</b><small>'+chg(c.change24hPct)+'</small></span></div>').join("")+'</div>'+
 (pools.length?'<div class="lab sec">Hot pools</div><div class="lst">'+pools.map(p=>'<div class="li"><span class="nm"><b>'+esc(p.name)+'</b><small>'+esc(p.network||p.dex||"")+'</small></span><span class="vr"><b>'+(p.volume24hUsd!=null?cmp(p.volume24hUsd):"")+'</b><small>'+chg(p.change24hPct!=null?p.change24hPct:p.priceChange24hPct)+'</small></span></div>').join("")+'</div>':'')+
 '</div>'+srcLine(s)+'</div>'}
function memes(s){const c=(s.coins||[]).slice(0,10),t=s.list==="new"?"Just launched":s.list==="top"?"Top on pump.fun today":"Trending pump coins";
 const age=m=>m==null?"":m<60?m+"m old":m<1440?Math.round(m/60)+"h old":Math.round(m/1440)+"d old";
 return '<div class="card">'+head(t,'<span class="r">pump.fun</span>')+'<div class="bd tight"><div class="lst">'+c.map((x,i)=>'<div class="li"><span class="rk">'+(i+1)+'</span>'+ico(x.image,x.symbol)+'<span class="nm"><b>$'+esc(x.symbol)+'</b><small>'+esc(x.venue==="PumpSwap"?"Graduated":(x.graduationPct!=null?Math.round(x.graduationPct)+"% to graduation":"On the curve"))+(x.pairedWith&&x.pairedWith!=="SOL"?", paired with "+esc(x.pairedWith):"")+(x.ageMinutes!=null?", "+age(x.ageMinutes):"")+'</small></span><span class="vr"><b>'+(x.marketCapUsd!=null?cmp(x.marketCapUsd):px(x.priceUsd))+'</b><small>'+chg(x.change1hPct!=null?x.change1hPct:x.change24hPct)+'</small></span></div>').join("")+'</div></div>'+srcLine(s)+'</div>'}
function predict(s){const ev=(s.events||[]).slice(0,5);
 return '<div class="card">'+head("Prediction markets",'<span class="r">World</span>')+'<div class="bd tight">'+ev.map(e=>'<div class="lab sec">'+esc(e.title)+'</div><div class="lst">'+(e.markets||[]).slice(0,4).map(m=>{const on=pmSel===m.marketId;const ok=p=>p!=null&&p>=0.01&&p<=0.99;
  return '<div class="li pmr'+(on?' on':'')+'" data-act="pmsel" data-id="'+esc(m.marketId)+'" role="button" tabindex="0" aria-expanded="'+on+'"><span class="nm"><b>'+esc(m.title||"Yes or no")+'</b><small>'+(m.volumeUsd!=null?cmp(m.volumeUsd)+" volume":"")+'</small></span><span class="vr"><b>'+(m.yesPrice!=null?Math.round(m.yesPrice*100)+"%":"")+'</b><small>YES '+(m.yesPrice!=null?num(m.yesPrice*100,1)+"¢":"")+'</small></span></div>'+
  (on?'<div class="pmx"><div class="pma">'+[1,5,10,25].map(v=>'<button class="pmamt'+(pmAmt===v?' on':'')+'" data-act="pmamt" data-v="'+v+'">$'+v+'</button>').join("")+'</div><div class="pmb">'+
   '<button class="pmyes" data-act="pmbet" data-side="yes" data-id="'+esc(m.marketId)+'"'+(ok(m.yesPrice)?'':' disabled')+'>Buy YES'+(m.yesPrice!=null?' '+num(m.yesPrice*100,1)+'¢':'')+'</button>'+
   '<button class="pmno" data-act="pmbet" data-side="no" data-id="'+esc(m.marketId)+'"'+(ok(m.noPrice)?'':' disabled')+'>Buy NO'+(m.noPrice!=null?' '+num(m.noPrice*100,1)+'¢':'')+'</button></div><small class="pmh">Shows a card to check; nothing moves until you hold Confirm.</small></div>':'')}).join("")+'</div>').join("")+'</div>'+srcLine(s)+'</div>'}
function pricesView(s){const e=Object.entries(s.prices||{});
 return '<div class="card">'+head("Prices",'<span class="r">CoinGecko</span>')+'<div class="bd tight"><div class="lst">'+e.map(([k,v])=>'<div class="li">'+ico(loc(k)||v.image,k)+'<span class="nm"><b>'+esc(String(k).toUpperCase())+'</b><small>'+esc(v.name||v.coingeckoId||"")+'</small></span><span class="vr"><b>'+px(v.usd)+'</b><small>'+chg(v.change24hPct)+'</small></span></div>').join("")+'</div></div>'+srcLine(s)+'</div>'}
function gap(s,done){const w=s.world||{},p=s.phoenix||{};const pct=x=>x==null?"n/a":Math.round(x*100)+"%";
 const side=s.pick?s.pick.side:(p.pUp>=(w.pUp==null?.5:w.pUp)?"yes":"no");const yes=side==="yes";const price=yes?w.yesAsk:w.noAsk;
 const lo=Math.min(w.pUp==null?p.pUp:w.pUp,p.pUp),hi=Math.max(w.pUp==null?p.pUp:w.pUp,p.pUp);
 const mv=p.movePct||0;const left=s.window?s.window.minutesLeft:null;
 return '<div class="card">'+head("World vs Phoenix",'<span class="r">'+esc(s.coin)+' · '+esc(s.minutes)+' min</span>')+'<div class="bd">'+
 (s.instead?'<div class="note" style="margin:0 0 10px"><b>The '+(s.instead.minutes===60?"hour":s.instead.minutes+"-min window")+' is one-sided</b> (UP '+(s.instead.pUp==null?"n/a":Math.round(s.instead.pUp*100)+"%")+', closes in '+Math.max(1,Math.ceil(s.instead.minutesLeft))+' min). Showing the live '+esc(s.minutes)+'-minute window; the next '+(s.instead.minutes===60?"hour":"one")+' opens at '+new Date(s.instead.nextOpensAt).toLocaleTimeString([],{hour:"numeric",minute:"2-digit"})+'.</div>':'')+
 (s.settling?'<div class="note" style="margin:0 0 4px"><b>Settling.</b> This window closes in '+Math.max(1,Math.ceil(left))+' min and is nearly decided. The next one opens at '+new Date(s.settling.nextOpensAt).toLocaleTimeString([],{hour:"numeric",minute:"2-digit"})+'.</div>':'<div class="lab">Will '+esc(s.coin)+' close this window higher? '+(left!=null?Math.max(0,Math.round(left))+' min left':'')+'</div>')+
 '<div class="gp" style="margin-top:10px"><div class="sd"><div class="sh"><img src="'+PROTO("world")+'" alt="">World market</div><div class="pp">'+pct(w.pUp)+'<small>UP</small></div><div class="sl">YES '+(w.yesAsk!=null?num(w.yesAsk*100,1)+'¢':'n/a')+' · NO '+(w.noAsk!=null?num(w.noAsk*100,1)+'¢':'n/a')+'</div></div>'+
 '<div class="sd"><div class="sh"><img src="'+PROTO("phoenix")+'" alt="">Phoenix perps imply</div><div class="pp">'+pct(p.pUp)+'<small>UP</small></div><div class="sl">'+usd(p.markPrice)+', '+(mv>=0?"+":"")+num(mv,2)+'% since '+usd(p.openPrice)+' open</div></div></div>'+
 '<div class="gb"><span class="fill" style="left:'+(lo*100)+'%;width:'+Math.max(0.6,(hi-lo)*100)+'%"></span>'+(w.pUp!=null?'<span class="mk" style="left:calc('+(w.pUp*100)+'% - 1px)" title="World"></span>':'')+'<span class="mk ph" style="left:calc('+(p.pUp*100)+'% - 1px)" title="Phoenix"></span></div>'+
 '<div class="gl"><span>0% up</span><span>'+(s.gapPts!=null?'gap '+(s.gapPts>=0?"+":"")+num(s.gapPts,0)+' pts':'')+'</span><span>100%</span></div>'+
 '<div class="gv">'+esc(s.verdict)+'</div>'+
 rows([["Perp traders",(p.lean==="long"?"Lean long":p.lean==="short"?"Lean short":"Flat")+' <small class="mute">funding '+num(p.fundingAnnualPct,1)+'%/yr'+(p.premiumPct!=null?', '+(p.premiumPct>=0?"+":"")+num(p.premiumPct,3)+'% vs oracle':'')+'</small>'],p.openInterestUsd!=null&&["Open interest",cmp(p.openInterestUsd)]],true)+
 (!done&&!s.settling&&price!=null&&left>=2&&price>=0.03&&price<=0.97?'<div class="btns"><button class="ghost" data-act="gapbet" data-side="'+side+'">Bet '+(yes?"YES":"NO")+' $1</button><button class="key" data-act="gapboth" data-side="'+side+'">Bet + '+(yes?"long":"short")+' '+esc(s.coin)+' on Phoenix</button></div>':'')+
 '<div class="src">'+esc((s.sources||[]).join(" · "))+', '+new Date(s.asOf).toLocaleTimeString()+'</div></div></div>'}
function markets(s){const m=(s.markets||[]).slice(0,10);
 return '<div class="card">'+head("Perp markets",'<span class="r">'+(s.venue?esc(s.venue)+", BNB Chain":"Phoenix")+'</span>')+'<div class="bd tight"><div class="lst">'+m.map(x=>'<div class="li">'+ico(x.logo||loc(x.symbol),x.symbol)+'<span class="nm"><b>'+esc(x.symbol)+'</b><small>up to '+x.maxLeverage+'x'+(x.fundingAnnualPct!=null?', funding '+Number(x.fundingAnnualPct).toFixed(1)+'%/yr':'')+'</small></span><span class="vr"><b>'+px(x.markPrice)+'</b>'+(x.change24hPct!=null?'<small>'+chg(x.change24hPct)+'</small>':'')+'</span></div>').join("")+'</div>'+
 (s.count>m.length?'<div class="note">'+s.count+' markets in all. Ask for any by name.</div>':'')+'</div>'+srcLine(s)+'</div>'}
function rates(s){const r=(s.reserves||[]).filter(x=>(x.supplyApyPct||0)>=0.01).slice(0,8);const top=Math.max(1,...r.map(x=>x.supplyApyPct||0));const sup=s.supplied||[];const aa=(s.aave||[]).slice(0,8);
 return '<div class="card">'+head("Lending rates",'<span class="r">Kamino, Aave, Venus, Lista</span>')+'<div class="bd tight">'+
 (aa.length?'<div class="lab sec">EVM chains</div><div class="lst">'+aa.map(x=>'<div class="li">'+ico(loc(x.symbol),x.symbol)+'<span class="nm"><b>'+esc(x.symbol)+'</b><small>'+esc(x.venue||"Aave")+' on '+esc(x.chainName)+'</small></span><span class="vr"><b class="ok">'+num(x.supplyApyPct,2)+'%</b><small>'+(x.rewardApyPct>0.01?'+'+num(x.rewardApyPct,1)+'% LISTA':'APY')+'</small></span></div>').join("")+'</div><div class="lab sec">Kamino, Solana</div>':'')+
 (sup.length?'<div class="lab sec">You are lending</div><div class="lst">'+sup.map(x=>'<div class="li">'+ico(loc(x.symbol),x.symbol)+'<span class="nm"><b>'+num(x.amount)+' '+esc(x.symbol)+'</b></span><span class="vr"><b>'+usd(x.usd)+'</b></span></div>').join("")+'</div><div class="lab sec">Rates</div>':'')+
 '<div class="lst">'+r.map(x=>'<div class="li">'+ico(loc(x.symbol),x.symbol)+'<span class="nm"><b>'+esc(x.symbol)+'</b><small>'+cmp(x.totalSupplyUsd)+' supplied</small></span><span class="apy"><i style="width:'+Math.max(4,(x.supplyApyPct||0)/top*100)+'%"></i></span><span class="vr"><b class="ok">'+num(x.supplyApyPct,2)+'%</b><small>APY</small></span></div>').join("")+'</div></div>'+srcLine(s)+'</div>'}
function partnerCard(p){return '<div class="pcard">'+(p.logo?'<img src="'+esc(PUBLIC_URL+p.logo)+'" alt="">':'<span class="pcl">'+esc(p.name.slice(0,1).toUpperCase())+'</span>')+'<div class="pc-t"><b>'+esc(p.name)+'</b><small>'+esc(p.category)+' · '+esc(p.chains.join(", "))+'</small></div><span class="pill '+(p.status==="live"?"g":"m")+'">'+(p.status==="live"?"In Warhol":"Coming")+'</span></div>'}
function partner(s){const p=s.partner;return '<div class="card">'+head("Partner")+'<div class="bd">'+partnerCard(p)+'<p class="pc-line">'+esc(p.line)+'</p>'+
 (p.try&&p.try.length?'<div class="lab sec">Ask Claude</div><div class="pc-try">'+p.try.map(t=>'<span>'+esc(t)+'</span>').join("")+'</div>':'')+
 '<div class="btns"><button class="pri" data-href="'+esc(p.url)+'">Open '+esc(p.name)+'</button><button class="ghost" data-href="'+PUBLIC_URL+'/app">Your Warhol</button></div></div></div>'}
function partners(s){const L=s.partners||[];return '<div class="card">'+head("Apps on Warhol",'<span class="r">'+L.filter(p=>p.status==="live").length+' live</span>')+'<div class="bd tight"><div class="lst">'+
 L.map(p=>'<div class="li" data-href="'+esc(p.url)+'" style="cursor:pointer">'+coin(p.logo?PUBLIC_URL+p.logo:"",p.name,"pli")+'<span class="nm"><b>'+esc(p.name)+'</b><small>'+esc(p.category)+' · '+esc(p.chains[0])+(p.chains.length>1?" +"+(p.chains.length-1):"")+'</small></span><span class="vr"><span class="pill '+(p.status==="live"?"g":"m")+'">'+(p.status==="live"?"Live":"Soon")+'</span></span></div>').join("")+'</div></div></div>'}
function pointsView(s){const m=s.me||{},sp=m.split||{};const b=(s.board||[]).slice(0,5);return '<div class="card">'+head("Points",'<span class="r">'+(m.weekRank?"#"+m.weekRank+" this week":"")+'</span>')+'<div class="bd">'+
 '<div class="ptbig"><b>'+Math.round(m.total||0).toLocaleString("en-US")+'</b><small>'+(m.week?"+"+Math.round(m.week).toLocaleString("en-US")+" this week":"points")+'</small></div>'+
 kv([["Trading",Math.round(sp.volume||0).toLocaleString("en-US")],["AI calls",String(sp.calls||0)],["Friends",Math.round(sp.referral||0).toLocaleString("en-US")]])+
 (b.length?'<div class="lab sec">Top this week</div><div class="lst">'+b.map(x=>'<div class="li"><span class="rk">'+x.rank+'</span><span class="nm"><b>'+esc(x.name)+(x.you?" (you)":"")+'</b></span><span class="vr"><b>'+Math.round(x.points).toLocaleString("en-US")+'</b></span></div>').join("")+'</div>':'')+
 '<div class="btns"><button class="pri" data-href="'+esc(s.inviteUrl||PUBLIC_URL)+'">Copy invite link</button><button class="ghost" data-href="'+PUBLIC_URL+'/app/points">Leaderboard</button></div></div></div>'}
function listView(s){const p=s.partner;return '<div class="card">'+head(s.title||"Markets",p?'<span class="r">'+esc(p.name)+'</span>':'')+'<div class="bd tight"><div class="lst">'+
 (s.rows||[]).map(r=>'<div class="li"'+(r.href?' data-href="'+esc(r.href)+'" style="cursor:pointer"':'')+'>'+(r.img?'<img class="pli" src="'+esc(im(r.img))+'" alt="" data-l="'+esc(r.imgL||"")+'">':p?'<img class="pli" src="'+esc(PUBLIC_URL+p.logo)+'" alt="">':'')+'<span class="nm"><b>'+esc(r.title)+'</b><small>'+esc(r.sub)+'</small></span><span class="vr"><b>'+esc(r.right)+'</b>'+(r.rightSub?'<small class="'+(r.tone||"")+'">'+esc(r.rightSub)+'</small>':'')+'</span></div>').join("")+'</div></div>'+
 (p?'<div class="bd"><div class="btns"><button class="ghost" data-href="'+esc(p.url)+'">Open '+esc(p.name)+'</button></div></div>':'')+srcLine(s)+'</div>'}
function limits(s){const L=s.limits||{};const used=L.perDayUsd?Math.min(1,(s.spentToday||0)/L.perDayUsd):0;
 return '<div class="card">'+head("Limits",L.paused?pill("Paused","r"):pill("On","g"))+'<div class="bd">'+
 '<div class="lab">Spent today</div><div class="big">'+usd(s.spentToday||0)+' <small class="bigs mute">of '+usd(L.perDayUsd)+'</small></div><div class="meter"><i style="width:'+Math.max(used>0?2:0,used*100)+'%"></i></div>'+
 rows([["Per trade",usd(L.perActionUsd)],["Per day",usd(L.perDayUsd)],["Max leverage",esc(L.maxLeverage)+"x"],["Saved addresses",String((s.savedAddresses||[]).length)],["Price check","Always on"]],true)+
 '<div class="btns"><button class="wide" data-href="'+esc(s.changeAt||PUBLIC_URL+"/app/limits")+'">Change limits on Warhol</button></div></div></div>'}
const ACT={combo:"World + Phoenix",automate:"Automation",perp_open:"Perp trade",perp_close:"Close position",withdraw:"Send",launch:"Launch coin",swap:"Swap",lend:"Lend",lend_withdraw:"Withdraw",bet:"Prediction",bet_sell:"Sell prediction"};
const SOLC="https://coin-images.coingecko.com/coins/images/4128/large/solana.png";
const PROTO=n=>PUBLIC_URL+"/protocols/"+n+".png";
/** every outside image goes through warhol.trade's proxy: hosts only allow a few image domains */
const im=u=>{if(!u)return "";u=String(u);if(u.indexOf(PUBLIC_URL)===0||u.indexOf("https://coin-images.coingecko.com")===0||u.indexOf("https://phoenixcdn.trade")===0)return u;if(u.indexOf("https://")!==0&&u.indexOf("http://")!==0)return "";return PUBLIC_URL+"/api/img?u="+encodeURIComponent(u)};
const tokIcon=(sym,icon)=>{const s=String(sym||"").toUpperCase();if(s==="SOL"||s==="WSOL")return SOLC;if(s==="USDC")return PUBLIC_URL+"/tokens/usdc.png";if(s==="USDT")return PUBLIC_URL+"/tokens/usdt.png";return icon&&icon.charAt(0)==="/"?PUBLIC_URL+icon:icon||""};
const coin=(src,sym,cls)=>src?'<img class="'+(cls||"coin")+'" src="'+esc(im(src))+'" alt="">':'<span class="'+(cls||"coin")+'">'+esc(String(sym||"?").replace(/^[$]/,"").slice(0,1).toUpperCase())+'</span>';
function av(src,sym,app){return '<div class="av">'+coin(src,sym)+(app?'<img class="app" src="'+esc(app)+'" alt="">':'')+'</div>'}
function pair(a,as,b,bs){return '<div class="pair">'+coin(a,as,"c c1")+coin(b,bs,"c c2")+'</div>'}
function kv(list){return '<dl class="kv">'+list.filter(Boolean).map(([k,v,cls])=>'<dt>'+esc(k)+'</dt><dd class="'+(cls||"")+'">'+v+'</dd>').join("")+'</dl>'}
const RING_C=66;
const ring='<svg viewBox="0 0 26 26" aria-hidden="true"><circle cx="13" cy="13" r="10.5" fill="none" stroke="currentColor" stroke-opacity=".25" stroke-width="3"/><circle class="arc" cx="13" cy="13" r="10.5" fill="none" stroke="currentColor" stroke-width="3" stroke-dasharray="'+RING_C+'" stroke-dashoffset="'+RING_C+'" transform="rotate(-90 13 13)" stroke-linecap="round"/></svg>';
/** the parts of card B for one intent: logo, title, amount, detail rows, the app it runs on */
function spec(it,q){const k=it.kind;
 const lim=it.usd?['Limit',usd(it.usd)+' of '+usd(limitOf(it))]:null;
 const brought=(q.bring||[]).filter(b=>b&&b.usd>0); const conv=q.autoConvert?['First',esc(q.autoConvert)]:brought.length?['First','moves '+brought.map(b=>usd(b.usd)+' '+esc(b.symbol)+' from '+esc(b.chainName||b.chain)).join(' and ')+' to Solana, about a minute; what the trade does not use stays in your wallet']:null;
 const gasr=q.chainId&&q.gasNote&&/ turns into .* first/.test(q.gasNote)?['First',esc(q.gasNote)]:q.chainId?(q.gas&&q.gas.by==="warhol"?['Network fee','about $'+(Math.ceil(((q.gas.usd||0)*1.05+0.03)*100)/100).toFixed(2)+' of your USDT or USDC, no '+(q.chainId===56?'BNB':q.chainId===137?'POL':'ETH')+' needed; unused '+(q.chainId===56?'BNB':q.chainId===137?'POL':'ETH')+' stays yours']:q.gas?['Network fee','paid from your '+esc(q.gasNote&&q.gasNote.split(" paid from your ")[1]||"gas coin")]:['Network fee',q.gasNote?esc(q.gasNote):'priced at confirm']):q.gasNote&&/turns/i.test(q.gasNote)?['Network fee','paid from your USDC']:['Network fee','about $0.001'];
 const chainr=q.chainId?['Network','<span class="netv"><img src="'+esc(PUBLIC_URL+q.chainLogo)+'" alt="">'+esc(q.chainName)+(q.bridge?' to <img src="'+esc(PUBLIC_URL+q.toChainLogo)+'" alt="">'+esc(q.toChainName):'')+'</span>']:null;
 if(k==="automate"){const ph=PROTO(q.venue==="Kamino"?"kamino":q.venue==="pump.fun"?"pump":q.venue==="World"?"world":"phoenix");const a=q.action||{};const w=q.when;
  const at=q.startAt?new Date(q.startAt).toLocaleString([],{month:"short",day:"numeric",hour:"numeric",minute:"2-digit"}):"";
  const sched=(q.every?"Every "+esc(q.every):"Once")+(at?", from "+esc(at):"")+(q.whenLabel?", when "+esc(q.whenLabel):"");
  const S=x=>esc(String(x||"").toUpperCase());
  const rp=(q.roundPreview&&q.roundPreview.quote)||{};
  return {top:av(q.logo||(q.market==="SOL"?SOLC:""),q.market||a.symbol,ph),t1:a.kind==="perp_open"?(q.every?"Perp DCA: ":"Entry: ")+(a.side==="short"?"Short ":"Long ")+S(a.symbol)+" "+esc(a.leverage)+"x"
     :a.kind==="perp_close"?(w&&w.type==="trailing"?"Trailing stop ":w&&w.type==="pnl"?(w.op==="above"?"Take profit ":"Stop loss "):"Auto close ")+S(a.symbol)
     :a.kind==="launch"?"Launch $"+S(a.symbol):a.kind==="bet"?"Auto bet "+S(a.side):"Auto lend "+esc(a.symbol),t2:[ph,sched],
   amt:q.usdPerRound>0?usd(q.usdPerRound):w&&w.type==="pnl"?(w.pct>0?"+":"")+esc(w.pct)+"%":w&&w.type==="trailing"?esc(w.pct)+"%":w&&w.price?usd(w.price):"",
   amt2:q.usdPerRound>0?"per round":w&&w.type==="pnl"?"PnL":w&&w.type==="trailing"?"trailing":w&&w.op?esc(w.op)+" this":"",app:[ph,q.venue],
   pre:'<div class="tobox"><span>How it runs</span><b class="autoh">'+esc(q.label)+'</b><small class="autos">'+sched+', '+esc(q.times)+' round'+(q.times>1?"s":"")+(q.startNow?". First round right after you confirm":"")+(a.kind==="launch"?". The coin launches from your wallet":"")+'. Each round passes your limits and Warhol&#39;s price check; stop it any time.</small></div>',
   rows:[q.usdPerRound>0&&["Up to, in total",usd(q.totalUsd)],a.kind==="perp_open"&&["Position each round",usd(rp.notionalUsd)],a.kind==="perp_open"&&rp.estLiquidationPrice!=null&&["Liquidation now, about",usd(rp.estLiquidationPrice)],
    w&&q.triggerNow!=null&&[S(w.coin)+" now",usd(q.triggerNow)],a.kind==="launch"&&a.devBuySol>0&&["First buy",esc(a.devBuySol)+" SOL"],["Rounds",esc(q.times)],["Stop","Ask Claude, any time"]]}}
 if(k==="combo"){const wl=PROTO("world"),ph=PROTO("phoenix");const L=q.legs||[];const b=L[0]||{},f=L[1]||{};
  const legs='<div class="legs"><div class="leg"><img src="'+wl+'" alt=""><div><b>'+(b.side==="yes"?"YES":"NO")+', '+esc(b.eventTitle||b.title||"")+'</b><small>'+(b.price!=null?num(b.price*100,1)+'¢, pays '+usd(b.payoutIfWinUsd)+' if right':'')+'</small></div><span class="la">'+usd(b.usd)+'</span></div>'+
   '<div class="leg"><img src="'+ph+'" alt=""><div><b>'+(f.side==="long"?"Long ":"Short ")+esc(f.market)+' '+esc(f.leverage)+'x</b><small>'+usd(f.notionalUsd)+' position, liquidation about '+usd(f.estLiquidationPrice)+'</small></div><span class="la">'+usd(f.marginUsd)+'</span></div></div>';
  return {top:'<div class="pair">'+coin(b.image||"",b.side,"c c1")+coin(f.logo||"",f.market,"c c2")+'</div>',t1:"Two trades, one Confirm",t2:[null,esc(q.label||"")],amt:usd(q.totalUsd),amt2:"World + Phoenix",app:[wl,"World + Phoenix"],
   pre:legs,rows:[["Runs","World first, then Phoenix; each priced again"],gasr,lim]}}
 if(k==="perp_open"){const ph=q.venueLogo?PUBLIC_URL+q.venueLogo:PROTO("phoenix"),vn=q.venueLogo?q.venue:"Phoenix";return {top:av(q.logo||(q.market==="SOL"?SOLC:""),q.market,ph),t1:(q.side==="long"?"Long ":"Short ")+esc(q.market)+" "+esc(q.leverage)+"x",t2:[ph,esc(vn)+" perps"],amt:usd(q.marginUsd),amt2:usd(q.notionalUsd)+" position",app:[ph,esc(vn)],
  rows:[["Entry, about",usd(q.markPrice)],["Liquidation, about",usd(q.estLiquidationPrice)],q.takeProfit&&["Take profit",usd(q.takeProfit),"ok"],q.stopLoss&&["Stop loss",usd(q.stopLoss),"bad"],[vn+" fee",usd(q.feeUsd)],q.executionFeeUsd!=null&&["Keeper fee",usd(q.executionFeeUsd)+" in BNB, unused part refunded"],...(q.asterRows||[]).map(r=>[esc(r[0]),esc(r[1])]),conv,chainr,gasr,lim]}}
 if(k==="perp_close"){const ph=q.venueLogo?PUBLIC_URL+q.venueLogo:PROTO("phoenix"),vn=q.venueLogo?q.venue:"Phoenix",p=q.position||{};return {top:av(q.logo||(q.market==="SOL"?SOLC:""),q.market,ph),t1:"Close "+esc(q.market),t2:[ph,esc(vn)+" perps"],amt:p.unrealizedPnlUsd!=null?pnl(p.unrealizedPnlUsd):usd(q.markPrice),amt2:p.unrealizedPnlUsd!=null?"PnL, about":"mark price",amtCls:p.unrealizedPnlUsd!=null?(p.unrealizedPnlUsd>=0?"ok":"bad"):"",app:[ph,esc(vn)],
  rows:[p.side&&["Position",esc(p.side)+" "+num(p.size)],p.entryPrice!=null&&["Entry",usd(p.entryPrice)],["Exit, about",usd(q.markPrice)],...(q.asterRows||[]).map(r=>[esc(r[0]),esc(r[1])]),gasr]}}
 if(k==="swap"&&q.curve){const lg=PUBLIC_URL+(q.venue==="Flap"?"/partners/flap.png":"/partners/fourmeme.png");const cb=q.curve.buy;
  return {top:pair(tokIcon(q.inSymbol,q.inIcon),q.inSymbol,tokIcon(q.outSymbol,q.outIcon),q.outSymbol),t1:(cb?"Buy ":"Sell ")+esc(cb?q.outSymbol:q.inSymbol),t2:[lg,esc(q.venue)+" bonding curve, BNB Chain"],amt:q.inUsd!=null?usd(q.inUsd):num(q.inAmount)+" "+esc(q.inSymbol),amt2:num(q.outAmount)+" "+esc(q.outSymbol),app:[lg,esc(q.venue)],
  rows:[chainr,q.stock&&["Stock",esc(q.stock)],["At least",num(q.minOut)+" "+esc(q.outSymbol)],q.inUsd!=null&&["You pay",num(q.inAmount)+" "+esc(q.inSymbol)],q.outUsd!=null&&["Worth, about",usd(q.outUsd)],q.curve.progressPct!=null&&["Curve filled",num(q.curve.progressPct,1)+"%, moves to PancakeSwap when full"],q.curveFee>0&&[esc(q.venue)+" fee",num(q.curveFee)+" "+esc(cb?q.inSymbol:q.outSymbol)],["Slippage","up to "+num(q.slippagePct)+"%"],q.txs>1&&["Steps",q.txs+" transactions, signed one after the other"],gasr,lim]}}
 if(k==="bundle"){const pc=PUBLIC_URL+"/partners/pancakeswap.png";const L=q.legs||[];const f=L[0]||{},l=L[L.length-1]||{};
  return {top:pair(tokIcon(f.fromSymbol),f.fromSymbol,tokIcon(l.toSymbol),l.toSymbol),t1:esc(q.label||"Bundle"),t2:[pc,"All or nothing, one transaction on "+esc(q.chainName)],amt:usd(q.usdIn||it.usd||0),amt2:q.roundTrip?(q.roundTrip.expected>=0?"+":"")+num(q.roundTrip.expected)+" "+esc(q.roundTrip.symbol):(q.gets||[]).map(g=>num(g.amount)+" "+esc(g.symbol)).join(" + "),app:[pc,"PancakeSwap"],
  rows:[chainr].concat(L.map((x,i)=>["Step "+(i+1),num(x.inAmount)+" "+esc(x.fromSymbol)+" → "+num(x.outAmount)+" "+esc(x.toSymbol)+' <small class="mute">'+esc(x.route)+'</small>'])).concat([q.roundTrip?["Goes through only if","you end with at least "+(q.roundTrip.min>=0?"+":"")+num(q.roundTrip.min)+" "+esc(q.roundTrip.symbol)]:["At least",(q.gets||[]).map(g=>num(g.min)+" "+esc(g.symbol)).join(", ")],["If a check fails","nothing happens, only the network fee is paid"],gasr,lim])}}
 if(k==="swap"&&(q.venue==="Relay"||q.pancake)){const rl=q.pancake?PUBLIC_URL+"/partners/pancakeswap.png":PROTO("relay");const t1=q.bridge?"Move "+esc(q.inSymbol)+" to "+esc(q.toChainName):esc(q.inSymbol)+" to "+esc(q.outSymbol);
  return {top:pair(tokIcon(q.inSymbol,q.inIcon),q.inSymbol,tokIcon(q.outSymbol,q.outIcon),q.outSymbol),t1,t2:[rl,q.pancake?"PancakeSwap on "+esc(q.chainName):q.bridge?"Relay, "+esc(q.chainName)+" to "+esc(q.toChainName):"Relay, best route on "+esc(q.chainName)],amt:q.inUsd!=null?usd(q.inUsd):num(q.inAmount)+" "+esc(q.inSymbol),amt2:num(q.outAmount)+" "+esc(q.outSymbol),app:[rl,q.pancake?"PancakeSwap":"Relay"],
  rows:[chainr,["At least",num(q.minOut)+" "+esc(q.outSymbol)],q.inUsd!=null&&["You pay",num(q.inAmount)+" "+esc(q.inSymbol)],[q.bridge?"Cost":"Price impact",num(q.priceImpactPct,2)+"%"],q.bridge&&q.arrivesInSec!=null&&["Arrives in","about "+Math.max(1,Math.round(q.arrivesInSec))+"s"],q.txs>1&&["Steps",q.txs+" transactions, signed one after the other"],gasr,lim]}}
 if(k==="swap"){const jp=PROTO("jupiter");const t1=q.purpose==="stake"?"Stake "+esc(q.inSymbol):q.purpose==="unstake"?"Unstake "+esc(q.inSymbol):esc(q.inSymbol)+" to "+esc(q.outSymbol);
  return {top:pair(tokIcon(q.inSymbol,q.inIcon),q.inSymbol,tokIcon(q.outSymbol,q.outIcon),q.outSymbol),t1,t2:[jp,q.stakeBy?"Jupiter, into "+esc(q.outSymbol):"Jupiter, best route"],amt:q.inUsd!=null?usd(q.inUsd):num(q.inAmount)+" "+esc(q.inSymbol),amt2:num(q.outAmount)+" "+esc(q.outSymbol),app:[jp,"Jupiter"],
  rows:[["At least",num(q.minOut)+" "+esc(q.outSymbol)],q.inUsd!=null&&["You pay",num(q.inAmount)+" "+esc(q.inSymbol)],["Price impact",num(q.priceImpactPct,2)+"%"],q.route&&q.route.length&&["Route",esc(q.route.slice(0,2).join(", "))],conv,gasr,lim]}}
 if((k==="lend"||k==="lend_withdraw")&&q.view){const w=q.view,lg=w.logo?PUBLIC_URL+w.logo:PUBLIC_URL+q.chainLogo;return {top:av(tokIcon(q.symbol,q.icon),q.symbol,lg),t1:esc(w.t1),t2:[lg,esc(w.t2)],amt:esc(w.amt),amt2:esc(w.amt2||""),amt2Cls:"ok",app:[lg,esc(w.app)],rows:[chainr,...(w.rows||[]).map(r=>[esc(r[0]),esc(r[1])]),gasr,lim]}}
 if((k==="lend"||k==="lend_withdraw")&&(q.venue==="Aave"||q.venue==="Venus"||q.venue==="Lista"||q.aavePool)){const ven=q.venue==="Venus",lis=q.venue==="Lista",fk=!!q.aavePool;const av2=ven?PUBLIC_URL+"/partners/venus.png":lis?PUBLIC_URL+"/partners/lista.png":fk?(q.logo?PUBLIC_URL+q.logo:""):PROTO("aave");return {top:av(tokIcon(q.symbol,PUBLIC_URL+q.icon),q.symbol,av2),t1:(k==="lend"?"Lend ":"Withdraw ")+esc(q.symbol),t2:[av2,ven?"Venus on BNB Chain":lis?esc(q.vaultName||"Lista Lending")+", BNB Chain":fk?esc(q.market):"Aave v3 on "+esc(q.chainName)],amt:q.native?num(q.amount)+" "+esc(q.symbol):usd(q.amount),amt2:q.supplyApyPct!=null?Number(q.supplyApyPct).toFixed(2)+"% a year":"",amt2Cls:"ok",app:[av2,ven?"Venus":lis?"Lista":fk?esc(q.venue):"Aave"],
  rows:[chainr,k==="lend"&&q.supplyApyPct!=null&&["Earns, about",(q.native?num(q.amount*q.supplyApyPct/100,4)+" "+esc(q.symbol):usd(q.amount*q.supplyApyPct/100))+" a year"],lis&&q.rewardApyPct>0.01&&["Plus rewards",num(q.rewardApyPct,2)+"% a year in LISTA, claimed on lista.org"],q.native&&q.usd&&["Worth, about",usd(q.usd)],["Supplied now",q.deposited?num(q.deposited)+" "+esc(q.symbol):"none"],["Withdraw","any time"+(q.native?", as BNB":"")],gasr,lim]}}
 if(k==="lend"||k==="lend_withdraw"){const km=PROTO("kamino");return {top:av(tokIcon(q.symbol,q.icon),q.symbol,km),t1:(k==="lend"?"Lend ":"Withdraw ")+esc(q.symbol),t2:[km,esc(q.market||"Kamino Main market")],amt:q.usd!=null?usd(q.usd):num(q.amount)+" "+esc(q.symbol),amt2:q.supplyApyPct!=null?Number(q.supplyApyPct).toFixed(2)+"% a year":"",amt2Cls:"ok",app:[km,"Kamino"],
  rows:[["Amount",num(q.amount)+" "+esc(q.symbol)],q.supplyApyPct!=null&&q.usd!=null&&k==="lend"&&["Earns, about",usd(q.usd*q.supplyApyPct/100)+" a year"],["Deposited now",q.deposited!=null?num(q.deposited)+" "+esc(q.symbol):"none"],["Withdraw","any time"],conv,gasr,lim]}}
 if(k==="launch"){const U=esc(q.unit||"SOL"),V=esc(q.venue||"pump.fun"),pf=q.padLogo?PUBLIC_URL+q.padLogo:PROTO("pump");return {top:av(q.image,q.symbol,pf),t1:"$"+esc(q.symbol),t2:[null,esc(q.name)+", new coin"+(q.unit==="BNB"?" on BNB Chain":"")],amt:num(q.costSol,q.unit==="BNB"?4:3)+" "+U,amt2:q.devBuySol?"with your first buy":q.unit==="BNB"?"plus a little gas":"to launch, about",app:[pf,V],
  pre:'<div class="imgpick"><span>'+(q.customImage?"Coin image saved by Warhol":q.imageNote?esc(q.imageNote)+" Using the Warhol banana for now.":"No image yet: the Warhol banana is used")+'</span><button class="ghost" data-act="img">'+(q.customImage?"Change image":"Add image")+'</button><input type="file" id="imgfile" accept="image/*" hidden></div>',
  rows:[q.pairedWith&&["Paired with",esc(q.pairedWith.symbol)],["Dev buy",q.devBuySol?num(q.devBuySol,q.unit==="BNB"?4:3)+" "+U:"none"],["Bonding curve",V],q.coinUrl&&["Coin",'<a class="lnk" data-href="'+esc(q.coinUrl)+'">Open on '+V+'</a>'],conv,gasr,lim]}}
 if(k==="limit"){const jp=PROTO("jupiter");const buy=q.side==="buy";const dt=d=>new Date(d).toLocaleDateString([],{month:"short",day:"numeric"});
  return {top:pair(tokIcon(buy?"USDC":q.symbol,buy?null:q.icon),buy?"USDC":q.symbol,tokIcon(buy?q.symbol:"USDC",buy?q.icon:null),buy?q.symbol:"USDC"),
   t1:(q.stop?"Stop loss on ":buy?"Buy ":"Sell ")+esc(q.symbol)+" at "+usd(q.priceUsd),t2:[jp,(q.stop?"Stop order":"Limit order")+", runs on its own"],
   amt:buy?usd(q.inAmount):num(q.inAmount)+" "+esc(q.symbol),amt2:"when "+esc(q.symbol)+" goes "+esc(q.condition)+" "+usd(q.priceUsd),app:[jp,"Jupiter"],
   rows:[q.nowUsd!=null&&[esc(q.symbol)+" now",usd(q.nowUsd)],["Trigger",esc(q.condition)+" "+usd(q.priceUsd)],!buy&&["Worth now, about",usd(q.usd)],["Valid until",dt(q.expiresAt)],["Held by","Jupiter's order vault until it fills"],["Cancel","any time, money comes back"],conv,gasr,lim]}}
 if(k==="dca"){const jp=PROTO("jupiter");const ev={hour:"hour",day:"day",week:"week"}[q.every]||q.every;
  return {top:pair(tokIcon("USDC",null),"USDC",tokIcon(q.symbol,q.icon),q.symbol),t1:"DCA into "+esc(q.symbol),t2:[jp,usd(q.perRoundUsd)+" every "+esc(ev)],
   amt:usd(q.totalUsd),amt2:q.rounds+" buys, first one now",app:[jp,"Jupiter"],
   rows:[["Each buy",usd(q.perRoundUsd)],["How often","every "+esc(ev)],["Last buy, about",new Date(q.endsAt).toLocaleDateString([],{month:"short",day:"numeric"})],q.nowUsd!=null&&[esc(q.symbol)+" now",usd(q.nowUsd)],["Held by","Jupiter's order vault, paid out each round"],["Cancel","any time, the rest comes back"],conv,gasr,lim]}}
 if(k==="order_cancel"){const jp=PROTO("jupiter");
  return {top:pair(tokIcon(q.inSymbol,null),q.inSymbol,tokIcon(q.outSymbol,null),q.outSymbol),t1:"Cancel "+(q.family==="dca"?"DCA":"order"),t2:[jp,esc(q.inSymbol)+" to "+esc(q.outSymbol)],
   amt:"",amt2:"",app:[jp,"Jupiter"],
   rows:[q.priceUsd!=null&&["Trigger",esc(q.condition||"")+" "+usd(q.priceUsd)],q.rounds!=null&&["Rounds done",(q.roundsFilled||0)+" of "+q.rounds],["Unfilled money","back to your wallet"],gasr]}}
 if(k==="bet"||k==="bet_sell"){const pfn=q.chain==="bnb";const vn=pfn?esc(q.venue):"World";const jp=pfn?PUBLIC_URL+(q.logo||"/partners/predict.png"):PROTO("world");const yes=q.side==="yes";const side=q.outcome?esc(q.outcome):yes?"Yes":"No";
  const top='<div class="av">'+(q.image?coin(q.image,side):'<span class="coin '+(yes?"yes":"no")+'">'+(yes?"YES":"NO")+'</span>')+'<img class="app" src="'+jp+'" alt=""></div>';
  const venue=pfn?vn+", BNB Chain":"World";
  // the event is the question ("When will Bitcoin hit $150k?"); the market is the option ("by December 31, 2027")
  const qn=esc(q.eventTitle||q.title||"this market"),opt=q.eventTitle&&q.title?esc(q.title):"";
  if(k==="bet")return {top,t1:qn,t2:[null,(q.outcome?"Your pick: ":"")+side+(opt?", "+opt:"")],amt:usd(it.usd),amt2:q.payoutIfWinUsd!=null?"pays "+usd(q.payoutIfWinUsd):"",app:[jp,vn],
   rows:[q.outcome&&["Your pick",side],q.venue==="42"&&q.payoutIfWinUsd!=null&&it.usd?["If it wins, about",usd(q.payoutIfWinUsd)+" ("+num(q.payoutIfWinUsd/it.usd,2)+"x)","ok"]:null,[q.venue==="42"?"Token price":"Price",q.price!=null?num(q.price*100,q.price<0.01?3:1)+"¢"+(q.impliedPct!=null?", "+num(q.impliedPct,0)+"% chance":""):"n/a"],[pfn?(q.venue==="42"?"Tokens, about":"Shares, about"):"Contracts, about",num(q.contracts,2)],["Market",venue],pfn&&["Paid in",esc(q.payWith||"USDT")+" on BNB Chain"],q.payoutNote&&["Payout",esc(q.payoutNote)],q.closeTime&&["Closes",closes(q.closeTime)],conv,gasr,lim]};
  if(q.claim)return {top,t1:qn,t2:[null,"Claim "+(q.valueUsd!=null?usd(q.valueUsd)+" ":"")+"from "+vn],amt:q.valueUsd!=null?usd(q.valueUsd):"",amt2:"back in "+esc(q.payOut||"USDT"),app:[jp,vn],
   rows:[["Winning outcome",side],["Tokens",num(q.contracts,2)],["Market",venue+", result final"],gasr]};
  return {top,t1:qn,t2:[null,"Sell "+side+(opt?", "+opt:"")],amt:q.valueUsd!=null?usd(q.valueUsd):"",amt2:"back in "+(q.payOut==="CASH"?"CASH (World)":esc(q.payOut||"USDC")),app:[jp,vn],
   rows:[["Contracts",num(q.contracts,2)],q.sellPrice!=null&&["Sell price",num(q.sellPrice*100,1)+"¢"],q.holdNote&&["Or hold",esc(q.holdNote)],q.pnlUsd!=null&&["PnL, about",pnl(q.pnlUsd),q.pnlUsd>=0?"ok":"bad"],gasr]}}
 if(k==="private_send"){const to=q.to||{};
  return {top:av(tokIcon(q.asset,q.icon),q.asset,null),t1:"Send "+esc(q.asset)+" privately",t2:[null,"through Railgun"],amt:num(q.amount)+" "+esc(q.asset),amt2:q.usd?usd(q.usd):"",app:null,
  pre:'<div class="tobox"><span>To a private Railgun address</span><code>'+esc(to.address||"")+'</code><small>Only its owner can see or move what arrives. Check every character: sends can&#39;t be undone.</small></div>',
  rows:[chainr,["Arrives","about "+num(q.arrives)+" "+esc(q.asset)+" (Railgun keeps 0.25%)"],["Ready to move","after Railgun&#39;s check, about an hour"],gasr,lim]}}
 if(k==="withdraw"){const to=q.to||{};const fresh=!to.saved;
  return {top:av(tokIcon(q.asset,q.icon),q.asset,null),t1:"Send "+esc(q.asset),t2:[null,"to "+esc(to.saved?to.label:to.address?short(to.address):"a saved address")],amt:num(q.amount)+" "+esc(q.asset),amt2:q.usd?usd(q.usd):"",app:null,
  pre:'<div class="tobox"><span>To'+(to.saved?" "+esc(to.label)+", saved":"")+'</span><code>'+esc(to.address||"")+'</code>'+(fresh?"<small>New address. Check every character: sends can't be undone.</small>":"")+'</div>',
  rows:[chainr,q.chainId?gasr:["Network fee","about $0.001"],conv,lim]}}
 return {top:av("",""),t1:"",t2:[null,""],amt:"",amt2:"",app:null,rows:[]}}
function intent(it){const q=it.quote||{};const S=spec(it,q);const st=it.status;
 const pillFor=st==="needs_funding"?pill("Needs money","y"):st==="blocked"?pill("Blocked","r"):st==="failed"?pill("Failed","r"):st==="expired"?pill("Expired","m"):st==="rejected"?pill("Cancelled","m"):"";
 const top='<div class="top">'+S.top+'<div class="tt"><div class="t1">'+S.t1+'</div><div class="t2">'+(S.t2[0]?'<img src="'+esc(S.t2[0])+'" alt="">':'')+'<span>'+S.t2[1]+'</span></div></div><div class="amt"><b class="'+(S.amtCls||"")+'">'+S.amt+'</b><small class="'+(S.amt2Cls||"")+'">'+S.amt2+'</small></div></div>';
 let mid=(st==="needs_confirmation"||st==="needs_funding"||st==="blocked"?(S.pre||""):"")+kv((S.rows||[]).concat(q.router&&q.router.fee?[["Warhol fee",esc(q.router.fee)]]:[],q.autopilot?[["Autopilot","Ran without a hold, inside your caps","ok"]]:q.autopilotSkip&&st==="needs_confirmation"?[["Autopilot","Waiting for you: "+esc(q.autopilotSkip)]]:[])),foot="";
 if(st==="needs_confirmation")foot='<button class="hold" id="hold" aria-label="Press and hold to confirm">'+ring+'<span>'+(it.kind==="launch"?"Hold to launch":"Hold to confirm")+'</span></button><div class="hint"><span id="left">Checked against your limits</span><button data-act="cancel">Cancel</button></div>';
 else if(st==="signed"||st==="filling"){mid=outcome(it,q);foot=""}
 else if(st==="done"){mid=outcome(it,q)+compact(it,q);foot=doneFoot(it,q)}
 else if(st==="failed"){mid=outcome(it,q);foot='<div class="note bad">'+esc(it.error||"Failed")+'</div>'+(it.kind!=="combo"&&it.kind!=="launch"?'<div class="btns"><button class="key wide" data-act="recheck">Try again with a fresh price</button></div>':'<div class="note">Ask again when you are ready; nothing else was sent.</div>')}
 else if(st==="blocked"){const rs=String(it.reason||"");const money=/needed|balance|not enough|short|more .* on|deposit|fund/i.test(rs)&&!/limit|per trade|per day|paused/i.test(rs);const lim=/limit|per trade|per day|paused|leverage/i.test(rs);foot='<div class="note">'+esc(why(it.reason))+'</div>'+(money?'<div class="btns"><button class="wide" data-href="'+PUBLIC_URL+'/app/wallet#add">Add money</button></div>':lim?'<div class="btns"><button class="wide" data-href="'+PUBLIC_URL+'/app/limits">Change limits on Warhol</button></div>':'')}
 else if(st==="expired")foot='<div class="note">This quote expired. Ask again for a fresh one.</div>';
 else if(st==="rejected")foot='<div class="note">Cancelled. Nothing was sent.</div>';
 else if(st==="needs_funding")foot=funding(q.funding||{});
 const via='<div class="via"><span>${MARK}Warhol<span class="beta">Beta</span></span><span class="vr">'+(S.app?'<span>'+(S.app[0]?'<img src="'+esc(S.app[0])+'" alt="">':'')+esc(S.app[1])+'</span>':'')+'<span><img src="'+(q.chainId&&q.chain!=="solana"&&q.chainLogo?esc(PUBLIC_URL+q.chainLogo):SOLC)+'" alt="">'+(q.chainId&&q.chain!=="solana"&&q.chainName?esc(q.chainName):"Solana")+'</span></span></div>';
 return '<div class="sheet">'+(pillFor?'<div class="sth">'+pillFor+'</div>':'')+top+mid+foot+via+'</div>'}
/** press and hold: the ring fills over HOLD_MS, letting go early cancels. Enter or Space held works too. */
const HOLD_MS=650;
function bindHold(){const b=document.getElementById("hold");if(!b)return;const arc=b.querySelector(".arc");let t0=0,raf=0,done=false;
 const paint=p=>{arc.style.strokeDashoffset=String(RING_C*(1-p))};
 const step=()=>{const p=Math.min(1,(performance.now()-t0)/HOLD_MS);paint(p);if(p>=1){done=true;try{navigator.vibrate&&navigator.vibrate(12)}catch(e){}act("confirm",b);return}raf=requestAnimationFrame(step)};
 const start=e=>{if(done||t0)return;if(e&&e.preventDefault)e.preventDefault();t0=performance.now();raf=requestAnimationFrame(step)};
 const stop=()=>{if(done)return;cancelAnimationFrame(raf);t0=0;arc.style.transition="stroke-dashoffset .2s ease";paint(0);setTimeout(()=>{arc.style.transition=""},220)};
 b.addEventListener("pointerdown",e=>{try{b.setPointerCapture(e.pointerId)}catch(x){}start(e)});b.addEventListener("pointerup",stop);b.addEventListener("pointercancel",stop);b.addEventListener("lostpointercapture",stop);
 b.addEventListener("keydown",e=>{if((e.key==="Enter"||e.key===" ")&&!e.repeat)start(e)});b.addEventListener("keyup",e=>{if(e.key==="Enter"||e.key===" ")stop()});
 b.addEventListener("contextmenu",e=>e.preventDefault())}
const CHECK='<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5 10 17 19 7"/></svg>';
const CROSS='<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round"><path d="M7 7l10 10M17 7 7 17"/></svg>';
function headline(it,q){const k=it.kind;
 if(k==="automate"){const f=q.firstRound;return ["Automation on",f?(f.status==="done"?"First round done":"First round "+esc(f.status)+(f.reason?": "+esc(f.reason):"")):(q.whenLabel?"Watching: "+esc(q.whenLabel):q.startAt?"Starts "+esc(new Date(q.startAt).toLocaleString([],{month:"short",day:"numeric",hour:"numeric",minute:"2-digit"})):"First round on schedule")]}
 if(k==="combo"){const L=q.legs||[];return ["Both trades placed",(L[0]?(L[0].side==="yes"?"YES":"NO")+" on World":"")+(L[1]?" + "+(L[1].side==="long"?"long ":"short ")+esc(L[1].market)+" "+esc(L[1].leverage)+"x on Phoenix":"")]}
 if(k==="perp_open")return [(q.side==="long"?"Long ":"Short ")+esc(q.market)+" "+esc(q.leverage)+"x opened",usd(q.notionalUsd)+" position on "+usd(q.marginUsd)+" margin, entry about "+usd(q.markPrice)];
 if(k==="perp_close")return [esc(q.market)+" position closed",(q.position&&q.position.unrealizedPnlUsd!=null?"PnL about "+pnl(q.position.unrealizedPnlUsd)+". ":"")+(q.venue==="Aster"?"The USDT stays in your Aster account":(q.receive||(q.chainId?"USD1":"USDC"))+" is back in your wallet")];
 if(k==="swap"&&q.purpose==="stake")return ["Staked "+num(q.inAmount)+" "+esc(q.inSymbol),"Now holding about "+num(q.outAmount)+" "+esc(q.outSymbol)+(q.stakeBy?" with "+esc(q.stakeBy):"")];
 if(k==="swap"&&q.purpose==="unstake")return ["Unstaked "+num(q.inAmount)+" "+esc(q.inSymbol),"Got about "+num(q.outAmount)+" "+esc(q.outSymbol)];
 if(k==="bundle")return [q.roundTrip?"Round trip done":"All swaps done",(q.legs||[]).map(x=>esc(x.fromSymbol)+" → "+esc(x.toSymbol)).join(", ")+" in one transaction on "+esc(q.chainName||"BNB Chain")];
 if(k==="swap")return ["Bought "+num(q.outAmount)+" "+esc(q.outSymbol),"for "+num(q.inAmount)+" "+esc(q.inSymbol)+(q.chainId?" on "+(q.pancake?"PancakeSwap":esc(q.venue||"Relay"))+", "+esc(q.chainName||""):" through Jupiter")];
 if(k==="lend")return ["Lending "+num(q.amount)+" "+esc(q.symbol)+" on "+esc(q.vaultName||(q.venue&&q.venue!=="Kamino"?q.venue+(q.chainName?", "+q.chainName:""):"Kamino")),q.supplyApyPct!=null?"Earning about "+num(q.supplyApyPct,2)+"% a year":"Earning interest"];
 if(k==="lend_withdraw")return ["Withdrew "+(q.all?"all your":num(q.amount))+" "+esc(q.symbol)+" from "+esc(q.vaultName||(q.venue&&q.venue!=="Kamino"?q.venue+(q.chainName?", "+q.chainName:""):"Kamino")),q.venue==="Aster"?"On its way to your BNB Chain wallet, a few minutes":"Back in your wallet"];
 if(k==="launch")return ["$"+esc(q.symbol)+" is live on "+esc(q.venue||"pump.fun"),esc(q.name)+(q.pairedWith?", paired with "+esc(q.pairedWith.symbol):"")+(q.devBuySol?", you bought "+num(q.devBuySol,3)+" "+esc(q.unit||"SOL")+" of it":"")];
 if(k==="bet")return ["You bet "+usd(it.usd)+" on "+(q.outcome?esc(q.outcome):q.side==="yes"?"YES":"NO"),esc(q.title||q.eventTitle||"")+(q.payoutIfWinUsd!=null?", pays "+usd(q.payoutIfWinUsd)+" if it wins":"")];
 if(k==="bet_sell"&&q.claim)return ["Claimed your "+esc(q.outcome||String(q.side||"").toUpperCase())+" win",q.valueUsd!=null?"About "+usd(q.valueUsd)+" back in "+esc(q.payOut||"USDT"):""];
 if(k==="bet_sell")return ["Sold your "+esc(String(q.outcome||q.side||"").toUpperCase())+" position",q.filledUsd!=null?usd(q.filledUsd)+" back in "+(q.payOut==="CASH"?"CASH":esc(q.payOut||(q.chainId?"USDT":"USDC"))):q.valueUsd!=null?"About "+usd(q.valueUsd)+" back in "+(q.payOut==="CASH"?"CASH":esc(q.payOut||(q.chainId?"USDT":"USDC"))):""];
 if(k==="withdraw")return ["Sent "+num(q.amount)+" "+esc(q.asset),q.to?"to "+esc(q.to.saved?q.to.label:short(q.to.address)):""];
 if(k==="private_send")return ["Sent "+num(q.amount)+" "+esc(q.asset)+" privately","through Railgun"];
 if(k==="limit")return [(q.stop?"Stop":"Limit")+" order is live","Runs on its own: "+(q.side==="buy"?"buys":"sells")+" "+esc(q.symbol)+" when it goes "+esc(q.condition)+" "+usd(q.priceUsd)];
 if(k==="dca")return ["DCA into "+esc(q.symbol)+" is running",usd(q.perRoundUsd)+" every "+esc(q.every)+", "+q.rounds+" buys. The first one goes now"];
 if(k==="order_cancel")return ["Order cancelled","Unfilled money is back in your wallet"];
 return ["Done",""]}
function outcome(it,q){
 if(it.status==="done"){const h=headline(it,q);return '<div class="hero ok"><span class="hico">'+CHECK+'</span><div><b>'+h[0]+'</b><small>'+h[1]+'</small></div></div>'}
 if(it.status==="failed"&&it.kind==="combo"&&q.results&&q.results[0]&&q.results[0].status==="done")return '<div class="hero bad"><span class="hico">'+CROSS+'</span><div><b>Only the World bet went through</b><small>The Phoenix trade did not open. Your bet stands; ask again for the perp.</small></div></div>';
 if(it.status==="failed")return '<div class="hero bad"><span class="hico">'+CROSS+'</span><div><b>Did not go through</b><small>Nothing was taken from your wallet for this move.</small></div></div>';
 if(it.status==="signed"||it.status==="filling"){const steps=[["Checked limits and price",1]].concat(q.autoConvert?[["Converting "+(String(q.autoConvert).indexOf("SOL into")>-1?"SOL to USDC":"to SOL"),it.status==="signed"?2:1]]:[]).concat([["Signing in your wallet",it.status==="signed"?2:1],["Confirming on "+esc(q.chainName||"Solana"),it.status==="filling"?2:0]]);
  return '<div class="steps">'+steps.map(([t,st])=>'<div class="st '+(st===1?"dn":st===2?"go":"")+'"><i>'+(st===1?CHECK:st===2?'<span class="spin"></span>':'')+'</i>'+esc(t)+'</div>').join("")+'</div>'}
 return ""}
function compact(it,q){const k=it.kind,p=q.position||{};
 if(k==="automate")return rows([["Runs",(q.every?"every "+esc(q.every):"once")+(q.whenLabel?", when "+esc(q.whenLabel):"")],["Rounds",esc(q.times)],q.usdPerRound>0&&["Each round",usd(q.usdPerRound)]],true);
 if(k==="perp_open")return rows([["Margin",usd(q.marginUsd)],["Position",usd(q.notionalUsd)],["Entry, about",usd(q.markPrice)],["Liquidation, about",usd(q.estLiquidationPrice)]],true);
 if(k==="perp_close")return rows([["Exit, about",usd(q.markPrice)],p.entryPrice!=null?["Entry",usd(p.entryPrice)]:null,p.unrealizedPnlUsd!=null?["PnL, about",pnl(p.unrealizedPnlUsd),p.unrealizedPnlUsd>=0?"ok":"bad"]:null],true);
 if(k==="swap"&&q.curve)return rows([["Paid",num(q.inAmount)+" "+esc(q.inSymbol)],["Received, about",num(q.outAmount)+" "+esc(q.outSymbol)],["Route",esc(q.venue)+" bonding curve"]],true);
 if(k==="swap"&&q.venue==="Relay")return rows([["Paid",num(q.inAmount)+" "+esc(q.inSymbol)+(q.inUsd!=null?' <small class="mute">'+usd(q.inUsd)+'</small>':'')],["Received, about",num(q.outAmount)+" "+esc(q.outSymbol)+(q.bridge?" on "+esc(q.toChainName):"")],["Route",(q.pancake?"PancakeSwap":"Relay")+" on "+esc(q.chainName)]],true);
 if(k==="swap")return rows([["Paid",num(q.inAmount)+" "+esc(q.inSymbol)+(q.inUsd!=null?' <small class="mute">'+usd(q.inUsd)+'</small>':'')],["Received, about",num(q.outAmount)+" "+esc(q.outSymbol)],["Route","Jupiter"+(q.route&&q.route.length?" via "+esc(q.route[0]):"")]],true);
 if(k==="lend"||k==="lend_withdraw")return rows([["Amount",num(q.amount)+" "+esc(q.symbol)],q.supplyApyPct!=null?["Rate",num(q.supplyApyPct,2)+"% a year"]:null,["Market",esc(q.vaultName||q.market||(q.venue&&q.venue!=="Kamino"?q.venue+(q.chainName?", "+q.chainName:""):"Kamino Main"))]],true);
 if(k==="launch")return rows([["Coin","$"+esc(q.symbol)],["Name",esc(q.name)],["Launchpad",esc(q.venue||"pump.fun")],q.pairedWith&&["Paired with",esc(q.pairedWith.symbol)],["Dev buy",num(q.devBuySol,3)+" "+esc(q.unit||"SOL")],["Total cost","about "+num(q.costSol,3)+" "+esc(q.unit||"SOL")]],true);
 if(k==="bet")return rows([["Market",esc(q.title||"")],["Side",q.side==="yes"?"YES":"NO"],["Price",q.price!=null?num(q.price*100,1)+"¢":"n/a"],["Contracts, about",num(q.contracts,2)]],true);
 if(k==="bet_sell")return rows([["Market",esc(q.title||"")],["Contracts",num(q.contracts,2)],q.filledUsd!=null?["Got back",usd(q.filledUsd)]:q.valueUsd!=null&&["Got back, about",usd(q.valueUsd)]],true);
 if(k==="withdraw")return rows([["Amount",num(q.amount)+" "+esc(q.asset)],["To",'<span class="mono addr">'+esc(q.to?q.to.address:"")+'</span>']],true);
 if(k==="limit")return rows([["Order",(q.side==="buy"?"Buy ":"Sell ")+esc(q.symbol)],["Trigger",esc(q.condition)+" "+usd(q.priceUsd)],["Amount",q.side==="buy"?usd(q.inAmount):num(q.inAmount)+" "+esc(q.symbol)],["Valid until",new Date(q.expiresAt).toLocaleDateString([],{month:"short",day:"numeric"})]],true);
 if(k==="dca")return rows([["Each buy",usd(q.perRoundUsd)],["How often","every "+esc(q.every)],["Buys",String(q.rounds)],["Total",usd(q.totalUsd)]],true);
 return ""}
function doneFoot(it,q){const b=[];
 const legTx=it.kind==="combo"?(q.results||[]).filter(r=>r.signature):[];
 if(legTx.length)legTx.forEach(r=>b.push('<button class="ghost" data-href="https://solscan.io/tx/'+esc(r.signature)+'">'+(r.kind==="bet"?"World tx":"Phoenix tx")+'</button>'));
 else if(it.explorer)b.push('<button class="ghost" data-href="'+esc(it.explorer)+'">View on '+esc(it.explorerName||"Solscan")+'</button>');
 if(it.kind==="combo")b.push('<button class="key" data-act="positions">Positions</button>');
 else if(it.kind==="perp_open")b.push('<button class="key" data-act="positions" data-sym="'+esc(q.market)+'">View position</button>');
 else if(it.kind==="launch"&&q.coinUrl)b.push('<button class="key" data-href="'+esc(q.coinUrl)+'">Open on '+esc(q.venue||"pump.fun")+'</button>');
 else b.push('<button class="key" data-act="wallet">Wallet</button>');
 const save=it.kind==="withdraw"&&q.to&&!q.to.saved?'<div class="save"><span>Save this address for next time</span><div><input id="svname" maxlength="40" placeholder="Name, like Ryan" autocomplete="off"><button class="key" data-act="save">Save</button></div></div>':"";
 const saved=it.kind==="withdraw"&&q.to&&q.to.saved&&q.to.justSaved?'<div class="note">Saved as '+esc(q.to.label)+'. Next time just say "send to '+esc(q.to.label)+'".</div>':"";
 return save+saved+'<div class="btns">'+b.join("")+'</div>'}
function why(r){return r?String(r).replace(/^[^:]+:\\s*/,""):"Blocked by your limits."}
function limitOf(it){const c=(it.checks||[]).find(c=>c.name==="Per action");const m=c&&/of \\$([\\d,.]+)/.exec(c.detail);return m?Number(m[1].replace(/,/g,"")):200}
function funding(f){const sol=f.solana||{},any=f.anyChain;const cur=tab==="any"&&any?any:sol;
 return '<div style="margin-top:14px;padding-top:14px;border-top:1px solid var(--rule)"><div class="lab">Send to start</div><div class="big">'+(f.totalUsd?usd(f.totalUsd):"")+'</div><div class="note" style="margin-top:4px">'+esc(sol.send||"")+'. This card updates by itself.</div>'+
 (any?'<div class="seg"><button class="'+(tab==="solana"?"on":"")+'" data-act="tab-solana">Solana</button><button class="'+(tab==="any"?"on":"")+'" data-act="tab-any">Any chain</button></div>':'')+
 '<div class="dep"><div class="qr">'+(cur.qrSvg||"")+'</div><div class="addr">'+esc(cur.address||"")+'</div></div>'+
 '<div class="note">'+(cur===sol?"USDC or SOL on Solana.":"ETH, USDC or USDT on "+esc((any.chains||[]).join(", "))+". Arrives as sent, on that chain.")+'</div>'+
 '<div class="btns"><button class="ghost" data-act="copy" data-copy="'+esc(cur.address||"")+'">Copy</button><button class="key" data-act="recheck">I sent it</button></div></div>'}
function wallet(s){const px=s.phoenix;
 const all=[].concat(s.balances&&s.balances.sol>0?[{sym:"SOL",chain:"Solana",icon:SOLC,usd:s.solUsd,amt:s.balances.sol}]:[],(s.tokens||[]).map(t=>({sym:t.symbol,chain:"Solana",icon:t.icon?im(t.icon):"",usd:t.valueUsd,amt:t.amount})),((s.evm&&s.evm.holdings)||[]).map(h=>({sym:h.symbol,chain:h.chain,icon:PUBLIC_URL+h.logo,usd:h.valueUsd,amt:h.amount}))).sort((a,b)=>(b.usd||0)-(a.usd||0)).slice(0,10);
 return '<div class="card">'+head("Wallet",'<span class="r">All chains</span>')+'<div class="bd"><div class="lab">Total</div><div class="big">'+usd(s.totalUsd)+'</div>'+
 '<div class="rows lines toks" style="margin-top:10px">'+(all.length?all.map(h=>'<div class="rw"><span>'+(h.icon?'<img src="'+esc(h.icon)+'" alt="">':'')+esc(h.sym)+' <small class="mute">'+esc(h.chain)+'</small></span><b>'+(h.usd!=null?usd(h.usd):num(h.amt,4))+'</b></div>').join(""):'<div class="rw"><span>Nothing yet on any chain</span><b></b></div>')+
 ((px&&px.positions||[]).map(p=>'<div class="rw tap" data-act="positions" data-sym="'+esc(p.symbol)+'" title="Show this position"><span>'+(p.side==="long"?"Long ":"Short ")+esc(p.symbol)+(p.leverage?" "+p.leverage.toFixed(1)+"x":"")+(p.notionalUsd!=null?' <small class="mute">'+usd(p.notionalUsd)+'</small>':'')+'</span><b class="'+((p.unrealizedPnlUsd||0)>=0?"ok":"bad")+'">'+pnl(p.unrealizedPnlUsd)+'</b></div>').join(""))+
 '<div class="rw"><span>One-tap limit</span><b>'+usd(s.limits.perActionUsd)+' per action</b></div></div>'+
 '<div class="btns"><button class="wide" data-href="'+PUBLIC_URL+'/app">Open Warhol</button><button class="key" data-act="deposit">Deposit</button></div></div></div>'}
function deposit(s){const ev=s.evm;
 if(tab==="pick"&&ev)return '<div class="card">'+head("Deposit")+'<div class="bd"><div class="lab">Add money</div><div class="big">Which chain are you sending from?</div>'+
  '<div class="pickc"><button data-act="tab-any"><span class="chainrow">'+(ev.chains||[]).map(c=>'<span class="cchip"><img src="'+esc(PUBLIC_URL+c.logo)+'" alt="">'+esc(c.name)+'</span>').join("")+'</span><small>One address on all of them</small></button>'+
  '<button data-act="tab-solana"><span class="chainrow"><span class="cchip"><img src="'+SOLC+'" alt="">Solana</span></span><small>Its own address</small></button></div>'+
  '<div class="note">Coins arrive as sent, on the chain they were sent on. Not sure? Use the chain your exchange or wallet shows next to the coin.</div></div></div>';
 const isE=tab==="any"&&ev;const cur=isE?{address:ev.address,qrSvg:ev.qrSvg}:{address:s.address,qrSvg:s.qrSvg};
 const chips=isE?'<div class="chainrow">'+(ev.chains||[]).map(c=>'<span class="cchip"><img src="'+esc(PUBLIC_URL+c.logo)+'" alt="">'+esc(c.name)+'</span>').join("")+'</div>':'';
 return '<div class="card">'+head("Deposit")+'<div class="bd"><div class="lab">Add money</div><div class="big">'+(isE?"EVM chains":"Solana")+'</div>'+
 (ev?'<div class="seg"><button class="'+(isE?"on":"")+'" data-act="tab-any">BNB, Base, Ethereum +'+Math.max(0,(ev.chains||[]).length-3)+'</button><button class="'+(!isE?"on":"")+'" data-act="tab-solana">Solana</button></div>':'')+chips+
 '<div class="dep"><div class="qr">'+cur.qrSvg+'</div><div class="addr">'+esc(cur.address)+'</div></div>'+
 '<div class="note">'+(isE?"One address on every EVM chain listed: BNB, ETH, POL, USDC, USDT or any token. Arrives as sent, on that chain. Exchanges call BNB Chain BEP20 and Ethereum ERC20.":"SOL, USDC, USDT or any Solana token. Arrives as sent. No SOL needed for fees.")+'</div>'+
 '<div class="btns"><button class="ghost" data-href="'+esc(s.manage||PUBLIC_URL+"/app/wallet")+'">Card or Apple Pay</button><button class="key" data-act="copy" data-copy="'+esc(cur.address)+'">Copy address</button></div>'+(()=>{const tl=s.trustWallet&&s.trustWallet[isE?"evm":"solana"]&&s.trustWallet[isE?"evm":"solana"][0];return tl?'<div class="btns"><button class="wide" data-href="'+esc(tl.url)+'">Send '+esc(tl.label)+' from Trust Wallet</button></div>':''})()+'</div></div>'}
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
async function pickImage(fi){const f=fi.files&&fi.files[0];if(!f)return;const b=document.querySelector("[data-act=img]");const msg=document.querySelector(".imgpick span");
 const say=t=>{if(msg)msg.textContent=t};if(String(f.type).indexOf("image")!==0){say("Pick a picture file (PNG, JPG, WebP, GIF).");return}
 if(b){b.disabled=true;b.textContent="Uploading"}
 try{const url=URL.createObjectURL(f);const img=await new Promise((ok,no)=>{const i=new Image();i.onload=()=>ok(i);i.onerror=()=>no(new Error("Could not read that picture."));i.src=url});
  const c=document.createElement("canvas");c.width=c.height=512;const s=Math.min(img.naturalWidth,img.naturalHeight);
  c.getContext("2d").drawImage(img,(img.naturalWidth-s)/2,(img.naturalHeight-s)/2,s,s,0,0,512,512);URL.revokeObjectURL(url);
  const r=await request("tools/call",{name:"set_launch_image",arguments:{intent_id:state.intent.id,data_url:c.toDataURL("image/png")}});
  if(r&&r.isError)throw new Error((r.content&&r.content[0]&&r.content[0].text)||"Could not save the image");onResult(r)}
 catch(e){if(b){b.disabled=false;b.textContent="Add image"}say(e.message||"Could not save the image")}}
function bind(){document.querySelectorAll("[data-href]").forEach(a=>a.onclick=e=>{e.preventDefault();openLink(a.dataset.href)});document.querySelectorAll("[data-act]").forEach(b=>b.onclick=()=>act(b.dataset.act,b));document.querySelectorAll(".pmr").forEach(r=>r.onkeydown=e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();act("pmsel",r)}});const fi=document.getElementById("imgfile");if(fi)fi.onchange=()=>pickImage(fi);const sv=document.getElementById("svname");if(sv)sv.onkeydown=e=>{if(e.key==="Enter"){e.preventDefault();act("save",document.querySelector("[data-act=save]"))}}}
async function act(a,b,quiet){
 if(a==="copy"){const v=(b&&b.dataset.copy)||state.address;try{await navigator.clipboard.writeText(v);b.textContent="Copied"}catch{b.textContent="Select it above"}return}
 if(a==="tab-solana"||a==="tab-any"){tab=a==="tab-any"?"any":"solana";render();return}
 if(a==="deposit"){try{onResult(await request("tools/call",{name:"deposit",arguments:{}}))}catch(e){}return}
 if(a==="wallet"){try{onResult(await request("tools/call",{name:"wallet",arguments:{}}))}catch(e){}return}
 if(a==="chart"){b.disabled=true;b.textContent="Drawing";try{onResult(await request("tools/call",{name:"chart",arguments:{coin:b.dataset.sym,interval:"1h",bars:96,indicators:["ema:20","rsi:14"]}}))}catch(e){b.disabled=false;b.textContent="Chart"}return}
 if(a==="positions"){try{onResult(await request("tools/call",{name:"positions",arguments:{symbol:b.dataset.sym}}))}catch(e){}return}
 if(a==="ftclaim"){try{onResult(await request("tools/call",{name:"prepare_sell_bet",arguments:{venue:"42",market_id:b.dataset.id}}))}catch(e){}return}
 if(a==="close"){b.disabled=true;b.textContent="Preparing";try{onResult(await request("tools/call",{name:"prepare_close_position",arguments:b.dataset.venue?{symbol:b.dataset.sym,venue:b.dataset.venue,side:b.dataset.side}:{symbol:b.dataset.sym}}))}catch(e){b.disabled=false;b.textContent="Close position"}return}
 if(a==="pmsel"){const id=b.dataset.id;pmSel=pmSel===id?null:id;render();return}
 if(a==="pmamt"){pmAmt=Number(b.dataset.v)||1;render();return}
 if(a==="pmbet"){const list=state.view==="predict"?state:state.parentList;b.disabled=true;b.textContent="Preparing";
  try{const r=await request("tools/call",{name:"prepare_bet",arguments:{market_id:b.dataset.id,side:b.dataset.side,usd:pmAmt}});
   if(r&&r.isError)throw new Error((r.content&&r.content[0]&&r.content[0].text)||"Could not prepare");
   if(state){state.parentList=null;state.parentGap=null}pmSel=null;onResult(r);if(state&&state.view==="intent"&&list){state.parentList=list;render()}}
  catch(e){b.disabled=false;b.textContent="Try again";const h=document.querySelector(".pmh");if(h)h.textContent=e.message||"Could not prepare the bet"}return}
 if(a==="gapbet"||a==="gapboth"){const g=state;b.disabled=true;b.textContent="Preparing";const side=b.dataset.side;
  try{const prev=state;onResult(await request("tools/call",a==="gapbet"?{name:"prepare_bet",arguments:{market_id:g.world.marketId,side,usd:1}}
   :{name:"prepare_combo",arguments:{market_id:g.world.marketId,bet_side:side,bet_usd:1,symbol:g.phoenix.symbol,perp_side:side==="yes"?"long":"short",margin_usd:3,leverage:3}}));if(state&&state.view==="intent"){state.parentGap=prev;render()}}catch(e){b.disabled=false;b.textContent="Try again"}return}
 const it=state.intent;if(!it)return;
 if(a==="recheck"){if(b&&!quiet){b.disabled=true;b.textContent="Checking"}try{const r=await request("tools/call",{name:"recheck_intent",arguments:{intent_id:it.id}});const n=r&&r.structuredContent&&r.structuredContent.intent;if(n&&(n.status!=="needs_funding"||!quiet))onResult(r)}catch(e){if(!quiet)fail(e)}return}
 if(a==="img"){const fi=document.getElementById("imgfile");if(fi)fi.click();return}
 if(a==="save"){const inp=document.getElementById("svname");const name=(inp&&inp.value||"").trim();if(!name){inp&&inp.focus();return}
  b.disabled=true;b.textContent="Saving";try{const r=await request("tools/call",{name:"save_address",arguments:{intent_id:it.id,label:name}});const n=r&&r.structuredContent&&r.structuredContent.intent;if(n&&n.quote&&n.quote.to)n.quote.to.justSaved=true;if(r&&r.isError)throw new Error((r.content&&r.content[0]&&r.content[0].text)||"Could not save");onResult(r)}catch(e){b.disabled=false;b.textContent="Save";const s=document.querySelector(".save span");if(s)s.textContent=e.message}return}
 if(a==="cancel"){b.disabled=true;try{onResult(await request("tools/call",{name:"cancel_intent",arguments:{intent_id:it.id}}))}catch(e){fail(e)}return}
 if(a==="confirm"){it.status="signed";render();
  try{const r=await request("tools/call",{name:"confirm_intent",arguments:{intent_id:it.id,confirm_token:meta.confirmToken||""}});onResult(r);
   // the outcome goes to Claude's context quietly (no chat message: hosts ask the user to approve those), so its next answer knows what happened
   const d=r&&r.structuredContent&&r.structuredContent.intent;if(d)request("ui/update-model-context",{content:[{type:"text",text:result(d)}]}).catch(()=>{})}
  catch(e){fail(e)}}}
function result(d){const q=d.quote||{};const h=d.status==="done"?headline(d,q):null;
 const tx=d.kind==="combo"?(q.results||[]).filter(r=>r.signature).map(r=>(r.kind==="bet"?"World":"Phoenix")+" https://solscan.io/tx/"+r.signature).join(", "):d.signature?"https://solscan.io/tx/"+d.signature:"";
 const what=h?h[0].replace(/<[^>]+>/g,"")+(h[1]?" ("+String(h[1]).replace(/<[^>]+>/g,"")+")":""):(d.kind==="combo"?"The two trades":"It")+" did not go through: "+(d.error||d.reason||d.status);
 return "Warhol intent "+d.id+": the user held Confirm on the card. "+what+"."+(tx?" Transactions: "+tx:"")}
function fail(e){if(state&&state.intent){state.intent.status="failed";state.intent.error=e.message}render()}
new ResizeObserver(size).observe(document.body);
request("ui/initialize",{appInfo:{name:"Warhol",version:"0.2.0"},appCapabilities:{},protocolVersion:"2026-01-26"}).then(r=>{theme(r&&r.hostContext);notify("ui/notifications/initialized",{});size()}).catch(()=>{});
</script></body></html>`;
}

const MARK = `<svg version="1.1" xmlns="http://www.w3.org/2000/svg" class="mark" aria-hidden="true" viewBox="0 0 2048 2048"> <path transform="translate(0,0)" fill="rgb(195,155,58)" d="M 484.207 1578.28 C 475.101 1570.86 458.311 1561.79 447.21 1553.51 C 425.9 1538.04 407.023 1520.05 387.453 1502.45 C 381.122 1496.76 349.518 1477.17 349.56 1468.98 C 349.647 1451.79 361.545 1432.04 365.38 1414.61 C 367.479 1405.06 368.962 1390.92 371.963 1382.23 C 373.416 1377.96 375.699 1374.02 378.681 1370.63 C 383.681 1365.03 398.478 1356.39 405.38 1357.82 C 429.629 1362.85 448.162 1354.14 472.523 1349.39 C 509.795 1342.15 547.797 1339.37 585.726 1341.13 C 615.766 1342.52 664.256 1350.43 693.077 1347.89 C 846.132 1334.4 1007.56 1246.16 1109.89 1133.51 C 1134.44 1105.26 1158.49 1076.26 1178.78 1044.6 C 1255.31 925.206 1295.1 773.268 1289.28 631.84 C 1286.47 563.583 1262.85 485.964 1214.11 438.233 C 1210.17 434.377 1203.57 428.844 1198.57 426.105 C 1185.73 421.309 1168.97 417.473 1169.25 399.935 C 1170.92 380.034 1186.62 364.02 1199.78 349.37 C 1219.96 326.911 1272.12 285.782 1302.26 312.687 C 1317.86 326.613 1306.83 357.822 1306.37 377.956 L 1306.36 378.923 C 1328.12 355.965 1354.69 331.51 1387.94 329.911 C 1407.1 328.991 1424.26 344.509 1423.02 364.218 C 1422.12 378.593 1416.39 397.469 1418.66 412.117 C 1426.69 432.208 1437.79 451.17 1446.64 470.987 C 1461.92 504.889 1473.83 539.95 1488.86 573.959 C 1496.29 590.765 1502.63 597.695 1519.89 604.224 C 1538.52 611.273 1559.14 625.489 1573.78 639.239 C 1654.95 715.492 1698.75 838.825 1699.05 948.921 C 1698.67 984.829 1692.73 1024.42 1685.65 1059.31 C 1652.48 1219.23 1572.6 1365.72 1456.13 1480.22 C 1212.9 1718.57 822.13 1820.7 525.22 1611.72 C 511.263 1601.9 496.507 1590.11 484.207 1578.28 z"/> <path transform="translate(0,0)" fill="rgb(197,107,79)" d="M 1306.36 378.923 C 1328.12 355.965 1354.69 331.51 1387.94 329.911 C 1407.1 328.991 1424.26 344.509 1423.02 364.218 C 1422.12 378.593 1416.39 397.469 1418.66 412.117 C 1426.69 432.208 1437.79 451.17 1446.64 470.987 C 1461.92 504.889 1473.83 539.95 1488.86 573.959 C 1496.29 590.765 1502.63 597.695 1519.89 604.224 C 1538.52 611.273 1559.14 625.489 1573.78 639.239 C 1654.95 715.492 1698.75 838.825 1699.05 948.921 C 1698.67 984.829 1692.73 1024.42 1685.65 1059.31 C 1652.48 1219.23 1572.6 1365.72 1456.13 1480.22 C 1212.9 1718.57 822.13 1820.7 525.22 1611.72 C 511.263 1601.9 496.507 1590.11 484.207 1578.28 C 487.807 1577.04 498.779 1584.48 503.535 1586.73 C 531.027 1599.77 559.933 1611.55 588.992 1620.42 C 668.402 1644.15 751.63 1652.41 834.157 1644.76 C 1048.44 1625.48 1250.09 1509.78 1386.88 1345.56 C 1434.38 1288.06 1474.31 1224.71 1505.7 1157.06 C 1546.06 1070.14 1580.13 945.672 1571.99 850.109 C 1560.89 745.171 1513.76 628.506 1415.47 577.311 C 1367.88 552.526 1346.82 451.742 1319.49 406.947 C 1316.79 402.535 1305.79 382.669 1306.36 378.923 z"/> <path transform="translate(0,0)" fill="rgb(239,234,224)" d="M 1329.85 705.565 C 1330.05 700.429 1328.92 699.66 1331.63 695.498 C 1361.24 859.19 1318.85 1021.38 1224.82 1157.08 C 1123.7 1305.45 967.408 1407.18 790.801 1439.57 C 704.176 1454.56 615.394 1451.55 529.98 1430.74 C 510.324 1426 492.667 1419.17 473.712 1414.04 L 473.183 1411.56 C 479.817 1413.91 494.314 1415.73 501.851 1416.76 C 748.783 1450.67 1015.33 1358.05 1177.16 1165.94 C 1281.95 1041.53 1344.18 869.392 1329.85 705.565 z"/> <path transform="translate(0,0)" fill="rgb(237,205,154)" d="M 1329.85 705.565 C 1328.75 700.419 1328.58 694.827 1327.97 689.497 L 1327.27 683.469 C 1327.08 681.756 1324.82 672.061 1326.01 671.482 C 1327.1 672.221 1331.88 692.996 1331.63 695.498 C 1328.92 699.66 1330.05 700.429 1329.85 705.565 z"/> <path transform="translate(0,0)" fill="rgb(237,205,154)" d="M 473.712 1414.04 C 471.732 1413.55 464.93 1412.31 463.85 1410.66 L 463.934 1410.43 C 464.72 1410.37 465.507 1410.31 466.293 1410.26 L 465.56 1410.18 C 467.954 1410.37 470.854 1411.02 473.183 1411.56 L 473.712 1414.04 z"/> </svg>`;

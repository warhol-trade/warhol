/**
 * The Agent POV card as an MCP App (ui://warhol/pov-<hash>.html) and as a public page (/c/<id>).
 * The renderer is the dev kit's (src/app/2_card.js): drawn at 1600 x 900 and scaled with CSS zoom, a cut-glass
 * star for the five scores, text that shrinks before it is cut. Everything on it arrives localised in the payload.
 */
import { POV_FORMATS, formatOf, printOf } from "./formats";
import { createHash } from "node:crypto";
import { CARD_CSS, MASK_R_URI, MASK_URI, SPRITE } from "./kit";

const SCRIPT = String.raw`
const $=(s,r=document)=>r.querySelector(s),$$=(s,r=document)=>[...r.querySelectorAll(s)];
const esc=s=>String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const PUB=document.documentElement.dataset.pub;
const FONT={zh:{q:['Noto+Sans+SC:wght@500;700;900'],t:['Noto Sans SC']},'zh-Hant':{q:['Noto+Sans+TC:wght@500;700;900'],t:['Noto Sans TC']},
 ja:{q:['Noto+Sans+JP:wght@500;700;900'],t:['Noto Sans JP']},ko:{q:['Noto+Sans+KR:wght@500;700;900'],t:['Noto Sans KR']},
 ru:{q:['Manrope:wght@500;600;700;800'],t:['Manrope'],d:"'Outfit','Manrope'",b:"'Inter','Manrope'"},
 vi:{q:['Be+Vietnam+Pro:wght@400;500;600;700'],t:['Be Vietnam Pro'],d:"'Be Vietnam Pro'",b:"'Be Vietnam Pro'"},
 ar:{q:['Noto+Kufi+Arabic:wght@400;500;600;700'],t:['Noto Kufi Arabic']},
 hi:{q:['Poppins:wght@400;500;600;700','Noto+Sans+Devanagari:wght@400;500;600;700'],t:['Poppins','Noto Sans Devanagari'],d:"'Outfit','Poppins','Noto Sans Devanagari'",b:"'Inter','Noto Sans Devanagari'"},
 th:{q:['Kanit:wght@400;500;600','Noto+Sans+Thai:wght@400;500;600;700'],t:['Kanit','Noto Sans Thai'],d:"'Outfit','Kanit'",b:"'Inter','Noto Sans Thai'"}};
const fam=(lang,k)=>{const f=FONT[lang];if(!f)return'';const v=f[k]||(k==='d'?"'Outfit','"+f.t[0]+"'":"'Inter','"+f.t[0]+"'");return v+(k==='d'?",'Helvetica Neue',Arial,sans-serif":',system-ui,sans-serif')};
function loadFont(lang,sample){const f=FONT[lang];if(!f)return Promise.resolve();
  const l=document.createElement('link');l.rel='stylesheet';l.href='https://fonts.googleapis.com/css2?family='+f.q.join('&family=')+'&display=swap';
  const ready=new Promise(r=>{l.onload=r;l.onerror=r;setTimeout(r,3500)});document.head.appendChild(l);
  return ready.then(()=>Promise.race([Promise.all(f.t.flatMap(n=>[document.fonts.load('500 20px "'+n+'"',sample),document.fonts.load('700 20px "'+n+'"',sample)])),new Promise(r=>setTimeout(r,3500))])).catch(()=>{})}

/* ---------- the glass star (dev kit) ---------- */
let SK=[.5,.5,.5,.5,.5];
const CX=300,CY=334,RR=210,ANG=[0,72,144,216,288].map(d=>d*Math.PI/180);
const pt=(i,f)=>[CX+RR*f*Math.sin(ANG[i]),CY-RR*f*Math.cos(ANG[i])];
const f1=p=>p[0].toFixed(1)+','+p[1].toFixed(1);
const LIQUID=/Chrome\/|Chromium\//.test(navigator.userAgent)&&!/Edge\//.test(navigator.userAgent);
const PINCH=.84,POP=['#ff3fa4','#ffc800','#19d3f3','#7a5cff','#ff8a00'];
function star(){const V=SK.map((v,i)=>pt(i,v)),M=V.map((v,i)=>{const w=V[(i+1)%5];return[CX+((v[0]+w[0])/2-CX)*PINCH,CY+((v[1]+w[1])/2-CY)*PINCH]});
  const O=[],F=[];V.forEach((v,i)=>{O.push(v,M[i]);F.push([v,M[i],1],[M[i],V[(i+1)%5],-1])});
  F.forEach(f=>{const ux=(f[0][0]+f[1][0]+CX)/3-CX,uy=(f[0][1]+f[1][1]+CY)/3-CY,l=Math.hypot(ux,uy)||1;f.push(-uy/l*f[2],ux/l*f[2])});
  return{V,M,O,F}}
const SPEC=[[.7,'.55 0 0 0 0 0 0 0 0 0 0 0 0 0 0'],[.85,'.45 0 0 0 0 0 .3 0 0 0 0 0 0 0 0'],[1,'0 0 0 0 0 0 .45 0 0 0 0 0 0 0 0'],[1.15,'0 0 0 0 0 0 .25 0 0 0 0 0 .4 0 0'],[1.3,'0 0 0 0 0 0 0 0 0 0 0 0 .6 0 0']];
let gid=0;
function radar(){const id='lg'+(++gid),{V,M,O,F}=star(),P=O.map(f1).join(' '),C=f1([CX,CY]);let web='';
  for(let k=1;k<=5;k++)web+='<polygon class="rg'+(k===5?' o':'')+'" points="'+ANG.map((_,i)=>f1(pt(i,k/5))).join(' ')+'"/>';
  ANG.forEach((_,i)=>{web+='<line class="rx" x1="'+CX+'" y1="'+CY+'" x2="'+pt(i,1)[0].toFixed(1)+'" y2="'+pt(i,1)[1].toFixed(1)+'"/>'});
  let grads='',fac='',folds='';
  F.forEach((f,k)=>{const lit=f[3]*-.6+f[4]*-.8,tri=C+' '+f1(f[0])+' '+f1(f[1]);
    grads+='<linearGradient id="'+id+'f'+k+'" gradientUnits="userSpaceOnUse" x1="'+((f[0][0]+f[1][0])/2).toFixed(1)+'" y1="'+((f[0][1]+f[1][1])/2).toFixed(1)+'" x2="'+CX+'" y2="'+CY+'"><stop offset="0" stop-color="'+POP[k%5]+'" stop-opacity=".7"/><stop offset=".4" stop-color="'+POP[(k+2)%5]+'" stop-opacity=".34"/><stop offset=".82" stop-color="'+POP[(k+4)%5]+'" stop-opacity="0"/></linearGradient>';
    fac+='<polygon class="'+(lit>0?'gl':'gd')+'" points="'+tri+'" fill-opacity="'+(lit>0?.08+.62*lit:.06+.26*-lit).toFixed(2)+'"/><polygon points="'+tri+'" fill="url(#'+id+'f'+k+')"/>'});
  const off=(v,d)=>{const nx=-(v[1]-CY),ny=v[0]-CX,l=Math.hypot(nx,ny)||1;return'x1="'+(CX+nx/l*d).toFixed(1)+'" y1="'+(CY+ny/l*d).toFixed(1)+'" x2="'+(v[0]+nx/l*d).toFixed(1)+'" y2="'+(v[1]+ny/l*d).toFixed(1)+'"'};
  M.forEach(m=>{folds+='<line class="gv" '+off(m,0)+'/><line class="gv w" '+off(m,1.2)+'/>'});
  V.forEach(v=>{folds+='<line class="gr c1" '+off(v,-1.7)+'/><line class="gr c2" '+off(v,1.7)+'/><line class="gr" '+off(v,0)+'/>'});
  const glint=(v,f,r)=>{const x=CX+(v[0]-CX)*f,y=CY+(v[1]-CY)*f,q=r*.16;return'<path class="gg" d="M'+x+' '+(y-r)+'Q'+(x+q)+' '+(y-q)+' '+(x+r)+' '+y+'Q'+(x+q)+' '+(y+q)+' '+x+' '+(y+r)+'Q'+(x-q)+' '+(y+q)+' '+(x-r)+' '+y+'Q'+(x-q)+' '+(y-q)+' '+x+' '+(y-r)+'Z"/>'};
  const top=SK.map((v,i)=>[v,i]).sort((a,b)=>b[0]-a[0]);folds+=glint(V[top[0][1]],.6,17)+glint(M[(top[1][1]+2)%5],.9,9);
  const sp=SPEC.map(([k,m],i)=>'<feDisplacementMap in="SourceGraphic" in2="m" scale="'+Math.round(86*k)+'" xChannelSelector="R" yChannelSelector="G"/><feColorMatrix values="'+m+' 0 0 0 1 0" result="c'+i+'"/>').join('');
  return '<svg viewBox="0 0 600 600" aria-hidden="true"><defs>'+
 '<clipPath id="'+id+'c"><polygon points="'+P+'"/></clipPath>'+
 '<mask id="'+id+'m" maskUnits="userSpaceOnUse" x="-100" y="-100" width="800" height="800"><rect x="-100" y="-100" width="800" height="800" fill="#fff"/><polygon points="'+P+'"/></mask>'+
 '<linearGradient id="'+id+'s" gradientUnits="userSpaceOnUse" x1="'+(CX-RR)+'" y1="'+(CY-RR)+'" x2="'+(CX+RR)+'" y2="'+(CY+RR)+'"><stop offset=".12" stop-color="#ff3fa4"/><stop offset=".3" stop-color="#ff8a00"/><stop offset=".45" stop-color="#ffc800"/><stop offset=".6" stop-color="#3df2b0"/><stop offset=".75" stop-color="#19d3f3"/><stop offset=".92" stop-color="#7a5cff"/></linearGradient>'+
 '<linearGradient id="'+id+'h" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff"/><stop offset=".5" stop-color="#fff" stop-opacity=".7"/><stop offset="1" stop-color="#fff"/></linearGradient>'+
 '<filter id="'+id+'" x="0" y="0" width="600" height="600" filterUnits="userSpaceOnUse" primitiveUnits="userSpaceOnUse" color-interpolation-filters="sRGB">'+
  '<feImage x="0" y="0" width="600" height="600" preserveAspectRatio="none" result="m"/>'+sp+
  '<feComposite in="c0" in2="c1" operator="arithmetic" k2="1" k3="1" result="s1"/><feComposite in="s1" in2="c2" operator="arithmetic" k2="1" k3="1" result="s2"/><feComposite in="s2" in2="c3" operator="arithmetic" k2="1" k3="1" result="s3"/><feComposite in="s3" in2="c4" operator="arithmetic" k2="1" k3="1"/><feGaussianBlur stdDeviation=".45"/>'+
 '</filter>'+grads+'</defs>'+
 web+'<g mask="url(#'+id+'m)"><polygon class="gsh" points="'+P+'" transform="translate(0 22)"/><polygon class="gcs" points="'+P+'" transform="translate(10 26)" fill="url(#'+id+'s)"/></g>'+
 '<g class="gweb" clip-path="url(#'+id+'c)">'+web+'</g></svg>'+
 '<div class="gwrap"><div class="glass" data-lg="'+id+'" style="clip-path:polygon('+O.map(p=>p[0].toFixed(1)+'px '+p[1].toFixed(1)+'px').join(',')+')"></div>'+
 '<svg viewBox="0 0 600 600" aria-hidden="true"><g clip-path="url(#'+id+'c)"><g class="gfac">'+fac+'</g><polygon class="gsheen" points="'+(CX-150)+','+(CY-260)+' '+(CX-40)+','+(CY-260)+' '+(CX-190)+','+(CY+260)+' '+(CX-300)+','+(CY+260)+'"/>'+folds+'<polygon class="gglow" points="'+P+'"/><polygon class="gspec" points="'+P+'" stroke="url(#'+id+'s)"/><polygon class="gbev" points="'+P+'" stroke="url(#'+id+'h)"/></g>'+
 '<polygon class="gedge" points="'+P+'"/>'+V.map(p=>'<circle class="pd" cx="'+p[0].toFixed(1)+'" cy="'+p[1].toFixed(1)+'" r="6.5"/>').join('')+'</svg></div>'}
function lensMap(){const{O,F}=star(),W=300,H=300,c=document.createElement('canvas');c.width=W;c.height=H;const x=c.getContext('2d'),im=x.createImageData(W,H),d=im.data,n=O.length,B=30;
  for(let j=0;j<H;j++)for(let i=0;i<W;i++){const px=i*2+1,py=j*2+1;let best=1e9,bx=0,by=0,ins=false;
    for(let k=0;k<n;k++){const a=O[k],b=O[(k+1)%n],ex=b[0]-a[0],ey=b[1]-a[1];
      let t=((px-a[0])*ex+(py-a[1])*ey)/(ex*ex+ey*ey);t=t<0?0:t>1?1:t;const dx=px-a[0]-ex*t,dy=py-a[1]-ey*t,dd=dx*dx+dy*dy;if(dd<best){best=dd;bx=dx;by=dy}
      if((a[1]>py)!==(b[1]>py)&&px<a[0]+ex*(py-a[1])/ey)ins=!ins}
    let mx=0,my=0;if(ins){const rx=px-CX,ry=py-CY;
      for(const f of F){const ax=f[0][0]-CX,ay=f[0][1]-CY,qx=f[1][0]-CX,qy=f[1][1]-CY;if(ax*ry-ay*rx>=0&&rx*qy-ry*qx>=0){mx=f[3]*.5;my=f[4]*.5;break}}
      const dist=Math.sqrt(best)||1;if(dist<B){const m=Math.pow(1-dist/B,2)*.6/dist;mx+=bx*m;my+=by*m}
      const l=Math.hypot(mx,my);if(l>1){mx/=l;my/=l}}
    const o=(j*W+i)*4;d[o]=128+127*mx;d[o+1]=128+127*my;d[o+2]=128;d[o+3]=255}
  x.putImageData(im,0,0);return c.toDataURL('image/png')}
function glassify(card){if(!LIQUID)return;const uri=lensMap();card.querySelectorAll('.glass[data-lg]').forEach(g=>{const id=g.dataset.lg;
  const fe=card.querySelector('#'+id+' feImage');fe.setAttribute('href',uri);fe.setAttributeNS('http://www.w3.org/1999/xlink','xlink:href',uri);
  g.style.backdropFilter='url(#'+id+') saturate(1.25)'})}

/* ---------- the card ---------- */
const GEM='<span class="d-g"><svg viewBox="0 0 24 24"><path d="M6 4h12l4 6-10 11L2 10z"/><path d="M2 10h20M9 4l-2 6 5 11 5-11-2-6"/></svg></span>';
let BITS='';{for(let r=0;r<60;r++){let l='';for(let c=0;c<112;c++)l+=Math.random()<.5?'0':'1';BITS+=l+'\n'}}
const note=s=>{s=esc(s);s=s.charAt(0).toUpperCase()+s.slice(1);return s.replace(/\d(?:[\d:.,]|\s?h\s?(?=\d))*\d|\d/,m=>'<b>'+m+'</b>')};
const ico=p=>'<img class="ico" src="'+PUB+'/pov/icons/'+encodeURIComponent(p.id)+'.webp" alt="'+esc(p.name)+'" loading="eager">';
const BAN='<svg class="mk" aria-hidden="true"><use href="#banana"/></svg>';
function cardHTML(d,print){const t=d.labels,lang=d.lang,num=n=>Number(n).toLocaleString(t.numloc||'en-US');
  const vars=FONT[lang]?'--cf-d:'+fam(lang,'d')+';--cf-b:'+fam(lang,'b')+';--cf-m:'+(/^(ar|hi|th)$/.test(lang)?fam(lang,'b'):'var(--f-m),'+fam(lang,'b')):'';
  const rows1=d.top.map(p=>'<div class="d-r">'+ico(p)+'<div class="d-x"><div class="d-n">'+esc(p.name)+'</div><div class="d-s">'+esc(p.sub)+'</div></div><span class="d-p">'+(p.share?p.share+'%':'')+'</span></div>').join('');
  const rows2=d.gems.map(p=>'<div class="d-r">'+ico(p)+'<div class="d-x"><div class="d-n">'+esc(p.name)+'</div><div class="d-s">'+esc(p.sub)+'</div></div>'+GEM+'</div>').join('');
  const best2=d.bestTool?'<span class="q-c" dir="ltr">'+BAN+'<b>'+esc(d.bestTool)+'</b></span>':'';
  return '<article class="card p-'+print+'" lang="'+esc(lang)+'" dir="'+(d.rtl?'rtl':'ltr')+'" style="'+vars+'" aria-label="'+esc(t.badge)+'">'+
'<div class="c-bin" aria-hidden="true">'+BITS+'</div>'+
'<section class="c-left">'+
 '<header class="c-brand">'+BAN+'<span class="c-wm">warhol.trade</span><span class="c-badge">'+esc(t.badge)+'<svg class="cr" viewBox="0 0 64 48" aria-hidden="true"><use href="#crown"/></svg></span></header>'+
 '<h2 class="c-name" data-fs="104">'+esc(d.name)+'</h2>'+
 '<p class="c-meta"><span>'+esc(d.handle)+'</span><span>No. '+esc(d.no)+'</span><span>'+esc(d.date)+'</span></p>'+
 '<div class="c-radar"><h3>'+esc(t.map)+(d.estimated?' <small>· '+esc(t.estimate||'≈')+'</small>':'')+'</h3>'+radar()+
  t.sk.map((s,i)=>'<div class="ax a'+i+'" data-fs="16.5"><i class="ski" style="--k:'+i+'"></i><span>'+esc(i===0?s.replace('\n',' '):s)+'</span></div>').join('')+
 '</div><div class="mobile-skills"><strong>'+esc(t.map)+(d.estimated?' <small>· '+esc(t.estimate||'≈')+'</small>':'')+'</strong>'+t.sk.map((label,i)=>'<div><span>'+esc(label.replace(/\s+/g,' '))+'</span><meter aria-label="'+esc(label)+'" min="0" max="100" value="'+Math.round(d.scores[i]*100)+'"></meter></div>').join('')+'</div></section>'+
'<section class="c-right">'+
 '<div class="c-cbti"><img class="pic" src="'+PUB+'/pov/types/'+encodeURIComponent(d.type.img)+'.webp" alt="'+esc(d.type.code)+'"><div class="cb-t"><div class="cb-lab"><span>'+esc(t.pers)+'</span><i>VBTI</i></div><h3 class="cb-name" data-fs="26">'+esc(d.type.name)+'</h3><div class="cb-code" data-fs="72">'+esc(d.type.code)+'</div><p class="cb-tag" data-fs="15.5">'+esc(d.type.line)+'</p></div></div>'+
 '<div class="c-pay"><div class="pay-top"><span>'+esc(t.sal)+'</span><span class="ch">USDC</span></div>'+
  '<div class="pay-n"><b data-fs="74" data-count="'+d.pay+'">'+(d.pay==null?'—':'$'+num(d.pay))+'</b><small>'+(d.pay==null?'':esc(t.per))+'</small></div>'+
  '<div class="pay-role"><span>'+esc(t.rl)+'</span><b data-fs="25">'+esc(d.role)+'</b></div></div>'+
 '<div class="c-q"><div class="q-h"><img src="'+PUB+'/pov/brand/search.webp" alt=""><h4 data-fs="18">'+esc(t.q1t)+'</h4></div><p class="q-b topic" data-fs="34">'+esc(d.topic)+'</p>'+(d.topicNote?'<span class="q-c">'+note(d.topicNote)+'</span>':'')+'</div>'+
 '<div class="c-q"><div class="q-h"><img src="'+PUB+'/pov/brand/check.webp" alt=""><h4 data-fs="18">'+esc(t.q2t)+'</h4></div><p class="q-b" data-fs="18">'+esc(d.best)+'</p>'+best2+'</div>'+
 '<div class="c-q"><div class="q-h"><img src="'+PUB+'/pov/brand/bolt.webp" alt=""><h4 data-fs="18">'+esc(t.q3t)+'</h4></div><p class="q-b" data-fs="18">'+esc(d.dumbest)+'</p>'+(d.dumbestNote?'<span class="q-c">'+note(d.dumbestNote)+'</span>':'')+'</div>'+
 '<div class="c-d"><h4 data-fs="19">'+esc(t.d1t)+'</h4>'+(rows1||'<p>—</p>')+'</div>'+
 '<div class="c-d"><h4 data-fs="19">'+esc(t.d2t)+'</h4>'+(rows2||'<p>—</p>')+'</div>'+
 '<footer class="c-foot"><span data-fs="15">'+esc(t.foot).replace('{c}','<b>'+num(d.chats)+'</b>').replace('{t}','<b>'+num(d.calls)+'</b>')+'</span><div><span data-fs="16">'+esc(t.cta)+'</span><b>warhol.trade</b></div></footer>'+
'</section></article>'}
function fit(card){
  if(!card)return;
  const down=(el,over,min)=>{if(!el)return;let fs=+el.dataset.fs;el.style.fontSize='';const lim=fs*min;while(over()&&fs>lim){fs-=.5;el.style.fontSize=fs+'px'}};
  const tall=b=>()=>b.scrollHeight>b.clientHeight+1,wide=b=>()=>b.scrollWidth>b.clientWidth+1;
  const q=s=>card.querySelector(s),qa=s=>[...card.querySelectorAll(s)];
  down(q('.c-name'),wide(q('.c-name')),.5);
  const cb=q('.cb-t'),code=q('.cb-code');down(code,()=>code.scrollWidth>cb.clientWidth+1,.55);down(q('.cb-tag'),tall(cb),.8);down(q('.cb-name'),tall(cb),.72);
  qa('.q-h h4').forEach(h=>down(h,()=>h.offsetHeight/parseFloat(getComputedStyle(h).lineHeight)>2.3,.78));
  qa('.q-b').forEach(b=>down(b,()=>tall(b)()||wide(b)(),.66));
  const pay=q('.c-pay');down(q('.pay-n b'),wide(q('.pay-n')),.7);down(q('.pay-role b'),tall(pay),.7);
  qa('.c-d h4').forEach(h=>down(h,wide(h),.74));
  qa('.ax').forEach(a=>down(a,wide(a),.78));
  const src=q('.c-foot>span'),cta=q('.c-foot div span'),cut=()=>src.scrollWidth>src.clientWidth+1;down(src,cut,.84);down(cta,cut,.84);
  const role=q('.pay-role b');down(role,()=>role.scrollHeight>role.clientHeight+3,.8)}
function countUp(card){const b=card.querySelector('[data-count]');if(!b||D.pay==null||matchMedia('(prefers-reduced-motion:reduce)').matches)return;const to=+b.dataset.count,t0=performance.now();
  const locale=D.labels.numloc||D.lang;
  const step=n=>{const k=Math.min(1,(n-t0)/800),e=1-Math.pow(1-k,3);b.textContent='$'+Math.round(to*e).toLocaleString(locale);if(k<1)requestAnimationFrame(step)};requestAnimationFrame(step)}

/* ---------- mounting ---------- */
let D=null,PRINT='paper',RATIO='16:9';
const FORMATS=${JSON.stringify(POV_FORMATS)};
const shareUrl=()=>PUB+'/c/'+D.id+'?print='+PRINT;
const imageUrl=()=>PUB+'/c/'+D.id+'/image.png?print='+PRINT+'&ratio='+encodeURIComponent(RATIO);
function shareLinks(){
  $('#x').href='https://x.com/intent/post?text='+encodeURIComponent(D.type.code+', '+String(D.type.name).replace('\n',' ')+'. '+D.labels.cta+' @WarholTrade')+'&url='+encodeURIComponent(shareUrl());
  $('#li').href='https://www.linkedin.com/sharing/share-offsite/?url='+encodeURIComponent(shareUrl());
}
// tapping the card saves the image (in the chat and on the shared page); Expand stays for full screen
document.getElementById('frame').addEventListener('click',e=>{if(document.documentElement.classList.contains('shot')||e.target.closest('#expanded'))return;e.preventDefault();e.stopPropagation();if(D)$('#save').click()},true);
function expand(){
  if(!D)return;
  if(!EMBED){openLink(shareUrl()+'#expanded');return}
  const dialog=$('#expanded');
  if(dialog.open)return;
  dialog.showModal();
  // Move the existing drawing so the SVG filters and IDs stay unique.
  $('#zoom-surface').append($('#frame'));
  $('#frame').tabIndex=-1;
  $('#frame').removeAttribute('role');
  $('#close').focus();
}
$('#expanded').addEventListener('close',()=>{
  $('.cw').prepend($('#frame'));
  $('#frame').tabIndex=0;
  $('#frame').setAttribute('role','button');
  $('#expand').focus();
});
$('#close').addEventListener('click',()=>$('#expanded').close());
$('#expand').addEventListener('click',expand);
$('#frame').addEventListener('click',()=>{if(!$('#expanded').open)expand()});
$('#frame').addEventListener('keydown',e=>{
  if(!$('#expanded').open&&(e.key==='Enter'||e.key===' ')){e.preventDefault();expand()}
});
const SHOT=new URLSearchParams(location.search).has('shot');if(SHOT)document.documentElement.classList.add('shot');
function draw(animate){if(SHOT)animate=false;const fr=$('#frame');
  fr.classList.toggle('poster-mode',RATIO!=='16:9');
  if(RATIO!=='16:9'){
    const poster=new Image();poster.id='poster';poster.alt=[D.name,D.type.name,D.type.line,D.role].join(' · ');
    [poster.width,poster.height]=FORMATS[RATIO];poster.src=imageUrl();poster.onload=size;fr.replaceChildren(poster);size();return;
  }
SK=D.scores.slice(0,5);fr.innerHTML=cardHTML(D,PRINT);fr.style.setProperty('--z',fr.clientWidth/1600);
  const card=$('.card',fr);if(animate){card.classList.add('in');countUp(card)}glassify(card);fit(card);document.fonts.ready.then(()=>fit(card));setTimeout(()=>{fit(card);size()},900);size()}
async function show(d,animate){D=d;const requested=EMBED && new URLSearchParams(location.search).get('print');PRINT=['paper','banana','ink'].includes(requested)?requested:(d.print||'paper');document.documentElement.lang=d.lang;
  const ratio=EMBED && new URLSearchParams(location.search).get('ratio');
  RATIO='16:9';
  $('#frame').classList.remove('sk');
  const t=d.labels;$('#x').lastChild.textContent=t.sh;
  shareLinks();
  $('#expand span').textContent=t.ex;
  $('#frame').setAttribute('aria-label',t.ex);
  $('#frame').setAttribute('role','button');
  $('#frame').tabIndex=0;
  $$('.prints input').forEach(i=>{i.checked=i.value===PRINT});
  void loadFont(d.lang,[d.type.name,d.type.line,d.topic,d.best,d.dumbest,d.role,...Object.values(t).flat()].join('')).then(()=>{if(D===d)fit($('#frame .card'))});
  $('#save span').textContent=t.sv;$('#bar').hidden=false;draw(animate);if(EMBED&&location.hash==='#expanded')expand()}
new ResizeObserver(()=>{const fr=$('#frame');fr.style.setProperty('--z',fr.clientWidth/1600);size()}).observe($('#frame'));
$$('.prints input').forEach(i=>i.addEventListener('change',()=>{PRINT=i.value;if(D){shareLinks();draw(false)}}));

for(const id of ['x','li']) $('#'+id).addEventListener('click',e=>{if(!EMBED){e.preventDefault();openLink(e.currentTarget.href)}});

// Save image downloads the server's pixel-exact picture of the card (the same one shared links show), which works on
// every phone browser; in a chat, the host opens the download link.
// the moment someone shares, have the link preview for this print drawn, so X and LinkedIn find it ready
['#x','#li'].forEach(sel=>$(sel).addEventListener('pointerdown',()=>{if(D)new Image().src=PUB+'/c/'+D.id+'/image.png?print='+PRINT+'&ratio=1.91%3A1'}));
// Save image. On phones: the system share sheet with the picture attached ("Save Image" puts it in Photos);
// where an app blocks that, the picture opens here to press-and-hold and save. On computers: a normal download.
let HOSTCAPS={};
// inside a chat app, ask the app itself to save the file (MCP Apps ui/download-file): cards cannot download on their own
async function hostDownload(url,name){
  if(EMBED||!HOSTCAPS.downloadFile)return false;
  const blob=await (await fetch(url)).blob();
  const b64=await new Promise((res,rej)=>{const fr=new FileReader();fr.onload=()=>res(String(fr.result).split(',')[1]);fr.onerror=rej;fr.readAsDataURL(blob)});
  const r=await request('ui/download-file',{contents:[{type:'resource',resource:{uri:url,mimeType:'image/png',blob:b64,name}}]});
  return !(r&&r.isError);
}
function saveSheet(url){
  let o=document.getElementById('save-sheet');
  if(!o){o=document.createElement('div');o.id='save-sheet';o.innerHTML='<div class="ss-in"><img alt="Your Warhol card"><p>Press and hold the image, then tap <b>Save to Photos</b>.</p><button type="button">Done</button></div>';document.body.append(o);
    o.addEventListener('click',e=>{if(e.target===o||e.target.tagName==='BUTTON')o.remove()})}
  o.querySelector('img').src=url;
}
$('#save').addEventListener('click',async()=>{
  const url=PUB+'/c/'+D.id+'/image.png?ratio=16%3A9&print='+PRINT, name='warhol-'+D.id+'-'+PRINT+'.png';
  // in a chat app: the app's own download (native save on phones and computers) comes first
  if(!EMBED){
    $('#save-status').textContent='Preparing your image…';
    try{ if(await hostDownload(url,name)){$('#save-status').textContent='Saved';setTimeout(()=>{$('#save-status').textContent=''},3000);return} }catch{}
    $('#save-status').textContent='';
  }
  if(matchMedia('(pointer:coarse)').matches){
    $('#save-status').textContent='Preparing your image…';
    try{
      const blob=await (await fetch(url)).blob();const file=new File([blob],name,{type:'image/png'});
      if(navigator.canShare&&navigator.canShare({files:[file]})){$('#save-status').textContent='';await navigator.share({files:[file],title:'My Warhol card'});return}
    }catch(e){if(e&&e.name==='AbortError'){$('#save-status').textContent='';return}}
    $('#save-status').textContent='';if(!EMBED){openLink(url);return}saveSheet(url);return;
  }
  // computers: fetch the picture and save it as a local file, so it lands in Downloads without leaving the page
  $('#save-status').textContent='Preparing your image…';
  try{
    const blob=await (await fetch(url)).blob();const href=URL.createObjectURL(blob);
    const a=document.createElement('a');a.href=href;a.download=name;document.body.append(a);a.click();a.remove();
    setTimeout(()=>URL.revokeObjectURL(href),10000);$('#save-status').textContent='Saved to your Downloads';
  }catch{ $('#save-status').textContent=''; openLink(url+'&download=1') }
  setTimeout(()=>{$('#save-status').textContent=''},4000);
});

/* ---------- MCP Apps bridge (the public page has the payload inline and no host) ---------- */
const EMBED=document.getElementById('pov-data');
let nextId=1;const pending=new Map();
function send(m){window.parent.postMessage(m,'*')}
function request(method,params){const id=nextId++;send({jsonrpc:'2.0',id,method,params});return new Promise((res,rej)=>{pending.set(id,{res,rej});setTimeout(()=>{if(pending.has(id)){pending.delete(id);rej(new Error('No answer'))}},30000)})}
function notify(method,params){send({jsonrpc:'2.0',method,params})}
function size(){if(EMBED)return;const h=Math.ceil(document.body.scrollHeight);notify('ui/notifications/size-changed',{width:document.documentElement.clientWidth,height:h})}
function openLink(url){request('ui/open-link',{url}).catch(()=>window.open(url,'_blank'))}
function receiveCard(output){
  if(output?.view==='pov'&&output.card&&(!D||output.card.id!==D.id))show(output.card,true);
}
if(EMBED){show(JSON.parse(EMBED.textContent),true)}else{
  receiveCard(window.openai?.toolOutput);
  window.addEventListener('openai:set_globals',e=>receiveCard(e.detail?.globals?.toolOutput));
  window.addEventListener('message',e=>{const m=e.data;if(e.source!==window.parent||!m||m.jsonrpc!=='2.0')return;
    if(m.id!=null&&pending.has(m.id)){const p=pending.get(m.id);pending.delete(m.id);m.error?p.rej(m.error):p.res(m.result);return}
    if(m.method==='ui/notifications/tool-result')receiveCard(m.params?.structuredContent)});
  request('ui/initialize',{appInfo:{name:'Warhol Agent POV',version:'1.0.0'},appCapabilities:{},protocolVersion:'2026-01-26'}).then(r=>{HOSTCAPS=(r&&r.hostCapabilities)||{};notify('ui/notifications/initialized',{});size()}).catch(()=>{});
}
`;

function page(publicUrl: string, opts: { data?: unknown; title?: string; meta?: string; hero?: string; after?: string } = {}): string {
  const pub = publicUrl.replace(/\/$/, "");
  const data = opts.data ? `<script type="application/json" id="pov-data">${JSON.stringify(opts.data).replace(/</g, "\\u003c")}</script>` : "";
  const standalone = Boolean(opts.data);
  return `<!doctype html>
<html lang="en" data-pub="${pub}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
${opts.meta ?? ""}
${opts.title ? `<title>${opts.title}</title>` : ""}
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Outfit:wght@400;500;600;700&family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500;700&display=swap" rel="stylesheet">
<style>
:root{color-scheme:light;--paper:#fff;--ink:#1e1e1e;--banana:#ffc800;--banana-ink:#f5b400;--royal:#0515ce;--terra:#c56b4f;
--line:#ebebeb;--line2:#d6d6d6;--muted:#6b6b6b;--faint:#8a8a8a;--sunk:#f5f5f5;--term:#121212;--ok:#0ba05f;
--f-d:"Outfit","Helvetica Neue",Arial,sans-serif;--f-b:"Inter",ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif;--f-m:"JetBrains Mono",ui-monospace,Menlo,monospace;
--mask:url("${MASK_URI}");--mask-r:url("${MASK_R_URI}")}
*{box-sizing:border-box;min-width:0}
html,body{margin:0;background:${standalone ? "#f5f5f5" : "transparent"};color:var(--ink);font:15px/1.5 var(--f-b)}
${standalone ? "body{min-height:100vh;padding:0 clamp(10px,3vw,40px) 48px}main{width:min(100%,1200px);margin:0 auto}" : "body{overflow:hidden}"}
[hidden]{display:none!important}
svg.ic{width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round;flex:none}
${CARD_CSS}
img.ico{display:block;flex:none;width:var(--s,44px);height:var(--s,44px);border-radius:50%;object-fit:cover;background:none}
img.pic{display:block;flex:none;object-fit:cover;background:#fff}
.ski{background-image:url("${pub}/pov/skills.webp")}
#frame{width:100%;aspect-ratio:16/9;overflow:hidden;border-radius:12px;cursor:pointer}
#frame .card{zoom:var(--z)}
#expanded{box-sizing:border-box;margin:auto;width:100vw;height:100dvh;max-width:none;max-height:none;border:0;padding:12px;background:#161616;color:white}
#expanded[open]{display:flex;flex-direction:column;align-items:stretch;gap:8px}
#expanded::backdrop{background:#161616}
#close{align-self:flex-end;width:44px;height:44px;border-radius:50%;border:1px solid #777;background:#222;color:white;font-size:26px;cursor:pointer}
#zoom-surface{flex:1;min-height:0;overflow:auto;align-content:safe center;overscroll-behavior:contain}
#zoom-surface #frame{width:clamp(1040px,min(100%,calc((100dvh - 76px) * 1.77778)),1600px);margin:auto}
/* small screens: the whole card always fits; an upright phone turns it sideways to use the full screen */
@media(max-width:1100px){#zoom-surface #frame{width:min(100%,calc((100dvh - 76px) * 1.77778))}}
@media(max-width:620px) and (orientation:portrait){
  #zoom-surface{position:relative;overflow:hidden}
  #zoom-surface #frame{position:absolute;left:50%;top:50%;margin:0;width:min(calc(100dvh - 90px),calc((100vw - 24px) * 1.77778));transform:translate(-50%,-50%) rotate(90deg)}
}
#frame:focus-visible,.cb:focus-visible,#close:focus-visible{outline:3px solid #546fff;outline-offset:3px}
@media(prefers-reduced-motion:reduce){.card.in *{animation:none!important}}
@media(pointer:coarse){.cb{min-height:44px}.cb.sq{width:44px}.prints{gap:10px}.prints label{width:32px;height:32px}}

.mobile-skills{display:none}
#poster{display:block;width:100%;height:auto;border-radius:12px}
#format{font:inherit;padding:4px 8px;border:1px solid var(--line2);border-radius:8px;background:var(--paper);color:var(--ink);min-height:34px}
html{-webkit-text-size-adjust:100%;text-size-adjust:100%}
html.shot body{padding:0!important;margin:0;display:block!important;min-height:0!important;background:transparent!important;overflow:hidden}
html.shot main{width:1600px!important;margin:0}
html.shot #frame{width:1600px!important;height:900px;border-radius:0}
html.shot .card{border-radius:0!important;box-shadow:none!important}
html.shot .cbar,html.shot .cta{display:none!important}
#save-sheet{position:fixed;inset:0;z-index:50;background:rgba(0,0,0,.82);display:grid;place-items:center;padding:16px}
#save-sheet .ss-in{max-width:min(96vw,900px);text-align:center;color:#fff;font:15px/1.4 var(--f-b)}
#save-sheet img{display:block;width:100%;height:auto;border-radius:12px;-webkit-touch-callout:default;user-select:auto}
#save-sheet p{margin:12px 0}
#save-sheet button{height:44px;padding:0 22px;border-radius:999px;border:0;background:var(--banana);color:var(--ink);font-weight:700}
#frame.poster-mode{aspect-ratio:auto}
/* Phones show the very same 16:9 card, scaled down as a whole (zoom), never reflowed. */
@media(max-width:620px){
  .cbar .sp{margin-inline-start:0;flex-wrap:wrap}
}

button{font:inherit;cursor:pointer}
.cta{display:inline-flex;align-items:center;gap:8px;margin-top:14px;font-weight:600;color:var(--ink)}
/* the shared-card page: a viewer should leave wanting their own card */
.lp-h{display:flex;align-items:center;justify-content:space-between;margin:0 auto;padding:14px 0}
.lp-logo{display:flex;align-items:center;gap:8px;font:700 20px/1 var(--f-d);color:var(--ink);text-decoration:none}
.lp-logo img{width:30px;height:30px}
.lp-btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;height:42px;padding:0 18px;border-radius:999px;background:var(--ink);color:#fff;font:600 15px/1 var(--f-b);text-decoration:none;white-space:nowrap}
.lp-btn.y{background:var(--banana);color:var(--ink);height:56px;padding:0 28px;font-size:17px}
.lp-btn.y:hover{background:#ffd633}
.lp-hero{margin:8px auto 18px}
.lp-hero h1{font:700 clamp(26px,4.4vw,48px)/1.08 var(--f-d);letter-spacing:-.03em;margin:0;text-wrap:balance}
.lp-hero h1 em{font-style:normal;background:var(--banana);padding:0 .18em;border-radius:.18em;box-decoration-break:clone;-webkit-box-decoration-break:clone}
.lp-hero p{margin:8px 0 0;font-size:clamp(15px,2vw,18px);color:var(--muted)}
.lp-get{margin:34px auto 0;display:grid;gap:18px;padding:28px;border-radius:20px;background:#fff;box-shadow:inset 0 0 0 1px var(--line)}
.lp-get h2{font:700 clamp(22px,3vw,32px)/1.1 var(--f-d);letter-spacing:-.02em;margin:0}
.lp-get ol{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(3,1fr);gap:10px}
.lp-get li{display:flex;gap:10px;align-items:flex-start;font-size:14.5px;color:var(--muted)}
.lp-get li b{display:grid;place-items:center;flex:none;width:26px;height:26px;border-radius:50%;background:var(--banana);color:var(--ink);font:700 13px/1 var(--f-d)}
.lp-row{display:flex;flex-wrap:wrap;gap:12px;align-items:center}
.lp-sub{font-size:13px;color:var(--faint)}
.lp-chars{display:flex;align-items:center;gap:14px;flex-wrap:wrap;text-decoration:none;color:var(--ink)}
.lp-chars span{display:flex}
.lp-chars img{width:46px;height:46px;border-radius:12px;background:#fff;box-shadow:0 0 0 2px #f5f5f5;margin-right:-10px;object-fit:cover}
.lp-chars b{font:600 15px/1.3 var(--f-b);text-decoration:underline;text-underline-offset:3px}
.lp-tap{display:block;font-size:12.5px;color:var(--faint);text-align:center;margin:8px 0 0}
@media(max-width:620px){.lp-get{padding:20px}.lp-get ol{grid-template-columns:1fr}.lp-btn.y{width:100%}.lp-tap{display:block}.lp-hide-sm{display:none}}
html.shot .lp-h,html.shot .lp-hero,html.shot .lp-get,html.shot .lp-tap{display:none!important}
/* desktop: a comfortable card size, not wall-to-wall; header, headline and the get-your-card box line up with it */
body>main.cw,.lp-h,.lp-hero,.lp-get{max-width:1000px;margin-left:auto;margin-right:auto}
html.shot body>main.cw{max-width:none}
</style></head><body>
${SPRITE}
${opts.hero ?? ""}
<main class="cw">
<div id="frame" class="frame sk"><span role="status">Loading card…</span></div>
<div class="cbar" id="bar" hidden>
 <a class="cb pri" id="x" target="_blank" rel="noopener" href="https://x.com/WarholTrade"><svg viewBox="0 0 24 24" fill="currentColor"><path d="M17.5 3h3.2l-7 8 8.2 10h-6.4l-5-6.2L4.9 21H1.7l7.5-8.6L1.3 3h6.6l4.5 5.7zm-1.1 16.1h1.8L7.1 4.8H5.2z"/></svg>Share on X</a>
 <a class="cb sq" id="li" target="_blank" rel="noopener" aria-label="Share on LinkedIn" title="Share on LinkedIn" href="https://www.linkedin.com/"><svg viewBox="0 0 24 24" fill="currentColor"><path d="M4.98 3.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5zM3 9.75h4V21H3zM9.5 9.75h3.8v1.6h.06c.53-.95 1.83-1.95 3.77-1.95 4.03 0 4.87 2.5 4.87 5.9V21h-4v-5.1c0-1.3-.02-2.95-1.9-2.95s-2.2 1.4-2.2 2.85V21h-4z"/></svg></a>
 <button class="cb" id="save" type="button"><svg class="ic" aria-hidden="true" viewBox="0 0 24 24"><path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M5 19h14"/></svg><span>Save image</span></button>
 <button class="cb" id="expand" type="button"><svg class="ic" aria-hidden="true" viewBox="0 0 24 24"><path d="M9 4H4v5M15 4h5v5M9 20H4v-5M15 20h5v-5"/></svg><span>Expand</span></button><span id="save-status" role="status"></span>
 <div class="sp"><div class="prints" role="radiogroup" aria-label="Print">${["paper", "banana", "ink"].map((p) => `<label class="sw-${p}" title="${p}"><input type="radio" name="print" value="${p}" aria-label="${p} print"></label>`).join("")}</div></div>
</div>
${standalone ? '<p class="lp-tap">Tap the card to save the image</p>' : ""}
</main>
${opts.after ?? ""}
<dialog id="expanded" aria-label="Agent POV"><button id="close" aria-label="Close" type="button">×</button><div id="zoom-surface"></div></dialog>
${data}
<script>${SCRIPT}</script>
</body></html>`;
}

/** The MCP App the agent_pov tool renders in. */
export const povWidgetHtml = (publicUrl: string) => page(publicUrl);
export const POV_URI = `ui://warhol/pov-${createHash("sha256").update(page("x")).digest("hex").slice(0, 10)}.html`;
/** The public page for one card (warhol.trade/c/<id>). */
const attr = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export function povPublicHtml(publicUrl: string, card: Record<string, unknown> & { name?: string; type?: { code?: string; name?: string; line?: string } }, query = new URLSearchParams()) {
  const title = [card.name, card.type?.name, "Warhol Agent POV"].filter(Boolean).join(" · ");
  const description = card.type?.line ?? "Warhol Agent POV card";
  const print = printOf(query.get("print"), printOf(card.print));
  const pageUrl = new URL("/c/" + encodeURIComponent(String(card.id)), publicUrl);
  pageUrl.search = new URLSearchParams({ print }).toString();
  const image = new URL(pageUrl.pathname + "/image.png", publicUrl);
  image.search = new URLSearchParams({ print, ratio: "1.91:1" }).toString();
  const tags = {
    "og:type":"website","og:site_name":"Warhol","og:url":pageUrl.href,"og:title":title,"og:description":description,
    "og:image":image.href,"og:image:type":"image/png","og:image:width":"1200","og:image:height":"630","og:image:alt":title,
    "twitter:card":"summary_large_image","twitter:title":title,"twitter:description":description,"twitter:image":image.href,"twitter:image:alt":title,
  };
  const meta = Object.entries(tags).map(([k,v]) => `<meta ${k.startsWith("og:") ? "property" : "name"}="${k}" content="${attr(v)}">`).join("\n");
  const first = String(card.name ?? "").trim();
  const who = !first || /^anon$/i.test(first) ? "This trader’s AI" : `${attr(first.split(/\s+/)[0])}’s AI`;
  const typeName = attr(card.type?.name ?? "trader");
  // viewers start on the landing page: it explains Warhol and gets them to add it to Claude or ChatGPT first
  const join = `${publicUrl.replace(/\/$/, "")}/?from=card`;
  const faces = ["alfa","stop","arb","100x","3am","agi","wtf","lmao","404","15m"].map((f) => `<img src="/pov/types/${f}.webp" alt="" loading="lazy">`).join("");
  const hero = `<header class="lp-h"><a class="lp-logo" href="/"><img src="/brand/mark-light.svg" alt="">Warhol</a><a class="lp-btn" href="${join}">Get your card</a></header>
<section class="lp-hero"><h1>${who} sees them as <em>${typeName}</em>.</h1><p>What does your AI think of you? Get your own card in a minute, free.</p></section>`;
  const after = `<section class="lp-get"><h2>Get your own card</h2>
<ol><li><b>1</b><span>Add Warhol to Claude or ChatGPT. Free, one click.</span></li><li><b>2</b><span>Sign in when it asks: Google, X, email or a Solana wallet.</span></li><li><b>3</b><span>Ask “make my Warhol crypto card”. Your AI fills it from what it knows about you.</span></li></ol>
<div class="lp-row"><a class="lp-btn y" href="${join}">Get your card, free</a><span class="lp-sub">Warhol is a crypto wallet your AI can use, inside limits you set.</span></div>
<a class="lp-chars" href="/docs/card"><span>${faces}</span><b>100 characters. Which one are you?</b></a></section>`;
  return page(publicUrl, { data: card, title: attr(title), meta, hero, after });
}

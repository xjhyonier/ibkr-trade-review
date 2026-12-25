/* IBKR 交易择时复盘 · 前端（读 data/bundle.js 的 window.IBKR_DATA） */
const D = window.IBKR_DATA;
if(!D){document.body.innerHTML='<p style="padding:40px">数据未加载，请确认 data/bundle.js 存在。</p>';}
const UP='#e0453a', DOWN='#12924a', BLUE='#2563eb', GRID='#eceff3', INK='#1f2329', MUTED='#6b7280';
const fmt=(x,n=2)=> (x==null||x===''? '—':Number(x).toFixed(n));
// K线分钟索引：0 = 09:30 EST，390 = 16:00 EST
const minToHHMM=idx=>{const t=9*60+30+idx;return String(Math.floor(t/60)).padStart(2,'0')+':'+String(t%60).padStart(2,'0');};
const sign=x=> (x>0?'+':'')+fmt(x);
const money=x=> (x<0?'-$':'$')+fmt(Math.abs(x));
const S=D.summary||{};
const DAYS=D.days||[];

// 顶部元信息
document.getElementById('hdrMeta').innerHTML=
  '数据更新：'+(D.ingest_log&&D.ingest_log.length?D.ingest_log[D.ingest_log.length-1].ts:'—')+
  '<br/>覆盖 '+DAYS.length+' 个交易日 · '+Object.keys(D.bars||{}).length+' 个标的';

// KPI
document.getElementById('k0').textContent=S.days||DAYS.length;
document.getElementById('k0s').textContent=(DAYS[0]||'')+' ~ '+(DAYS[DAYS.length-1]||'');
document.getElementById('k1').textContent=S.total_aligned||0;
document.getElementById('k1s').textContent='总成交 '+(S.total_trades||0)+' · 未对齐 '+(S.uncovered||0);
document.getElementById('k2').textContent=S.chase||0;
document.getElementById('k2s').textContent='低吸/高抛仅 '+(S.fade||0)+' 笔 · 中位 '+(S.neutral||0);
document.getElementById('k3').textContent=(S.fwd&&S.fwd['5']?S.fwd['5'].win_rate:'—')+'%';
document.getElementById('k3s').textContent='1/15/30分 '+
  [S.fwd&&S.fwd['1'],S.fwd&&S.fwd['15'],S.fwd&&S.fwd['30']].map(x=>x?x.win_rate+'%':'—').join(' / ');
const k4=document.getElementById('k4');
k4.textContent=money(S.tail?S.tail.realized:0);
k4.className='v '+(S.tail&&S.tail.realized>=0?'red':'green');
document.getElementById('k4s').textContent=(S.tail?S.tail.count:0)+' 笔 · 佣金 $'+fmt(S.tail?S.tail.comm:0);
const k5=document.getElementById('k5');
k5.textContent=money(S.total_realized||0);
k5.className='v '+(S.total_realized>=0?'red':'green');
document.getElementById('k5s').textContent='佣金 $'+fmt(S.total_comm||0);

// 视图切换
document.querySelectorAll('.nv').forEach(b=>{
  b.onclick=()=>{
    document.querySelectorAll('.nv').forEach(x=>x.classList.remove('on'));
    b.classList.add('on');
    document.querySelectorAll('.view').forEach(v=>v.style.display='none');
    document.getElementById('view-'+b.dataset.view).style.display='';
    if(b.dataset.view==='chart')renderChart();
    if(b.dataset.view==='stats')renderStats();
  };
});

// 动态补充标的下拉（SPY/SPX 已在 HTML 固定，其余动态加入）
const proxies=Object.keys(D.bars||{}).filter(p=>p!=='SPY'&&p!=='SPX');
if(proxies.length){
  const sel=document.getElementById('proxySel');
  proxies.forEach(p=>{const o=document.createElement('option');o.value=p;o.textContent=p;sel.appendChild(o);});
}

// 标的组：SPXW/XSP 归 SPX（标普500指数期权），SPY 独立（标普500 ETF 期权）
function groupOf(t){
  const u=t.symbol.split(' ')[0];
  if(u==='SPXW'||u==='XSP'||u==='SPX')return 'SPX';
  return u;
}
// ALL 视图主图用 SPY（价格轴）；SPX 组切换时主图用 ^GSPC 指数 1分K（点位与 SPXW/XSP 行权价一致）
function barKeyOf(g){return g==='ALL'?'SPY':g;}

// 按日期 × 标的组归集成交（SPY 与 SPX 各自独立统计）
const tradesByDay={};
const tradesByGroup={};
(D.trades||[]).forEach(t=>{
  t.grp=groupOf(t);
  (tradesByDay[t.date]=tradesByDay[t.date]||[]).push(t);
  (tradesByGroup[t.grp]=tradesByGroup[t.grp]||{});
  (tradesByGroup[t.grp][t.date]=tradesByGroup[t.grp][t.date]||[]).push(t);
});

// FIFO 双向配对：平仓挂对应开仓(entryLots)，开仓也挂对应平仓(exitLots)
// 用全量成交（含盘前/盘后未对齐的 uncovered）按合约分组、时间升序配对
(function buildPairs(){
  const all=(D.trades||[]).concat(D.uncovered||[]);
  all.forEach(t=>{t.grp=groupOf(t);});
  const bySym={};
  all.forEach(t=>{(bySym[t.symbol]=bySym[t.symbol]||[]).push(t);});
  Object.keys(bySym).forEach(sym=>{
    const list=bySym[sym].slice().sort((a,b)=>(a.date+' '+a.time).localeCompare(b.date+' '+b.time));
    const q=[]; // 开仓队列 {t,rem}
    list.forEach(t=>{
      if(t.isopen){
        t.exitLots=[];
        q.push({t,rem:Math.abs(t.qty)});
      }else{
        let need=Math.abs(t.qty),lots=[];
        while(need>0&&q.length){
          const h=q[0],take=Math.min(need,h.rem);
          const en={t:h.t,date:h.t.date,time:h.t.time,px:h.t.trade_px,qty:take,side:h.t.side,idx:h.t.idx,grp:h.t.grp};
          const ex={t,date:t.date,time:t.time,px:t.trade_px,qty:take,side:t.side,idx:t.idx,grp:t.grp,realized:t.realized};
          lots.push(en);        // 平仓 -> 对应开仓
          h.t.exitLots.push(ex);// 开仓 -> 对应平仓
          h.rem-=take;need-=take;
          if(h.rem<=0)q.shift();
        }
        t.entryLots=lots;
      }
    });
  });
})();
function activeDays(){ // 当前标的有成交的日期
  const g=curProxy();
  if(g==='ALL') return DAYS.filter(d=>(tradesByDay[d]||[]).length>0);
  return DAYS.filter(d=>((tradesByGroup[g]||{})[d]||[]).length>0);
}
function dayTrades(d){ // 当前标的当日成交
  const g=curProxy();
  if(g==='ALL') return tradesByDay[d]||[];
  return ((tradesByGroup[g]||{})[d]||[]);
}

let curDay = DAYS.filter(d=>D.bars.SPY&&D.bars.SPY[d]).slice(-1)[0] || DAYS[0];
let view={lo:0,hi:390}, hoverIdx=-1, dragX=null, chartMeta={};
let pair=null, pulseRAF=null; // 点击买卖标记/明细后的配对连线（常驻，直到切日期/标的/缩放/拖拽/点空白）

function renderDayTabs(){
  const p=curProxy();
  const days=activeDays();
  if(days.indexOf(curDay)<0) curDay=days[days.length-1]||DAYS[0];
  const barKey=barKeyOf(p);
  const tabsEl=document.getElementById('dayTabs');
  tabsEl.innerHTML='';
  days.forEach(d=>{
    const n=dayTrades(d).length;
    const hasBar=!!(D.bars[barKey]&&D.bars[barKey][d]);
    const b=document.createElement('button');
    b.className='tab'+(d===curDay?' on':'');
    b.innerHTML=d.slice(5)+' <span class="cnt">'+(hasBar?n+'笔':'仅成交')+'</span>';
    b.onclick=()=>{stopPulse();curDay=d;view={lo:0,hi:390};renderDayTabs();renderAll();};
    tabsEl.appendChild(b);
  });
  const tot = p==='ALL' ? (D.trades||[]).length :
    Object.values(tradesByGroup[p]||{}).reduce((a,arr)=>a+arr.length,0);
  document.getElementById('proxyCnt').textContent = p==='ALL' ? ('全部 '+tot+' 笔') : (p+' '+tot+' 笔');
}

document.getElementById('proxySel').onchange=()=>{stopPulse();renderDayTabs();renderAll();};
document.getElementById('phaseSel').onchange=()=>{stopPulse();renderAll();};
document.getElementById('zoomIn').onclick=()=>zoom(0.7);
document.getElementById('zoomOut').onclick=()=>zoom(1.4);
document.getElementById('zoomReset').onclick=()=>{view={lo:0,hi:390};renderChart();};
function zoom(f){const c=(view.lo+view.hi)/2,w=(view.hi-view.lo)*f;view.lo=Math.max(0,c-w/2);view.hi=Math.min(390,c+w/2);if(view.hi-view.lo<20)view.hi=view.lo+20;renderChart();}

const cv=document.getElementById('cv'), ctx=cv.getContext('2d'), tip=document.getElementById('tip');
function curProxy(){return document.getElementById('proxySel').value;}
function curPhase(){return document.getElementById('phaseSel').value;}

function renderChart(){
  const g=curProxy(), p=barKeyOf(g);
  const bars=(D.bars[p]||{})[curDay];
  const allTrades=dayTrades(curDay);
  const trades=allTrades.filter(t=>(curPhase()==='ALL'||(curPhase()==='OPEN'?t.isopen:!t.isopen)) && t.idx!=null);
  const W=cv.parentElement.clientWidth-16, H=440, dpr=window.devicePixelRatio||1;
  cv.width=W*dpr; cv.height=H*dpr; cv.style.height=H+'px';
  ctx.setTransform(dpr,0,0,dpr,0,0); ctx.clearRect(0,0,W,H);
  if(!bars){
    ctx.fillStyle=MUTED;ctx.font='14px sans-serif';ctx.textAlign='center';
    ctx.fillText(curDay+' 无 '+p+' 的 1 分 K 线数据（切换"全部"或其它日期查看）',W/2,H/2);
    chartMeta={};document.getElementById('chartTitle').textContent=curDay+' · '+p+' 无数据';
    const st=allTrades.length;
    document.getElementById('dayNote').innerHTML='<b>当日概况：</b>成交 '+st+' 笔（无常规盘 1 分 K 覆盖，可能为盘前/盘后/周末夜盘）。';
    return;
  }
  const padL=62,padR=16,padT=18,padB=34,cw=W-padL-padR,ch=H-padT-padB;
  const lo=Math.floor(view.lo),hi=Math.ceil(view.hi);
  let ymin=Infinity,ymax=-Infinity;
  for(let i=lo;i<hi&&i<bars.length;i++){ymin=Math.min(ymin,bars[i][2]);ymax=Math.max(ymax,bars[i][1]);}
  if(!isFinite(ymin)){view={lo:0,hi:390};return renderChart();}
  // 上下预留足够像素给 K 线外侧的买卖标记，避免放大后被裁
  const padPx=40, pricePerPx=(ymax-ymin)/ch;
  const pad=Math.max((ymax-ymin)*0.08, pricePerPx*padPx)||1;ymin-=pad;ymax+=pad;
  const X=i=>padL+(i-lo+0.5)/Math.max(1,(hi-lo))*cw;
  const Y=v=>padT+(ymax-v)/(ymax-ymin)*ch;
  const bw=Math.max(1.5,Math.min(9,cw/(hi-lo)*0.72));
  ctx.strokeStyle=GRID;ctx.lineWidth=1;ctx.font='11px sans-serif';ctx.fillStyle=MUTED;
  for(let k=0;k<=5;k++){const v=ymin+(ymax-ymin)*k/5,y=Y(v);ctx.beginPath();ctx.moveTo(padL,y);ctx.lineTo(W-padR,y);ctx.stroke();ctx.textAlign='right';ctx.fillText(fmt(v,2),padL-8,y+4);}
  for(let m=0;m<=390;m+=30){if(m<lo||m>hi)continue;const x=X(m);ctx.beginPath();ctx.moveTo(x,padT);ctx.lineTo(x,padT+ch);ctx.stroke();ctx.textAlign='center';ctx.fillText(minToHHMM(m),x,H-12);}
  for(let i=lo;i<hi&&i<bars.length;i++){
    const [o,h,l,c]=bars[i],x=X(i),up=c>=o;
    ctx.strokeStyle=up?UP:DOWN;ctx.fillStyle=up?UP:DOWN;ctx.lineWidth=1;
    ctx.beginPath();ctx.moveTo(x,Y(h));ctx.lineTo(x,Y(l));ctx.stroke();
    const top=Y(Math.max(o,c)),bot=Y(Math.min(o,c));
    ctx.fillRect(x-bw/2,top,bw,Math.max(1,bot-top));
  }
  if(hoverIdx>=lo&&hoverIdx<hi&&hoverIdx<bars.length){
    const x=X(hoverIdx);ctx.strokeStyle='rgba(37,99,235,.5)';ctx.setLineDash([3,3]);ctx.beginPath();ctx.moveTo(x,padT);ctx.lineTo(x,padT+ch);ctx.stroke();ctx.setLineDash([]);
  }
  const markGroups={};
  trades.forEach(t=>{
    if(t.idx<lo||t.idx>=hi)return;
    const key=t.idx+'|'+t.side+'|'+t.grp;
    (markGroups[key]=markGroups[key]||[]).push(t);
  });
  const marks=[];
  Object.values(markGroups).forEach(grp=>{
    const t=grp[0],x=X(t.idx),bar=bars[t.idx],buy=t.side==='BUY';
    const isopen=grp.some(g=>g.isopen), isSPX=t.grp==='SPX';
    // SPY 三角贴 K 线内侧(12px)，SPX 菱形放外侧(26px)，两者永不重叠
    const off=isSPX?26:12;
    const py=buy?Math.min(padT+ch-4,Y(bar[2])+off):Math.max(padT+4,Y(bar[1])-off);
    ctx.save();ctx.globalAlpha=isopen?1:0.95;
    ctx.beginPath();
    if(isSPX){
      // 菱形 ◆/◇：买入尖朝上、卖出尖朝下
      if(buy){ctx.moveTo(x,py-7);ctx.lineTo(x+6,py);ctx.lineTo(x,py+7);ctx.lineTo(x-6,py);}
      else{ctx.moveTo(x,py+7);ctx.lineTo(x+6,py);ctx.lineTo(x,py-7);ctx.lineTo(x-6,py);}
    }else{
      if(buy){ctx.moveTo(x,py-8);ctx.lineTo(x-5.5,py);ctx.lineTo(x+5.5,py);}
      else{ctx.moveTo(x,py+8);ctx.lineTo(x-5.5,py);ctx.lineTo(x+5.5,py);}
    }
    ctx.closePath();
    // 白色描边隔离同色 K 线，避免红买/绿卖融入红涨/绿跌实体
    ctx.lineJoin='round';ctx.strokeStyle='#fff';ctx.lineWidth=3;ctx.stroke();
    if(isopen){ctx.fillStyle=buy?UP:DOWN;ctx.fill();}
    else{ctx.fillStyle='#fff';ctx.fill();ctx.strokeStyle=buy?UP:DOWN;ctx.lineWidth=2;ctx.stroke();}
    if(grp.length>1){
      ctx.font='bold 10px sans-serif';ctx.textAlign='center';ctx.lineWidth=2.5;ctx.strokeStyle='#fff';
      const ty=buy?Math.min(padT+ch-2,py+15):Math.max(padT+9,py-11);
      ctx.strokeText('×'+grp.length,x,ty);ctx.fillStyle=INK;ctx.fillText('×'+grp.length,x,ty);
    }
    ctx.restore();
    marks.push({x,y:py,t});
  });
  // 点击买卖标记/明细后的配对连线：常驻虚线连接两笔交易，视野外也延伸到边缘并给方向提示
  if(pair){
    const el=Date.now()-pair.start, DUR=1800, k=Math.min(1,el/DUR);
    const sbuy=pair.side==='BUY';
    // 统一计算节点屏幕坐标（允许超出 [lo,hi)，Y 用全天 bars 上的价格映射）
    const nodeXY=(idx,side,grp)=>{
      const bar=bars[idx];if(!bar)return null;
      const m=marks.find(mm=>mm.t.idx===idx&&mm.t.side===side&&mm.t.grp===grp);
      const off=grp==='SPX'?26:12;
      return {x:X(idx),y:m?m.y:(side==='BUY'?Y(bar[2])+off:Y(bar[1])-off),vis:idx>=lo&&idx<hi};
    };
    const sN=nodeXY(pair.idx,pair.side,pair.grp), sp=sN?sN.x:null, sy=sN?sN.y:null;
    ctx.save();
    // 裁剪到绘图区，让连线延伸到边缘而不溢出到坐标轴/时间轴
    ctx.beginPath();ctx.rect(padL,padT,cw,ch);ctx.clip();
    // 源节点竖带高亮（常驻淡蓝，仅可见时）
    if(sN&&sN.vis){ctx.fillStyle='rgba(37,99,235,0.10)';ctx.fillRect(sp-bw/2-4,padT,bw+8,ch);}
    // 源节点脉冲圈（1.8s 内扩散）
    if(sN&&el<DUR)for(let j=0;j<2;j++){
      const q=k*1.5-j*0.35;if(q<0||q>1)continue;
      ctx.globalAlpha=(1-q)*0.9;ctx.strokeStyle=sbuy?UP:DOWN;ctx.lineWidth=2.5;
      ctx.beginPath();ctx.arc(sp,sy,8+q*26,0,Math.PI*2);ctx.stroke();
    }
    // 源节点常驻描边圈
    if(sN){ctx.globalAlpha=1;ctx.strokeStyle=BLUE;ctx.lineWidth=2;ctx.beginPath();ctx.arc(sp,sy,9,0,Math.PI*2);ctx.stroke();}
    // 配对节点（同日、有 idx 即画，不再因超出视野跳过）
    (pair.nodes||[]).forEach(n=>{
      if(n.idx==null||n.date!==curDay)return;
      const eN=nodeXY(n.idx,n.side,n.grp);if(!eN)return;
      const ex=eN.x,ey=eN.y,ebuy=n.side==='BUY',ec=ebuy?UP:DOWN;
      // 虚线连接源节点 ↔ 配对节点（clip 保证只显示绘图区内的线段，一直连到边缘）
      if(sN){
        ctx.globalAlpha=0.9;ctx.strokeStyle=BLUE;ctx.lineWidth=1.8;ctx.setLineDash([6,4]);
        ctx.beginPath();ctx.moveTo(sp,sy);ctx.lineTo(ex,ey);ctx.stroke();ctx.setLineDash([]);
      }
      // 配对节点常驻圈 + 脉冲
      ctx.globalAlpha=1;ctx.strokeStyle=BLUE;ctx.lineWidth=2;
      ctx.beginPath();ctx.arc(ex,ey,9,0,Math.PI*2);ctx.stroke();
      if(el<DUR)for(let j=0;j<2;j++){
        const q=k*1.5-j*0.35;if(q<0||q>1)continue;
        ctx.globalAlpha=(1-q)*0.85;ctx.strokeStyle=ec;ctx.lineWidth=2;
        ctx.beginPath();ctx.arc(ex,ey,6+q*18,0,Math.PI*2);ctx.stroke();
      }
      // 标签：买/卖 + 时间（可见时贴标记画；视野外由下方边缘箭头提示）
      if(eN.vis){
        ctx.globalAlpha=1;ctx.fillStyle=ec;ctx.font='bold 10px sans-serif';ctx.textAlign='center';
        ctx.lineWidth=2.5;ctx.strokeStyle='#fff';
        const label=(ebuy?'买':'卖')+' '+n.time.slice(0,5);
        const ly=ey+(ebuy?-13:18);
        ctx.strokeText(label,ex,ly);ctx.fillText(label,ex,ly);
      }
    });
    ctx.restore();
    // 视野外节点：在绘图区左右边缘画方向箭头 + 标签，明确指向视野外的买卖点
    const edgeHint=(nd,side,time)=>{
      if(!nd||nd.vis)return;
      const left=nd.x<padL, right=nd.x>padL+cw;
      if(!left&&!right)return;
      const ex=left?padL+4:padL+cw-4;
      const ey=Math.max(padT+14,Math.min(padT+ch-14,nd.y));
      const ec=side==='BUY'?UP:DOWN;
      ctx.save();
      ctx.fillStyle=ec;ctx.beginPath();
      if(left){ctx.moveTo(ex-3,ey);ctx.lineTo(ex+6,ey-6);ctx.lineTo(ex+6,ey+6);}
      else{ctx.moveTo(ex+3,ey);ctx.lineTo(ex-6,ey-6);ctx.lineTo(ex-6,ey+6);}
      ctx.closePath();ctx.fill();
      ctx.font='bold 10px sans-serif';ctx.textAlign=left?'left':'right';
      const label=(side==='BUY'?'买':'卖')+' '+time.slice(0,5)+(left?' ◀':' ▶');
      ctx.lineWidth=2.5;ctx.strokeStyle='#fff';
      const tx=left?ex+9:ex-9;
      ctx.strokeText(label,tx,ey+3);ctx.fillStyle=ec;ctx.fillText(label,tx,ey+3);
      ctx.restore();
    };
    edgeHint(sN,pair.side,pair.src.time);
    (pair.nodes||[]).forEach(n=>{
      if(n.idx==null||n.date!==curDay)return;
      edgeHint(nodeXY(n.idx,n.side,n.grp),n.side,n.time);
    });
  }
  chartMeta={X,Y,lo,hi,bars,trades,marks,W,H,padL,padR,padT,ch,bw,cw};
  document.getElementById('chartTitle').textContent=curDay+' · '+(g==='ALL'?'全部标的(主图SPY)':g==='SPX'?'SPX 指数期权(^GSPC 1分K，含SPXW/XSP)':g==='SPY'?'SPY ETF 期权':g)+' 1分K线 + 买卖点';
  const buy=allTrades.filter(t=>t.side==='BUY').length, sell=allTrades.length-buy;
  const opens=allTrades.filter(t=>t.isopen).length;
  const rl=allTrades.reduce((a,t)=>a+t.realized,0),cm=allTrades.reduce((a,t)=>a+t.comm,0);
  const gspy=allTrades.filter(t=>t.grp==='SPY').length, gspx=allTrades.filter(t=>t.grp==='SPX').length;
  document.getElementById('dayNote').innerHTML='<b>当日概况：</b>成交 '+allTrades.length+' 笔（SPY '+gspy+' / SPX '+gspx+'；买 '+buy+' / 卖 '+sell+'，开仓 '+opens+' / 平仓 '+(allTrades.length-opens)+'），已实现 <b class="'+(rl>=0?'red':'green')+'">'+money(rl)+'</b>，佣金 $'+fmt(cm)+'。价格轴：'+(g==='SPX'?'^GSPC 标普500指数(约7000点，与SPXW/XSP行权价一致)':g==='SPY'?'SPY ETF(约700美元)':'主图SPY，切到SPX看指数点位')+'。▲/▼=SPY 标在K线内侧、◆/◇=SPX 指数(含SPXW/XSP)标在外侧；实心=开仓、空心=平仓；同分钟同向多笔合并并标 ×N。<b>点击图上买卖标记或右侧明细行</b>，自动显示对应卖出/买入节点并用虚线连接（不改变当前缩放）。';
}

function hitTest(mx,my){
  const m=chartMeta;if(!m||!m.marks)return null;
  let best=null,bd=1e9;
  for(const k of m.marks){const d=Math.hypot(k.x-mx,k.y-my);if(d<bd){bd=d;best=k;}}
  if(best&&bd<14)return {idx:best.t.idx,trade:best.t};
  const idx=Math.round(m.lo+(mx-m.padL)/m.cw*(m.hi-m.lo)-0.5);
  return (idx>=m.lo&&idx<m.hi&&idx<m.bars.length)?{idx}:null;
}
cv.addEventListener('mousemove',e=>{
  const r=cv.getBoundingClientRect(),mx=e.clientX-r.left,my=e.clientY-r.top,m=chartMeta;if(!m||!m.bars)return;
  if(dragX!==null){if(Math.abs(mx-dragX)>2)dragged=true;const span=view.hi-view.lo;const dx=(mx-dragX)/m.cw*span;view.lo=Math.max(0,Math.min(390-span,view.lo-dx));view.hi=view.lo+span;dragX=mx;renderChart();return;}
  const hit=hitTest(mx,my);
  if(!hit){hoverIdx=-1;tip.style.display='none';renderChart();return;}
  hoverIdx=hit.idx;
  const bar=m.bars[hit.idx],hhmm=minToHHMM(hit.idx);
  const ts=m.trades.filter(t=>t.idx===hit.idx);
  let html='<div class="m">'+curDay+' '+hhmm+' · O '+fmt(bar[0])+' H '+fmt(bar[1])+' L '+fmt(bar[2])+' C '+fmt(bar[3])+'</div>';
  if(ts.length===0)html+='<div class="r" style="color:#9ca3af">该分钟无成交</div>';
  ts.forEach(t=>{
    html+='<div class="r"><b class="'+(t.side==='BUY'?'b':'s')+'">'+(t.side==='BUY'?'▲买':'▼卖')+'</b> '+(t.isopen?'开':'平')+' '+t.symbol+' ×'+Math.abs(t.qty)+
      ' @ '+fmt(t.trade_px)+' <span style="opacity:.7">位'+Math.round(t.pos*100)+'%</span>'+(t.realized?' <b class="'+(t.realized>0?'b':'s')+'">'+sign(t.realized)+'</b>':'')+'</div>';
    if(!t.isopen){
      const lots=t.entryLots||[];
      if(lots.length){
        lots.forEach((e,i)=>{
          const diff=(t.side==='SELL'?1:-1)*(t.trade_px-e.px), pl=diff*e.qty*100; // 美股期权乘数 100
          html+='<div class="r e" style="color:#cbd5e1">'+(i===0?'↳ 对应买入 ':'　　　　　')+
            e.time.slice(0,8)+(e.date!==t.date?'('+e.date.slice(5)+')':'')+' @ '+fmt(e.px)+' ×'+e.qty+
            ' <span style="opacity:.8">价差 '+(diff>=0?'+':'')+fmt(diff)+'</span>'+
            ' <b class="'+(pl>=0?'b':'s')+'">≈'+(pl>0?'+':'')+'$'+fmt(Math.abs(pl),0)+'</b></div>';
        });
      }else{
        html+='<div class="r e" style="color:#9ca3af">↳ 对应买入：期初持仓 / 盘前夜盘（无匹配开仓）</div>';
      }
    }else{
      const lots=t.exitLots||[];
      if(lots.length){
        lots.forEach((e,i)=>{
          const diff=(e.side==='SELL'?1:-1)*(e.px-t.trade_px), pl=diff*e.qty*100;
          html+='<div class="r e" style="color:#cbd5e1">'+(i===0?'↳ 对应卖出 ':'　　　　　')+
            e.time.slice(0,8)+(e.date!==t.date?'('+e.date.slice(5)+')':'')+' @ '+fmt(e.px)+' ×'+e.qty+
            (e.realized?' <b class="'+(e.realized>0?'b':'s')+'">已实现 '+sign(e.realized)+'</b>':'')+'</div>';
        });
      }else{
        html+='<div class="r e" style="color:#9ca3af">↳ 对应卖出：期末持仓 / 未平仓</div>';
      }
    }
  });
  tip.innerHTML=html;tip.style.display='block';
  const th=tip.offsetHeight||150;
  tip.style.left=Math.min(mx+14,m.W-350)+'px';tip.style.top=Math.max(4,Math.min(my+14,m.H-th-6))+'px';
  renderChart();
});
let downX=null, dragged=false;
cv.addEventListener('mouseleave',()=>{dragX=null;hoverIdx=-1;tip.style.display='none';renderChart();});
cv.addEventListener('mousedown',e=>{const r=cv.getBoundingClientRect();dragX=e.clientX-r.left;downX=e.clientX;dragged=false;});
window.addEventListener('mouseup',e=>{
  // 未发生拖拽的单击：命中买卖标记则触发双向配对连线
  if(!dragged&&downX!==null&&e.target===cv){
    const r=cv.getBoundingClientRect(),hit=hitTest(e.clientX-r.left,e.clientY-r.top);
    if(hit&&hit.trade){startPair(hit.trade);}
    else{renderChart();}
  }
  dragX=null;downX=null;
});
cv.addEventListener('wheel',e=>{e.preventDefault();zoom(e.deltaY>0?1.15:0.87);},{passive:false});

function stopPulse(){pair=null;if(pulseRAF){cancelAnimationFrame(pulseRAF);pulseRAF=null;}}
// 点击任一买卖标记/明细：平仓→找对应开仓，开仓→找对应平仓；保持当前缩放不变
function startPair(t){
  if(t.idx==null)return;
  const lots=(t.isopen?(t.exitLots||[]):(t.entryLots||[]));
  const nodes=lots.map(n=>({idx:n.idx,side:n.side,grp:n.grp,date:n.date,time:n.time,px:n.px,qty:n.qty}));
  pair={src:t,idx:t.idx,side:t.side,grp:t.grp,nodes,start:Date.now()};
  // 点击买卖标记/明细点位均保持当前缩放与视野不变，仅显示配对虚线与脉冲
  if(pulseRAF)cancelAnimationFrame(pulseRAF);
  renderChart();
  const step=()=>{
    if(!pair)return;
    if(Date.now()-pair.start>=1800){pulseRAF=null;renderChart();return;}
    renderChart();
    pulseRAF=requestAnimationFrame(step);
  };
  pulseRAF=requestAnimationFrame(step);
}

function renderTradeTable(){
  const ts=dayTrades(curDay);
  document.getElementById('dayTradeCnt').textContent=ts.length+' 笔';
  const tb=document.querySelector('#tradeTbl tbody');tb.innerHTML='';
  ts.slice().sort((a,b)=>a.time.localeCompare(b.time)).forEach(t=>{
    const tr=document.createElement('tr');
    if(t.idx!=null){tr.style.cursor='pointer';tr.onclick=()=>{
      document.querySelectorAll('#tradeTbl tbody tr.sel').forEach(x=>x.classList.remove('sel'));
      tr.classList.add('sel');
      startPair(t);
      document.getElementById('cv').scrollIntoView({behavior:'smooth',block:'center'});
    };}
    tr.innerHTML='<td class="l">'+t.time.slice(0,8)+'</td><td class="l">'+t.symbol+'</td>'+
      '<td class="'+(t.side==='BUY'?'red':'green')+'">'+(t.side==='BUY'?'▲买':'▼卖')+' <span class="tag '+(t.isopen?'open':'close')+'">'+(t.isopen?'开':'平')+'</span></td>'+
      '<td>'+fmt(t.trade_px)+'</td><td>'+(t.pos!=null?Math.round(t.pos*100)+'%':'—')+'</td><td class="green">'+fmt(t.comm)+'</td>'+
      '<td class="'+(t.realized>0?'red':t.realized<0?'green':'')+'">'+(t.realized?sign(t.realized):'—')+'</td>'+
      '<td class="'+(t.fwd&&t.fwd['5']==null?'':(t.fwd&&t.fwd['5']*t.exp>0?'red':'green'))+'">'+(t.fwd&&t.fwd['5']!=null?sign(t.fwd['5'])+'bp':'—')+'</td>';
    tb.appendChild(tr);
  });
}

function renderBarChart(cvId, vals, labels, colors, y0Line, maxAbs){
  const cv=document.getElementById(cvId),ctx=cv.getContext('2d'),W=cv.parentElement.clientWidth,H=parseInt(cv.getAttribute('height'))||220,dpr=devicePixelRatio||1;
  cv.width=W*dpr;cv.height=H*dpr;cv.style.height=H+'px';ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,W,H);
  const padL=54,padB=26,padT=10,cw=W-padL-14,ch=H-padT-padB,y0=padT+ch/2;
  const max=maxAbs||Math.max(1,...vals.map(Math.abs));
  if(y0Line){ctx.strokeStyle=GRID;ctx.beginPath();ctx.moveTo(padL,y0);ctx.lineTo(W-14,y0);ctx.stroke();}
  ctx.font='10px sans-serif';ctx.fillStyle=MUTED;ctx.textAlign='right';
  if(y0Line){ctx.fillText('+'+max,padL-6,padT+8);ctx.fillText('0',padL-6,y0+3);ctx.fillText('-'+max,padL-6,padT+ch);}
  else{ctx.fillText(fmt(max,0),padL-6,padT+8);ctx.fillText('0',padL-6,padT+ch);}
  const step=cw/vals.length,bw=Math.min(46,step*0.6);
  vals.forEach((v,i)=>{
    const x=padL+i*step+(step-bw)/2,h=Math.abs(v)/max*(y0Line?ch/2:ch-24);
    if(y0Line){ctx.fillStyle=colors[i];ctx.fillRect(x,v>=0?y0-h:y0,bw,h);}
    else{ctx.fillStyle=colors[i];ctx.fillRect(x,padT+ch-h,bw,h);}
    ctx.fillStyle=INK;ctx.textAlign='center';ctx.font='10px sans-serif';ctx.fillText(labels[i],x+bw/2,H-8);
    ctx.fillStyle=colors[i];ctx.fillText(sign(v),x+bw/2,y0Line?(v>=0?y0-h-3:y0+h+10):(padT+ch-h-3));
  });
}

function renderHour(){ // 按当前选中日期（及标的）统计每小时已实现盈亏
  const ts=dayTrades(curDay), hr={};
  ts.forEach(t=>{const h=parseInt(t.time.split(':')[0],10);hr[h]=(hr[h]||0)+(t.realized||0);});
  const h=Object.keys(hr).map(Number).sort((a,b)=>a-b);
  const total=h.reduce((s,x)=>s+hr[x],0);
  const sub=document.getElementById('hourSub');
  if(sub)sub.innerHTML=curDay+' · 当日总盈亏 <b class="'+(total>=0?'red':'green')+'">'+money(total)+'</b>';
  // 柱状图统一从底部 0 基线向上绘制，红=盈利、绿=亏损，绿柱也位于 y 轴上方
  renderBarChart('hourCv', h.map(x=>hr[x]), h.map(x=>x+'时'), h.map(x=>hr[x]>=0?UP:DOWN), false);
}
function renderPos(){
  const order=['0-20% 低位','20-40%','40-60% 中位','60-80%','80-100% 高位'];
  const data=order.map(k=>S.pos_pnl&&S.pos_pnl[k]?S.pos_pnl[k][1]:0);
  const cv=document.getElementById('posCv'),ctx=cv.getContext('2d'),W=cv.parentElement.clientWidth,H=200,dpr=devicePixelRatio||1;
  cv.width=W*dpr;cv.height=H*dpr;cv.style.height=H+'px';ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,W,H);
  const max=Math.max(1,...data.map(Math.abs)),padL=92,padB=8,padT=8,cw=W-padL-70,ch=H-padT-padB,y0=padT+ch/2;
  ctx.strokeStyle=GRID;ctx.beginPath();ctx.moveTo(padL,y0);ctx.lineTo(W-60,y0);ctx.stroke();
  ctx.font='11px sans-serif';
  data.forEach((v,i)=>{const rowH=ch/5,y=padT+i*rowH+rowH/2,bw=Math.abs(v)/max*(cw/2);
    ctx.fillStyle=MUTED;ctx.textAlign='right';ctx.fillText(order[i],padL-8,y+4);
    ctx.fillStyle=v>=0?UP:DOWN;ctx.fillRect(padL,v>=0?y-rowH*0.34:y+rowH*0.02,bw,rowH*0.32);
    ctx.fillStyle=INK;ctx.textAlign='left';ctx.fillText(sign(v)+' ('+(S.pos_pnl&&S.pos_pnl[order[i]]?S.pos_pnl[order[i]][0]:0)+'笔)',padL+bw+6,y+4);
  });
}

function renderStats(){
  const ns=[1,5,15,30], wr=ns.map(n=>S.fwd&&S.fwd[n]?S.fwd[n].win_rate:0);
  renderBarChart('fwdCv', wr, ns.map(n=>n+'分钟'), wr.map(v=>v>=50?UP:DOWN), false, 100);
  document.getElementById('fwdNote').innerHTML='<b>方向正确率</b>：开仓后标的涨跌 × 持仓方向为正的比例。若择时有 edge，应显著高于 50% 且不随持有时间衰减；当前 5 分钟 '+wr[1]+'%、30 分钟 '+wr[3]+'%，接近随机。';
  // 开仓位置分布（按敞口）
  const cats=['0-20% 低位','20-40%','40-60% 中位','60-80%','80-100% 高位'];
  const opens=D.trades.filter(t=>t.isopen&&t.pos!=null);
  const long=opens.filter(t=>t.exp>0), short=opens.filter(t=>t.exp<0);
  const lc=cats.map(c=>long.filter(t=>band(t.pos)===c).length), sc=cats.map(c=>short.filter(t=>short&&t.exp<0&&band(t.pos)===c).length);
  const cv=document.getElementById('openPosCv'),ctx=cv.getContext('2d'),W=cv.parentElement.clientWidth,H=240,dpr=devicePixelRatio||1;
  cv.width=W*dpr;cv.height=H*dpr;cv.style.height=H+'px';ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,W,H);
  const max=Math.max(1,...lc,...sc),padL=36,padB=34,padT=18,cw=W-padL-16,ch=H-padT-padB,step=cw/5,bw=Math.min(30,step*0.35);
  ctx.font='11px sans-serif';
  cats.forEach((c,i)=>{
    const x=padL+i*step+step/2;
    const h1=lc[i]/max*ch,h2=sc[i]/max*ch;
    ctx.fillStyle=UP;ctx.fillRect(x-bw-2,padT+ch-h1,bw,h1);
    ctx.fillStyle=DOWN;ctx.fillRect(x+2,padT+ch-h2,bw,h2);
    ctx.fillStyle=INK;ctx.textAlign='center';ctx.fillText(c,x,H-18);
  });
  ctx.fillStyle=UP;ctx.textAlign='left';ctx.fillText('■ 看多开仓',padL,12);
  ctx.fillStyle=DOWN;ctx.fillText('■ 看空开仓',padL+90,12);
  // 全部买卖点位置分布
  const buy=cats.map(c=>D.trades.filter(t=>t.side==='BUY'&&t.pos!=null&&band(t.pos)===c).length);
  const sell=cats.map(c=>D.trades.filter(t=>t.side==='SELL'&&t.pos!=null&&band(t.pos)===c).length);
  const cv2=document.getElementById('allPosCv'),ctx2=cv2.getContext('2d');
  cv2.width=W*dpr;cv2.height=H*dpr;cv2.style.height=H+'px';ctx2.setTransform(dpr,0,0,dpr,0,0);ctx2.clearRect(0,0,W,H);
  const max2=Math.max(1,...buy,...sell);
  ctx2.font='11px sans-serif';
  cats.forEach((c,i)=>{
    const x=padL+i*step+step/2,h1=buy[i]/max2*ch,h2=sell[i]/max2*ch;
    ctx2.fillStyle=UP;ctx2.fillRect(x-bw-2,padT+ch-h1,bw,h1);
    ctx2.fillStyle=DOWN;ctx2.fillRect(x+2,padT+ch-h2,bw,h2);
    ctx2.fillStyle=INK;ctx2.textAlign='center';ctx2.fillText(c,x,H-18);
  });
  ctx2.fillStyle=UP;ctx2.textAlign='left';ctx2.fillText('■ 买入',padL,12);
  ctx2.fillStyle=DOWN;ctx2.fillText('■ 卖出',padL+70,12);
  // 结论
  const hi=S.pos_pnl&&S.pos_pnl['80-100% 高位'];
  document.getElementById('conclusion').innerHTML=
    '<p><b>1. 择时接近随机，且有追涨杀跌倾向。</b>'+S.opens+' 笔开仓中，追高/追低 <b>'+S.chase+'</b> 笔，低吸/高抛仅 <b>'+S.fade+'</b> 笔；开仓后 1/5/15/30 分钟方向正确率 '+
      [1,5,15,30].map(n=>S.fwd[n]?S.fwd[n].win_rate+'%':'—').join(' / ')+'，几乎无稳定 edge。</p>'+
    '<p><b>2. 高位是主要亏损区。</b>平仓位于 80-100% 高位的 '+(hi?hi[0]:0)+' 笔合计 <b class="'+(hi&&hi[1]>=0?'red':'green')+'">'+money(hi?hi[1]:0)+'</b>；而 0-20% 低位平仓 '+(S.pos_pnl&&S.pos_pnl['0-20% 低位']?S.pos_pnl['0-20% 低位'][0]:0)+' 笔合计 '+(S.pos_pnl&&S.pos_pnl['0-20% 低位']?money(S.pos_pnl['0-20% 低位'][1]):'—')+'。</p>'+
    '<p><b>3. 尾盘是最差时段。</b>15:00-16:00 成交 '+S.tail.count+' 笔，已实现 <b class="'+(S.tail.realized>=0?'red':'green')+'">'+money(S.tail.realized)+'</b>，佣金 $'+fmt(S.tail.comm)+'。波动大但方向不占优，只会放大佣金与滑点。</p>'+
    '<p><b>4. 口径说明。</b>共 '+S.total_trades+' 笔成交，'+S.total_aligned+' 笔对齐常规盘 1 分 K，'+S.uncovered+' 笔盘前/盘后/夜盘/周末单列；SPXW/XSP/SPY 以 SPY 1分K 代理。K 线反映标的方向，用于评估进场位置与后续走势，非期权盈亏逐笔模拟。历史数据复盘，不构成投资建议。</p>';
}
function band(pos){if(pos<0.2)return '0-20% 低位';if(pos<0.4)return '20-40%';if(pos<0.6)return '40-60% 中位';if(pos<0.8)return '60-80%';return '80-100% 高位';}

function renderLog(){
  const tb=document.querySelector('#logTbl tbody');tb.innerHTML='';
  (D.ingest_log||[]).slice().reverse().forEach(e=>{
    const tr=document.createElement('tr');
    tr.innerHTML='<td class="l">'+e.ts+'</td><td class="l">'+e.source+'</td><td class="l">'+(e.new_days&&e.new_days.length?e.new_days.join(', '):'（无新增交易日）')+'</td>'+
      '<td>'+(e.days?e.days.length:0)+'</td><td>'+(e.bars_pulled?e.bars_pulled.length:0)+'</td><td>'+e.trade_count+'</td><td>'+e.aligned_count+'</td>';
    tb.appendChild(tr);
  });
  const bb=document.querySelector('#barsTbl tbody');bb.innerHTML='';
  Object.keys(D.bars||{}).sort().forEach(p=>{
    Object.keys(D.bars[p]).sort().forEach(d=>{
      const arr=D.bars[p][d],tr=document.createElement('tr');
      tr.innerHTML='<td class="l">'+p+'</td><td class="l">'+d+'</td><td>'+arr.length+'</td><td class="l">'+fmt(arr[0][0])+' → '+fmt(arr[arr.length-1][3])+'</td>';
      bb.appendChild(tr);
    });
  });
  document.getElementById('uncCnt').textContent=(D.uncovered||[]).length+' 笔';
  const utb=document.querySelector('#uncTbl tbody');utb.innerHTML='';
  (D.uncovered||[]).slice().sort((a,b)=>(a.date+a.time).localeCompare(b.date+b.time)).forEach(r=>{
    const tr=document.createElement('tr');
    tr.innerHTML='<td class="l">'+r.date+'</td><td class="l">'+r.time+'</td><td class="l">'+r.symbol+'</td><td>'+r.qty+'</td><td>'+fmt(r.trade_px)+'</td><td class="green">'+fmt(r.comm)+'</td><td class="'+(r.realized>0?'red':r.realized<0?'green':'')+'">'+(r.realized?sign(r.realized):'—')+'</td>';
    utb.appendChild(tr);
  });
}

function renderAll(){renderChart();renderTradeTable();renderHour();renderPos();}
renderDayTabs();
renderAll();
window.addEventListener('resize',()=>{if(document.getElementById('view-chart').style.display!=='none')renderChart();});

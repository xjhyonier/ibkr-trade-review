/* TradingView 期权组合公式 tab：把蝶式、铁蝶、鹰式、铁鹰、call/put spread、单腿
   翻译成 TradingView 搜索框能用的 OPRA 价差公式（原 TradingView.html 内联脚本，事件与 ID 均加 tv- 前缀） */
(function(){
  const root=document.getElementById('view-tv');
  if(!root)return;
  const $=id=>document.getElementById('tv-'+id);
  const radio=name=>root.querySelector('input[name="tv-'+name+'"]:checked').value;
  const WD=['周日','周一','周二','周三','周四','周五','周六'];

  function etToday(){
    const p=new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
    return p; // YYYY-MM-DD
  }
  function toDate(s){const a=s.split('-').map(Number);return new Date(Date.UTC(a[0],a[1]-1,a[2]));}
  function toStr(d){return d.toISOString().slice(0,10);}
  function skipWeekend(d){while(d.getUTCDay()===0||d.getUTCDay()===6)d.setUTCDate(d.getUTCDate()+1);return d;}
  function fmtK(n){n=Math.round(n*100)/100;return Number.isInteger(n)?n+'.0':String(n);}
  function shown(n){n=Math.round(n*100)/100;return String(n);}

  $('exp').value=toStr(skipWeekend(toDate(etToday())));

  let family=radio('root')==='XSP'?'xsp':'spx';

  function buildLegs(st,right,k1,k2,w){
    const L=(s,q,r,k)=>({s:s,q:q,r:r,k:k});
    switch(st){
      case 'fly': return [L(1,1,right,k1-w),L(-1,2,right,k1),L(1,1,right,k1+w)];
      case 'ifly': return [L(1,1,'P',k1),L(1,1,'C',k1),L(-1,1,'P',k1-w),L(-1,1,'C',k1+w)];
      case 'condor': return [L(1,1,right,k1-w),L(-1,1,right,k1),L(-1,1,right,k2),L(1,1,right,k2+w)];
      case 'icondor': return [L(1,1,'P',k1),L(1,1,'C',k2),L(-1,1,'P',k1-w),L(-1,1,'C',k2+w)];
      case 'cs': {const lo=Math.min(k1,k2),hi=Math.max(k1,k2);return [L(1,1,'C',lo),L(-1,1,'C',hi)];}
      case 'ps': {const lo=Math.min(k1,k2),hi=Math.max(k1,k2);return [L(1,1,'P',hi),L(-1,1,'P',lo)];}
      default: return [L(1,1,right,k1)];
    }
  }
  function sym(root,ymd,leg,mult){return 'OPRA:'+root+ymd+leg.r+fmtK(leg.k*mult);}
  function formulaStr(root,ymd,legs,mult){
    return legs.map((l,i)=>{
      const body=(l.q>1?l.q+'*':'')+sym(root,ymd,l,mult);
      if(i===0) return (l.s<0?'-':'')+body;
      return (l.s<0?'-':'+')+body;
    }).join('');
  }
  function valueAt(legs,S){
    return legs.reduce((a,l)=>a+l.s*l.q*Math.max(0,l.r==='C'?S-l.k:l.k-S),0);
  }

  const LABELS={
    fly:{k1:'中心行权价',w:'翼宽',k2:null,right:true,name:'蝶'},
    ifly:{k1:'中心行权价',w:'翼宽',k2:null,right:false,name:'铁蝶'},
    condor:{k1:'内侧低',k2:'内侧高',w:'翼宽',right:true,name:'鹰'},
    icondor:{k1:'卖 put 行权价',k2:'卖 call 行权价',w:'翼宽',right:false,name:'铁鹰'},
    cs:{k1:'行权价 A',k2:'行权价 B',w:null,right:false,name:'Call spread'},
    ps:{k1:'行权价 A',k2:'行权价 B',w:null,right:false,name:'Put spread'},
    single:{k1:'行权价',k2:null,w:null,right:true,name:'单腿'}
  };

  function whoPays(st,legs,maxV){
    const m=shown(maxV);
    switch(st){
      case 'fly': return '买这个蝶就是付公式显示的价格。到期最多值 '+m+'，指数正好收在中心时拿满，收在两翼以外归零。';
      case 'condor': return '买这个鹰就是付公式显示的价格。到期最多值 '+m+'，指数收在两个内侧行权价之间时拿满。';
      case 'ifly': return '铁蝶是收权利金的结构，公式显示的是卖方收到的钱。到期指数收在中心时这条公式归零，卖方赚满；最坏时值 '+m+'。';
      case 'icondor': return '铁鹰是收权利金的结构，公式显示的是卖方收到的钱。到期指数收在两个卖出行权价之间时归零，卖方赚满；最坏时值 '+m+'。';
      case 'cs': return '看涨就买它，付公式显示的价格；看跌就卖它，收这个价格。到期最多值 '+m+'。';
      case 'ps': return '看跌就买它，付公式显示的价格；看涨就卖它，收这个价格。到期最多值 '+m+'。';
      default: return '单条腿，公式就是这张期权本身的价格。';
    }
  }

  function drawChart(legs,single){
    const svg=$('chart');
    const ks=[...new Set(legs.map(l=>l.k))].sort((a,b)=>a-b);
    const span=single?Math.max(ks[0]*0.01,1):(ks[ks.length-1]-ks[0]);
    const x0=ks[0]-span*0.35,x1=ks[ks.length-1]+span*0.35;
    const xs=[x0,...ks,x1];
    const pts=xs.map(x=>[x,valueAt(legs,x)]);
    const vmax=Math.max(...pts.map(p=>p[1]),0.0001);
    const W=600,H=190,pl=46,pr=14,pt=16,pb=34;
    const X=x=>pl+(x-x0)/(x1-x0)*(W-pl-pr);
    const Y=v=>H-pb-(v/vmax)*(H-pt-pb);
    const line=pts.map(p=>X(p[0]).toFixed(1)+','+Y(p[1]).toFixed(1)).join(' ');
    const area=X(x0).toFixed(1)+','+Y(0)+' '+line+' '+X(x1).toFixed(1)+','+Y(0);
    let h='';
    h+='<line x1="'+pl+'" y1="'+Y(vmax)+'" x2="'+(W-pr)+'" y2="'+Y(vmax)+'" stroke="var(--tv-line)" stroke-dasharray="3 4"/>';
    h+='<line x1="'+pl+'" y1="'+Y(0)+'" x2="'+(W-pr)+'" y2="'+Y(0)+'" stroke="var(--tv-line)"/>';
    h+='<polygon points="'+area+'" fill="var(--tv-fill)"/>';
    h+='<polyline points="'+line+'" fill="none" stroke="var(--tv-accent)" stroke-width="2.2" stroke-linejoin="round"/>';
    h+='<text x="'+(pl-6)+'" y="'+(Y(vmax)+4)+'" text-anchor="end" font-size="12" fill="var(--tv-muted)" font-family="var(--tv-mono)">'+shown(vmax)+'</text>';
    h+='<text x="'+(pl-6)+'" y="'+(Y(0)+4)+'" text-anchor="end" font-size="12" fill="var(--tv-muted)" font-family="var(--tv-mono)">0</text>';
    let lastX=-99;
    ks.forEach((k,i)=>{
      const x=X(k);
      h+='<line x1="'+x+'" y1="'+Y(0)+'" x2="'+x+'" y2="'+(Y(0)+5)+'" stroke="var(--tv-muted)"/>';
      h+='<circle cx="'+x+'" cy="'+Y(valueAt(legs,k))+'" r="3.2" fill="var(--tv-accent)"/>';
      const low=(x-lastX<46)&&i>0; const y=Y(0)+(low?30:18);
      if(!low) lastX=x;
      h+='<text x="'+x+'" y="'+y+'" text-anchor="middle" font-size="12" fill="var(--tv-ink)" font-family="var(--tv-mono)">'+shown(k)+'</text>';
    });
    svg.innerHTML=h;
  }

  function setMsg(el,t){el.hidden=!t;el.textContent=t||'';}

  function render(){
    const st=radio('strat'),rootSym=radio('root'),right=radio('right'),cfg=LABELS[st];
    $('k1-label').textContent=cfg.k1;
    $('k2-field').hidden=!cfg.k2; if(cfg.k2)$('k2-label').textContent=cfg.k2;
    $('w-field').hidden=!cfg.w;
    $('right-field').hidden=!cfg.right;

    const exp=$('exp').value;
    let ymd='';
    if(exp){
      const d=toDate(exp);
      ymd=exp.slice(2,4)+exp.slice(5,7)+exp.slice(8,10);
      const wk=d.getUTCDay();
      $('exp-note').textContent=exp+'（'+WD[wk]+'）写进代码是 '+ymd+(wk===0||wk===6?'。这天是周末，没有合约。':'');
    } else $('exp-note').textContent='请选一个到期日。';

    const k1=parseFloat($('k1').value),k2=parseFloat($('k2').value),w=parseFloat($('w').value);
    let err='';
    if(!ymd) err='先选到期日。';
    else if(!(k1>0)) err='请填'+cfg.k1+'。';
    else if(cfg.k2&&!(k2>0)) err='请填'+cfg.k2+'。';
    else if(cfg.w&&!(w>0)) err='请填翼宽，要大于 0。';
    else if((st==='condor'||st==='icondor')&&!(k2>k1)) err=cfg.k2+'要大于'+cfg.k1+'。';
    else if((st==='cs'||st==='ps')&&k1===k2) err='两个行权价不能相同。';
    else if(cfg.w&&k1-w<=0) err='翼宽比行权价还大，检查一下数字。';

    $('main-title').textContent=rootSym+' '+cfg.name+' 公式';
    if(err){
      $('formula').textContent='';$('formula-alt').textContent='';$('legs').innerHTML='';
      $('chart').innerHTML='';$('who-pays').textContent='';$('chart-note').textContent='';$('struct-desc').textContent='';
      setMsg($('msg'),err);setMsg($('msg-alt'),'');return;
    }
    const legs=buildLegs(st,right,k1,k2,w);
    const f=formulaStr(rootSym,ymd,legs,1);
    $('formula').textContent=f;
    $('link').href='https://www.tradingview.com/chart/?symbol='+encodeURIComponent(f);
    $('struct-desc').textContent=legs.map(l=>(l.s>0?'+':'−')+l.q+' '+shown(l.k)+l.r).join('  ');

    const isXsp=rootSym==='XSP';
    let warn='';
    if(isXsp){ if(legs.some(l=>!Number.isInteger(Math.round(l.k*100)/100))) warn='XSP 的行权价一般是整数，带小数的那条腿可能不存在。'; }
    else if(legs.some(l=>Math.round(l.k*100)%500!==0)) warn='SPX 的行权价一般是 5 的倍数，检查一下有没有这个行权价。';
    setMsg($('msg'),warn);

    const altRoot=isXsp?'SPXW':'XSP',mult=isXsp?10:0.1;
    $('alt-title').textContent='同一结构换成 '+altRoot;
    $('formula-alt').textContent=formulaStr(altRoot,ymd,legs,mult);
    let warnAlt='';
    if(!isXsp&&legs.some(l=>!Number.isInteger(Math.round(l.k*mult*100)/100))) warnAlt='换算到 XSP 后行权价带小数，XSP 多半没有这个行权价，需要取整到相邻的整数。';
    setMsg($('msg-alt'),warnAlt);

    $('legs').innerHTML=legs.map(l=>'<tr><td><span class="pill '+(l.s>0?'buy':'sell')+'">'+(l.s>0?'买':'卖')+'</span></td><td class="n">'+l.q+'</td><td>'+(l.r==='C'?'Call':'Put')+'</td><td class="n">'+shown(l.k)+'</td><td class="sym">'+sym(rootSym,ymd,l,1)+'</td></tr>').join('');

    const ks=legs.map(l=>l.k),lo=Math.min(...ks),hi=Math.max(...ks);
    const maxV=st==='single'?0:Math.max(...[lo,...ks,hi].map(x=>valueAt(legs,x)));
    $('who-pays').textContent=whoPays(st,legs,maxV);
    drawChart(legs,st==='single');
    $('chart-note').textContent=st==='single'?'横轴是到期时的指数，纵轴是这张期权的到期价值，行权价之外按 1:1 增长。':'横轴是到期时的指数，纵轴是公式的到期价值，单位和报价相同（乘 100 是每组的美元数）。';
  }

  function onRootChange(){
    const now=radio('root')==='XSP'?'xsp':'spx';
    if(now!==family){
      const m=now==='xsp'?0.1:10;
      ['k1','k2','w'].forEach(id=>{const v=parseFloat($(id).value);if(v>0)$(id).value=shown(v*m);});
      family=now;
    }
    render();
  }

  function onQuick(){
    const m=$('quick').value.match(/^\s*(\d+(?:\.\d+)?)\s*[\/／]\s*(\d+(?:\.\d+)?)\s*$/);
    if(!m){render();return;}
    const c=parseFloat(m[1]),wd=parseFloat(m[2]);
    $('k1').value=shown(c);$('w').value=shown(wd);
    const want=c>=2000?'spx':'xsp';
    if(want!==family){
      (want==='xsp'?$('root-xsp'):$('root-spxw')).checked=true;
      const k2=parseFloat($('k2').value);if(k2>0)$('k2').value=shown(k2*(want==='xsp'?0.1:10));
      family=want;
    }
    const st=radio('strat');
    if(st!=='fly'&&st!=='ifly')$('st-fly').checked=true;
    render();
  }

  root.querySelectorAll('input[name="tv-root"]').forEach(e=>e.addEventListener('change',onRootChange));
  root.querySelectorAll('input[name="tv-strat"],input[name="tv-right"]').forEach(e=>e.addEventListener('change',render));
  ['exp','k1','k2','w'].forEach(id=>{$(id).addEventListener('input',render);$(id).addEventListener('change',render);});
  $('quick').addEventListener('input',onQuick);
  $('btn-today').addEventListener('click',()=>{$('exp').value=etToday();render();});
  $('btn-next').addEventListener('click',()=>{
    const d=toDate($('exp').value||etToday());d.setUTCDate(d.getUTCDate()+1);$('exp').value=toStr(skipWeekend(d));render();
  });
  function copyFrom(btn,srcId,label){
    const t=$(srcId).textContent;
    if(!t)return;
    const done=ok=>{btn.textContent=ok?'已复制':'请手动选中复制';setTimeout(()=>{btn.textContent=label;},1600);};
    try{navigator.clipboard.writeText(t).then(()=>done(true),()=>done(false));}catch(e){done(false);}
  }
  $('copy-main').addEventListener('click',e=>copyFrom(e.currentTarget,'formula','复制公式'));
  $('copy-alt').addEventListener('click',e=>copyFrom(e.currentTarget,'formula-alt','复制这条'));
  render();
})();

# -*- coding: utf-8 -*-
"""
每日增量构建脚本（幂等，可重复运行）：
  输入：data/raw/bars_<PROXY>_<DAY>.json  （390 根 [[O,H,L,C],...]，美东常规盘 09:30-16:00）
        data/raw/trades_<DAY>.json       （[{symbol,datetime,qty,trade_px,comm,realized,code},...]）
  输出：data/master.json（全量主数据）
        data/bundle.js  （window.IBKR_DATA=...，前端直接加载，兼容 file:// 与 GitHub Pages）
  用法：python scripts/ingest.py [--note "本次数据来源说明"]
"""
import json, os, glob, re, sys, datetime, collections, statistics

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW  = os.path.join(ROOT, 'data', 'raw')
DATA = os.path.join(ROOT, 'data')
EST  = datetime.timezone(datetime.timedelta(hours=-5))
BAR_MIN = 390      # 全日常规盘 09:30-16:00
BAR_FLOOR = 200    # 半日市（如平安夜 09:30-13:00）最少 210 根，放宽下限以兼容

def opt_type(sym):
    for t in sym.split():
        if t in ('C','P'): return t
    return None

def exposure(q, cp):
    if not cp: return 0
    if (q>0 and cp=='C') or (q<0 and cp=='P'): return 1
    if (q>0 and cp=='P') or (q<0 and cp=='C'): return -1
    return 0

def proxy_of(sym):
    u = sym.split()[0]
    # SPXW(标普500指数周期权)、XSP(迷你标普500指数) 共用 ^GSPC 指数 1分K；
    # SPY(标普500 ETF 期权) 用 SPY ETF 1分K，避免指数点位(~7000)与 ETF 价格(~700)混淆
    if u in ('SPXW','XSP','SPX'): return 'SPX'
    return u

def start_ts(day):
    return int(datetime.datetime.strptime(day+' 09:30','%Y-%m-%d %H:%M')
               .replace(tzinfo=EST).timestamp())

def load_raw():
    bars = collections.defaultdict(dict)
    for f in sorted(glob.glob(os.path.join(RAW,'bars_*.json'))):
        m = re.match(r'bars_(.+)_(\d{4}-\d{2}-\d{2})\.json$', os.path.basename(f))
        if not m: continue
        p, d = m.group(1), m.group(2)
        arr = json.load(open(f, encoding='utf-8'))
        if len(arr) >= BAR_FLOOR:
            bars[p][d] = arr
    trades = []
    sources = collections.defaultdict(list)
    for f in sorted(glob.glob(os.path.join(RAW,'trades_*.json'))):
        d = os.path.basename(f)[7:17]
        for r in json.load(open(f, encoding='utf-8')):
            r = dict(r); r['date'] = d
            trades.append(r)
            sources[d].append(os.path.basename(f))
    return dict(bars), trades, sources

def align(trades, bars):
    aligned, uncovered = [], []
    seen = set()
    for x in trades:
        key = (x['date'], x['datetime'], x['symbol'], x['qty'], x['trade_px'], x['comm'], x['code'])
        if key in seen: continue  # 重复导入去重
        seen.add(key)
        day, tm = x['datetime'].split(', ')
        h, m, s = map(int, tm.split(':'))
        ts = int(datetime.datetime.strptime(day+' '+tm,'%Y-%m-%d %H:%M:%S')
                 .replace(tzinfo=EST).timestamp())
        p = proxy_of(x['symbol'])
        cp = opt_type(x['symbol']); q = x['qty']
        rec = dict(
            date=day, time=tm, symbol=x['symbol'], proxy=p, qty=q,
            trade_px=x['trade_px'], comm=x['comm'], realized=x['realized'], code=x['code'],
            side='BUY' if q>0 else 'SELL',
            isopen=str(x['code']).startswith('O') or str(x['code']).endswith(';O'),  # O / O;P / CP;O 均为建仓
            exp=exposure(q, cp), cp=cp,
        )
        if 'close_px' in x: rec['close_px'] = x['close_px']  # 账单「收盘价格」= 合约自身收盘价
        blist = bars.get(p, {}).get(day)
        t0 = start_ts(day)
        if blist and t0 <= ts < t0 + len(blist)*60:
            idx = (ts - t0)//60
            o,h_,l,c = blist[idx]
            day_hi = max(b[1] for b in blist); day_lo = min(b[2] for b in blist)
            pos = (c-day_lo)/(day_hi-day_lo) if day_hi>day_lo else 0.5
            fwd = {}
            for n in (1,5,15,30):
                fwd[str(n)] = round((blist[idx+n][3]-c)/c*10000,2) if idx+n<len(blist) else None
            rec.update(idx=idx, pos=round(pos,4), fwd=fwd,
                       bar=[o,h_,l,c], day_hi=day_hi, day_lo=day_lo)
            aligned.append(rec)
        else:
            uncovered.append(rec)
    return aligned, uncovered

def summarize(aligned, uncovered, days):
    opens = [r for r in aligned if r['isopen']]
    closes = [r for r in aligned if not r['isopen']]
    def bucket(pos):
        if pos<0.2: return '0-20% 低位'
        if pos<0.4: return '20-40%'
        if pos<0.6: return '40-60% 中位'
        if pos<0.8: return '60-80%'
        return '80-100% 高位'
    pos_dist = collections.Counter((r['side'], bucket(r['pos'])) for r in aligned)
    fwd = {}
    for n in (1,5,15,30):
        vals = [r['fwd'][str(n)]*r['exp'] for r in opens
                if r['fwd'].get(str(n)) is not None and r['exp']!=0]
        fwd[str(n)] = dict(
            mean_bp=round(statistics.mean(vals),1) if vals else 0,
            win_rate=round(sum(1 for v in vals if v>0)/len(vals)*100,1) if vals else 0,
            n=len(vals))
    chase=fade=neutral=0
    for r in opens:
        if r['exp']>0:
            if r['pos']>0.7: chase+=1
            elif r['pos']<0.3: fade+=1
            else: neutral+=1
        elif r['exp']<0:
            if r['pos']<0.3: chase+=1
            elif r['pos']>0.7: fade+=1
            else: neutral+=1
    tail = [r for r in aligned if r['time'].startswith('15:')]
    pos_pnl = collections.defaultdict(lambda:[0,0.0])
    for r in closes:
        pos_pnl[bucket(r['pos'])][0]+=1; pos_pnl[bucket(r['pos'])][1]+=r['realized']
    hourly = collections.defaultdict(lambda:[0,0,0.0,0.0])
    for r in aligned:
        h=int(r['time'].split(':')[0]); e=hourly[h]
        e[0 if r['isopen'] else 1]+=1; e[2]+=r['realized']; e[3]+=r['comm']
    return dict(
        total_aligned=len(aligned), opens=len(opens), closes=len(closes),
        uncovered=len(uncovered), days=len(days),
        total_trades=len(aligned)+len(uncovered),
        pos_dist={f'{s}|{b}':pos_dist[(s,b)] for s,b in pos_dist},
        fwd=fwd, chase=chase, fade=fade, neutral=neutral,
        tail=dict(count=len(tail), realized=round(sum(r['realized'] for r in tail),2),
                  comm=round(sum(r['comm'] for r in tail),2)),
        pos_pnl={k:[v[0],round(v[1],2)] for k,v in pos_pnl.items()},
        hourly={str(h):[v[0],v[1],round(v[2],2),round(v[3],2)] for h,v in hourly.items()},
        total_realized=round(sum(r['realized'] for r in aligned),2),
        total_comm=round(sum(r['comm'] for r in aligned)+sum(r['comm'] for r in uncovered),2),
    )

def main():
    note = ''
    if '--note' in sys.argv:
        note = sys.argv[sys.argv.index('--note')+1]
    bars, trades, sources = load_raw()
    aligned, uncovered = align(trades, bars)
    all_bar_days = set()
    for dd in bars.values(): all_bar_days.update(dd.keys())
    days = sorted(set(list(all_bar_days) + [r['date'] for r in trades]))
    starts = {d: start_ts(d) for d in days}
    S = summarize(aligned, uncovered, days)

    # 加载既有 ingest_log 并追加本次记录
    master_path = os.path.join(DATA,'master.json')
    log = []
    if os.path.exists(master_path):
        try: log = json.load(open(master_path,encoding='utf-8')).get('ingest_log',[])
        except Exception: log = []
    prev_days = set()
    if log:
        for e in log: prev_days.update(e.get('days',[]))
    new_days = sorted(set(days)-prev_days)
    log.append(dict(
        ts=datetime.datetime.now().strftime('%Y-%m-%d %H:%M:%S'),
        source=note or 'data/raw 增量文件',
        new_days=new_days,
        days=days,
        bars_pulled=[dict(proxy=p, day=d) for p,dd in bars.items() for d in dd],
        trade_count=len(aligned)+len(uncovered),
        aligned_count=len(aligned),
    ))

    master = dict(version=1, days=days, starts=starts, bars=dict(bars),
                  trades=aligned, uncovered=uncovered, summary=S, ingest_log=log)
    json.dump(master, open(master_path,'w',encoding='utf-8'),
              ensure_ascii=False, separators=(',',':'))
    # 前端 bundle
    with open(os.path.join(DATA,'bundle.js'),'w',encoding='utf-8') as f:
        f.write('window.IBKR_DATA=')
        json.dump(master, f, ensure_ascii=False, separators=(',',':'))
        f.write(';\n')
    print('build OK | days=%d trades=%d aligned=%d uncovered=%d bars=%d' % (
        len(days), len(aligned)+len(uncovered), len(aligned), len(uncovered),
        sum(len(dd) for dd in bars.values())))
    print('new days:', new_days)

if __name__=='__main__':
    main()

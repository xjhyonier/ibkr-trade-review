# -*- coding: utf-8 -*-
"""一次性迁移：把既有 aligned.json 落地为 data/raw/ 原始档案，再由 ingest.py 统一构建 master。"""
import json, os, collections

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(os.path.dirname(ROOT), 'ibkr_work', 'aligned.json')
RAW = os.path.join(ROOT, 'data', 'raw')
os.makedirs(RAW, exist_ok=True)

a = json.load(open(SRC, encoding='utf-8'))

# 1) 落地 bars: bars_<PROXY>_<DAY>.json = [[O,H,L,C],...390]
for p, dd in a['bars'].items():
    for d, blist in dd.items():
        ohlc = [[b[1],b[2],b[3],b[4]] for b in blist]
        json.dump(ohlc, open(os.path.join(RAW, f'bars_{p}_{d}.json'),'w',encoding='utf-8'),
                  separators=(',',':'))

# 2) 落地 trades: 按日期归集，保留原始字段（供 ingest 重算对齐）
def raw_trade(r):
    return dict(symbol=r['symbol'], datetime=r['datetime'].replace(', ', ', '),
                qty=r['qty'], trade_px=r['trade_px'], comm=r['comm'],
                realized=r['realized'], code=r['code'])

byday = collections.defaultdict(list)
for r in a['aligned'] + a['uncovered']:
    byday[r['date']].append(raw_trade(r))
for d, ts in byday.items():
    json.dump(ts, open(os.path.join(RAW, f'trades_{d}.json'),'w',encoding='utf-8'),
              ensure_ascii=False, separators=(',',':'))

print('raw bars:', len([f for f in os.listdir(RAW) if f.startswith('bars_')]),
      'raw trade files:', len([f for f in os.listdir(RAW) if f.startswith('trades_')]))

# -*- coding: utf-8 -*-
"""
从 IBKR Activity Statement(HTM) 的「交易」表回填合约收盘价 close_px 到 data/raw/trades_<DAY>.json。
「收盘价格」列 = 该合约自身当日收盘价，与 12-24 账单口径一致。
按 (symbol, datetime, qty, trade_px, comm) 精确匹配，仅补缺，不覆盖已有值；幂等。
用法：python scripts/backfill_close_px.py "<path-to-htm>"
"""
import json, glob, os, sys
from bs4 import BeautifulSoup

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW  = os.path.join(ROOT, 'data', 'raw')

def main():
    if len(sys.argv) < 2:
        print('usage: python backfill_close_px.py <statement.htm>')
        sys.exit(1)
    htm_path = sys.argv[1]
    soup = BeautifulSoup(open(htm_path, encoding='utf-8').read(), 'lxml')
    tbl = soup.find('div', id='tblTransactions_U13982208Body')
    if tbl is None:
        print('ERROR: 交易表未找到'); sys.exit(1)
    pool = {}
    total_rows = 0
    for tr in tbl.find_all('tr'):
        tds = [td.get_text(' ', strip=True) for td in tr.find_all('td')]
        if len(tds) == 11 and tds[1].startswith('2026-'):
            sym, dtm, qty, px, cpx, proceeds, comm, basis, real, mtm, code = tds
            key = (sym, dtm, float(qty), float(px), float(comm))
            pool.setdefault(key, []).append(float(cpx))
            total_rows += 1

    filled = already = miss = 0
    for f in sorted(glob.glob(os.path.join(RAW, 'trades_*.json'))):
        arr = json.load(open(f, encoding='utf-8'))
        changed = False
        for r in arr:
            key = (r['symbol'], r['datetime'], float(r['qty']), float(r['trade_px']), float(r['comm']))
            if r.get('close_px') is not None:
                already += 1
                continue
            vals = pool.get(key)
            if vals:
                r['close_px'] = vals.pop(0)
                filled += 1; changed = True
            else:
                miss += 1
        if changed:
            json.dump(arr, open(f, 'w', encoding='utf-8'), ensure_ascii=False, indent=2)
            print('updated', os.path.basename(f))
    print('HTM rows=%d | filled=%d already=%d miss=%d' % (total_rows, filled, already, miss))

if __name__ == '__main__':
    main()

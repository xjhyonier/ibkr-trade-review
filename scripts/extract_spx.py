# -*- coding: utf-8 -*-
"""从 WorkBuddy tool-results 中提取 ^GSPC 1分K(8天) 并落盘为 bars_SPX_<DAY>.json
每组返回 391 根，最后一根是收盘后异常值 7430.93，取前 390 根常规盘。
用 SPY 同日首根开盘价做比例校验(SPX≈SPY*10)来匹配日期。
"""
import glob, json, os

TR = r'C:/Users/11249/.workbuddy/projects/c-Users-11249-WorkBuddy-2026-12-25-08-56-20/9d07af97-1452-465a-9c99-b813b366d37d/tool-results'
RAW = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'data', 'raw')
DAYS = ['2026-12-14','2026-12-15','2026-12-16','2026-12-17','2026-12-18','2026-12-21','2026-12-22','2026-12-23']

def parse_content(c):
    d = {}
    for l in c.splitlines():
        p = l.split(':', 1)
        if len(p) == 2 and p[0].strip() in ('O','H','L','C'):
            try:
                arr = [round(float(x), 3) for x in p[1].strip().split(',') if x.strip()]
            except ValueError:
                return None
            d[p[0].strip()] = arr
    if set(d) == {'O','H','L','C'} and len(d['O']) >= 390 and all(len(d[k]) == len(d['O']) for k in d):
        return d
    return None

# 收集所有 ^GSPC 候选（首值>6000 判定为指数而非 SPY/QQQ）
cands = []
for f in sorted(glob.glob(os.path.join(TR, '*.txt')), key=os.path.getmtime, reverse=True):
    try:
        c = json.load(open(f, encoding='utf-8')).get('content','')
    except Exception:
        continue
    d = parse_content(c)
    if d and d['O'][0] > 6000:
        cands.append((os.path.basename(f), d))
print('SPX candidates:', len(cands))

# 用 ^GSPC 日线 open/close 精确匹配（来源 Yahoo chart interval=1d）
DAILY = {
    '2026-12-14': (7081.46, 6984.58),
    '2026-12-15': (7019.08, 6893.46),
    '2026-12-16': (6929.51, 6974.08),
    '2026-12-17': (7055.47, 7196.60),
    '2026-12-18': (7199.26, 7301.33),
    '2026-12-21': (7345.25, 7349.16),
    '2026-12-22': (7313.68, 7318.07),
    '2026-12-23': (7316.93, 7378.44),
}
# 全局最优一对一匹配：开盘+收盘双端距离之和最小
import itertools
best_assign, best_cost = None, 1e18
for perm in itertools.permutations(range(len(cands)), len(DAYS)):
    cost = 0
    for i, day in enumerate(DAYS):
        d = cands[perm[i]][1]
        do, dc = DAILY[day]
        cost += abs(d['O'][0]-do) + abs(d['C'][389]-dc)
    if cost < best_cost:
        best_cost, best_assign = cost, perm
matched = {day: cands[perm[i]][1] for i, day in enumerate(DAYS) for perm in [best_assign]}
print('best total cost: %.2f' % best_cost)
for day in DAYS:
    d = matched[day]
    do, dc = DAILY[day]
    print('MATCH %s: 1m O0=%.2f C389=%.2f  vs daily O=%.2f C=%.2f' % (day, d['O'][0], d['C'][389], do, dc))

print('matched days:', sorted(matched))
assert len(matched) == len(DAYS), 'missing days: %s' % (set(DAYS) - set(matched))

for day in DAYS:
    d = matched[day]
    arr = [[d['O'][i], d['H'][i], d['L'][i], d['C'][i]] for i in range(390)]
    # 完整性自检
    for i, (o,h,l,c) in enumerate(arr):
        assert h >= max(o,c,l) - 0.01 and l <= min(o,c,h) + 0.01, (day, i, o,h,l,c)
    out = os.path.join(RAW, 'bars_SPX_%s.json' % day)
    json.dump(arr, open(out, 'w', encoding='utf-8'), separators=(',',':'))
    print('saved', os.path.basename(out), 'O0=%.2f Cend=%.2f' % (arr[0][0], arr[-1][3]))

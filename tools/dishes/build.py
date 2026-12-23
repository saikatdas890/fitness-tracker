"""Calculates the dishes in recipes.json from raw ingredients and writes dishes.json.
usage: python tools/dishes/build.py SOURCES     (the same SOURCES folder as tools/build_foods.py)

How a recipe is read
  in      one line per ingredient: grams, code, what it is. The code is a row of a source table, a part, or another dish.
          Negative grams are taken away again, such as the whey drained off when milk is curdled.
  fry     true: the rule used for the rest of foods.json. The food takes up oil equal to 12% of its raw weight and loses 20% of
          its raw weight as steam. A number: grams of oil taken up, where that rule does not fit. "why" says so.
  cooked  weight when done, in grams. Or
  water   percent of water left when done, for dry foods and sweets, where that is better known than the weight.
  raw     true: not heated, so no vitamins are lost."""
import json, re, sys
from pathlib import Path
import pandas as pd

HERE = Path(__file__).parent
K = ['kcal', 'p', 'c', 'f', 'fib', 'sug', 'sfa', 'ca', 'fe', 'mg', 'k', 'na', 'zn', 'ph', 'va', 'vc', 'fol', 'b1', 'b2', 'b3', 'b6']
COOKING_LOSSES = False   # True takes off what cooking destroys, by the USDA retention factors. The INDB rows of foods.json keep the vitamins of the raw ingredients, so these do too

# IFCT 2017: our name -> (column, factor to our unit). UK and US tables, as INDB ships them: our name -> column
IFCT = dict(p=('protcnt', 1), c=('choavldf', 1), f=('fatce', 1), fib=('fibtg', 1), sug=('fsugar', 1), ca=('ca', 1e3), fe=('fe', 1e3), mg=('mg', 1e3), k=('k', 1e3), na=('na', 1e3),
            zn=('zn', 1e3), ph=('p', 1e3), vc=('vitc', 1e3), fol=('folsum', 1e6), b1=('thia', 1e3), b2=('ribf', 1e3), b3=('nia', 1e3), b6=('vitb6c', 1e3), water=('water', 1))
INDB = dict(kcal='energy_kcal', p='protein_g', c='carb_g', f='fat_g', fib='fibre_g', sug='freesugar_g', ca='calcium_mg', fe='iron_mg', mg='magnesium_mg', k='potassium_mg', na='sodium_mg',
            zn='zinc_mg', ph='phosphorus_mg', vc='vitc_mg', fol='folate_ug', b1='vitb1_mg', b2='vitb2_mg', b3='vitb3_mg', b6='vitb6_mg')
# USDA retention factors (release 6): our name -> column, and which of its rows fits an IFCT code. UK and US rows carry their own.
KEPT = dict(ca='calcium', fe='iron', mg='magnesium', ph='phosphorus', k='potassium', na='sodium', zn='zinc', vc='vitc', b1='vitb1', b2='vitb2', b3='vitb3', b6='vitb6', fol='folate_total', va='vita_re')
ROWS = [(r'D07[456]', 3751), (r'F00[678]', 3309), (r'F01[34]', 3709), (r'C|G009|G010|G016', 3006), (r'D|J|G00|G01[1-8]', 3776), (r'F', 3456),      # tomato, potato, sweet potato, greens, other vegetables, roots
        (r'A01[345]', 432), (r'A', 302), (r'B0(02|04|05|06|11|12|14|16|17|18|19|20|22)', 522), (r'B', 502), (r'E', 151), (r'H', 2203),                # rice, flour, whole pulses, split pulses, fruit, nuts
        (r'L', 2151), (r'M', 103), (r'N', 856), (r'O', 1056), (r'[PS]', 2402)]                                                                       # milk, egg, chicken, meat, fish


def number(x):
    x = pd.to_numeric(x, errors='coerce')   # N, Tr and blanks count as none
    return 0. if pd.isna(x) else float(x)


def load(src):
    """Every source row as {our name: amount in 100 g}, with water."""
    foods, kept = {}, {}
    t = pd.read_csv(src / 'ifct/package/index.csv')
    t.columns = [c.split('; ')[-1] for c in t.columns]
    for _, x in t.iterrows():
        v = {k: number(x[c]) * m for k, (c, m) in IFCT.items()}
        v['kcal'] = number(x.enerc) / 4.184 or 9 * v['f']   # the file has no energy for oils
        v['sfa'] = number(x.fasat) / (1000 if x.fasat > x.fatce else 1)
        v['va'] = (x.retol + x.cartb / 12 + x.carta / 24 + x.crypxb / 24) * 1e6
        if x.code in ('L001', 'L002', 'L003', 'L004'): v['va'] += 10 * v['f']   # no retinol is given for milk; curd, butter and ghee in the UK table hold about 10 µg in a gram of milk fat
        if x.code[0] in 'PQRS': v['b6'] /= 1000             # seafood is in mg, not g, in the file
        foods[x.code] = v
        kept[x.code] = next((n for p, n in ROWS if re.match(p, x.code)), None)
    for name in ('UK', 'US'):
        for _, x in pd.read_excel(src / f'indb/{name}_fct.xlsx').dropna(subset=['food_code']).iterrows():
            v = {k: number(x[c]) for k, c in INDB.items()}
            v['sfa'], v['va'] = number(x.sfa_mg) / 1000, number(x.vita_ug) + number(x.carotenoids_ug) / 12
            if name == 'US': v['c'] = max(0, v['c'] - v['fib'])   # US carbohydrate includes fibre, the others do not
            v['kcal'] = v['kcal'] or 4 * v['p'] + 4 * v['c'] + 9 * v['f']
            v['water'] = max(0, 100 - v['p'] - v['c'] - v['f'] - v['fib'])
            foods[x.food_code] = v
            kept[x.food_code] = None if pd.isna(x.retention_factor) else int(x.retention_factor)
    t = pd.read_excel(src / 'indb/USDA_nrf.xlsx').set_index('retention_factor')
    kept = {c: {k: t.loc[n, 'usda_rf_' + col] / 100 for k, col in KEPT.items()} for c, n in kept.items() if n}
    return foods, kept


def cook(name, book, foods, kept, done):
    """Totals of one recipe, then the amounts in 100 g of the finished food."""
    if name in done: return done[name]
    r, total, weight, water = book[name], dict.fromkeys(K, 0.), 0., 0.
    for line in r['in']:
        g, code = line.split()[:2]
        g, made = float(g), code in book
        v = cook(code, book, foods, kept, done)['v'] if made else foods[code]
        keep = {} if made or r.get('raw') or not COOKING_LOSSES else kept.get(code, {})
        for k in K: total[k] += v[k] * g / 100 * keep.get(k, 1)
        weight += g
        water += v['water'] * g / 100
    solids, oil = weight - water, 0.
    if r.get('fry'):
        oil = .12 * weight if r['fry'] is True else r['fry']
        for k in K: total[k] += foods[r.get('oil', 'T508')][k] * oil / 100
        solids += oil
    out = r.get('cooked') or (solids / (1 - r['water'] / 100) if 'water' in r else weight + oil - .2 * weight if r.get('fry') is True else weight + oil)
    left = out - solids
    assert -.5 < left <= water + .5, f'{name}: {left:.0f} g of water left, {water:.0f} g went in'
    v = {k: x / out * 100 for k, x in total.items()}
    v['water'], v['sfa'] = left / out * 100, min(v['sfa'], v['f'])
    done[name] = {'v': v, 'raw': weight, 'oil': oil, 'out': out}
    return done[name]


def main():
    src, r = Path(sys.argv[1]), json.loads((HERE / 'recipes.json').read_text())
    foods, kept = load(src)
    for code, fix in r['fixes'].items(): foods[code].update({k: x for k, x in fix.items() if k != 'why'})
    book, done, rows = {**r['parts'], **{d['code']: d for d in r['dishes']}}, {}, []
    print(f"{'':6}{'':36}{'one':>12}{'g':>5}{'kcal':>6} | in 100 g: kcal  prot  carb   fat   fib  sug    Na water | raw>done")
    for name in [*r['parts'], *(d['code'] for d in r['dishes'])]:
        x, d = cook(name, book, foods, kept, done), book[name]
        v = x['v']
        print(f"{d.get('code', ''):6}{d.get('name', name)[:35]:36}{d.get('unit', ''):>12}{d.get('grams', 0):5}{v['kcal'] * d.get('grams', 0) / 100:6.0f} | {v['kcal']:14.0f}{v['p']:6.1f}{v['c']:6.1f}{v['f']:6.1f}{v['fib']:6.1f}{v['sug']:5.0f}{v['na']:6.0f}{v['water']:6.0f} | {x['raw']:.0f}>{x['out']:.0f}")
        if 'code' in d: rows.append([d['code'], d['name'], d['unit'], d['grams'], 5, d['cat'], d['diet'], d['alias'], *(float('%.3g' % v[k]) for k in K)])
    (HERE / 'dishes.json').write_text('{"f":[\n' + ',\n'.join(json.dumps(x, ensure_ascii=False, separators=(',', ':')) for x in rows) + '\n]}\n')
    print(len(rows), 'dishes')


if __name__ == '__main__': main()

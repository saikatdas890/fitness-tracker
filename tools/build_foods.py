"""Builds foods.json, the food table.

usage: python3 tools/build_foods.py SOURCES [--list]
  SOURCES/indb           clone of github.com/lindsayjaacks/Indian-Nutrient-Databank-INDB-
  SOURCES/ifct/package   unpacked npm package @ifct2017/compositions
  tools/dishes/dishes.json is merged in when it exists
  --list                 also prints every food as it came out, for reading through

A row is [code, name, unit, grams in one unit, source, category, diet (0 veg, 1 egg, 2 meat or fish), other names, 21 values per 100 g].
Rows stand in the order people eat them: everyday foods, then common ones, then the rest. `tiers` holds where the first two groups end.
`usual` says how many units make one ordinary serving where that is not one, `also` lists more ways to measure a food, `known` the name
most people know it by, and `same` words that mean the same ingredient.

Codes never change, because saved meals point to them. Values change only for the errors listed under CORRECTIONS."""
import json, re, sys
from pathlib import Path
import pandas as pd

HERE = Path(__file__).parent
K = ['kcal', 'p', 'c', 'f', 'fib', 'sug', 'sfa', 'ca', 'fe', 'mg', 'k', 'na', 'zn', 'ph', 'va', 'vc', 'fol', 'b1', 'b2', 'b3', 'b6']
r3 = lambda x: float('%.3g' % x)
words = str.split

# ============================================================ reading the sources
COLUMN = dict(kcal='energy_kcal', p='protein_g', c='carb_g', f='fat_g', fib='fibre_g', sug='freesugar_g', ca='calcium_mg', fe='iron_mg', mg='magnesium_mg', k='potassium_mg', na='sodium_mg',
              zn='zinc_mg', ph='phosphorus_mg', vc='vitc_mg', fol='folate_ug', b1='vitb1_mg', b2='vitb2_mg', b3='vitb3_mg', b6='vitb6_mg')
IFCT = dict(p=('protcnt', 1), c=('choavldf', 1), f=('fatce', 1), fib=('fibtg', 1), sug=('fsugar', 1), ca=('ca', 1e3), fe=('fe', 1e3), mg=('mg', 1e3), k=('k', 1e3), na=('na', 1e3),
            zn=('zn', 1e3), ph=('p', 1e3), vc=('vitc', 1e3), fol=('folsum', 1e6), b1=('thia', 1e3), b2=('ribf', 1e3), b3=('nia', 1e3), b6=('vitb6c', 1e3))
# grams in a spoon or cup of an ingredient, by the first letter of its code
SPOON = dict(tsp=dict(G=2, H=2, B=2, U=2, D=2, A=2.5, M=5, V=2, T=4, X=6, W=6, I=4, L=5, C=.5, K=5, E=5),
             tbsp=dict(D=7, G=7, H=7, B=7, U=7, F=40, A=7, T=13.5, X=20, W=20, I=12, Z=15, L=15, C=5, K=15, E=15, V=8), C=dict(I=200))


def to_grams(amount, unit, code):
    if unit in ('g', 'ml'): return amount
    return amount * SPOON.get(unit, {}).get(str(code)[0], dict(tsp=5, tbsp=15, C=240, sprig=2).get(unit, 1))


# IFCT gives no retinol for milk, so everything made with milk came out without vitamin A. Curd, butter and ghee in the UK table hold about 10 µg in a gram of milk fat
MILK, RETINOL = ('L001', 'L002', 'L003', 'L004'), 10


class Sources:
    def __init__(self, where):
        self.indb = pd.read_excel(where / 'indb/INDB.xlsx')
        self.recipes = r = pd.read_excel(where / 'indb/recipes.xlsx')
        r['grams'] = [to_grams(a, u, c) for a, u, c in zip(r.amount.fillna(0), r.unit.astype(str).str.strip(), r.food_code)]
        self.uk, self.us = pd.read_excel(where / 'indb/UK_fct.xlsx'), pd.read_excel(where / 'indb/US_fct.xlsx')
        t = pd.read_csv(where / 'ifct/package/index.csv')
        t.columns = [c.split('; ')[-1] for c in t.columns]
        self.ifct = t.set_index('code')

    def pure(self, code):
        """100 g of one ingredient."""
        if code == 'soya': return SOYA
        for table in (self.uk, self.us):
            if (table.food_code == code).any(): return self.western(table[table.food_code == code].iloc[0])
        x = self.ifct.loc[code]
        v = {k: float(x[c]) * m if x[c] == x[c] else 0 for k, (c, m) in IFCT.items()}
        if code[0] in 'PQRS': v['b6'] /= 1000   # seafood is in mg in the file, everything else in g
        v['kcal'], v['va'] = x.enerc / 4.184, (x.retol + x.cartb / 12 + x.carta / 24 + x.crypxb / 24) * 1e6 + (RETINOL * v['f'] if code in MILK else 0)
        v['sfa'] = x.fasat / (1000 if x.fasat > x.fatce else 1)
        return v

    def western(self, x):
        n = lambda c: float(pd.to_numeric(pd.Series([x[c]]), errors='coerce').fillna(0).iloc[0])
        v = {k: n(c) for k, c in COLUMN.items()}
        v['sfa'], v['va'] = n('sfa_mg') / 1000, n('vita_ug') + n('carotenoids_ug') / 12
        return v


# ============================================================ corrections
# INDB adds up raw ingredients and never lets water in or out, so some dishes come out as dry powder or as thin soup.
# These are the ones that are plainly wrong. For the whole recipe:
#   water       per cent of water in the finished dish
#   oil         grams of frying oil that stay in the food. Otherwise 12% of the raw weight is assumed, and 20% of it is lost as steam
#   coat        grams of raw dough around a filling. Only the dough takes up 12% of oil, because the filling never touches it
#   fat         per cent of fat in a finished dry snack
#   drain       grams of water in the recipe that are poured away
#   less, more  grams of an ingredient that does not end up in the dish, or that was left out
#   baked       the butter is in the dough, and is not frying fat
#   wet         only a small part of the dish is fried, so the rest loses no water in the oil
# Two errors run through many recipes and are corrected in all of them, in indb_rows:
#   salt        INDB weighs a teaspoon of salt as 2 g, like a ground spice. A level one holds 5 to 6 g (ICMR-NIN and WHO count 5), so sodium came out at less than half.
#               A pinch is right as it is. Where the recipe only says "to taste", or forgets the salt, a dish gets at least the 1% of salt that tools/dishes counts on.
#               Past 2.5% it is too salty to eat, so what is added stops there: some recipes salt the water that vegetables are soaked or boiled in
#   chicken     the Indian table gives skinless breast 9 g of fat, but the fatty acids it lists add up to 2.2 g. The fat now matches the fatty acids, as in tools/dishes/build.py
SALT, SPOONFUL = dict(G528=393, G540=382), dict(tsp=5, tbsp=15)   # mg of sodium in a gram, and grams in a spoon
TO_TASTE, TOO_SALTY, FORGOTTEN = 390, 1000, {'ASC242', 'OSR155'}  # mg of sodium in 100 g, and dishes without salt in the recipe
CHICKEN, LEANER = 'N003', dict(kcal=108 - 168.3, f=2.3 - 9)       # what changes in 100 g of it
# Sprouted moong was taken for the long watery bean sprouts of Chinese cooking. Moong that is soaked and sprouted at home weighs 2.4 times the dry bean
SPROUTS, DRY = 'B501', ('B011', .42)
LEAN = dict(N001=(110, 3.6), N002=(102, 3.2), N003=(108, 2.3))       # kcal and fat of leg, thigh and breast, worked out the same way
SOYA = dict(kcal=327, p=51.5, c=16.4, f=1.2, fib=17.5, sug=9, sfa=.14, ca=241, fe=9.2, mg=290, k=2384, na=20, zn=2.5, ph=674, va=2, vc=0, fol=305, b1=.7, b2=.25, b3=2.6, b6=.57)   # defatted soya, USDA 16117
FIX = {}


def fix(codes, why, **how):
    for c in codes.split():
        assert c not in FIX, c + ' is corrected twice'
        FIX[c] = dict(how, why=why)


fix('ASC096', 'a roasted roti is a third water, not half', water=34)
fix('ASC110 ASC111 ASC464', 'the water in the dough was left out', water=25)
fix('ASC467', 'the water in the dough and the dal was left out', water=30)
fix('ASC461 ASC462 BFP570', 'the water in the batter was left out', water=48)
fix('BFP152 BFP151 ASC474', 'the water in the batter was left out', water=57)
fix('BFP579', 'the water in the batter was left out', water=60)
fix('ASC120 ASC127 ASC128', 'the water the rice soaks up was left out', water=64)
fix('ASC126', 'the water the rice soaks up was left out', water=72)
fix('ASC469', 'the water the rice flakes soak up was left out', water=65)
fix('ASC161 ASC162 ASC163 ASC164 ASC165', 'the water the beans soak up was left out', water=73)
fix('ASC169', 'the water the chickpeas soak up was left out', water=68)
fix('OSR155', 'the water the dal boils in was left out', water=78)
fix('BFP577 BFP578', 'the cooking water was left out', water=69)
fix('BFP554', 'the cooking water was left out', water=74)
fix('OSR137', 'the water in the soup was left out', water=94)
fix('OSR138', 'the water in the soup was left out', water=86)
fix('BFP439', 'the steaming water was counted', water=60)
fix('OSR105', 'the steaming water was counted', drain=600)
fix('BFP278', 'the blanching water was counted', drain=240)
fix('BFP279', 'the blanching water was counted', drain=180)
fix('BFP161 BFP162', 'the water the pasta was boiled in was counted', drain=860)
fix('OSR029', 'the poaching water was counted', drain=480)
fix('OSR076', 'the blanching water was counted, and frying oil with it', drain=960)
fix('OSR075', 'the blanching water was counted', drain=1200, oil=34)
fix('ASC118', 'the whole rice was counted as fried, not only the paneer', oil=6, wet=True)
fix('ASC137', 'the whole plate was counted as fried, not only the cheese balls', oil=14, wet=True)
BOILS = 'the water that boils away was counted'   # the same laboratory has khichdi at 80% water and dals at 83 to 85%
fix('BFP144 OSR107', BOILS, water=80)
fix('ASC151 ASC152 ASC155 ASC156 ASC157 ASC158 ASC159 BFP166 BFP170 BFP172 BFP185 OSR143', BOILS, water=82)   # as thick as the dal tadka of tools/dishes, a little thicker than the laboratory's
fix('OSR139', 'dal makhani simmers for hours until it is thick', water=74)
fix('ASC242', 'the gravy simmers until it is thick', water=70)
fix('ASC215', 'spinach gives up most of its water while it cooks', water=75)
fix('ASC167', 'the recipe takes one cup of water for 50 g of dal, which makes a thick stew and not sambar', water=86)
fix('OSR112', BOILS, water=68)
fix('BFP122', 'the water that bakes away was counted', water=50)
fix('BFP110', 'the juice of the vegetables dries on the tawa', water=39)   # methi paratha in the same list
fix('BFP108 ASC472', 'the juice of the vegetables dries on the tawa', water=45)
fix('BFP563 OSR032 OSR034 OSR036 OSR037', 'cookies are baked until they are nearly dry', water=12)
fix('OSR042', 'cookies are baked until they are nearly dry, and the butter was taken for frying fat', water=12, baked=True)
fix('ASC487', 'the cooking water was left out', water=80)
fix('ASC490', 'the cooking water was left out', water=78)
fix('OSR114', 'a whole batch of sev and its oil was counted, not the handful on top', less={'A504': 140}, oil=70, wet=True)
fix('OSR116', 'a whole batch of sev and its oil was counted, not the handful on top', less={'A504': 155}, oil=15, wet=True)
fix('OSR108', 'a whole batch of sev and its oil was counted, not the handful on top', less={'A504': 200}, oil=22, wet=True)
GRILL = 'the water that meat, fish and vegetables lose in the oven or on the grill was counted'   # roast chicken breast is 65% water and roast goat 68% in the US table. The figure for each dish is an estimate from these
fix('ASC241 BFP212 OSR067', GRILL, water=65)
fix('BFP190 BFP198 BFP199', GRILL, water=66)
fix('ASC251 OSR064', GRILL, water=68)
fix('OSR062', GRILL, water=70)
fix('ASC252 ASC381', GRILL, water=72)
PASTRY = 'only the pastry soaks up oil, and the filling was counted too'
fix('ASC361 ASC362 ASC363', PASTRY, coat=117, water=47)   # water as in the samosa of a laboratory (Asia Pac J Clin Nutr 16:2, Appendix I), which has 10.9 g of fat
fix('BFP431', PASTRY, coat=112, water=47)
fix('ASC365', PASTRY, coat=165)
fix('BFP118', PASTRY, coat=83)
fix('ASC347', PASTRY, coat=87, water=10)
fix('ASC383', PASTRY, coat=150)
fix('OSR152', 'only the bread soaks up oil, and the filling was counted too', coat=434)
fix('OSR102', 'a roasted khakhra is dry', water=5)
fix('OSR147', 'sev is dry and holds far more oil', water=4, fat=36)
fix('OSR148', 'papdi is dry and holds more oil', water=5, fat=28)
fix('OSR119', 'the bananas dry out while they fry', water=4, fat=33)
fix('ASC364 ASC458', 'more water was taken off than the dough holds', water=4)
fix('ASC456', 'the beans and the rice are boiled first', water=45)
fix('OSR020 OSR031 OSR033 OSR035 OSR039 OSR041', 'the butter or ghee is an ingredient, and was taken for frying fat', baked=True)
fix('ASC282 ASC291 BFP338', 'kheer is simmered until it thickens', water=74)
fix('ASC288 ASC289 ASC290 BFP334 BFP336', 'kheer is simmered until it thickens', water=76)
fix('ASC321', 'the milk is boiled down to half', water=61)
fix('OSR025', 'the milk is boiled down to a third', water=57)
fix('ASC346 BFP397', 'the milk is boiled down until it sets', water=26)
fix('ASC337 ASC466 BFP403 BFP560', 'burfi is cooked until it is dry enough to set', water=30)
fix('ASC295', 'the carrots are cooked until nearly dry', water=54)
fix('OSR024', 'the whey is drained off the curd', water=49)
fix('BFP388 BFP389 BFP390 BFP391 BFP392 BFP393', 'the whey and most of the syrup stay behind', less={'I502': 116}, water=48)
fix('ASC348', 'more than half of the syrup stays behind', less={'I502': 130, 'T508': 39}, water=30)
fix('BFP386', 'most of the syrup stays behind, and milk powder was counted as evaporated milk', less={'I502': 115, 'T508': 35, 'L509': 30}, more={'L510': 30}, water=32)
fix('BFP153', 'only the milk of the coconut goes into the batter', less={'H007': 450}, water=52)
fix('BFP204 BFP206', 'soya chunks were counted as tofu, which has a sixth of the protein', less={'B506': 20}, more={'soya': 20})
fix('OSR153', 'soya chunks were counted as tofu, which has a sixth of the protein', less={'B506': 189}, more={'soya': 63, 'K505': 126})
fix('ASC194', 'dried dal vadis were counted as tofu', less={'B506': 10}, more={'B010': 10})
fix('BFP174', 'the dal was left out, and the vadis were counted as tofu', less={'B506': 8}, more={'B010': 38}, water=82)
fix('ASC001', 'half the milk and sugar of the cup of tea ICMR-NIN describes: 50 ml milk, 2 teaspoons sugar', less={'K505': 58}, more={'L002': 50, 'I502': 8})
fix('ASC061', 'two tablespoons of oil were counted for two eggs. This is one of butter', less={'T508': 27}, more={'T500': 14})
fix('OSR002', 'three glasses, not eight, from six tablespoons of sattu, which weigh 10 g each', less={'K505': 1000}, more={'B001': 18})
fix('ASC002', 'one and a half cups of water for one cup of coffee', less={'K505': 250})
fix('ASC021 ASC022', 'the ice cubes were counted as drink', less={'K505': 200})
fix('ASC375', 'the buns were counted twice, and the whole burger as fried', less={'U508': 94}, oil=18)
fix('ASC225', 'the gravy was counted as fried too, and its water was left out', oil=8, water=62)
for oil, codes in {19: 'ASC198 ASC249', 22: 'ASC199', 10: 'ASC200', 13: 'ASC201 ASC202 ASC279 ASC280', 11: 'ASC203 ASC204 ASC205 ASC277', 17: 'ASC206 BFP196', 14: 'ASC207 ASC218 BFP274 BFP275', 12: 'ASC214 BFP207',
                   6: 'ASC216 BFP291', 7: 'ASC224', 20: 'BFP201', 28: 'BFP210', 16: 'BFP246', 15: 'BFP249 BFP250'}.items():
    fix(codes, 'the gravy or the curd was counted as fried too', oil=oil)
# an earlier round for the same reason, as cooked weight over listed weight
DENSE = {'BFP148': 2.1, 'OSR151': 1.6, 'OSR103': 1.6, 'BFP044': 1.8, 'ASC143': 1.3, 'BFP436': 1.35, 'BFP437': 1.3, 'ASC378': 1.3}

# What was corrected in a row of INDB, and the number that stands for it. The texts people read are SOURCE in js/foods.js, in the same order. 2, 3 and 5 are the Indian table, the UK table and tools/dishes
CORRECTED = {'': 0, 'oil': 1, 'weight': 4, 'salt': 6, 'oil salt': 7, 'salt weight': 8, 'oil salt weight': 9, 'chicken salt': 10, 'chicken': 11, 'chicken oil salt': 12, 'oil weight': 13,
             'recipe': 14, 'recipe salt': 15, 'recipe weight': 16, 'oil recipe salt': 17, 'oil recipe weight': 18, 'recipe salt weight': 19, 'chicken salt weight': 20}
SKIP = {'ASC056', 'ASC058', 'BFP485', 'BFP602'}   # boiled eggs with the cooking water counted, a gateau with a vitamin C error, and a second ketchup
IN_GRAVY = {'bowl', 'curry bowl', 'small bowl', 'soup bowl', 'dish', 'souffle dish'}


def salting(R):
    """mg of sodium missing from each recipe, and the recipes that say to salt the dish to taste."""
    rows = R[R.food_code.isin(SALT) & R.ingredient_name_org.astype(str).str.contains('salt|namak', case=False) & R.unit.isin(SPOONFUL)]   # preservatives have the code of salt too
    said = pd.Series([f'{a} {u}' for a, u in zip(rows.amount_org, rows.unit_org)], rows.index)
    x = rows[said.str.contains(r'\d.*(?:tsp|tbsp)')]
    return ((x.unit.map(SPOONFUL) * x.amount - x.grams) * x.food_code.map(SALT)).groupby(x.recipe_code).sum(), set(rows[said.str.contains('taste|required|needed')].recipe_code) | FORGOTTEN


def indb_rows(S):
    """{code: (name, unit, grams in one unit, source, values)} for the dishes of INDB."""
    R, name = S.recipes, S.recipes.food_name.astype(str)
    total = lambda rows: R[rows].groupby('recipe_code').grams.sum()
    weight, water = total(R.grams >= 0), total(name.str.contains('water, distilled', case=False))
    fried = total((R.food_code.astype(str).str.startswith('T') | name.str.contains(r'\boil\b|ghee|vanaspati', case=False)) & (R.grams >= 200))
    salty = set(R[name.str.contains('stock cube|bouillon', case=False) & (R.grams >= 20)].recipe_code)
    fat = {c: S.pure(c)['f'] for c in MILK}
    retinol = R[R.food_code.isin(MILK)].groupby('recipe_code').apply(lambda x: sum(g * fat[c] / 100 * RETINOL for g, c in zip(x.grams, x.food_code)))
    (salt, to_taste), chicken = salting(R), total(R.food_code == CHICKEN)
    sprouts, watery, bean = total((R.food_code == SPROUTS) & R.ingredient_name_org.astype(str).str.contains('moong|gram', case=False)), S.pure(SPROUTS), S.pure(DRY[0])
    oil = {**S.pure('T508'), 'va': 0}
    out = {}
    for _, x in S.indb.iterrows():
        code, title = x.food_code, re.sub(r'\s+', ' ', x.food_name.strip())
        v = {k: float(x[c]) for k, c in COLUMN.items()}
        v['sfa'], v['va'] = x.sfa_mg / 1000, x.vita_ug + x.carotenoids_ug / 24 + retinol.get(code, 0) / weight[code] * 100
        unit = x.servings_unit if isinstance(x.servings_unit, str) else ''
        g = x.unit_serving_energy_kcal / x.energy_kcal * 100 if unit and x.energy_kcal else None
        if code in SKIP or code in salty: continue
        if not unit and re.search(r'masala\)?$|powder|spice blend|stock$|panch phoran', title, re.I): continue
        if abs(4 * v['p'] + 4 * v['c'] + 9 * v['f'] - v['kcal']) > .25 * max(v['kcal'], 20): continue
        if v['na'] > 1500 and not re.search('pickle|achaar|chutney|sauce', title, re.I): continue
        how, w = FIX.get(code, {}), weight[code]
        done, fixed = w, set()
        if code in chicken:
            fixed.add('chicken')
            for k, d in LEANER.items(): v[k] += d * chicken[code] / w
        if code in sprouts:
            fixed.add('recipe')
            for k in v: v[k] = max(0, v[k] + (DRY[1] * bean[k] - watery[k]) * sprouts[code] / w)
        if code in fried.index and not how.get('baked'):
            raw = w - fried[code] - how.get('drain', 0)
            if raw < 20: continue
            wet = how.get('wet') or unit in IN_GRAVY or bool(re.search('curry|kofta|dahi|raita|kadhi|yakhni|korma', title, re.I))
            kept = how.get('oil', .12 * how.get('coat', raw - water.get(code, 0) if wet else raw))
            done = raw + kept - (0 if wet else .2 * raw)
            fixed.add('oil')
            v = {k: max(0, (v[k] * w / 100 - oil[k] * (fried[code] - kept) / 100) / done * 100) for k in v}
        elif 'drain' in how:
            done = w - how['drain']
            v = {k: v[k] * w / done for k in v}
        if how.keys() & {'water', 'fat', 'drain'} or code in DENSE: fixed.add('weight')
        if how.keys() & {'less', 'more'}: fixed.add('recipe')
        v, done = correct(S, v, done, how)
        v = {k: v[k] / DENSE.get(code, 1) for k in v}
        kind, na = kind_of(code, RENAME.get(code, title)), v['na']
        if code in salt: na += salt[code] / (done * DENSE.get(code, 1)) * 100
        if kind != 'side': na = min(na, max(v['na'], TOO_SALTY))
        if code in to_taste and kind != 'drink': na = max(na, TO_TASTE)
        if na > v['na'] * 1.01: fixed.add('salt')
        v = {k: r3(v[k]) for k in K} | dict(na=r3(na))
        v['sfa'] = min(v['sfa'], v['f'])
        out[code] = (title, unit, g and g * done / w, CORRECTED[' '.join(sorted(fixed))], v)
    return out


def correct(S, v, weight, how):
    """Values per 100 g and weight of a recipe after the changes in `how`."""
    t = {k: v[k] * weight / 100 for k in v}
    for sign, change in ((-1, how.get('less', {})), (1, how.get('more', {}))):
        for code, g in change.items():
            weight += sign * g
            if code != 'K505':
                p = S.pure(code)
                t = {k: max(0, t[k] + sign * p[k] * g / 100) for k in t}
    solid = lambda: t['p'] + t['c'] + t['f'] + t['fib'] + .01 * weight
    dry = 1 - how.get('water', 0) / 100
    if 'fat' in how:
        share, p = how['fat'] / 100, S.pure('T508')
        oil = (share * solid() / dry - t['f']) / (1 - share / dry)
        t = {k: t[k] + p[k] * oil / 100 for k in t}
    if 'water' in how: weight = solid() / dry
    return {k: t[k] / weight * 100 for k in t}, weight


# ============================================================ single foods: from IFCT 2017 (source 2) and the UK table (source 3)
SINGLE = {
    21: dict(H503='Makhana, plain (Fox nuts)'),
    2: dict(L002='Cow milk (Doodh)', L001='Buffalo milk', L003='Paneer, plain', L004='Khoya / mawa', M004='Boiled egg (Ubla anda)', M005='Boiled egg white', M007='Omelette, one egg', E012='Banana (Kela)', E001='Apple (Seb)',
            E028='Guava (Amrood)', E039='Mango, ripe (Aam)', E047='Orange (Santra)', E034='Sweet lime (Mosambi)', E049='Papaya (Papita)', E055='Pomegranate (Anar)', E053='Pineapple (Ananas)', E060='Chikoo (Sapota)',
            E065='Watermelon (Tarbooz)', E045='Muskmelon (Kharbooja)', E026='Grapes, green (Angoor)', E035='Litchi', E016='Custard apple (Sitaphal)', E030='Jackfruit, ripe (Kathal)', E051='Pear (Nashpati)', E063='Strawberry',
            E021='Amla (Indian gooseberry)', E017='Dates (Khajur)', E058='Raisins (Kishmish)', E020='Fig, fresh (Anjeer)', E007='Avocado', H001='Almonds (Badam)', H005='Cashews (Kaju)', H021='Walnuts (Akhrot)',
            H018='Pistachios (Pista)', H012='Peanuts (Moongphali)', H007='Fresh coconut (Nariyal)', H020='Sunflower seeds', H014='Flax seeds (Alsi)', I001='Jaggery (Gur)', I002='Sugarcane juice (Ganne ka ras)'),
    3: dict(L520='Curd, plain (Dahi)', T506='Ghee', I502='Sugar (Cheeni)', T508='Cooking oil', T500='Butter', I507='Honey (Shahad)', U511='White bread', U501='Brown bread', L500='Cheddar cheese', X503='Tomato ketchup',
            L505='Processed cheese', V511='Green tea without sugar', V510='Black tea without milk or sugar (Kali chai)', V503='Cola', E518='Orange juice, fresh', I501='Vanilla ice cream', B504='Peanut butter', I509='Dark chocolate', A508='Oats, dry', B506='Tofu', H518='Pumpkin seeds')}


# Ingredients to build recipes from, as they are before cooking: code: (name, unit, grams in one, units offered first, other names, more measures).
# A cup is the 240 ml one of recipes. Names say "raw" where people also eat the food cooked, and the app leaves these out when somebody describes a meal, unless they count or weigh them.
CUP = lambda cup, spoon: ('cup', cup, 1, [['tablespoon', spoon]])
def raw(name, measure, other=''): return (name, *measure[:3], other, measure[3] if len(measure) > 3 else [])


RAW = {
    'A019': raw('Wheat flour (Atta)', CUP(120, 8), 'whole wheat flour, chapati flour'), 'A018': raw('Refined flour (Maida)', CUP(125, 8), 'all purpose flour, plain flour'), 'A504': raw('Gram flour (Besan)', CUP(100, 7), 'chickpea flour'), 'A022': raw('Semolina, raw (Suji/Rava)', CUP(170, 11), 'sooji'),
    'A505': raw('Rice flour (Chawal ka atta)', CUP(150, 10)), 'A503': raw('Cornflour (Corn starch)', ('tablespoon', 8, 1), 'corn flour'), 'A003': raw('Bajra flour (Bajre ka atta)', CUP(120, 8), 'pearl millet flour'), 'A005': raw('Jowar flour (Jowar ka atta)', CUP(120, 8), 'sorghum flour'),
    'A010': raw('Ragi flour (Nachni ka atta)', CUP(120, 8), 'finger millet flour'), 'A006': raw('Maize flour (Makki ka atta)', CUP(120, 8), 'makai atta'), 'A015': raw('Rice, raw (Kachcha chawal)', CUP(190, 12), 'uncooked rice, dry rice'), 'A013': raw('Brown rice, raw', CUP(190, 12)),
    'A011': raw('Rice flakes, dry (Poha)', CUP(80, 5), 'raw poha, chivda, aval'), 'A012': raw('Puffed rice (Murmura)', ('cup', 15, 1), 'muri, pori, kurmura, mamra'), 'A024': raw('Vermicelli, dry (Semiya/Seviyan)', ('cup', 90, 1)), 'A021': raw('Broken wheat, dry (Dalia)', CUP(160, 11), 'bulgur, raw dalia'),
    'I508': raw('Sago, raw (Sabudana)', CUP(150, 10)), 'A009': raw('Quinoa, raw', CUP(170, 11)), 'A507': raw('Pasta, dry', ('cup', 100, 1), 'raw macaroni, raw spaghetti'), 'A008': raw('Sweet corn, raw (Makai)', ('cup', 145, 1, [['cob', 100]]), 'corn, corn kernels, bhutta'),
    'B021': raw('Toor dal, raw (Kachchi arhar dal)', CUP(200, 13), 'tuvar dal raw, uncooked toor dal'), 'B010': raw('Moong dal, raw (Kachchi moong dal)', CUP(200, 13)), 'B013': raw('Masoor dal, raw (Kachchi masoor dal)', CUP(200, 13), 'red lentils raw'), 'B001': raw('Chana dal, raw (Kachchi chana dal)', CUP(200, 13)),
    'B003': raw('Urad dal, raw (Kachchi urad dal)', CUP(200, 13)), 'B011': raw('Whole moong, raw (Sabut moong)', CUP(200, 13)), 'B014': raw('Whole masoor, raw (Sabut masoor)', CUP(190, 12)), 'B004': raw('Whole urad, raw (Sabut urad)', CUP(200, 13)), 'B020': raw('Rajma, raw (Kidney beans)', ('cup', 185, 1), 'dry rajma, uncooked rajma'),
    'B500': raw('Kabuli chana, raw (White chickpeas)', ('cup', 190, 1), 'dry chole, uncooked chickpeas'), 'B002': raw('Kala chana, raw (Black chickpeas)', ('cup', 190, 1)), 'B006': raw('Lobia, raw (Black eyed beans)', ('cup', 170, 1)), 'B016': raw('Moth beans, raw (Matki)', ('cup', 200, 1)),
    'B012': raw('Horse gram, raw (Kulthi)', ('cup', 190, 1)), 'B017': raw('White peas, raw (Safed matar)', ('cup', 200, 1), 'dry peas, vatana'), 'B025': raw('Soya beans, raw', ('cup', 185, 1)), 'soya': raw('Soya chunks, dry (Nutrela)', ('cup', 50, 1), 'soya granules, meal maker'),
    'G017': raw('Onion, raw (Pyaaz)', ('onion', 100, 1, [['small onion', 60], ['large onion', 150], ['tablespoon', 10]])), 'D075': raw('Tomato, raw (Tamatar)', ('tomato', 90, 1, [['small tomato', 60], ['large tomato', 130]])), 'F006': raw('Potato, raw (Aloo)', ('potato', 100, 1, [['small potato', 60], ['large potato', 170]])),
    'F002': raw('Carrot, raw (Gajar)', ('carrot', 70, 1, [['large carrot', 110]])), 'D043': raw('Cucumber, raw (Kheera)', ('cucumber', 200, 1, [['small cucumber', 120]])), 'F001': raw('Beetroot, raw (Chukandar)', ('beetroot', 100, 1), 'beet'), 'F010': raw('Radish, raw (Mooli)', ('radish', 120, 1)),
    'D033': raw('Capsicum, raw (Shimla mirch)', ('capsicum', 100, 1), 'bell pepper, green pepper'), 'D036': raw('Cauliflower, raw (Phoolgobhi)', ('cup', 100, 1, [['whole cauliflower', 500]]), 'gobi'), 'C015': raw('Cabbage, raw (Pattagobhi)', ('cup', 80, 1, [['whole cabbage', 700]]), 'patta gobi, band gobi'),
    'C033': raw('Spinach, raw (Palak)', ('cup', 30, 1, [['bunch', 250]])), 'D050': raw('French beans, raw (Farasbi)', ('cup', 100, 1), 'beans, green beans'), 'D061': raw('Peas, raw (Matar)', ('cup', 145, 1, [['tablespoon', 10]]), 'green peas'), 'D056': raw('Okra, raw (Bhindi)', ('cup', 100, 1, [['piece', 12]]), 'lady finger, ladies finger'),
    'D031': raw('Brinjal, raw (Baingan)', ('brinjal', 150, 1, [['small brinjal', 50]]), 'eggplant'), 'D007': raw('Bottle gourd, raw (Lauki)', ('cup', 120, 1, [['whole bottle gourd', 600]]), 'ghiya, dudhi'), 'D068': raw('Ridge gourd, raw (Turai)', ('cup', 100, 1, [['whole ridge gourd', 250]]), 'tori, turiya, beerakaya, peerkangai'),
    'D004': raw('Bitter gourd, raw (Karela)', ('karela', 100, 1), 'bittergourd'), 'D066': raw('Pumpkin, raw (Kaddu)', ('cup', 115, 1)), 'D060': raw('Pointed gourd, raw (Parwal)', ('piece', 30, 4), 'potol'), 'D054': raw('Ivy gourd, raw (Tindora)', ('cup', 100, 1), 'kundru, tendli, kovakkai'),
    'D039': raw('Cluster beans, raw (Gavar)', ('cup', 100, 1), 'guar'), 'D046': raw('Drumstick, raw (Sahjan)', ('piece', 20, 2), 'moringa, munagakaya, murungakkai'), 'D073': raw('Round gourd, raw (Tinda)', ('piece', 50, 2)), 'F013': raw('Sweet potato, raw (Shakarkand)', ('sweet potato', 130, 1)), 'F004': raw('Colocasia, raw (Arbi)', ('piece', 40, 3), 'taro'),
    'D063': raw('Raw banana (Kachcha kela)', ('raw banana', 120, 1), 'plantain, vazhakkai'), 'D057': raw('Raw mango (Kairi)', ('raw mango', 150, 1), 'kachcha aam, green mango'), 'J001': raw('Mushrooms, raw (Khumb)', ('cup', 70, 1, [['mushroom', 15]]), 'button mushrooms'), 'D077': raw('Zucchini, raw', ('cup', 120, 1)),
    'C020': raw('Fenugreek leaves, raw (Methi)', ('cup', 30, 1, [['bunch', 150]])), 'C002': raw('Amaranth leaves, raw (Chaulai)', ('cup', 30, 1)), 'C008': raw('Bathua leaves, raw', ('cup', 30, 1)), 'C025': raw('Lettuce, raw', ('leaf', 10, 3)), 'D058': raw('Spring onion, raw (Hara pyaaz)', ('stalk', 15, 2)),
    'G008': raw('Green chilli (Hari mirch)', ('chilli', 4, 1)), 'G014': raw('Ginger, raw (Adrak)', ('inch', 8, 1, [['teaspoon', 5], ['tablespoon', 15]]), 'ginger paste'), 'G012': raw('Garlic, raw (Lahsun)', ('clove', 3, 1, [['teaspoon', 5]]), 'garlic paste'), 'G009': raw('Coriander leaves (Hara dhania)', ('tablespoon', 3, 1, [['cup', 16], ['bunch', 50]]), 'cilantro, dhania patta'),
    'G016': raw('Mint leaves (Pudina)', ('tablespoon', 3, 1, [['cup', 16]])), 'G010': raw('Curry leaves (Kadi patta)', ('sprig', 2, 1)), 'E033': raw('Lemon juice, plain (Nimbu ka ras)', ('lemon', 30, 1, [['tablespoon', 15], ['teaspoon', 5]]), 'lemon, nimbu, lime'), 'E064': raw('Tamarind (Imli)', ('tablespoon', 15, 1), 'tamarind paste'),
    'H006': raw('Dry coconut (Sukha nariyal)', ('tablespoon', 5, 1, [['cup', 80]]), 'copra, desiccated coconut'), 'H011': raw('Sesame seeds (Til)', ('tablespoon', 9, 1, [['teaspoon', 3]])), 'H500': raw('Melon seeds (Magaz)', ('tablespoon', 9, 1)), 'H506': raw('Chia seeds', ('tablespoon', 12, 1)),
    'N003': raw('Chicken breast, raw, skinless', ('piece', 150, 1), 'raw chicken, chicken fillet, boneless chicken'), 'N002': raw('Chicken thigh, raw, skinless', ('piece', 100, 1)), 'N001': raw('Chicken leg, raw, skinless', ('piece', 100, 1), 'chicken drumstick'), 'N500': raw('Chicken with skin and bone, raw', ('piece', 100, 1), 'curry cut chicken, whole chicken'),
    'O003': raw('Mutton, raw (Gosht)', ('piece', 40, 3), 'goat meat, raw lamb'), 'O502': raw('Mutton mince, raw (Keema)', ('cup', 225, 1), 'raw keema'), 'S006': raw('Fish, raw (Rohu)', ('piece', 100, 1), 'raw machli, catla'), 'P057': raw('Pomfret, raw (Paplet)', ('piece', 100, 1)), 'P034': raw('Mackerel, raw (Bangda)', ('piece', 80, 1), 'ayala'),
    'S008': raw('Prawns, raw (Jhinga)', ('piece', 12, 8), 'raw shrimp'), 'M001': raw('Egg, raw (Kachcha anda)', ('egg', 50, 1)),
    'L519': raw('Fresh cream (Malai)', ('tablespoon', 15, 1), 'cream, single cream'), 'L508': raw('Condensed milk', ('tablespoon', 20, 1), 'milkmaid, mithaimate'), 'L510': raw('Skimmed milk powder', ('tablespoon', 8, 1), 'milk powder'), 'I503': raw('Brown sugar', ('teaspoon', 4, 1)), 'I504': raw('Icing sugar', ('tablespoon', 8, 1), 'powdered sugar, castor sugar'),
    'T510': raw('Mustard oil (Sarson ka tel)', ('teaspoon', 5, 1), 'sarso tel, kachi ghani'), 'T507': raw('Coconut oil (Nariyal ka tel)', ('teaspoon', 5, 1)), 'T502': raw('Olive oil', ('teaspoon', 5, 1)), 'T509': raw('Sesame oil (Til ka tel)', ('teaspoon', 5, 1), 'gingelly oil, nallennai'),
    'G528': raw('Salt (Namak)', ('teaspoon', 5, 1), 'uppu'), 'G033': raw('Turmeric powder (Haldi)', ('teaspoon', 3, 1)), 'G516': raw('Red chilli powder (Lal mirch)', ('teaspoon', 3, 1)), 'G024': raw('Coriander powder or seeds (Dhania)', ('teaspoon', 2, 1)), 'G025': raw('Cumin seeds or powder (Jeera)', ('teaspoon', 2, 1)), 'G523': raw('Garam masala', ('teaspoon', 2, 1)),
    'H013': raw('Mustard seeds (Rai/Sarson)', ('teaspoon', 3, 1)), 'G031': raw('Black pepper (Kali mirch)', ('teaspoon', 2, 1)), 'G019': raw('Asafoetida (Hing)', ('pinch', .3, 1)), 'G026': raw('Fenugreek seeds (Methi dana)', ('teaspoon', 4, 1)), 'G020': raw('Green cardamom (Elaichi)', ('pod', .3, 2)), 'G023': raw('Cloves (Laung)', ('teaspoon', 2, 1)),
    'G518': raw('Cinnamon powder (Dalchini)', ('teaspoon', 2.5, 1)), 'G029': raw('Carom seeds (Ajwain)', ('teaspoon', 2, 1)), 'G510': raw('Fennel seeds (Saunf)', ('teaspoon', 2, 1)), 'V501': raw('Cocoa powder', ('tablespoon', 6, 1)), 'X501': raw('Soy sauce', ('tablespoon', 16, 1)), 'G532': raw('Vinegar (Sirka)', ('tablespoon', 15, 1))}


def raw_rows(S):
    """{code: (name, unit, None, source, values)}. The soya of the US table gets a code of its own."""
    out = {}
    for code, (name, *_) in RAW.items():
        v = S.pure(code)
        if code in LEAN: v['kcal'], v['f'] = LEAN[code]
        if code == 'B500': v['fib'] = 12.2                 # the UK table has no fibre for chickpeas. This is the figure in the US one
        if code in ('I503', 'I504'): v['c'] = v['sug'] = 100   # as for white sugar
        v['kcal'] = v['kcal'] or 4 * v['p'] + 4 * v['c'] + 9 * v['f']
        v = {k: r3(x) for k, x in v.items()}
        v['sfa'] = min(v['sfa'], v['f'])
        out[code] = (name, '', None, 3 if (S.uk.food_code == code).any() else 21 if code == 'soya' or (S.us.food_code == code).any() else 2, v)
    return out


def made(S, weight, **parts):
    """100 g of something that weighs `weight` and is made of `parts`, in grams."""
    t = [(S.pure(c), g) for c, g in parts.items()]
    return {k: r3(sum(v[k] * g for v, g in t) / weight) for k in K}


ONE_EGG = lambda S: made(S, 60, M001=50, T508=4, G017=10, G528=.5)   # the Indian table has an omelette of unknown size, with too much protein for one egg


def milk(S, fat):
    """Cow milk with cream taken off or added until `fat` per cent is left."""
    v = S.pure('L002')
    return {k: r3(x) for k, x in {**v, 'f': fat, 'kcal': v['kcal'] + 9 * (fat - v['f']), 'sfa': v['sfa'] * fat / v['f'], 'va': v['va'] * fat / v['f']}.items()}


MILKS = dict(L002T=('Toned milk', 3), L002D=('Double toned milk', 1.5), L002F=('Full cream milk', 6))   # the least fat each may have in India (FSSAI)


def single_rows(S):
    out = {**raw_rows(S), **{c: (name, '', None, 5, milk(S, fat)) for c, (name, fat) in MILKS.items()}}
    for src, foods in SINGLE.items():
        for code, name in foods.items():
            v = {k: r3(x) for k, x in S.pure(code).items()}
            if code == 'M007': v = ONE_EGG(S)
            if code == 'M005': v['b6'] = .01            # the table has a slip in this one value
            if code == 'I502': v['c'] = v['sug'] = 100   # the UK table counts sugar as 105 g of simple sugar
            v['kcal'] = v['kcal'] or r3(4 * v['p'] + 4 * v['c'] + 9 * v['f'])   # it has only a trace for tea
            v['sfa'] = min(v['sfa'], v['f'])
            out[code] = (name, '', None, 5 if code == 'M007' else src, v)
    return out


# ============================================================ names that were wrong
RENAME = {
    'ASC052': 'Rice flakes with milk (Doodh poha)', 'ASC053': 'Wheat flakes with milk', 'ASC054': 'Puffed rice with milk (Doodh murmura)', 'ASC055': 'Puffed wheat with milk',   # the values include a glass of milk
    'ASC061': 'Omelette, two eggs with butter',                                            # there were two called "Plain omelette", one with four times the calories of the other
    'OSR075': 'Cauliflower manchurian (Gobi manchurian)', 'ASC130': 'Tomato sauce for pasta',   # INDB called the first one cabbage, and left "sauce" out of the second
    'OSR074': 'Paneer do pyaza', 'OSR045': 'Tutti frutti biscuit', 'ASC133': 'Macaroni cheese pie', 'ASC380': 'Vegetarian scotch egg', 'BFP352': 'Pear chocolate sundae', 'ASC263': 'Waldorf salad', 'ASC257': 'Hawaiian salad',
    'ASC319': 'Trifle pudding', 'ASC003': 'Espresso coffee', 'BFP286': 'Duchess potato', 'BFP144': 'Plain khichdi (Plain khichri/khichdi)', 'OSR099': 'Sago khichdi/khichri (Sabudana khichdi/khichri)',
    'BFP388': 'Cham cham (Chum chum)', 'BFP261': 'Cabbage rolls (dry) (Pattagobhi rolls)', 'BFP262': 'Cabbage rolls (curry) (Pattagobhi rolls)', 'BFP052': 'Indian style egg bhujia (Anda bhujia)', 'ASC280': 'Dahi gunjia'}

# ============================================================ categories, in the order they are shown
CATS = dict(bread='Roti and bread', rice='Rice and khichdi', dal='Dal and beans', veg='Sabzi and vegetables', paneer='Paneer', egg='Eggs', meat='Chicken and mutton', fish='Fish and prawns',
            south='Idli, dosa and breakfast', snack='Snacks and chaat', side='Curd, raita and chutney', fruit='Fruit and nuts', drink='Milk, tea and drinks', sweet='Sweets and desserts',
            bakery='Biscuits and cakes', world='Sandwiches, noodles and pizza', soup='Soups and salads', raw='Spreads and ingredients')
OLD_KEYS = dict(dairy='side', nut='fruit')   # keys of an earlier list that still mean something
# the first pattern that fits the name decides. Forms (soup, sandwich, pakora) come before what is in them
KIND = [
    ('raw', r'\bstock$|^(white|cheese|egg|mushroom|mustard|bread|hot cherry|chocolate) sauce|^pasta (spinach|cheese) sauce|sauce for pasta|(short crust|choux|flaky|flan) pastry|(glace|royal|gum|butter|glace) icing$|frosting|filling$|premix'
            r'|baghar\b.*tadka|^home made|^gravy|infant food|^sajina|cereal|^pulse mix|shishu|^vegetable mix|^moong dal mixture|^banana groundnut|^rice flakes and roasted|^tomato puree|^(ghee|butter|cooking oil|(cheddar|processed) cheese|peanut butter|dark chocolate|oats, dry|tofu)$|^(sugar|honey|jaggery|khoya) '
            r'|\bjam\b(?! (tart|and fruit))|\bjelly\b(?! biscuit)|marmalade|murabba\)|preserves'),
    ('soup', r'\bsoup\b|salad|coleslaw|aspic|thukpa'),
    ('bakery', r'(biscuit|cookies|cream|chiffon|sponge|sandwich|christmas|walnut|banana|carrot|apple|marble|orange|lemon|chocolate|pineapple|dundee|wheat|honey|mango cheese|semolina|millet|cardamom|frutti|eggless|steamed) ?cakes?\b|cake with|biscuit|cookie|ginger bread'
               r'|pastry|\btarts?\b|(cinnamon|meringue|banana|chiffon|nut) pie|cream (bun|puff|shell|horn)|swiss roll|eclair|gateau|fruit loaf|melting moments|choux swans|cheese (straws|horns)|coconut finger|coffee drops|\bflan\b'),
    ('world', r'sandwich|\btoast\b|burger|pizza|spaghetti|pasta|macaroni|lasagne|fettuccine|penne|noodle|chowmein|au gratin|^baked (vegetables|potato with)|vegetarian\)|(cottage|and|macaroni) cheese pie'),
    ('drink', r'\btea\b|coffee(?!.*(cream$|alaska))|cold coffee|\bchai\b|milkshake|lassi\b|squash|punch|lemonade|cooler|juice|jal jeera|canjee|panna|thandai|^(cow|buffalo|saffron) milk|cocoa$|hot chocolate$|smoothie|egg nog|sattu drink|cumin infused|^cola$|mintade|gingo|lem-o-gin|milk drink|sharbat|buttermilk|coconut water'),
    ('sweet', r'kheer(?!e)|halwa|burfi|ladoo|jamun|rasgulla|rasmalai|cham cham|dil bahar|rasbhari|rajbogh|murki|lavang|mal ?pua|shahi tukre|phirni|payasam|shrikhand|rabri|chikki|brittle|poda|kesari b|putharekulu|candy|pudding|(lemon|orange|vanilla|chocolate|pineapple) souffle|mousse|custard|ice cream'
              r'|kulfi|sorbet|puranpoli|charlotte|alaska|sundae|butterscotch|whip$|banana cream|bavarian|fruit delight|stewed|fool$|pavlova|snowballs|pineapple cream|couscous|meethe chawal|sweet rice|banana appam|milk cake'),
    ('side', r'raita|chutney|pickle|\bacha?ar\b|\bdip$|dressing|mayonnaise|ketchup|(tartare|barbeque|chilli) sauce$|^tomato sauce$|^curd, plain'),
    ('snack', r'samosa|pakora|kachori|cutlet|bonda|tikki|\bcha(a)?t\b|bhel|^sev\b|papdi|banana chips|namak paras|mathri|murukku|spring roll|kaathi roll|patties|dhokla|handvo|muthia|khakhra|fritters|cheese balls$|aigrettes|bread roll|manchurian|gobi 65|(sago|carrot|gram) vada|dahi vada|(vegetable|soya) seekh|pav bhaji|dahi gunjia'),
    ('south', r'idli|dosa|uttapam|upma|\bpoha\b|appam|puttu|cheela|chilla|daliya|dalia\)|porridge|cornflakes|(flakes|puffed (rice|wheat)) with milk|pancake|namkeen jave|vada|mashed banana'),
    ('bread', r'\broti\b|parantha|poori|naan|bhatura|thepla|^(white|brown) bread$'),
    ('rice', r'\brice\b|pulao|biryani|khichdi|khichri|\bbhat\b|tahar'),
    ('fish', r'\bfish\b|prawn'),
    ('meat', r'chicken|mutton|meat|keema|roghan|kebab|gushtaba|chops|lamb'),
    ('egg', r'\beggs?\b|omelette|souffle'),
    ('dal', r'\bdal\b|sambar|rasam|kadhi|channa|chickpeas curry|kidney bean curry|lobia|whole (moong|masoor|moth|urad)|lentils|dalma|dhansak|urad|soyabean curry|green gram'),
    ('paneer', r'paneer'),
    ('fruit', r'^(banana|apple|guava|mango|orange|sweet lime|papaya|pomegranate|pineapple|chikoo|watermelon|muskmelon|grapes|litchi|custard apple|jackfruit|pear|strawberry|amla|dates|raisins|fig|avocado|almonds|cashews|walnuts|pistachios|peanuts|fresh coconut|sunflower seeds|flax seeds|pumpkin seeds)\b'),
    ('veg', r'')]
MOVE = {   # code: category, where the name misleads
    'L002T': 'drink', 'L002D': 'drink', 'L002F': 'drink', 'H503': 'fruit',
    'ASC207': 'veg', 'ASC213': 'veg', 'BFP250': 'veg', 'BFP274': 'veg', 'ASC198': 'veg', 'ASC245': 'meat', 'ASC402': 'meat', 'ASC239': 'meat', 'BFP284': 'meat', 'OSR095': 'meat', 'ASC248': 'fish', 'ASC415': 'fish', 'BFP232': 'fish', 'OSR069': 'egg',
    'ASC016': 'drink', 'ASC125': 'sweet', 'ASC273': 'side', 'E016': 'fruit', 'BFP380': 'bakery', 'BFP178': 'dal', 'ASC329': 'bakery', 'ASC395': 'bakery', 'BFP261': 'meat', 'BFP262': 'meat',
    'BFP282': 'world', 'BFP286': 'world', 'BFP287': 'world', 'BFP288': 'world', 'BFP289': 'world', 'BFP291': 'world', 'BFP292': 'world', 'BFP606': 'world', 'BFP294': 'world', 'ASC046': 'world', 'OSR078': 'world', 'OSR079': 'world', 'OSR094': 'egg', 'OSR093': 'egg',
    'BFP290': 'world', 'BFP554': 'rice', 'BFP280': 'dal', 'ASC218': 'veg', 'OSR004': 'sweet', 'BFP362': 'sweet', 'OSR125': 'bakery', 'ASC426': 'bakery', 'CT008': 'snack', 'CT011': 'snack', 'CT012': 'snack', 'CT107': 'world', 'CT110': 'south', 'CT079': 'dal', 'CT080': 'snack', 'CT104': 'drink', 'CT106': 'egg'}


def kind_of(code, name, given=''):
    if code in RAW: return 'raw'
    if code in MOVE: return MOVE[code]
    if given: return OLD_KEYS.get(given, given)
    return next(k for k, p in KIND if re.search(p, name.lower()))


# ============================================================ diet: 0 vegetarian, 1 has egg, 2 has meat, fish, gelatine or meat stock
MEAT = re.compile(r'chick(en)?(?! ?pea)\b|chicken|mutton|\bmeat|keema|\bham\b|bacon|sausage|salami|\bfish|prawn|gelatin|\bjelly\b|bones|worcester|brown stock', re.I)
EGG = re.compile(r'\begg|yolk|mayonnaise|thousand island', re.I)
DIET = {   # where the recipe lets the cook choose, and the choice is a spoonful
    'BFP249': 0, 'BFP250': 0,   # egg or besan to bind the koftas
    'ASC403': 0,                # egg or milk to glaze the pie
    'BFP544': 0, 'BFP542': 0,   # milk or egg white to glaze
    'BFP470': 0,                # mayonnaise or butter
    'M004': 1, 'M005': 1, 'M007': 1}


def diets(S):
    """The strictest ingredient decides, by its code in the source tables and by its name in the cookbook."""
    out = {}
    for code, rows in S.recipes.groupby('recipe_code'):
        flag = 0
        for c, name in zip(map(str, rows.food_code), map(str, rows.ingredient_name_org)):
            if c[0] in 'NOPQS' or c in ('K504', 'K506', 'X507', 'W501') or MEAT.search(name): flag = 2
            elif c[0] == 'M' or c in ('L507', 'X509') or EGG.search(name): flag = max(flag, 1)
        out[code] = flag
    return {**out, **DIET, **{c: 2 if c[0] in 'NOPS' else 1 for c in RAW if c[0] in 'MNOPS'}}


# ============================================================ units and usual servings
# (pattern for the name, unit, grams in one or None for INDB's own weight, units in one serving), by category. The first that fits decides.
# Sizes: a small katori is 155 ml, a cup or glass 200 ml, a tablespoon 15 ml and a teaspoon 5 ml (ICMR-NIN, Dietary Guidelines for Indians, 2011 and 2024). A bowl is 250 ml, the middle of INDB's bowls and the
# size city adults used most in a 2020 portion study (Current Research in Nutrition and Food Science 8:1), which also gives weights: dal fills a bowl with 255 g, dry sabzi with 200 g, rice with 140 to 165 g.
UNITS = dict(
    bread=[('chapati', 'roti', 40, 1), ('white bread', 'slice', 28, 2), ('brown bread', 'slice', 30, 2), ('parantha', 'paratha', None, 1), ('poori', 'poori', None, 2), ('naan', 'naan', 90, 1), ('bhatura', 'bhatura', 70, 1), ('thepla', 'thepla', None, 2), ('roti', 'roti', None, 1)],
    rice=[('boiled rice', 'katori', 100, 1), ('sago', 'bowl', 190, 1), ('khichdi|khichri|curd rice', 'bowl', 250, 1), ('', 'plate', 300, 1)],
    dal=[('dry washed', 'katori', 125, 1), ('dhokli', 'bowl', 250, 1), ('', 'katori', 150, 1)],
    veg=[('stuffed capsicum', 'capsicum', 125, 1), ('stuffed brinjal', 'brinjal', 55, 2), ('stuffed tomatoes', 'tomato', 135, 1), ('bittergourd', 'karela', None, 1), ('crispy', 'katori', 60, 1),
         ('potato (cauliflower|capsicum|fenugreek|with curd)|cabbage and peas|and fenugreek|dry (potato|arbi)|masala arbi|with coconut$|with coconut \\(|okra|bhujia|foogath|\\(dry\\)|yam fried|jalfrezi|stir fry|broccoli|jackfruit sabzi', 'katori', 120, 1), ('', 'katori', 150, 1)],
    paneer=[('paneer, plain', 'cube', 20, 3), ('tikka', 'plate', 300, 1), ('chilli', 'katori', 120, 1), ('', 'katori', 150, 1)],
    egg=[('white', 'egg white', 33, 1), ('one egg', 'omelette', 60, 1), ('stuffed egg', 'omelette', 200, 1), ('omelette', 'omelette', None, 1), ('boiled egg', 'egg', 50, 1), ('deviled', 'egg', 80, 1), ('in a pepper', 'egg', 60, 1), ('fried egg|^scrambled|^baked egg$', 'egg', None, 1),
         ('scotch', 'piece', None, 1), ('bhujia|scrambled', 'katori', 120, 1), ('curry', 'katori', 150, 1), ('tomato sauce', 'serving', 250, 1), ('souffle', 'serving', 150, 1)],
    meat=[('gushtaba', 'piece', 80, 1), ('^mutton chops', 'chop', None, 1), ('masala chops', 'chop', 75, 2), ('shammi|seekh', 'kebab', None, 2), ('chicken kebab', 'kebab', None, 3), ('boti', 'piece', 55, 2), ('tandoori|fried chicken', 'piece', 100, 1), ('roast', 'piece', 133, 1), ('towers', 'piece', None, 1),
          ('cabbage rolls', 'roll', None, 1), ('minced meat pie', 'slice', 120, 1), ('shepherd|afghani|stuffed|souffle', 'serving', 190, 1), ('lemon chicken', 'serving', 200, 1), ('chilli', 'katori', 120, 1), ('', 'katori', 150, 1)],
    fish=[('^fried fish \\(', 'piece', None, 1), ('chips', 'plate', 200, 1), ('^fish tikka', 'piece', 35, 4), ('hariyali', 'piece', 45, 4), ('tandoori', 'piece', 100, 1), ('finger', 'piece', 30, 4), ('orly', 'piece', None, 1), ('lemon butter', 'piece', 100, 1), ('pie', 'slice', 120, 1), ('souffle', 'serving', 150, 1),
          ('stuffed|crispy', 'serving', 180, 1), ('', 'katori', 150, 1)],
    south=[('idli', 'idli', 40, 2), ('masala dosa', 'dosa', None, 1), ('jowar dosa', 'dosa', 70, 1), ('plain dosa', 'dosa', 80, 1), ('dosa', 'dosa', 90, 1), ('uttapam', 'uttapam', None, 1), ('vada', 'vada', None, 2), ('appam', 'appam', None, 2), ('puttu', 'piece', None, 1),
           ('upma', 'bowl', 180, 1), ('poha with curd', 'bowl', 200, 1), ('flakes with milk|puffed|cornflakes', 'bowl', 250, 1), ('poha', 'bowl', 150, 1), ('stuffed cheela', 'cheela', None, 1), ('poshtik', 'cheela', None, 1), ('cheela', 'cheela', None, 2), ('^pancake$', 'pancake', None, 2), ('pancake', 'pancake', None, 1),
           ('mashed|rice dal|lentils|maize|sweet wheat', 'katori', 150, 1), ('daliya\\b(?!\\))|jave', 'bowl', 200, 1), ('', 'bowl', 250, 1)],
    snack=[('kaathi', 'roll', None, 1), ('sprouted moong dal chat', 'bowl', 150, 1), ('corn', 'bowl', 180, 1), ('dahi vadas', 'vada', None, 2), ('dahi gunjia', 'piece', None, 2), ('bread pakora', 'piece', 80, 1), ('egg pakora', 'piece', 38, 2), ('green chilli pakora', 'pakora', None, 4), ('pakora', 'pakora', 28, 4), ('bonda', 'bonda', None, 2),
           ('samosa', 'samosa', 70, 1), ('mathri', 'mathri', None, 2), ('kachori', 'kachori', None, 2), ('cutlet', 'cutlet', None, 1), ('seekh', 'kebab', None, 2), ('sago vada', 'vada', None, 1), ('vada', 'vada', None, 2), ('spring roll', 'roll', None, 2), ('bread roll', 'roll', None, 1), ('cheese balls', 'piece', None, 3), ('patties', 'patty', None, 1),
           ('muthias', 'piece', None, 4), ('tikki', 'tikki', None, 2), ('namak paras|^sev', 'handful', 25, 1), ('khaman', 'piece', None, 3), ('^semolina dhokla', 'piece', 50, 2), ('besan suji', 'piece', None, 1), ('dhokla', 'piece', None, 2), ('aigrettes', 'piece', None, 3), ('manchurian', 'katori', 120, 1), ('gobi 65', 'plate', 130, 1), ('khakhra chaat', 'plate', 180, 1), ('khakhra', 'khakhra', 15, 2),
           ('murukku', 'piece', None, 2), ('bhel', 'plate', 180, 1), ('fritters', 'piece', None, 4), ('chips', 'handful', 20, 1), ('handvo', 'piece', 100, 1), ('papdi', 'papdi', 7, 6), ('pav bhaji', 'plate', 350, 1)],
    side=[('raita|^curd, plain', 'katori', 150, 1), ('gun powder|dessicated', 'tablespoon', 10, 1), ('potato pickle|greens|cabbage|date pickle', 'tablespoon', 15, 1), ('pickle|\\bachar\\b', 'teaspoon', 5, 1), ('', 'tablespoon', 15, 1)],
    fruit=[('banana', 'banana', 100, 1), ('^apple', 'apple', 150, 1), ('guava', 'guava', 120, 1), ('mango', 'mango', 200, 1), ('orange', 'orange', 130, 1), ('sweet lime', 'mosambi', 130, 1), ('papaya|pineapple', 'bowl', 150, 1), ('pomegranate', 'bowl', 150, 1), ('chikoo', 'chikoo', 80, 1), ('watermelon', 'bowl', 150, 1), ('muskmelon', 'bowl', 150, 1),
           ('grapes', 'bowl', 150, 1), ('litchi', 'litchi', 10, 8), ('custard apple', 'custard apple', 120, 1), ('jackfruit', 'bowl', 150, 1), ('pear', 'pear', 150, 1), ('strawberry', 'strawberry', 12, 8), ('amla', 'amla', 25, 1), ('dates', 'date', 8, 2), ('raisins', 'tablespoon', 10, 1), ('fig', 'fig', 40, 2), ('avocado', 'avocado', 140, .5),
           ('almonds', 'almond', 1.2, 10), ('cashews', 'cashew', 1.6, 10), ('walnuts', 'walnut', 5, 2), ('pistachios', 'pistachio', .6, 15), ('peanuts', 'handful', 30, 1), ('coconut', 'tablespoon', 5, 1), ('sunflower', 'tablespoon', 9, 1), ('flax|pumpkin', 'tablespoon', 10, 1)],
    drink=[('squash', 'tablespoon', 18, 2), ('orange juice|cola', 'glass', 200, 1), ('iced tea|cold coffee|milkshake|smoothie', 'tall glass', 300, 1), ('\\btea\\b|coffee|cocoa|chocolate', 'cup', 150, 1), ('', 'glass', 200, 1)],
    sweet=[('shrikhand|rabri', 'katori', 160, .5), ('besan halwa|lotus seed', 'piece', 50, 1), ('halwa|kesari b', 'katori', 130, 1), ('kheer|payasam|phirni|custard$|custard \\(|soft custard', 'katori', 150, 1), ('meethe chawal|sweet rice', 'katori', 120, 1), ('ladoo', 'ladoo', None, 1), ('burfi', 'piece', None, 1), ('jamun', 'gulab jamun', 50, 1), ('rasgulla', 'rasgulla', 50, 1),
           ('rasmalai|cham cham|dil bahar|rasbhari|rajbogh', 'piece', 50, 1), ('murki', 'katori', 90, 1), ('lavang', 'gujiya', None, 1), ('mango malpua', 'malpua', 50, 1), ('mal pua', 'malpua', None, 1), ('shahi tukre|chhena poda', 'piece', None, 1), ('puranpoli', 'puran poli', None, 1), ('milk cake', 'piece', 45, 1), ('kulfi', 'kulfi', 70, 1), ('brittle|chikki', 'piece', None, 1), ('banana appam', 'piece', 30, 2),
           ('putharekulu', 'piece', None, 1), ('ice cream$|ice cream \\(|with(out)? egg', 'scoop', 65, 1), ('candy', 'piece', 15, 1), ('sorbet', 'scoop', 65, 1), ('souffle|mousse|bavarian|delight|whip$|pavlova', 'serving', 120, 1), ('pudding', 'slice', 100, 1), ('stewed|snowballs|couscous', 'katori', 130, 1), ('', 'serving', 150, 1)],
    bakery=[('biscuit|melting|drops|shells|short bread|danish', 'biscuit', None, 2), ('ginger bread', 'biscuit', None, 1), ('cookies', 'cookie', 20, 2), ('straws', 'piece', None, 4), ('swiss roll|cream horns|cheese horns|swans|finger|puffs', 'piece', None, 1), ('buns', 'bun', None, 1), ('eclairs', 'eclair', 70, 1), ('tart', 'tart', None, 1), ('cheesecake|gajar|pineapple cake|honey', 'slice', 90, 1),
            ('tutti frutti cake', 'slice', 70, 1), ('steamed', 'serving', 120, 1), ('date and nut', 'slice', 100, 1), ('pie|flan', 'slice', 100, 1), ('pastry', 'pastry', None, 1), ('sponge cake$', 'slice', 60, 1), ('', 'slice', None, 1)],
    world=[('burger', 'burger', None, 1), ('^cheese pizza', 'slice', 100, 2), ('^pizza', 'slice', 90, 2), ('sesame toast|cheese toast', 'piece', None, 2), ('rolled|ribbon|checker', 'piece', None, 2), ('submarine|prawn|fish sandwich|carrot apple', 'sandwich', None, 1), ('classic club', 'sandwich', 220, 1), ('kidney bean', 'sandwich', 200, 1), ('open', 'sandwich', None, 1), ('sandwich', 'sandwich', None, 1),
           ('baked potato with', 'potato', 155, 1), ('stuffed baked', 'potato', None, 1), ('roast potatoes', 'potato', None, 2), ('duchess', 'piece', None, 2), ('nests', 'piece', None, 1), ('steak', 'piece', None, 1), ('spinach$|mushroom$|sauteed|parsley|baked vegetables|gratin', 'katori', 150, 1), ('pie|basket|lasagne|hot pot', 'serving', 250, 1), ('', 'plate', 300, 1)],
    soup=[('soup|shoraba', 'bowl', 250, 1), ('aspic|jellied|frozen', 'serving', 120, 1), ('fruit salad|pasta|macaroni|potato|russian|chicken|hawaiian|waldorf', 'katori', 120, 1), ('', 'bowl', 150, 1)],
    raw=[('peanut butter', 'tablespoon', 16, 1), ('ghee|butter$|oil$', 'teaspoon', 5, 1), ('^sugar', 'teaspoon', 4, 1), ('^honey', 'teaspoon', 7, 1), ('^jaggery', 'piece', 10, 1), ('khoya', 'tablespoon', 15, 1), ('cheddar|processed', 'slice', 20, 1), ('dark chocolate', 'square', 10, 2), ('oats, dry', 'tablespoon', 10, 4), ('tofu', 'cube', 20, 3), ('amla murabba|gajar ka murabba', 'piece', 30, 1), ('jam|jelly|marmalade|preserves', 'tablespoon', 20, 1), ('stock', 'bowl', 250, 1), ('icing|frosting|filling|chocolate sauce|cherry sauce', 'tablespoon', 20, 1),
         ('sauce for pasta|gravy|vegetable mix|mixture|groundnut|^cereal|^pulse mix|shishu ahar$', 'katori', 150, 1), ('infant food|sajina|premix|roasted channa', 'tablespoon', 10, 3), ('sauce|puree|tadka', 'tablespoon', 15, 1), ('', '100 g', 100, 1)])
# INDB counts the two halves of a sandwich. Here one sandwich is two slices of bread
WHOLE = set(words('ASC023 ASC024 ASC025 ASC026 ASC027 ASC028 ASC029 ASC030 ASC031 ASC032 ASC033 ASC035 ASC036 ASC037 ASC038 ASC039 ASC040 ASC041 ASC042 ASC043 ASC044 BFP455 BFP456 BFP457 BFP458 BFP459 BFP460 BFP461 OSR028'))
UNIT = {   # code: (unit, grams, units in one serving), mostly for the dishes that were added later
    'CT002': ('puri', 37, 6), 'CT003': ('momo', 26, 6), 'CT004': ('momo', 26, 6), 'CT016': ('pav', 40, 2), 'CT018': ('packet', 30, 1), 'CT020': ('piece', 10, 5), 'CT021': ('piece', 20, 5), 'CT022': ('vada', 45, 1), 'CT029': ('small pot', 100, 1), 'CT030': ('modak', 40, 2), 'CT033': ('katori', 150, 1),
    'CT034': ('katori', 150, 1), 'CT036': ('katori', 90, 1), 'CT041': ('katori', 150, 1), 'CT051': ('katori', 150, 1), 'CT060': ('dosa', 65, 2), 'CT061': ('dosa', 45, 2), 'CT063': ('bowl', 250, 1), 'CT065': ('katori', 150, 1), 'CT067': ('idiyappam', 45, 2), 'CT068': ('piece', 22, 5), 'CT071': ('luchi', 23, 3),
    'CT073': ('katori', 150, 1), 'CT075': ('piece', 45, 2), 'CT084': ('piece', 50, 2), 'CT086': ('large bowl', 450, 1), 'CT087': ('large bowl', 450, 1), 'CT089': ('katori', 150, 1), 'CT098': ('piece', 35, 4), 'CT101': ('cup', 150, 1), 'CT108': ('bowl', 250, 1), 'BFP427': ('cutlet', 80, 1), 'BFP560': ('piece', 30, 1), 'ASC425': ('slice', 60, 1), 'ASC426': ('slice', 100, 1),
    'BFP046': ('cheela', 115, 1), 'BFP047': ('cheela', 105, 1), 'H503': ('bowl', 20, 1), 'CT111': ('cheela', 70, 2), 'CT116': ('biscuit', 5.5, 4), 'CT117': ('biscuit', 6, 3), 'CT119': ('katori', 100, 1),   # one recipe of stuffed cheela makes two
    'OSR118': ('piece', 12, 4), 'ASC007': ('glass', 200, 1), 'BFP241': ('katori', 150, 1), 'BFP436': ('vada', 45, 2), 'BFP437': ('vada', 45, 2), 'ASC378': ('vada', 40, 2), 'BFP566': ('vada', 40, 2), 'BFP505': ('biscuit', 15, 2), 'BFP511': ('biscuit', 15, 2),
    'OSR031': ('biscuit', 15, 2), 'OSR032': ('biscuit', 15, 2), 'OSR034': ('biscuit', 15, 2), 'OSR043': ('biscuit', 15, 2), 'OSR045': ('biscuit', 15, 2), 'BFP506': ('biscuit', 36, 1), 'BFP536': ('piece', 60, 1), 'OSR124': ('slice', 90, 1), 'BFP495': ('slice', 100, 1),
    'ASC245': ('katori', 150, 1), 'ASC319': ('serving', 150, 1), 'ASC320': ('serving', 150, 1), 'ASC323': ('serving', 150, 1), 'OSR018': ('serving', 150, 1)}
ALSO = {   # code: more measures, [name, grams] or [name, grams, how many one tap adds], besides the ones the app works out from the unit
    'ASC096': [['small roti', 30], ['large roti', 55]], 'L003': [['katori', 100]], 'ASC361': [['small samosa', 50], ['large samosa', 100]], 'E012': [['small banana', 80], ['large banana', 130]], 'E001': [['small apple', 100], ['large apple', 200], ['bowl', 120]], 'E039': [['bowl', 150]], 'E051': [['bowl', 140]],
    'E028': [['bowl', 150]], 'E053': [['slice', 50]], 'E049': [['slice', 100]], 'E065': [['slice', 280]], 'H001': [['handful', 30]], 'H005': [['handful', 30]], 'H018': [['handful', 30]], 'H021': [['handful', 30]], 'H012': [['tablespoon', 9]], 'H007': [['piece', 20]], 'E058': [['handful', 30]],
    'E035': [['bowl', 150]], 'E063': [['bowl', 140]], 'E026': [['grape', 5, 5]], 'E017': [['handful', 40]], 'ASC352': [['plate', 150]], 'BFP415': [['plate', 150]], 'CT002': [['plate', 222]], 'CT003': [['plate', 156]], 'CT004': [['plate', 156]], 'OSR147': [['tablespoon', 6]], 'CT019': [['tablespoon', 7]],
    'ASC240': [['piece', 75]], 'ASC242': [['piece', 75]], 'CT105': [['bowl', 250]], 'U511': [['large slice', 40]], 'U501': [['large slice', 40]], 'L500': [['cube', 25]], 'L505': [['cube', 25]], 'V503': [['can', 330]], 'I501': [['cup', 100]], 'H518': [['handful', 30]],
    **{c: [['plate', 200]] for c in words('BFP039 BFP040 BFP041 BFP042 BFP043 BFP044 BFP045 BFP578 ASC469')}}


def serving_of(code, name, kind, grams):
    """(unit, grams in one, how many make a serving)"""
    if code in UNIT: return UNIT[code]
    if code in RAW: return RAW[code][1:4]
    _, unit, g, n = next(u for u in UNITS[kind] if re.search(u[0], name.lower()))
    if g is None: g = round(grams * (2 if code in WHOLE else 1))
    return unit, g, n

# ============================================================ other names, words that mean the same, and what people eat most
ALIAS = {   # code: names people type that mean exactly this food. Spelling variants and words in SAME need no entry
    'U511': 'bread, bread slice, milk bread, double roti', 'U501': 'atta bread, wheat bread', 'ASC096': 'roti, phulka, fulka, rotli, poli, wheat roti', 'ASC097': 'paratha, sada paratha, tawa paratha', 'ASC108': 'palak puri', 'ASC142': 'butter naan, plain naan',
    'ASC150': 'makai roti, corn roti, makke di roti', 'CT016': 'pao, bun, dinner roll, pav bread', 'OSR104': 'gujarati thepla',
    'ASC113': 'rice, chawal, bhaat, bhat, white rice, plain rice, steamed rice, cooked rice, basmati rice, annam, sadam, choru', 'ASC115': 'veg pulao, tehri', 'ASC122': 'gosht biryani', 'ASC123': 'veg biryani, veg dum biryani', 'ASC124': 'nimbu rice, nimmakaya pulihora, chitranna',
    'ASC126': 'thayir sadam, mosaranna, perugu annam, daddojanam', 'ASC127': 'puliyogare, pulihora, puliyodarai, imli rice', 'ASC129': 'egg fried rice', 'CT120': 'fried rice, vegetable fried rice, veg chinese rice', 'BFP132': 'vangi bath, vangibath', 'BFP134': 'jeera rice, cumin rice', 'BFP144': 'khichdi, moong dal khichdi, dal khichdi',
    'ASC487': 'masala khichdi', 'CT057': 'bisi bele bhath, bisibelebath, sambar rice, sambar sadam', 'CT091': 'hyderabadi chicken biryani, chicken dum biryani, murgh biryani',
    'ASC155': 'dal, mix dal', 'CT092': 'toor dal, arhar dal, tuvar dal, dal fry, tadka dal, yellow dal, pappu', 'ASC151': 'moong dal, yellow moong dal, mung dal', 'ASC152': 'urad dal, white urad dal', 'ASC153': 'lauki chana dal, dudhi chana dal', 'ASC156': 'green moong dal, sabut moong, hari moong dal',
    'ASC157': 'sabut masoor, whole masoor dal, kali masoor', 'ASC158': 'matki, moth beans, matki usal', 'ASC159': 'sabut urad, whole urad dal', 'ASC161': 'kala chana, kale chane, black chana, kadala curry', 'ASC162': 'chole, chole masala, chana masala, chickpeas, safed chana, punjabi chole',
    'ASC163': 'lobia, chawli, black eyed peas, black eyed beans, raungi, karamani', 'ASC165': 'rajma, rajma masala, kidney beans', 'ASC167': 'sambhar', 'ASC168': 'kadhi, kadhi pakora, punjabi kadhi', 'BFP172': 'dal palak, palak dal, palakura pappu', 'BFP176': 'rasam, charu, saaru, tomato rasam',
    'BFP177': 'nimbu rasam', 'OSR139': 'kali dal, maa ki dal, dal bukhara', 'OSR142': 'chana dal fry', 'OSR143': 'kulthi, kollu, horse gram, hurali, ulavalu', 'OSR144': 'panchratna dal, panchratan dal', 'OSR155': 'langar dal, maa chole di dal',
    'ASC171': 'aloo gobi, gobi aloo, gobi sabzi, cauliflower sabzi', 'ASC172': 'shimla mirch sabzi, capsicum sabzi', 'ASC173': 'cabbage sabzi, patta gobi, band gobi', 'ASC177': 'baingan bharta, vangyache bharit', 'ASC178': 'jeera aloo, aloo fry, potato fry, batata bhaji',
    'ASC179': 'beans poriyal, beans palya, french beans sabzi', 'ASC181': 'cabbage poriyal, cabbage thoran, carrot poriyal', 'ASC187': 'gutti vankaya, ennegayi, bharli vangi', 'ASC193': 'matar masala', 'ASC196': 'nadru, bhein', 'ASC214': 'alur dom, kashmiri dum aloo',
    'ASC217': 'saag, sarson saag, mustard greens', 'ASC218': 'echor, jackfruit curry', 'ASC219': 'aviyal', 'BFP187': 'gatte ki sabzi, rajasthani gatte', 'BFP204': 'soya chunks, soya chunks curry, meal maker curry, nutrela', 'BFP239': 'aloo sabzi, aloo rasedar, batata rassa, potato masala',
    'BFP258': 'mooli ki sabzi, mullangi poriyal', 'BFP263': 'arbi, seppankizhangu', 'BFP269': 'bhindi, bhindi fry, bhindi masala, lady finger, ladies finger, vendakkai fry, bendakaya fry', 'BFP270': 'kurkuri bhindi', 'BFP276': 'aloo gobi matar', 'BFP278': 'stir fried vegetables, sauteed vegetables',
    'BFP279': 'broccoli', 'CT076': 'shuktoni, bengali bitter vegetable stew', 'CT078': 'undhiyo, surti undhiyu, oondhiya', 'CT089': 'navrattan korma, nine gem curry', 'CT090': 'mixed veg, mix veg, sabzi, sabji, subzi, vegetable curry, veg curry',
    'L003': 'paneer, raw paneer, cottage cheese', 'ASC191': 'mutter paneer', 'ASC195': 'paneer masala, paneer ki sabzi', 'ASC215': 'saag paneer', 'ASC222': 'paneer butter masala, butter paneer, paneer makhani, paneer makhanwala', 'ASC381': 'paneer tikka, tandoori paneer',
    'M004': 'egg, anda, ande, hard boiled egg, muttai, guddu, motta', 'M005': 'egg white, egg whites', 'M007': 'omelette, plain omelette, masala omelette, egg omelette', 'ASC057': 'half fry, sunny side up, bullseye', 'ASC059': 'scrambled eggs', 'ASC061': 'double omelette, 2 egg omelette, butter omelette',
    'BFP052': 'egg bhurji, anda bhurji, masala scrambled eggs', 'BFP240': 'egg masala, dimer jhol, muttai kulambu, kodi guddu curry', 'CT106': 'bread omelet, omelette sandwich, bread anda',
    'ASC227': 'rogan josh, mutton rogan josh', 'ASC229': 'keema, keema curry, keema matar', 'ASC234': 'mutton do pyaza', 'ASC237': 'shami kebab', 'ASC240': 'chicken, chicken masala, chicken gravy, kozhi kulambu, kodi kura, murgir jhol', 'ASC242': 'murgh makhani, chicken makhani, chicken butter masala',
    'BFP194': 'mutton, mutton curry, mutton masala, gosht', 'BFP199': 'seekh kebab', 'BFP212': 'grilled chicken, chicken breast, grilled chicken breast, boiled chicken', 'CT070': 'chicken sixty five',
    'ASC246': 'fish, fish masala, meen curry, meen kulambu, chepala pulusu', 'ASC247': 'fish fry, tawa fish, meen varuval', 'BFP223': 'macher jhol, bengali fish curry', 'BFP230': 'prawn curry, prawns masala, shrimp curry, chingri malai curry, chemmeen curry',
    'ASC047': 'dalia, sweet dalia, doodh dalia, broken wheat porridge', 'ASC048': 'suji porridge', 'ASC050': 'oats, oats with milk, milk oats', 'ASC051': 'cornflakes, corn flakes', 'ASC144': 'plain idli', 'ASC146': 'aloo dosa, potato dosa', 'ASC148': 'onion uttapam',
    'ASC378': 'masala vadai, chana dal vada, paruppu vadai', 'BFP036': 'milk vermicelli', 'BFP039': 'upma, rava upma, uppittu', 'BFP040': 'semiya, namkeen seviyan', 'BFP043': 'veg upma', 'BFP044': 'pohe, kanda poha, avalakki, aval upma, atukula upma', 'BFP045': 'aloo poha, batata poha, veg poha, indori poha',
    'BFP148': 'dosa, sada dosa, paper dosa', 'BFP152': 'plain uttapam', 'BFP153': 'palappam, hoppers', 'BFP436': 'medu vada, vada, sambar vada, garelu, ulundu vadai', 'BFP577': 'namkeen dalia, vegetable dalia, dalia upma, masala dalia',
    'OSR100': 'chilla, besan ka chilla, pudla, puda', 'OSR103': 'moong dosa, green gram dosa', 'OSR105': 'puttu', 'CT062': 'rava bath, masala upma, chow chow bath', 'CT063': 'pongal, ghee pongal, katte pongali',
    'ASC149': 'paneer roll, paneer frankie, paneer wrap', 'ASC170': 'sprouts, sprouts chaat, moong sprouts', 'ASC279': 'dahi vada, dahi bhalla, thayir vadai, perugu vada', 'ASC351': 'aloo bhajiya, potato bajji, batata bhajji', 'ASC352': 'pakora, bhajiya, onion bhaji, kanda bhaji, vengaya pakoda',
    'ASC354': 'veg pakora, mix pakora', 'ASC360': 'batata vada, aloo vada', 'ASC361': 'samosa, singara, shingara', 'ASC364': 'matthi, mathi', 'ASC365': 'kachori, dal kachori', 'ASC366': 'cutlet, veg cutlet', 'ASC379': 'sabudana vada', 'ASC411': 'keema puff, mutton puff',
    'ASC412': 'cheese puff', 'ASC474': 'khatta dhokla, white dhokla', 'BFP421': 'fish bhajiya', 'BFP439': 'khaman dhokla, besan dhokla', 'BFP544': 'paneer puff', 'BFP545': 'veg puff, veg patty, curry puff', 'OSR111': 'manchurian, vegetable manchurian', 'OSR112': 'pao bhaji',
    'OSR113': 'murukku, chakli, chakri, jantikalu', 'OSR114': 'bhel', 'OSR116': 'corn chaat, masala corn, sweet corn chaat', 'OSR119': 'nendran chips, banana wafers, upperi', 'OSR147': 'bhujia, bikaneri bhujia, nylon sev', 'OSR148': 'papri',
    'CT002': 'golgappe, puchka, phuchka, gupchup, pani ke batashe', 'CT010': 'kutchi dabeli', 'CT017': 'fries, finger chips, potato fries, aloo fries', 'CT018': 'chips, crisps, aloo chips, lays, batata wafers', 'CT019': 'namkeen, mixture, khara mixture, bombay mix, chiwda, chevdo, farsan',
    'L520': 'curd, dahi, yogurt, plain yogurt, thayir, mosaru, perugu, doi, tok doi', 'X503': 'ketchup, tomato sauce', 'ASC269': 'tomato raita', 'ASC273': 'raita, kheera raita', 'ASC281': 'imli chutney, meethi chutney, sweet chutney', 'ASC385': 'palli chutney, shengdana chutney',
    'ASC386': 'nariyal chutney, thengai chutney, kobbari chutney', 'ASC387': 'mint chutney, pudina chutney', 'BFP444': 'dhania chutney, kothimeera pachadi', 'BFP448': 'podi, idli podi, milagai podi, karam podi', 'BFP450': 'dry coconut chutney', 'BFP601': 'tomato pachadi, thakkali chutney',
    'OSR080': 'lasun chutney', 'OSR081': 'schezwan sauce, szechuan sauce', 'OSR083': 'kanda chutney, ulli chutney', 'OSR098': 'hari chutney, sandwich chutney', 'ASC266': 'mayo', 'BFP312': 'eggless mayonnaise, veg mayonnaise, eggless mayo', 'ASC507': 'achar, pickle, aam ka achar, avakaya, manga oorugai',
    'ASC509': 'mix achar, mixed pickle', 'ASC511': 'nimbu ka achar, lemon pickle, lime pickle', 'ASC513': 'aam ki launji, kairi chutney', 'BFP163': 'chilli sauce', 'CT023': 'papad, papadum, appalam, poppadom, lijjat papad', 'CT024': 'fried papad, fried appalam',
    'E012': 'vazhaipazham, arati pandu, balehannu', 'E028': 'amrud, peru, peyara, koyya pazham', 'E039': 'alphonso, hapus, mambazham, mamidi pandu', 'E047': 'narangi, kamala, kinnow', 'E034': 'musambi, sathukudi, batavi', 'E049': 'pappali, boppayi', 'E055': 'anaar, dalimb, danimma', 'E060': 'chiku, sapodilla',
    'E065': 'kalingad', 'E045': 'cantaloupe, melon', 'E026': 'angur, draksha', 'E035': 'lychee', 'E016': 'sharifa, sitafal, sugar apple', 'E030': 'phanas, panasa', 'E051': 'babugosha', 'E021': 'awla, aonla, nellikai, usirikaya', 'E017': 'pind khajur', 'E058': 'munakka, dry grapes', 'H005': 'mundhiri, jeedipappu',
    'H012': 'shengdana, verkadalai, palli, kadlekai, roasted peanuts', 'H007': 'grated coconut, kobbari', 'H014': 'linseed', 'H518': 'kaddu ke beej',
    'L002': 'milk, dudh, paal, haalu, palu', 'L001': 'bhains ka doodh', 'I002': 'ganna juice', 'ASC001': 'tea, chai, milk tea, chaya, chaha', 'ASC002': 'coffee, milk coffee, hot coffee, coffee with milk', 'ASC005': 'aam ka panna, kairi panha', 'ASC008': 'nimbu pani, shikanji, lemon water, nimbu sharbat, lemon juice',
    'ASC010': 'jeera water, jeera pani', 'ASC014': 'cocoa', 'ASC016': 'banana shake', 'ASC017': 'mango shake', 'ASC018': 'pineapple shake', 'ASC021': 'lassi, meethi lassi, punjabi lassi', 'ASC022': 'namkeen lassi, salt lassi', 'BFP007': 'kahwa', 'BFP008': 'black coffee with sugar', 'BFP011': 'chocolate milk',
    'OSR001': 'bael juice, bel juice, bel sharbat', 'OSR002': 'sattu, sattu sharbat', 'OSR010': 'kesar milk, kesar doodh', 'V503': 'coke, coca cola, pepsi, thums up, sprite, 7up, fanta, limca, mirinda, mountain dew, soft drink, cold drink', 'V510': 'black tea', 'V511': 'green tea', 'E518': 'orange juice, santre ka juice',
    'CT099': 'masala tea, doodh wali chai, cutting chai, adrak chai, ginger tea, elaichi chai', 'CT100': 'tea without sugar, chai without sugar, sugar free chai, pheeki chai', 'CT101': 'black coffee, americano', 'CT102': 'kaapi, filter kaapi, south indian filter coffee, degree coffee',
    'CT103': 'coconut water, elaneer, daab', 'CT104': 'buttermilk, chaas, chaach, mattha, taak, majjige, majjiga, moru, neer mor, sambaram',
    'ASC282': 'kheer, rice pudding, payasam, payesh, paal payasam', 'ASC285': 'seviyan, seviyan kheer, semiya payasam', 'ASC293': 'halwa, sheera, suji halwa', 'ASC295': 'gajar halwa, gajrela', 'ASC302': 'custard', 'ASC321': 'malai kulfi, matka kulfi', 'ASC335': 'barfi, khoya barfi, mawa barfi, milk barfi',
    'ASC339': 'kaju katli, kaju barfi', 'ASC341': 'rava laddu, suji ladoo', 'ASC343': 'ladoo, laddu, besan laddu', 'ASC344': 'til laddu, tilgul, ellu urundai', 'ASC346': 'alwar ka mawa', 'ASC347': 'gujiya, mawa gujiya, ghughra', 'ASC348': 'gulab jamun', 'ASC350': 'shahi tukda, double ka meetha',
    'ASC382': 'chikki, gajak, kadalai mittai', 'ASC467': 'puran poli, holige, obbattu, bobbatlu', 'BFP345': 'caramel pudding, creme caramel', 'BFP388': 'chomchom, chamcham', 'BFP392': 'rosogolla, roshogolla', 'BFP393': 'ras malai', 'OSR014': 'kesari, rava kesari', 'OSR022': 'chena poda', 'OSR025': 'rabdi',
    'I501': 'ice cream', 'CT031': 'kalakhand, alwar kalakand, mishri mawa', 'CT043': 'peda, pedha, mathura peda, kesar peda', 'ASC420': 'cake', 'ASC428': 'vanilla cake, plain cake', 'ASC431': 'black forest cake, black forest', 'ASC440': 'cookies, choco chip cookies',
    'ASC441': 'biscuit, plain biscuit', 'H503': 'phool makhana, lotus seeds, foxnuts', 'L002D': 'low fat milk', 'L002F': 'full fat milk, whole milk', 'ASC452': 'shortbread', 'ASC134': 'noodles, veg noodles, hakka noodles, chow mein', 'ASC135': 'chicken noodles, chicken hakka noodles', 'BFP455': 'sandwich, veg sandwich, vegetable sandwich, bombay sandwich', 'ASC027': 'cheese sandwich', 'ASC036': 'mayo sandwich',
    'ASC133': 'mac and cheese', 'ASC138': 'pasta, penne pasta', 'ASC154': 'sookhi urad dal', 'ASC211': 'jacket potato', 'ASC372': 'chilli cheese toast', 'ASC375': 'burger, veg burger, aloo tikki burger', 'ASC376': 'pizza, margherita pizza', 'CT105': 'maggi, maggi noodles, instant noodles, 2 minute noodles, ramen',
    'CT107': 'cheese toastie, grilled sandwich, bombay cheese toast', 'ASC480': 'veg soup, mixed vegetable soup', 'BFP301': 'salad, green salad, kachumber', 'ASC259': 'sprouts salad', 'ASC265': 'fruit chaat, mixed fruit, fruit bowl', 'OSR133': 'corn soup',
    'I001': 'gud, bellam, vellam', 'T506': 'desi ghee, clarified butter, neyyi, tuppa, toop', 'I502': 'chini, shakkar, white sugar', 'T508': 'oil, tel, refined oil, sunflower oil, vegetable oil', 'T500': 'makhan, maska', 'I507': 'shehad, madhu', 'L505': 'cheese, cheese slice, cheese cube, amul cheese',
    'L004': 'khoa', 'ASC499': 'jam, fruit jam', 'A508': 'raw oats, rolled oats, oatmeal', 'I509': 'chocolate'}
KNOWN = {   # code: the name most people know it by, shown beside the name in lists. '' where the local name only repeats the first
    'V503': 'Soft drink',     'ASC165': 'Rajma', 'ASC162': 'Chole', 'ASC161': 'Kala chana', 'ASC163': 'Chawli', 'ASC168': 'Kadhi pakora', 'ASC222': 'Paneer butter masala', 'ASC381': 'Paneer tikka', 'BFP052': 'Egg bhurji', 'BFP436': 'Medu vada', 'ASC360': 'Batata vada', 'ASC134': 'Veg noodles', 'BFP134': 'Jeera rice', 'ASC124': 'Chitranna',
    'ASC127': 'Puliyogare', 'ASC205': 'Lauki kofta', 'ASC008': 'Nimbu pani', 'ASC010': 'Jeera water', 'ASC467': 'Puran poli', 'ASC347': 'Gujiya', 'ASC339': 'Kaju katli', 'ASC382': 'Chikki', 'ASC350': 'Shahi tukda', 'ASC170': 'Sprouts chaat', 'ASC281': 'Imli chutney', 'ASC513': 'Kairi ki chutney', 'BFP448': 'Idli podi',
    'BFP545': 'Veg puff', 'OSR113': 'Chakli', 'ASC133': 'Mac and cheese', 'BFP566': 'Channa dal ka vada', 'BFP144': '', 'ASC335': ''}
# words for the same thing. Whoever types one of them also finds the names with another. In each group the first word is a single one
SAME = [x.split(', ') for x in (
    'potato, aloo, alu, batata, urulai, urulaikizhangu', 'brinjal, eggplant, aubergine, baingan, begun, vankaya, kathirikai, vangi', 'spinach, palak, palakura', 'okra, bhindi, bhendi, vendakkai, bendakaya', 'cauliflower, gobi, gobhi, phoolgobhi', 'cabbage, pattagobhi, muttaikose',
    'peas, matar, mutter, pattani', 'carrot, gajar', 'radish, mooli, mullangi', 'onion, pyaaz, pyaz, kanda, vengayam, ulli', 'tomato, tamatar, thakkali', 'cucumber, kheera, kakdi', 'lauki, ghiya, dudhi, doodhi, sorakaya, bottle gourd', 'karela, bittergourd, pavakkai, kakarakaya, bitter gourd',
    'pumpkin, kaddu, bhopla', 'fenugreek, methi, menthya', 'coriander, dhania, dhaniya, kothimbir', 'mint, pudina', 'ginger, adrak', 'garlic, lahsun, lasun, lehsun', 'lemon, nimbu, neembu, nimboo, lime', 'coconut, nariyal, thengai, narkel', 'peanut, peanuts, groundnut, moongphali, mungfali, moongfali',
    'semolina, suji, sooji, rava, rawa', 'besan, gram flour', 'poha, aval, avalakki, flattened rice, rice flakes', 'sago, sabudana', 'curd, dahi, yogurt, yoghurt, thayir', 'milk, doodh', 'egg, anda, ande, muttai, dim', 'chicken, murgh, murg, kozhi', 'mutton, gosht, lamb', 'keema, kheema, mince',
    'fish, machli, machhi, machi, meen, macher', 'prawn, jhinga, shrimp, chingri', 'chickpeas, chickpea, chana, channa, chole, chhole', 'rajma, rajmah, kidney bean', 'moong, mung, green gram', 'urad, udad, black gram', 'masoor, lentil, lentils', 'toor, tur, arhar, tuvar', 'cashew, kaju', 'almond, badam',
    'walnut, akhrot', 'pistachio, pista', 'raisins, kishmish', 'dates, khajur, khajoor', 'sesame, til', 'jaggery, gur, gud', 'sugar, cheeni, chini', 'mango, aam', 'banana, kela, kele', 'apple, seb', 'orange, santra, narangi', 'guava, amrood', 'pomegranate, anar', 'pineapple, ananas', 'jackfruit, kathal',
    'grapes, angoor', 'watermelon, tarbooz', 'bajra, pearl millet', 'jowar, sorghum', 'ragi, finger millet, nachni', 'mushroom, khumb', 'capsicum, shimla mirch', 'chilli, mirch, mirchi', 'yam, suran, jimikand, zimikand', 'arbi, arvi, colocasia', 'khoya, khoa, mawa', 'cumin, jeera, zeera', 'veg, vegetable, vegetables',
    'paratha, parantha, prantha, parotta, parota, porotta', 'sabzi, sabji, subji, subzi', 'pakora, pakoda, bhajiya, bhajia, bajji', 'khichdi, khichri, khichadi, khichuri', 'pulao, pulav, pilaf', 'kadai, kadhai, karahi', 'kadhi, karhi', 'kebab, kabab, kabob', 'omelette, omelet, omlet, omlette', 'upma, uppma, uppuma, uppittu',
    'chutney, chatni, pachadi', 'pickle, achar, achaar', 'ladoo, laddu, laddoo', 'burfi, barfi', 'halwa, halva', 'vada, wada, vadai, bada', 'chilla, cheela, chila', 'dalia, daliya', 'vermicelli, semiya, seviyan, sevai', 'korma, kurma, qorma', 'pav, pao', 'roti, chapati, chapathi, phulka, rotti', 'puri, poori',
    'curry, kari, kulambu, kuzhambu', 'milkshake, shake', 'icecream, ice cream', 'peda, pedha', 'rabri, rabdi', 'spicy, masaledar')]
# the order foods are listed in, and what comes first in search
EVERYDAY = """ASC096 ASC113 ASC155 CT092 L520 L002 ASC001 CT099 M004 E012 ASC144 BFP148 ASC146 ASC167 BFP044 BFP045 BFP039 BFP043 ASC097 ASC098 ASC107 CT090 BFP239 ASC171 BFP269 ASC165 ASC162 L003 ASC215 ASC191 ASC222 ASC240 CT091 ASC123 ASC246 BFP240
    M007 ASC386 T506 I502 U511 U501 T500 E001 E039 E047 E028 E049 H001 H012 ASC361 BFP144 ASC151 ASC156 ASC175 ASC177 ASC190 ASC217 OSR139 CT093 OSR142 ASC168 BFP176 ASC214 ASC221 ASC226 CT097 ASC381 BFP052 ASC057 CT106 ASC242 ASC241 CT098 BFP194 ASC122
    ASC247 BFP230 BFP134 ASC115 ASC126 ASC124 ASC142 CT094 ASC352 BFP436 ASC474 CT001 CT002 OSR114 CT105 ASC002 CT102 ASC021 CT104 CT103 ASC008 E065 E026 E055 E034 E053 E060 H005 H021 E017 E058 ASC507 CT023 OSR098 ASC273 BFP301 ASC348 ASC282 ASC293 ASC295
    ASC343 ASC335 BFP392 CT025 ASC441 ASC420 I501 CT019 CT018 ASC134 ASC376 ASC375 BFP455 CT107 CT108 ASC050 I001 I507 T508 L505 X503 V511 V503 B504"""
COMMON = """CT095 CT096 CT066 ASC143 CT082 CT083 CT081 OSR104 ASC150 ASC105 ASC100 ASC099 BFP110 ASC101 ASC103 ASC104 ASC108 ASC109 CT016 CT071 CT077 ASC127 ASC129 ASC114 BFP136 ASC118 CT085 CT057 OSR099 ASC487 BFP556 ASC490 BFP132 ASC152 ASC157 ASC159 ASC158 ASC161 ASC163
    OSR155 OSR144 OSR143 BFP172 ASC153 BFP177 CT074 CT079 CT109 OSR141 OSR145 ASC178 ASC172 ASC173 ASC179 ASC181 ASC192 ASC193 BFP257 ASC184 ASC187 ASC186 BFP604 ASC218 ASC219 BFP187 BFP204 BFP206 BFP263 BFP264 ASC205 ASC204 BFP246 BFP208 ASC216 CT065 CT072 CT075 CT078 CT089 CT088
    CT076 G017 D075 D043 F002 F001 F010 BFP277 BFP278 BFP279 BFP258 ASC195 ASC224 ASC223 OSR077 OSR074 ASC059 M005 ASC061 ASC244 BFP222 ASC227 ASC229 ASC237 BFP199 ASC228 CT070 CT073 BFP212 ASC243 BFP198 BFP223 ASC251 CT084 BFP226 ASC252 BFP579 BFP152 ASC148 ASC147 OSR103 OSR100 ASC462 CT111 ASC469 BFP040 BFP153
    ASC378 ASC047 BFP577 ASC051 OSR105 CT060 CT061 CT062 CT063 CT064 CT067 CT068 CT058 CT059 CT110 ASC052 BFP578 BFP042 CT022 OSR112 CT008 CT009 CT014 CT015 CT005 CT006 CT007 CT010 CT003 CT004 CT011 CT012 ASC149 ASC279 ASC360 ASC351 ASC354 ASC359 ASC358 BFP439 OSR115 ASC365 ASC366
    ASC379 CT017 CT020 CT021 CT013 CT080 OSR111 OSR075 ASC383 ASC364 BFP568 OSR113 OSR119 OSR147 BFP431 ASC363 ASC362 BFP545 OSR102 OSR146 ASC170 OSR116 BFP420 ASC277 ASC269 OSR090 ASC272 ASC281 ASC387 ASC385 BFP448 OSR080 BFP601 OSR083 OSR081 ASC509 ASC511 CT024 CT069 ASC266 BFP312
    E045 E035 E016 E030 E051 E063 E021 E020 E007 H018 H007 H020 H014 H518 L002T L002D L002F H503 CT112 CT113 CT114 CT121 CT116 CT117 CT118 CT119 CT120 L001 CT100 CT101 V510 ASC005 ASC016 ASC017 ASC015 ASC022 BFP024 I002 OSR001 OSR002 OSR005 OSR010 BFP007 ASC014 BFP011 E518 ASC010 ASC285 ASC292 ASC283 ASC299 ASC339 ASC336 ASC340 ASC341 ASC344 ASC346 BFP393 ASC347
    ASC349 ASC350 ASC382 ASC467 OSR014 OSR024 OSR025 ASC321 BFP388 CT026 CT027 CT028 CT029 CT030 CT031 CT032 CT033 CT034 CT035 CT043 CT045 CT056 OSR022 ASC304 ASC305 ASC302 ASC440 ASC442 ASC428 ASC430 ASC431 ASC452 ASC408 BFP534 ASC423 ASC024 ASC027 ASC036 ASC028 ASC372 ASC135 ASC138
    ASC133 BFP122 ASC141 ASC211 ASC480 OSR133 ASC092 ASC265 ASC259 CT086 CT087 L500 L004 ASC499 A508 B506 I509"""


# ============================================================ putting it together
def main(where, listing):
    S = Sources(Path(where))
    flags, keys, rows, usual = diets(S), list(CATS), [], {}
    found = {**single_rows(S), **indb_rows(S)}
    for code, (name, _, grams, src, v) in found.items():
        name = RENAME.get(code, name)
        kind = kind_of(code, name)
        unit, g, n = serving_of(code, name, kind, grams)
        rows.append([code, name, unit, g, src, kind, flags.get(code, 0), ALIAS.get(code) or (RAW[code][4] if code in RAW else '')] + [v[k] for k in K])
        if n != 1: usual[code] = n
    dishes = HERE / 'dishes/dishes.json'
    if dishes.exists():
        for r in json.loads(dishes.read_text(encoding='utf-8'))['f']:
            r[5] = kind_of(r[0], r[1], r[5])
            if r[0] in UNIT:
                r[2], r[3], n = UNIT[r[0]]
                if n != 1: usual[r[0]] = n
            r[7] = ALIAS.get(r[0], r[7])
            rows.append(r)
    first, second = EVERYDAY.split(), COMMON.split()
    place = {c: i for i, c in enumerate(first + second)}
    known = {r[0] for r in rows}
    assert len(place) == len(first + second) and place.keys() <= known, 'a code in the order list is repeated or unknown'
    rows.sort(key=lambda r: place.get(r[0], len(place)))
    for table in (ALIAS, KNOWN, UNIT, ALSO, MOVE, RENAME, FIX, DENSE, DIET): assert table.keys() <= known, (table.keys() - known)
    check(rows)
    if listing: show(rows, usual)
    for r in rows: r[5] = keys.index(r[5])
    dump = lambda x: json.dumps(x, ensure_ascii=False, separators=(',', ':'))
    head = dict(v=2, k=K, cats=[[k, CATS[k]] for k in keys], tiers=[len(first), len(place)], usual=usual, also={**ALSO, **{c: x[5] for c, x in RAW.items() if x[5]}}, known=KNOWN, same=SAME)
    (HERE.parent / 'foods.json').write_text('{' + ',\n'.join(f'"{k}":{dump(x)}' for k, x in head.items()) + ',\n"f":[\n' + ',\n'.join(dump(r) for r in rows) + '\n]}\n', encoding='utf-8')
    print(len(rows), 'foods,', len(FIX), 'corrected')


def check(rows):
    names = [r[1].lower() for r in rows]
    assert len(set(r[0] for r in rows)) == len(set(names)) == len(rows), 'a code or a name is used twice'
    for r in rows:
        v = dict(zip(K, r[8:]))
        assert len(r) == 8 + len(K) and all(x >= 0 and x == x for x in v.values()), r[:2]
        assert r[3] > 0 and r[5] in CATS and r[6] in (0, 1, 2) and v['sfa'] <= v['f'] + .01, r[:7]


def show(rows, usual):
    for key, label in CATS.items():
        some = [r for r in rows if r[5] == key]
        print(f'\n## {key}: {label} ({len(some)})')
        for r in some:
            n = usual.get(r[0], 1)
            print(f"{r[0]} {'·EM'[r[6]]} {r[1]} | {n:g} {r[2]} {n * r[3]:g} g {n * r[3] * r[8] / 100:.0f} kcal | {r[8]:g}/100 | {r[7]}")


if __name__ == '__main__':
    if len(sys.argv) < 2: sys.exit(__doc__)
    main(sys.argv[1], '--list' in sys.argv)

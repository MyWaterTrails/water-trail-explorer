import json,re,sys,os,urllib.request
# Run from the repo root: python3 tools/build_data.py
# Needs: pip install shapely
CACHE='data/source/cache/'
SRC={'boroughs.geojson':'https://raw.githubusercontent.com/dwillis/nyc-maps/master/boroughs.geojson',
     'x_geojson-counties-fips.json':'https://raw.githubusercontent.com/plotly/datasets/master/geojson-counties-fips.json'}
os.makedirs(CACHE,exist_ok=True)
for f,u in SRC.items():
    if not os.path.exists(CACHE+f):
        print('downloading',u); urllib.request.urlretrieve(u,CACHE+f)
from shapely.geometry import shape,box,Point
from shapely.ops import unary_union
D=CACHE
LON0,LON1,LAT0,LAT1=-74.28,-73.68,40.47,40.93
import math
# Web Mercator pixel coordinates at zoom Z0, offset so the map's top-left corner is 0,0.
# This matches standard web map tiles, so tiles and pins line up.
Z0=12
def MX(lon): return (lon+180)/360*256*2**Z0
def MY(lat):
    r=math.radians(lat); return (1-math.log(math.tan(r)+1/math.cos(r))/math.pi)/2*256*2**Z0
X0,Y0=MX(LON0),MY(LAT1)
def P(lon,lat): return (MX(lon)-X0,MY(lat)-Y0)
W,H=P(LON1,LAT0)
K=1/((LAT1-LAT0)/H)  # world units per degree latitude (approx), used for simplification scale
B=box(LON0-.01,LAT0-.01,LON1+.01,LAT1+.01)
def path(g,tol):
  g=g.simplify(tol,preserve_topology=True); out=[]
  for p in getattr(g,'geoms',[g]):
    if p.geom_type!='Polygon' or p.area<tol*tol*30: continue
    for ring in [p.exterior,*p.interiors]:
      pts=[P(*c) for c in ring.coords]
      out.append('M'+'L'.join(f'{x:.1f} {y:.1f}'.rstrip('0').rstrip('.') if False else f'{round(x,1):g} {round(y,1):g}' for x,y in pts[:-1])+'Z')
  return ''.join(out)
bf=json.load(open(D+'boroughs.geojson'))['features']
bor={f['properties']['BoroName']:shape(f['geometry']) for f in bf}
mains=[shape(f['geometry']).intersection(B) for f in json.load(open(D+'x_geojson-counties-fips.json'))['features'] if f['id'][:2] in('34','36') and f['id'] not in('36061','36047','36081','36005','36085')]
main=unary_union([m for m in mains if not m.is_empty]).difference(unary_union(list(bor.values())).buffer(0.0025))
land={'w':round(W),'h':round(H),'z0':Z0,'x0':round(X0,3),'y0':round(Y0,3),'main':path(main,0.0004),'boro':[{'n':n,'d':path(g,0.00012)} for n,g in bor.items()]}
# labels for boroughs (representative point)
for b in land['boro']:
  rp={'Manhattan':(-73.972,40.785),'Brooklyn':(-73.95,40.65),'Queens':(-73.80,40.71),'Bronx':(-73.87,40.855),'Staten Island':(-74.15,40.585)}[b['n']]
  b['x'],b['y']=[round(v) for v in P(*rp)]
WATER=[('Hudson River',-74.025,40.80),('East River',-73.965,40.755),('Harlem River',-73.928,40.835),('Upper Bay',-74.05,40.665),('Lower Bay',-74.03,40.545),('Jamaica Bay',-73.84,40.615),('Long Island Sound',-73.75,40.83),('Arthur Kill',-74.215,40.565),('Raritan Bay',-74.235,40.49),('Atlantic Ocean',-73.80,40.52),('Flushing Bay',-73.858,40.765),('Kill Van Kull',-74.11,40.648)]
land['water']=[{'n':n,'x':round(P(a,b)[0]),'y':round(P(a,b)[1])} for n,a,b in WATER]
WW={
'Hudson River':['Pier 26 kayak dock','Pier 40 public access dock','Gansevoort Peninsula','Pier 66 kayak dock','35th Street Beach','Pier 84 kayak dock','Pier 96 kayak dock','59th St boat ramp','Fort Washington Park beach','Dyckman Street beach'],
'Harlem River & Spuyten Duyvil':['Spuyten Duyvil beach','Muscota Marsh dock','West 202nd St kayak launch','Swindler Cove Park boat landing','Bronx Kill West'],
'East River':['Stuyvesant Cove beach','Brooklyn Bridge Beach','Dumbo Cove (Main Street Beach)','Pier 2 Kayak dock','Pier 4 Beach','Wallabout Channel rowing dock','North 4th St beach','North 9th Street kayak launch','Bushwick Inlet','Hunters Point South kayak launch','Gantry State Park recreational dock','Anable Basin kayak dock','Halletts Cove Beach','Rock Dock landing','Randalls Island Beach','Barretto Point Park boat ramp','Clason Point Park boat launch','McNeil Park kayak launch','Francis Lewis Park kayak launch'],
'Newtown Creek':['Manhattan Ave. Street End Park','Newtown Creek Nature Walk','North Brooklyn Community Boathouse dock','Plank Road landing'],
'Bronx River':['Soundview Park kayak launch','Hunts Point Riverside Park','Concrete Plant Park','Starlight Park','West Farms Rapids boat launch','Shoelace Park boat launch'],
'Flushing Bay & Creek':['Flushing Bay boat ramp','Flushing Creek beach','Big Rock Beach'],
'Little Neck Bay & the Sound':['Fort Totten kayak launch','Bayside Marina boat ramp','Pelham Bay Park kayak launch'],
'Upper Bay, Red Hook & Gowanus':['Pier 101','Buttermilk Beach','Valentino Pier beach','Oyster Island','Bush Terminal Park Pier 5','Bush Terminal Park Lagoons','19th St Canoe Launch'],
'Narrows, Lower & Raritan Bays':['Denyse Pier/Fort Hamilton Beach','Kaiser Park','Alice Austen House/Buono Beach kayak launch','Fort Wadsworth Beach','South Beach kayak launch','Midland Beach kayak launch','Great Kills kayak launch','Lemon Creek Park kayak launch','Conference House Park kayak launch'],
'Arthur Kill':['Old Place Creek kayak launch','Fresh Kills kayak landing'],
'Jamaica Bay & Rockaway Inlet':['Sebago Canoe Club','Floyd Bennett Field Seaplane Ramp','Plumb Beach kayak launch','Canarsie Pier kayak launch','North Channel Beach kayak launch','Gerritsen Creek kayak launch','Riis Landing beach','Idlewild kayak launch','Bayswater Park kayak launch','Bay Breeze Park beach kayak launch','Mill Basin Marina kayak launch','Fresh Creek kayak launch','Hendrix Creek kayak dock','Rockaway Point kayak launch','Mill Basin kayak launch'],
}
ww={n:w for w,ns in WW.items() for n in ns}
sites=json.load(open('data/raw_sites.json'))
def has(d,*ws): return any(w in d for w in ws)
for i,s in enumerate(sites):
  s['name']=s['name'].strip(); n=s['name']; d=s['desc'].lower()
  s['id']=re.sub(r'[^a-z0-9]+','-',n.lower()).strip('-')
  s['waterway']=ww[n]
  pt=Point(s['lon'],s['lat']); s['borough']=min(bor,key=lambda b:bor[b].distance(pt))
  if n=='Oyster Island': s['borough']='Upper Bay'
  acc=[]
  if has(d+n.lower(),'beach','sand'): acc.append('Beach')
  if 'ramp' in d: acc.append('Ramp')
  if has(d,'dock','pier') and not has(d,'beach'): acc.append('Dock')
  elif 'floating dock' in d or 'dock launch' in d: acc.append('Dock')
  if has(d,'steps','stairs'): acc.append('Steps')
  s['access']=list(dict.fromkeys(acc)) or ['Shore']
  t=[]
  # tide and hazard notes are no longer generated (some contradicted the KML descriptions); paddlers read the source description instead
  # if has(d,'mud','muck'): t.append(('tide','Mud at low tide') if 'low tide' in d else ('warn','Muddy shoreline'))
  # if has(d,'high tide') and 'narrow' in d or 'best at high tide' in d or ('passage' in d and 'high tide' in d): t.append(('tide','High tide works best'))
  # if has(d,'low tide') and has(d,'suitable for landing at low','low tide beach','emerges','mid- to low tide','at low or mid','low and mid'): t.append(('tide','Low or mid tide only'))
  # if 'all tides' in d: t.append(('ok','Usable at all tides'))
  # if has(d,'rock'): t.append(('warn','Rocky footing'))
  # if has(d,'wake'): t.append(('warn','Watch for wakes'))
  # if has(d,'slippery','difficult','poor condition','steep'): t.append(('warn','Tricky launch surface'))
  if has(d,'no upland','no access to/from upland','upland access is not','locked gate','upland access requires','gate atop gangway'): t.append(('info','No street access'))
  if has(d,'parking'): t.append(('info','Parking nearby'))
  if has(d,'program','events','boathouse','canoe club','tours','instruction','rowing crews'): t.append(('ok','Community programs'))
  # if has(d,'boom','weir','oyster restoration','commercial'): t.append(('warn','Obstructions nearby'))
  s['notes']=[{'k':k,'t':v} for k,v in dict.fromkeys(t)]
  s['nycParks']=bool(s['owner'] and 'NYC Parks' in s['owner'])
  s['x'],s['y']=[round(v,1) for v in P(s['lon'],s['lat'])]
  pass
json.dump({'land':land,'sites':sites},open('data/app-data.json','w'),separators=(',',':'))
json.dump(sites,open('data/nyc_water_trail_sites.json','w'),indent=1)
print(os.path.getsize('data/app-data.json'),round(W),round(H),len(land['main']),[len(b['d']) for b in land['boro']])
from collections import Counter;print(Counter(a for s in sites for a in s['access']));print(Counter(x['t'] for s in sites for x in s['notes']));print(Counter(s['borough'] for s in sites))

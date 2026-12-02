import re, json, html, xml.etree.ElementTree as ET, sys
ns={'k':'http://www.opengis.net/kml/2.2'}
root=ET.parse(sys.argv[1]).getroot()
out=[]
for pm in root.iter('{http://www.opengis.net/kml/2.2}Placemark'):
    name=pm.find('k:name',ns).text.strip()
    d=pm.find('k:description',ns).text or ''
    style=pm.find('k:styleUrl',ns).text
    lon,lat,_=pm.find('.//k:Point/k:coordinates',ns).text.strip().split(',')
    t=re.sub(r'<br\s*/?>','\n',d); t=re.sub(r'</div>','\n',t); t=re.sub(r'<[^>]+>','',t)
    t=html.unescape(t).replace('\xa0',' ')
    lines=[l.strip() for l in t.split('\n') if l.strip()]
    desc=[];mgr=None;owner=None
    for l in lines:
        m=re.match(r'(Landowner/site manager|Landowner/manager|Landowner|Site managers?|Manager)\s*:\s*(.*)',l)
        if m:
            k,v=m.group(1),m.group(2).rstrip('. ')
            if k.startswith('Landowner/'): owner=mgr=v
            elif k=='Landowner': owner=v
            else: mgr=v
        else: desc.append(l)
    imgs=len(pm.findall('.//{http://www.google.com/kml/ext/2.2}Image'))
    out.append(dict(name=name,desc=' '.join(desc),owner=owner,mgr=mgr,
      kind='landing' if '04ECD4' in style else 'launch',lat=round(float(lat),6),lon=round(float(lon),6),photos=imgs))
json.dump(out,open(sys.argv[2] if len(sys.argv)>2 else 'data/raw_sites.json','w'),indent=1)
print(len(out),sum(o['kind']=='launch' for o in out))
for o in out: print(o['kind'][0],o['name'],'|',o['owner'],'|',o['mgr'])

"""Build index.html from src/app.html and data/app-data.json.
Run from the repo root: python3 tools/build_page.py"""
s=open('src/app.html').read()
d=open('data/app-data.json').read().replace('<','\\u003c')
open('index.html','w').write(s.replace('__DATA__',d))
print('index.html written')

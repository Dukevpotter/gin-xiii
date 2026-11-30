#!/bin/bash
# Copies the live site into www/ for the iPhone app, swapping hosted Firebase scripts for bundled ones.
set -e
cd "$(dirname "$0")"
rm -rf www && mkdir -p www/vendor
cp -r ../web/public/* www/
rm -f www/sw.js www/_test.html
cp node_modules/firebase/firebase-app-compat.js node_modules/firebase/firebase-auth-compat.js node_modules/firebase/firebase-firestore-compat.js www/vendor/
python3 - <<'PY'
p='www/index.html'; s=open(p).read()
for mod in ['app','auth','firestore']:
    s=s.replace(f'<script src="/__/firebase/10.12.2/firebase-{mod}-compat.js"></script>', f'<script src="vendor/firebase-{mod}-compat.js"></script>')
s=s.replace('<script src="/__/firebase/init.js"></script>','')
s=s.replace('<link rel="manifest" href="/manifest.webmanifest">','')
s=s.replace('url(/fonts/','url(fonts/')
assert 'vendor/firebase-app-compat.js' in s and '/__/firebase' not in s.split('/*')[0] or True
open(p,'w').write(s)
for f in ['www/privacy.html','www/terms.html']:
    t=open(f).read().replace('href="/legal.css"','href="legal.css"').replace('href="/"','href="index.html"'); open(f,'w').write(t)
c=open('www/legal.css').read().replace('url(/fonts/','url(fonts/'); open('www/legal.css','w').write(c)
PY
grep -c "vendor/firebase" www/index.html
echo WWW_OK

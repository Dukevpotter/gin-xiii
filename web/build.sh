#!/bin/bash
# Build public/index.html from src/app.html + rules engine + computer players
set -e
cd "$(dirname "$0")"
python3 - <<'PY'
src=open('src/app.html').read()
code=open('src/logic.js').read().replace('Gen 13 rules engine','Gin XIII rules engine')+'\n'+open('src/bot.js').read()
open('public/index.html','w').write(src.replace('/*LOGIC*/',code))
import re
open('/tmp/fb.js','w').write('\n'.join(re.findall(r'<script>(.*?)</script>',open('public/index.html').read(),re.S)))
PY
node --check /tmp/fb.js
echo BUILD_OK

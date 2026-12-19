import json, os, shutil, zipfile

ROOT = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(ROOT, 'src')
DIST = os.path.join(ROOT, 'dist')
DEFAULT_OUT = os.path.join(ROOT, 'release', 'tavo-js-slash-runner.tpg')
OUT_TPG = os.environ.get('TPG_OUT', DEFAULT_OUT)

os.makedirs(DIST, exist_ok=True)
os.makedirs(os.path.dirname(os.path.abspath(OUT_TPG)), exist_ok=True)
os.makedirs(os.path.join(DIST, 'lib'), exist_ok=True)
os.makedirs(os.path.join(DIST, 'ui'), exist_ok=True)
os.makedirs(os.path.join(DIST, 'locales'), exist_ok=True)

# 1. Concatenate src/*.js in lexicographical order into dist/entry.js
#    Inline lib/predefine.js directly as a JS constant so srcdoc iframes never fail URL resolution.
predefine_src = open(os.path.join(ROOT, 'lib', 'predefine.js'), encoding='utf-8').read()
parts = [f'// === inlined predefine.js ===\nconst __INLINE_PREDEFINE_JS = {json.dumps(predefine_src)};']
for fn in sorted(os.listdir(SRC)):
    if fn.endswith('.js'):
        p = os.path.join(SRC, fn)
        parts.append(f'// === {fn} ===\n' + open(p, encoding='utf-8').read())
entry_code = '\n\n'.join(parts)
open(os.path.join(DIST, 'entry.js'), 'w', encoding='utf-8').write(entry_code)

# 2. Copy manifest, locales, lib, ui, LICENSE, NOTICE.md
for fn in ['manifest.json', 'LICENSE', 'NOTICE.md']:
    src_file = os.path.join(ROOT, fn)
    if os.path.exists(src_file):
        shutil.copy2(src_file, os.path.join(DIST, fn))
for fn in os.listdir(os.path.join(ROOT, 'locales')):
    shutil.copy2(os.path.join(ROOT, 'locales', fn), os.path.join(DIST, 'locales', fn))
for fn in os.listdir(os.path.join(ROOT, 'lib')):
    shutil.copy2(os.path.join(ROOT, 'lib', fn), os.path.join(DIST, 'lib', fn))
for fn in os.listdir(os.path.join(ROOT, 'ui')):
    shutil.copy2(os.path.join(ROOT, 'ui', fn), os.path.join(DIST, 'ui', fn))

# 3. Package into .tpg zip
with zipfile.ZipFile(OUT_TPG, 'w', zipfile.ZIP_DEFLATED) as z:
    for root, _, files in os.walk(DIST):
        for fn in sorted(files):
            full = os.path.join(root, fn)
            rel = os.path.relpath(full, DIST).replace('\\', '/')
            z.write(full, rel)

print('entry.js bytes:', len(entry_code.encode('utf-8')))
print('Built:', OUT_TPG, 'bytes:', os.path.getsize(OUT_TPG))
with zipfile.ZipFile(OUT_TPG, 'r') as z:
    assert z.testzip() is None
    print('Entries:', z.namelist())

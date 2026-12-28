"""Build the single-test signer from the reference runner and view."""
from pathlib import Path
import sys,json,base64,hashlib,subprocess,shutil,re,textwrap,os,ast
root=Path(__file__).resolve().parents[2]
os.chdir(root)
smooth=os.environ.get('IKEBANA_SMOOTH')=='1'
out=Path('dist/ikebana-signer-smooth' if smooth else 'dist/ikebana-signer')
out.mkdir(exist_ok=True,parents=True)
cross=Path(os.getenv('MPY_DIR','.build-tools/micropython-1.29.0')).resolve()/'mpy-cross/build/mpy-cross'
def change(text,a,b):
    assert text.count(a)==1,a
    return text.replace(a,b)
def compile_module(name,s):
    p=out/(name+'.py')
    p.write_text(s)
    subprocess.run([cross,p.name],cwd=out,check=True)
main=Path('apps/signer/bonsai.py').read_text()
if smooth:
    main=change(main,'    keys = Keys(physical=True)', '''    keys = Keys(physical=True)
    view.intro()
    gc.collect()''')
# Keep the reference M1 runner unchanged. Add the drill only to the app build.
hook = '        if armed and ("X" in pressed or "down" in pressed):'
main=change(main,hook,'''        if armed and "left" in pressed and len(pressed) == 1:
            from bonsai_view import practice
            slot._chip = None
            armed = False
            print("BONSAI_SCREEN PRACTICE")
            practice(view.panel, keys)
            gc.collect()
            view.ready()
            print("BONSAI_SCREEN READY")
            continue
'''+hook)
compile_module('bonsai',main)
grid=Path('apps/shared/pixel-grid.txt').read_text().splitlines()[1:]
assert len(grid)==16 and all(len(row)==16 for row in grid)
view=Path('apps/signer/bonsai_view.py').read_text()
view=view[:view.index('    def ready(')]+textwrap.indent(Path('apps/signer/home.py').read_text(),'    ')+'\n'+view[view.index('    def busy('):]
theme=json.loads(Path('apps/shared/theme.json').read_text())
brand=theme['brand']
screen=theme['lcd']
def rgb(color):
    return bytes.fromhex(color.removeprefix('#'))
def tint(slot,color):
    r,g,b=rgb(color)
    return f'lcd.tint({slot}, {r}, {g}, {b})'

# Only the app framebuffer is tinted. A full fill restores the firmware palette.
colors={0:brand['stripe'],2:brand['pine'],8:brand['poppy'],
        'ui.GREEN':brand['pine'],'ui.GREEN_D':brand['pine'],
        **{'ui.'+key.upper():value for key,value in screen.items()}}
base=['import lcd']+[tint(k,v) for k,v in colors.items()]
base.extend(f'd.fill_rect(0, {y}, 240, 5, {slot})' for y,slot in [(10,2),(19,0),(28,8)])
view=change(view,'ui.band(d, 10)','\n        '.join(base))
# The direct SPI row is cached before the first screen tint. Encode it at build
# time in panel byte order so native signing callbacks do no extra work.
r,g,b=rgb(brand['pine'])
pixel=((r>>3)<<11 | (g>>2)<<5 | (b>>3)).to_bytes(2,'big')
view=change(view,'bytes(lcd._LUT[2 * ui.GREEN_D:2 * ui.GREEN_D + 2])',repr(pixel))
if smooth:
    mark=json.loads(Path('apps/shared/lcd-mark.json').read_text())
    assert mark['palette']['2']==brand['pine'][1:] and mark['palette']['8']==brand['poppy'][1:], 'Regenerate artwork with node tools/mark.cjs'
    leaves=tuple((bytes(r),x,t,d) for r,x,t,d in json.loads(Path('apps/signer/leaves.json').read_text()))
    view=change(view,'    def ready(self):','    def intro(self):\n        intro(self.panel)\n\n    def ready(self):')
    intro_tints='\n    '.join(tint(i,brand[k]) for i,k in [(2,'ink'),(8,'poppy'),(9,'cream'),(7,'trace')])
    fade=', '.join(f'{a}+({b-a})*f//256' for a,b in zip(rgb(brand['ink']),rgb(brand['trace'])))
    intro=Path('apps/signer/intro.inc').read_text().format(intro_tints=intro_tints,trace_fade=fade)
    view+='\nLEAVES='+repr(leaves)+'\n'+intro
    bitmap=bytes(mark['spans'])
    assert len(bitmap)%4==0
    tints='\n        '.join(tint(i,v) for i,v in mark['palette'].items() if int(i) not in (2,8,10))
    view=change(view,'# MARK_TINTS',tints)
    view=view[:view.index('        for y, row in enumerate(MARK)')]+'''        for i in range(0, len(MARK), 4):
            d.fill_rect(192+MARK[i], 43+MARK[i+1], MARK[i+2], 1, MARK[i+3])
'''+view[view.index('        d.rect(16, 96,'):]
else:
    bitmap=tuple(grid)
sys.path.insert(0,str(root/'recovery/drill'))
from ikdrill import move
import inspect
from demo import prompts
practice=Path('apps/signer/practice.py').read_text()
practice=change(practice,'# PRACTICE_TINTS','\n            '.join(base[:-3]))
view+='\nPRACTICE='+repr(tuple(prompts))+'\n'+inspect.getsource(move)+'\n'+practice
compile_module('bonsai_view','MARK='+repr(bitmap)+'\n'+view.replace('"Bonsai Lab"','"Ikebana"'))
for name in ['bonsai_key.mpy','bonsai_chip.mpy','bonsai_native.mpy','bonsai_fixture.py']:
    shutil.copy(root/'apps/signer'/name,out/name)
entry=json.loads(Path('apps/signer/wedgie.json').read_text())['apps'][0]
entry.update(name='Ikebana Signer',label=brand['ink'],about='Bonsai public tests and Testnet demo keys. Never fund. No payments.')
entry['files'].sort()
(out/'wedgie.json').write_text(json.dumps({'apps':[entry]},indent=2)+'\n')
sums={name:hashlib.sha256((out/name).read_bytes()).hexdigest() for name in entry['files']}
version=hashlib.sha256('\n'.join(sums.values()).encode()).hexdigest()[:12]
(out/'SHA256SUMS.txt').write_text(''.join(h+'  '+n+'\n' for n,h in sums.items()))
print('Ikebana Signer',version)

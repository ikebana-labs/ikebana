"""Generate public data only. No device identity, private records or wallet inputs."""
import json,os,sys
from pathlib import Path
root=Path(__file__).resolve().parents[1]
os.chdir(root)
sys.path.insert(0,str(root))
from benchmark.report import capture
def module(file, folder='apps/web', **data):
    Path(folder+'/'+file+'.mjs').write_text(''.join('export const '+k+'='+json.dumps(v,separators=(',',':'))+'\n' for k,v in data.items()))
rows,limit=capture(Path('benchmark/physical/serial.log').read_text())
module('measured',folder='benchmark/web',recorded=rows,stackLimit=limit)
matrix=[line.strip('|').split('|') for line in Path('review/PCZT.md').read_text().split('## Field matrix')[1].split('## Measurements')[0].splitlines() if line.startswith('|')]
module('examples',matrix=[[c.strip() for c in r] for r in matrix[2:]],vectors=[dict(amount=a,request=r,prefix=p,txidWire=t,digest=d) for a,r,(p,t,d) in zip([90000,50000],Path('review/pczt-vectors.txt').read_text().splitlines(),map(str.split,Path('review/vectors.txt').read_text().splitlines()))])

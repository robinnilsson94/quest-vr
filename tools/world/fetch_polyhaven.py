# Hämtar mappar ur speglingen och kontrollerar sha256
import sys,os,hashlib,subprocess,csv
from concurrent.futures import ThreadPoolExecutor
repo,prefix=sys.argv[1:3]
rows=[r for r in csv.DictReader(open(f'man/{repo}.tsv'),delimiter='\t') if r['path'].startswith(prefix)]
def f(r):
    p='ph/'+r['path'];os.makedirs(os.path.dirname(p),exist_ok=True)
    for _ in range(3):
        if os.path.exists(p) and hashlib.sha256(open(p,'rb').read()).hexdigest()==r['sha256']: return 'ok'
        subprocess.run(['curl','-s','-o',p,f"https://raw.githubusercontent.com/zuujis-cc0/polyhaven-{repo}/HEAD/{r['path']}"])
    return 'BAD '+p
with ThreadPoolExecutor(8) as e: res=list(e.map(f,rows))
print(prefix,len(res),[x for x in res if x!='ok'])

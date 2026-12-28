import sys,os,hashlib,subprocess,csv,re
from concurrent.futures import ThreadPoolExecutor
repo,rx=sys.argv[1:3]
rows=[r for r in csv.DictReader(open(f'man/acg-{repo}.tsv'),delimiter='\t') if re.search(rx,r['path'])]
def f(r):
    p='acg/'+r['path'];os.makedirs(os.path.dirname(p),exist_ok=True)
    subprocess.run(['curl','-s','-o',p,f"https://raw.githubusercontent.com/zuujis-cc0/ambientcg-{repo}/HEAD/{r['path']}"])
    return p if os.path.getsize(p)==int(r['bytes']) else 'BAD '+p
with ThreadPoolExecutor(8) as e: print(list(e.map(f,rows)))

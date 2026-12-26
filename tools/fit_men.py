"""Menswear: adds the prompts of tools/men.json to MODEL and trains the menswear probes (see docs/DEVELOPMENT.md, "Αντρικά είδη: μοντέλο και μέτρηση").
usage: python3 fit_men.py <index.html> <data folder> <out.html>      needs scikit-learn<1.8

index.html must hold a MODEL without the menswear entries (git show cb87113:index.html has the last such MODEL; copy the MODEL line over).
The data folder holds one table and one array of image embeddings (float32, rows x 512, unit length, CLIP ViT-B/32 quantized) per source:
  photos.csv  src,row,id,cat,sub,k,use    row: row in <src>.npy, k: article type, use: '' or 'no' (left out)
    h product photos ~480x640 (PestoRosso/lamoda-fashion-product-images, MIT), l and x the same photos small / more of them, w women's,
    y second-hand trousers and jeans, z second-hand, other (CC BY 4.0), o and p Open Images hand-picked (CC BY 2.0, ids in men.json)
  <src>.npy   and: strap.npy (belts: crops of half of the Open Images belts and drawn straps), street.npy (Open Images street photos, "other"),
  knit.npy / brim.npy (Open Images knitted hats / caps), text.json {prompt: embedding}, marks.npy (crops of men.json "marks"), buckles.npy (men.json "buckles")
Photos with an even id train, photos with an odd id only measure (eval_men.js). o and p are never trained on, except as said above."""
import json,base64,sys,os,numpy as np,pandas as pd
from sklearn.linear_model import LogisticRegression as LR
from sklearn.model_selection import cross_val_predict
src,D,out=sys.argv[1:4];C=json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)),'men.json')))
a='/*MODEL:BEGIN*/const MODEL=';H=open(src,encoding='utf8').read();A=H.index(a)+len(a);B=H.index(';/*MODEL:END*/');M=json.loads(H[A:B])
load=lambda n:np.load(f'{D}/{n}.npy')
# prompts
NT=json.load(open(f'{D}/text.json'));blk=[np.frombuffer(base64.b64decode(M['txt']['d']),dtype='<i2').reshape(-1,512)];n=M['txt']['n']
for k,v in C['prompts'].items():
    q=[np.array(NT['a photo of '+t]) for t in v];blk.append(np.stack([np.round(x*(32767/np.abs(x).max())) for x in q]).astype('<i2'))
    M['txt']['r'][('c:' if k in('cufflinks','suspenders','belt') else 's:')+k]=[n,len(v)];n+=len(v)
M['txt']['d']=base64.b64encode(np.concatenate(blk).tobytes()).decode();M['txt']['n']=n
M['off'].update(C['off']);M['coff'].update(C['coff']);M['extA']=C['extA']
# probes
T=pd.read_csv(f'{D}/photos.csv',keep_default_na=False);Em={s:load(s) for s in 'hlwzyx'};tr=T[T.src.isin(list(Em))&(T.id.astype(int)%2==0)&(T.use!='no')]
E=lambda t:np.stack([Em[s][r] for s,r in zip(t.src,t.row)])
def pack(m):
    W=m.coef_;b=m.intercept_;l=[str(c) for c in m.classes_]
    if len(l)==2:W=np.vstack([-W/2,W/2]);b=np.array([-b[0]/2,b[0]/2])
    s=float(np.abs(W).max()/127);return {'l':l,'s':round(s,6),'b':[round(float(x),4) for x in b],'w':base64.b64encode(np.round(W/s).astype(np.int8).tobytes()).decode()}
def train(name,X,y,c,w=None,soft=False):
    y=np.array(y);cw={q:(len(y)/(y==q).sum())**(.5 if soft else 1) for q in set(y)};mk=lambda:LR(C=c,max_iter=5000,class_weight=cw)
    p=cross_val_predict(mk(),X,y,cv=5);print(name,{str(q):(int((y==q).sum()),round(float((p==y)[y==q].mean()),2)) for q in sorted(set(y))})
    M['probe'][name]=pack(mk().fit(X,y,sample_weight=w))
def fit(name,lab,c,weight={},soft=False,more=()):
    y=tr.apply(lab,axis=1);t=tr[y.notna()];y=y[y.notna()].tolist();X=[E(t)];w=[weight.get(s,1.) for s in t.src]
    for q,emb,v in more:X.append(emb);y+=[q]*len(emb);w+=[v]*len(emb)
    train(name,np.vstack(X),y,c,np.array(w),soft)
fit('bottom:pants',lambda r:'jeans' if r.k=='Jeans' else 'cloth' if r.k.startswith('Trousers') else 'sweat' if r.k=='Track Pants' else 'leg' if r.k in('Leggings','Tights') else None,50,{'y':2},True)
fit('bottom:pants:cloth',lambda r:'suitpants' if r.k=='Trousers: formal' else 'chinos' if r.k in('Trousers: casual','Trousers: chinos by name') else None,10)
fit('extra',lambda r:r['cat'] if r['cat'] in('tie','cufflinks','suspenders','belt') else 'other',10,more=[('belt',load('strap'),1.),('other',load('street'),1.5)])
fit('dressy',lambda r:None if r['cat']!='shoes' else 'dressy' if r.k in('Formal Shoes','Loafers by name') else 'other',3)
TOP={'T-shirts':'tshirt','T-shirt':'tshirt','Polo shirts':'polo','Shirts':'shirt','Shirt':'shirt','Sweaters':'sweater','Sweater':'sweater','Sweatshirts':'sweatshirt','Hoodies':'hoodie','Hoodie':'hoodie','Vests (tank)':'tank'}
fit('top@m',lambda r:None if r.src=='w' or r['cat']!='top' or r.use=='women' else TOP.get(r.k),20,{'z':2},True)
kn,br,ca=load('knit'),load('brim'),E(tr[tr.k=='Caps']);train('knithat',np.vstack([kn,br,ca]),['knit']*len(kn)+['brim']*(len(br)+len(ca)),3)
k=C['marks'];X=load('marks');train('spot',X,[str(x[4]) for x in k],30)
train('logo',X,[x[5] or 'other' for x in k],30)
train('buckle',load('buckles'),[str(x[2]) for x in C['buckles']],100)
G=M['groups'];G['top@m']={'tshirt':['tshirt','longsleeve'],'polo':['polo'],'shirt':['shirt'],'sweater':['sweater','turtleneck'],'sweatshirt':['sweatshirt'],'hoodie':['hoodie'],'tank':['tank','sportstop']}
G['bottom:pants']={'jeans':['jeans'],'cloth':['trousers','chinos','suitpants','cargo','palazzo'],'sweat':['sweatpants'],'leg':['leggings']}
G['bottom:pants:cloth']={'chinos':['chinos','cargo','trousers','palazzo'],'suitpants':['suitpants','trousers','palazzo']}
G['bottom']['pants']+=['chinos','suitpants'];G['outer']['blazer']+=['waistcoat']
open(out,'w',encoding='utf8').write(H[:A]+json.dumps(M,separators=(',',':'))+H[B:])

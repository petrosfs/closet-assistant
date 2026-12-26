/* Reads what is written on an item (neck label, print, logo with letters) and looks for a small emblem on a plain garment.
   Everything runs in the browser, in a worker; the photo never leaves the device. Used by index.html when recognition is on.
   Text: PP-OCRv4 mobile (PaddleOCR, Apache-2.0) as packaged in @gutenye/ocr-models (MIT), through onnxruntime-web (MIT).
   About 25 MB, downloaded once and kept in the browser's cache 'ocr-v4'.
   It needs the original photo: in the 480 px copy that the app stores, a neck label is only a few pixels high. */
const Label=(()=>{
 const CDN='https://cdn.jsdelivr.net/npm/',ORT=CDN+'onnxruntime-web@1.14.0/dist/',MOD=CDN+'@gutenye/ocr-models@1.4.2/assets/';
 // ---- worker: only runs the two networks
 const work=()=>{
  let det,rec,q=Promise.resolve();
  const get=async u=>{let c=null;try{c=await caches.open('ocr-v4');const h=await c.match(u);if(h)return h.arrayBuffer()}catch(_){}
   const r=await fetch(u);if(!r.ok)throw new Error('model '+r.status);if(c)try{await c.put(u,r.clone())}catch(_){}return r.arrayBuffer()};
  const run=async m=>{
   if(m.k==='load'){importScripts(m.ort+'ort.wasm.min.js');ort.env.wasm.wasmPaths=m.ort;ort.env.wasm.numThreads=1;
    const o={executionProviders:['wasm']},[a,b,t]=await Promise.all([get(m.mod+'ch_PP-OCRv4_det_infer.onnx'),get(m.mod+'ch_PP-OCRv4_rec_infer.onnx'),get(m.mod+'ppocr_keys_v1.txt')]);
    det=await ort.InferenceSession.create(new Uint8Array(a),o);rec=await ort.InferenceSession.create(new Uint8Array(b),o);return new TextDecoder().decode(t)}
   const s=m.k==='det'?det:rec,r=(await s.run({x:new ort.Tensor('float32',m.d,m.dims)}))[s.outputNames[0]];
   if(m.k==='det')return r.data;
   // best letter and its probability at every step
   const [,T,C]=r.dims,out=[];for(let i=0;i<T;i++){let b=0,v=-1;for(let c=0;c<C;c++){const p=r.data[i*C+c];if(p>v){v=p;b=c}}out.push([b,v])}return out};
  onmessage=e=>{q=q.then(()=>run(e.data)).then(r=>postMessage({id:e.data.id,r}),x=>postMessage({id:e.data.id,e:String(x)}))}};
 let W=null,ready=null,keys=null,n=0;const wait=new Map();
 const ask=(m,tr)=>new Promise((ok,no)=>{const id=++n;wait.set(id,[ok,no]);W.postMessage({...m,id},tr||[])});
 function load(){
  if(ready)return ready;
  const u=URL.createObjectURL(new Blob(['('+work+')()'],{type:'text/javascript'}));W=new Worker(u);
  W.onmessage=e=>{const w=wait.get(e.data.id);wait.delete(e.data.id);if(w)e.data.e?w[1](new Error(e.data.e)):w[0](e.data.r)};
  W.onerror=e=>{for(const w of wait.values())w[1](new Error(e.message||'worker'));wait.clear()};
  ready=ask({k:'load',ort:ORT,mod:MOD}).then(t=>{keys=['',...t.replace(/\r/g,'').replace(/\n$/,'').split('\n'),' ']}).catch(e=>{W.terminate();W=null;ready=null;throw e});
  return ready}
 const canvas=(w,h)=>{const c=document.createElement('canvas');c.width=w;c.height=h;return c};
 const px=c=>c.getContext('2d',{willReadFrequently:true}).getImageData(0,0,c.width,c.height).data;
 // blue-green-red planes, as the networks were trained
 function planes(c,mean,std){const d=px(c),N=c.width*c.height,f=new Float32Array(3*N);for(let i=0;i<N;i++)for(let k=0;k<3;k++)f[k*N+i]=(d[i*4+2-k]/255-mean[k])/std[k];return f}
 /* Lines of text in a region (r, in photo pixels) looked at with its long side at `side` pixels. */
 async function detect(im,r,side){
  const k=Math.min(2.2,side/Math.max(r.w,r.h)),w=Math.max(32,Math.round(r.w*k/32)*32),h=Math.max(32,Math.round(r.h*k/32)*32),c=canvas(w,h);
  c.getContext('2d',{willReadFrequently:true}).drawImage(im,r.x,r.y,r.w,r.h,0,0,w,h);
  const f=planes(c,[.485,.456,.406],[.229,.224,.225]),p=await ask({k:'det',d:f,dims:[1,3,h,w]},[f.buffer]),seen=new Uint8Array(w*h),out=[];
  for(let s=0;s<w*h;s++){if(seen[s]||p[s]<.3)continue;
   const st=[s],pt=[];seen[s]=1;let sum=0;
   while(st.length){const q=st.pop(),x=q%w,y=(q/w)|0;pt.push(x,y);sum+=p[q];
    for(let e=0;e<4;e++){const X=x+(e===0)-(e===1),Y=y+(e===2)-(e===3);if(X<0||Y<0||X>=w||Y>=h)continue;const z=Y*w+X;if(!seen[z]&&p[z]>=.3){seen[z]=1;st.push(z)}}}
   const m=pt.length/2;if(m<12||sum/m<.5)continue;
   // direction of the line from the spread of its pixels
   let cx=0,cy=0;for(let i=0;i<pt.length;i+=2){cx+=pt[i];cy+=pt[i+1]}cx/=m;cy/=m;
   let a=0,b=0,d=0;for(let i=0;i<pt.length;i+=2){const x=pt[i]-cx,y=pt[i+1]-cy;a+=x*x;b+=x*y;d+=y*y}
   let t=.5*Math.atan2(2*b,a-d);if(Math.max(a,d)<Math.min(a,d)*2||Math.abs(t)>Math.PI/4)t=0; // blocks and upright shapes are read level
   const co=Math.cos(t),si=Math.sin(t);let x0=1e9,x1=-1e9,y0=1e9,y1=-1e9;
   for(let i=0;i<pt.length;i+=2){const x=pt[i]-cx,y=pt[i+1]-cy,u=x*co+y*si,v=y*co-x*si;if(u<x0)x0=u;if(u>x1)x1=u;if(v<y0)y0=v;if(v>y1)y1=v}
   const bw=x1-x0+1,bh=y1-y0+1;if(Math.min(bw,bh)<3)continue;
   const g=bw*bh*1.6/(2*(bw+bh)),mu=(x0+x1)/2,mv=(y0+y1)/2; // the network marks a shrunken line: grow it back
   out.push({cx:r.x+(cx+mu*co-mv*si)*r.w/w,cy:r.y+(cy+mu*si+mv*co)*r.h/h,w:(bw+2*g)*r.w/w,h:(bh+2*g)*r.h/h,t})}
  return out.sort((a,b)=>b.w*b.h-a.w*a.h).slice(0,12)}
 async function recog(im,b){
  const w=Math.max(16,Math.min(960,Math.round(48*b.w/b.h))),c=canvas(w,48),g=c.getContext('2d',{willReadFrequently:true}),k=48/b.h;
  g.translate(w/2,24);g.scale(k,k);g.rotate(-b.t);g.translate(-b.cx,-b.cy);g.drawImage(im,0,0);
  const f=planes(c,[.5,.5,.5],[.5,.5,.5]),o=await ask({k:'rec',d:f,dims:[1,3,48,w]},[f.buffer]);
  let s='',p=0,m=0,l=0;for(const [i,v] of o){if(i&&i!==l){s+=keys[i]||'';p+=v;m++}l=i}
  return {t:s.trim(),s:m?p/m:0}}
 const overlap=(a,b)=>Math.abs(a.cx-b.cx)<(a.w+b.w)/4&&Math.abs(a.cy-b.cy)<Math.min(a.h,b.h)*.4; // the same line, seen twice
 /* The whole photo, then the upper middle larger: that is where the neck label of a hanging or laid-out garment is. */
 async function read(file){
  await load();
  const im=await new Promise((ok,no)=>{const u=URL.createObjectURL(file),i=new Image();i.onload=()=>{URL.revokeObjectURL(u);ok(i)};i.onerror=no;i.src=u});
  const W0=im.naturalWidth,H0=im.naturalHeight,cap=Math.min(1,3000/Math.max(W0,H0)),c=canvas(Math.round(W0*cap),Math.round(H0*cap));c.getContext('2d',{willReadFrequently:true}).drawImage(im,0,0,c.width,c.height);
  const all=[];
  for(const [r,side] of [[{x:0,y:0,w:c.width,h:c.height},1280],[{x:c.width*.25,y:0,w:c.width*.5,h:c.height*.4},1152]])
   for(const b of await detect(c,r,side)){const x=await recog(c,b),l={...x,cx:b.cx,cy:b.cy,w:b.w,h:b.h};
    const o=all.findIndex(y=>overlap(y,l));if(o<0)all.push(l);else if(l.s>all[o].s)all[o]=l}
  return all.map(l=>({t:l.t,s:l.s,x:l.cx/c.width,y:l.cy/c.height,w:l.w/c.width,h:l.h/c.height})).sort((a,b)=>a.y-b.y)}
 /* A small emblem on a plain garment: something of another colour with the garment's own colour all around it.
    img: canvas of the item, lab: rgb -> Lab, main: Lab of its main colour. Returns {x,y,share,lab} (x, y within the garment, 0-1) or null.
    open: also a spot that reaches the lower edge of the garment, such as an emblem on the cuff of a beanie.
    Gives up when the garment's colour also reaches the edges of the photo, because then it cannot be told from the background. */
 function mark(img,lab,main,open){
  const k=Math.min(1,320/Math.max(img.width,img.height)),w=Math.round(img.width*k),h=Math.round(img.height*k),c=canvas(w,h);c.getContext('2d',{willReadFrequently:true}).drawImage(img,0,0,w,h);
  const d=px(c),N=w*h,L=[],fab=new Uint8Array(N),own=new Int32Array(N);
  for(let i=0;i<N;i++){const l=lab(d[i*4],d[i*4+1],d[i*4+2]);L.push(l);fab[i]=d[i*4+3]>128&&Math.abs(l[0]-main[0])<20&&Math.hypot(l[1]-main[1],l[2]-main[2])<9?1:0}
  const comp=(ok,id0)=>{const a=[];for(let s=0;s<N;s++){if(own[s]||!ok(s))continue;const id=id0+a.length,st=[s],m=[];own[s]=id;let x0=w,x1=0,y0=h,y1=0;
    while(st.length){const q=st.pop(),x=q%w,y=(q/w)|0;m.push(q);if(x<x0)x0=x;if(x>x1)x1=x;if(y<y0)y0=y;if(y>y1)y1=y;
     for(let e=0;e<4;e++){const X=x+(e===0)-(e===1),Y=y+(e===2)-(e===3);if(X<0||Y<0||X>=w||Y>=h)continue;const z=Y*w+X;if(!own[z]&&ok(z)){own[z]=id;st.push(z)}}}
    a.push({id,m,x0,x1,y0,y1})}return a};
  const F=comp(i=>fab[i],1).sort((a,b)=>b.m.length-a.m.length)[0];if(!F||F.m.length<N*.06)return null;
  if((F.x0<2)+(F.y0<2)+(F.x1>w-3)+(F.y1>h-3)>1)return null;
  const G=new Uint8Array(N);for(const q of F.m)G[q]=1;own.fill(0);
  const fw=F.x1-F.x0+1,fh=F.y1-F.y0+1,A=F.m.length;let best=null;
  // letters and parts of one emblem lie close together: holes are joined over small gaps
  // open: closed off by the garment on the left, on the right and above is enough
  let in3=null;if(open){in3=new Uint8Array(N);const up=new Uint8Array(w);for(let y=0;y<h;y++){let l=0,z=0;for(let x=0;x<w;x++){const i=y*w+x;if(G[i]){l=1;up[x]=1}else if(l&&up[x])in3[i]=1}for(let x=w-1;x>=0;x--){const i=y*w+x;if(G[i])z=1;else if(!z)in3[i]=0}}}
  const holes=comp(i=>!G[i]&&(!in3||in3[i]),1).filter(o=>o.x0>F.x0&&o.x1<F.x1&&o.y0>F.y0&&o.y1<F.y1&&o.m.length>=6);
  const near=(a,b)=>a.x0-b.x1<fw*.03&&b.x0-a.x1<fw*.03&&a.y0-b.y1<fh*.03&&b.y0-a.y1<fh*.03;
  for(let ch=true;ch;){ch=false;for(let i=0;i<holes.length&&!ch;i++)for(let j=i+1;j<holes.length;j++)if(near(holes[i],holes[j])){const a=holes[i],b=holes.splice(j,1)[0];a.m=a.m.concat(b.m);a.x0=Math.min(a.x0,b.x0);a.x1=Math.max(a.x1,b.x1);a.y0=Math.min(a.y0,b.y0);a.y1=Math.max(a.y1,b.y1);ch=true;break}}
  for(const o of holes){const s=o.m.length/A,bw=o.x1-o.x0+1,bh=o.y1-o.y0+1,x=((o.x0+o.x1)/2-F.x0)/fw,y=((o.y0+o.y1)/2-F.y0)/fh;
   if(s<.0015||s>.08||Math.max(bw/bh,bh/bw)>4.5||o.m.length/(bw*bh)<.2||y<.17||y>.9||x<.12||x>.88)continue;
   const md=j=>{const v=o.m.map(q=>L[q][j]).sort((a,b)=>a-b);return v[v.length>>1]},m=[md(0),md(1),md(2)];
   if(Math.hypot(m[0]-main[0],m[1]-main[1],m[2]-main[2])<28)continue; // folds and shadows
   if(!best||s>best.share)best={x,y,share:s,lab:m,n:holes.length,box:[o.x0/w,o.y0/h,(o.x1+1)/w,(o.y1+1)/h]}}
  return best&&best.n<=3?best:null} // many holes: seams, buttons or a pattern, not an emblem
 const SPOT_K=4.5;
 /* Places on the chest that may hold a small logo or embroidery, also in the garment's own colour: spots that differ from the fabric
    right around them. Seams, buttons and folds come out too; whoever calls this has to tell them apart by looking at the crops.
    Returns up to 4 of {x,y,box,lab,tone,crop}: x, y, box as in mark; tone: about the colour of the garment; crop: a square canvas. */
 function spots(img,lab){
  const k=Math.min(1,1024/Math.max(img.width,img.height)),w=Math.round(img.width*k),h=Math.round(img.height*k),c=canvas(w,h);c.getContext('2d',{willReadFrequently:true}).drawImage(img,0,0,w,h);
  const d=px(c),N=w*h,L=new Float32Array(N),A=new Float32Array(N),B=new Float32Array(N);
  for(let i=0;i<N;i++){const l=lab(d[i*4],d[i*4+1],d[i*4+2]);L[i]=l[0];A[i]=l[1];B[i]=l[2]}
  const med=a=>a.length?a.sort((x,y)=>x-y)[a.length>>1]:0,mid=q=>{const v=[];for(let y=(h*.3)|0;y<h*.7;y+=2)for(let x=(w*.35)|0;x<w*.65;x+=2)if(d[(y*w+x)*4+3]>128)v.push(q[y*w+x]);return med(v)},m=[mid(L),mid(A),mid(B)];
  const flood=(ok,own,s,id)=>{const st=[s],o={m:[],x0:w,x1:0,y0:h,y1:0};own[s]=id;while(st.length){const q=st.pop(),x=q%w,y=(q/w)|0;o.m.push(q);if(x<o.x0)o.x0=x;if(x>o.x1)o.x1=x;if(y<o.y0)o.y0=y;if(y>o.y1)o.y1=y;
    if(x>0&&!own[q-1]&&ok(q-1)){own[q-1]=id;st.push(q-1)}if(x<w-1&&!own[q+1]&&ok(q+1)){own[q+1]=id;st.push(q+1)}if(y>0&&!own[q-w]&&ok(q-w)){own[q-w]=id;st.push(q-w)}if(y<h-1&&!own[q+w]&&ok(q+w)){own[q+w]=id;st.push(q+w)}}return o};
  const fab=i=>d[i*4+3]>128&&Math.abs(L[i]-m[0])<20&&Math.hypot(A[i]-m[1],B[i]-m[2])<9;let own=new Uint8Array(N),F=null;
  for(let i=0;i<N;i++)if(!own[i]&&fab(i)){const o=flood(fab,own,i,1);if(!F||o.m.length>F.m.length)F=o}
  if(!F||F.m.length<N*.06||(F.x0<2)+(F.y0<2)+(F.x1>w-3)+(F.y1>h-3)>1)return [];
  // the garment with its holes filled: everything that cannot be reached from the edge of the photo
  const G=new Uint8Array(N);for(const q of F.m)G[q]=1;own=new Uint8Array(N);const out=i=>!G[i];
  for(let x=0;x<w;x++)for(const q of [x,(h-1)*w+x])if(!own[q]&&out(q))flood(out,own,q,1);
  for(let y=0;y<h;y++)for(const q of [y*w,y*w+w-1])if(!own[q]&&out(q))flood(out,own,q,1);
  for(let i=0;i<N;i++)G[i]=own[i]?0:1;
  const S=new Float32Array(N);for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++){const i=y*w+x;S[i]=(4*L[i]+2*(L[i-1]+L[i+1]+L[i-w]+L[i+w])+L[i-w-1]+L[i-w+1]+L[i+w-1]+L[i+w+1])/16}
  const sum=f=>{const s=new Float64Array((w+1)*(h+1));for(let y=0;y<h;y++){let r=0;for(let x=0;x<w;x++){r+=f(y*w+x);s[(y+1)*(w+1)+x+1]=s[y*(w+1)+x+1]+r}}return s},I=sum(i=>G[i]),J=sum(i=>G[i]?S[i]:0);
  const fw=F.x1-F.x0+1,fh=F.y1-F.y0+1,r=Math.max(4,Math.round(fw*.022)),n=(2*r+1)**2,box=(s,x,y)=>s[(y+r+1)*(w+1)+x+r+1]-s[(y-r)*(w+1)+x+r+1]-s[(y+r+1)*(w+1)+x-r]+s[(y-r)*(w+1)+x-r];
  const D=new Float32Array(N),dev=[];
  for(let y=Math.max(r,Math.round(F.y0+.15*fh)),e=Math.min(h-r-1,Math.round(F.y0+.45*fh));y<e;y++)for(let x=Math.max(r,Math.round(F.x0+.2*fw)),z=Math.min(w-r-1,Math.round(F.x0+.8*fw));x<z;x++){
   const g=box(I,x,y),i=y*w+x;if(g<n*.97||!G[i])continue;D[i]=S[i]-box(J,x,y)/g;dev.push(Math.abs(D[i]))}
  if(dev.length<500)return [];
  const t=Math.max(3,SPOT_K*(1.4826*med(dev)+.15)),H=new Uint8Array(N),g=Math.max(1,Math.round(fw*.006)),hit=[];
  for(let i=0;i<N;i++)if(Math.abs(D[i])>t){hit.push(i);const x=i%w,y=(i/w)|0;for(let a=-g;a<=g;a++)for(let b=Math.abs(a)-g;b<=g-Math.abs(a);b++)if(y+a>=0&&y+a<h&&x+b>=0&&x+b<w)H[i+a*w+b]=1}
  own=new Uint8Array(N);const C=[];
  for(const s of hit)if(!own[s]){const o=flood(i=>H[i],own,s,1),bw=o.x1-o.x0+1,bh=o.y1-o.y0+1,x=((o.x0+o.x1)/2-F.x0)/fw,y=((o.y0+o.y1)/2-F.y0)/fh;
   if(bw<fw*.025||bw>fw*.16||bh<fh*.02||bh>fh*.16||Math.max(bw/bh,bh/bw)>3.5||o.m.length<bw*bh*.35||!(x>.55&&x<.82||x>.18&&x<.45))continue;
   C.push({o,bw,bh,x,y,e:o.m.reduce((a,q)=>a+Math.abs(D[q]),0)})}
  return C.sort((a,b)=>b.e-a.e).slice(0,4).map(({o,bw,bh,x,y})=>{
   let hi=0;for(const q of o.m)if(Math.abs(D[q])>Math.abs(hi))hi=D[q]; // its colour: the pixels that stand out most, not the edge around them
   const p=o.m.filter(q=>D[q]*Math.sign(hi)>Math.max(t,Math.abs(hi)/2)),z=p.length?p:o.m,q=a=>med(z.map(i=>a[i])),l=[q(L),q(A),q(B)],s=Math.round(Math.max(bw*1.5,bh*1.5,fw*.09)),u=canvas(s,s);
   u.getContext('2d').drawImage(c,Math.round((o.x0+o.x1+1-s)/2),Math.round((o.y0+o.y1+1-s)/2),s,s,0,0,s,s);
   return {x,y,box:[o.x0/w,o.y0/h,(o.x1+1)/w,(o.y1+1)/h],lab:l,tone:Math.hypot(l[0]-m[0],l[1]-m[1],l[2]-m[2])<28,crop:u}})}
 /* What the lines say: a known brand, the fabric of a composition label, and words that are printed large.
    A brand is filled in only when it is on this list, because any other word on a garment is as likely a slogan. One wrong letter is
    forgiven in long names; short names and everyday words must be the whole line. */
 const BRANDS=['Abercrombie & Fitch','adidas','Adidas Originals','Aldo','American Eagle','Ami Paris','Antony Morato','Armani','Armani Exchange','Emporio Armani','Giorgio Armani','Asics','Balenciaga','Barbour','Bershka','Ben Sherman','Benetton','Billabong','Birkenstock','Boggi Milano','BOSS','Hugo Boss','Bottega Veneta','Brooks Brothers','Burberry','Burton','C&A','Calvin Klein','Camel Active','Canada Goose','Carhartt','Champion','Clarks','Coach','Colmar','Columbia','Converse','COS','Cropp','Crocs','Desigual','Dickies','Diesel','Dior','DKNY','Dockers','Dolce & Gabbana','Dr. Martens','Dsquared2','Eastpak','Ecco','Ellesse','Element','Esprit','Fila','Fjällräven','Fossil','Fred Perry','Funky Buddha','G-Star RAW','GANT','GAP','Geox','Givenchy','Gucci','Guess','H&M','Hackett','Helly Hansen','Hollister','House','Jack & Jones','Jack Wolfskin','JanSport','Jordan','Kappa','Karl Lagerfeld','Kenzo','Lacoste','La Martina','Lee','Lee Cooper',"Levi's",'Longchamp','Louis Vuitton','Lyle & Scott','Mango','Marc Jacobs','Marks & Spencer','Massimo Dutti','Mavi','Max Mara','Merrell','Michael Kors','Moncler','Mustang','Napapijri','Nautica','New Balance','New Era','New Yorker','Next','Nike','No Fear','Oakley','Off-White','Only & Sons','Oxford Company',"O'Neill",'Patagonia','Patrizia Pepe','Paul & Shark','Paul Smith','Pepe Jeans','Pierre Cardin','Polo Ralph Lauren','Ralph Lauren','Prada','Primark','Pull&Bear','Puma','Quiksilver','Ray-Ban','Reebok','Replay','Reserved','Rip Curl','River Island','Salomon','Salsa','Scotch & Soda','Selected','Skechers','Springfield','Staff Jeans','Stone Island','Stradivarius','Stussy','Superdry','Supreme','Ted Baker','The North Face','Thrasher','Timberland','Tom Tailor','Tommy Hilfiger','Tommy Jeans','Trussardi','Twinset','U.S. Polo Assn.','Under Armour','Uniqlo','Urban Outfitters','Valentino','Vans','Versace','Volcom','Wrangler','Yves Saint Laurent','Zara','Zara Man'];
 const nrm=t=>t.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');
 const BN=BRANDS.map(b=>[nrm(b),b]).sort((a,b)=>b[0].length-a[0].length);
 function edits1(a,b){if(a===b)return true;if(Math.abs(a.length-b.length)>1)return false;let i=0;while(i<a.length&&a[i]===b[i])i++;let j=0;while(j<Math.min(a.length,b.length)-i&&a[a.length-1-j]===b[b.length-1-j])j++;return Math.max(a.length,b.length)-i-j<=1}
 function brandIn(t){
  const n=nrm(t);if(n.length<3)return null;
  for(const [k,b] of BN)if(n===k||(k.length>=8&&edits1(n,k)))return b;
  for(const [k,b] of BN)if(k.length>=8&&n.includes(k))return b;
  return null}
 const FIB=[[/cott?on|coton|algod|baumwoll/,'cotton'],[/linen|lino|leinen/,'linen'],[/wool|lana|laine|wolle|merino|cashmere/,'wool'],[/silk|seda|seta|soie/,'silk'],[/poly[ea]st|polyamid|nylon|acryl|elastan|viscos/,'synthetic'],[/leather|cuero|cuir|pelle/,'leather'],[/suede/,'suede']];
 function facts(lines){
  const good=lines.filter(l=>l.s>=.8),out={brand:null,mat:null,words:[]};let bs=0,fib=[];
  for(const l of good){
   const b=brandIn(l.t),low=l.t.toLowerCase();
   if(b&&l.s>bs){out.brand=b;bs=l.s}
   const parts=[...low.matchAll(/(\d{1,3})\s*%\s*([a-z]+)/g)].map(m=>[+m[1],(FIB.find(f=>f[0].test(m[2]))||[])[1]]).filter(x=>x[1]&&x[0]<=100);
   if(parts.length)fib=fib.concat(parts);
   // a print, not a label: at least 1/40 of the photo high, and mostly letters
   const t=l.t.replace(/[^\p{L}\p{N}&'’. -]/gu,'').trim(),k=(t.match(/\p{Script=Latin}|\p{Script=Greek}/gu)||[]).length;
   if(!parts.length&&l.h>=.025&&k>=3&&k>=t.length*.7&&t.length<=24&&l.s>=.85)out.words.push(t)}
  if(fib.length)out.mat=fib.sort((a,b)=>b[0]-a[0])[0][1];
  if(out.brand==='Carhartt'&&good.some(l=>/^c?wip$|workinprogress/.test(nrm(l.t))))out.brand='Carhartt WIP';
  out.words=[...new Set(out.words)].slice(0,3);return out}
 return {load,read,mark,spots,facts}})();

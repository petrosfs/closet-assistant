/* How warm each piece is. Shared by index.html and travel.html.
   Every type has the range of temperatures (°C) it is comfortable in; warm or light fabrics move the range. The season tags stay the first
   filter, this decides between the pieces that pass it, so a woollen jumper loses to a T-shirt on a hot day whatever its tags say.
   The numbers are chosen by hand (docs/DEVELOPMENT.md, "Ζέστη και κρύο"). */
const Warm=(()=>{
 const R={ // type: [coldest, hottest]
  top:[8,30],tshirt:[17,50],longsleeve:[7,25],tank:[23,50],crop:[21,50],bustier:[21,50],bodysuit:[14,32],blouse:[14,33],tunic:[14,32],wraptop:[15,33],shirt:[9,31],polo:[17,38],
  sweater:[-40,20],turtleneck:[-40,17],sweatshirt:[-40,21],hoodie:[-40,21],sportstop:[14,50],
  bottom:[-20,31],jeans:[-20,29],trousers:[-20,32],chinos:[-20,32],suitpants:[-20,32],cargo:[-20,31],palazzo:[10,40],sweatpants:[-40,24],leggings:[-20,27],
  shorts:[21,50],bermuda:[20,50],skirtmini:[16,50],skirtmidi:[8,40],skirtlong:[8,40],skort:[19,50],
  dress:[13,40],dressmini:[17,50],dressmidi:[12,42],dressmaxi:[12,42],jumpsuit:[10,34],jumplong:[9,33],romper:[21,50],overalls:[-5,27],
  outer:[-20,22],jacket:[7,21],bomber:[7,20],denimjacket:[10,22],leatherjacket:[7,20],coat:[-40,13],trench:[7,19],puffer:[-40,12],puffercoat:[-40,8],parka:[-40,10],fleece:[-5,17],
  overshirt:[11,23],poncho:[5,18],kimono:[18,32],fur:[-40,9],blazer:[11,24],waistcoat:[12,26],cardigan:[8,24],vest:[7,19],raincoat:[7,26],
  beanie:[-40,13],beret:[-20,18],sunhat:[18,50],winterscarf:[-40,14],gloves:[-40,10],tights:[-20,19]};
 const COSY={wool:20,knit:22,fleece:18,fur:12,velvet:22,corduroy:23}; // the hottest day for these fabrics; they also reach 6 degrees lower
 const range=i=>{
  const r=R[i.sub]||R[i.cat];if(!r)return null;
  let [lo,hi]=r;
  if(COSY[i.mat]!==undefined){hi=Math.min(hi,COSY[i.mat]);lo-=6}
  else if(i.mat==='linen')lo=Math.max(lo,18);
  return [Math.min(lo,hi),hi]};
 const SEASON={winter:{hi:10,lo:5},spring:{hi:19,lo:14},summer:{hi:31,lo:25},autumn:{hi:19,lo:14}};
 /* The temperatures a day is judged by: hi = the warmest hour, lo = the middle of the day's range. Without a forecast: the usual ones of the
    season(s) (any of them may fit); cold=true is the person saying that it is cold. */
 const temps=(w,seasons,cold)=>w?[{hi:w.tmax,lo:(w.tmax+w.tmin)/2}]:cold?[{hi:12,lo:7}]:(seasons||[]).map(s=>SEASON[s]).filter(Boolean);
 // 0 = fits, up to 6 = clearly wrong. under=true: worn below a jacket, so being too light matters half as much.
 const off=(i,ts,under)=>{
  const r=range(i);if(!r||!ts||!ts.length)return 0;
  const sn=Array.isArray(i.ssn)&&i.ssn.length<4?i.ssn:[];
  return Math.min(...ts.map(t=>{
   const hot=Math.max(0,t.hi-r[1])*.45*(sn.includes('summer')?.5:1),cold=Math.max(0,r[0]-t.lo)*.45*(sn.includes('winter')?.5:1)*(under?.5:1);
   return Math.min(6,Math.max(hot,cold))}))};
 // a whole outfit: the jacket protects the top or the dress, not the legs
 const each=(l,ts)=>{const o=l.some(i=>i.cat==='outer');return l.map(i=>off(i,ts,o&&['top','dress','jumpsuit'].includes(i.cat)))};
 const list=(l,ts)=>each(l,ts).reduce((n,v)=>n+v,0),worst=(l,ts)=>Math.max(0,...each(l,ts));
 return {range,temps,off,list,worst}})();

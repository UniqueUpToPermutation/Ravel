// Random scores must parse without warnings, with every measure exactly full.
const A=require('../web/abcjs-basic-min.js');const {Score}=require('../web/score.js');
let bad=0,warn={},N=1500;const R=Math.random;
for(let k=0;k<N;k++){const meters=[[0,...[[4,4],[3,4],[6,8],[2,4],[5,8],[7,8],[2,2],[12,8]][k%8]],[2,...[[4,4],[6,8],[3,4]][k%3]]];
 const notes=[];let t=0;for(let i=0;i<40;i++){t+=R()*700*(R()<.8);notes.push([Math.round(t),Math.round(t+40+R()*1500),48+Math.floor(R()*36),"a b-"])}
 const own=[0,1,2].map(t=>notes.filter((_,i)=>i%3!==t).map(n=>[n[0],Math.min(n[1]+t*200,Math.max(...notes.map(n=>n[1]))),n[2]-t*4,""]));
 const r=Score.toABC([{name:"Oboe",tracks:own.map((notes,id)=>({id,notes}))},{name:"P",notes},{name:"Viola",notes:notes.slice(0,9)},{name:"French Horn",notes:notes.concat(notes.map(n=>[n[0],Math.max(n[0]+40,n[1]-(k%3)*240),n[2]-7,""]))}],{meters,bpm:100,grid:[480,240,120][k%3],lyrics:k%2,title:"x"});
 // Notes on a shared staff must stay with their own track.
 for(const v of r.voices){if(v.ids.length>2&&bad++<4)console.log("CROWDED",k);if(v.part===0||v.part===3){const on={};for(const n of v.notes){const id=n.layer+"|"+n.on;if(on[id]&&n.layer<v.tracks.length*3&&bad++<4)console.log("CHORD",k);on[id]=1}}if(v.part)continue;for(const n of v.notes)if(!own[n.layer%3].includes(n.raw)&&bad++<4)console.log("WRONG TRACK",k);if(v.ids.length>2&&bad++<4)console.log("CROWDED",k)}
 if(r.voices.filter(v=>!v.part).reduce((t,v)=>t+v.notes.length,0)!==own.reduce((t,l)=>t+Score._test.quantize(l,Score._test.buildMeasures(meters,Math.max(...notes.map(n=>n[1]))),[480,240,120][k%3],true).notes.length,0)&&bad++<4)console.log("LOST NOTES",k);
 const o=A.parseOnly(r.abc)[0];(o.warnings||[]).forEach(w=>{w=w.replace(/<[^>]+>/g,'').slice(0,90);warn[w]=(warn[w]||0)+1});
 // measure durations
 const ms=Score._test.buildMeasures(meters,Math.max(...notes.map(n=>n[1])));
 const count={};
 for(const l of o.lines)if(l.staff)l.staff.forEach((s,si)=>s.voices.forEach((v,vi)=>{const key=si+"-"+vi;count[key]=count[key]||0;let d=0,tm=1;for(const e of v){if(e.el_type==="note"){if(e.startTriplet)tm=e.tripletMultiplier;d+=e.duration*tm;if(e.endTriplet)tm=1}else if(e.el_type==="bar"){const m=ms[count[key]++];if(!isNaN(d)&&Math.abs(d-m.num/m.den)>1e-3){if(bad++<4)console.log("BAD",k,key,count[key],d,m.num+"/"+m.den,r.abc.slice(0,500))}d=0}}}));
}
console.log("bad measures",bad,"warnings",warn);
const {detectKey}=Score;for(const [n,s,x] of [["G",[67,69,71,72,74,76,78,79,74,71,67],1],["Eb",[63,65,67,68,70,72,74,75,70,67,63],-3],["Am",[57,59,60,62,64,65,68,69,64,60,57],0],["A dorian",[57,62,66,69,67,64,60,57,62,66,57],1],["D dorian",[62,67,71,65,69,62,60,64,67,62],0],["G mixolydian",[67,65,69,72,60,64,67,71,62,67],0]])console.log(n,detectKey(s.map((p,i)=>[i*960,i*960+960,p])),"want",x);
process.exit(bad||Object.keys(warn).length?1:0);

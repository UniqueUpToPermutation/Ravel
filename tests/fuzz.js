// Random scores must parse without warnings, with every measure exactly full.
const A=require('../web/abcjs-basic-min.js');const {Score}=require('../web/score.js');
let bad=0,warn={},N=1500;const R=Math.random;
for(let k=0;k<N;k++){const meters=[[0,...[[4,4],[3,4],[6,8],[2,4],[5,8],[7,8],[2,2],[12,8]][k%8]],[2,...[[4,4],[6,8],[3,4]][k%3]]];
 const notes=[];let t=0;for(let i=0;i<40;i++){t+=R()*700*(R()<.8);notes.push([Math.round(t),Math.round(t+40+R()*1500),48+Math.floor(R()*36),"a b-"])}
 const r=Score.toABC([{name:"P",notes},{name:"Viola",notes:notes.slice(0,9)}],{meters,bpm:100,grid:[480,240,120][k%3],lyrics:k%2,title:"x"});
 const o=A.parseOnly(r.abc)[0];(o.warnings||[]).forEach(w=>{w=w.replace(/<[^>]+>/g,'').slice(0,90);warn[w]=(warn[w]||0)+1});
 // measure durations
 const ms=Score._test.buildMeasures(meters,Math.max(...notes.map(n=>n[1])));
 const count={};
 for(const l of o.lines)if(l.staff)l.staff.forEach((s,si)=>s.voices.forEach((v,vi)=>{const key=si+"-"+vi;count[key]=count[key]||0;let d=0,tm=1;for(const e of v){if(e.el_type==="note"){if(e.startTriplet)tm=e.tripletMultiplier;d+=e.duration*tm;if(e.endTriplet)tm=1}else if(e.el_type==="bar"){const m=ms[count[key]++];if(!isNaN(d)&&Math.abs(d-m.num/m.den)>1e-3){if(bad++<4)console.log("BAD",k,key,count[key],d,m.num+"/"+m.den,r.abc.slice(0,500))}d=0}}}));
}
console.log("bad measures",bad,"warnings",warn);
const {detectKey}=Score;for(const [n,s,x] of [["G",[67,69,71,72,74,76,78,79,74,71,67],1],["Eb",[63,65,67,68,70,72,74,75,70,67,63],-3],["Am",[57,59,60,62,64,65,68,69,64,60,57],0]])console.log(n,detectKey(s.map((p,i)=>[i*960,i*960+960,p])),"want",x);
process.exit(bad||Object.keys(warn).length?1:0);

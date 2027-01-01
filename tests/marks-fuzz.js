// Random articulations and dynamics must parse, and the click map must match.
const A=require('../web/abcjs-basic-min.js');const {Score}=require('../web/score.js');
const N=["Staccato","Tenuto","Accent","Slur","Slur","Slur","Trill","Trill Minor","Tremolo","Portamento","Harmonics","Breath","Scoop","Fall","Stopped","Pizz.","C. Legno","Bridge","Fingerb.","Con Sordino","Cup","Weird \"x"];
const R=Math.random;let w={},bad=0,unb=0,n=0;
for(let k=0;k<800;k++){let t=0;const notes=[];for(let i=0;i<30;i++){t+=240*Math.floor(R()*4);notes.push([t,t+240*(1+Math.floor(R()*6)),55+Math.floor(R()*25),"",N.filter(()=>R()<.12),1,R()<.2?null:R()<.5?i/30:R(),R()<.2?[0,-5,-9]:null])}
const r=Score.toABC([{name:"x",notes}],{grid:240,title:"t",dynamics:true});const o=A.parseOnly(r.abc)[0];(o.warnings||[]).forEach(x=>{x=x.replace(/<[^>]+>/g,'').replace(/.*?\d+:\d+: /,'').slice(0,30);w[x]=(w[x]||0)+1});
const body=r.abc.split("\n").filter(l=>l[0]=="[").join("").replace(/"[^"]*"/g,"").replace(/\(3:2:\d+/g,"");if((body.match(/\(/g)||[]).length!==(body.match(/\)/g)||[]).length)unb++;
for(const m of r.map){n++;const e=o.getElementFromChar(m.char);if(!e||!!e.rest!==!m.notes.length||Math.abs(e.duration-(m.b-m.a)/3840)>1e-6&&Math.abs(e.duration-(m.b-m.a)*1.5/3840)>1e-6)bad++}}
console.log("map entries",n,"wrong",bad,"unbalanced slurs",unb,"warnings",w);
process.exit(bad||unb||Object.keys(w).length?1:0);

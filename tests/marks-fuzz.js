// Random articulations and dynamics must parse, and the click map must match.
const A=require('../web/abcjs-basic-min.js');const {Score}=require('../web/score.js');
const N=["staccato","tenuto","accent","slur","slur","slur","trill","trill-minor","tremolo","portamento","harmonic","breath","scoop","fall","stopped","pizzicato","col-legno","sul-ponticello","sul-tasto","con-sordino","cup-mute","Weird \"x"];
const R=Math.random;let w={},bad=0,unb=0,n=0;
for(let k=0;k<800;k++){let t=0;const notes=[];for(let i=0;i<30;i++){t+=240*Math.floor(R()*4);notes.push([t,t+240*(1+Math.floor(R()*6)),55+Math.floor(R()*25),"",N.filter(()=>R()<.12),1,R()<.2?null:R()<.5?i/30:R(),R()<.2?[0,-5,-9]:null,null,k%3&&R()<.4?1+Math.floor(R()*2):null])}
const r=Score.toABC([{name:"x",notes}],{grid:240,title:"t",dynamics:true});const o=A.parseOnly(r.abc)[0];(o.warnings||[]).forEach(x=>{x=x.replace(/<[^>]+>/g,'').replace(/.*?\d+:\d+: /,'').slice(0,30);w[x]=(w[x]||0)+1});
const body=r.abc.split("\n").filter(l=>l[0]=="[").join("").replace(/"[^"]*"/g,"").replace(/\(3:2:\d+/g,"");if((body.match(/\(/g)||[]).length!==(body.match(/\)/g)||[]).length)unb++;
for(const m of r.map){n++;const e=o.getElementFromChar(m.char);if(!e||!!e.rest!==!m.notes.length||Math.abs(e.duration-(m.b-m.a)/3840)>1e-6&&Math.abs(e.duration-(m.b-m.a)*1.5/3840)>1e-6)bad++}}
console.log("map entries",n,"wrong",bad,"unbalanced slurs",unb,"warnings",w);
// Beams stop at rests, and "senza port." is written only between joined notes.
const abc=l=>Score.toABC([{name:"x",notes:l.map(([on,off,...a])=>[on,off,69,"",a,1,null,null,null,null])}],{grid:240,title:"",key:0}).abc.trim().split("\n").pop();
const P="portamento",S="slur",want=[
 [[[0,240],[720,960]],"A/2 z/2 z/2 A/2"],[[[0,240],[240,480],[720,960]],"A/2A/2 z/2 A/2"],
 [[[0,960,S,P],[960,1920,S],[1920,2880]],'"^port."A2 "^senza port."A2'],[[[0,960,S,P],[960,1920,"staccato"]],'"^port."A2 .A2)'],[[[0,960,P],[1920,2880]],'"^port."A2 z2 A2']];
for(const [l,w] of want)if(!abc(l).includes(w)){bad++;console.log("WANT",w,"GOT",abc(l))}
// Winds play one note each, so a chord is several voices, at most two to a staff.
const voices=(name,l)=>Score.toABC([{name,notes:l.map(([on,off,p,v])=>[on,off,p,"",[],1,null,null,null,v||null])}],{grid:240,key:0}).voices.map(v=>v.clef+":"+v.data.slots.map(k=>v.notes.filter(n=>n.layer===k).map(n=>n.p).join("-")).join("+")).join(" ");
for(const [name,l,w] of [
 ["Trumpet",[[0,960,72],[0,960,64],[960,1920,71],[960,1920,62]],"treble:72-71+64-62"],["Violin",[[0,960,72],[0,960,64]],"treble:64-72"],
 ["Clarinet",[[0,3840,72],[0,960,64],[960,1920,65]],"treble:72+64-65"],["Oboe",[[0,3840,64],[960,3840,72]],"treble:72+64"],
 ["Trombone",[[0,960,55,1],[0,960,48,1]],"bass:55+48"],["Trumpet",[[0,960,72],[0,960,67],[0,960,64]],"treble:72+67 treble:64"],
 ["French Horn",[[0,960,67],[0,960,60],[0,960,55],[0,960,48]],"treble:67+60 bass:55+48"],["Flute",[[0,960,60],[960,1920,79],[1920,2880,76],[1920,2880,72]],"treble:60-79-76+72"]]){
 const got=voices(name,l);if(got!==w){bad++;console.log(name,"WANT",w,"GOT",got)}}
process.exit(bad||unb||Object.keys(w).length?1:0);

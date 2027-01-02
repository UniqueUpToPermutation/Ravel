(()=>{const say=s=>webkit.messageHandlers.t.postMessage(s);onerror=(m,s,l)=>say("JSERR "+m+":"+l);
(async()=>{window.__go=()=>say("done");const N=[];for(let i=0;i<56;i++)N.push([i*480,i*480+480,[60,64,67,72,76,72,67,64][i%8],"",[],1,i<20?.2+i*.6/19:i<40?.8-(i-20)*.6/19:null,null]);
for(let i=0;i<4;i++)N.push([26880+i*1920,28800+i*1920,[57,67,79,65][i],"",[],1,i==1?.2:null,[[-12,-6,0],[0,-6,-12],[-12,0,-12],[-12,-6,0]][i]]);
for(let k=1;k<12;k++)for(const n of N.slice(0,60))N.push([n[0]+k*34560,n[1]+k*34560,...n.slice(2)]);
const t0=performance.now();tracks[0]=N;render();const ms=Math.round(performance.now()-t0);const main=document.getElementById("desk"),svg=()=>document.querySelector("#paper svg").getBoundingClientRect();
const info=l=>say(l+" measures="+view.measures.length+" systems="+(1+view.map[view.map.length-1].system)+" svg="+Math.round(svg().width)+"x"+Math.round(svg().height)+" scrollW="+(main.scrollWidth-2*around.x));
info("panorama render "+ms+"ms");document.getElementById("tab-view").click();
window.__go=()=>{pos={t:"pos",m:60,at:60*3840+1000,bpm:60,playing:true};keepTime(pos);showPosition();
 const p=document.getElementById("playhead").getBoundingClientRect();say("playhead x="+Math.round(p.left)+" scrollLeft="+Math.round(main.scrollLeft-around.x));
 window.__go=()=>{pos.playing=false;printing=true;render();info("print");printing=false;render();info("back");document.getElementById("pages").click();info("pages");document.getElementById("panorama").click();
 // One bar after a long name: the music keeps its width, and nothing reaches past the drawing.
 const track=meta.tracks[0],was=track.name;track.name="Unnamed Track Number 2";$("lyrics").checked=true;
 const fits=(l,notes)=>{tracks[0]=notes;render();const s=document.querySelector("#paper svg"),b=s.getBBox(),staff=s.querySelector(".abcjs-staff").getBBox(),first=s.querySelector(".abcjs-note").getBBox();
  say(l+" fits="+(b.x+b.width<=s.viewBox.baseVal.width)+" room="+(staff.x+staff.width-first.x>100))};
 fits("short",[[0,960,64,"",[],0,null,null]]);fits("long word at the end",[[0,3360,72,"",[],0,null,null],[3360,3840,77,"Hallelujahs",[],0,null,null]]);
 track.name=was;say("done")};say("shot:pan2")};
say("shot:pan1")})()})()
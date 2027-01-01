(()=>{const say=s=>webkit.messageHandlers.t.postMessage(s);onerror=(m,s,l)=>say("JSERR "+m+" "+s+":"+l);onunhandledrejection=e=>say("REJ "+e.reason);
const sleep=async ms=>{const t=performance.now();do{await fetch("/score.js").then(r=>r.text())}while(performance.now()-t<ms)};const shot=n=>new Promise(r=>{window.__go=r;say("shot:"+n)});
const key=(k,o={})=>document.body.dispatchEvent(new KeyboardEvent("keydown",{key:k,code:/^\d$/.test(k)?"Digit"+k:"",bubbles:true,cancelable:true,...o}));
const settle=async()=>{await sleep(50);let i=0;while(Editor._busy()&&i++<100)await sleep(50);await sleep(50)};
const show=(l,i=0)=>say(l+": "+tracks[i].map(n=>n.slice(0,3).join("/")+(n[8]==null?"":"{"+n[8]+"}")+(n[4].length?"("+n[4].join("+")+")":"")).join(" ")+" | msg="+document.getElementById("message").textContent);
const clickAt=(x,y,o={})=>{const r=document.getElementById("stage").getBoundingClientRect();document.getElementById("stage").dispatchEvent(new MouseEvent("click",{clientX:r.left+x,clientY:r.top+y,bubbles:true,...o}))};
const at=t=>Editor._layout().find(e=>e.a===t);const Y=(e,st)=>e.staff.bottom-st*(e.staff.bottom-e.staff.top)/8;
(async()=>{const pv=document.getElementById("part");pv.value="current";pv.dispatchEvent(new Event("change"));await sleep(60);show("start");document.getElementById("b-edit").click();await sleep(100);say("layout "+Editor._layout().length+" of "+view.map.length);
 let e;const names=()=>view.abc.split("\n").filter(l=>l[0]=="[")[0];
const sel=(t,st)=>{e=at(t);clickAt((e.left+e.right)/2,Y(e,st))};const S=()=>Editor._state.sel.map(n=>n[2]+":"+n[8]).join(",");
sel(0,2);key("+");await settle();say("G sharp "+S()+" "+names());key("+");await settle();say("again "+S());key("-");await settle();say("flat "+S()+" "+names());key("-");await settle();key("-");await settle();say("flat x3 "+S()+" "+names());key("=");await settle();say("natural "+S());
const r=document.getElementById("stage").getBoundingClientRect(),m=(t,x,y,o={})=>document.querySelector("main").dispatchEvent(new MouseEvent(t,{clientX:r.left+x,clientY:r.top+y,bubbles:true,cancelable:true,...o}));
const a=at(960),z=at(4320);m("mousedown",a.left-8,a.staff.top-25);m("mousemove",a.left+30,a.staff.top+10);m("mousemove",z.right+6,z.staff.bottom+12);await shot("drag");m("mouseup",z.right+6,z.staff.bottom+12);m("click",z.right+6,z.staff.bottom+12);
say("dragged "+Editor._state.sel.map(n=>n[0]).join(","));key("ArrowUp",{shiftKey:true});await settle();show("all up a semitone");
say("disabled "+[...document.querySelectorAll("#rib-notate button:disabled")].map(b=>b.getAttribute("aria-label")).join(","));document.getElementById("tab-notate").click();await sleep(50);say("width "+document.getElementById("rib-notate").scrollWidth);say("done")})()})()
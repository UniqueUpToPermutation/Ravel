(()=>{const say=s=>webkit.messageHandlers.t.postMessage(s);onerror=(m,s,l)=>say("JSERR "+m+" "+s+":"+l);onunhandledrejection=e=>say("REJ "+e.reason);
const sleep=async ms=>{const t=performance.now();do{await fetch("/score.js").then(r=>r.text())}while(performance.now()-t<ms)};const shot=n=>new Promise(r=>{window.__go=r;say("shot:"+n)});
const key=(k,o={})=>document.body.dispatchEvent(new KeyboardEvent("keydown",{key:k,code:/^\d$/.test(k)?"Digit"+k:"",bubbles:true,cancelable:true,...o}));
const settle=async()=>{await sleep(50);let i=0;while(Editor._busy()&&i++<100)await sleep(50);await sleep(50)};
const show=(l,i=0)=>say(l+": "+tracks[i].map(n=>n.slice(0,3).join("/")+(n[4].length?"("+n[4].join("+")+")":"")).join(" ")+" | msg="+document.getElementById("message").textContent);
const clickAt=(x,y,o={})=>{const r=document.getElementById("stage").getBoundingClientRect();document.getElementById("stage").dispatchEvent(new MouseEvent("click",{clientX:r.left+x,clientY:r.top+y,bubbles:true,...o}))};
const at=t=>Editor._layout().find(e=>e.a===t);const Y=(e,st)=>e.staff.bottom-st*(e.staff.bottom-e.staff.top)/8;
(async()=>{const pv=document.getElementById("part");pv.value="current";pv.dispatchEvent(new Event("change"));await sleep(60);show("start");document.getElementById("b-edit").click();await sleep(100);say("layout "+Editor._layout().length+" of "+view.map.length);
 let e=at(0);clickAt((e.left+e.right)/2,Y(e,2));say("sel "+JSON.stringify(Editor._state.sel));
 key("ArrowUp");await settle();show("up step");key("ArrowDown");key("ArrowUp",{shiftKey:true});await settle();show("semitone");key("z",{metaKey:true});key("z",{metaKey:true});key("z",{metaKey:true});await settle();show("undone x3");
 e=at(960);clickAt((e.left+e.right)/2,Y(e,3));[...document.querySelectorAll("#top button")].find(b=>b.getAttribute("aria-label")==="Accent").click();await settle();show("accent");
 key("Delete");await settle();show("deleted");key("z",{metaKey:true});await settle();show("restored");
say("done")})()})()
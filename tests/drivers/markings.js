(()=>{const say=s=>webkit.messageHandlers.t.postMessage(s);onerror=(m,s,l)=>say("JSERR "+m+" "+s+":"+l);onunhandledrejection=e=>say("REJ "+e.reason);
const sleep=async ms=>{const t=performance.now();do{await fetch("/score.js").then(r=>r.text())}while(performance.now()-t<ms)};const shot=n=>new Promise(r=>{window.__go=r;say("shot:"+n)});
const key=(k,o={})=>document.body.dispatchEvent(new KeyboardEvent("keydown",{key:k,code:/^\d$/.test(k)?"Digit"+k:"",bubbles:true,cancelable:true,...o}));
const settle=async()=>{await sleep(50);let i=0;while(Editor._busy()&&i++<100)await sleep(50);await sleep(50)};
const show=(l,i=0)=>say(l+": "+tracks[i].map(n=>n.slice(0,3).join("/")+(n[4].length?"("+n[4].join("+")+")":"")).join(" ")+" | msg="+document.getElementById("message").textContent);
const clickAt=(x,y,o={})=>{const r=document.getElementById("stage").getBoundingClientRect();document.getElementById("stage").dispatchEvent(new MouseEvent("click",{clientX:r.left+x,clientY:r.top+y,bubbles:true,...o}))};
const at=t=>Editor._layout().find(e=>e.a===t);const Y=(e,st)=>e.staff.bottom-st*(e.staff.bottom-e.staff.top)/8;
(async()=>{const pv=document.getElementById("part");pv.value="current";pv.dispatchEvent(new Event("change"));await sleep(60);show("start");document.getElementById("b-edit").click();await sleep(100);say("layout "+Editor._layout().length+" of "+view.map.length);
 let e; // enter: triplets, chord, rest, dotted
 key("Escape");e=at(7680);clickAt((e.left+e.right)/2,Y(e,4));key("n");key("4");key("t");key("g");key("a");key("b");key("t");key("5");key("c");key("E",{shiftKey:true});key("0");key(".");key("d");key(".");key("4");key("+");key("f");await settle();show("typed");
 await shot("ed1");
 e=at(15360);clickAt(Editor.place(15360).x,Y(e,0));await settle();show("clicked low E at 15360");key(" ");await settle();await sleep(400);say("playing "+JSON.stringify(pos));key(" ");await settle();
 const p=document.getElementById("part");p.value="1";p.dispatchEvent(new Event("change"));await sleep(100);key("n");key("5");for(const k of "cdefg")key(k);await settle();show("empty track",1);await shot("ed2");say("done")})()})()

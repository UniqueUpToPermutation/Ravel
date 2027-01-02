(()=>{const say=s=>webkit.messageHandlers.t.postMessage(s);onerror=(m,s,l)=>say("JSERR "+m+" "+s+":"+l);onunhandledrejection=e=>say("REJ "+e.reason);
const sleep=async ms=>{const t=performance.now();do{await fetch("/score.js").then(r=>r.text())}while(performance.now()-t<ms)};const shot=n=>new Promise(r=>{window.__go=r;say("shot:"+n)});
const key=(k,o={})=>document.body.dispatchEvent(new KeyboardEvent("keydown",{key:k,code:/^\d$/.test(k)?"Digit"+k:"",bubbles:true,cancelable:true,...o}));
const settle=async()=>{await sleep(50);let i=0;while(Editor._busy()&&i++<100)await sleep(50);await sleep(50)};
const show=(l,i=0)=>say(l+": "+tracks[i].map(n=>n.slice(0,3).join("/")+"@"+n[6]+(n[7]?"~"+n[7]:"")+(n[4].length?"("+n[4].join("+")+")":"")).join(" ")+" | msg="+document.getElementById("message").textContent);
const clickAt=(x,y,o={})=>{const r=document.getElementById("stage").getBoundingClientRect();document.getElementById("stage").dispatchEvent(new MouseEvent("click",{clientX:r.left+x,clientY:r.top+y,bubbles:true,...o}))};
const at=t=>Editor._layout().find(e=>e.a===t);const Y=(e,st)=>e.staff.bottom-st*(e.staff.bottom-e.staff.top)/8;
(async()=>{const pv=document.getElementById("part");pv.value="current";pv.dispatchEvent(new Event("change"));await sleep(60);show("start");document.getElementById("b-edit").click();await sleep(100);say("layout "+Editor._layout().length+" of "+view.map.length);
 let e;const b=t=>[...document.querySelectorAll("#top button")].find(x=>x.getAttribute("aria-label")===t).click();
const sel=(t,st,o)=>{e=at(t);clickAt((e.left+e.right)/2,Y(e,st),o)};
sel(0,2);b("p");await settle();sel(2880,5);b("Staccato");b("f");await settle();sel(0,2);sel(2880,5,{shiftKey:true});b("Crescendo");await settle();show("cresc p-f");
sel(3840,6);sel(4800,4,{shiftKey:true});b("Diminuendo");await settle();show("dim default");
sel(5760,2);b("Swell");await settle();show("swell");document.getElementById("tab-notate").click();await shot("hp1");
b("Half note");await settle();key("5");await settle();show("shortened with swell");key("Delete");await settle();show("deleted");key("z",{metaKey:true});await settle();show("undone");key("z",{metaKey:true});await settle();key("z",{metaKey:true});await settle();show("swell undone");
say("ABC "+view.abc.split("\n").filter(l=>l[0]=="[").join(" "));say("notate "+document.getElementById("rib-notate").scrollWidth);say("done")})()})()
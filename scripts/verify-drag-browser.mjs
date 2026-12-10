import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';

const root = process.cwd();
const output = process.env.TABLO_TEST_DIST || path.join(root, 'build/dist');
const profile = path.join(root, 'build/qa-profile-' + Date.now() + '-' + process.pid);
const chrome = process.env.TABLO_TEST_CHROME || 'C:/Users/highq/AppData/Local/ms-playwright/chromium-1228/chrome-win64/chrome.exe';
const proc = spawn(chrome, ['--headless=new', '--no-sandbox', '--disable-gpu', '--no-first-run',
  '--no-default-browser-check', '--remote-debugging-port=0', '--user-data-dir=' + profile,
  '--enable-unsafe-extension-debugging', ...(process.env.TABLO_LOAD_EXTENSION === '1' ? [] : ['--disable-extensions-except=' + output, '--load-extension=' + output]), 'about:blank'], { windowsHide: true, stdio: 'ignore' });
const delay = ms => new Promise(r => setTimeout(r, ms));
let ws;
const results = [];
try {
  let port;
  for (let i=0;i<100;i++) {
    try {port = (await fs.readFile(path.join(profile,'DevToolsActivePort'),'utf8')).split('\n')[0]; break;} catch {}
    await delay(100);
  }
  assert(port, 'Browser started');
  const version = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
  ws = new WebSocket(version.webSocketDebuggerUrl);
  await new Promise(r => ws.addEventListener('open', r, {once:true}));
  let seq = 0; const pending = new Map(); const events = [];
  ws.addEventListener('message', e => {
    const m = JSON.parse(e.data);
    if (m.id) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(m.error) : p.resolve(m.result); }
    else events.push(m);
  });
  const send = (method, params={}, sessionId) => new Promise((resolve,reject) => {
    const id=++seq; pending.set(id,{resolve,reject}); ws.send(JSON.stringify({id,method,params,sessionId}));
  });
  if (process.env.TABLO_LOAD_EXTENSION === '1') {
    const installed = await send('Extensions.loadUnpacked', {path: output});
    console.log('Unpacked extension loaded:', installed.id);
  }
  const {targetId} = await send('Target.createTarget',{url:'about:blank'});
  const {sessionId} = await send('Target.attachToTarget',{targetId,flatten:true});
  const call = (m,p={})=>send(m,p,sessionId);
  await call('Page.enable'); await call('Runtime.enable'); await call('Network.enable');
  const evaluate = async expression => {
    const r = await call('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});
    assert(!r.exceptionDetails, JSON.stringify(r.exceptionDetails)); return r.result.value;
  };
  const waitFor = async expression => {
    for(let i=0;i<100;i++) {if(await evaluate(`Boolean(${expression})`)) return; await delay(50);}
    throw new Error('Timed out: '+expression);
  };
  const click = async selector => {
    const r=await evaluate(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});e.scrollIntoView({block:'nearest'});const r=e.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`);
    await call('Input.dispatchMouseEvent',{type:'mouseMoved',...r});
    await call('Input.dispatchMouseEvent',{type:'mousePressed',button:'left',clickCount:1,...r});
    await call('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',clickCount:1,...r});
    await delay(80);
  };
  const key = async key => {
    await call('Input.dispatchKeyEvent',{type:'keyDown',key});
    await call('Input.dispatchKeyEvent',{type:'keyUp',key});
    await delay(60);
  };
  const input = (selector,value) => evaluate(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(value)});e.dispatchEvent(new Event('input',{bubbles:true}));})()`);
  const close = async () => {await click('[data-slot=dialog-close]'); await delay(200);};
  const settings = async () => {await click('.settings-btn'); await waitFor('document.querySelector("#language")');};
  const site=id=>({id,name:id,url:'https://'+id+'.example/',brand:'github'});
  const fixture={theme:'tide',size:'medium',language:'ru',showSearch:true,tiles:[
    site('a'),site('b'),site('extra'),{id:'f',name:'Работа',children:[site('c'),site('d')]},
    {id:'g',name:'Other',children:[]}
  ]};
  await call('Page.addScriptToEvaluateOnNewDocument',{source:`
    const fetchOriginal=fetch;window.writes=0;
    window.fetch=(url,options)=>String(url).includes('open-meteo.com/')?Promise.resolve(Response.json({current:{temperature_2m:5,weather_code:0,is_day:1}})):fetchOriginal(url,options);
    const setOriginal=Storage.prototype.setItem;
    Storage.prototype.setItem=function(k,v){if(k==='tablo.board.v1')writes++;return setOriginal.call(this,k,v)};
  `});
  await call('Emulation.setDeviceMetricsOverride',{width:1100,height:900,deviceScaleFactor:1,mobile:false});
  const url=pathToFileURL(path.join(output,'index.html')).href;
  await call('Page.navigate',{url});await waitFor('document.querySelector(".settings-btn:not(:disabled)")');
  async function reset() {
    await evaluate(`localStorage.setItem('tablo.board.v1',${JSON.stringify(JSON.stringify(fixture))});window.dispatchEvent(new StorageEvent('storage',{key:'tablo.board.v1',storageArea:localStorage}));window.writes=0`);
    await waitFor('document.querySelectorAll(".tiles > article").length===5');
    await delay(200);
  }
  const read=()=>evaluate('JSON.parse(localStorage.getItem("tablo.board.v1"))');
  // Dispatch native DOM DragEvents through React and document listeners. The point may be outside the target.
  async function start(sourceId, grabX=.98, grabY=.5) {
    return evaluate(`(()=>{
      const e=document.querySelector('[data-tile-id="${sourceId}"]');
      const r=e.getBoundingClientRect();const x=r.left+r.width*${grabX},y=r.top+r.height*${grabY};
      e.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,button:0,clientX:x,clientY:y}));
      window.dragData=new DataTransfer();
      e.dispatchEvent(new DragEvent('dragstart',{bubbles:true,cancelable:true,clientX:x,clientY:y,dataTransfer:dragData}));
      return {width:r.width,height:r.height,grabX:r.width*${grabX},grabY:r.height*${grabY}};
    })()`);
  }
  async function hover(targetId, overlap, dimensions) {
    await delay(50);
    return evaluate(`(()=>{
      const r=document.querySelector('[data-tile-id="${targetId}"]').getBoundingClientRect();
      const p={x:r.left+(1-${overlap})*r.width+${dimensions.grabX},y:r.top+${dimensions.grabY}};
      document.dispatchEvent(new DragEvent('dragover',{bubbles:true,cancelable:true,clientX:p.x,clientY:p.y,dataTransfer:dragData}));
      return p;
    })()`);
  }
  const drop=point=>evaluate(`document.dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,clientX:${point.x},clientY:${point.y},dataTransfer:dragData}))`);
  const finish=()=>evaluate('document.dispatchEvent(new DragEvent("dragend",{bubbles:true,dataTransfer:dragData}))');
  await reset();
  let dimensions=await start('a');let point=await hover('b',.6,dimensions);
  await waitFor('document.querySelector("[data-tile-id=b]").dataset.dropAction==="swap"');
  assert.equal(await evaluate('window.writes'),0);assert.deepEqual(await read(),fixture);
  assert(await evaluate(`(()=>{const r=document.querySelector('[data-tile-id=b]').getBoundingClientRect();return ${point.x}>r.right})()`),'Pointer is outside target but rectangle overlaps it');
  await drop(point);await waitFor('JSON.parse(localStorage.getItem("tablo.board.v1")).tiles[0].id==="b"');
  assert.equal(await evaluate('window.writes'),1);await finish();
  assert.equal(await evaluate('document.querySelectorAll("[data-drop-action],[data-dragging]").length'),0);
  await call('Page.reload');await waitFor('document.querySelector(".tiles > article")?.dataset.tileId==="b"');
  await reset();dimensions=await start('a');point=await hover('b',.9,dimensions);
  await waitFor('document.querySelector("[data-tile-id=b]").dataset.dropAction==="group"');
  const shot=await call('Page.captureScreenshot',{format:'png'});await fs.writeFile(path.join(root,'build/drag-group-preview.png'),Buffer.from(shot.data,'base64'));
  // The new name uses the saved language at drop, even if another tab changed it mid-gesture.
  await evaluate(`(()=>{const b=JSON.parse(localStorage.getItem('tablo.board.v1'));b.language='en';localStorage.setItem('tablo.board.v1',JSON.stringify(b));window.dispatchEvent(new StorageEvent('storage',{key:'tablo.board.v1',storageArea:localStorage}));})()`);
  await drop(point);await waitFor('JSON.parse(localStorage.getItem("tablo.board.v1")).tiles[0].name==="New folder"');
  let current=await read();assert.deepEqual(current.tiles[0].children.map(t=>t.id),['b','a']);assert.equal(await evaluate('window.writes'),2);await finish();
  await reset();dimensions=await start('a');point=await hover('f',.6,dimensions);
  await waitFor('document.querySelector("[data-tile-id=f]").dataset.dropAction==="intoFolder"');
  await drop(point);await waitFor('JSON.parse(localStorage.getItem("tablo.board.v1")).tiles.find(t=>t.id==="f").children.length===3');await finish();
  await reset();await click('[data-tile-id=f] .tileface');await waitFor('document.querySelector(".folder-tiles")');
  dimensions=await start('c');point=await hover('d',.9,dimensions);
  await waitFor('document.querySelector("[data-tile-id=d]").dataset.dropAction==="swap"');
  await drop(point);await waitFor('JSON.parse(localStorage.getItem("tablo.board.v1")).tiles.find(t=>t.id==="f").children[0].id==="d"');await finish();await close();
  // Escape, outside drop and self drop never write.
  for(const mode of ['escape','outside','self']) {
    await reset();dimensions=await start('a');point=await hover('b',.9,dimensions);
    if(mode==='escape'){await key('Escape');await drop(point);}
    if(mode==='outside')await drop({x:1099,y:899});
    if(mode==='self')await drop(await hover('a',1,dimensions));
    await finish();await delay(100);assert.deepEqual(await read(),fixture);assert.equal(await evaluate('window.writes'),0);
    assert.equal(await evaluate('document.querySelectorAll("[data-drop-action],[data-dragging]").length'),0);
  }
  // A vanished hover target must not redirect to the next card at its former position.
  await reset();dimensions=await start('a');point=await hover('b',.9,dimensions);
  await waitFor('document.querySelector("[data-tile-id=b]").dataset.dropAction==="group"');
  await evaluate(`(()=>{const b=JSON.parse(localStorage.getItem('tablo.board.v1'));b.tiles=b.tiles.filter(t=>t.id!=='b');localStorage.setItem('tablo.board.v1',JSON.stringify(b));window.dispatchEvent(new StorageEvent('storage',{key:'tablo.board.v1',storageArea:localStorage}));window.writes=0})()`);
  await waitFor('!document.querySelector("[data-tile-id=b]")');const stale=await read();await drop(point);await finish();assert.deepEqual(await read(),stale);assert.equal(await evaluate('window.writes'),0);
  // Actual Chrome dragstart/dragover/drop with a captured offset, including persistence in extension storage.
  await call('Page.navigate',{url:'chrome://newtab/'});await waitFor('document.querySelector(".settings-btn:not(:disabled)")');
  await evaluate(`chrome.storage.local.set({'tablo.board.v1':${JSON.stringify(fixture)}})`);await waitFor('document.querySelectorAll(".tiles > article").length===5');
  await call('Page.bringToFront');await call('Input.setInterceptDrags',{enabled:true});
  const from=await evaluate('(()=>{const r=document.querySelector("[data-tile-id=a]").getBoundingClientRect();return {x:r.left+10,y:r.top+20}})()');
  await call('Input.dispatchMouseEvent',{type:'mouseMoved',...from});
  await call('Input.dispatchMouseEvent',{type:'mousePressed',button:'left',buttons:1,clickCount:1,...from});
  await call('Input.dispatchMouseEvent',{type:'mouseMoved',button:'left',buttons:1,x:from.x+12,y:from.y+4});
  await call('Input.dispatchMouseEvent',{type:'mouseMoved',button:'left',buttons:1,x:from.x+55,y:from.y+5});await delay(200);
  const intercepted=events.filter(e=>e.method==='Input.dragIntercepted').at(-1);
  assert(intercepted,JSON.stringify(await evaluate(`(()=>{const e=document.querySelector('[data-tile-id=a]');const r=e.getBoundingClientRect();return {draggable:e.draggable,dragging:e.dataset.dragging,active:document.activeElement.tagName,atPoint:document.elementFromPoint(${from.x},${from.y})?.tagName,rect:{x:r.x,y:r.y,w:r.width,h:r.height}}})()`)));
  const to=await evaluate('(()=>{const r=document.querySelector("[data-tile-id=b]").getBoundingClientRect();return {x:r.left+10,y:r.top+20}})()');
  for(const type of ['dragEnter','dragOver'])await call('Input.dispatchDragEvent',{type,...to,data:intercepted.params.data});
  await waitFor('document.querySelector("[data-tile-id=b]").dataset.dropAction==="group"');
  await call('Input.dispatchDragEvent',{type:'drop',...to,data:intercepted.params.data});
  await call('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',buttons:0,clickCount:1,...to});
  await waitFor('document.querySelector(".tiles > article")?.dataset.group==="true"');
  await call('Page.reload');await waitFor('document.querySelector(".tiles > article")?.dataset.group==="true"');
  assert.deepEqual(await evaluate('(async()=>{const b=(await chrome.storage.local.get("tablo.board.v1"))["tablo.board.v1"];return b.tiles[0].children.map(t=>t.id)})()'),['b','a']);
  const errors=events.filter(e=>e.method==='Runtime.exceptionThrown'||(e.method==='Network.loadingFailed'&&e.params.errorText.includes('ERR_FILE_NOT_FOUND')));assert.equal(errors.length,0,JSON.stringify(errors));
  const report={passed:true,checks:['document-wide overlap when pointer is outside target','separate swap/group/intoFolder previews and no writes before drop','one drop write and preview cleanup','in-folder swap','Escape, outside, self and stale target are no-ops','language at save','real native Chromium drag with grab offset','file and extension persistence after reload'],errors};
  await fs.writeFile(path.join(root,'build/drag-browser-verification.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));await send('Browser.close');
} finally { if(ws?.readyState===1)ws.close(); proc.kill(); }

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
  await call('Page.addScriptToEvaluateOnNewDocument',{source:`window.unexpectedIconPermissionRequest=false;
    if(window.chrome?.runtime?.id && chrome.permissions)chrome.permissions.request=()=>{window.unexpectedIconPermissionRequest=true;return Promise.resolve(false)}`});
  await call('Emulation.setDeviceMetricsOverride',{width:1100,height:900,deviceScaleFactor:1,mobile:false});
  const pngs=await evaluate(`(async()=>{const result={};for(const size of [16,32,180,192,512]){const c=document.createElement('canvas');c.width=c.height=size;const x=c.getContext('2d');x.fillStyle='orange';x.fillRect(0,0,size,size);x.fillStyle='white';x.fillRect(size/4,size/4,size/2,size/2);result[size]=c.toDataURL('image/png').split(',')[1]}return result})()`);
  let offline=false; let currentMode="file";
  const requests=[];
  const svg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><defs><linearGradient id="g"><stop stop-color="red"/></linearGradient></defs><path fill="url(\'#g\')" d="M0 0h24v24H0z"/></svg>';
  const fixtures=new Map([
    ['https://icons.example/page',['text/html','<head><link rel="icon" sizes="512x512" href="/tiny.png"><link rel="apple-touch-icon" href="/touch180.png"><link rel="manifest" href="/assets/app.webmanifest"></head>']],
    ['https://icons.example/tiny.png',['image/png',pngs[16],true]],
    ['https://icons.example/touch180.png',['image/png',pngs[180],true]],
    ['https://icons.example/assets/app.webmanifest',['application/manifest+json',JSON.stringify({icons:[{src:'./real192.png',sizes:'16x16'},{src:'./fake512.png',sizes:'512x512'}]})]],
    ['https://icons.example/assets/real192.png',['image/png',pngs[192],true]],
    ['https://icons.example/assets/fake512.png',['image/png',pngs[32],true]],
    ['https://vector.example/page',['text/html','<head><link rel="icon" type="image/svg+xml" href="/logo?id=1"><link rel="icon" href="/big512.png"></head>']],
    ['https://vector.example/logo?id=1',['image/svg+xml',svg]],
    ['https://vector.example/big512.png',['image/png',pngs[512],true]],
    ['https://small.example/page',['text/html','<head><title>Small</title></head>']],
    ['https://small.example/favicon.ico',['image/png',pngs[16],true]],
    ['https://replacement.example/page',['text/html','<head><link rel="icon" href="/new.png"></head>']],
    ['https://replacement.example/new.png',['image/png',pngs[180],true]],
    ['https://unsafe.example/page',['text/html','<head><link rel="icon" href="/bad.svg"><link rel="icon" href="/safe.png"></head>']],
    ['https://unsafe.example/bad.svg',['image/svg+xml','<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512"><image href="data:image/png;base64,x"/></svg>']],
    ['https://unsafe.example/safe.png',['image/png',pngs[192],true]],
    ['https://hidden.example/page',['text/html','<head><link rel=icon href="/hidden.png"></head>']],
    ['https://hidden.example/hidden.png',['image/png',pngs[192],true]],
    ['https://blocked.example/page',['text/html','Forbidden',false,403]],
  ]);
  ws.addEventListener('message',async e=>{
    const m=JSON.parse(e.data);if(m.method!=='Fetch.requestPaused')return;
    const url=m.params.request.url;requests.push(url);
    if(offline || url.startsWith('https://failed.example/')){await send('Fetch.failRequest',{requestId:m.params.requestId,errorReason:'InternetDisconnected'},m.sessionId).catch(()=>{});return;}
    const fixture=fixtures.get(url);
    const [mime,body,base64,status]=fixture||['text/plain','not found'];
    await send('Fetch.fulfillRequest',{requestId:m.params.requestId,responseCode:status||(fixture?200:404),
      responseHeaders:[{name:'Content-Type',value:mime},...(currentMode==='file'?[{name:'Access-Control-Allow-Origin',value:'*'}]:[])],
      body:base64?body:Buffer.from(body).toString('base64')},m.sessionId).catch(()=>{});
  });
  await call('Fetch.enable',{patterns:[{urlPattern:'https://*/*'}]});
  const board={theme:'dusk',size:'large',language:'ru',tiles:[
    {id:'raster',name:'Raster',url:'https://icons.example/page',brand:'removed-brand'},
    {id:'vector',name:'Vector',url:'https://vector.example/page'},
    {id:'small',name:'Small',url:'https://small.example/page'},
    {id:'unsafe',name:'Embedded raster',url:'https://unsafe.example/page'},
  ]};
  async function load(mode) {
    await call('Page.navigate',{url:mode==='file'?pathToFileURL(path.join(output,'index.html')).href:'chrome://newtab/'});
    await waitFor('document.querySelector(".settings-btn:not(:disabled)")');
    if(mode==='file')await evaluate(`localStorage.setItem('tablo.board.v1',${JSON.stringify(JSON.stringify(board))});window.dispatchEvent(new StorageEvent('storage',{key:'tablo.board.v1',storageArea:localStorage}))`);
    else await evaluate(`chrome.storage.local.set({'tablo.board.v1':${JSON.stringify(board)}})`);
    await waitFor('document.querySelectorAll(".tiles > article").length===4');
  }
  await call('Network.setCacheDisabled',{cacheDisabled:true});
  for(const mode of ['file','extension']) {
    currentMode=mode;fixtures.set('https://small.example/page',['text/html','<head><title>Small</title></head>']);
    offline=false;await load(mode);
    if(mode==='extension'){
      assert.equal(await evaluate('chrome.permissions.contains({origins:["https://*/*","http://*/*"]})'),true);
      await evaluate('window.unexpectedIconPermissionRequest=false;chrome.permissions.request=()=>{window.unexpectedIconPermissionRequest=true;return Promise.resolve(false)}');
    }
    await waitFor('document.querySelector("[data-tile-id=raster] .site-favicon")?.dataset.iconWidth==="192"');
    await waitFor('document.querySelector("[data-tile-id=vector] .site-favicon")?.dataset.iconVector==="true"');
    await waitFor('document.querySelector("[data-tile-id=small] .site-favicon")?.dataset.iconWidth==="16"');
    await waitFor('document.querySelector("[data-tile-id=unsafe] .site-favicon")?.dataset.iconWidth==="192"');
    const state=await evaluate(`[...document.querySelectorAll('.tiles .site-favicon')].map(e=>({id:e.closest('article').dataset.tileId,source:e.dataset.iconSource,width:e.dataset.iconWidth,vector:e.dataset.iconVector,url:e.src,displayWidth:e.getBoundingClientRect().width}))`);
    assert.equal(state.find(i=>i.id==='raster').source,'https://icons.example/assets/real192.png');
    assert.equal(state.find(i=>i.id==='vector').source,'https://vector.example/logo?id=1');
    assert(state.find(i=>i.id==='small').displayWidth<=16.1,'Small favicon must not be enlarged in large tiles');
    assert(state.every(i=>i.url.startsWith('blob:')));
    results.push({mode,icons:state});
    // Actual saved file bytes survive reload with every network request unavailable.
    const iconRequests=()=>requests.filter(url=>['icons.example','vector.example','unsafe.example'].includes(new URL(url).hostname)).length;
    offline=true;const count=iconRequests();await call('Page.reload');
    await waitFor('document.querySelector("[data-tile-id=raster] .site-favicon")?.dataset.iconWidth==="192"');
    assert.equal(await evaluate('document.querySelector("[data-tile-id=raster] .site-favicon").src.startsWith("blob:")'),true);
    assert.equal(iconRequests(),count,'Fresh cached icons need no network');
    const cached=await evaluate(`new Promise(resolve=>{const r=indexedDB.open('tablo.site-icons.v1');r.onsuccess=()=>{const q=r.result.transaction('icons').objectStore('icons').getAll();q.onsuccess=()=>resolve(q.result.map(e=>({address:e.address,hasBlob:e.blob instanceof Blob,width:e.width})))}})`);
    assert.equal(cached.length,4);assert(cached.every(i=>i.hasBlob));
    offline=false;
    await click('[data-edit-id=raster]');await waitFor('document.querySelector("#entry-url")');
    assert.equal(await evaluate('!!document.querySelector(".icon-refresh, .icon-tools")'),false);
    await input('#entry-url','https://replacement.example/page');await click('.move-actions button[type=submit]');
    await waitFor('document.querySelector("[data-tile-id=raster] .site-favicon")?.dataset.iconSource==="https://replacement.example/new.png"');
    assert.equal(await evaluate('document.querySelector("[data-tile-id=raster] .site-favicon").dataset.iconWidth'),'180');
    // Small fallback remains during the daily cooldown, then upgrades automatically.
    fixtures.set('https://small.example/page',['text/html','<head><link rel=icon href="/large.png"></head>']);
    fixtures.set('https://small.example/large.png',['image/png',pngs[192],true]);
    const smallRequests=()=>requests.filter(url=>url.startsWith('https://small.example/')).length;
    const smallCount=smallRequests();await call('Page.reload');
    await waitFor('document.querySelector("[data-tile-id=small] .site-favicon")?.dataset.iconWidth==="16"');
    await delay(150);assert.equal(smallRequests(),smallCount,'No repeated requests for small favicon during cooldown');
    await evaluate(`new Promise(resolve=>{const r=indexedDB.open('tablo.site-icon-retries.v1');r.onsuccess=()=>{const tx=r.result.transaction('origins','readwrite');tx.objectStore('origins').put({origin:'https://small.example',retryAt:Date.now()-1});tx.oncomplete=resolve}})`);
    await call('Page.reload');await waitFor('document.querySelector("[data-tile-id=small] .site-favicon")?.dataset.iconWidth==="192"');
    // Add a fifth link to a folder: it has no visible thumbnail, but must still be cached.
    await evaluate(`(async()=>{const key='tablo.board.v1';const b=${mode==='extension'?"(await chrome.storage.local.get(key))[key]":"JSON.parse(localStorage.getItem(key))"};b.tiles.push({id:'hidden-folder',name:'Hidden folder',children:Array.from({length:4},(_,i)=>({id:'in-'+i,name:'Existing '+i,url:'https://icons.example/page'}))});${mode==='extension'?"await chrome.storage.local.set({[key]:b})":"localStorage.setItem(key,JSON.stringify(b));window.dispatchEvent(new StorageEvent('storage',{key,storageArea:localStorage}))"}})()`);
    await waitFor('document.querySelector("[data-tile-id=hidden-folder]")');
    await click('.shelf button');await input('#entry-name','Automatically cached');await input('#entry-url','https://hidden.example/page');
    assert.equal(await evaluate('!!document.querySelector(".icon-refresh")'),false);
    await click('#entry-folder');await key('End');await key('Enter');await waitFor('!document.querySelector("[data-slot=select-content]")');
    await click('.modal-actions .primary');await waitFor('!document.querySelector(".modal-form")');
    await waitFor(`new Promise(resolve=>{const r=indexedDB.open('tablo.site-icons.v1');r.onsuccess=()=>{const q=r.result.transaction('icons').objectStore('icons').get('https://hidden.example/page');q.onsuccess=()=>resolve(q.result?.width===192)}})`);
    assert.equal(await evaluate('[...document.querySelectorAll(".site-favicon")].some(e=>e.dataset.iconSource?.includes("hidden.example"))'),false);
    if(mode==='extension')assert.equal(await evaluate('window.unexpectedIconPermissionRequest'),false);
    assert(!requests.includes('https://icons.example/favicon.svg'),'Adequate declared icon must not trigger guessed filenames');
    const failedBoard={...board,tiles:[{id:'blocked',name:'Blocked',url:'https://blocked.example/page'},
      {id:'failed',name:'Failed',url:'https://failed.example/page'}]};
    await evaluate(mode==='extension'?`chrome.storage.local.set({'tablo.board.v1':${JSON.stringify(failedBoard)}})`:
      `localStorage.setItem('tablo.board.v1',${JSON.stringify(JSON.stringify(failedBoard))});window.dispatchEvent(new StorageEvent('storage',{key:'tablo.board.v1',storageArea:localStorage}))`);
    await waitFor(`new Promise(resolve=>{const r=indexedDB.open('tablo.site-icon-retries.v1');r.onsuccess=()=>{const q=r.result.transaction('origins').objectStore('origins').getAll();q.onsuccess=()=>resolve(['https://blocked.example','https://failed.example'].every(origin=>q.result.some(e=>e.origin===origin&&e.retryAt>Date.now())))}})`);
    const failedRequests=()=>requests.filter(url=>/^https:\/\/(blocked|failed)\.example\//.test(url));
    for(let i=0;i<100&&failedRequests().length<(mode==='file'?4:6);i++)await delay(50);
    const initialFailed=failedRequests().length;
    // file:// may also try one ordinary /favicon.ico; extension uses native Chrome cache only.
    assert.equal(initialFailed,mode==='file'?4:6);
    assert.equal(failedRequests().filter(url=>url==='https://blocked.example/page').length,mode==='file'?1:2);
    await call('Page.reload');await waitFor('document.querySelector("[data-tile-id=blocked]")');await delay(250);
    assert.equal(failedRequests().length,initialFailed,'Reload must not repeat blocked or failed origin requests');
    results.push({mode,negativeCache:true,requests:failedRequests().slice(mode==='file'?0:4)});
  }
  // Simulate an existing installation whose manifest permissions were not applied yet.
  const noAccess=await call('Page.addScriptToEvaluateOnNewDocument',{source:`chrome.permissions.contains=()=>Promise.resolve(false)`});
  await call('Page.reload');await waitFor('document.querySelector(".board-error")');
  const deniedBoard={...board,tiles:[{id:'denied',name:'Denied',url:'https://denied.example/page'}]};
  await evaluate(`chrome.storage.local.set({'tablo.board.v1':${JSON.stringify(deniedBoard)}})`);
  await waitFor('document.querySelector("[data-tile-id=denied]")');await delay(250);
  assert.equal(requests.filter(url=>url.startsWith('https://denied.example/')).length,0,'No remote request without site access');
  assert.match(await evaluate('document.querySelector(".board-error").textContent'),/chrome:\/\/extensions/);
  await evaluate(`chrome.storage.local.set({'tablo.board.v1':${JSON.stringify({...deniedBoard,language:'en'})}})`);
  await waitFor('document.documentElement.lang==="en"');
  assert.match(await evaluate('document.querySelector(".board-error").textContent'),/Icon lookup is unavailable/);
  await call('Page.removeScriptToEvaluateOnNewDocument',{identifier:noAccess.identifier});
  const manifest=await evaluate('chrome.runtime.getManifest()');
  assert.deepEqual(manifest.host_permissions,['https://*/*','http://*/*']);
  assert(!manifest.optional_host_permissions?.length);
  assert.equal(await evaluate('window.unexpectedIconPermissionRequest'),false);
  assert(requests.includes('https://icons.example/assets/app.webmanifest'));
  assert(requests.includes('https://icons.example/assets/real192.png'));
  const errors=events.filter(e=>e.method==='Runtime.exceptionThrown'||(e.method==='Network.loadingFailed'&&e.params.errorText.includes('ERR_FILE_NOT_FOUND')));assert.equal(errors.length,0,JSON.stringify(errors));
  const report={passed:true,browser:version.Browser,checks:['declared HTML and relative manifest icon paths without CORS headers in extension','real dimensions override misleading sizes metadata','SVG preferred over 512px raster','embedded raster SVG rejected as vector','16px fallback not enlarged in large tiles','quality IndexedDB cache survives offline reload with zero network requests','URL edit uses separate cache entry','missing legacy brand SVG uses SiteIcon','required host access is present on installation; no runtime permission requests or manual button','automatic cache for a newly added fifth link hidden in a folder','small favicon remains during cooldown, then upgrades automatically after expiry','no guessed filename probes when declared icon is sufficient','403 and network failure stop discovery; retry pause survives reload','missing host access sends zero remote requests with localized RU/EN guidance','file preview and installed extension'],results,errors};
  await fs.writeFile(path.join(root,'build/site-icons-verification.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));await send('Browser.close');
} finally {if(ws?.readyState===1)ws.close();proc.kill();}

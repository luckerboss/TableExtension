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
  const board={theme:'dusk',size:'medium',language:'ru',showSearch:true,tiles:[
    {id:'link',name:'Test link',url:'https://navigation.example/main',brand:'github'},
    {id:'folder',name:'Folder',children:[{id:'child',name:'Child link',url:'https://navigation.example/inside',brand:'github'}]}
  ]};
  await call('Page.addScriptToEvaluateOnNewDocument',{source:`
    const RealDate=Date;
    window.Date=class extends RealDate {constructor(...args){super(...(args.length?args:['2030-09-25T13:45:00Z']))}static now(){return RealDate.now()}};
    window.weatherMode='success';
    const nativeFetch=fetch;
    window.fetch=(url,options)=>String(url).includes('open-meteo.com/')?
      (weatherMode==='loading'?new Promise(()=>{}):weatherMode==='error'?Promise.reject(Error('offline')):
        Promise.resolve(Response.json({current:{temperature_2m:4,weather_code:3,is_day:1}}))):nativeFetch(url,options);
  `});
  const navigate=async url=>{
    const start=events.length;
    await call('Page.navigate',{url});
    for(let i=0;i<100&&!events.slice(start).some(e=>e.sessionId===sessionId&&e.method==='Page.loadEventFired');i++)await delay(50);
    await waitFor('document.readyState==="complete" && document.querySelector(".settings-btn:not(:disabled)")');
  };
  const metrics=()=>evaluate(`(()=>{
    const rect=s=>{const r=document.querySelector(s).getBoundingClientRect();return {top:r.top,height:r.height,bottom:r.bottom,width:r.width}};
    return {clock:rect('.clockface'),search:rect('.omni'),grid:rect('.tiles'),
      font:{time:getComputedStyle(document.querySelector('.clockface time')).fontSize,date:getComputedStyle(document.querySelector('.clockface > span')).fontSize,weather:getComputedStyle(document.querySelector('.weather')).fontSize},
      overflow:document.documentElement.scrollWidth>innerWidth};})()`);
  const previous=path.join(root,'preserved/before-navigation-clock-20261129-191231/dist/index.html');
  const original=path.join(root,'preserved/0.2.2-20261129-184220/dist/index.html');
  const generated=path.join(output,'index.html');
  if(process.env.TABLO_SKIP_LAYOUT)results.push(...JSON.parse(await fs.readFile(path.join(root,'build/clock-layout-verification.json'),'utf8')));
  for(const width of process.env.TABLO_SKIP_LAYOUT?[]:[1440,900,680,375,320]) {
    await call('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:false});
    for(const language of ['ru','en']) {
      const comparison={width,language};
      for(const [name,file] of [['before',previous],['after',generated],...(language==='ru'?[['original022',original]]:[])]) {
        await navigate(pathToFileURL(file).href);
        await evaluate(`localStorage.clear();localStorage.setItem('tablo.board.v1',${JSON.stringify(JSON.stringify({...board,language}))});location.reload()`);
        await waitFor('document.querySelectorAll(".tiles > article").length===2 && document.querySelector("a.weather")');
        await evaluate('document.fonts.ready');await delay(200);
        comparison[name]=await metrics();
        if(name==='after') {
          assert.equal(comparison.after.font.date,'16px');assert.equal(comparison.after.font.weather,'16px');
          assert(!comparison.after.overflow);
          // Long labels must not move the search or grid, including narrow layouts.
          await evaluate(`document.querySelector('.clockface > span').textContent=${JSON.stringify(language==='ru'?'Среда, 25 сентября — очень длинная подпись даты':'Wednesday, September 25 — a very long date caption')};document.querySelector('.weather-label').textContent=${JSON.stringify(language==='ru'?'Переменная облачность, температура воздуха недоступна':'Partly cloudy, air temperature temporarily unavailable')}`);
          const long=await metrics();assert.equal(long.clock.height,comparison.after.clock.height);assert.equal(long.search.top,comparison.after.search.top);assert.equal(long.grid.top,comparison.after.grid.top);assert(!long.overflow);
          if(width===375||width===1440) {
            const shot=await call('Page.captureScreenshot',{format:'png'});
            await fs.writeFile(path.join(root,`build/clock-${width}-${language}.png`),Buffer.from(shot.data,'base64'));
          }
        }
      }
      for(const source of ['before',...(language==='ru'?['original022']:[])]) {
        for(const [selector,property] of [['clock','height'],['search','top'],['grid','top']]) {
          const difference=comparison.after[selector][property]-comparison[source][selector][property];
          assert(Math.abs(difference)<0.15,JSON.stringify({width,language,source,selector,property,difference,before:comparison[source],after:comparison.after}));
        }
      }
      results.push(comparison);
    }
  }
  await call('Emulation.clearDeviceMetricsOverride');
  await fs.writeFile(path.join(root,'build/clock-layout-verification.json'),JSON.stringify(results,null,2));
  // Fulfill only destination documents locally: validate browser navigation without a network dependency.
  const destinationRequests=[];
  ws.addEventListener('message',async e=>{
    const m=JSON.parse(e.data);
    if(m.method==='Fetch.requestPaused') {
      destinationRequests.push(m.params.request.url);
      await send('Fetch.fulfillRequest',{requestId:m.params.requestId,responseCode:200,
        responseHeaders:[{name:'Content-Type',value:'text/html; charset=utf-8'}],
        body:Buffer.from('<!doctype html><title>Navigation destination</title><p id="destination">Loaded</p>').toString('base64')},m.sessionId).catch(()=>{});
    }
  });
  await call('Fetch.enable',{patterns:[{urlPattern:'https://*/*',resourceType:'Document'}]});
  await call('Runtime.addBinding',{name:'recordSearch'});
  const preview=pathToFileURL(generated).href;
  const tabChecks=[];
  for(const mode of ['preview','extension']) {
    const start=mode==='preview'?preview:'chrome://newtab/';
    async function openBoard(){
      await navigate(start);
      if(mode==='preview')await evaluate(`localStorage.setItem('tablo.board.v1',${JSON.stringify(JSON.stringify(board))});window.dispatchEvent(new StorageEvent('storage',{key:'tablo.board.v1',storageArea:localStorage}))`);
      else await evaluate(`chrome.storage.local.set({'tablo.board.v1':${JSON.stringify(board)}})`);
      await waitFor('document.querySelectorAll(".tiles > article").length===2');
      await call('Page.bringToFront');
    }
    await openBoard();
    const baseTargets=(await send('Target.getTargets')).targetInfos.filter(t=>t.type==='page').length;
    const anchor=await evaluate(`(()=>{const a=document.querySelector('.tiles a.tileface');return {tag:a.tagName,target:a.getAttribute('target'),href:a.href}})()`);
    assert.equal(anchor.tag,'A');assert.equal(anchor.target,null);
    await click('.tiles a.tileface');await waitFor('location.href==="https://navigation.example/main" && document.querySelector("#destination")');
    assert.equal((await send('Target.getTargets')).targetInfos.filter(t=>t.type==='page').length,baseTargets);
    await openBoard();await click('.tilebox[data-group] .tileface');await waitFor('document.querySelector(".folder-tiles")');
    assert(await evaluate('!document.querySelector("#destination")'));
    await click('.folder-tiles a.tileface');await waitFor('location.href==="https://navigation.example/inside" && document.querySelector("#destination")');
    await openBoard();await input('.omni input','https://navigation.example/typed');await click('.omni button');
    await waitFor('location.href==="https://navigation.example/typed" && document.querySelector("#destination")');
    await openBoard();
    if(mode==='extension')await evaluate(`(()=>{const query=chrome.search.query.bind(chrome.search);chrome.search.query=(options)=>{recordSearch(JSON.stringify(options));return query(options)}})()`);
    await input('.omni input','tablo current tab test');await click('.omni button');
    await waitFor('document.querySelector("#destination")');
    const searchUrl=await evaluate('location.href');
    assert.equal(new URL(searchUrl).searchParams.get('q'),'tablo current tab test');
    if(mode==='preview')assert.equal(new URL(searchUrl).hostname,'www.google.com');
    else {
      const searchCall=events.filter(e=>e.method==='Runtime.bindingCalled'&&e.params.name==='recordSearch').at(-1);
      assert.deepEqual(JSON.parse(searchCall.params.payload),{text:'tablo current tab test',disposition:'CURRENT_TAB'});
    }
    assert.equal((await send('Target.getTargets')).targetInfos.filter(t=>t.type==='page').length,baseTargets);
    tabChecks.push({mode,mainLink:'same tab',folderLink:'same tab',typedUrl:'same tab',searchUrl});
    // Native modifier and middle clicks create a browser tab and leave the board open.
    for(const [button,modifiers] of [['left',2],['middle',0]]) {
      await openBoard();
      const before=new Set((await send('Target.getTargets')).targetInfos.map(t=>t.targetId));
      const startEvents=events.length;
      await evaluate(`document.addEventListener('click',e=>queueMicrotask(()=>recordSearch(JSON.stringify({click:true,button:e.button,ctrl:e.ctrlKey,prevented:e.defaultPrevented,target:e.target.closest('a')?.href,tag:e.target.tagName,css:e.target.className,x:e.clientX,y:e.clientY}))),{once:true});document.addEventListener('auxclick',e=>queueMicrotask(()=>recordSearch(JSON.stringify({auxclick:true,button:e.button,ctrl:e.ctrlKey,prevented:e.defaultPrevented}))),{once:true})`);
      await evaluate('document.querySelector(".tiles a.tileface").scrollIntoView({block:"center"})');await delay(50);
      const r=await evaluate('(()=>{const r=document.querySelector(".tiles a.tileface").getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()');
      const hit=await evaluate(`(()=>{const e=document.elementFromPoint(${r.x},${r.y});return {href:e?.closest('a')?.href,tag:e?.tagName,css:e?.className}})()`);
      await call('Input.dispatchMouseEvent',{type:'mouseMoved',...r});
      if(modifiers)await call('Input.dispatchKeyEvent',{type:'keyDown',key:'Control',code:'ControlLeft',windowsVirtualKeyCode:17,modifiers});
      await call('Input.dispatchMouseEvent',{type:'mousePressed',button,buttons:button==='middle'?4:1,modifiers,clickCount:1,...r});
      await call('Input.dispatchMouseEvent',{type:'mouseReleased',button,buttons:0,modifiers,clickCount:1,...r});
      if(modifiers)await call('Input.dispatchKeyEvent',{type:'keyUp',key:'Control',code:'ControlLeft',windowsVirtualKeyCode:17,modifiers:0});
      let added=[];
      for(let i=0;i<30&&!added.length;i++){await delay(100);added=(await send('Target.getTargets')).targetInfos.filter(t=>!before.has(t.targetId)&&t.type==='page');}
      assert.equal(added.length,1,JSON.stringify({mode,button,modifiers,r,hit,url:await evaluate('location.href'),targets:(await send('Target.getTargets')).targetInfos,relevantEvents:events.slice(startEvents).filter(e=>['Runtime.bindingCalled','Page.windowOpen'].includes(e.method))}));assert(await evaluate('!!document.querySelector(".tiles")'));
      await send('Target.closeTarget',{targetId:added[0].targetId});
    }
    await openBoard();
    await evaluate('window.contextPrevented=null;document.addEventListener("contextmenu",e=>queueMicrotask(()=>window.contextPrevented=e.defaultPrevented),{once:true})');
    await evaluate('document.querySelector(".tiles a.tileface").scrollIntoView({block:"center"})');await delay(50);
    const r=await evaluate('(()=>{const r=document.querySelector(".tiles a.tileface").getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()');
    await call('Input.dispatchMouseEvent',{type:'mousePressed',button:'right',clickCount:1,...r});
    await call('Input.dispatchMouseEvent',{type:'mouseReleased',button:'right',clickCount:1,...r});await delay(50);
    assert.equal(await evaluate('window.contextPrevented'),false);await key('Escape');
  }
  const errors=events.filter(e=>e.method==='Runtime.exceptionThrown'||(e.method==='Network.loadingFailed'&&e.params.errorText.includes('ERR_FILE_NOT_FOUND')));
  assert.equal(errors.length,0,JSON.stringify(errors));
  const report={passed:true,browser:version.Browser,layout:results,navigation:tabChecks,nativeClicks:'Ctrl+click, middle click and non-cancelled context menu checked in both modes',destinationRequests,errors};
  await fs.writeFile(path.join(root,'build/navigation-clock-verification.json'),JSON.stringify(report,null,2));
  console.log(JSON.stringify({passed:true,layoutComparisons:results.length,navigation:tabChecks,errors},null,2));
  await send('Browser.close');
} finally { if(ws?.readyState===1)ws.close(); proc.kill(); }

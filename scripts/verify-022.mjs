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
    console.log('Browser timeout diagnostics:', await evaluate('({url:location.href,title:document.title,body:document.body?.innerText.slice(0,1600)})'));
    console.log('Runtime errors:', JSON.stringify(events.filter(e=>e.method==='Runtime.exceptionThrown')));
    throw new Error('Timed out: '+expression);
  };
  const board = {theme:'tide',size:'large',showSearch:false,weatherCity:'Москва',tiles:[
    {id:'custom',name:'Сохранённая ссылка',url:'https://example.com/',brand:'github'},
    {id:'folder',name:'Моя папка',children:[{id:'child',name:'Внутри',url:'https://example.org/',brand:'avito'}]}
  ]};
  await call('Page.addScriptToEvaluateOnNewDocument',{source:`
    window.weatherMode = 'success'; window.weatherRequests = [];
    const nativeFetch = window.fetch;
    window.fetch = async (url, options) => {
      const text = String(url);
      if (!text.includes('open-meteo.com/')) return nativeFetch(url, options);
      window.weatherRequests.push(text);
      if (weatherMode === 'loading') return new Promise(()=>{});
      if (weatherMode === 'error') throw new Error('offline');
      if (text.includes('geocoding-api')) return Response.json(weatherMode === 'missing' ? {} : {results:[{name:'Казань',latitude:55.8,longitude:49.1}]});
      return Response.json(weatherMode === 'invalid' ? {current:{temperature_2m:null}} : {current:{temperature_2m:-3.6,weather_code:75,is_day:1}});
    };
  `});
  async function navigate(url) {
    await call('Page.navigate',{url}); await waitFor('!!document.querySelector(".settings-btn:not(:disabled)")');
  }
  const snapshot = () => evaluate(`({title:document.title,weather:document.querySelector('.weather')?.textContent,
    tiles:document.querySelectorAll('.tiles > article').length,
    primary:getComputedStyle(document.documentElement).getPropertyValue('--primary').trim(),
    iconSize:getComputedStyle(document.querySelector('.mark')).width,
    localFailures:performance.getEntriesByType('resource').filter(r=>r.name.startsWith('file:')&&r.responseStatus>=400).map(r=>r.name)})`);
  const input = async (selector,value) => evaluate(`(()=>{const e=document.querySelector(${JSON.stringify(selector)}); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(value)}); e.dispatchEvent(new Event('input',{bubbles:true}));})()`);
  const saved = path.join(root,'preserved/0.2.2-20261129-184220/dist');
  for(const [name,dir] of [['saved-0.2.2',saved],['rebuilt-0.2.2',output]]) {
    const url=pathToFileURL(path.join(dir,'index.html')).href;
    await navigate(url);
    if(dir===output) {
      await evaluate(`localStorage.clear(); location.reload()`);
      await waitFor('document.querySelector(".settings-btn:not(:disabled)")');
      assert.equal(await evaluate('document.querySelectorAll(".tiles > article").length'),0);
      assert(await evaluate('!!document.querySelector(".shelf button:not(:disabled)") && !!document.querySelector(".clockface") && !!document.querySelector(".omni")'));
      assert.equal(await evaluate('localStorage.getItem("tablo.board.v1")'),null);
      const empty={...board,tiles:[]};
      await evaluate(`localStorage.setItem('tablo.board.v1',${JSON.stringify(JSON.stringify(empty))});location.reload()`);
      await waitFor('document.querySelector(".settings-btn:not(:disabled)")');
      assert.equal(await evaluate('document.querySelectorAll(".tiles > article").length'),0);
      assert.equal(await evaluate('!!document.querySelector(".omni")'),false);
      assert.equal(await evaluate('document.querySelector(".tiles").dataset.density'),'large');
      assert.deepEqual(await evaluate('JSON.parse(localStorage.getItem("tablo.board.v1"))'),empty);
      results.push({name:'file preview initial states',checks:'clean storage has zero tiles and normal blocks; explicitly saved empty board retains theme, size and hidden search'});
    }
    await evaluate(`localStorage.clear(); localStorage.setItem('tablo.board.v1',${JSON.stringify(JSON.stringify(board))}); location.reload()`);
    await waitFor('document.querySelectorAll(".tiles > article").length === 2');
    assert.deepEqual(await evaluate('JSON.parse(localStorage.getItem("tablo.board.v1"))'),board);
    assert.equal(await evaluate('document.querySelector(".tiles").dataset.density'),'large');
    assert(await evaluate('document.querySelector(".wallpaper").src.endsWith("/tide.webp")'));
    assert(await evaluate('!!document.querySelector(".glyph, .site-mark")'));
    await waitFor('document.querySelector("a.weather")');
    const state=await snapshot(); assert.equal(state.weather,'🌨️-4 °C'); assert.equal(state.primary,'#FF2400');
    assert.equal(await evaluate('!!document.querySelector(".omni")'),false);
    if(dir===output) {
      await evaluate('document.querySelector(".tilebox[data-group] .grip").click()');
      await waitFor('document.querySelector("#entry-name")');
      await input('#entry-name','Переименована');
      await evaluate('document.querySelector(".modal-form").requestSubmit()');
      await waitFor('!document.querySelector(".editor-fields")');
      await evaluate('document.querySelector(".tilebox[data-group] .tileface").click()');
      await waitFor('document.querySelector(".folder-tiles")');
    } else {
    await evaluate('document.querySelector(".tilebox[data-group] .tileface").click()');
    await waitFor('document.querySelector(".folder-title")');
    await input('.folder-title','Переименована');
    await waitFor(`JSON.parse(localStorage.getItem('tablo.board.v1')).tiles[1].name === 'Переименована'`);
    }
    assert.equal(await evaluate('JSON.parse(localStorage.getItem("tablo.board.v1")).tiles[1].children[0].id'),'child');
    await evaluate('document.querySelector("[data-slot=dialog-close]").click()'); await delay(250);
    await evaluate('document.querySelector(".settings-btn").click()');
    await waitFor('document.querySelector("#weather-city")');
    assert.deepEqual(await evaluate(`(()=>{const s=getComputedStyle(document.querySelector('.modal-icon'));return [s.color,s.backgroundColor]})()`),['rgb(255, 36, 0)','rgb(239, 239, 236)']);
    await input('#weather-city','Казань');
    await evaluate('document.querySelector(".modal-form").requestSubmit()');
    await waitFor(`JSON.parse(localStorage.getItem('tablo.board.v1')).weatherCity === 'Казань'`);
    await waitFor(`document.querySelector('a.weather')?.title.includes('Казань')`);
    for(const mode of ['loading','missing','error','invalid']) {
      await evaluate(`weatherMode=${JSON.stringify(mode)}; localStorage.removeItem('tablo.weather.v1');`);
      // Remount with a new city to exercise the same states in each artifact.
      await evaluate(`(()=>{let b=JSON.parse(localStorage.getItem('tablo.board.v1')); b.weatherCity=${JSON.stringify('Test-'+mode)}; localStorage.setItem('tablo.board.v1',JSON.stringify(b)); window.dispatchEvent(new StorageEvent('storage',{key:'tablo.board.v1',storageArea:localStorage}));})()`);
      const expected= mode==='loading'?'Загружаем погоду…':mode==='missing'?'Город не найден':'Погода недоступна';
      await waitFor(`document.querySelector('.weather')?.textContent === ${JSON.stringify(expected)}`);
    }
    await call('Emulation.setDeviceMetricsOverride',{width:375,height:812,deviceScaleFactor:1,mobile:false});
    assert(await evaluate('document.documentElement.scrollWidth <= innerWidth'));
    await call('Emulation.clearDeviceMetricsOverride');
    const shot=await call('Page.captureScreenshot',{format:'png'});
    await fs.writeFile(path.join(root,'build',name+'.png'),Buffer.from(shot.data,'base64'));
    results.push({name,state,checks:'file://, saved board, rename, city settings, loading/missing/offline/invalid weather, narrow viewport'});
  }
  // Load the actual generated extension in the isolated Chromium profile.
  await navigate('chrome://newtab/');
  const extensionState=await evaluate('({url:location.href, title:document.title, chromeId:chrome.runtime?.id, tiles:document.querySelectorAll(".tiles > article").length})');
  assert(extensionState.chromeId, 'Unpacked extension is active');
  assert.equal(extensionState.tiles,0,'Clean extension starts without example tiles');
  const empty={...board,tiles:[]};
  await evaluate(`chrome.storage.local.set({'tablo.board.v1':${JSON.stringify(empty)}})`);
  await waitFor('!document.querySelector(".omni")');
  await call('Page.reload'); await waitFor('document.querySelector(".settings-btn:not(:disabled)")');
  assert.equal(await evaluate('document.querySelectorAll(".tiles > article").length'),0);
  assert.deepEqual(await evaluate('(async()=> (await chrome.storage.local.get("tablo.board.v1"))["tablo.board.v1"])()'),empty);
  await evaluate(`chrome.storage.local.set({'tablo.board.v1':${JSON.stringify(board)}})`);
  await waitFor('document.querySelectorAll(".tiles > article").length === 2');
  await call('Page.reload'); await waitFor('document.querySelectorAll(".tiles > article").length === 2');
  assert.deepEqual(await evaluate('(async()=> (await chrome.storage.local.get("tablo.board.v1"))["tablo.board.v1"])()'),board);
  assert.equal(await evaluate('!!document.querySelector(".omni")'),false);
  const errors=events.filter(e=>e.method==='Runtime.exceptionThrown'||(e.method==='Network.loadingFailed'&&e.params.errorText.includes('ERR_FILE_NOT_FOUND')));
  assert.equal(errors.length,0,JSON.stringify(errors));
  results.push({name:'unpacked extension',...extensionState,reloadedTiles:await evaluate('document.querySelectorAll(".tiles > article").length'),checks:'actual chrome://newtab override, chrome.storage.local save and reload',errors});
  await fs.writeFile(path.join(root,'build/verification.json'),JSON.stringify({browser:version.Browser,results},null,2));
  console.log(JSON.stringify({browser:version.Browser,results},null,2));
  await send('Browser.close');
} finally { if(ws?.readyState===1)ws.close(); proc.kill(); }

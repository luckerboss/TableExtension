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
  const legacy={theme:'tide',size:'medium',showSearch:true,tiles:[
    {id:'link',name:'Мой GitHub',url:'https://github.com',brand:'github'},
    {id:'folder',name:'Работа пользователя',children:[{id:'child',name:'Мой Avito',url:'https://avito.ru',brand:'avito'}]}
  ]};
  await call('Page.addScriptToEvaluateOnNewDocument',{source:`
    window.weatherMode='success';
    const nativeFetch=fetch;
    window.fetch=async (url,options)=>{
      if(!String(url).includes('open-meteo.com/'))return nativeFetch(url,options);
      if(weatherMode==='loading')return new Promise(()=>{});
      if(weatherMode==='offline')throw Error('offline');
      if(String(url).includes('geocoding-api'))return Response.json(weatherMode==='missing'?{}:{results:[{name:'Test city',latitude:1,longitude:1}]});
      return Response.json({current:{temperature_2m:4.2,weather_code:3,is_day:1}});
    };
  `});
  await call('Page.navigate',{url:pathToFileURL(path.join(output,'index.html')).href});
  await waitFor('document.querySelector(".settings-btn:not(:disabled)")');
  assert.equal(await evaluate('document.documentElement.lang'),'ru');
  await evaluate(`localStorage.setItem('tablo.board.v1',${JSON.stringify(JSON.stringify(legacy))});location.reload()`);
  await waitFor('document.querySelectorAll(".tiles > article").length===2');
  assert.equal(await evaluate('document.documentElement.lang'),'ru');
  await evaluate('window.noReloadMarker=12345');
  async function inspectSelect(id, expected) {
    await click('#'+id);
    await waitFor('document.querySelector("[data-slot=select-content][data-state=open]")');
    await delay(180);
    const state=await evaluate(`(()=>{
      const c=document.querySelector('[data-slot=select-content]');
      const t=document.querySelector('#${id}');
      const e=c.querySelector('[data-state=checked]');
      const r=e.getBoundingClientRect(), cr=c.getBoundingClientRect(),tr=t.getBoundingClientRect();
      return {selected:e.textContent,aria:e.getAttribute('aria-selected'),
        background:getComputedStyle(e).backgroundColor,
        indicator:getComputedStyle(e.querySelector('[data-slot=select-item-indicator]')).display,
        visible:r.top>=cr.top&&r.bottom<=cr.bottom,
        aligned:Math.abs(cr.left-tr.left)<6&&Math.abs(cr.width-tr.width)<2,
        label:t.labels?.[0]?.textContent,
        options:[...c.querySelectorAll('[role=option]')].map(e=>e.textContent)};
    })()`);
    assert.equal(state.selected,expected); assert.equal(state.aria,'true');
    if (id === 'language') assert.deepEqual(state.options,['Русский','English','Español']);
    assert(state.visible); assert(state.aligned); assert(state.label);
    assert.equal(state.indicator,'none');
    assert(['rgb(247, 247, 246)','rgb(236, 236, 234)'].includes(state.background),JSON.stringify(state));
    results.push({select:id,...state});
    await key('Escape');
    assert.equal(await evaluate('document.activeElement.id'),id);
  }
  const choose = async (id, position) => {
    await evaluate(`document.querySelector('#${id}').focus()`);
    await key('ArrowDown');
    await waitFor('document.querySelector("[data-slot=select-content][data-state=open]")');
    if (position === 'en') { await key('Home'); await key('ArrowDown'); }
    else await key(position);
    await key('Enter');
    await waitFor('!document.querySelector("[data-slot=select-content]")');
  };
  await settings();
  await inspectSelect('density','Обычные'); await inspectSelect('language','Русский');
  await choose('density','Home'); await inspectSelect('density','Компактные');
  await choose('density','End'); await inspectSelect('density','Большие');
  await choose('density','Home'); await choose('density','ArrowDown');
  await choose('language','en');
  assert.equal(await evaluate('document.documentElement.lang'),'ru','Draft must not change UI');
  await choose('density','Home');
  await click('.wallpaper-picker button:last-child');
  await click('.search-visibility input');
  assert.deepEqual(await evaluate(`({wallpapers:document.querySelectorAll('.wallpaper-picker .swatch svg').length,checked:document.querySelector('.wallpaper-picker [aria-pressed=true]').textContent,search:document.querySelector('.search-visibility input').checked})`),{wallpapers:1,checked:'Янтарь',search:false});
  await click('.modal-actions .secondary'); await delay(200);
  assert.deepEqual(await evaluate('JSON.parse(localStorage.getItem("tablo.board.v1"))'),legacy);
  await settings();
  assert.equal(await evaluate('document.querySelector("#language").textContent'),'Русский');
  assert.equal(await evaluate('document.querySelector("#density").textContent'),'Обычные');
  assert.equal(await evaluate('document.querySelector(".search-visibility input").checked'),true);
  assert.equal(await evaluate('document.querySelector(".wallpaper-picker [aria-pressed=true]").textContent'),'Прилив');
  // A failed storage write must leave the saved language and active UI untouched.
  await choose('language','en');
  await evaluate(`window.restoreSet=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){if(k==='tablo.board.v1')throw Error('test failure');return restoreSet.call(this,k,v)}`);
  await click('.modal-actions .primary');
  await waitFor('document.querySelector(".board-error")');
  assert.equal(await evaluate('document.documentElement.lang'),'ru');
  assert.equal(await evaluate('document.querySelector(".board-error").textContent'),'Не удалось сохранить изменения.');
  assert.deepEqual(await evaluate('JSON.parse(localStorage.getItem("tablo.board.v1"))'),legacy);
  await evaluate('Storage.prototype.setItem=restoreSet'); await close();
  // Successful save switches the entire interface without a page navigation.
  await settings(); await choose('language','en'); await click('.modal-actions .primary');
  await waitFor('document.documentElement.lang==="en"'); await delay(200);
  assert.equal(await evaluate('window.noReloadMarker'),12345);
  assert.equal(await evaluate('document.title'),'New tab');
  assert.equal(await evaluate('document.querySelector(".settings-btn").textContent'),'Settings');
  assert.equal(await evaluate('document.querySelector(".omni input").placeholder'),'Enter a search or website address');
  assert.equal(await evaluate('document.querySelector(".clockface > span").textContent'),await evaluate('new Date().toLocaleDateString("en-US",{weekday:"long",day:"numeric",month:"long"})'));
  assert.match(await evaluate('document.querySelector(".clockface time").textContent'),/AM|PM/);
  await waitFor('document.querySelector("a.weather")');
  assert.match(await evaluate('document.querySelector("a.weather").title'),/Overcast/);
  assert.deepEqual(await evaluate('JSON.parse(localStorage.getItem("tablo.board.v1")).tiles'),legacy.tiles);
  await settings();
  assert.equal(await evaluate('document.querySelector("[data-slot=dialog-close]").textContent'),'Close');
  await inspectSelect('density','Medium'); await inspectSelect('language','English');
  assert.deepEqual(await evaluate('[...document.querySelectorAll(".wallpaper-picker button")].map(e=>e.textContent)'),['Dusk','Tide','Ember']);
  await choose('language','Home'); await key('Escape'); await delay(200);
  assert.equal(await evaluate('document.documentElement.lang'),'en','Escape cancels draft');
  await settings(); assert.equal(await evaluate('document.querySelector("#language").textContent'),'English'); await close();
  // Add and move selectors share checked-row appearance and preserve user folder names.
  await click('.shelf button'); await waitFor('document.querySelector("#entry-folder")');
  await click('.modal-actions .primary');
  assert.equal(await evaluate('document.querySelector("#entry-name").validationMessage'),'Please fill out this field.');
  await inspectSelect('entry-folder','Quick links');
  await choose('entry-folder','End'); await inspectSelect('entry-folder','Работа пользователя');
  await input('#entry-name','Новая пользовательская ссылка'); await input('#entry-url','bad address');
  await click('.modal-actions .primary');
  assert.equal(await evaluate('document.querySelector("#url-error").textContent'),'Enter a website address, for example example.com.');
  await close(); await click('.tilebox .grip'); await waitFor('document.querySelector("#move-to")');
  await inspectSelect('move-to','Quick links');
  await choose('move-to','End'); await inspectSelect('move-to','Работа пользователя');
  await click('.delete-action');
  assert.equal(await evaluate('document.querySelector("#delete-question").textContent'),'Remove this link from Tabs?');
  await close();
  await click('.tilebox[data-group] .grip'); await click('.delete-action');
  assert.match(await evaluate('document.querySelector("#delete-question").textContent'),/Its links will stay/); await close();
  await call('Page.reload'); await waitFor('document.documentElement.lang==="en" && document.querySelector(".settings-btn:not(:disabled)")');
  await settings(); await inspectSelect('language','English'); await close();
  // Weather strings update from their state keys, including an already-visible error.
  for(const [mode,expected] of [['loading','Loading weather…'],['missing','City not found'],['offline','Weather unavailable']]) {
    await evaluate(`(()=>{weatherMode=${JSON.stringify(mode)};localStorage.removeItem('tablo.weather.v1');let b=JSON.parse(localStorage.getItem('tablo.board.v1'));b.weatherCity=${JSON.stringify('city-'+mode)};localStorage.setItem('tablo.board.v1',JSON.stringify(b));window.dispatchEvent(new StorageEvent('storage',{key:'tablo.board.v1',storageArea:localStorage}));})()`);
    await waitFor(`document.querySelector('.weather')?.textContent===${JSON.stringify(expected)}`);
  }
  await settings(); await choose('language','Home'); await click('.modal-actions .primary');
  await waitFor('document.documentElement.lang==="ru"'); await delay(200);
  assert.equal(await evaluate('document.title'),'Новая вкладка');
  assert.equal(await evaluate('document.querySelector(".weather").textContent'),'Погода недоступна');
  assert.equal(await evaluate('document.querySelector(".clockface > span").textContent'),await evaluate('new Date().toLocaleDateString("ru-RU",{weekday:"long",day:"numeric",month:"long"})'));
  assert.deepEqual(await evaluate('JSON.parse(localStorage.getItem("tablo.board.v1")).tiles'),legacy.tiles);
  // Check the language list and both independent check controls in a narrow window.
  await call('Emulation.setDeviceMetricsOverride',{width:375,height:812,deviceScaleFactor:1,mobile:false});
  await settings(); await inspectSelect('language','Русский');
  assert.equal(await evaluate('document.querySelectorAll(".wallpaper-picker .swatch svg").length'),1);
  assert.equal(await evaluate('document.querySelector(".search-visibility input").checked'),true);
  const shot=await call('Page.captureScreenshot',{format:'png'});
  await fs.writeFile(path.join(root,'build/i18n-settings.png'),Buffer.from(shot.data,'base64')); await close();
  await click('.shelf button'); await click('.modal-actions .primary');
  assert.equal(await evaluate('document.querySelector("#entry-name").validationMessage'),'Заполните это поле.'); await close();
  // Spanish is the third option and keeps the existing board intact.
  await evaluate('window.noReloadMarker=67890');
  await settings(); await choose('language','End');
  assert.equal(await evaluate('document.querySelector("#language").textContent'),'Español');
  assert.equal(await evaluate('document.documentElement.lang'),'ru','Spanish draft must not change UI');
  await click('.modal-actions .secondary'); await delay(200);
  assert.equal(await evaluate('document.documentElement.lang'),'ru');
  await settings(); await choose('language','End'); await click('.modal-actions .primary');
  await waitFor('document.documentElement.lang==="es"'); await delay(200);
  assert.equal(await evaluate('window.noReloadMarker'),67890);
  assert.equal(await evaluate('document.title'),'Nueva pestaña');
  assert.equal(await evaluate('document.querySelector(".settings-btn").textContent'),'Configuración');
  assert.equal(await evaluate('document.querySelector(".omni input").placeholder'),'Introduce una búsqueda o una dirección web');
  assert.equal(await evaluate('document.querySelector(".weather").textContent'),'El tiempo no está disponible');
  assert.equal(await evaluate('document.querySelector(".clockface > span").textContent'),await evaluate('new Date().toLocaleDateString("es-ES",{weekday:"long",day:"numeric",month:"long"})'));
  assert.deepEqual(await evaluate('JSON.parse(localStorage.getItem("tablo.board.v1")).tiles'),legacy.tiles);
  assert.equal(await evaluate('JSON.parse(localStorage.getItem("tablo.board.v1")).language'),'es');
  await settings(); await inspectSelect('language','Español'); await inspectSelect('density','Medianas');
  assert.equal(await evaluate('document.querySelector("[data-slot=dialog-title]").textContent'),'Configuración de Tabs');
  assert.equal(await evaluate('document.querySelector("[data-slot=dialog-close]").textContent'),'Cerrar');
  assert.deepEqual(await evaluate('[...document.querySelectorAll(".wallpaper-picker button")].map(e=>e.textContent)'),['Crepúsculo','Marea','Ámbar']);
  const spanishShot=await call('Page.captureScreenshot',{format:'png'});
  await fs.writeFile(path.join(root,'build/i18n-settings-es.png'),Buffer.from(spanishShot.data,'base64')); await close();
  await click('.shelf button'); await click('.modal-actions .primary');
  assert.equal(await evaluate('document.querySelector("#entry-name").validationMessage'),'Completa este campo.');
  await input('#entry-name','Mi enlace'); await input('#entry-url','bad address'); await click('.modal-actions .primary');
  assert.equal(await evaluate('document.querySelector("#url-error").textContent'),'Introduce la dirección de un sitio web, por ejemplo, example.com.');
  await close(); await click('.tilebox .grip'); await click('.delete-action');
  assert.equal(await evaluate('document.querySelector("#delete-question").textContent'),'¿Eliminar este enlace de Tabs?'); await close();
  await call('Page.reload'); await waitFor('document.documentElement.lang==="es"&&document.querySelector(".settings-btn:not(:disabled)")');
  await settings(); await inspectSelect('language','Español'); await close();
  // Actual extension persistence uses the same Board key and survives new-tab reloads.
  await call('Page.navigate',{url:'chrome://newtab/'}); await waitFor('document.querySelector(".settings-btn:not(:disabled)")');
  for (const [position,language] of [['End','es'],['en','en'],['Home','ru']]) {
    await settings(); await choose('language',position); await click('.modal-actions .primary');
    await waitFor(`document.documentElement.lang===${JSON.stringify(language)}`);
    assert.equal(await evaluate('(async()=> (await chrome.storage.local.get("tablo.board.v1"))["tablo.board.v1"].language)()'),language);
    await call('Page.reload'); await waitFor(`document.documentElement.lang===${JSON.stringify(language)}&&document.querySelector(".settings-btn:not(:disabled)")`);
  }
  const errors=events.filter(e=>e.method==='Runtime.exceptionThrown'||(e.method==='Network.loadingFailed'&&e.params.errorText.includes('ERR_FILE_NOT_FOUND')));
  assert.equal(errors.length,0,JSON.stringify(errors));
  const report={browser:version.Browser,passed:true,checks:['legacy/new default RU','RU → EN → RU → ES','language order: Русский, English, Español','Cancel and Escape discard drafts','failed save retains language','RU/EN/ES persist in extension storage; Spanish persists in file preview','all four selects: keyboard, checked row, popup position, labels and restored focus','separate wallpaper checkmark and search checkbox','localized errors, delete confirmations, Dialog close, date/time and weather','user names unchanged','narrow settings in Spanish'],selects:results,errors};
  await fs.writeFile(path.join(root,'build/i18n-verification.json'),JSON.stringify(report,null,2));
  console.log(JSON.stringify(report,null,2));
  await send('Browser.close');
} finally { if(ws?.readyState===1)ws.close(); proc.kill(); }

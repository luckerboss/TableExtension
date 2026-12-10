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
  const fixture={theme:'ember',size:'medium',showSearch:false,language:'ru',tiles:[
    {id:'a',name:'Первый',url:'https://github.com/',brand:'github'},
    {id:'f',name:'Работа',children:[
      {id:'c',name:'Внутри',url:'https://avito.ru/',brand:'avito'},
      {id:'d',name:'Второй внутри',url:'https://example.org/'}]},
    {id:'b',name:'Последний',url:'https://example.com/'},
    {id:'g',name:'Другая папка',children:[]}
  ]};
  await call('Page.addScriptToEvaluateOnNewDocument',{source:`
    const nativeFetch=fetch; window.dragStarts=0;window.boardWrites=0;
    document.addEventListener('dragstart',()=>window.dragStarts++);
    const nativeSet=Storage.prototype.setItem;
    Storage.prototype.setItem=function(k,v){if(k==='tablo.board.v1')boardWrites++;return nativeSet.call(this,k,v)};
    window.fetch=(url,options)=>String(url).includes('open-meteo.com/')
      ?Promise.resolve(Response.json({current:{temperature_2m:5,weather_code:0,is_day:1}})):nativeFetch(url,options);
  `});
  ws.addEventListener('message',async e=>{
    const m=JSON.parse(e.data);
    if(m.method==='Fetch.requestPaused') {
      await send('Fetch.fulfillRequest',{requestId:m.params.requestId,responseCode:200,
        responseHeaders:[{name:'Content-Type',value:'image/svg+xml'}],
        body:Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><rect width="32" height="32" fill="red"/></svg>').toString('base64')},m.sessionId).catch(()=>{});
    }
  });
  await call('Fetch.enable',{patterns:[{urlPattern:'https://*/*'}]});
  const url=pathToFileURL(path.join(output,'index.html')).href;
  await call('Page.navigate',{url}); await waitFor('document.querySelector(".settings-btn:not(:disabled)")');
  async function reset(language='ru') {
    await evaluate(`localStorage.setItem('tablo.board.v1',${JSON.stringify(JSON.stringify(fixture))});location.reload()`);
    await waitFor('document.querySelectorAll(".tiles > article").length===4');
    if(language==='en') {
      await evaluate(`(()=>{const b=JSON.parse(localStorage.getItem('tablo.board.v1'));b.language='en';localStorage.setItem('tablo.board.v1',JSON.stringify(b));window.dispatchEvent(new StorageEvent('storage',{key:'tablo.board.v1',storageArea:localStorage}));})()`);
      await waitFor('document.documentElement.lang==="en"');
    }
    await evaluate('window.boardWrites=0');
  }
  const read=()=>evaluate('JSON.parse(localStorage.getItem("tablo.board.v1"))');
  const edit=async id=>{await click(`[data-edit-id="${id}"]`);await waitFor('document.querySelector(".editor-fields")');};
  const save=async()=>{await click('.move-actions button[type=submit]');await delay(200);};
  const cancel=async()=>{await click('.move-actions .modal-actions .secondary');await delay(200);};
  const choose=async position=>{
    await call('Page.bringToFront');
    await evaluate('document.querySelector("#move-to").focus()');
    await key('ArrowDown');
    await waitFor('document.querySelector("[data-slot=select-content][data-state=open]")');
    await delay(100);await key(position);await key('Enter');
    await waitFor('!document.querySelector("[data-slot=select-content]")');
  };
  await reset();
  // Icon, pointer hover, keyboard focus and click isolation.
  await call('Input.dispatchMouseEvent',{type:'mouseMoved',x:0,y:0});await evaluate('document.activeElement.blur()');await delay(200);
  assert.equal(await evaluate('getComputedStyle(document.querySelector("[data-edit-id=a]")).opacity'),'0');
  await evaluate('document.querySelector("[data-edit-id=a]").focus()');await delay(200);
  assert.equal(await evaluate('getComputedStyle(document.querySelector("[data-edit-id=a]")).opacity'),'1');
  assert.equal(await evaluate('document.querySelector("[data-edit-id=a]").getAttribute("aria-label")'),'Редактировать вкладку: Первый');
  assert.match(await evaluate('document.querySelector("[data-edit-id=a] img").src'),/^data:image\/svg\+xml/);
  const targetsBefore=(await send('Target.getTargets')).targetInfos.length;
  await edit('a');assert.equal((await send('Target.getTargets')).targetInfos.length,targetsBefore);
  assert.equal(await evaluate('location.href'),url);assert.equal(await evaluate('window.dragStarts'),0);
  assert.equal(await evaluate('document.querySelector("[data-slot=dialog-title]").textContent'),'Редактирование вкладки');
  assert.equal(await evaluate('document.querySelector("#entry-name").value'),'Первый');
  assert.equal(await evaluate('document.querySelector("#entry-url").value'),'https://github.com/');
  assert.equal(await evaluate('document.querySelector("#move-to").textContent'),'Быстрые ссылки');
  await input('#entry-name','Несохранённый');await input('#entry-url','https://discard.example/');await cancel();
  assert.deepEqual(await read(),fixture);
  await edit('a');await input('#entry-name','Escape draft');await key('Escape');await delay(200);assert.deepEqual(await read(),fixture);
  await edit('a');await input('#entry-name','Close draft');await close();assert.deepEqual(await read(),fixture);
  await edit('a');await input('#entry-url','javascript:alert(1)');await save();
  assert.equal(await evaluate('document.querySelector("#url-error").textContent'),'Введите адрес сайта, например example.com.');
  assert.equal(await evaluate('window.boardWrites'),0);
  await input('#entry-name','Новый сайт');await input('#entry-url','new.example');await save();
  await waitFor('!document.querySelector(".editor-fields")');
  let current=await read();assert.deepEqual(current.tiles.map(t=>t.id),['a','f','b','g']);
  assert.equal(current.tiles[0].url,'https://new.example/');assert.equal(current.tiles[0].name,'Новый сайт');assert(!('brand' in current.tiles[0]));
  assert.equal(await evaluate('window.boardWrites'),1);
  await waitFor('document.querySelector("[data-tile-id=a] .site-favicon")?.dataset.iconSource.includes("new.example")');
  assert.equal(await evaluate('!!document.querySelector("[data-tile-id=a] .glyph")'),false);
  // Move into a folder and out again, returning to the originating folder.
  await edit('a');await choose('ArrowDown');await save();
  await waitFor('document.querySelectorAll(".tiles > article").length===3');
  current=await read();assert.equal(current.tiles[0].children.at(-1).id,'a');
  await click('[data-tile-id=f] .tileface');await waitFor('document.querySelector(".folder-tiles")');
  await edit('c');assert.equal(await evaluate('document.querySelector("#move-to").textContent'),'Работа');
  await input('#entry-name','Folder cancel draft');await key('Escape');await delay(200);
  assert(await evaluate('!!document.querySelector(".folder-tiles [data-edit-id=c]")'));
  assert.equal((await read()).tiles[0].children[0].name,'Внутри');
  await edit('c');await input('#entry-name','Cancel child');await cancel();
  assert(await evaluate('!!document.querySelector(".folder-tiles [data-edit-id=c]")'));
  await edit('c');await input('#entry-name','Close child');await close();
  assert(await evaluate('!!document.querySelector(".folder-tiles [data-edit-id=c]")'));
  await edit('c');await choose('Home');await save();
  await waitFor('document.querySelector(".folder-tiles") && !document.querySelector(".editor-fields")');
  current=await read();assert.equal(current.tiles.at(-1).id,'c');assert.equal(current.tiles.at(-1).brand,'avito');
  await close();await edit('c');await choose('ArrowDown');await save();
  current=await read();assert.equal(current.tiles[0].children.at(-1).id,'c');
  // Folder editor only changes its name; deletion returns all latest children.
  await edit('f');assert.equal(await evaluate('document.querySelector("[data-slot=dialog-title]").textContent'),'Редактирование папки');
  assert.equal(await evaluate('!!document.querySelector("#entry-url")'),false);
  const beforeFolder=await read();await input('#entry-name','Новая работа');await save();
  current=await read();assert.equal(current.tiles[0].id,'f');assert.equal(current.tiles[0].name,'Новая работа');assert.deepEqual(current.tiles[0].children,beforeFolder.tiles[0].children);
  await edit('f');await click('.delete-action');await click('#delete-confirmation .secondary');
  assert.equal(await evaluate('!!document.querySelector("#delete-confirmation")'),false);assert.deepEqual(await read(),current);
  await click('.delete-action');await click('#delete-confirmation .primary');await delay(200);
  const afterDelete=await read();assert(!afterDelete.tiles.some(t=>t.id==='f'));
  for(const child of current.tiles[0].children)assert(afterDelete.tiles.some(t=>t.id===child.id));
  // A real second tab changes storage while the draft remains open.
  await reset();
  const {targetId:otherId}=await send('Target.createTarget',{url});
  const {sessionId:otherSession}=await send('Target.attachToTarget',{targetId:otherId,flatten:true});
  const other=async expression=>{const r=await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true},otherSession);assert(!r.exceptionDetails);return r.result.value;};
  for(let i=0;i<100&&!await other('!!document.querySelector(".settings-btn:not(:disabled)")');i++)await delay(50);
  await edit('a');await input('#entry-name','Черновик при конфликте');
  await other(`(()=>{const b=JSON.parse(localStorage.getItem('tablo.board.v1'));b.tiles=b.tiles.filter(t=>t.id!=='a');localStorage.setItem('tablo.board.v1',JSON.stringify(b));})()`);
  await save();await waitFor('document.querySelector(".modal-form [role=alert]")');
  assert.match(await evaluate('document.querySelector(".modal-form [role=alert]").textContent'),/Карточка удалена/);
  assert.equal(await evaluate('document.querySelector("#entry-name").value'),'Черновик при конфликте');
  assert(!(await read()).tiles.some(t=>t.id==='a'));await close();
  await reset();await edit('a');await choose('End');await input('#entry-name','Destination draft');
  assert.equal(await evaluate('document.querySelector("#move-to").textContent'),'Другая папка');
  await other(`(()=>{const b=JSON.parse(localStorage.getItem('tablo.board.v1'));b.tiles=b.tiles.filter(t=>t.id!=='g');b.theme='tide';localStorage.setItem('tablo.board.v1',JSON.stringify(b));})()`);
  await waitFor('!JSON.parse(localStorage.getItem("tablo.board.v1")).tiles.some(t=>t.id==="g")');
  await save();await waitFor('document.querySelector(".modal-form [role=alert]")');
  assert.match(await evaluate('document.querySelector(".modal-form [role=alert]").textContent'),/папка больше недоступна/);
  assert.equal(await evaluate('document.querySelector("#entry-name").value'),'Destination draft');
  assert.equal(await evaluate('document.querySelector("#entry-url").value'),'https://github.com/');
  assert.equal(await evaluate('document.querySelector("#move-to").textContent'),'Папка недоступна');
  assert.equal((await read()).tiles[0].name,'Первый');assert.equal((await read()).theme,'tide');
  await choose('Home');await save();assert.equal((await read()).tiles[0].name,'Destination draft');assert.equal((await read()).theme,'tide');
  // Save a folder against a child list updated elsewhere, rather than its opening snapshot.
  await edit('f');await input('#entry-name','Latest children');
  await other(`(()=>{const b=JSON.parse(localStorage.getItem('tablo.board.v1'));b.tiles.find(t=>t.id==='f').children.push({id:'added-elsewhere',name:'Other tab',url:'https://other.example/'});localStorage.setItem('tablo.board.v1',JSON.stringify(b));})()`);
  await save();assert.equal((await read()).tiles.find(t=>t.id==='f').children.at(-1).id,'added-elsewhere');
  await send('Target.closeTarget',{targetId:otherId});
  // Actual pointer movement from the edit button must never start a tile drag.
  await reset();
  const rect=await evaluate('(()=>{const r=document.querySelector("[data-edit-id=a]").getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()');
  await call('Input.dispatchMouseEvent',{type:'mouseMoved',...rect});
  await call('Input.dispatchMouseEvent',{type:'mousePressed',button:'left',clickCount:1,...rect});await delay(50);
  assert.equal(await evaluate('document.querySelector("[data-tile-id=a]").draggable'),false);
  for(let i=1;i<5;i++)await call('Input.dispatchMouseEvent',{type:'mouseMoved',x:rect.x+20*i,y:rect.y+15*i,buttons:1});
  await call('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',clickCount:1,x:rect.x+80,y:rect.y+60});await delay(100);
  assert.equal(await evaluate('window.dragStarts'),0);assert.deepEqual(await read(),fixture);
  // English labels, validation, folder return and persisted edit in the extension.
  await reset('en');await edit('a');assert.equal(await evaluate('document.querySelector("[data-slot=dialog-title]").textContent'),'Edit tab');
  assert.equal(await evaluate('document.querySelector("label[for=move-to]").textContent'),'Move to folder');
  await input('#entry-url','bad address');await save();assert.match(await evaluate('document.querySelector("#url-error").textContent'),/^Enter a website address/);await close();
  await edit('f');assert.equal(await evaluate('document.querySelector("[data-slot=dialog-title]").textContent'),'Edit folder');await close();
  await click('.shelf button');await click('.modes button:last-child');
  await input('#entry-name','Created folder');await click('.modal-actions .primary');
  await waitFor('!document.querySelector(".modal-form")');
  assert((await read()).tiles.some(t=>t.name==='Created folder'&&Array.isArray(t.children)));
  await call('Page.navigate',{url:'chrome://newtab/'});await waitFor('document.querySelector(".settings-btn:not(:disabled)")');
  await evaluate(`chrome.storage.local.set({'tablo.board.v1':${JSON.stringify({...fixture,language:'en'})}})`);await waitFor('document.querySelector("[data-edit-id=a]")');
  await edit('a');await input('#entry-name','Saved in extension');await save();
  await call('Page.reload');await waitFor('document.querySelector("[data-tile-id=a] .caption")?.textContent==="Saved in extension"');
  const errors=events.filter(e=>e.method==='Runtime.exceptionThrown'||(e.method==='Network.loadingFailed'&&e.params.errorText.includes('ERR_FILE_NOT_FOUND')));
  assert.equal(errors.length,0,JSON.stringify(errors));
  const report={passed:true,browser:version.Browser,checks:['custom edit SVG; hover/focus accessible button','click and pointer drag isolation','prefilled fields; cancel, Escape and Close discard','invalid URL; atomic one-write name and URL update','stable ID/order and favicon refresh after brand removal','folder → home → folder; return to open folder','folder rename retains latest children; delete returns links','real second-tab deleted tile/destination conflicts retain drafts','RU and EN labels/errors','extension save survives reload'],errors};
  await fs.writeFile(path.join(root,'build/editor-verification.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
  await send('Browser.close');
} finally { if(ws?.readyState===1)ws.close(); proc.kill(); }

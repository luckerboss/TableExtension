import fs from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import ts from 'typescript';

const root=process.cwd();
const audit=path.join(root,'build/release-audit');
const bundle=process.env.TABLO_TEST_DIST || path.join(root,'release/unpacked-20261129-193135/dist');
const chrome=process.env.TABLO_TEST_CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
await fs.mkdir(audit,{recursive:true});

async function start(directory,profile) {
  await fs.mkdir(profile,{recursive:true});
  await fs.rm(path.join(profile,'DevToolsActivePort'),{force:true});
  const proc=spawn(chrome,['--headless=new','--no-sandbox','--disable-gpu','--no-first-run',
    '--no-default-browser-check','--enable-unsafe-extension-debugging','--remote-debugging-port=0',
    '--user-data-dir='+profile,'about:blank'],{windowsHide:true,stdio:'ignore'});
  let version;
  for(let i=0;i<100;i++) {
    try {const port=(await fs.readFile(path.join(profile,'DevToolsActivePort'),'utf8')).split('\n')[0];
      version=await(await fetch(`http://127.0.0.1:${port}/json/version`)).json();break;} catch {await delay(100);}
  }
  assert(version,'Chrome started');
  const ws=new WebSocket(version.webSocketDebuggerUrl);
  await new Promise(r=>ws.addEventListener('open',r,{once:true}));
  let seq=0;const pending=new Map(),events=[];
  ws.addEventListener('message',event=>{const m=JSON.parse(event.data);if(m.id){const p=pending.get(m.id);pending.delete(m.id);if(p)m.error?p.reject(m.error):p.resolve(m.result);}else events.push(m)});
  const send=(method,params={},sessionId)=>new Promise((resolve,reject)=>{
    const id=++seq;const timer=setTimeout(()=>{pending.delete(id);reject(Error('Timed out: '+method));},15000);
    pending.set(id,{resolve:v=>{clearTimeout(timer);resolve(v)},reject:e=>{clearTimeout(timer);reject(e)}});
    ws.send(JSON.stringify({id,method,params,sessionId}));
  });
  const extension=await send('Extensions.loadUnpacked',{path:directory});
  const {targetId}=await send('Target.createTarget',{url:'about:blank'});
  const {sessionId}=await send('Target.attachToTarget',{targetId,flatten:true});
  const call=(method,params={})=>send(method,params,sessionId);
  for(const method of ['Page.enable','Runtime.enable','Network.enable','Log.enable'])await call(method);
  await call('Emulation.setDeviceMetricsOverride',{width:1280,height:900,deviceScaleFactor:1,mobile:false});
  await call('Page.addScriptToEvaluateOnNewDocument',{source:`window.liveFetch=fetch;
    window.fetch=(url,options)=>String(url).includes('open-meteo.com/')?Promise.resolve(Response.json({current:{temperature_2m:3,weather_code:3,is_day:1}})):liveFetch(url,options);`});
  const evaluate=async expression=>{const r=await call('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});assert(!r.exceptionDetails,JSON.stringify(r.exceptionDetails));return r.result.value;};
  const wait=async expression=>{for(let i=0;i<100;i++){if(await evaluate(`Boolean(${expression})`))return;await delay(50);}throw Error('Timed out: '+expression)};
  const nav=async url=>{await call('Page.navigate',{url});await wait('document.querySelector(".settings-btn:not(:disabled)")');};
  const close=async()=>{await send('Browser.close');ws.close();if(proc.exitCode===null)await new Promise(r=>proc.once('exit',r));};
  return {version,extension,send,call,evaluate,wait,nav,close,events};
}

// Resolve both HTML entry points, CSS URLs and manifest paths in the unpacked distribution.
const references=[];
for(const file of ['index.html','newtab.html']) {
  const html=await fs.readFile(path.join(bundle,file),'utf8');
  assert(!html.includes('type="module"'),'File preview must use a classic script');
  for(const [,ref] of html.matchAll(/(?:src|href)="([^"]+)"/g))references.push({from:file,ref});
}
const manifest=JSON.parse(await fs.readFile(path.join(bundle,'manifest.json'),'utf8'));
for(const ref of [...Object.values(manifest.icons),...Object.values(manifest.chrome_url_overrides)])references.push({from:'manifest.json',ref});
const css=await fs.readFile(path.join(bundle,'tablo.css'),'utf8');
for(const [,ref] of css.matchAll(/url\(["']?([^\)"']+)/g))if(!ref.startsWith('data:'))references.push({from:'tablo.css',ref});
for(const theme of ['dusk','tide','ember'])for(const ref of [`${theme}.webp`,`wallpapers/${theme}-3440.webp`])references.push({from:'tablo.js',ref});
for(const {from,ref} of references) {
  assert(!ref.startsWith('/'),ref+' must be relative');
  assert((await fs.stat(path.resolve(bundle,path.dirname(from),decodeURIComponent(ref)))).isFile(),ref);
}
const fontHashes=[...css.matchAll(/url\(data:font\/woff2;base64,([^\)]+)/g)].map(m=>hash(Buffer.from(m[1],'base64')));
const original=path.join(root,'preserved/0.2.2-20261129-184220/dist');
for(const name of await fs.readdir(path.join(original,'fonts')))assert(fontHashes.includes(hash(await fs.readFile(path.join(original,'fonts',name)))));
assert.equal(hash(await fs.readFile(path.join(root,'src/icons/edit.svg'))),hash(await fs.readFile(path.join(root,'preserved/0.2.2-20261129-184220/src/icons/edit.svg'))));
const resources={references,missing:[],embeddedFontFiles:fontHashes.length,editSvgUnchanged:true};

const app=await start(bundle,path.join(audit,'chrome-package-'+Date.now()));
const loaded=[];
for(const entry of ['index.html','newtab.html','extension']) {
  await app.nav(entry==='extension'?'chrome://newtab/':pathToFileURL(path.join(bundle,entry)).href);
  assert.equal(await app.evaluate('document.querySelectorAll(".tiles > article").length'),0);
  assert(await app.evaluate('!!document.querySelector(".shelf button:not(:disabled)")'));
  await app.evaluate('document.fonts.ready');
  await app.wait('document.querySelector(".wallpaper")?.complete && document.querySelector(".wallpaper").naturalWidth>0');
  const state=await app.evaluate(`({url:location.href,title:document.title,
    scripts:[...document.scripts].map(e=>e.src),styles:[...document.querySelectorAll('link[rel=stylesheet]')].map(e=>e.href),
    fonts:[...document.fonts].filter(f=>f.status==='loaded').map(f=>({family:f.family,status:f.status})),
    image:document.querySelector('.wallpaper').currentSrc,tiles:document.querySelectorAll('.tiles > article').length})`);
  assert(state.fonts.some(f=>f.family.includes('Rubik')));
  loaded.push({entry,...state});
}
const wallpapers=[];
for(const theme of ['dusk','tide','ember']) {
  await app.evaluate(`chrome.storage.local.set({'tablo.board.v1':{theme:${JSON.stringify(theme)},size:'medium',tiles:[]}})`);
  await app.wait(`document.querySelector('.wallpaper')?.currentSrc.includes(${JSON.stringify(theme)}) && document.querySelector('.wallpaper').complete && document.querySelector('.wallpaper').naturalWidth>0`);
  wallpapers.push({theme,resolution:'1500',src:await app.evaluate('document.querySelector(".wallpaper").currentSrc')});
}
await app.call('Emulation.setDeviceMetricsOverride',{width:3440,height:1440,deviceScaleFactor:1,mobile:false});
for(const theme of ['dusk','tide','ember']) {
  await app.evaluate(`chrome.storage.local.set({'tablo.board.v1':{theme:${JSON.stringify(theme)},size:'medium',tiles:[]}})`);
  await app.wait(`document.querySelector('.wallpaper')?.currentSrc.includes(${JSON.stringify(theme+'-3440.webp')}) && document.querySelector('.wallpaper').complete && document.querySelector('.wallpaper').naturalWidth>0`);
  wallpapers.push({theme,resolution:'3440',src:await app.evaluate('document.querySelector(".wallpaper").currentSrc')});
}
const liveWeather=await app.evaluate(`(async()=>{try{const response=await liveFetch('https://api.open-meteo.com/v1/forecast?latitude=55.75&longitude=37.62&current=temperature_2m,weather_code,is_day',{signal:AbortSignal.timeout(10000),credentials:'omit'});const data=await response.json();return {ok:response.ok,status:response.status,hasTemperature:Number.isFinite(data.current?.temperature_2m)}}catch(error){return {ok:false,message:error.message}}})()`);
const resourceErrors=app.events.filter(e=>e.method==='Runtime.exceptionThrown'||(e.method==='Network.loadingFailed'&&e.params.errorText.includes('ERR_FILE_NOT_FOUND'))||
  (e.method==='Log.entryAdded'&&e.params.entry.text.includes('ERR_FILE_NOT_FOUND')));
assert.equal(resourceErrors.length,0,JSON.stringify(resourceErrors));
await app.close();

// Replay actual 0.2.1 defaults into an old installation, then update the same path/profile.
const legacySource=await fs.readFile(path.join(root,'preserved/baseline-0.2.1/src/data.ts'),'utf8');
const js=ts.transpileModule(legacySource,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
const exports={};vm.runInNewContext(js,{exports,window:{}});
const legacy=JSON.parse(JSON.stringify({...exports.initial,theme:'ember',size:'small',showSearch:false}));
await fs.writeFile(path.join(audit,'board-021.json'),JSON.stringify(legacy,null,2));
const install=path.join(audit,'update-install/dist'),profile=path.join(audit,'chrome-update-profile');
await fs.mkdir(install,{recursive:true});await fs.cp(path.join(root,'preserved/baseline-0.2.1/dist'),install,{recursive:true,force:true});
const old=await start(install,profile);await old.nav('chrome://newtab/');
await old.evaluate(`chrome.storage.local.set({'tablo.board.v1':${JSON.stringify(legacy)}})`);
await old.wait('document.querySelectorAll(".tiles > article").length===18');
const previousId=old.extension.id;await old.close();
await fs.cp(bundle,install,{recursive:true,force:true});
const updated=await start(install,profile);assert.equal(updated.extension.id,previousId);
await updated.nav('chrome://newtab/');await updated.wait('document.querySelectorAll(".tiles > article").length===18');
assert.deepEqual(await updated.evaluate('(async()=> (await chrome.storage.local.get("tablo.board.v1"))["tablo.board.v1"])()'),legacy);
assert.equal(await updated.evaluate('document.documentElement.lang'),'ru');
assert.equal(await updated.evaluate('document.querySelector(".tiles").dataset.density'),'small');
assert.equal(await updated.evaluate('!!document.querySelector(".omni")'),false);
await updated.wait('document.querySelector(".wallpaper")?.currentSrc.includes("ember")');
assert.equal(await updated.evaluate('document.querySelectorAll(".tiles .glyph").length>0'),true);
await updated.call('Page.reload');await updated.wait('document.querySelectorAll(".tiles > article").length===18');
assert.deepEqual(await updated.evaluate('(async()=> (await chrome.storage.local.get("tablo.board.v1"))["tablo.board.v1"])()'),legacy);
const updateErrors=updated.events.filter(e=>e.method==='Runtime.exceptionThrown'||(e.method==='Network.loadingFailed'&&e.params.errorText.includes('ERR_FILE_NOT_FOUND')));assert.equal(updateErrors.length,0);
await updated.close();
const report={passed:true,browser:app.version.Browser,resources,loaded,wallpapers,liveWeather,upgrade:{sameExtensionId:true,id:previousId,rootTiles:legacy.tiles.length,folders:legacy.tiles.filter(t=>t.children).length,preservedExactly:true,theme:legacy.theme,size:legacy.size,showSearch:legacy.showSearch,defaultLanguage:'ru',reloaded:true},errors:[...resourceErrors,...updateErrors]};
await fs.writeFile(path.join(audit,'release-verification.json'),JSON.stringify(report,null,2));
console.log(JSON.stringify(report,null,2));

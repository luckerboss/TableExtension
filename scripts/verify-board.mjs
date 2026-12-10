import { build } from 'esbuild';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';

// Run the actual modules against controlled storage and lock implementations.
const { outputFiles } = await build({
  stdin: { contents: `export * from './src/board/storage';
    export * from './src/board/operations'; export * from './src/lib/siteAddress';`,
    resolveDir: process.cwd() },
  bundle: true, write: false, platform: 'node', format: 'cjs',
});
const key = 'tablo.board.v1';
const legacy = { theme: 'ember', size: 'small', showSearch: false, weatherCity: 'Казань', tiles: [
  {id:'github',name:'GitHub',url:'https://github.com',brand:'github'},
  {id:'work',name:'Работа',children:[{id:'avito',name:'Авито',url:'https://avito.ru',brand:'avito'}]},
]};
const plain = value => JSON.parse(JSON.stringify(value));
const results = [];
for (const mode of ['localStorage','chrome.storage.local']) {
  let value; let writes = 0; let lockDepth = 0; let chain = Promise.resolve();
  const listeners = new Set();
  const localStorage = {
    getItem(k) {assert.equal(k,key); return value ? JSON.stringify(value) : null;},
    setItem(k,v) {assert.equal(lockDepth,1); assert.equal(k,key); value=JSON.parse(v); writes++;},
  };
  const chrome = mode === 'localStorage' ? undefined : {
    runtime:{id:'test',getURL:p=>'chrome-extension://test/'+p},
    storage:{
      local:{async get(k){assert.equal(k,key); return {[k]:structuredClone(value)};},
        async set(v){assert.equal(lockDepth,1); value=structuredClone(v[key]); writes++;}},
      onChanged:{addListener:l=>listeners.add(l),removeListener:l=>listeners.delete(l)},
    },
  };
  const window = {chrome, addEventListener:(event,l)=>listeners.add(l), removeEventListener:(event,l)=>listeners.delete(l)};
  const navigator = {locks:{request(name,fn){
    assert.equal(name,key);
    const run=chain.then(async()=>{lockDepth++; try {return await fn();} finally {lockDepth--;}});
    chain=run.catch(()=>{}); return run;
  }}};
  const module={exports:{}};
  vm.runInNewContext(outputFiles[0].text,{module,exports:module.exports,window,localStorage,navigator,URL});
  const api=module.exports;
  assert.deepEqual(plain(await api.loadBoard()),{theme:'dusk',size:'medium',tiles:[],language:'ru'});
  assert.equal(writes,0,'Reading a clean install must not seed storage');
  value=structuredClone(legacy);
  assert.deepEqual(plain(await api.loadBoard()),legacy);
  const empty={...legacy,tiles:[]}; value=empty;
  assert.deepEqual(plain(await api.loadBoard()),empty);
  value=structuredClone(legacy);
  // Queued writers must read inside the shared lock, retaining each other's changes.
  await Promise.all([
    api.changeBoard(b=>api.renameFolder(b,'work','Проекты')),
    api.changeBoard(b=>api.addTile(b,{id:'new',name:'Новая',url:'https://example.com'},'work')),
  ]);
  assert.equal(value.tiles[1].name,'Проекты');
  assert.equal(value.tiles[1].children.length,2);
  assert.equal(value.tiles[1].children[0].brand,'avito');
  assert.equal(value.tiles[0].brand,'github');
  const snapshot=structuredClone(value);
  await api.changeBoard(b=>api.editTile(b,'avito',{type:'site',name:'Updated',url:'https://avito.ru',parent:'work'}));
  assert.equal(value.tiles[1].children[0].id,'avito');
  assert.equal(value.tiles[1].children[0].brand,'avito','Unchanged address retains legacy brand');
  const beforeEdit=writes;
  await api.changeBoard(b=>api.editTile(b,'avito',{type:'site',name:'New host',url:'https://example.net',parent:undefined}));
  assert.equal(writes,beforeEdit+1,'Name, URL and location are one write');
  assert.equal(value.tiles.at(-1).id,'avito');
  assert.equal(value.tiles.at(-1).url,'https://example.net/');
  assert(!('brand' in value.tiles.at(-1)),'Changed URL clears stale brand');
  for(const [id,draft,reason] of [
    ['missing',{type:'folder',name:'x'},'itemMissing'],
    ['avito',{type:'site',name:'x',url:'https://example.com',parent:'missing'},'destinationMissing'],
    ['avito',{type:'site',name:'x',url:'javascript:alert(1)'},'invalidAddress'],
  ]) {
    const previous=structuredClone(value), previousWrites=writes;
    await assert.rejects(api.changeBoard(b=>api.editTile(b,id,draft)),e=>e.reason===reason);
    assert.deepEqual(value,previous); assert.equal(writes,previousWrites);
  }
  await api.changeBoard(b=>api.editTile(b,'work',{type:'folder',name:'Renamed'}));
  assert.equal(value.tiles[1].id,'work'); assert.equal(value.tiles[1].children[0].id,'new');
  // Restore the fixture to continue the existing deletion/subscription checks.
  value=snapshot;
  assert.equal(value.theme,'ember'); assert.equal(value.size,'small'); assert.equal(value.showSearch,false);
  let notifications=0;
  const off=api.listenForBoardChanges(()=>notifications++);
  if(chrome){
    for(const fn of listeners){fn({unrelated:{}},'local'); fn({[key]:{}},'sync'); fn({[key]:{}},'local');}
  } else {
    for(const fn of listeners){fn({storageArea:localStorage,key:'other'}); fn({storageArea:localStorage,key});}
  }
  assert.equal(notifications,1); off(); assert.equal(listeners.size,0);
  const previousWrites=writes;
  await api.changeBoard(b=>b); assert.equal(writes,previousWrites);
  await api.changeBoard(b=>api.deleteTile(b,'work'));
  assert.deepEqual(value.tiles.map(t=>t.id),['github','avito','new']);
  assert.equal(api.siteAddress('example.com'),'https://example.com/');
  for(const invalid of ['javascript:alert(1)','not a URL','https://user:pass@example.com'])
    assert.equal(api.siteAddress(invalid),undefined);
  results.push({mode,passed:true,checks:['clean install','legacy Board and brand','saved empty Board','serialized latest-state updates','atomic tile edit and stable position','changed URL clears brand','conflicts and invalid URL cause no write','folder edit retains latest children','subscriptions and unsubscribe','no-op write','folder deletion retains links','shared URL validator']});
}
await fs.mkdir('build',{recursive:true});
await fs.writeFile('build/board-verification.json',JSON.stringify(results,null,2));
console.log(JSON.stringify(results,null,2));

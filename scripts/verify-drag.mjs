import { build } from 'esbuild';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';

const {outputFiles}=await build({stdin:{contents:`export * from './src/board/dropIntent';
export * from './src/board/operations'; export * from './src/board/storage';`,resolveDir:process.cwd()},
bundle:true,write:false,platform:'node',format:'cjs'});
const module={exports:{}};let stored;let writes=0;let locked=false;let queue=Promise.resolve();
const localStorage={getItem:()=>stored?JSON.stringify(stored):null,setItem:(key,value)=>{assert(locked);assert.equal(key,'tablo.board.v1');stored=JSON.parse(value);writes++;}};
vm.runInNewContext(outputFiles[0].text,{module,exports:module.exports,window:{},localStorage,navigator:{locks:{request:(key,fn)=>{
 assert.equal(key,'tablo.board.v1');const run=queue.then(async()=>{locked=true;try{return await fn()}finally{locked=false}});queue=run.catch(()=>{});return run;
}}},URL});
const api=module.exports;
const plain=value=>JSON.parse(JSON.stringify(value));
const s=(id,parent)=>({id,parent,kind:'site'}),f=id=>({id,kind:'folder'});
const rect=(left=0,top=0,width=100,height=100)=>({left,top,width,height});
const target={...s('b'),rect:rect()};
const results=[];
assert.equal(api.FOLDER_CREATION_THRESHOLD,0.75);
for(const [ratio,expected] of [[.49,undefined],[.5,'swap'],[.75,'swap'],[.76,'group']]) {
  for(const [x,y] of [[1-ratio,0],[0,1-ratio],[.5,1-2*ratio].filter((v,i)=>i===0||v>=0),[1-Math.sqrt(ratio),1-Math.sqrt(ratio)]]) {
    if(y===undefined)continue;
    const dragged=rect(x*100,y*100);
    const actualRatio=api.overlapRatio(dragged,target.rect);
    assert(Math.abs(actualRatio-ratio)<1e-12);
    // Diagonal square-root coordinates can round at exact boundaries; use exact products below as well.
    const actual=api.calculateDropIntent(s('a'),dragged,[target]);
    if(Math.abs(actualRatio-.5)<1e-12||Math.abs(actualRatio-.75)<1e-12) {
      assert.equal(api.actionForOverlap(s('a'),s('b'),ratio),expected);
    } else assert.equal(actual?.action,expected);
    results.push({ratio,offset:{x:x*100,y:y*100},measured:actualRatio,expected:expected??'none'});
  }
}
// Exact diagonal intersections: 70×70, 100×50, 100×75 and 95×80.
for(const [x,y,ratio,action] of [[30,30,.49,undefined],[20,37.5,.5,'swap'],[20,6.25,.75,'swap'],[5,20,.76,'group'],[20,5,.76,'group']]) {
 const dragged=rect(x,y);assert.equal(api.overlapRatio(dragged,rect()),ratio);
 assert.equal(api.calculateDropIntent(s('a'),dragged,[target])?.action,action);
}
assert.equal(api.overlapRatio(rect(),rect(0,0,200,100)),.5,'Denominator is target area');
assert.equal(api.overlapRatio(rect(),rect(0,0,0,100)),0);
for(const grab of [{x:0,y:0},{x:99,y:99},{x:15,y:70}]) {
 const dragged=api.rectAtPointer({width:100,height:100},grab,{x:25+grab.x,y:grab.y});
 assert.deepEqual(plain(dragged),rect(25,0));assert.equal(api.calculateDropIntent(s('a'),dragged,[target]).action,'swap');
}
const edge=api.rectAtPointer({width:100,height:100},{x:99,y:50},{x:124,y:50});
assert.equal(api.calculateDropIntent(s('a'),edge,[target]).action,'swap','Pointer can be outside the target');
assert.equal(api.calculateDropIntent(s('a'),rect(),[{...s('a'),rect:rect()}]),undefined);
assert.equal(api.calculateDropIntent(s('a','f'),rect(),[target]),undefined,'No cross-level drag');
const tie=[{...s('first'),rect:rect(0,0)},{...s('second'),rect:rect(0,0)}];
assert.equal(api.calculateDropIntent(s('a'),rect(),tie).target.id,'first');
assert.equal(api.calculateDropIntent(s('a'),rect(),[{...s('far'),rect:rect(25,0)},...tie]).target.id,'first');
assert.equal(api.calculateDropIntent(s('a','f'),rect(),[{...s('b','f'),rect:rect()}]).action,'swap');
assert.equal(api.calculateDropIntent(s('a'),rect(),[{...f('f'),rect:rect()}]).action,'intoFolder');
assert.equal(api.calculateDropIntent(f('f'),rect(),[target]).action,'swap');
assert.equal(api.calculateDropIntent(f('f'),rect(),[{...f('g'),rect:rect()}]).action,'swap');
const site=id=>({id,name:id,url:'https://'+id+'.example/',brand:'github'});
const fixture={theme:'tide',size:'large',showSearch:false,language:'ru',tiles:[site('a'),site('middle'),site('b'),{id:'f',name:'Работа',children:[site('c'),site('d')]},{id:'g',name:'Other',children:[]}]};
const make=()=>({id:'created',name:'Новая папка'});
const action=(kind,source=s('a'),target=s('b'))=>({action:kind,source,target});
let output=plain(api.applyDropIntent(fixture,action('swap'),make));
assert.deepEqual(output.tiles.map(t=>t.id),['b','middle','a','f','g']);
output=plain(api.applyDropIntent(fixture,action('group'),make));
assert.deepEqual(output.tiles.map(t=>t.id),['middle','created','f','g']);
assert.deepEqual(output.tiles[1].children.map(t=>t.id),['b','a']);
output=plain(api.applyDropIntent(fixture,action('group',s('b'),s('a')),make));
assert.deepEqual(output.tiles.map(t=>t.id),['created','middle','f','g']);
assert.deepEqual(output.tiles[0].children.map(t=>t.id),['a','b']);
output=plain(api.applyDropIntent(fixture,action('intoFolder',s('a'),f('f')),make));
assert.deepEqual(output.tiles.find(t=>t.id==='f').children.map(t=>t.id),['c','d','a']);
output=plain(api.applyDropIntent(fixture,action('swap',s('c','f'),s('d','f')),make));
assert.deepEqual(output.tiles.find(t=>t.id==='f').children.map(t=>t.id),['d','c']);
output=plain(api.applyDropIntent(fixture,action('swap',f('f'),s('a')),make));
assert.deepEqual(output.tiles.map(t=>t.id),['f','middle','b','a','g']);
for(const invalid of [action('group',f('f'),s('a')),action('intoFolder',f('g'),f('f')),action('swap',s('a'),f('f')),action('swap',s('a'),s('a')),action('swap',s('c'),s('d')),action('swap',s('c','f'),s('a'))])
 assert.equal(api.applyDropIntent(fixture,invalid,make),fixture);
for(const stale of [api.deleteTile(fixture,'a'),api.deleteTile(fixture,'b'),api.relocate(fixture,'a','f'),api.relocate(fixture,'b','f')])
 assert.equal(api.applyDropIntent(stale,action('group'),make),stale);
assert.deepEqual(plain(fixture.tiles[3].children.map(t=>t.id)),['c','d'],'Input never mutated');
stored=structuredClone(fixture);await api.changeBoard(b=>api.applyDropIntent(b,action('group'),()=>({id:'saved',name:b.language==='en'?'New folder':'Новая папка'})));
assert.equal(writes,1);assert.equal((await api.loadBoard()).tiles[1].name,'Новая папка');
stored=structuredClone(fixture);stored.language='en';await api.changeBoard(b=>api.applyDropIntent(b,action('group'),()=>({id:'saved',name:b.language==='en'?'New folder':'Новая папка'})));
assert.equal(stored.tiles[1].name,'New folder');stored.language='ru';assert.equal((await api.loadBoard()).tiles[1].name,'New folder');
stored=api.deleteTile(fixture,'b');const previousWrites=writes;await api.changeBoard(b=>api.applyDropIntent(b,action('group'),make));assert.equal(writes,previousWrites);
const report={passed:true,boundaries:results,checks:['49/50/75/76% and X/Y/diagonal offsets','grab offsets and pointer outside target','target-area denominator','max overlap and first tie','all action/type/level combinations','group placement in both directions and child order','stale source/target/levels and self drop are no-ops','one storage write; reload; language at save; no input mutation']};
await fs.mkdir('build',{recursive:true});await fs.writeFile('build/drag-verification.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));

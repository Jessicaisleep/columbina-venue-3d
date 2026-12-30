import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
const src=new URL('../src/',import.meta.url).href;
registerHooks({resolve(id,ctx,next){if(ctx.parentURL?.startsWith(src)&&id.startsWith('.')&&!/\.\w+$/.test(id))id+='.ts';return next(id,ctx)},
 load(url,ctx,next){if(!url.endsWith('/gameStore.ts'))return next(url,ctx);
 return {shortCircuit:true,format:'module',source:ts.transpileModule(readFileSync(new URL(url),'utf8'),{compilerOptions:{target:ts.ScriptTarget.ESNext,module:ts.ModuleKind.ESNext}}).outputText}}});
globalThis.window={location:{search:''}};
const api=await import('../src/core/world/moonVoyage.ts');
const voyage=()=>{assert.equal(typeof api.createVoyage,'function','月亮船尚不能启动独立航程');return api.createVoyage()};
const dock={x:-130,y:12,z:87};
test('悬庭正面台阶衔接冰面，建筑在空气墙外，背景仅月航层可见并可释放',async t=>{
 const {TextureLoader,Texture}=await import('three/webgpu');
 const {arrivalView,createMoonBackdrop}=await import('../src/components/rail/moonBackdrop.ts');
 const {MOON_LAYER}=await import('../src/core/world/moonPanel.ts');
 const ready=[],released=[];
 t.mock.method(TextureLoader.prototype,'load',(url,onLoad)=>{
  const webp=readFileSync(new URL('../public'+url,import.meta.url));
  const ice=url.endsWith('/ice.webp');
  assert.equal(webp.toString('ascii',8,16),ice?'WEBPVP8 ':'WEBPVP8X');
  if(!ice)assert.ok(webp[20]&16,'需要透明通道');
  const map=new Texture(ice?{width:webp.readUInt16LE(26),height:webp.readUInt16LE(28)}:
   {width:webp.readUIntLE(24,3)+1,height:webp.readUIntLE(27,3)+1});
  map.name=url;
  map.addEventListener('dispose',()=>released.push(url));
  ready.push(()=>onLoad(map));
  return map;
 });
 const view=createMoonBackdrop();
 ready.reverse().forEach(f=>f());
 const meshes=view.root.children;
 assert.equal(meshes.length,2);
 assert.deepEqual(meshes.map(m=>m.name),['悬庭 · 月光冰面','悬庭 · 正面遗迹']);
 const floor=meshes.find(m=>m.geometry.type==='CircleGeometry');
 assert.ok(floor.geometry.parameters.radius>api.landing.radius+5);
 assert.ok(floor.position.y<=0&&floor.position.y>-.03);
 assert.equal(floor.layers.mask,1<<MOON_LAYER);
 const front=meshes.find(m=>m.material.map?.name.endsWith('/rotunda.webp'));
 assert.ok(Math.abs(front.rotation.y-Math.atan2(arrivalView.x,arrivalView.z))<1e-6);
 assert.deepEqual(meshes.map(m=>m.renderOrder),meshes.map(m=>m.renderOrder).sort((a,b)=>a-b));
 assert.equal(meshes.at(-1),front);
 assert.ok(Math.abs(front.position.x*arrivalView.z-front.position.z*arrivalView.x)<1e-6);
 assert.ok(Math.abs(front.position.y-front.scale.y/2-floor.position.y)<.2);
 const distances=meshes.filter(m=>m!==floor).map(m=>{
  assert.equal(m.layers.mask,1<<MOON_LAYER);
  assert.equal(m.material.depthWrite,false);
  return Math.hypot(m.position.x,m.position.z);
 });
 assert.ok(Math.abs(Math.min(...distances)-api.landing.radius-5)<1e-6);
 view.dispose();
 assert.deepEqual(released.sort(),['/moon-sisters/ice.webp','/moon-sisters/rotunda.webp']);
 ready.length=0;
 const cancelled=createMoonBackdrop();
 cancelled.dispose();
 ready.forEach(f=>f());
 assert.equal(cancelled.root.children.length,0);
 assert.equal(released.length,4);
});
test('三位女神以原阵形重心为中心，三组两两距离均减半，不能向船平移',()=>{
 const spots=api.sisters,old=[[-3.7,-4.7],[0,-6],[3.7,-4.7]];
 assert.deepEqual(spots.map(p=>p.name),['卡侬','艾莉亚','桑娜妲']);
 assert.ok(Math.abs(spots.reduce((sum,p)=>sum+p.x,0))<1e-6);
 assert.ok(Math.abs(spots.reduce((sum,p)=>sum+p.z,0)+15.4)<1e-6);
 for(const [i,j] of [[0,1],[1,2],[0,2]]){
  const [a,b]=[spots[i],spots[j]];
  assert.ok(Math.abs(a.x-b.x-(old[i][0]-old[j][0])/2)<1e-6&&Math.abs(a.z-b.z-(old[i][1]-old[j][1])/2)<1e-6,`${a.name}/${b.name}未对半收拢`);
 }
});
function trip(){const v=voyage();assert.ok(v.start(dock));v.step(1.2);return v}
function arrive(){const v=trip();v.step(v.duration);assert.equal(v.phase,'land');v.step(1.2);return v}
test('月台黑幕只在下船和返航遮幕中切换，任意出发时刻到站光照相同',()=>{
 for(const hour of [0,6.5,12,18,23.9]){
  const v=trip();
  assert.equal(v.lightingHour(hour),hour);
  v.step(v.duration+.4);
  assert.equal(v.sanctuary,false);
  v.step(.21);
  assert.ok(v.sanctuary&&v.cover>.99);
  assert.equal(v.lightingHour(hour),23);
  v.step(1200);
  assert.equal(v.phase,'visit');
  assert.ok(v.sanctuary);
  assert.equal(v.lightingHour(hour),23);
  assert.ok(v.back());
  v.step(.59);
  assert.ok(v.sanctuary&&v.cover>.99);
  v.step(.02);
  assert.equal(v.sanctuary,false);
  v.step(30);
  assert.equal(v.phase,'dock');
  assert.equal(v.lightingHour(hour),hour);
 }
});
test('只在船旁允许登船，取最近周期副本；重复点击不重启',()=>{
 const v=voyage();assert.equal(v.phase,'dock');assert.ok(!v.start({...dock,y:22})&&!v.start({...dock,x:-123}));
 assert.ok(v.start({x:638,y:12,z:-455}));assert.equal(v.phase,'board');assert.ok(v.locked);assert.ok(!v.start(dock));assert.deepEqual(v.offset,{x:768,z:-544});
 v.step(.6);assert.equal(v.cover,1);v.step(.6);assert.equal(v.phase,'out');assert.equal(v.cover,0);
});
test('出发五秒只保留夜空层，到站下船后 3 秒方能返程，不要求对话',()=>{
 const v=trip();v.step(2.5);assert.ok(v.dark>.1&&v.dark<.9&&v.light>0);v.step(2.5);assert.equal(v.dark,1);assert.equal(v.platform,false);
 v.step(v.duration-5);assert.equal(v.light,0);assert.equal(v.phase,'land');assert.ok(v.locked);
 v.step(1.2);assert.equal(v.phase,'visit');assert.equal(v.locked,false);assert.equal(v.wait,3);assert.ok(!v.back());
 v.step(2.99);assert.equal(v.wait,1);assert.ok(!v.back());v.step(.01);assert.ok(v.back());assert.ok(v.locked);assert.ok(!v.back());
 v.step(1.2);assert.equal(v.phase,'in');assert.equal(v.platform,true);v.step(5);assert.equal(v.platform,false);assert.equal(v.dark,1);
 v.step(v.duration-10);assert.equal(v.dark,1);v.step(2.5);assert.ok(v.dark>0&&v.dark<1&&v.light>0&&v.light<1);v.step(2.5);
 assert.equal(v.phase,'leave');assert.equal(v.light,0);assert.equal(v.dark,0);v.step(1.2);assert.equal(v.phase,'dock');assert.equal(v.locked,false);
});
test('离地、巡航、终点和返程时重新初始化，航行均回到地面起点',()=>{
 for(const state of ['board','out','visit','in']){const v=voyage();v.start(dock);if(state!=='board')v.step(1.2);if(['visit','in'].includes(state))v.step(v.duration+1.2);if(state==='in'){v.step(3);v.back();v.step(4)}assert.equal(v.phase,state);v.reset();assert.equal(v.phase,'dock');assert.equal(v.dark+v.light+v.cover+v.wait,0);assert.equal(v.platform,false);assert.deepEqual(v.point,dock);assert.equal(v.locked,false);}
});
test('闭环两段前进，端点切线连续，船头原向泊回，平台略高于列车',()=>{
 const v=trip();const routes=v.routes;assert.equal(routes.length,2);
 assert.deepEqual(routes[0].at(-1),{x:0,y:26,z:0});assert.deepEqual(routes[1][0],routes[0].at(-1));assert.deepEqual(routes[1].at(-1),dock);
 for(const path of routes){assert.ok(path.length>250);for(let i=1;i<path.length;i++){
 const a=path[i-1],b=path[i],d=Math.hypot(b.x-a.x,b.z-a.z,b.y-a.y);assert.ok(d>.3&&d<.65);if(i===1||i===path.length-1)assert.ok((b.x-a.x)/d>.995,'首尾朝向错误');
 if(i>1){const c=path[i-2];assert.ok((b.x-a.x)*(a.x-c.x)+(b.z-a.z)*(a.z-c.z)>0,'不得倒车');}
 }}assert.ok(routes[1].some(p=>p.x>5)&&routes[1].some(p=>p.x<-135));
});
test('空气墙仅在终点自由活动阶段有效，跳跃不能绕过；禁止隔层触发地面互动',async()=>{
 const v=arrive();const p={x:9,z:15,y:35};v.constrain(p);assert.ok(Math.hypot(p.x,p.z)<=9.5&&p.y===35);v.step(3);v.back();const q={x:9,z:15,y:35};v.constrain(q);assert.equal(q.z,15);
 const {registerInteractable,updateNearest,interactState,fireInteract}=await import('../src/core/game/interact.ts');
 const it={x:0,z:0,label:'地面',enabled:()=>true,hint:()=>'',onUse:()=>assert.fail('隔层触发')};
 const cleanup=[registerInteractable({...it,id:'ground'}),registerInteractable({...it,id:'sky',zone:'sky'})];
 updateNearest(0,0,'sky');assert.equal(interactState.id,'sky');updateNearest(0,0,'transit');assert.equal(fireInteract(),false);updateNearest(0,0);assert.equal(interactState.id,'ground');cleanup.forEach(f=>f());
});

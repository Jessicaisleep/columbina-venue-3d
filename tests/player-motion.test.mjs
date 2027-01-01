import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Box3, Group, Ray, Vector3 } from 'three';
import { ThreeMmdLoader } from '@yohawing/three-mmd-loader';
import { attachSleeveSeams } from '../src/components/columbina/sleeves.ts';
import { bindPlayerMotion, locomotionSpeed } from '../src/components/columbina/playerMotion.ts';
import { createLocomotion, stepLocomotion } from '../src/core/world/locomotion.ts';

const asset = p=>readFileSync(new URL('../'+p,import.meta.url));
const loader=new ThreeMmdLoader();
const model=await loader.loadModel(asset('public/columbina/少女.pmx'));
model.setAnimation((await loader.loadAnimation(asset('public/columbina/g5/walk_loop.vmd'))).animation);
const group=new Group(),mesh=model.mesh,bones=mesh.skeleton.bones;
const bounds=new Box3().setFromObject(model.root), scale=1.62/(bounds.max.y-bounds.min.y);
model.root.scale.setScalar(scale); model.root.position.y=-bounds.min.y*scale;group.add(model.root);
const bone=n=>bones.find(b=>b.userData.mmdBoneName===n);
const binary=asset('src/components/columbina/player-motion.bin');
const buffer=binary.buffer.slice(binary.byteOffset,binary.byteOffset+binary.length);
const rig=bindPlayerMotion(bones,buffer);
const options={ik:false,morphOverrides:{indices:new Int32Array([0]),weights:new Float32Array([0])}};
const soles=['左','右'].map(side=>{
    const ids=['足首D','足先EX'].map(n=>bones.indexOf(bone(side+n)));
    const indices=[],{position,skinIndex,skinWeight}=mesh.geometry.attributes;
    for(let i=0;i<position.count;i++){
        for(let j=0;j<4;j++)if(ids.includes(skinIndex.getComponent(i,j))&&skinWeight.getComponent(i,j)>.2){
            indices.push(i);break;
        }
    }
    assert.ok(indices.length>5000);
    return indices;
});
const v=new Vector3();
function gap(indices){
    let min=Infinity;
    for(const i of indices)min=Math.min(min,mesh.getVertexPosition(i,v).applyMatrix4(mesh.matrixWorld).y);
    return min;
}
function frame(s,dt,pressed=false){
    stepLocomotion(s,{groundY:0,walkY:0,waterY:0,depth:0,pressed,held:false,speed:s.speed,dt,teleport:false});
    model.update(.35,options);
    group.position.y=s.y;
    rig.update(s,dt,false);
    group.updateMatrixWorld(true);
}
test('小型动作包和截断检测',()=>{
    assert.throws(()=>bindPlayerMotion(bones,buffer.slice(0,-500)));
    assert.ok(buffer.byteLength<230000); // 11 locomotion clips + 6 stops and the stance
});
test('真实少女 PMX，平地整周期支撑足不穿地，双腿 D 链同步，切档不重置相位',()=>{
    const s=createLocomotion();
    rig.reset();
    for(const [speed,expected] of [[1.55,'Walk'],[4.45,'Run'],[7.25,'Sprint']]){
        s.speed=speed;
        const minimum=[1,1];
        for(let i=0;i<90;i++){
            const before=rig.status.phase;
            frame(s,1/30);
            assert.equal(rig.status.name,expected);
            assert.ok((rig.status.phase-before+1)%1<.05);
            for(const n of ['左足','左ひざ','左足首','右足','右ひざ','右足首']){
                assert.ok(bone(n).quaternion.angleTo(bone(n+'D').quaternion)<1e-6);
            }
            if(i%2===0){
                for(let j=0;j<2;j++){
                    const y=gap(soles[j]);
                    assert.ok(y>-.005,expected+' shoe '+y);
                    minimum[j]=Math.min(minimum[j],y);
                }
            }
        }
        assert.ok(Math.max(...minimum)<.025,expected+' '+minimum);
    }
});
for(const [speed,jump,land] of [[0,'Jump','FallToGroundL'],[1.55,'JumpForWalk','FallToGroundL'],
    [4.45,'JumpForRun','FallToGroundRun'],[7.25,'JumpForSprint','FallToGroundSprint']]){
    test('物理跳跃只积分一次，起跳和接地衔接 '+jump,()=>{
        const s=createLocomotion(); rig.reset();s.speed=speed;
        let apex=0, first=Infinity,seen=false;
        for(let i=0;i<93;i++){
            frame(s,1/60,i===8);
            apex=Math.max(apex,s.y);
            if(!s.contact)assert.equal(rig.status.name,jump);
            if(rig.status.land>=0){
                assert.equal(rig.status.name,land);seen=true;
                if(i%3===0){
                    const y=Math.min(...soles.map(gap));
                    first=Math.min(first,y);
                    assert.ok(y>-.005,String(y));
                }
            }
        }
        assert.ok(seen && first<.023);
        assert.ok(apex>1 && apex<1.03);
        assert.equal(rig.status.land,-1);
    });
}
test('滑翔、深水、传送和乘车不要残留落地动作或上一帧姿态',()=>{
    const s=createLocomotion();rig.reset();
    frame(s,1/60,true);frame(s,1/60,true);assert.equal(rig.status.name,'glide');
    s.mode='swim';s.contact=true;assert.equal(rig.update(s,1/60,false),false);
    s.mode='ground';s.teleport=true;rig.update(s,1/60,false);
    assert.equal(rig.status.land,-1);assert.equal(rig.status.name,'idle');
    assert.equal(rig.update(s,1/60,true),false);
});

test('WASD 常跑、V 步行、Shift 冲刺，摇杆两处分界连续',()=>{
    assert.equal(locomotionSpeed(0,false,false),4.45);
    assert.equal(locomotionSpeed(0,true,false),1.55);
    assert.equal(locomotionSpeed(0,false,true),7.25);
    let prev=0;
    for(let i=101;i<=1000;i++){
        const radius=i/1000, speed=radius*locomotionSpeed(radius,false,radius>.8);
        assert.ok(speed>prev && (prev===0 || speed-prev<.015));
        prev=speed;
    }
    assert.ok(Math.abs(prev-7.25)<1e-6);
});

test('Unity 动作在不同帧率下保持完整原片周期，急停不会瞬切回站姿',()=>{
    const header=Buffer.from(buffer);
    const meta=JSON.parse(header.subarray(4,header.readUInt32LE(0)).toString().replace(/\0+$/,''));
    assert.equal(meta.source,'Unity Humanoid');
    for(const [speed,frames] of [[1.55,150],[4.45,140],[7.25,130]]){
        for(const fps of [30,60,120]){
            const s=createLocomotion();
            rig.reset();s.speed=speed;
            const n=frames*fps/60;
            for(let i=1;i<=n;i++){
                rig.update(s,1/fps,false);
                const diff=Math.abs(rig.status.phase-i/n);
                assert.ok(Math.min(diff,1-diff)<1e-6);
            }
            const start=bone('右ひざ').quaternion.clone();
            s.speed=0;rig.update(s,1/fps,false);
            assert.ok(start.angleTo(bone('右ひざ').quaternion)<.15);
            const gait=speed===1.55?'Walk':speed===4.45?'Run':'Sprint';
            assert.match(rig.status.name,new RegExp('^'+gait+'ToIdle[LR]$'));
            for(let i=0;i<fps*.3;i++)rig.update(s,1/fps,false);
            assert.ok(rig.status.name.includes('ToIdle'));
            for(let i=0;i<fps*5;i++)rig.update(s,1/fps,false);
            assert.equal(rig.status.name,'idle');
        }
    }
});


test('冲刺起跳在 30/60/120 Hz 都保留一周转身，不跨过半圈反向插值',()=>{
    const hips=bone('下半身');
    for(const fps of [30,60,120]){
        rig.reset();
        const s=createLocomotion(),dt=1/fps;
        s.speed=7.25;
        let total=0;
        const previous=hips.quaternion.clone();
        for(let i=-fps;i<fps/2;i++){
            stepLocomotion(s,{groundY:0,walkY:0,waterY:0,depth:0,pressed:i===0,held:false,speed:s.speed,dt,teleport:false});
            rig.update(s,dt,false);
            if(i>=0){
                const degrees=previous.angleTo(hips.quaternion)*180/Math.PI;
                assert.ok(degrees<80);
                total+=degrees;
            }
            previous.copy(hips.quaternion);
        }
        assert.ok(total>340 && total<380);
    }
});

// V29. Run on the real PMX so missing branches and duplicate English names
// cannot silently bind to the wrong dress panels.
const pack=p=>{
    const b=asset('src/components/columbina/'+p+'.bin');
    return b.buffer.slice(b.byteOffset,b.byteOffset+b.length);
};
const cloth=pack('player-layers');
test('衣发曲线包覆盖主动作和待机，循环首尾一致，实际存在动态关键帧',()=>{
    const decode=buf=>{
        const length=new DataView(buf).getUint32(0,true);
        return {index:JSON.parse(new TextDecoder().decode(new Uint8Array(buf,4,length-4)).replace(/\0+$/,'')),data:new Int16Array(buf,length)};
    };
    assert.ok(cloth.byteLength<760000); // 18 clips, including both sides of each stop
    {
        const {index,data}=decode(cloth);
        const clips=decode(buffer).index.clips;
        assert.equal(index.names.length,72);
        assert.equal(index.clips.length,Object.keys(clips).length);
        for(const c of index.clips){
            const stride=index.names.length*4;
            if(c.name!=='Standby')assert.equal(c.n,clips[c.name].n);
            if(['Walk','Run','Sprint','Standby'].includes(c.name)){
                assert.deepEqual(data.slice(c.start,c.start+stride),data.slice(c.start+c.n*stride,c.start+(c.n+1)*stride));
            }
            for(const name of ['HairB02_L','HairC03_R','Hem03_L','Skirt41_R','Overcoat02_L']){
                const i=index.names.indexOf(name);
                assert.ok(i>=0);
                const p=c.start+i*4;
                let change=0;
                for(let j=1;j<=c.n;j++)for(let k=0;k<4;k++)
                    change=Math.max(change,Math.abs(data[p+k]-data[p+j*stride+k]));
                assert.ok(change>5,c.name+'/'+name);
            }
        }
    }
});
test('PMX 后发分叉、披风和衣摆随动作变化，保留腿链、骨长及滑翔接管',()=>{
    const player=bindPlayerMotion(bones,buffer,cloth);
    assert.ok(player.layers);
    const tips=['左F_19_1','右F2_14_1','pf_11_4','左qd_14_1','Q_7_1','右pj_10_2'].map(bone);
    const s=createLocomotion();s.speed=4.45;
    const ranges=tips.map(()=>new Box3());
    group.position.set(0,0,0);
    for(let i=0;i<70;i++){
        model.update(.35,options);
        player.update(s,1/30,false);
        const knee=bone('左ひざ').quaternion.clone();
        const before=tips.map(b=>b.position.clone());
        const quats=tips.map(b=>b.quaternion.clone());
        player.layers.apply(0,1/30);
        for(const [j,b] of tips.entries())assert.deepEqual(b.quaternion.toArray(),quats[j].toArray());
        player.layers.apply(1,1/30);
        group.updateMatrixWorld(true);
        assert.deepEqual(knee.toArray(),bone('左ひざ').quaternion.toArray());
        for(const [j,b] of tips.entries()){
            assert.ok(Math.abs(1-b.quaternion.length())<1e-5);
            assert.ok(before[j].distanceTo(b.position)<1e-6);
            ranges[j].expandByPoint(b.getWorldPosition(v));
        }
    }
    for(const r of ranges)assert.ok(r.getSize(v).length()>.04);
    assert.equal(rig.status.layers,false);
    s.mode='swim';
    assert.equal(player.update(s,1/30,false),false);
    assert.equal(player.update(s,1/30,true),false);
});

test('实装 PMX 的双袖与手臂表面在移动、下落和各档收步中分离',()=>{
    const player=bindPlayerMotion(bones,buffer,cloth);
    assert.equal(attachSleeveSeams(mesh),20);
    assert.equal(attachSleeveSeams(mesh),0);
    const groups=mesh.geometry.groups,idx=mesh.geometry.index,geo=mesh.geometry;
    const names=bones.map(b=>b.userData.mmdBoneName);
    const skin=geo.attributes.skinIndex;
    const points=new Map(), ray=new Ray(), hit=new Vector3();
    function triangles(material,selector) {
        const group=groups.find(a=>mesh.material[a.materialIndex].name===material);
        const out=[];
        for(let j=group.start;j<group.start+group.count;j+=3) {
            const ids=[0,1,2].map(d=>idx.getX(j+d));
            if(!ids.some(i=>selector.test(names[skin.getX(i)])))continue;
            const ps=ids.map(i=>{
                if(!points.has(i))points.set(i,new Vector3());
                return points.get(i);
            });
            out.push({ps,box:new Box3(),ids});
        }
        assert.ok(out.length>700);
        return out;
    }
    const pairs=['左','右'].map(s=>({
        arm:triangles('肌',new RegExp('^'+s+'(腕|ひじ|手捩|手首|親指|人指|中指|薬指|小指)')),
        cloth:triangles('袖',new RegExp('^'+s+'x_')),
    }));
    function crosses(a,b) {
        for(let k=0;k<3;k++){
            ray.origin.copy(a[k]);
            ray.direction.subVectors(a[(k+1)%3],a[k]);
            const len=ray.direction.lengthSq();
            ray.direction.normalize();
            if(ray.intersectTriangle(b[0],b[1],b[2],false,hit)&&hit.distanceToSquared(ray.origin)<len)return true;
        }
        return false;
    }
    function audit(){
        for(const [i,p] of points)mesh.getVertexPosition(i,p);
        return pairs.map(({arm,cloth})=>{
            for(const a of arm)a.box.setFromPoints(a.ps);
            const bad=[];
            for(const c of cloth){
                c.box.setFromPoints(c.ps);
                for(const a of arm)if(c.box.intersectsBox(a.box)&&(crosses(c.ps,a.ps)||crosses(a.ps,c.ps))){
                    bad.push([names[skin.getX(c.ids[0])],names[skin.getX(a.ids[0])]]);break;
                }
            }
            return bad;
        });
    }
    const s=createLocomotion();
    const tick=()=>{
        model.update(.35,options);
        player.update(s,1/30,false);
        player.sleeves(1);
        group.updateMatrixWorld(true);
        const hits=audit().flat();
        assert.equal(hits.length,0,player.status.name+' '+JSON.stringify(hits.slice(0,4)));
    };
    for(const [speed,frames] of [[0,1],[1.55,75],[4.45,70],[7.25,65]]){
        s.speed=speed;
        for(let i=0;i<frames;i++)tick();
    }
    s.speed=4.45;
    s.contact=false;
    for(let i=0;i<48;i++){
        stepLocomotion(s,{groundY:-24,walkY:-24,waterY:-24,depth:0,pressed:false,held:false,speed:s.speed,dt:1/30,teleport:false});
        tick();
    }
    assert.equal(s.mode,'fall');
    assert.ok(player.status.air>1.2);

    group.position.y=0;
    for(const [speed,gait,cycle] of [[1.55,'Walk',75],[4.45,'Run',70],[7.25,'Sprint',65]]){
        const seen=new Set();
        for(const part of [.2,.7]){
            Object.assign(s,createLocomotion(),{speed});
            player.reset();
            for(let i=0;i<Math.round(part*cycle);i++)player.update(s,1/30,false);
            s.speed=0;
            tick();
            seen.add(player.status.name);
            for(let i=0;i<170;i++){
                tick();
                if(i%12===0)assert.ok(Math.min(...soles.map(gap))>-.005);
            }
            assert.equal(player.status.name,'idle');
        }
        assert.deepEqual(seen,new Set([gait+'ToIdleL',gait+'ToIdleR']));
    }
});


test('松开输入时不经过低速档，停步可中断，长按后双脚站定而上身仍有呼吸',()=>{
    const s=createLocomotion();
    const player=bindPlayerMotion(bones,buffer,cloth);
    const run=(speed,count,down)=>{
        s.speed=speed;
        for(let i=0;i<count;i++)player.update(s,1/60,false,down);
    };
    run(4.45,55,true);
    run(3.8,1,false);
    assert.match(player.status.name,/^RunToIdle[LR]$/);
    run(.7,12,false);
    assert.match(player.status.name,/^RunToIdle[LR]$/);
    run(1.55,1,true);
    assert.equal(player.status.name,'Walk');
    run(1.55,90,true);
    run(0,1,false);
    assert.match(player.status.name,/^WalkToIdle[LR]$/);
    s.contact=false;run(0,1,false);
    assert.equal(player.status.name,'Jump');
    s.contact=true;
    player.reset();
    run(0,1,false);
    const feet=['左足首','右足首'].map(n=>bone(n).getWorldPosition(new Vector3()));
    const spine=bone('上半身').quaternion.clone();
    run(0,120,false);
    assert.ok(spine.angleTo(bone('上半身').quaternion)>1e-4);
    for(const [i,n] of ['左足首','右足首'].entries())
        assert.ok(bone(n).getWorldPosition(new Vector3()).distanceTo(feet[i])<1e-5);
    run(0,120,false);
    assert.ok(spine.angleTo(bone('上半身').quaternion)<1e-5);
});

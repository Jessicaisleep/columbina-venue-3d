import { Quaternion, Vector3, type Bone } from 'three';
import { bindSleeves } from './sleeves.ts';
import { bindLayers } from './motionLayers.ts';
import type { Locomotion } from '../../core/world/locomotion';

type Clip = { start:number; n:number; seconds:number; contact:number[]; travel:number };
type Meta = { version:number; sole:[number,number,number][]; names:string[]; clips:Record<string,Clip> };
const smooth = (x:number) => {
    const t = Math.min(1, Math.max(0,x));
    return t*t*(3-2*t);
};
const unit = .078964289;
const landTime = .40;
const splits: Record<string, [number,number]> = {
    Jump:[19,47], JumpForWalk:[22,51], JumpForRun:[26,56], JumpForSprint:[26,58],
};

function decode(buffer:ArrayBuffer) {
    const header = new DataView(buffer).getUint32(0,true);
    const meta:Meta = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer,4,header-4)).replace(/\0+$/,''));
    const data = new Int16Array(buffer,header);
    const stride = 3+meta.names.length*4;
    const clips = meta.clips;
    if (meta.version!==2 || !meta.names.length) throw Error('Motion version');
    const required=['Standby',...['Walk','Run','Sprint'].flatMap(k=>[k,k+'ToIdleL',k+'ToIdleR']),...Object.keys(splits),'DropDown','FallToGroundL','FallToGroundRun','FallToGroundSprint'];
    for (const name of required) {
        const c=clips[name];
        if(!c || !(c.seconds>0 && c.n>0 && c.start>=0 && c.start+(c.n+1)*stride<=data.length)) throw Error('Motion clip '+name);
    }
    return {meta,data,stride,clips};
}

// The stick has a continuous range. SolveCam multiplies by radius exactly once.
export function locomotionSpeed(radius:number,slow:boolean,fast:boolean) {
    if(radius<=.1)return slow?1.55:fast?7.25:4.45;
    const r=Math.min(1,radius);
    const target=r<=.4 ? r*3.875 : r<=.8 ? 1.55+(r-.4)*7.25 : 4.45+(r-.8)*14;
    return target/r;
}

/** Source motion is in place. The controller owns X/Z, water, collision and the ballistic arc. */
export function bindPlayerMotion(bones: Bone[], buffer: ArrayBuffer, cloth?:ArrayBuffer|null) {
    let layers:ReturnType<typeof bindLayers>|undefined;
    if(cloth){
        try { layers=bindLayers(bones,cloth); }
        catch(e){ console.warn('衣摆和头发动画包不可用，保留旧次级运动',e); }
    }
    const base = decode(buffer);
    const {meta,clips,stride}=base;
    const map = new Map(bones.map(b=>[b.userData.mmdBoneName ?? b.name,b]));
    const get = (name:string) => {
        const b=map.get(name);
        if(!b) throw Error('Missing PMX joint '+name);
        return b;
    };
    const channels=meta.names.map((name,i)=>{
        const joint=get(name);
        const copy=/[左右](足|足首|ひざ)$/.test(name)?get(name+'D'):null;
        return { joint,copy,from:new Quaternion(),index:3+i*4,q:new Quaternion(),last:new Quaternion() };
    });
    const roots=['全ての親','センター','グルーブ','腰'].map(name=>{
        const b=get(name),r=b.userData.mmdRestPosition,p=b.parent!.userData.mmdRestPosition??[0,0,0];
        return {b,rest:new Vector3(r[0]-p[0],r[1]-p[1],p[2]-r[2])};
    });
    const helpers=['左','右'].flatMap(s=>['肩P','肩C','腕捩','手捩','足先EX','つま先'].map(n=>get(s+n)));
    const locks=bones.filter(b=>/^[左右]F2?_\d+_1$/.test(b.userData.mmdBoneName ?? b.name));
    const restQ=new Quaternion();
    let soften=0;
    // The legacy cloth system was tuned for running. Reduce lift on the back
    // strands for slow steps, after simulation and before the wing overlay.
    function settleHair(dt:number){
        const target=(1-smooth((status.speed-1.7)/2.6))*.48;
        soften+=(target-soften)*(1-Math.exp(-dt*10));
        if(soften<.001)return;
        for(const b of locks){
            b.quaternion.slerp(restQ,soften);
            b.updateMatrix();
        }
    }
    const p=new Vector3(),lastP=new Vector3(), a=new Quaternion(),b=new Quaternion();
    // Quaternion blends can dip below both endpoints. Check the two leg chains
    // in rig space before writing the PMX pivots, without touching world motion.
    const sole=meta.sole.map(v=>new Vector3(...v));
    const legs=['左','右'].map(side=>{
        let parent=new Vector3();
        return ['下半身',side+'足',side+'ひざ',side+'足首'].map(name=>{
            const c=channels[meta.names.indexOf(name)];
            const r=c.joint.userData.mmdRestPosition;
            const pos=new Vector3(r[0],r[1],-r[2]).multiplyScalar(unit);
            const offset=pos.clone().sub(parent);
            parent=pos;
            return {offset,q:c.q};
        });
    });
    const tmp=new Vector3();
    function clearGround(){
        let low=Infinity;
        for(const leg of legs){
            a.identity();
            let height=p.y;
            for(const link of leg){
                height+=tmp.copy(link.offset).applyQuaternion(a).y;
                a.multiply(link.q);
            }
            for(const tip of sole)low=Math.min(low,height+tmp.copy(tip).applyQuaternion(a).y);
        }
        if(low<.006)p.y+=.006-low;
    }
    function read(data:Int16Array,q:Quaternion,i:number) {
        return q.set(data[i],data[i+1],data[i+2],data[i+3]).normalize();
    }
    // One scratch pose. No typed-array slicing, keyframe allocation or interpolant per frame.
    function sample(name:string,phase:number,mix=1) {
        if(mix<=0)return;
        layers?.sample(name,name==='Standby'?clock/2%1:phase,mix);
        const {data}=base;
        const clip=clips[name], f=Math.max(0,Math.min(1,phase))*clip.n;
        const j=Math.min(clip.n-1,Math.floor(f)), t=f-j;
        const u=clip.start+j*stride, v=u+stride;
        for(let i=0;i<3;i++){
            const value=(data[u+i]+(data[v+i]-data[u+i])*t)/32767;
            p.setComponent(i,p.getComponent(i)*(1-mix)+value*mix);
        }
        for (const c of channels) {
            read(data,a,u+c.index).slerp(read(data,b,v+c.index),t);
            c.q.slerp(a,mix);
        }
    }
    const dress=bindSleeves(bones);
    let spread=0;
    function sleeves(weight:number){dress(weight,spread);}
    let phase=0, air=0, landing=-1, jump='Jump', land='FallToGroundL', soaring=false;
    let ready=false, clock=0, stopping='', elapsed=0, movingTime=0;
    // Match the actual last pose. L/R in the source names refers to different
    // parts of the stride for different gaits, so avoid an assumed phase split.
    const match=channels.filter((_,i)=>/^[左右](足|ひざ|足首)$/.test(meta.names[i]));
    function stopClip(gait:string) {
        const left=gait+'ToIdleL',right=gait+'ToIdleR';
        function distance(key:string){
            let cost=0;
            for(const c of match){
                const angle=c.last.angleTo(read(base.data,a,clips[key].start+c.index));
                cost+=angle*angle;
            }
            return cost;
        }
        return distance(left)<distance(right)?left:right;
    }
    const status={layers:!!layers,name:'idle',phase:0,speed:0,land:-1,air:0};
    function loop(name:string,weight:number) {
        const c=clips[name];
        sample(name,(phase+c.contact[0]/c.n)%1,weight);
    }
    const fromP=new Vector3();
    let transition=0, duration=0;
    function reset(){
        spread=transition=soften=clock=movingTime=elapsed=0; stopping=''; layers?.reset();
        phase=air=0; landing=-1; soaring=ready=false;
        status.name='idle';status.air=status.phase=status.speed=0;status.land=-1;
    }
    function update(s:Locomotion,dt:number,blocked:boolean,intent?:boolean) {
        if(blocked || s.mode==='swim'){reset();return false;}
        if(s.teleport) reset();
        // On release the movement controller decelerates through all slower
        // gaits. Start the authored stop immediately, without driving X/Z.
        const released=intent===false || (intent===undefined && s.speed<=.025);
        const speed=released && s.contact ? 0 : s.speed;
        const run=smooth((speed-1.9)/1.45), sprint=smooth((speed-4.95)/1.45);
        const move=smooth((speed-.025)/1.1);
        const flight=!s.contact;
        const takeoff=flight && air===0;
        if(takeoff) {
            jump=speed<.42?'Jump':speed<2.5?'JumpForWalk':speed<5.65?'JumpForRun':'JumpForSprint';
            landing=-1;
        }
        if(!flight && air>0){
            landing=0;
            land=speed<2.45?'FallToGroundL':speed<5.65?'FallToGroundRun':'FallToGroundSprint';
            phase=land==='FallToGroundSprint'?.5:0;
        } else if(landing>=0) {
            landing+=dt;
            if(landing>=landTime)landing=-1;
        }
        if(!flight)soaring=false;
        if(s.mode==='glide')soaring=true;
        clock+=dt;
        air=flight?air+dt:0;
        // Align left support without accelerating the long, floating steps.
        const cycles=(1-run)/clips.Walk.seconds+(run-sprint)/clips.Run.seconds+sprint/clips.Sprint.seconds;
        if(!flight)phase=(phase+smooth(speed/1.25)*dt*cycles)%1;
        if(flight || landing>=0 || !released){
            stopping='';
            movingTime=flight || landing>=0 || move===0?0:movingTime+dt;
        } else if(stopping){
            elapsed+=dt;
            if(elapsed>=clips[stopping].seconds)stopping='';
        } else if(ready && movingTime>=.16 && status.speed>.32 && clips[status.name+'ToIdleL']){
            stopping=stopClip(status.name);
            elapsed=0;
            movingTime=0;
        } else movingTime=0;
        sample('Standby',(clock/clips.Standby.seconds)%1);

        let name=move===0?'idle':sprint>.5?'Sprint':run>.5?'Run':'Walk';
        if(move>0) {
            if(run<1)loop('Walk',move);
            if(run>0 && sprint<1)loop('Run',run);
            if(sprint>0)loop('Sprint',sprint);
        }
        if(flight){
            if(soaring){
                name=s.mode==='glide'?'glide':'DropDown';
                sample('DropDown',Math.min(1,s.glideTime*2));
            } else {
                name=jump;
                const [peak,end]=splits[jump];
                const frame=s.vy>=0?peak*Math.max(0,1-s.vy/5.1):peak+(end-peak)*(-s.vy/5.1);
                sample(jump,frame/(clips[jump].seconds*60));
                sample('DropDown',Math.min(1,air-.65),smooth((air-.8)/.32));
            }
        } else if(landing>=0){
            name=land;
            sample(land,(landing+.037)/clips[land].seconds,1-smooth((landing-.15)/(landTime-.15)));
        }
        if(stopping){
            name=stopping;
            sample(stopping,elapsed/clips[stopping].seconds);
        }
        // Lower the loose fabric after the hands, retaining its running
        // clearance during the first part of the stop.
        const lift=stopping?1-smooth((elapsed/clips[stopping].seconds-.39)/.40):name==='idle'?0:1;
        const target=.06+.94*lift;
        spread=ready?spread+(target-spread)*(1-Math.exp(-dt*11)):target;
        // Cross-fade discontinuities only. Preserve sharp toe-off and the original accents.
        const changed=ready && status.name!==name;
        if(changed){
            duration=flight?.115:landing>=0?.082:stopping?.21:name==='idle'?.26:.17;
            transition=duration;
            fromP.copy(lastP);
            for(const c of channels)c.from.copy(c.last);
        }
        if(transition>0){
            transition=Math.max(0,transition-dt);
            const weight=smooth(transition/duration);
            p.lerp(fromP,weight);
            for(const c of channels)c.q.slerp(c.from,weight);
        }
        layers?.transition(changed,transition>0?smooth(transition/duration):0);
        if(!flight)clearGround();
        lastP.copy(p);
        for(const r of roots){
            r.b.position.copy(r.rest);
            if(r===roots[1])r.b.position.addScaledVector(p,1/unit);
            r.b.quaternion.identity();r.b.updateMatrix();
        }
        for(const helper of helpers){helper.quaternion.identity();helper.updateMatrix();}
        for(const c of channels){
            c.last.copy(c.q);
            c.joint.quaternion.copy(c.q);c.joint.updateMatrix();
            if(c.copy){c.copy.quaternion.copy(c.q);c.copy.updateMatrix();}
        }
        status.name=name;status.phase=phase;status.speed=speed;status.land=landing;status.air=air;
        ready=true;
        return true;
    }
    return {update,status,reset,settleHair,layers,sleeves};
}

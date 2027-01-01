import { Quaternion, Vector3, type Bone } from 'three';

type Range = {name:string; start:number; n:number};
type Index = {version:number; names:string[]; clips:Range[]};
function decode(buffer:ArrayBuffer) {
    const head=new DataView(buffer).getUint32(0,true);
    const index:Index=JSON.parse(new TextDecoder().decode(new Uint8Array(buffer,4,head-4)));
    const data=new Int16Array(buffer,head), stride=index.names.length*4;
    if(index.version!==1 || !stride)throw Error('Layer version');
    const clips=new Map<string,Range>();
    for(const c of index.clips){
        if(!Number.isInteger(c.n)||c.n<1||!Number.isInteger(c.start)||c.start<0||
            c.start+stride*(c.n+1)>data.length)throw Error('Layer clip '+c.name);
        clips.set(c.name,c);
    }
    return {names:index.names,clips,data,stride};
}

/** Local rotations in the PMX bind frame. Keep PMX lengths, attachment points and skin weights. */
export function bindLayers(bones:Bone[],ground:ArrayBuffer){
    const base=decode(ground);
    const tracks=base.names.map(()=>({q:new Quaternion(),from:new Quaternion(),last:new Quaternion()}));
    const map=new Map(bones.map(b=>[b.userData.mmdBoneName??b.name,b]));
    const joint=(name:string)=>{
        const b=map.get(name);
        if(!b)throw Error('Layer joint '+name);
        return b;
    };
    const track=(name:string)=>{
        const c=tracks[base.names.indexOf(name)];
        if(!c)throw Error('Layer track '+name);
        return c.q;
    };
    type Segment={bones:Bone[]; a:Quaternion; b?:Quaternion; lateral:number; share:number; weight:number};
    const groups:Segment[]=[];
    // Distribute one rotation over consecutive links. Never apply a full source
    // angle at every PMX joint. Panels share the same transform across a row.
    function part(names:string[],source:string,weight:number,div=1,other?:string,lateral=0){
        groups.push({bones:names.map(joint),a:track(source),b:other?track(other):undefined,
            lateral,share:1/div,weight});
    }
    const range=(start:number,n:number)=>Array.from({length:n},(_,i)=>i+start);
    for(const key of base.names)if(/^Hair\d/.test(key))part(['Bone_'+key],key,.83);
    for(const side of ['L','R']){
        const s=side==='L'?'左':'右';
        const row=(kind:string,start:number,count:number)=>range(start,count).map(i=>s+kind+'_'+i+'_1');
        // F2 branches from F_3. The common four links already contain A01.
        part(row('F',0,4),'HairA01_'+side,.93,4);
        for(let k=0;k<4;k++){
            part(row('F',4+k*4,4),'HairC0'+(k+1)+'_'+side,.93,4);
            part(row('F2',k*4,4),'HairB0'+(k+1)+'_'+side,.93,4);
            const front=range(3*k,3).flatMap(i=>range(0,3).map(j=>s+'pj_'+i+'_'+j));
            part(front,'Hem2'+(k+1)+'_'+side,.60,3);
        }
        // The short skirt is a closed ring. Keep most of the leg collision
        // response at the front, with more authored motion at the back.
        for(let k=0;k<2;k++){
            for(let lane=1;lane<=6;lane++){
                const col=side==='L'?lane:13-lane;
                const band=lane<3?2:lane<5?3:4;
                part(range(k*4,4).map(i=>'Q_'+i+'_'+col),'Skirt'+band+(k+1)+'_'+side,
                    band===4?.72:.36,4);
            }
        }
        // Each tail starts on the back of the skirt, not at the waist.
        for(let k=0;k<3;k++)part(row('qd',k*5,5),'Hem0'+(k+2)+'_'+side,.82,5);
    }
    for(let k=0;k<2;k++)part(range(k*4,4).map(i=>'Q_'+i+'_0'),'Skirt1'+(k+1)+'_M',.36,4);
    for(let col=0;col<7;col++){
        const side=col<3?'R':'L';
        const panel=(start:number,count:number)=>range(start,count).map(i=>'pf_'+i+'_'+col);
        part(panel(0,2),'Let31_M',.83,2);
        for(let k=0;k<4;k++){
            if(col===3 && k>=2)break;
            const count=k<2?3:2;
            part(panel([2,5,8,10][k],count),'Overcoat0'+(k+1)+'_'+side,.84,count,
                col===3?'Overcoat0'+(k+1)+'_R':'Overcoat2'+(k+1)+'_'+side,col===3?.5:Math.abs(col-3)*.13);
        }
    }
    const a=new Quaternion(),b=new Quaternion(),identity=new Quaternion();
    function sample(name:string,phase:number,mix:number){
        const clip=base.clips.get(name);
        if(!clip)return;
        const {data,stride}=base;
        const f=Math.min(1,Math.max(0,phase))*clip.n,j=Math.min(clip.n-1,Math.floor(f));
        let u=clip.start+j*stride;
        for(const c of tracks){
            a.fromArray(data,u).normalize().slerp(b.fromArray(data,u+stride).normalize(),f-j);
            c.q.slerp(a,mix);
            u+=4;
        }
    }
    function transition(start:boolean,weight:number){
        for(const t of tracks){
            if(start)t.from.copy(t.last);
            if(weight>0)t.q.slerp(t.from,weight);
            t.last.copy(t.q);
        }
    }
    // The cape and back hair share space but have different parent rotations.
    // Compare their silhouettes in head space at four depths. Move both roots
    // together, keeping the authored curl and left/right phase difference.
    const neck=joint('首'),head=joint('頭');
    const comb=['左','右'].map((s,i)=>({
        locks:range(0,19).map(k=>joint(s+'F_'+k+'_1')),
        fork:[...range(0,4).map(k=>joint(s+'F_'+k+'_1')),...range(0,15).map(k=>joint(s+'F2_'+k+'_1'))],
        panel:range(0,11).map(k=>joint('pf_'+k+'_'+(i?1:5))),
    }));
    const axis=new Vector3(1,0,0),offset=new Vector3(),point=new Vector3(),inv=new Quaternion();
    function tip(chain:Bone[],last:number){
        point.copy(chain[last].position);
        for(let i=last-1;i>=0;i--)point.applyQuaternion(chain[i].quaternion).add(chain[i].position);
        return point;
    }
    const depths=[0,2,6,10], samples=[3,6,12,18], pads=[.31,.23,.12,.08];
    let lift=0;
    function separate(dt:number,influence:number){
        inv.copy(neck.quaternion).multiply(head.quaternion).invert();
        offset.copy(head.position).applyQuaternion(neck.quaternion).add(neck.position);
        let need=0;
        for(const c of comb){
            const pivot=c.locks[0].position;
            for(let i=0;i<depths.length;i++){
                const depth=depths[i];
                const coat=tip(c.panel,depth).sub(offset).applyQuaternion(inv).sub(pivot);
                const edge=Math.atan2(-coat.z,-coat.y);
                const pad=pads[i];
                const hair=tip(c.locks,samples[i]).sub(pivot);
                const main=Math.atan2(-hair.z,-hair.y);
                const fork=tip(c.fork,samples[i]).sub(pivot);
                const split=Math.atan2(-fork.z,-fork.y);
                need=Math.max(need,edge+pad-Math.min(main,split));
            }
        }
        need=Math.min(.81,need);
        lift+=(need-lift)*(1-Math.exp(-dt*(need>lift?60:12)));
        a.setFromAxisAngle(axis,lift*influence);
        // Relax the bend below the collar so a fast turn cannot lever the ends upward.
        b.setFromAxisAngle(axis,-Math.max(0,lift-.07)*.23*influence);
        for(const c of comb){
            for(let j=5;j<=7;j++){
                c.locks[j].quaternion.premultiply(b);
                c.fork[j].quaternion.premultiply(b);
                c.locks[j].updateMatrix();
                c.fork[j].updateMatrix();
            }
            const root=c.locks[0];
            root.quaternion.premultiply(a);
            root.updateMatrix();
        }
    }
    function apply(influence:number,dt:number){
        if(influence<=0)return;
        for(const g of groups){
            a.copy(g.a);
            if(g.b)a.slerp(g.b,g.lateral);
            b.copy(identity).slerp(a,g.share);
            for(const bone of g.bones){
                bone.quaternion.slerp(b,g.weight*influence);
                bone.updateMatrix();
            }
        }
        separate(dt,influence);
    }
    return {sample,transition,apply,reset(){lift=0;}};
}

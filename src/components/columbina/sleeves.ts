import { Quaternion, Vector3, type Bone, type SkinnedMesh } from 'three';

// Only the inner seam of the sleeve has a second influence from the chest.
// Transfer that influence to its nearest sleeve column, preserving both
// weights and leaving the arm skin and the source PMX file unchanged.
export function attachSleeveSeams(mesh:SkinnedMesh){
    const {index,groups,attributes:{skinIndex}}=mesh.geometry;
    const mats=Array.isArray(mesh.material)?mesh.material:[mesh.material];
    const group=groups.find(g=>mats[g.materialIndex??0]?.name==='袖');
    if(!group||!index)return 0;
    const names=mesh.skeleton.bones.map(b=>b.userData.mmdBoneName??b.name);
    let count=0;
    for(const side of ['左','右']){
        const arm=names.indexOf(side+'腕'),anchor=names.indexOf(side+'x_0_0');
        if(anchor<0||arm<0)continue;
        for(let j=group.start;j<group.start+group.count;j++){
            const i=index.getX(j);
            if(skinIndex.getX(i)===arm && names[skinIndex.getY(i)]==='上半身2'){
                skinIndex.setY(i,anchor);
                count++;
            }
        }
    }
    if(count)skinIndex.needsUpdate=true;
    return count;
}

// The PMX sleeve is an open sheet. Its seven columns start at the upper
// arm and do not inherit the elbow, even below the cuff. Bend each row
// about the real elbow pivot, leaving the fingers and wrists untouched.
export function bindSleeves(bones:Bone[]){
    const byName=new Map(bones.map(b=>[b.userData.mmdBoneName??b.name,b]));
    const rest=(b:Bone)=>{
        const p=b.userData.mmdRestPosition;
        return new Vector3(p[0],p[1],-p[2]);
    };
    const arms=['左','右'].map(side=>{
        const elbow=byName.get(side+'ひじ')!;
        const pivot=rest(elbow);
        const sign=side==='左'?1:-1;
        const outward=new Quaternion().setFromAxisAngle(new Vector3(0,0,sign),.37);
        const rows=Array.from({length:13},(_,i)=>{
            const links=Array.from({length:7},(_,j)=>{
                const bone=byName.get(side+'x_'+i+'_'+j)!;
                const home=rest(bone),parent=rest(bone.parent as Bone);
                // PMX units. Give the outer arc ~2 cm of room and fan out
                // the front/back edges by up to 1.6 cm on either side.
                const offset=new Vector3(sign*.674,.739,0).multiplyScalar(.215);
                offset.z=-.035+(j-3)*.053;
                return {bone,lever:home.sub(pivot).add(offset),
                    origin:pivot.clone().sub(parent).sub(i?offset:new Vector3())};
            });
            return {links,loose:Math.max(0,i-6)*.006,flare:new Quaternion().slerp(outward,[0,0,0,.18,.56,.82,.94,1][i]??1),bend:[0,0,.12,.52,.92,1][i]??1};
        });
        return {elbow,rows};
    });
    const prev=new Quaternion(),current=new Quaternion(),local=new Quaternion();
    const p=new Vector3();
    const flare=new Quaternion();
    return (weight:number,spread=1)=>{
        if(weight<=0)return;
        for(const arm of arms){
            prev.identity();
            for(const row of arm.rows){
                flare.identity().slerp(row.flare,spread);
                current.identity().slerp(arm.elbow.quaternion,row.bend).multiply(flare);
                // Difference between two adjacent rotations about the same pivot.
                local.copy(prev).invert().multiply(current);
                for(const link of row.links){
                    const {bone,lever,origin}=link;
                    p.copy(lever).applyQuaternion(local).add(origin);
                    bone.position.lerp(p,weight);
                    // Keep a bounded amount of simulated drag only at the cuff.
                    const slack=row.loose ? row.loose/Math.max(.25,bone.quaternion.angleTo(local)) : 0;
                    bone.quaternion.slerp(local,weight*(1-slack));
                    bone.updateMatrix();
                }
                prev.copy(current);
            }
        }
    };
}

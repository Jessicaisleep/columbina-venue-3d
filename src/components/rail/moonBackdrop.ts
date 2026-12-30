import * as T from 'three/webgpu';
import { cameraPosition, float, mix, positionLocal, positionWorld, smoothstep, texture, uniform, vec2, vec3 } from 'three/tsl';
import { landing, sisters } from '../../core/world/moonVoyage';
import { MOON_LAYER } from '../../core/world/moonPanel';

// 入场视线穿过两位女神之间，背景正面和镜头取相同方位。
export const arrivalView = { x: -1.39, y: 1.36, z: 4.7 } as const;

// 固定在月台外的切平面。沿平面任一点距坛心都至少为 radius，走动有真实视差。
export function createMoonBackdrop() {
    const root = new T.Group();
    root.name = '三月女神 · 悬庭';
    const plane = new T.PlaneGeometry();
    const loader = new T.TextureLoader();
    const materials: T.Material[] = [];
    const maps: T.Texture[] = [];
    const player = uniform(new T.Vector2());
    const floor = new T.CircleGeometry(33, 80);

    let disposed = false;

    function load(url: string, ready: (map: T.Texture<HTMLImageElement>) => void) {
        const map = loader.load(url, texture => {
            if (disposed) return;
            ready(texture);
            // App 保留透明物的遍历顺序。固定先画冰面，再画遗迹。
            root.children.sort((a,b) => a.renderOrder - b.renderOrder);
        }, undefined, () => console.warn('月台贴图未加载', url));
        map.colorSpace = T.SRGBColorSpace;
        maps.push(map);
        return map;
    }
    const bearing = Math.atan2(-arrivalView.x, arrivalView.z);
    const sx = Math.sin(bearing), cz = Math.cos(bearing);
    const distance = landing.radius + 5, height = 20.2, base = -.12;
    const width = uniform(1), ready = uniform(0);
    const facade = load('/moon-sisters/rotunda.webp', map => {
        const mat = new T.MeshBasicMaterial({ map, transparent:true, depthWrite:false,
            fog:false, toneMapped:false });
        materials.push(mat);
        const mesh = new T.Mesh(plane, mat);
        width.value = height * map.image.width / map.image.height;
        mesh.position.set(sx*distance, base + height/2, -cz*distance);
        mesh.rotation.y = -bearing;
        mesh.scale.set(width.value, height, 1);
        mesh.layers.set(MOON_LAYER);
        mesh.renderOrder = -8;
        mesh.name = '悬庭 · 正面遗迹';
        root.add(mesh);
        ready.value = 1;
    });
    load('/moon-sisters/ice.webp', map => {
        map.wrapS = map.wrapT = T.MirroredRepeatWrapping;
        map.anisotropy = 8;
        const mat = new T.MeshBasicNodeMaterial({ fog:false, toneMapped:false, transparent:true });
        const pos = vec2(positionLocal.x, positionLocal.y.negate());
        const radius = pos.length();
        const coords = vec2(pos.x.mul(.94).add(pos.y.mul(.34)),pos.y.mul(.94).sub(pos.x.mul(.34)));
        const ice = texture(map, coords.mul(vec2(.172,.152)).add(vec2(.35,.72))).rgb;
        // 沿冰面反射视线与正殿平面求交。只复用同一张遗迹贴图，不再绘制一遍场景。
        const ray = positionWorld.sub(cameraPosition);
        const normal = vec2(sx,-cz), tangent = vec2(cz,sx);
        const towards = ray.xz.dot(normal);
        const remaining = pos.dot(normal).negate().add(distance);
        const t = remaining.div(towards.max(.001)).max(0);
        const u = pos.add(ray.xz.mul(t)).dot(tangent).div(width).add(.5);
        const v = ray.y.negate().mul(t).sub(.015+base).div(height);
        const ripple = ice.g.sub(.54).mul(.014);
        const reflected = texture(facade,vec2(u.add(ripple),v.add(ripple.mul(.55)))).bias(float(1.1));
        const strength = smoothstep(0,1,towards).mul(smoothstep(0,.8,remaining))
            .mul(reflected.a).mul(ready).mul(.24);
        const pool = ice.mul(mix(vec3(.79,1.04,1.18),vec3(.38,.61,.82),smoothstep(3,15,radius)));
        const sheen = mix(pool,reflected.rgb.mul(vec3(.98,1.14,1.35)),strength);
        const fog = mix(sheen,vec3(.05,.12,.22),smoothstep(12,27,radius));
        mat.opacityNode = smoothstep(16,31,radius).oneMinus();
        // 角色阴影沿冰面投向右后方，不用额外的阴影贴图。
        function shade(center: T.Node) {
            const d = pos.sub(center);
            const soft = d.sub(vec2(.42,-.14)).mul(vec2(.8,2.4));
            const foot = d.mul(vec2(2.2,3.7));
            return smoothstep(0,1,soft.dot(soft)).mul(.43)
                .add(smoothstep(0,1,foot.dot(foot)).mul(.34)).add(.23);
        }
        let light = shade(player.sub(vec2(0,.14)));
        for (const s of sisters) light = light.mul(shade(vec2(s.x,s.z)));
        mat.colorNode = fog.mul(light);
        materials.push(mat);
        const mesh = new T.Mesh(floor, mat);
        mesh.renderOrder = -9;
        mesh.rotation.x = -Math.PI/2;
        mesh.position.y = -.015;
        mesh.layers.set(MOON_LAYER);
        mesh.name = '悬庭 · 月光冰面';
        root.add(mesh);
    });
    return {
        root,
        track(x: number, z: number) {
            player.value.set(x,z);
        },
        dispose() {
            disposed = true;
            root.removeFromParent();
            for (const mat of materials) mat.dispose();
            for (const map of maps) map.dispose();

            floor.dispose();
            plane.dispose();
        },
    };
}

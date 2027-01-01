# 哥伦比娅生日会 · 3D 会场

[进入会场](https://jessicaisleep.github.io/columbina-venue-3d/) · [素材说明与署名](ASSETS.txt)

在月夜草原寄出邀请函，完成来宾委托，搭乘霜月环线和月亮船，最后回到会场共庆生日。推荐使用支持 WebGPU 的浏览器，手机请横屏。首次进入需加载模型和纹理。

**仅代码开源，素材不在开源范围内。** 代码遵循 [MIT 许可](LICENSE)。模型、动作、插画、贴图、音频、字体等权利归各自权利人所有，按原许可使用。此为独立的非官方同人会场，未包含生日会主站和其他游戏。

V31 更新了待机、走跑、冲刺、左右脚收步、跳跃与落地，调整了头发、衣摆和袖管。游泳和风之翼沿用原有动作。三月女神空间保留破碎遗迹。月台使用纯黑天幕和固定光照，冰面可见遗迹倒影。

## 操作

WASD 跑步，按住 V 慢走，按住 Shift 冲刺，F 互动，M 打开地图。空格跳跃，在空中再次按空格展开或收起风之翼。手机使用屏幕摇杆和动作按钮。

## 本地开发

V31 使用 React 19、Three.js r182、React Three Fiber 9 和 Vite 7。基于 [False Earth](README-upstream-falseearth.md) 开发。

`main` 保存会场代码、回归测试和构建所需的运行素材。`gh-pages` 仅用于部署静态站点，其中的运行素材不随源码授权。离线原件、开发存档及素材 ZIP 不入库。

本版已包含 `public/`、`src/assets/`、`build/flightMesh.json` 和 `src/components/columbina/` 下的 `player-motion.bin`、`player-layers.bin`。两个动作包同样属于素材，适用原素材许可。克隆后可直接使用 Node.js 24 和 pnpm 11.28.5 构建，无需另行解压素材包。

```sh
pnpm install --frozen-lockfile
pnpm run typecheck
pnpm test
pnpm dev
```

`pnpm build` 供独立域名根目录使用。`pnpm build:pages` 为本项目子路径构建。发布时把 ASSETS.txt 和 LICENSE 复制到 dist，添加空的 .nojekyll，仅发布 dist 中的文件。更改仓库名时同步修改 build:pages 的 --base。

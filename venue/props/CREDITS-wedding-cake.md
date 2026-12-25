# 素材署名 — 三层婚礼蛋糕（宴会桌心大蛋糕）

| 项 | 内容 |
| --- | --- |
| 文件 | `Wedding_Cake_3tier_CCBY3.glb`（本项目改名；原文件名同） |
| 原始标题 | **Wedding Cake**（"Cake decorating in Blocks"） |
| 作者 | **Don Carson**（Poly Pizza 用户 `Don Carson`） |
| 来源 | Poly Pizza，模型页 PublicID `1LjHOTWn4mc`，ResourceID `c9440e15-3320-4f3d-9e3e-2dd76030693b` |
| 许可 | **CC-BY 3.0**（知识共享 署名 3.0）⇒ **必须署名作者**，允许商用与修改 |
| 上传日期 | 2018-04-08 |
| 规模 | 16,032 三角面、8 个材质、0 张贴图（纯 baseColorFactor），38,462 顶点 |
| 获取日期 | 2026-10-20（来源副本现归档于 `公用区/素材/道具/glb/`；运行副本仍在本目录） |

## 本项目中的用法

- 摆在宴会**圆桌桌心**，缩放到**总高 1.55 m**（≈ 角色身高），见
  `src/components/venue/Banquet.tsx` 的蛋糕段：`const s = CAKE_H / 1.967;`
  与 `c.position.y = 0.955 * s;`（模型原始 `minY = −0.955`，必须先抬到底面贴桌面，
  否则整个蛋糕会陷进桌板 0.75 m）。
- 材质无贴图 ⇒ `prepMaterials()` 走 `emissive.copy(color)` 分支；自发光强度
  `CAKE_EMIS = 0.26`（`?bemis_cake=` 可调）。婚礼蛋糕是纯色花卉款，**本身没有烛火**，
  任务要求的烛光由桌心那圈 `candle_wood` 道具承担（`EMIS × 2.4`）。
- 如需替换：保持同名覆盖即可，但要重新用 `_tools/glb_bbox.py` 量 `minY` 与原始高度，
  并同步改 `Banquet.tsx` 里的 `1.967` / `0.955` 两个数。

## 旁边的圆桌素材

- `table_round.glb` —— Poly Haven **CC0**，原名 `round_wooden_table_01`（1K 贴图版），
  无需署名；本项目非等比放大到直径 3.4 m、高 0.78 m。

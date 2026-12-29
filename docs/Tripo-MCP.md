# PAXALLAX 3.2 · Tripo 3D & MCP

[English](#english) · [调用示例 / Examples](#examples)

## 直接在建模面板操作

1. 打开工程，点左边 **建模 → Tripo 3D → 设置连接**。按账号选择国际站或中国大陆，粘贴对应的 Tripo OpenAPI Key，点「保存并验证」。各区单独保存，切换区域时已提交的任务仍属于原区域。密钥只在软件设置里填写。[Tripo 身份验证](https://developers.tripo3d.ai/en/docs/authentication)
2. 用「文字建模」或「图片建模」生成模型。也可选工程中的模型做「骨骼检查」，确认适合绑定后选「自动绑定」。如需在软件中调整动作，优先使用带骨架和动作的 GLB。[生成模型](https://developers.tripo3d.ai/en/docs/generation-text-to-model/standard) · [图片建模](https://developers.tripo3d.ai/en/docs/generation-image-to-model/standard) · [检查](https://developers.tripo3d.ai/en/docs/animations-rig-check)
3. 提交前核对服务区域、输入、来源和选项。**点「确认提交到 Tripo」才会上传素材和提交任务，可能消耗点数。** 暂停查询、关闭面板或撤销本地编辑都无法取消云端任务。连接验证和查询余额也会访问服务。网络中断且不确定是否已提交时，先核查开发者后台，避免重复提交。
4. 绑定完成后从该任务选「动作」，选择行走、跑步、跳跃等，按需开启原地动作。动作迁移需要已绑定的任务编号。点任务旁的「导入」，在当前合成新增模型图层。选骨骼后即可在时间轴上改姿势。不同骨架支持的动作有所不同。[自动绑定](https://developers.tripo3d.ai/en/docs/animations-rig) · [动作迁移](https://developers.tripo3d.ai/en/docs/animations-retarget)
5. 「任务」列表可刷新，重开软件后也可粘贴云端任务编号查询。请在云端结果过期前导入 GLB。移动到另一台机器时，用「打包工程」收集素材。[任务查询](https://developers.tripo3d.ai/en/docs/task-query)

本版接收 PNG、JPG、JPEG 参考图，最大 20 MiB。可上传 GLB、FBX、OBJ 模型，最大 150 MiB。仅上传所选单个文件，建议使用内嵌纹理的 GLB。下载模型上限 256 MiB。服务端仍会独立校验。密钥由 Windows 当前用户加密，保存在应用数据目录下的 Connections，工程文件和 MCP 工具响应均不包含密钥。已下载文件保存在 Tripo 子目录。只把有权发送的素材交给外部服务。

## 让助手建模

**本机建模与动画编辑不需要 Tripo 账号。** 打开「AI 剪辑助手 → 接口与 MCP → 本机 MCP 工具服务」，在可信的客户端使用「复制 MCP 配置」提供的本机地址和访问令牌。该令牌允许客户端操作当前工程，请勿分享，关闭服务即可停止外部客户端访问。内置聊天使用单独配置的 AI 接口，发送提示词前请确认服务商和内容。

可直接对助手说「创建一个金属立方体，让它在前 48 帧转一圈。」「读出当前角色骨骼，把左前臂从第 0 帧到第 18 帧缓慢抬高。」「用选中的参考图拟一份 Tripo 建模请求，等我核对。」

| 工具 | 作用 |
| --- | --- |
| `model_create` | 新建基本体，或按工程中的模型素材 ID 新建模型层 |
| `model_inspect` | 读尺寸、材质、部件、骨骼、动作片段。传入 faceOffset 查询面和顶点 |
| `model_edit` | 调整外形、贴图、材质、变形和破碎。传入 part 可单改一处材质 |
| `model_mesh` | 移动顶点或挤出选面。拓扑改变后重新查询索引 |
| `model_animate` | 一次添加一组位置、旋转、破碎、骨骼姿势和动作播放设置，支持撤销 |
| `tripo_request` | 拟定云任务并返回本机 jobId，须在软件中确认 |
| `tripo_status` | 查看确认、云端处理、下载和导入状态。省略 jobId 可查看本区记录 |
| `tripo_import` | 把已完成的 GLB 导入新图层。正在下载时等待结果，已有图层时复用该图层 |

## English

Open **Modeling → Tripo 3D** in a project. Set your region and save your [Tripo OpenAPI key](https://developers.tripo3d.ai/en/docs/authentication) in the connection panel. Windows protects keys for the current user, separately by region. Keep keys out of prompts. Verification and balance checks contact the service.

Create a model from a prompt or picture, or select a model in the project. Review each request before confirming. Confirmation sends the selected input to Tripo and can spend credits. If a request times out, check your provider dashboard before retrying. Pausing status checks and undoing local edits do not cancel paid work. This build accepts PNG/JPEG images up to 20 MiB and single GLB/FBX/OBJ files up to 150 MiB. Use self-contained GLBs for textures. GLB downloads are limited to 256 MiB.

Check the skeleton, rig the model and apply motion to the rigged task. Choose Import to add a GLB as a new layer. Select joints to refine their keys on the timeline. If you restart the app, refresh the history or look up the remote task ID. Download results before expiry and package the project before moving it.

For local modeling, use the AI assistant connection panel and copy the MCP configuration to a trusted client. The loopback token grants access to the current project. Keep it private. Local primitives, mesh edits and rig keyframes need no Tripo key. The optional chat provider has its own settings.

## Examples

示例只展示传给各工具的 JSON 参数。先调用 `get_project` 确认当前合成、帧数和素材 ID。用返回的真实编号替换示例值。时间从第 0 帧开始。网格与骨骼编号应从 `model_inspect` 获取。

Use the following JSON objects as tool arguments. Read the active composition with `get_project` first. Substitute IDs from responses, including bone and clip indices from `model_inspect`. Time uses zero-based composition frames.

**model_create**

```json
{"kind":"cube","name":"Orbit","properties":{"position":[960,540,0],"fill":"#c5bdbe","metallic":78,"roughness":24}}
```

**model_animate**

```json
{"layerId":"LAYER_ID","keys":[{"frame":0,"property":"ry","value":0,"ease":"ease"},{"frame":48,"property":"ry","value":360}]}
```

**model_inspect**　查看导入的角色 / Inspect a rigged layer

```json
{"layerId":"RIG_LAYER_ID","boneOffset":0,"boneLimit":80}
```

**model_animate**　角色姿势 / Pose offsets in local degrees

```json
{"layerId":"RIG_LAYER_ID","playback":{"clip":0,"mode":"loop","inPlace":true,"speed":0.8},"poses":[{"bone":7,"frame":0,"rotation":[0,0,0],"ease":"ease"},{"bone":7,"frame":18,"rotation":[0,0,32]}]}
```

**tripo_request**　等待用户在软件中确认 / Wait for in-app approval

```json
{"action":"text","prompt":"A small brushed metal mechanical iris on a tripod","material":"pbr","faceLimit":40000}
```

**tripo_status**　查询本机编号 / Query a local job ID

```json
{"jobId":"LOCAL_JOB_ID","refresh":true}
```

**tripo_import**　下载完成后检查 layerId / Check for layerId when the download finishes

```json
{"jobId":"LOCAL_JOB_ID"}
```

`jobId` 是本机记录，`taskId` 是云端任务编号。后续绑定或动作任务使用云端编号。如返回 `importing`，稍后再调用 `tripo_status`，无需重新提交。

Use the remote `taskId` for rigging and motion requests. The local `jobId` identifies a record in PAXALLAX. When `importing` is true, query `tripo_status` later.

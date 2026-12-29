# Direct3D 11 直放 / Direct playback

[English](#english)

## 使用方法

1. 打开 Windows 桌面版，按 **Ctrl+,**，在「外观与工作区」里打开 **DirectX 11**。这个开关默认开启。
2. 回到合成的单摄像机视图。画面下方的「预览精度」选 **直放**，按空格播放。合成以原尺寸绘制，适合窗口只影响监看大小。
3. 在左上角 **PAXALLAX → 预览缓存** 查看设备。暂停和编辑时，工作区会回到可直接操作的画布。若驱动不兼容，可关闭 DirectX 11，在相同的时间点和尺寸下对照。

直放只为已经到达的时间点请求合成画面。不会为未来时间生成预览帧或蓝色缓存条。解码压缩视频可能要读取参考画面，光流、运动模糊需要当前帧的采样，音频也需要设备缓冲。全、1/2、1/4、RAM 预览和局部回看保留自己的缓存设置。

## 怎样绘制一帧

- [播放时钟](../src/direct-display.mjs)决定本次需要的画面。静止段可以复用已显示的画面。声音播放时优先跟随音轨，来不及显示的画面可能被跳过。
- [工作线程](../src/dx/encode-worker.mjs)使用共用的图层和特效逻辑计算当前姿态，写入一块有大小限制的共享内存。依赖本地绘制、网格贴图等主界面资源的场景可由主线程准备指令。
- [Windows 宿主](../native/NativePreview.cs)管理显示窗口和任务生命周期。[C++ 渲染器](../native/gpu/renderer.cpp)在显卡上管理纹理、深度、混合、光照、特效和呈现。受支持的单路 H.264 还会尝试在设备上处理视频，按时间戳确认目标帧。颜色、裁剪、输入或设备不符合条件时沿用兼容输入。
- 第一次上传大图时继续显示当前画布。若渲染回执长时间未返回，独立工作线程路径可暂时用画布绘制当前帧。迟到的回执失去显示权，避免暂停、跳转或换工程后覆盖新画面。
- 需要辅助线、透明底、多视图、放大裁切和某些特殊输入时，软件可改用 WebGL 2。导出保留原有渲染与编码流程。DirectX 11 和 MP4 的 NVENC 编码分别设置。

## 实测结果与限制

2026 年 12 月 28 日，Windows x64，NVIDIA GeForce RTX 5060 Laptop GPU。使用本地测试视频，目标为 60 fps。下表统计测试窗口观察到的画面更新，无法测量屏幕物理扫描。每段都在原尺寸下进行。四段均未观察到请求未来合成帧或出现零散缓存条。

| 负载 | 尺寸 | 请求帧数 | 平均 fps | 95% 更新间隔不超过 | 最长间隔 |
| --- | --- | ---: | ---: | ---: | ---: |
| 90 项连续调色 | 3840 × 2160 | 360 | 59.92 | 21.0 ms | 32 ms |
| 1,000 层时间轴，200 项调色，滚动并切换面板 | 1920 × 1080 | 420 | 59.61 | 26.5 ms | 43 ms |
| 24 项风格效果 | 1920 × 1080 | 240 | 59.97 | 20.5 ms | 28 ms |
| 1,700 个粒子，4 次运动模糊采样 | 1920 × 1080 | 240 | 59.82 | 20.9 ms | 41 ms |

千层测试中，999 条短字幕沿时间轴分布。画面上仅显示当前区间的字幕。符合条件的连续调色会合并执行。上述结果不能推算成同样数量的光流、发光或三维模型也能实时播放。

**高负载复测。** 另一轮中观察到系统显卡占用超过 90%。风格与粒子两段分别只有 25.48 和 24.01 fps，最长画面间隔分别为 3.36 和 5.76 秒。同期界面定时器的最大间隔分别为 23.9 和 28.5 ms。定时器只能表示界面线程能处理事件，无法证明每一帧都已显示。满负载、着色器首次使用、定位长视频和复杂补帧仍可能产生停顿。

**画质复核。** 在同一显卡上对照原渲染器，685 个特效的静帧测试有 679 个逐像素相同，另 6 个的最大差异为一个 8 位通道的 1 个色阶。1080p 和 4K 视频各对照 22 个时间点，包含倒回和跳转，最大差异为 1 个色阶。静帧对照不能覆盖所有素材和动画组合。

## English

In the Windows editor, press **Ctrl+,** and enable **DirectX 11** under **Appearance & workspace**. Choose **Direct** below the single camera viewer and press Space. **PAXALLAX → Preview cache** shows the adapter. To compare the same shot using the compatibility renderer, switch off DirectX 11. Viewer zoom only affects how the composition is displayed.

Direct playback requests full-size composition frames as their time arrives. It does not prepare a run of future frames or draw a cache bar. Decoding may require reference pictures, motion effects need samples and audio has a device buffer. Cached preview modes, RAM preview and review ranges keep their own settings.

The [frame worker](../src/dx/encode-worker.mjs) builds commands in shared memory. The [desktop host](../native/NativePreview.cs) owns the presentation window. The [C++ renderer](../native/gpu/renderer.cpp) manages GPU resources, runs compiled HLSL and presents each picture. A compatible single H.264 stream can use the [in-device video path](../native/gpu/avc.h). Editing, overlays, multi-view, unsupported scenes and export retain the WebGL 2 path. NVENC is a separate export setting.

The table above reports observed viewer updates on one RTX 5060 Laptop GPU at a 60 fps target. The rows cover 4K with 90 color operations, a 1,000-layer timeline with 200 color operations, 24 stylized effects and 1,700 particles with four shutter samples. The captions occur at different times. Adjacent color operations can share GPU passes. With high GPU contention the last two scenes fell to 25.48 and 24.01 fps. A responsive event loop cannot guarantee smooth display when the device is saturated.

In 685 still-image effect checks, 679 matched pixel for pixel. The other six differed by at most one 8-bit channel level. At 22 timestamps each for HD and 4K, including seeks, the maximum difference was one level. These tests cover specific inputs and hardware.

## 验证命令 / Verification

在 Windows 项目根目录执行。测试宿主使用独立目录。请勿分发测试程序。

Run these commands in a Windows checkout. The test host uses an isolated folder. Keep it out of release builds.

```powershell
npm run desktop -- -Test
powershell -NoProfile -ExecutionPolicy Bypass -File tests/dx-native.ps1
powershell -NoProfile -ExecutionPolicy Bypass -File tests/dx-native.ps1 -Script dx-effects.js -Seconds 240
powershell -NoProfile -ExecutionPolicy Bypass -File tests/dx-native.ps1 -Script dx-playback.js
powershell -NoProfile -ExecutionPolicy Bypass -File tests/autosave-native.ps1
```

这些命令检查原生绘制、特效像素差、暂停和切换、迟到帧以及自动保存。上表使用额外的本地测试媒体和性能记录，运行这些命令不会生成同一张表。

These commands test drawing, effect pixels, transport changes, delayed responses and auto-save. The timing table uses additional local test footage and instrumentation.

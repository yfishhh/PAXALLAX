# Building PAXALLAX 3.2

[English](#english) · [简体中文](#中文) · [Home](../README.md)

## English

Use Windows x64, Windows PowerShell 5.1, the 64-bit .NET Framework 4.8 C# compiler, Node.js 24 with npm and the Microsoft Edge WebView2 Runtime. The renderer needs WebGL 2. Run commands at the repository root. Paths in the examples are relative to the checkout.

```powershell
npm ci
npm run desktop
.\PAXALLAX3.2\PAXALLAX3.2.exe
```

The desktop script builds the React UI, fetches and verifies WebView2 SDK 1.0.4402.50 from NuGet, then compiles the Windows host. Keep the entire output folder together. For an offline build, place the matching NuGet package at `build\webview2.zip` and provide an npm cache containing the locked packages. The SDK hash is in [desktop.ps1](../tools/desktop.ps1). A web-only `npm run build` updates UI files. It cannot create the native host.

### Direct3D preview

The desktop build calls [gpu.ps1](../tools/gpu.ps1) by default. It installs Zig 0.13.0 under `build/rig-tools`, uses the version of `@webgpu/glslang` pinned in [tools/dx](../tools/dx), and verifies the SPIRV-Cross source archive for tag `vulkan-sdk-1.4.304.0`. The first build compiles the shader tools and Direct3D module. Allow several minutes. Subsequent builds reuse matching outputs.

For a clean machine without internet access, also provision the npm cache for those tools and place the verified source archive at `build/gpu-tools/SPIRV-Cross-vulkan-sdk-1.4.304.0.zip`. For a minimal build, run `npm run desktop -- -SkipDirectX` in a clean checkout. Skipping the build leaves an existing `PaxRender.dll` untouched. Keep `ui/dx-worker.js` and the native module from the same build. See [preview tests](Direct3D-preview.md).

### Optional components

| Option | Source and purpose |
| --- | --- |
| `-EncoderDir` | Local FFmpeg distribution with `bin\ffmpeg.exe`, `bin\ffprobe.exe`, any required DLLs in `bin` and `LICENSE.txt` at its root. Used for export, audio inspection and conversion. For H.264/AAC export use a build supporting libx264 and AAC. NVENC also needs compatible NVIDIA hardware and drivers. |
| `-Speech` | Fetches a checked whisper.cpp runtime and speech model for local transcription. |
| `-Matte` | Builds the optional foreground extraction helper with the dependencies in [matte.ps1](../tools/matte.ps1). |
| `-Motion` | Requires the four graphs below. Builds the motion helper and installs ONNX Runtime with DirectML. |
| `-Depth` | Includes the motion helper and needs the depth graph below. |
| `-Full` | All optional components. Supply the encoder directory and prepare both sets of graphs first. |

Place your FFmpeg package in `build\ffmpeg` to use these examples. The full build and the individual options install into the same local directory. Model and binary downloads can be large. The native helper scripts install Zig 0.13.0 under `build\rig-tools` as needed. Check [third-party terms](../THIRD_PARTY.md) before distributing a build.

```powershell
npm run desktop -- -EncoderDir .\build\ffmpeg
npm run desktop -- -Full -EncoderDir .\build\ffmpeg
```

### Checks

```powershell
npm test
npm run test:31
npm run test:32
npm run test:locale
npm run test:rig
npm run test:render
node tests/source-picker-ui.mjs
node tests/source-list-ui.mjs
node tests/editor-changes-ui.mjs
```

Rendering checks launch a headless local Edge instance. Set `$env:EDGE_PATH` if it is installed in a different directory. The rendering test builds the test UI, draws synthetic scenes and compares RGBA values against the reference path. The editor checks use that build to verify source replacement, a list of 2,500 candidates, layer and keyframe selection, undo and the bilingual interface. To test the native desktop components, first build a test host. The test host and scripts work in isolated folders under `build`. Do not distribute the test build.

```powershell
npm run desktop -- -Test -EncoderDir .\build\ffmpeg
powershell -NoProfile -ExecutionPolicy Bypass -File tests\audio-monitor-native.ps1
powershell -NoProfile -ExecutionPolicy Bypass -File tests\curve-presets-native.ps1
powershell -NoProfile -ExecutionPolicy Bypass -File tests\source-native.ps1
powershell -NoProfile -ExecutionPolicy Bypass -File tests\package-native.ps1
powershell -NoProfile -ExecutionPolicy Bypass -File tests\autosave-native.ps1
```

The source test creates two short H.264 clips with FFmpeg. It keeps the playhead fixed, replaces the video from Properties and reads back the Direct3D texture after three rounds of undo and redo. The package test moves a collected project and opens it again. The auto-save test waits for a real one-minute interval and simulates an external change. See [Direct3D playback](Direct3D-preview.md) for the effect comparisons.

## 中文

使用 Windows x64、Windows PowerShell 5.1、.NET Framework 4.8 的 64 位 C# 编译器、Node.js 24、npm 和 Microsoft Edge WebView2 运行时。渲染器需要 WebGL 2。下列命令均在仓库根目录运行。

```powershell
npm ci
npm run desktop
.\PAXALLAX3.2\PAXALLAX3.2.exe
```

桌面构建脚本会先打包界面，从 NuGet 下载并校验 WebView2 SDK 1.0.4402.50，然后编译 Windows 主程序。运行和移动软件时请保留完整目录。离线构建需将对应的 NuGet 包存放在 `build\webview2.zip`，并准备好锁定版本的 npm 缓存。SDK 校验值见 [desktop.ps1](../tools/desktop.ps1)。单独执行 `npm run build` 只会更新界面。

### Direct3D 预览

桌面构建默认调用 [gpu.ps1](../tools/gpu.ps1)。它在 `build/rig-tools` 安装 Zig 0.13.0，使用 [tools/dx](../tools/dx) 锁定的 `@webgpu/glslang`，下载并校验 SPIRV-Cross 的 `vulkan-sdk-1.4.304.0` 源码。首次编译工具和原生渲染模块需要几分钟。后续构建会复用输入与校验值都匹配的结果。

全新环境离线编译还需准备上述工具的 npm 缓存，把已校验的源码压缩包放在 `build/gpu-tools/SPIRV-Cross-vulkan-sdk-1.4.304.0.zip`。如果只需要兼容版，可在全新目录运行 `npm run desktop -- -SkipDirectX`。这个选项会保留已有的 `PaxRender.dll`。请配套使用同一版本的 `ui/dx-worker.js` 和原生模块。详见[直放验证方法](Direct3D-preview.md)。

### 按需安装组件

| 参数 | 用途和准备工作 |
| --- | --- |
| `-EncoderDir` | 指向 FFmpeg 目录，用于导出、分析音频和转码。目录中需有 `bin\ffmpeg.exe`、`bin\ffprobe.exe`、对应的 DLL 和根目录的 `LICENSE.txt`。H.264/AAC 导出需支持 libx264 和 AAC。NVENC 另需兼容的 NVIDIA 硬件和驱动。 |
| `-Speech` | 下载并校验 whisper.cpp 运行时和本地语音识别模型。 |
| `-Matte` | 按 [matte.ps1](../tools/matte.ps1) 获取依赖并构建前景提取工具。 |
| `-Motion` | 准备下方四份补帧模型后，构建运动估计工具并安装带 DirectML 的 ONNX Runtime。 |
| `-Depth` | 包含运动估计组件，还需要下方的深度模型。 |
| `-Full` | 安装所有可选组件。请先准备编码器和两组模型。 |

将 FFmpeg 放到 `build\ffmpeg` 后，可选下面对应的命令。可选组件会补充到本机构建目录。首次构建需要联网，部分模型较大，工具脚本会按需在 `build\rig-tools` 里安装 Zig 0.13.0。再分发前请核对[第三方许可](../THIRD_PARTY.md)。

```powershell
npm run desktop -- -EncoderDir .\build\ffmpeg
npm run desktop -- -Full -EncoderDir .\build\ffmpeg
```

### 验证

运行 `npm test` 检查基础逻辑，运行 `npm run test:locale` 检查界面翻译，运行 `npm run test:rig` 检查骨架。运行 `npm run test:render` 会在无界面 Edge 中逐像素对照合成结果。如果浏览器使用其他安装位置，请先指定 `$env:EDGE_PATH`。上文 [Checks](#checks) 里的界面测试复用渲染测试生成的界面，检查双语素材选择、2,500 项长列表、图层复制、关键帧选择和撤销。桌面测试覆盖本机音频、曲线预设、同帧替换视频、打包工程迁移和自动保存。视频测试用 FFmpeg 生成两个短片，固定播放头，换源后撤销和重做三轮，每次读回 Direct3D 纹理。自动保存测试会实际等待一分钟并模拟外部修改。测试程序仅用于开发，勿作为正式版分发。

## Optional graphs · 可选模型

**Motion / 补帧** · Obtain `RIFEv4.26_0921.zip` from the [pinned RIFE revision](https://huggingface.co/hzwer/RIFE/tree/01fdc7e97404120c243c3ea7b427046e5dc7643e). Save the original ZIP under `build`. Keep it compressed. Use a Python environment with NumPy 2.2.6 and ONNX 1.19.1. The converter checks the source digest and reads tensor data locally.

将以上版本的原始压缩包放到 `build`，无需解压。使用安装了 NumPy 2.2.6 和 ONNX 1.19.1 的 Python 环境运行以下命令。转换器校验原始压缩包并在本地读取权重。

SHA-256 `1fa9b9cda3d9b8c3e301359e2595960902f97bf926c08598b0e9957a3f3f760e`

```powershell
$weights = 'build\RIFEv4.26_0921.zip'
python tools/slow-model.py $weights tools/motion/motion.onnx
python tools/slow-model.py $weights tools/motion/motion-gpu.onnx --packed
python tools/slow-model.py $weights tools/motion/motion-features.onnx --packed --part features
python tools/slow-model.py $weights tools/motion/motion-flow.onnx --packed --part flow
```

**Depth / 深度图** · Save [Depth Anything V2 Small ONNX](https://huggingface.co/onnx-community/depth-anything-v2-small/resolve/4472b7362082ad9968fee890ca0f1e5aca36b93d/onnx/model.onnx) as `tools/depth/depth-v2-small.onnx`. 将该文件按此名称放到指定路径。桌面构建脚本会验证模型校验值。

SHA-256 `afb6a5c28f3b6bf1618c6e43f02073ef9dfdc70e937502d51603e57b0a1df10c`


## 3.1 verification · 验证

Run `npm run test:31` from the project root to build the test UI and exercise the six new tools, the combined PSD and motion workflow, and the offline guide with synthetic assets. The Windows tests below use an isolated test host built with `-Test`. The moving-video test also needs a local FFmpeg encoder, supplied via `-EncoderDir` when building the test host.

在项目根目录执行 `npm run test:31`，可验证六项功能、分层 PSD 与动画组合操作及离线图解。以下本机测试需先用 `-Test` 构建隔离测试程序。视频测试需要在构建时指定 `-EncoderDir`，用本机 FFmpeg 生成测试片段。

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File tests/dx-native.ps1 -Script native31.js
powershell -NoProfile -ExecutionPolicy Bypass -File tests/dx-native.ps1 -Script native31-video.js -Media
powershell -NoProfile -ExecutionPolicy Bypass -File tests/dx-native.ps1 -Script native31-bench.js
```

## Verify 3.2 · 验证 3.2

Use `npm run test:32` for the 2D character rig, camera, controller, vector, template and localization tests, the integrated workflow and the offline guide. The browser checks require Microsoft Edge or Chromium. The demo files come from the tests. They do not populate the user library.

For the Windows rendering tests, provide an FFmpeg directory with bin, ffmpeg.exe and ffprobe.exe under bin, shared DLLs and LICENSE.txt at the root. Set the path in the current PowerShell session. Keep the DirectX renderer enabled and install the toolchain described above. The scripts use isolated profiles.

```powershell
$env:PAXALLAX_ENCODER_DIR = 'C:\Tools\FFmpeg'
npm run test:32:native
```

The paired 3.2.0 desktop release uses the pax3 build with the separate FFmpeg-Corresponding-Source.zip. The build script checks the encoder files before copying version-specific license notices. Supply the appropriate notices and sources if you distribute a different build.

安装依赖后，执行 `npm run test:32` 测试包括 2D 人物布控在内的六项工具、组合操作、双语界面和离线图解。上面的 Windows 测试需要本机 DirectX 构建环境、WebView2 和 FFmpeg，编码器目录需包含 bin 与 LICENSE.txt。示例路径应指向自己的编码器。测试使用单独的配置目录。完整发行版的编码组件配套源码另见 FFmpeg-Corresponding-Source.zip。

To regenerate the offline guide after changing the UI, build the test app and run both language passes. For the last argument to the guide builder, use the path printed by the queue test under build/32. The checked-in guide uses the minified desktop UI.
如需重新生成图解，先运行桌面测试，把下方最后一个路径换成队列测试输出的目录。发行包所附图解取自正式界面。

```powershell
node tools/build.mjs --stage
node tests/pv32-workflow.mjs build/distribution/PAXALLAX3.2
node tests/pv32-workflow.mjs build/distribution/PAXALLAX3.2 en
node tests/figure32-ui.mjs build/distribution/PAXALLAX3.2
node tests/figure32-ui.mjs build/distribution/PAXALLAX3.2 en
node tools/guide32.mjs build/32/portable build/32/native-XXXXXXXX
node tests/guide32.mjs
```


### Character rig checks · 人物布控验证

Run `node --test tests/figure32.test.mjs` for IK, alpha fit, pose transfer, animation curves and project validation. After `node tools/build.mjs --test`, run `node tests/figure32-ui.mjs` and `node tests/figure32-render.mjs` to exercise the editor and compare the rendered joint positions. The native suite compares the WebGL and Direct3D renderers and measures the moving wrist in a decoded ProRes 4444 file. With FFmpeg on PATH, `node tools/figure32-preview.mjs` regenerates the silent README animation from the synthetic cutout.

`node --test tests/figure32.test.mjs` 覆盖关节求解、透明轮廓、姿势适配、动作曲线与工程校验。运行 `node tools/build.mjs --test` 后，再运行 `node tests/figure32-ui.mjs` 和 `node tests/figure32-render.mjs` 验证界面和关节位置。桌面测试对比两种渲染后端，并从导出的 ProRes 4444 中解码测量手腕位置。将 FFmpeg 加入 PATH 后，运行 `node tools/figure32-preview.mjs` 可使用测试立绘重新生成首页的无声演示。

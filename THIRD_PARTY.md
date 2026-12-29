# Third-party software · 第三方组件

The [PAXALLAX license](LICENSE) covers the project's original material. Each dependency retains its own terms. The source tree contains no personal projects, session data, third-party movie or audio files, FFmpeg binaries or model weights.

[软件许可](LICENSE.zh-CN.md)适用于项目原创内容。依赖保留各自授权。源码仓库没有个人工程、会话记录、第三方音视频、FFmpeg 可执行文件或模型权重。

## Windows x64 release · Windows x64 完整版

The [3.0 portable ZIP](https://github.com/yfishhh/PAXALLAX/releases/tag/v3.0.0) includes the optional local runtimes and models listed below. See `licenses/CREDITS.txt` inside the ZIP for their origins and notices. The editor launches FFmpeg and FFprobe as separate processes. This build of [FFmpeg at 9fc8c785e2](https://github.com/FFmpeg/FFmpeg/commit/9fc8c785e2747c87121ec28f8f10ceab0562384b) is distributed under GPL-3.0-or-later. Its [corresponding source and build scripts](https://github.com/yfishhh/PAXALLAX/releases/download/v3.0.0/FFmpeg-Corresponding-Source.zip) include the sources for x264, dav1d, zlib and the NVIDIA codec headers.

[3.0 完整版](https://github.com/yfishhh/PAXALLAX/releases/tag/v3.0.0)包含下方列出的本地运行库和模型，来源及许可见压缩包内的 `licenses/CREDITS.txt`。编辑器通过独立进程调用 FFmpeg 和 FFprobe。随附的 FFmpeg 构建按 GPL 第 3 版或更高版本分发。[对应源码与构建脚本](https://github.com/yfishhh/PAXALLAX/releases/download/v3.0.0/FFmpeg-Corresponding-Source.zip)包含 FFmpeg、x264、dav1d、zlib 和 NVIDIA 编解码头文件。第三方组件保留各自的许可。

## Files in the repository · 仓库内的文件

- [ufbx](https://github.com/ufbx/ufbx) v0.25.0, revision `29903ab594e6c569e41ec1bf683aff23a5356116`. The FBX reader in `tools/ufbx` and its contribution to `src/fbx.wasm` use the MIT option in the [upstream license](tools/ufbx/LICENSE). The C bridge and source build are in `tools/fbx-bridge.c` and `tools/build-fbx.ps1`.
- The small GLB and FBX fixtures are exports of the mesh, skeleton and animation defined by [the fixture generator](tests/rig-fixture.py). The absolute source filename was removed from the FBX metadata. The effect cards in `src/fx3/library.pxt` are generated from a procedural chart by [the card generator](tools/library-cards.mjs).

## Build dependencies · 构建依赖

The lockfile pins the dependency tree. The desktop build copies runtime notices to its `licenses` directory. Check that directory and any additional components before sharing builds.

构建依赖版本以锁文件为准。构建时会将运行时许可复制到程序的 `licenses` 目录。重新分发前请核对该目录及你加入的其他组件。

| Component | Version | License or notice |
| --- | --- | --- |
| React, React DOM, Scheduler | 19.3.1, 19.3.1, 0.28.0 | MIT |
| Lucide React | 0.561.0 | ISC and included icon notices |
| Planck | 1.5.1 | MIT |
| MP4Box.js | 2.6.0 | BSD-3-Clause |
| esbuild | 0.27.7 | MIT |
| resvg-js | 2.6.2 | MPL-2.0 |
| Playwright Core | 1.66.1 | Apache-2.0 |
| Microsoft Edge WebView2 SDK | 1.0.4402.50 | Microsoft license and notices in the NuGet package |
| Zig toolchain (build only) | 0.13.0 | Toolchain and runtime library notices in the Zig distribution |
| @webgpu/glslang (build only) | 0.0.15 | [glslang licenses](https://github.com/KhronosGroup/glslang/blob/main/LICENSE.txt) |
| SPIRV-Cross (build only) | vulkan-sdk-1.4.304.0 | [Apache-2.0 and project notices](https://github.com/KhronosGroup/SPIRV-Cross/blob/vulkan-sdk-1.4.304.0/LICENSE) |

The renderer build uses the system HLSL compiler. The shader tools stay under `build`. The Windows application loads its own `PaxRender.dll` and the Direct3D, DXGI and Media Foundation components available on Windows.

渲染器构建使用系统的 HLSL 编译器，着色器构建工具留在 `build` 下。软件运行时加载自身的 `PaxRender.dll` 及 Windows 提供的 Direct3D、DXGI 和 Media Foundation 组件。

## Optional components · 可选组件

The default source build omits the components below. Build scripts verify pinned assets and copy upstream notices for the corresponding optional features. You are responsible for the terms applying to any binaries and models you add or redistribute.

以下内容不包含在默认源码构建中。可选功能脚本对指定组件校验摘要并复制上游声明。自行加入或分发二进制文件及模型时，需遵守其适用条款。

- [Whisper](https://github.com/openai/whisper) and [whisper.cpp](https://github.com/ggml-org/whisper.cpp) for offline captions. See `tools/voice.ps1`.
- [SlimSAM](https://github.com/czg1225/SlimSAM) and [ONNX Runtime](https://github.com/microsoft/onnxruntime) for interactive masks. See `tools/matte.ps1`.
- [Practical-RIFE](https://github.com/hzwer/Practical-RIFE) for motion fields, [MIT notice](tools/motion/Practical-RIFE.txt). The conversion tool reads the published model data. It does not execute upstream model code.
- [Depth Anything V2 Small](https://github.com/DepthAnything/Depth-Anything-V2) for relative depth, [Apache-2.0](tools/depth/Apache-2.0.txt).
- Microsoft ONNX Runtime DirectML 1.24.4 and Microsoft.AI.DirectML 1.15.4 for optional Windows acceleration. The installation script copies the corresponding license and third-party notices.
- [FFmpeg and FFprobe](https://ffmpeg.org/legal.html) are invoked as separate command-line tools. Licenses and redistribution requirements depend on the build you supply. If you distribute them, provide the appropriate license, build information and corresponding source as required for that build.


## PSD reader · PSD 分层读取

The 3.1 desktop UI locally bundles ag-psd 34.4.1 (MIT), base64-js 1.5.1 (MIT) and pako 2.1.0 (MIT and Zlib). The build copies their notices into the licenses folder alongside the editor. See [credits](docs/组件与许可.txt) and the pinned npm lockfile.

3.1 在本机工作线程中读取 PSD。打包时保留 ag-psd、base64-js、pako 和 zlib 的原始声明，详见[组件与许可](docs/组件与许可.txt)。


## 3.2 vector geometry · 矢量轮廓

The release bundles polygon-clipping 0.15.7 (MIT), splaytree 3.2.4 (MIT) and robust-predicates 3.0.3 (Unlicense). The build copies the original notices into the desktop licenses folder.

矢量布尔运算涉及的三项组件及随附声明见 [组件与许可](docs/组件与许可.txt)。

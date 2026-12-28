# PAXALLAX 3.0

[简体中文](README.zh-CN.md) · [Quick start](docs/Quick-start.txt) · [Build on Windows](docs/BUILD.md) · [License](LICENSE)

PAXALLAX is a Windows x64 editor for music videos, lyric animation and motion graphics. Time a title to a beat, link its easing to a camera move, then nest the shot in a longer edit. The interface is available in English and Simplified Chinese.

![Local fracture on a procedural model, with a draggable impact radius and keyframe tracks](docs/fracture-local.png)

## Build and launch

Use Windows PowerShell with Node.js 24, npm, .NET Framework 4.8 and the Microsoft Edge WebView2 Runtime.

```powershell
git clone https://github.com/yfishhh/PAXALLAX.git
Set-Location PAXALLAX
npm ci
npm run desktop
.\PAXALLAX3.0\PAXALLAX3.0.exe
```

This builds the editor and downloads the pinned WebView2 SDK. **Movie export, media conversion and waveform analysis need FFmpeg and FFprobe.** See the [build guide](docs/BUILD.md) for the encoder, speech recognition, matting, motion interpolation and depth components. Their binaries and model weights are separate downloads.

On Home, open **偏好设置 → 外观与工作区 → 界面语言 → English**. Create a project, import your footage and press **Space** to play. Press **F1** for the command list.

## Try a shot

| Task | Controls |
| --- | --- |
| Edit easing across layers | Select layers, press **U**, box-select adjacent keys across tracks, then press **F3**. Turn on linked editing and drag a handle in the value or speed graph. |
| Reuse motion | **Ctrl+Alt+C** copies easing. Select another range and press **Ctrl+Alt+V** to keep its times and values. **Shift+F3** opens the curve library. |
| Set an impact | Select a mesh in Modeling and press **D**. Use **P** to pick a point on its surface. Drag the ring, then press **I** to key fracture progress. |
| Composite footage | Combine masks and track mattes with nested shots, 3D cameras, lights, particles and null objects. Use the separate tracking, grading and depth workspaces for fine adjustments. |

[View the curve editor](docs/curve-library.png). Fracture uses procedural pieces. Complex meshes can use surface fragments. Shards do not simulate collisions with each other.

## Preview

In a single camera view choose **Direct** for composition-resolution playback on demand. It requests the current picture without automatically building future timeline frames. Large media still needs decoding and GPU memory. Slow frames may be skipped to stay with sound. Choose **Full**, **1/2** or **1/4** in the cache group for repeated review. The blue line shows cached ranges. Preview settings do not set the export size.

## Development

The React interface and WebGL 2 renderer live in [src](src). The C# host in [native](native) handles files, local media and encoding. Run `npm test` for unit tests and `npm run test:render` for pixel comparisons in Edge. [Build instructions](docs/BUILD.md) include language and skeleton checks.

## License

PAXALLAX is **source-available** under the [PAXALLAX Source License 1.0](LICENSE). You may make and sell videos, accept commissions and monetize your work. You may study, modify and share the software free of charge under the license. Selling the software or modified builds, bundling it with paid products, or offering its functionality as a commercial service requires separate written permission. [Third-party components](THIRD_PARTY.md) keep their own licenses.

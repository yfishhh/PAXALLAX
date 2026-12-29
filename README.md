# PAXALLAX 3.2

[**Download the full Windows x64 build**](https://github.com/yfishhh/PAXALLAX/releases/download/v3.2.0/PAXALLAX3.2-Windows-x64.zip)　·　[Release notes and checksums](https://github.com/yfishhh/PAXALLAX/releases/tag/v3.2.0)　·　[English guide](docs/3.2.md#english)　·　[简体中文](README.zh-CN.md)

PAXALLAX is a Windows editor for **music videos, animated lyrics and motion graphics**. Give a cutout a two-beat wave as the chorus starts and move a camera in along a curved rail. Text, footage, 2D characters and 3D models share a timeline.

![Character rig and rendered wave and stepping motion in PAXALLAX 3.2](docs/character-rig.gif)

*Four seconds from one transparent image. The left view overlays the solved joints. The right shows the editor’s render. The diamonds mark the motion keys.*

## Animate a cutout

1. Import a transparent character image. Select it in the timeline and open **Props → Character Rig**. The same tool is available by right-clicking an image, video or precomp layer.
2. Choose **Full body** for 16 joints or **Upper body** for 10. The initial fit uses the cutout’s alpha outline. For an off-center subject, choose **Draw bounds**. Align the joints, holding Shift to move both sides. Drag the diamond to move the rig or Alt-drag it to adjust only the pelvis.
3. Click **Start posing**. Move to the next beat and drag a wrist or ankle. Two-bone inverse kinematics bends the limb. To make a knee bend, turn on **Pin feet** and lower the pelvis. **Key pose** records the entire rig.
4. Under **Generate motion**, choose Wave, Nod, Breathe, Weight shift or, for a full rig, Step in place. Set the strength and frame count or click **2 beats** to follow the project tempo. Insert the keys, then press **U** to show the animated tracks and refine their curves.
5. Save up to 32 poses per layer in the **Pose library**. Paste scales the pose to the new bone lengths. Full and upper body rigs share just the joints they have in common. Mirror a pose, reset it or rotate individual joints as you go.

Use one rig per layer. A bounding box helps place joints. For group shots, crossing limbs or a busy background, isolate the subject or separate the artwork into layers first. Your keyframes drive video rigs. Add free Puppet pins for hair or clothing.

[See the rig and timeline](docs/puppet-2d-en.png) · [Detailed instructions](docs/3.2.md#2d-character-rig) · [Download the bilingual offline guide](https://github.com/yfishhh/PAXALLAX/releases/download/v3.2.0/3.2-Guide.html)

## More in 3.2

| Shot | How to build it |
| --- | --- |
| Push along a curve and cut to a second camera on a beat | Draw a rail in camera properties. Edit the progress curve, handheld motion, focus target and cut timing. |
| Tighten letter spacing and increase particle density during a zoom | Add a control slider to a null and map one value to several properties. Use a camera parent for the spatial motion. |
| Morph an outline, animate dashes and wrap lyrics around an arc | Edit contours with vector animation and Boolean operations. Use Motion to place letters, layers or emitters along the path. |
| Reuse a shot for a different track | Save and insert shots under Presets → Shot templates. Replace text and media, then retime by tempo or beat count. |
| Keep editing while the previous shot renders | Press **Ctrl+M → Add to render queue**. Each job saves a snapshot of the composition. Keep the app running and the original media available. After quitting, retry unfinished jobs from the beginning. |

Coming from 3.0? This build also includes [all six 3.1 tools](docs/3.1.md#english). Profile a frame and freeze a precomp, organize layer folders, import and refresh layered PSDs, add free Puppet pins, keyframe individual characters and drive animation with Beat Link. Press **F1 → New in 3.2** to find commands. Open `3.2-Guide.html` in the portable folder for six chapters, 34 bilingual screenshots and an interactive camera exercise.

## 3.0 overview video

**Every Beat · 每一拍**　2 min · Chinese titles, music and sound effects · [Download the 1080p60 film](https://github.com/yfishhh/PAXALLAX/releases/download/v3.0.0/PAXALLAX-3.0-Every-Beat-1080p60.mp4)

https://github.com/user-attachments/assets/9643d350-c5d3-4bbc-a80d-8df246dca3e3

## Run the portable edition

[Download the complete ZIP](https://github.com/yfishhh/PAXALLAX/releases/download/v3.2.0/PAXALLAX3.2-Windows-x64.zip), extract the whole folder, then run `PAXALLAX3.2.exe`. Keep the files together. The package includes the Direct3D 11 renderer, FFmpeg, and local models for captions, foreground selection, slow motion and depth. You can skip the build steps below.

Use **Windows x64** with [.NET Framework 4.8](https://dotnet.microsoft.com/en-us/download/dotnet-framework/net48), [WebView2 Runtime](https://developer.microsoft.com/en-us/microsoft-edge/webview2/#download-section) and a WebGL 2 graphics driver. The local model tools also need the [Visual C++ v14 x64 runtime](https://aka.ms/vc14/vc_redist.x64.exe).

**Upgrading.** Save and quit the previous editor first. Versions share local preferences, media libraries and recovery data. Use **Ctrl+Shift+S** to keep a copy of an older project before adding new animation data. The [3.0 release](https://github.com/yfishhh/PAXALLAX/releases/tag/v3.0.0) remains available.

To switch to English, open **偏好设置 → 外观与工作区 → 界面语言**. Press **F1** for shortcuts.

[Try the ORBIT title](#inside-orbit) · [Find a tool](#find-a-tool) · [Playback](#playback) · [Build from source](#build-on-windows) · [License](#license)

## Build on Windows

To build from source, add Git, Node.js 24 with npm and Windows PowerShell 5.1 to the requirements above. The default build leaves out the optional components included in the portable ZIP.

```powershell
git clone https://github.com/yfishhh/PAXALLAX.git
Set-Location PAXALLAX
npm ci
npm run desktop
.\PAXALLAX3.2\PAXALLAX3.2.exe
```

The first build verifies the WebView2 SDK from NuGet, installs the pinned shader tools and builds the C++ Direct3D 11 renderer. On a clean build, use `npm run desktop -- -SkipDirectX` for a WebGL-only build. [Build details](docs/BUILD.md) cover required downloads and offline use.

| What you want to do | What you need |
| --- | --- |
| Open ORBIT and edit text, shapes, keyframes and cameras | The base build above |
| Export video, convert footage or analyze audio | FFmpeg and FFprobe via [`-EncoderDir`](docs/BUILD.md#english) |
| Transcribe song vocals or extract a foreground | `-Speech` for transcription and `-Matte` for foreground extraction |
| Interpolate slow motion or estimate depth | [Model files](docs/BUILD.md#optional-graphs--可选模型) and the `-Motion` or `-Depth` build option |

For video export, prepare an FFmpeg distribution containing `bin\ffmpeg.exe`, `bin\ffprobe.exe`, any required DLLs and a root `LICENSE.txt`. Close the app and run `npm run desktop -- -EncoderDir .\build\ffmpeg` from the repository root, substituting the path to your distribution. See the [build guide](docs/BUILD.md#english) for optional components and offline builds.

## Inside ORBIT

![ORBIT motion study. A point of light traces an ellipse as the letters draw together over an eclipse and drift apart again.](docs/orbit.webp)

**ORBIT**　4 seconds · 24 fps · 17 layers · 144 keyframes · 8 markers. This silent loop is shown at 960 × 540. Generate the editable 1920 × 1080 project below to change the words, retime the entrance or turn individual layers off.

Run this command at the repository root. On the home screen choose **Open project** and select `build\ORBIT.pvx`.

```powershell
node tools/orbit.mjs
```

The [generator](tools/orbit.mjs) uses the editor’s own layer and keyframe functions. No media files or model downloads are needed. It uses the system fonts Arial and Arial Black. Font substitution can change the letter spacing. The script stops if the file already exists. Run `node tools/orbit.mjs build/Orbit-02.pvx` for a second copy.

| Frames, starting at 0 | What happens | Try this |
| --- | --- | --- |
| 0 → 24 | Tracking closes from 80 px to 5 px while the title scales from 84% to 100%. | Select `ORBIT` and press **U**. Move the tracking key at frame 24 to frame 12. The letters now close a beat earlier. |
| 8 → 24 | The subtitle starts fading in eight frames after the title. | Move just the first key of the fade. Compare both lines arriving together with the staggered entrance. |
| 24 → 72 | The title slowly grows as a point of light circles the eclipse. | Hide `Eclipse` to reveal the light source. Toggle Deep glow on `Corona` to see how it softens the rim. |
| 72 → 95 | The letters spread out and the two lines fade away at different times. | Switch the final opacity segment between Hold and Ease to compare a cut with a fade. |

**Edit two layers together.** Select the two text layers at the top and press **U**. Start in empty track space, drag a box over adjacent keys on both layers, then press **F3**. The value graph shows tracking and opacity. Switch to the speed graph to see when each changes fastest. Enable **Link curves** and drag a handle to edit both curves.

![ORBIT at frame 40 in the English interface. The Effects browser is on the left, the two value graphs are below the viewer and Custom curves is open on the right.](docs/curve-library-en.png)

**Reuse the timing.** Select both endpoints of one segment and press **Ctrl+Alt+C**. Select the destination keys and press **Ctrl+Alt+V**. Their times and values stay in place. Press **Shift+F3** to enter control points or save a preset for another project. The first tracking segment in ORBIT uses `0.18, 0.85, 0.28, 1`.

## Cut a shot to music

1. **Set up the composition.** Create a project and choose its size, frame rate and length. Press **Ctrl+I** to import music and footage you have permission to use. Drag both onto the timeline. Right-click the footage layer to fit or mirror it. Save the `.pvx` project with **Ctrl+S**.
2. **Pick the cuts.** Select the audio track and press **Shift+M**. Audition the waveform. Start with **Downbeats only**, adjust sensitivity and minimum spacing, then click **Apply**. Strong hits are estimates, so listen back and use **M** to add or remove markers. Analyze again after trimming or retiming the audio.
3. **Animate the type.** Press **Shift+A** to add text or a null. Key position and scale. Drag the parent links from several titles to the same null to move them as a group. Choose **Downbeats** on a particle layer to fire bursts on the same accents.
4. **Assemble the shot.** Select a group of layers and press **Ctrl+Shift+C** to precompose them. Add a camera, lights and an adjustment layer in the parent composition. Search effects with **Ctrl+Space**. Set the work area with **B** and **N**, press **Space** to play, then use the arrow keys to step through the cut.
5. **Deliver.** Press **Ctrl+M** and check the size, frame rate, range and **Mix audio**. Choose MP4 for a finished video. For transparency, hide any opaque background layers and enable **Alpha channel** with ProRes 4444 MOV or a current-frame PNG. MP4 does not preserve alpha.

## Find a tool

| Area | Things to try |
| --- | --- |
| Timeline and Props | Arrange layers with parent links, nulls and nested compositions. X, Y and Z share a position key. Use Linear, Hold, Ease, expressions and a nine-point anchor selector. Blend modes live in Props. |
| Media and sound | Keep imported files in a project or reuse your own media and sound libraries across projects. **Record voiceover** captures a microphone track. **Song captions** transcribes an existing recording or aligns supplied lyrics. |
| Type and shapes | New text stays still until you animate it. Apply a preset, split characters, edit paths, trim strokes and create arrays with Repeater. Select an image layer to paint over it in Canvas. |
| Masks and mattes | Create a centered circular or square mask, drive visibility with a track matte or right-click footage for **Screen key**. For complex edges, mark the foreground, track it and correct individual frames with a brush. |
| Time controls | **Ctrl+Alt+T** opens time remapping. A rising segment plays forward, a flat one holds and a falling one reverses. Try Posterize time, Slow motion, per-layer motion blur or the independent Pixel motion blur effect. |
| Space and cameras | Drag a 3D layer along an axis. Aim a one-node camera by rotation or point a two-node camera at a target. Adjust focal length, depth of field, lights and the X, Y and Z spread of particles. Check spacing in multiple views. |
| Model and physics | Edit geometry, materials and textures on separate model layers. Import rigged FBX and GLB files with animation and key bones on the timeline. The 2D physics tools support joints, force fields and baking. |
| Track | Choose planar tracking, 2D tracking, a camera solve or stabilization. Open **Applied** to edit existing planar tracks and stabilization results. Check the reference points before attaching a title or a null. Review occlusions and cuts in shorter sections. |
| Color and Depth | Open **Color** on the left for grading and presets. **Depth** displays relative distance with white near and black far. Sample, paint or fill the map, then use it for focus pulls, fog, parallax or a matte. |
| Effects and workspace | Browse by category, star frequently used effects or preview them on your current frame. Right-click the top bar to choose up to eight shortcuts. Change bindings under **Preferences → Keyboard shortcuts**. In Model, press **Shift+F1**. |

### Break just one part of a model

![A local fracture in the modeling workspace, with the impact ring on the model and progress keys on the timeline](docs/fracture-local.png)

Select an object in **Model**, press **D** and use **P** to pick a point on its surface. Drag the ring to set the radius. Choose a piece count and seed, press **I** to key the starting progress, move forward and change the progress. **Global** affects the entire mesh. **Reassemble** brings the pieces back.

You can animate the impact point, radius, travel, rotation and gravity. Dense geometry may split into surface patches with open edges. Pieces do not collide with each other. Export a video or a static GLB of the current pose. Turn off fracture before exporting a skeletal animation as GLB.

## Project and timeline shortcuts

| Task | Steps |
| --- | --- |
| Save changes automatically | Press **Ctrl+,** and turn on **Auto-save project** under **Appearance & workspace**. The default is off. Set a whole number from 1 to 120 minutes, initially 5. Use **Ctrl+S** once to give a new project a file. Recovery drafts remain available when auto-save is off. |
| Reuse a group of layers | Ctrl-click or Shift-click rows, press **Ctrl+C**, move the playhead, then **Ctrl+V**. The earliest layer starts at the playhead. Timing and internal parenting and matte links move together. Undo once to remove the pasted group. |
| Copy keys instead | Drag a box over the keys. Highlighted keys take precedence. Click a layer row to switch back to layers. |
| Replace footage | Select an unlocked layer and open **Properties → Replace source**. Search project media, presets or your library and double-click a source. You can also **Alt**-drag onto the row or viewer. Timing, dimensions, transforms, masks, effects and keys stay intact. Other layers using the original source stay unchanged. |
| Rotate individual tiles | Put **Motion tile** first in the effect stack. **Rotate each tile** keeps the centers fixed. **Rotate the grid** turns the entire pattern. |
| Switch to 2D | Turn off 3D to edit X, Y and planar rotation. Turn it back on to restore the depth and 3D rotation tracks. |

**Choosing a source** · Use the arrow keys and Enter, or press Esc to cancel. For a remapped video choose another video. Audio layers can use **My sound effects**. The picker hides precomps that would create a cycle. Mesh and rig edits require compatible geometry or bones. To revisit an applied stabilization or planar track, open **Track → Applied** and choose the layer.

## Playback

Direct playback in the single camera view prefers **Direct3D 11**. Check the adapter under **PAXALLAX → Preview cache**. **Preferences → Appearance & workspace → DirectX 11** controls this path. Editing overlays, multi-view, unsupported inputs and export keep the compatible renderer. See [Direct3D playback and validation](docs/Direct3D-preview.md).

Use **Preview detail** below the viewer. The readout shows the actual render size while paused and recent fps during playback. Both options preserve the project frame rate and export size.

| When to use it | Choose | How it behaves |
| --- | --- | --- |
| Check title edges or start a camera move immediately | **Direct** | In a single composition camera view, each frame renders at composition size. The editor does not pre-render future composition frames. Video decoding, interpolation and motion blur can still need neighboring source frames for the current image. |
| Loop a demanding section | **Cache → Full, 1/2 or 1/4** | These sizes are relative to the viewer. **Full** changes with the window size. Mark a range with **B / N**, then press **0** to prepare it. The blue bar shows which frames are ready. |

Direct follows the soundtrack and may skip late preview frames to stay in time. Silent playback shows frames in order by default and may slow down. To check timing at normal speed, click the size or fps readout and turn on **Keep speed when silent**. Pause and step through a cut for frame-by-frame inspection.

## Common questions

**How do I move a project to another machine?** Choose **PAXALLAX → Collect project…** and pick a destination. The editor creates a new folder with a `.pvx` file, a `Media` directory and a `Media.sha256` list. Copy that entire folder and open the collected `.pvx`. Install the same fonts on the destination computer. If you later import more footage, collect the project again before moving it. Your original files stay in place. Other items in your sound library and curve presets remain local.

**Why is audio or transparency missing from the export?** Check the audio layers and **Mix audio**. Muting the viewer only affects monitoring. For transparency, choose a format with an alpha channel and make sure an opaque background is not covering the transparent area.

**Does GPU compositing mean hardware encoding is enabled?** GPU compositing and video encoding are separate steps. MP4 uses x264 by default. Selecting NVIDIA NVENC runs a local compatibility check. If it fails the editor falls back to x264. The completion dialog reports the encoder used.

**How do I reset the workspace or center an object?** Press **Ctrl+Alt+0** to restore the layout. Press **Ctrl+Alt+Home** to center the anchor on the content, then **Ctrl+Home** to center the object in the frame.

See the [quick start](docs/Quick-start.txt) or the [Chinese manual](docs/快速上手.txt). To [report a problem](https://github.com/yfishhh/PAXALLAX/issues), include steps to reproduce it, composition size and frame rate, the playback setting, GPU model and a screenshot with private details removed.

## Development and checks

### Languages and source map

| Language or format | Role | Start here |
| --- | --- | --- |
| JavaScript, JSX and CSS | React draws the editor. JavaScript handles project state, keyframes, curve editing and preview timing. | [App](src/app.jsx) · [Project](src/project.mjs) · [Timeline](src/timeline.jsx) · [Curves](src/graph.jsx) |
| C++17 and HLSL | Direct3D 11 allocates textures, applies shaders, draws geometry and presents the current preview frame. | [Device](native/gpu/renderer.cpp) · [Video input](native/gpu/avc.h) · [HLSL](native/gpu/display.hlsl) · [Frame worker](src/dx/encode-worker.mjs) |
| JavaScript and GLSL ES | The same effect sources feed the offline HLSL build and the WebGL 2 rendering path. | [Renderer](src/renderer.mjs) · [Lighting](src/lighting-shader.mjs) · [Color](src/grade-shader.mjs) |
| C# | The .NET Framework 4.8 host embeds WebView2, handles local files and coordinates FFmpeg export. | [Windows host](native/App.cs) · [Media shelf](native/MediaShelf.cs) · [Encoder](native/Encoder.cs) |
| C and WebAssembly | Native helpers handle interpolation, depth estimation and foreground extraction. A separate FBX bridge and ufbx compile to WebAssembly. | [Motion](tools/motion-engine.c) · [Depth](tools/depth-engine.c) · [Matte](tools/matte-engine.c) · [FBX](tools/fbx-bridge.c) |
| PowerShell and Python | PowerShell builds the desktop app and invokes Zig to compile C and C++. Python prepares optional motion models and rig test data. | [Desktop build](tools/desktop.ps1) · [FBX build](tools/build-fbx.ps1) · [Model converter](tools/slow-model.py) · [Rig fixtures](tests/rig-fixture.py) |

To follow a frame from the timeline to the screen, start at the [Direct clock](src/direct-clock.mjs) or the [cache scheduler](src/preview-scheduler.mjs), then follow the [preview engine](src/preview-engine.jsx) into the renderer. The [tests](tests) cover project behavior, rigs and compositing.

### Run the checks

```powershell
npm test
npm run test:locale
npm run test:rig
npm run test:32
npm run test:render
```

The last check renders synthetic scenes in headless Edge and compares RGBA values pixel by pixel. The [build guide](docs/BUILD.md#checks) also covers native audio and curve preset tests.

The [rig solver](src/figure.mjs) and [alpha fitting](src/figure-fit.mjs) are separate from the [controls](src/figure-panel.jsx). Both renderers use the same [puppet mesh](src/puppet-draw.mjs). See [3.2 verification](docs/BUILD.md#verify-32--验证-32) for the Windows queue and GPU comparisons.

## License

**You may take paid commissions, make commercial videos, sell finished work and monetize your channel.** Studios may use and modify PAXALLAX internally. You do not need to credit PAXALLAX in your work. You remain responsible for rights to music, fonts and other media you use.

The source is available under the [PAXALLAX Source License 1.0](LICENSE). Keep the copyright and license notices and identify changes when sharing free copies. Selling or renting the software, bundling it with a paid product or charging for access to a hosted editor or rendering API requires prior written permission. See the [Chinese translation](LICENSE.zh-CN.md) and [third-party terms](THIRD_PARTY.md).

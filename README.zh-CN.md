# PAXALLAX 3.0

[English](README.md) · [快速上手](docs/快速上手.txt) · [Windows 构建指南](docs/BUILD.md#中文) · [软件许可](LICENSE.zh-CN.md)

PAXALLAX 是一款为 PV、歌词动画和动态设计制作的 Windows x64 剪辑与合成软件。可以先让文字跟着鼓点出现，再用同一条缓动曲线控制镜头，把做好的镜头嵌入总合成。界面支持简体中文和 English。

![在建模工作区拖动冲击范围，用关键帧控制局部破碎](docs/fracture-local.png)

## 编译和启动

在 Windows PowerShell 中使用 Node.js 24、npm、.NET Framework 4.8 和 Microsoft Edge WebView2 运行时。

```powershell
git clone https://github.com/yfishhh/PAXALLAX.git
Set-Location PAXALLAX
npm ci
npm run desktop
.\PAXALLAX3.0\PAXALLAX3.0.exe
```

以上命令会构建编辑器，首次运行构建命令时会下载指定版本的 WebView2 SDK。**导出视频、转换素材和分析波形需要 FFmpeg 及 FFprobe。** 编码器、语音识别、智能抠图、慢放补帧与深度估计的组件需要另行准备，详见[构建指南](docs/BUILD.md#中文)。

从主页新建工程，导入素材，按**空格**播放或暂停。按 **F1** 查找操作和快捷键。在「偏好设置 → 外观与工作区 → 界面语言」里可以切换语言。

## 试做一个镜头

| 想做的事 | 操作 |
| --- | --- |
| 跨图层调整缓动 | 选中多个图层，按 **U**，从轨道空白处框选相邻关键帧，按 **F3**。开启联动后拖动值曲线或速度曲线的手柄。 |
| 复用曲线 | **Ctrl+Alt+C** 复制缓动，框选目标后按 **Ctrl+Alt+V**，保留目标时间和值。**Shift+F3** 打开自定义曲线库。 |
| 给模型做局部破碎 | 进入建模并选中模型，按 **D** 打开破碎面板，按 **P** 在表面取点，拖动圆环调范围，按 **I** 给进度打帧。 |
| 做多层合成 | 将蒙版、轨道遮罩、预合成与 3D 摄像机、灯光、粒子、空对象结合使用。在跟踪、调色和深度图工作区精调。 |

[查看曲线编辑器](docs/curve-library.png)。模型按参数生成碎片，复杂网格可能使用表面碎片，当前不模拟碎片之间的碰撞。

## 预览

在单个合成摄像机视图中选择**直放**，按合成分辨率绘制当前画面，不自动预渲染后续时间轴帧。素材解码和特效仍会占用计算资源，负载过高时可能跳帧以跟上声音。反复回看可以选择「缓存」下的全、1/2 或 1/4，蓝条表示已缓存的区间。预览精度不会修改导出尺寸。

## 开发

[src](src) 包含 React 界面和 WebGL 2 渲染器。[native](native) 下的 C# 桌面程序负责文件、本地素材与编码。运行 `npm test` 做单元测试，运行 `npm run test:render` 在 Edge 中逐像素比较渲染结果。语言和骨骼验证命令见[构建指南](docs/BUILD.md#中文)。

## 授权范围

按 [PAXALLAX 源码许可协议 1.0](LICENSE.zh-CN.md) 公开源码。可以接单、制作商业视频、销售成片及获得平台收益。可以按协议学习、修改和免费分享软件。销售软件或改版、与付费产品捆绑、把软件功能作为商业服务提供给他人，需另行取得书面授权。[第三方组件](THIRD_PARTY.md) 保留各自的许可。

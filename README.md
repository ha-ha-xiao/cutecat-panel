# cutecat-panel@extension

CuteCat Panel 2.3.1，适用于 GNOME Shell 51。将原 main-menu 和 ISO Panel Clock 合并为一个扩展，只有一个 UUID 和一个偏好设置窗口。现已加入 AppIndicator / KStatusNotifierItem 及传统 XEmbed 托盘支持。

## 功能

- 左侧系统菜单：设置、重启、关机、注销；跟随系统主题与权限，保留系统确认流程。
- 应用菜单栏：应用名、文件、编辑、查看、前往、窗口、帮助。随焦点窗口更新。
- 三种图标：黑苹果、白苹果、GNOME 标志；尺寸 16–32 逻辑像素，默认黑苹果、28 像素。
- ISO 日期时间与星期，默认开启，格式为 `YYYY-MM-DD    HH:MM    星期`。
- 将时钟放在快捷设置旁，键名为 `move-clock-right`，默认开启。
- 将原生工作区指示器放在右侧状态图标之前，默认开启；保留系统点击、滚动、动画与键盘行为。
- AppIndicator / KStatusNotifierItem：图标、状态、提示标签、DBusMenu、激活、次级激活及滚动。传统 XEmbed 托盘经系统 Xwayland 显示。
- 托盘的紧凑模式、位置、顺序、大小、透明度、饱和度、亮度、对比度及自定义图标。
- 简体中文和英文界面，所有选项即时生效。

应用菜单是通用快捷键模板，具体效果取决于应用，不读取应用导出的真实菜单。“退出应用”关闭当前窗口；未实现的压缩、制作副本和视图切换继续置灰。“打开方式”发送 Shift+F10 后发送 h，效果取决于应用及语言。

## 安装与升级

在安装包所在目录执行：

```sh
gnome-extensions install --force ./cutecat-panel@extension.shell-extension.zip
```

如果旧版仍在使用，停用 `main-menu@extension`、`iso-panel-clock@extension` 和 `appindicatorsupport@rgcjonas.gmail.com`，再启用合并版。一个会话总线只能有一个 StatusNotifierWatcher；其他托盘宿主占用时，本扩展等待它释放名称。需要时也停用提供重复系统/应用菜单的 Logo Menu 或 Global Menu。

注销并重新登录 GNOME 后启用：

```sh
gnome-extensions enable cutecat-panel@extension
gnome-extensions prefs cutecat-panel@extension
```

更新已经加载的 JavaScript 也需要重新登录。系统菜单需要 `gnome-control-center` 和 `gnome-session-quit`。

所有设置都位于 `org.gnome.shell.extensions.cutecat-panel`，只保留一个 XML、一个 schema 和 15 个实际使用的键。旧 schema、三个迁移标记及一次性导入代码已删除；不再读取独立扩展的设置路径。已经保存在当前统一路径中的值会继续保留，未设置的键使用当前默认值。

`move-clock-right` 默认 `true`，不再支持旧键 `move-right`。

原来重名的两个 `icon-size` 现在区分为：

| 新键 | 用途 | 默认值 | 范围 |
| --- | --- | --- | --- |
| `menu-icon-size` | 主菜单图标 | 28 | 16–32 逻辑像素 |
| `indicator-icon-size` | 应用托盘图标 | 0（系统默认） | 沿用原托盘行为 |

紧凑模式默认开启，首次登录和恢复默认设置后立即生效，不需要打开偏好设置切换。托盘默认图标尺寸为 16 逻辑像素；切换紧凑模式保留自定义尺寸，减小按钮左右留白。SNI 与 XEmbed 都支持实时切换，主题重载后保持布局。

其余托盘键名、类型和默认值不变，两个尺寸设置互不影响。图标实际分配高度仍受 Shell 主题的面板高度约束，设置上限不会强制增高整个面板。

应用菜单英文文字通过实际字体的 Pango 大写字形度量做垂直补偿，修正相对中文偏高的问题；保持原字体、字号和单词之间的共同基线。中文和中英混合标签保持原位置。度量按字体缓存，缓存最多 8 项，停用时清空；不添加定时器或每帧测量。

确认新版正常后可卸载原来的三个独立扩展。此发布目录和安装包均不包含它们的独立入口、旧翻译文件或旧 schema 文件。本次交付不修改其他历史任务目录、当前桌面的安装目录或配置。

## 资源管理

启用时统一创建菜单和布局控制器，任一步骤失败都会回滚。停用时先恢复时钟、工作区位置、通知对齐及无障碍标签，然后销毁应用菜单和系统菜单，断开信号并取消待执行任务。

日期时间复用 GNOME 已有的 WallClock 通知，无额外分钟定时器；同一分钟的重复通知不重绘标签。系统时间、时区变化和唤醒均由系统时钟通知驱动。应用焦点变化合并为一个 idle 更新；新建文件夹使用可取消的异步 I/O。扩展不创建常驻后台进程。

时钟标签被 Shell 销毁时立即断开时钟和时区通知，避免退出会话恰逢分钟更新时访问已销毁的控件；之后仍可正常停用或重新启用 ISO 格式。

托盘模块直接使用 GNOME 51 的异步 D-Bus、字体/图标缩放和 Cogl 接口；已移除旧 Shell 的 API 探测、伪造 AppInfo 与进程命令行读取。GNOME 51 仍需要对多级 DBusMenu 分层管理子菜单，保留这部分实际功能，并在释放菜单客户端时恢复原生方法。XEmbed 是仍在使用的托盘协议，保留其设置和实现。

## 源码与构建

- `extension.js`：入口、系统菜单、统一启停。
- `menuManager.js`、`alignedMenu.js`、`folderOperations.js`：应用菜单、定位、异步文件夹操作。
- `panelLayout.js`：ISO 时钟及面板位置管理。
- `schemas/`：统一设置及默认值。
- `prefs.js`、`po/`、`locale/`：统一偏好设置及翻译。
- `indicators/`：移植自 AppIndicator Support v66 的协议、图标、托盘、菜单、发现工具及偏好页面；不含独立扩展入口或旧 metadata。
- `Resources/`、`stylesheet.css`：图标及局部样式。

构建安装包：

发布元数据只维护整数 `version`，不再添加 `version-name`。

```sh
./tests/build.sh
```

## 验证

语法、schema、翻译及设置保持检查：

```sh
./tests/check.sh
```

真实 GNOME Shell 集成测试：

```sh
python3 tests/run-integration.py /tmp/cutecat-panel-results
```

需要 Node.js（语法检查）、GJS、Python 3、GNOME Shell 51、GTK 4/libadwaita、gettext、GSettings、`dbus-run-session` 及创建本地套接字的权限。测试使用临时配置、独立 D-Bus 和无头 Wayland 显示，不安装到当前桌面。电源操作被拦截，启动命令由测试桩接收。

覆盖菜单定位、缩放、键盘、快捷键、权限、异步文件操作、真实中英文 GTK 偏好窗口、10 个托盘值保留与双向绑定、对象回收、唯一 schema、当前设置保持与重置、图标默认值/边界、实际面板中英文对齐、两种字体及 1×/2× 缩放、三个布局开关全部组合、会话面板重建、异常回滚和真实整分钟更新。托盘额外覆盖未写入/明确保存的紧凑模式启动状态、实际分配宽度、开关切换、默认/自定义尺寸、1×/2× 缩放、主题重载、多级 D-Bus 菜单、ARGB 位图、双击、标签清除/恢复及菜单客户端重复销毁。另有 1,000 次完整启停采样及 100 次真实异步 SNI 注册/启停。详见交付的检查报告和测试结果。

真实 XEmbed / Xwayland 验证（额外需要 GTK 3 的 Python GI 绑定和 Xwayland）：

```sh
CUTECAT_PANEL_TEST_LEGACY_ONLY=1 python3 tests/run-integration.py /tmp/cutecat-panel-legacy-results
```

仅声明支持 GNOME Shell 51；使用了面板内部接口，升级 GNOME 大版本后应重新验证。有限时长的验证不能覆盖所有第三方扩展、主题和长期运行组合。

## 许可

GNU GPL 第 3 版，见 `LICENSE`、`NOTICE` 及各源码 SPDX 标记。应用菜单移植自 Global Menu for GNOME 第 15 版；托盘模块移植自 Ubuntu AppIndicator Support v66（GPL-2.0-or-later），保留来源和许可声明；三个 SVG 保留原 Logo Menu 资源及内嵌元数据。

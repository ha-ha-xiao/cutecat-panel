# cutecat-panel@extension

CuteCat Panel 2.0.0，适用于 GNOME Shell 51。将原 main-menu 和 ISO Panel Clock 合并为一个扩展，只有一个 UUID、一个偏好设置窗口和一份设置 schema 文件。

## 功能

- 左侧系统菜单：设置、重启、关机、注销；跟随系统主题与权限，保留系统确认流程。
- 应用菜单栏：应用名、文件、编辑、查看、前往、窗口、帮助。随焦点窗口更新。
- 三种图标：黑苹果、白苹果、GNOME 标志；尺寸 16–28 逻辑像素，默认黑苹果、24 像素。
- ISO 日期时间与星期，默认开启，格式为 `YYYY-MM-DD    HH:MM    星期`。
- 将时钟放在快捷设置旁，默认关闭。
- 将原生工作区指示器放在右侧状态图标之前，默认开启；保留系统点击、滚动、动画与键盘行为。
- 简体中文和英文界面，所有选项即时生效。

应用菜单是通用快捷键模板，具体效果取决于应用，不读取应用导出的真实菜单。“退出应用”关闭当前窗口；未实现的压缩、制作副本和视图切换继续置灰。“打开方式”发送 Shift+F10 后发送 h，效果取决于应用及语言。

## 安装与升级

在安装包所在目录执行：

```sh
gnome-extensions install --force ./cutecat-panel@extension.shell-extension.zip
```

如果旧版仍在使用，停用 `main-menu@extension`、`iso-panel-clock@extension`，避免重复菜单和互相调整时钟位置。需要时也停用提供重复系统/应用菜单的 Logo Menu 或 Global Menu。

注销并重新登录 GNOME 后启用：

```sh
gnome-extensions enable cutecat-panel@extension
gnome-extensions prefs cutecat-panel@extension
```

更新已经加载的 JavaScript 也需要重新登录。系统菜单需要 `gnome-control-center` 和 `gnome-session-quit`。

第一次启用或打开首选项时，会导入两套旧设置中用户明确修改过的值；已经明确设置的新值优先。迁移不依赖旧扩展文件或旧 schema，也不修改旧设置。新 schema 中的 relocatable `legacy` 段仅用于读取旧路径，属于必要的兼容代码。

确认新版正常后可卸载原来的两个扩展。此发布目录和安装包均不包含它们的独立入口、旧翻译文件或旧 schema 文件。本次交付不修改其他历史任务目录、当前桌面的安装目录或配置。

## 资源管理

启用时统一创建菜单和布局控制器，任一步骤失败都会回滚。停用时先恢复时钟、工作区位置、通知对齐及无障碍标签，然后销毁应用菜单和系统菜单，断开信号并取消待执行任务。

日期时间复用 GNOME 已有的 WallClock 通知，无额外分钟定时器；同一分钟的重复通知不重绘标签。系统时间、时区变化和唤醒均由系统时钟通知驱动。应用焦点变化合并为一个 idle 更新；新建文件夹使用可取消的异步 I/O。扩展不创建常驻后台进程。

## 源码与构建

- `extension.js`：入口、系统菜单、统一启停。
- `menuManager.js`、`alignedMenu.js`、`folderOperations.js`：应用菜单、定位、异步文件夹操作。
- `panelLayout.js`：ISO 时钟及面板位置管理。
- `settings.js`、`schemas/`：统一设置与一次性迁移。
- `prefs.js`、`po/`、`locale/`：偏好设置及翻译。
- `Resources/`、`stylesheet.css`：图标及局部样式。

构建安装包：

```sh
./tests/build.sh
```

## 验证

语法、schema、翻译及设置迁移检查：

```sh
./tests/check.sh
```

真实 GNOME Shell 集成测试：

```sh
python3 tests/run-integration.py /tmp/cutecat-panel-results
```

需要 Node.js（语法检查）、GJS、Python 3、GNOME Shell 51、GTK 4/libadwaita、gettext、GSettings、`dbus-run-session` 及创建本地套接字的权限。测试使用临时配置、独立 D-Bus 和无头 Wayland 显示，不安装到当前桌面。电源操作被拦截，启动命令由测试桩接收。

覆盖菜单定位、缩放、键盘、快捷键、权限、异步文件操作、真实 GTK 偏好窗口、对象回收、三个布局开关全部组合、会话面板重建、异常回滚、真实整分钟更新，以及 1,000 次完整启停中的信号、idle、控件和内存采样。详见交付的检查报告和测试结果。

仅声明支持 GNOME Shell 51；使用了面板内部接口，升级 GNOME 大版本后应重新验证。有限时长的验证不能覆盖所有第三方扩展、主题和长期运行组合。

## 许可

GNU GPL 第 3 版，见 `LICENSE`、`NOTICE` 及各源码 SPDX 标记。应用菜单移植自 Global Menu for GNOME 第 15 版；三个 SVG 保留原 Logo Menu 资源及内嵌元数据。

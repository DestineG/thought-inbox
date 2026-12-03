# Thought Inbox

轻量级 Windows 桌面想法收集箱，专为在使用 Code Agent（Codex、Claude Code、Gemini 等）工作期间随时记录临时想法而设计。

核心工作流：**快速记录 → Inbox 积累 → 勾选复制 → 与 AI 讨论 → Archived**

## 功能特性

- **系统托盘常驻**：启动后静默驻留托盘，单实例运行，关闭主窗口默认隐藏到托盘。
- **全局快捷键快速记录**：默认 `Ctrl + Alt + Space` 在当前鼠标所在显示器中上方瞬时唤起输入框，支持自动聚焦、中文输入法（IME）兼容、失焦自动隐藏与未保存草稿保护。
- **主留言板**：`Inbox` / `Archived` 双视图，支持行内编辑、单条复制、临时多选、切换视图自动清空勾选、4 秒软删除撤销。
- **一键批量复制**：按**创建时间正序**输出，支持在底部按钮旁直接切换 **编号列表 / 纯文本 / AI Prompt** 三种格式，可选开启“复制成功后自动归档”。
- **本地可靠存储**：Rust 侧 `Mutex` 统一读写 + 临时文件原子替换 + `.bak` 备份与损坏恢复，多窗口通过 Tauri 事件实时同步。
- **完整设置面板**：开机自启动、托盘行为、浅色/深色/跟随系统主题、全局快捷键按键录制与冲突检测、JSON 导出与合并导入。

## 快捷键与操作说明

### 全局快捷键
- **快速记录**：`Ctrl + Alt + Space`（可在设置中修改或恢复默认）
- **打开主留言板**：默认不启用（可在设置中自行录制组合键）

### 输入操作（固定规则）
- `Enter`：保存留言（中文输入法选词期间不会误触发）
- `Shift + Enter`：换行
- `Esc`：隐藏快速记录窗口并保留草稿（行内编辑时为取消编辑）
- 点击快速记录窗口外部：自动隐藏并保留草稿

## 本地数据存储位置

应用数据与配置文件保存在 Windows 标准应用数据目录中（不写入安装目录）：

```text
%APPDATA%\com.thoughtinbox.app\
├── messages.json    # 全部留言数据（UTC ISO 8601）
├── settings.json    # 应用设置与主窗口位置尺寸
├── draft.txt        # 快速记录未保存草稿（保存后自动清空）
└── backup\          # 自动保留的最近一次正常备份与损坏文件归档
```

可在主窗口右上角 **设置 → 数据管理 → 打开数据目录** 直接定位。

## 开发与构建

环境要求：Node.js 20+、Rust（MSVC 工具链）、Windows 10/11（WebView2）。

```bash
# 安装前端依赖
npm install

# 开发模式运行
npm run tauri dev

# 前端类型检查与构建
npm run build

# Rust 单元测试
cd src-tauri && cargo test

# 打包 Windows Release 与 NSIS 安装包
npm run tauri build
```

构建产物位置：
- 可执行文件：`src-tauri/target/release/thought-inbox.exe`
- Windows 安装包：`src-tauri/target/release/bundle/nsis/Thought Inbox_0.1.0_x64-setup.exe`

## 实测体积与资源占用（Windows x64 Release）

- **NSIS 安装包体积**：1.77 MB
- **主程序 `.exe` 体积**：5.42 MB
- **空闲常驻内存**：Rust 主进程 WorkingSet ~30.07 MB（Private ~6.25 MB），预创建隐藏窗口的直接子进程 `msedgewebview2.exe` WorkingSet ~130.41 MB，CPU 占用接近 0%（启动后 3s 累计 0.03s）。

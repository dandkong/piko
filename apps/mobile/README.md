# Piko React Native 客户端

`apps/mobile` 是唯一前端，使用 Expo SDK 58 / React Native，覆盖 Web、iOS、Android。模型、凭据与实际工作由根目录 Bun 后端管理。

[根目录 README](../../README.zh-CN.md) 介绍安装和 Web 开发，[配置指南](../../docs/guides/configuration.zh-CN.md) 说明访问密钥和模型设置。在仓库根目录运行 `bun run android` 可调用 Expo 的 `run:android`；`bun run build:android` 和 `bun run build:ios` 只导出对应平台的 bundle，不生成安装包。依赖版本以 package.json / bun.lock 为准，客户端维护自己的锁文件；`uuid` override 用于 Expo 的嵌套 xcode 构建依赖，`glob` / `minimatch` overrides 固定在已修复安全公告的版本，兼容 Expo SDK 58 当前使用的 API。

## 客户端开发约定

- `App.tsx` 负责初始化；`src/features/shell/AppShell.tsx` 管理应用唯一布局、导航和键盘，聊天 owner 只保留各自输入/历史/滚动状态；`src/theme.ts` 管理视觉基础。
- 按钮、行、chip 和图标控件的状态、尺寸与动效统一遵循 [交互与视觉规范](../../docs/design/INTERACTION.md)；优先复用 `TactilePressable`、`IconButton`、`TextButton`，不要为单个控件另写按压样式。
- 页面按功能放进 `src/features/`，临时交互状态留在 Hook，持久业务状态归服务端。Chat 的页面、输入框、API 与 SSE transport 位于 `src/features/chat/`；useChat 保留输入身份与重试协调，useConversationObservation 管活动观察/健康状态，useChatAttachments 管选择/上传。Tasks 的查询和命令状态在 useTasks。
- 动效使用 Reanimated 和匹配 Expo SDK 的 Worklets，Babel preset 自动配置插件。
- [导航](src/navigation.ts) 包含 Piko 主会话、任务和产物。宽屏 Web 使用常驻侧栏，窄屏 Web 和原生端通过左上角打开抽屉。侧栏和抽屉还可切换[旁聊](../../docs/features/side-chats.md)和[常驻助手](../../docs/features/assistants.md)。各会话保留独立草稿和历史。点头像进入资料，点名称切换对话。主助手使用固定的 `piko` ID，界面显示用户设置的名称和头像。状态点与回复提示音见[会话事件](../../docs/features/conversation-events.md)和[设置](../../docs/features/settings.md)。
- Android / iOS 生成工程已忽略，原生设置通过 app.json 和配置插件保存。新增原生依赖或原生配置后重建应用，不能只依赖热更新。
- 键盘弹出时仅输入框与“回到底部”按钮跟随上移，聊天视口和其他控件保持原位。Android 使用 `adjustNothing` 让键盘覆盖底部区域，并由应用移动输入框；此原生设置在 `apps/mobile/plugins/with-android-adjust-nothing.js` 中配置，Android 需使用自定义开发构建，Expo Go 不会应用该插件。iOS 使用键盘事件驱动动画，可在 Expo Go 中验证。
- 历史默认最近 20 条，向上滚到顶部附近加载更早记录；失败可点击列表顶端重试。分页合并与断线窗口恢复在 shared/history.ts，原生列表保位使用 maintainVisibleContentPosition，Web 使用可见消息 DOM 锚点补齐 RN Web 未实现的保位行为。
- 输入、滚动和布局的已确认行为见 [主会话交互](../../docs/features/main-chat.md#聊天界面交互)。原生键盘与后台切换需设备验证。

主会话通过 `/api/chat` 和 `/api/chat/events` 读取快照及实时变化，旁聊和常驻助手使用各自的会话路由。`/api/app/events` 提供应用级通知。客户端不另建消息数据库，断线重连不重发输入。职责见 [架构约定](../../docs/design/ARCHITECTURE.md)，恢复行为见 [主会话](../../docs/features/main-chat.md)。

正式 Web 使用 `bun run build:web` 导出，由根目录 `bun run start` 托管，默认同源 /api；开发 Web 默认访问当前主机的 `8787` 端口，原生客户端在登录页指定服务器。`EXPO_PUBLIC_PIKO_API_URL` 在构建时生效。Linux Web/API 单进程运行见[运行说明](../../docs/operations/deployment.md)。

生产 Web 带有 PWA manifest、[产品图标](../../brand/README.md)和 iOS 主屏幕元数据。iPhone 用 Safari 打开 HTTPS 地址，通过“分享 → 添加到主屏幕”安装后以独立窗口启动。当前不注册 Service Worker，因此需要联网，不提供离线缓存；聊天 API 与 SSE 也不会被 Service Worker 缓存。

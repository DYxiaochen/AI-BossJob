# AI-Boss 海投助手 · Chrome 扩展版

由原油猴脚本 `Boss_helper.js` 改造而来，**不再需要油猴/脚本猫**，直接在 Chrome / Edge / 360 极速浏览器中加载即可。

---

## 一、安装（一次性）

1. 打开 Chrome 地址栏输入 `chrome://extensions` 回车。
2. 打开右上角 **开发者模式**。
3. 点击 **加载已解压的扩展程序**，选择本文件夹（`chrome-extension`）。
4. 地址栏出现扩展图标即安装成功。若提示错误，先看控制台报错（见文末排查）。

> Edge 浏览器对应 `edge://extensions`，步骤相同。

---

## 二、使用

1. 登录 BOSS 直聘，进入职位列表页 `https://www.zhipin.com/web/geek/jobs`。
2. 页面右侧会出现悬浮面板（原脚本的 UI，样式与油猴版完全一致）。
3. 点 **AI 配置** 填入你的 API Key（硅基流动 / DeepSeek / 火山 / OpenAI 均已预设），必要时填自定义接口地址。
4. 上传简历、设置关键词与城市；需要自定义薪资范围（如 13~20K）时填「最低/最高薪资(K)」，0 或留空表示不限。点 **启动海投**。
5. 聊天页 `/web/chat/...` 会自动按「仅新消息 / 自动轮询」模式回复。
6. 日志会持久化保存（刷新页面不丢）。点面板底部的 **导出日志** 可下载 txt 文件，**清空日志** 可删除历史。

**注意**：旧版本在油猴下保存的设置（localStorage）会原样保留，不用重新填写。

---

## 三、为什么原脚本在 Chrome 下“没反应”

| # | 原因 | 处理 |
|---|------|------|
| 1 | 脚本用 `window.addEventListener("load", init)` 启动，但 `@run-at document-idle` / 扩展 `document_idle` 注入时 `load` 已触发，`init()` 永不执行 | 增加 `document.readyState` 判断，已就绪则立即 `init()` |
| 2 | 跨域请求依赖油猴的 `GM_xmlhttpRequest` | 增加了 `bridge.js` + `background.js` 桥接，用 MV3 Service Worker 带权限 `fetch` |
| 3 | `@require` 从 cdnjs 加载 crypto-js（且代码里根本没用到），CDN 不可达会拖垮加载 | 删除该死依赖 |
| 4 | 设置弹窗关闭按钮用 inline `onclick`，被页面 CSP 拦截 | 改为 `addEventListener` |
| 5 | 无油猴环境时 `GM_xmlhttpRequest` 未定义，整段逻辑抛错 | 脚本内置原生 `fetch` 回退 |

---

## 四、本次同时修复的功能缺陷

详见上级目录的 `OPTIMIZATION.md`，重点包括：

- `loadSettingsIntoUI` 重复定义导致设置不回填；
- 聊天列表选择器拼写错误 `friend-content-warp` 且无降级；
- 备用聊天列表找到了却没赋值，自动轮询空转；
- 新消息处理递归被自身锁拦截，后续消息永不处理；
- 多城市切换时 `toggleProcess()` 关→开产生两个并发循环，重复打招呼；
- 设置项 `communicationMode` 等不落盘、AI 配置被覆盖；
- `StatePersistence.loadState()` 从未调用；
- 去重消息 key 不一致导致重复回复；
- AI 请求无超时，网络挂起会卡死海投循环；
- DOM 缓存返回已脱离文档的旧节点。

---

## 五、目录结构

```
chrome-extension/
├── manifest.json      # MV3 清单，声明注入规则与跨域权限
├── background.js      # Service Worker，代理所有跨域请求
├── bridge.js          # 内容脚本里的 GM_xmlhttpRequest 兼容层
├── Boss_helper.js     # 修复后的业务脚本（与仓库根目录的 Boss_helper.js 一致）
└── README.md          # 本文件
```

---

## 六、排查

- **面板没出现**：`chrome://extensions` 确认扩展已启用；打开 BOSS 页面按 F12 → Console，看是否有 `Uncaught` 报错。
- **AI 测试连接失败**：确认 `manifest.json` 的 `host_permissions` 包含你的自定义 API 域名（已加 `<all_urls>`，一般无需改）。
- **改了脚本没生效**：`chrome://extensions` 点扩展的「重新加载」图标，再刷新 BOSS 页面。
- **想恢复油猴版**：直接用仓库根目录已修复的 `Boss_helper.js` 即可（它自带 fetch 回退，油猴环境下 GM 功能照常）。

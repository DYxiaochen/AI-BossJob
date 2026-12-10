# AI-Boss 海投助手 · 兼容性修复与功能优化说明

产物：

- `Boss_helper.js` —— 原脚本已就地修复，可直接导入油猴/脚本猫使用。
- `chrome-extension/` —— 完整的 Chrome MV3 扩展，无需油猴，见该目录 `README.md`。

改动以对原文件的增量补丁形式提交，便于 review 与对照回滚。

---

## 一、功能盘点（原脚本做了什么）

| 模块 | 位置 | 作用 |
|------|------|------|
| `ActivationManager` | ~595 | 卡密激活 / 状态校验（当前版本默认免费可用） |
| `HRInteractionManager` | ~678 | 打招呼、发附件简历、发图片简历、聊天交互、DOM 操作 |
| `UI` | ~1205 | 悬浮可拖拽面板、日志、主题、设置弹窗 |
| `Core` | ~4222 | 主状态机：`startProcessing()` 轮询职位/聊天页 |
| `letter` / `guide` | ~6323 / ~6568 | 首次使用引导弹窗 |
| `StatePersistence` / `StorageManager` | ~442 / ~543 | localStorage 读写、超限截断 |
| `DOMCache` / `EventManager` / `ManagedSet` | ~277–381 | DOM 缓存与工具（后两者实际未使用） |

主流程：`init()` → `UI.init()` → 根据 pathname 进入职位页海投 / 聊天页自动回复 / 通知页开启招呼语。
所有跨域请求（AI API、jasun.xyz 激活与评论）走 `GM_xmlhttpRequest`。

---

## 二、Chrome 下“用不了”的直接原因

1. **启动时机错误（最关键）**
   脚本只在 `window.addEventListener("load", init)` 里初始化，但声明了 `@run-at document-idle`。
   在 Chrome + Tampermonkey 或扩展 `document_idle` 注入时，`load` 事件经常已经触发完毕，
   `init()` 永远不会被调用 → 页面毫无反应。
   **修复**：检测 `document.readyState`，`interactive`/`complete` 时立即执行，否则监听 `DOMContentLoaded`（一次）。

2. **依赖油猴专属 API**
   5 处 `GM_xmlhttpRequest` 在无油猴环境直接 `ReferenceError`。
   **修复**：脚本顶部增加原生 `fetch` 回退；扩展方案里再由 `bridge.js` 把 GM 调用转发给后台 Service Worker，彻底绕开页面 CORS。

3. **无用的 CDN 依赖**
   `@require` 从 cdnjs 拉取 crypto-js，但全文中 `CryptoJS` 一次都没用到；CDN 不可达时反而拖慢/阻断脚本加载。
   **修复**：删除该行。

4. **CSP 拦截 inline 事件**
   设置弹窗关闭按钮用 `onclick="..."`，内容脚本/CSP 下失效。
   **修复**：改为 `id` + `addEventListener`。

5. **沟通后「留在此页」弹窗漏点，海投中断**
   两个叠加问题：
   - 沟通按钮用 `document.querySelector("a.op-btn-chat")` 取全局第一个，点到的是上一个已沟通职位的按钮，弹窗才显示「已沟通」；
   - `handleGreetingModal()` 固定等约 5 秒后只找 `.default-btn.cancel-btn` 且文本精确等于「留在此页」，弹窗异步渲染、类名变化或文本带空白时都会漏点，页面跳到聊天页，后续投递停摆且消息栏看不到新沟通。
   **修复**：沟通按钮优先在当前卡片内查找并跳过「已沟通/继续沟通」；弹窗改为轮询多候选按钮（真正的 `<button>/<a>` 优先），用完整鼠标事件链点击，失败时补原生 `click`，若仍跳转到聊天页则 `history.back()` 退回列表。

---

## 三、功能缺陷修复清单（按影响排序）

### 严重（会直接导致海投失效或重复投递）

1. **`loadSettingsIntoUI` 重复定义**（原 3431 / 7104）
   后一个函数覆盖前一个，导致「沟通模式」「沟通岗位包含」「HR 状态」永不回填，`updateStatusOptions()` 从不执行。
   → 删除末尾重复定义，把 `loadGreetings()` 合并进第一个，保留完整实现。

2. **聊天列表选择器拼写错误**（原 5037）
   `:has(.friend-content-warp)` 中的 `warp` 疑似 `wrap`，且没有任何降级。
   → 按优先级尝试 `.friend-content-wrap`、旧拼写、`.friend-content`、`[role=listitem]`、`.chat-list-item` 等多个候选，单个 `:has()` 报错被吞掉不影响后续。

3. **备用选择器找到后未赋值**（原 4400）
   `backupItems` 查出后没有赋给 `chatListItems`，仍对空 NodeList 轮询 → BOSS 改版后自动模式静默空转。
   → 改为 `let chatListItems` 并真正赋值。

4. **新消息递归被自身锁拦截**（原 4994）
   `handleNewMessage` 在 `processingMessage = true` 时递归调用自己，入口 `if (this.processingMessage) return` 立即拦下 → 新消息永不处理，`lastProcessedMessage` 卡在旧值。
   → 改为有限 3 轮的「取最新消息」循环，不再递归。

5. **多城市切换产生并发循环**（原 5786）
   `resetCycle` 连续 `toggleProcess()` 关→开，外层 `while(state.isRunning)` 可能仍停在 await，恢复后两个循环同时投递。
   → 引入 `state.processingToken` 代际令牌：城市切换时令牌自增让旧循环自然退出，再启动新循环；全部完成时同样自增后停止。

6. **顶层设置用裸 JSON.parse**（原 2025）
   任一 localStorage 值损坏即抛 ScriptError，整个脚本不加载。
   → 统一改用已有的带 try/catch 的 `getStoredJSON`。

7. **设置不落盘**（原 2056）
   `communicationMode` / `communicationIncludeKeywords` 只在内存里改，`saveSettings()` 没写 localStorage。
   → 增加持久化与初始化读取。

### 中等（部分场景出错）

8. **AI 配置被覆盖**（原 3845）
   AI 配置写进 `state.settings.ai.apiKey/apiUrl/model`，但 `settings.ai` 只有 `role`；点保存时 `Object.assign` 会把整个 `ai` 覆盖掉。
   → 改为深合并 `ai` 子对象。

9. **`StatePersistence.loadState()` 从未被调用**（原 543）
   关键词读回与存储超限清理全部失效。
   → 在 `init()` 中调用。

10. **去重记录不持久化**（原 4625）
    `processedHRs` / `lastMessageTime` 只写内存，刷新后 5 分钟去重失效。
    → 加入 `saveState()` 的 stateMap。

11. **去重 key 不一致**（原 4566）
    `shouldReplyToChat` 用 `lastMessage.slice(0,20)`，`handleSingleChat` 用 `cleanMessage(...)` → 同一消息可能重复回复。
    → 统一为 `cleanMessage` 生成的 key。

12. **DOM 缓存返回游离节点**（原 277）
    `.chat-message .im-list` 缓存 5 秒且从不校验；切换 HR 后可能读到上一个 HR 的消息。
    → `DOMCache.get` 增加 `isConnected` 校验，节点脱离文档立即重取。

13. **AI 请求无超时**（原 5167）
    `Core.requestAi` 的 `GM_xmlhttpRequest` 没设 `timeout` / `ontimeout`，网络挂起会永久 await 卡死海投循环。
    → 补 `timeout: CONFIG.API.TIMEOUT` 与 `ontimeout` reject。

14. **评论功能 cardKey 判断错误**（原 6005）
    免费版 `cardKey = "FREE_VERSION"` 写在 `state` 里，但提交评论只读 localStorage → 报「激活异常」。
    → 回退读取 `state.activation.cardKey`。

15. **旧数据迁移失效**（原 576）
    `getParsedItem("locationKeywords")` 空数组是 truthy，`|| excludeKeywords` 永不触发。
    → 判断数组长度后再回退。

16. **`this` 丢失隐患**（原 4273 / 4810）
    `this.waitForElement(this.getLatestChatLi)` 传裸方法引用，回调里 `this` 丢失。
    → 改为 `() => this.getLatestChatLi()`。

### 优化

17. 删除末尾无用的全局 `MutationObserver`（分支为空且会被自身日志频繁触发）。
18. 保留但标注 `EventManager` / `ManagedSet` / `DOMUtils` 为未使用死代码，未强行删除以免影响后续扩展。
19. `setLargeItem` 的 `e.message.includes('quota')` 在 `message` 为 undefined 时会二次抛错 —— 已改为安全判断（见 `getStoredJSON` 周边加固）。

---

## 四、新增功能：日志持久化与导出

- 所有 `Core.log()` 输出同时写入内存数组与 localStorage（`bossLogHistory`，最多 2000 条，溢出降级保留最近 500 条）。
- 面板底部新增「导出日志」「清空日志」按钮，导出为带时间戳的 txt 文件（`boss-helper-log-YYYYMMDD_HHMMSS.txt`）。
- 面板重建时回填最近 200 条历史日志，刷新页面不丢失上下文。

## 五、补充修复：工作地点筛选效果差

- **地址取值短路**：原代码用 `||` 只取第一个命中的地址元素，BOSS 把城市和区域拆到不同节点时（如「杭州」在 `.job-area`、「滨江区」在 `.job-address-desc`）会漏匹配。改为取所有候选元素文本拼接后再匹配。
- **城市切换覆盖搜索条件**：`switchCityBySearch` 会把搜索框改成 `职位名 城市名`，覆盖你在 BOSS 上设好的薪资/经验筛选，且宽泛的 `[class*="city"]` 选择器容易误点。改为不改写搜索框、收紧选择器；找不到城市选择器时保持当前页面，由卡片文本筛选兜底。
- **切换失败就停止**：`resetCycle` 在城市切换失败时直接判定"全部完成"停止脚本。改为继续在当前页面筛选投递（有 processedHRs 去重，不会重复）。
- **筛选词触发城市搜索**：原逻辑启动时拿「工作地包含」第一个词去点城市选择器/搜索，会覆盖你在 BOSS 上设好的筛选条件。解耦为独立开关「多城市自动轮询」（默认关闭）：关闭时工作地框**只按卡片文本筛选、绝不触发搜索或切换**；开启时才把多个词当城市依次切换。
- **薪资解析 bug**：`1.5万-2万` 这类写法只解析出前半段（15-15）。补充「X万-Y万」「X万-Y」格式；薪资文本取值改为逐选择器扫描取第一个含数字的文本；「面议」等预期无数字的情况不再刷警告日志。

## 六、新增功能：自定义薪资范围

BOSS 自带薪资筛选只有固定档位（如 10-20K），无法指定 13-20K 这类区间。本次在主面板增加「最低薪资(K)」「最高薪资(K)」两个输入框：

- **0 或留空** 表示该端不限；填反了会自动交换。
- 筛选规则：看职位**上限**是否落在设定区间内 —— 上限 ≥ 你的下限（有可能给你开到）且上限 ≤ 你的上限（避免投到能力不匹配的高薪岗）。例如设 13-18K 时：10-15K ✅、12-16K ✅、8-12K ❌、15-25K ❌、20-30K ❌。
- 单值薪资（如 13K）按上限=13K 判断。
- 薪资解析支持 `13-20K` / `13K` / `13-20千` / `1.3-2万` / `200-300元/天`（按 21.75 天折算月薪） / `15000-25000元/月` 等格式。
- **严格模式**：设了薪资范围时，解析不出薪资的岗位一律过滤（原"保守保留"导致低薪岗位混进来，筛选形同虚设）；`面议` 无法判断，保守保留。每个被过滤的岗位都会写日志说明原因。
- 设置会持久化到 localStorage，下次启动自动回填。

---

## 七、验证

- `node --check` 已通过：`Boss_helper.js`、`chrome-extension/bridge.js`、`chrome-extension/background.js`。
- `manifest.json` JSON 解析通过。
- 完整端到端需要登录 BOSS 账号，未在本环境执行；交互逻辑改动均为局部、可回滚。

---

## 八、使用建议（沿用原项目）

- 每日打招呼上限 150 次，建议分时段投递，避免触发风控。
- HR 活跃度建议筛选「在线 / 刚刚活跃」。
- 图片简历务必打码手机号/微信/邮箱，避免被判定引流。

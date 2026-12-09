/* ------------------------------------------------------------------ *
 * bridge.js —— GM_xmlhttpRequest 到 Chrome 扩展后台的桥接
 *
 * 内容脚本本身受页面 CORS 限制，无法直接请求 AI 接口 / jasun.xyz。
 * 这里把 GM_xmlhttpRequest 替换成通过 chrome.runtime 转发给
 * Service Worker（background.js）的异步调用，后台拥有 host_permissions，
 * 可以跨域 fetch 并把 status / responseText 回传。
 *
 * 必须在 Boss_helper.js 之前注入（manifest.json 里的 js 顺序已保证）。
 * ------------------------------------------------------------------ */
(function () {
  "use strict";

  if (typeof chrome === "undefined" || !chrome.runtime || !chrome.runtime.sendMessage) {
    // 非扩展环境（例如直接当油猴脚本用）：不注入桥接，交给脚本自带的 fetch 回退
    return;
  }

  let seq = 0;

  window.GM_xmlhttpRequest = function (details) {
    details = details || {};
    const id = "gm-" + Date.now() + "-" + ++seq;
    const timeout = Number(details.timeout) || 30000;

    // 兜底超时：后台若因 Service Worker 休眠未回包，也要让 Promise 兑现
    const guard = setTimeout(function () {
      if (typeof details.ontimeout === "function") {
        details.ontimeout({ message: "请求超时" });
      } else if (typeof details.onerror === "function") {
        details.onerror({ message: "请求超时" });
      }
    }, timeout + 3000);

    try {
      chrome.runtime.sendMessage(
        {
          type: "GM_FETCH",
          id: id,
          method: details.method || "GET",
          url: details.url,
          headers: details.headers || {},
          body: details.data || null,
          timeout: timeout,
        },
        function (reply) {
          clearTimeout(guard);
          if (chrome.runtime.lastError) {
            if (typeof details.onerror === "function") {
              details.onerror({ message: chrome.runtime.lastError.message });
            }
            return;
          }
          if (!reply) {
            if (typeof details.onerror === "function") {
              details.onerror({ message: "后台未返回响应" });
            }
            return;
          }
          if (reply.ok) {
            if (typeof details.onload === "function") {
              details.onload({
                status: reply.status,
                statusText: reply.statusText || "",
                responseText: reply.responseText || "",
                response: reply.responseText || "",
                finalUrl: reply.url || details.url,
                readyState: 4,
              });
            }
          } else if (reply.timedOut) {
            if (typeof details.ontimeout === "function") {
              details.ontimeout({ message: "请求超时" });
            } else if (typeof details.onerror === "function") {
              details.onerror({ message: "请求超时" });
            }
          } else if (typeof details.onerror === "function") {
            details.onerror({ message: reply.error || "网络请求失败" });
          }
        }
      );
    } catch (error) {
      clearTimeout(guard);
      if (typeof details.onerror === "function") {
        details.onerror({ message: error && error.message ? error.message : String(error) });
      }
    }
  };

  // 其它可能用到的 GM_ API 的空实现，避免脚本里偶然调用时报错
  if (typeof window.GM_getValue !== "function") {
    window.GM_getValue = function (key, defaultValue) {
      try {
        const raw = localStorage.getItem("gm_" + key);
        return raw === null ? defaultValue : JSON.parse(raw);
      } catch (e) {
        return defaultValue;
      }
    };
  }
  if (typeof window.GM_setValue !== "function") {
    window.GM_setValue = function (key, value) {
      try {
        localStorage.setItem("gm_" + key, JSON.stringify(value));
      } catch (e) {
        /* ignore */
      }
    };
  }
  if (typeof window.GM_log !== "function") {
    window.GM_log = function () {
      console.log.apply(console, arguments);
    };
  }
})();

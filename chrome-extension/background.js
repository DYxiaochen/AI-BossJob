/* ------------------------------------------------------------------ *
 * background.js —— MV3 Service Worker
 * 负责代替内容脚本发起跨域请求（AI API、jasun.xyz 激活/评论接口）。
 * ------------------------------------------------------------------ */
"use strict";

chrome.runtime.onMessage.addListener(function (message, sender, sendResponse) {
  if (!message || message.type !== "GM_FETCH") {
    return false;
  }

  (async function () {
    const controller = new AbortController();
    const timer = setTimeout(function () {
      controller.abort();
    }, Number(message.timeout) || 30000);

    try {
      const options = {
        method: message.method || "GET",
        headers: message.headers || {},
        signal: controller.signal,
      };
      // GET / HEAD 不能带 body
      if (
        message.body != null &&
        !/^(GET|HEAD)$/i.test(options.method)
      ) {
        options.body = message.body;
      }

      const response = await fetch(message.url, options);
      const responseText = await response.text();
      clearTimeout(timer);
      sendResponse({
        ok: true,
        status: response.status,
        statusText: response.statusText || "",
        responseText: responseText,
        url: message.url,
      });
    } catch (error) {
      clearTimeout(timer);
      const timedOut = error && error.name === "AbortError";
      sendResponse({
        ok: false,
        timedOut: timedOut,
        error: (error && error.message) || String(error),
      });
    }
  })();

  // 保持消息通道打开，等待异步 sendResponse
  return true;
});

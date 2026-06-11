chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type !== "OPEN_POST_ACTION_URL") {
    return;
  }

  const rawUrl = String(message.url || "").trim();
  if (!rawUrl) {
    sendResponse({
      ok: false,
      error: "実行後に開く URL が設定されていません。"
    });
    return;
  }

  let parsedUrl;
  try {
    parsedUrl = new URL(rawUrl);
    if (!/^https?:$/.test(parsedUrl.protocol)) {
      throw new Error("invalid protocol");
    }
  } catch (_error) {
    sendResponse({
      ok: false,
      error: "実行後に開く URL の形式が不正です。"
    });
    return;
  }

  chrome.tabs.create({ url: parsedUrl.toString(), active: true }, (tab) => {
    if (chrome.runtime.lastError) {
      sendResponse({
        ok: false,
        error: `タブを開けませんでした: ${chrome.runtime.lastError.message}`
      });
      return;
    }

    sendResponse({
      ok: true,
      url: parsedUrl.toString(),
      tabId: tab?.id ?? null
    });
  });

  return true;
});

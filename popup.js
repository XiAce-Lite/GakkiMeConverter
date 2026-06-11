const STORAGE_KEYS = {
  extensionEnabled: "gmc_extensionEnabled",
  postActionUrl: "gmc_postActionUrl"
};

const extensionEnabledInput = document.getElementById("extensionEnabled");
const postActionUrlInput = document.getElementById("postActionUrl");
const status = document.getElementById("status");

function setStatus(message, type = "success") {
  status.textContent = message;
  status.style.color = type === "error" ? "#b91c1c" : "#0f766e";
}

function readLocalSettings() {
  const enabledRaw = localStorage.getItem(STORAGE_KEYS.extensionEnabled);
  const extensionEnabled = enabledRaw === null ? true : enabledRaw === "true";
  const postActionUrl = localStorage.getItem(STORAGE_KEYS.postActionUrl) || "";
  return { extensionEnabled, postActionUrl };
}

function writeLocalSettings(settings) {
  localStorage.setItem(
    STORAGE_KEYS.extensionEnabled,
    settings.extensionEnabled ? "true" : "false"
  );
  localStorage.setItem(STORAGE_KEYS.postActionUrl, settings.postActionUrl || "");
}

function syncToChromeStorage(settings) {
  return new Promise((resolve, reject) => {
    chrome.storage.local.set(
      {
        [STORAGE_KEYS.extensionEnabled]: settings.extensionEnabled,
        [STORAGE_KEYS.postActionUrl]: settings.postActionUrl
      },
      () => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
          return;
        }
        resolve();
      }
    );
  });
}

function loadPopupState() {
  const settings = readLocalSettings();
  extensionEnabledInput.checked = settings.extensionEnabled;
  postActionUrlInput.value = settings.postActionUrl;

  void syncToChromeStorage(settings).catch(() => {
    setStatus("content script 向け設定の同期に失敗しました。", "error");
  });
}

async function persistSettings(partial) {
  const current = readLocalSettings();
  const next = {
    extensionEnabled:
      partial.extensionEnabled !== undefined
        ? partial.extensionEnabled
        : current.extensionEnabled,
    postActionUrl:
      partial.postActionUrl !== undefined ? partial.postActionUrl : current.postActionUrl
  };

  writeLocalSettings(next);
  await syncToChromeStorage(next);
}

document.addEventListener("DOMContentLoaded", loadPopupState);

extensionEnabledInput.addEventListener("change", () => {
  void (async () => {
    try {
      await persistSettings({ extensionEnabled: extensionEnabledInput.checked });
      setStatus(
        extensionEnabledInput.checked ? "機能を有効にしました。" : "機能を無効にしました。"
      );
    } catch (error) {
      setStatus(error?.message || "保存に失敗しました。", "error");
    }
  })();
});

postActionUrlInput.addEventListener("change", () => {
  void (async () => {
    try {
      await persistSettings({ postActionUrl: postActionUrlInput.value.trim() });
      setStatus("実行後に開く URL を保存しました。");
    } catch (error) {
      setStatus(error?.message || "保存に失敗しました。", "error");
    }
  })();
});

(() => {
  const BUTTON_ID = "gmc-floating-button";
  const TOAST_ROOT_ID = "gmc-toast-root";
  const STORAGE_KEYS = {
    extensionEnabled: "gmc_extensionEnabled",
    postActionUrl: "gmc_postActionUrl"
  };

  let extensionEnabled = true;

  function ensureToastRoot() {
    let root = document.getElementById(TOAST_ROOT_ID);
    if (root) {
      return root;
    }

    root = document.createElement("div");
    root.id = TOAST_ROOT_ID;
    Object.assign(root.style, {
      position: "fixed",
      top: "56px",
      right: "16px",
      zIndex: "2147483647",
      display: "flex",
      flexDirection: "column",
      gap: "8px",
      pointerEvents: "none",
      maxWidth: "320px"
    });
    (document.body || document.documentElement).appendChild(root);
    return root;
  }

  function toast(message, type = "info", timeoutMs = 2600) {
    const root = ensureToastRoot();
    const node = document.createElement("div");
    const palette = {
      info: { bg: "#1f2937", border: "#60a5fa" },
      success: { bg: "#14532d", border: "#4ade80" },
      error: { bg: "#7f1d1d", border: "#f87171" }
    };
    const colors = palette[type] || palette.info;

    node.textContent = message;
    Object.assign(node.style, {
      background: colors.bg,
      color: "#ffffff",
      borderLeft: `4px solid ${colors.border}`,
      borderRadius: "8px",
      padding: "10px 12px",
      boxShadow: "0 8px 24px rgba(0,0,0,0.25)",
      fontSize: "13px",
      lineHeight: "1.4",
      opacity: "0",
      transform: "translateY(-6px)",
      transition: "opacity 160ms ease, transform 160ms ease",
      pointerEvents: "auto"
    });

    root.appendChild(node);
    requestAnimationFrame(() => {
      node.style.opacity = "1";
      node.style.transform = "translateY(0)";
    });

    window.setTimeout(() => {
      node.style.opacity = "0";
      node.style.transform = "translateY(-6px)";
      window.setTimeout(() => node.remove(), 180);
    }, timeoutMs);
  }

  function isSongPage() {
    return !!document.querySelector("#chord_area");
  }

  function readSettings() {
    return new Promise((resolve) => {
      chrome.storage.local.get(
        {
          [STORAGE_KEYS.extensionEnabled]: true,
          [STORAGE_KEYS.postActionUrl]: ""
        },
        (items) => {
          if (chrome.runtime.lastError) {
            console.warn("[gmc] Failed to read settings:", chrome.runtime.lastError.message);
            resolve({ extensionEnabled: true, postActionUrl: "" });
            return;
          }

          resolve({
            extensionEnabled: items[STORAGE_KEYS.extensionEnabled] !== false,
            postActionUrl: String(items[STORAGE_KEYS.postActionUrl] || "").trim()
          });
        }
      );
    });
  }

  async function copyTextToClipboard(text) {
    if (navigator.clipboard && window.isSecureContext) {
      try {
        await navigator.clipboard.writeText(text);
        return;
      } catch (_error) {
        // Fallback below.
      }
    }

    const helper = document.createElement("textarea");
    helper.value = text;
    helper.setAttribute("readonly", "readonly");
    Object.assign(helper.style, {
      position: "fixed",
      top: "-9999px",
      left: "-9999px",
      opacity: "0"
    });

    document.body.appendChild(helper);
    helper.focus();
    helper.select();
    helper.setSelectionRange(0, helper.value.length);

    const copied = document.execCommand("copy");
    helper.remove();

    if (!copied) {
      throw new Error("クリップボードへのコピーに失敗しました。");
    }
  }

  function openPostActionUrl(url) {
    return new Promise((resolve, reject) => {
      chrome.runtime.sendMessage({ type: "OPEN_POST_ACTION_URL", url }, (response) => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
          return;
        }
        if (!response?.ok) {
          reject(new Error(response?.error || "指定 URL を開けませんでした。"));
          return;
        }
        resolve(response);
      });
    });
  }

  function removeFloatingButton() {
    document.getElementById(BUTTON_ID)?.remove();
  }

  function injectFloatingButton() {
    if (!extensionEnabled || document.getElementById(BUTTON_ID) || !isSongPage()) {
      return;
    }

    const button = document.createElement("button");
    button.id = BUTTON_ID;
    button.type = "button";
    button.textContent = "Gakki → ChordPro";
    button.setAttribute("aria-label", "楽器.me のコード譜を ChordPro 形式でコピー");
    Object.assign(button.style, {
      position: "fixed",
      top: "16px",
      right: "16px",
      zIndex: "2147483646",
      background: "#0f766e",
      color: "#ffffff",
      border: "none",
      borderRadius: "999px",
      padding: "9px 12px",
      fontSize: "12px",
      fontWeight: "700",
      boxShadow: "0 10px 24px rgba(15,118,110,0.28)",
      cursor: "pointer"
    });

    button.addEventListener("mouseenter", () => {
      button.style.background = "#0d9488";
    });
    button.addEventListener("mouseleave", () => {
      button.style.background = "#0f766e";
    });

    button.addEventListener("click", () => {
      void handleConvertClick();
    });

    (document.body || document.documentElement).appendChild(button);
  }

  async function handleConvertClick() {
    if (!extensionEnabled) {
      toast("機能が OFF のため実行できません。", "error");
      return;
    }

    if (!globalThis.GakkiConvert?.convertDocument) {
      toast("変換モジュールが読み込まれていません。", "error");
      return;
    }

    toast("ChordPro 形式に変換しています…", "info");

    try {
      const result = globalThis.GakkiConvert.convertDocument(document);
      if (!result.ok) {
        toast(result.error || "変換に失敗しました。", "error", 3600);
        return;
      }

      await copyTextToClipboard(result.chordpro);
      toast("ChordPro 本文をクリップボードへコピーしました。", "success");

      const settings = await readSettings();
      if (settings.postActionUrl) {
        try {
          await openPostActionUrl(settings.postActionUrl);
          toast("指定 URL を開きました。", "success", 2200);
        } catch (error) {
          toast(error?.message || "指定 URL を開けませんでした。", "error", 3200);
        }
      }
    } catch (error) {
      toast(error?.message || "処理中にエラーが発生しました。", "error", 3600);
    }
  }

  async function applyEnabledState(nextEnabled) {
    extensionEnabled = nextEnabled;
    if (!extensionEnabled) {
      removeFloatingButton();
      return;
    }
    injectFloatingButton();
  }

  async function boot() {
    const settings = await readSettings();
    await applyEnabledState(settings.extensionEnabled);
  }

  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== "local" || !changes[STORAGE_KEYS.extensionEnabled]) {
      return;
    }
    void applyEnabledState(changes[STORAGE_KEYS.extensionEnabled].newValue !== false);
  });

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => {
      void boot();
    }, { once: true });
  } else {
    void boot();
  }
})();

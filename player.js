"use strict";
(() => {
  const element = id => document.getElementById(id);
  const canvas = element("island"), intro = element("intro"), play = element("play");
  const full = element("full"), retry = element("retry");
  const silent = location.hash === "#silent";
  let game, failed = false, ready = false, timeout;

  function progress(value) {
    const percent = Math.min(99, Math.round(value * 99));
    element("fill").style.width = percent + "%";
    element("status").textContent = percent >= 90 ? "Открываем остров…" : "Загрузка " + percent + "%";
  }

  function showStart() {
    if (!game || !ready || failed) return;
    clearTimeout(timeout);
    element("loading").hidden = true;
    play.hidden = false;
  }

  function problem(message, details) {
    if (failed) return;
    failed = true;
    clearTimeout(timeout);
    console.error(message, details);
    intro.hidden = false;
    element("problem").textContent = message;
    element("problem").hidden = false;
    play.hidden = true;
    element("loading").hidden = true;
    retry.hidden = false;
  }

  window.addEventListener("spartan-ready", () => {
    ready = true;
    showStart();
  }, { once: true });

  play.addEventListener("click", () => {
    if (!ready || !game || failed) return;
    game.SendMessage("Spartan", "BeginWebGame", silent ? "silent" : "sound");
    intro.hidden = true;
    document.body.classList.add("playing");
    canvas.focus({ preventScroll: true });
  });
  retry.addEventListener("click", () => location.reload());
  if (document.fullscreenEnabled && document.documentElement.requestFullscreen) {
    full.hidden = false;
    full.addEventListener("click", async () => {
      try {
        if (document.fullscreenElement) await document.exitFullscreen();
        else await document.documentElement.requestFullscreen();
      } catch (error) { console.warn(error); }
      if (intro.hidden) canvas.focus();
    });
    document.addEventListener("fullscreenchange", () => {
      full.title = document.fullscreenElement ? "Выйти из полноэкранного режима" : "На весь экран";
      full.setAttribute("aria-label", full.title);
    });
  }

  if (!window.WebAssembly || !window.WebGL2RenderingContext) {
    problem("Для игры нужен браузер с поддержкой WebGL 2 и WebAssembly.");
    return;
  }
  const source = document.createElement("script");
  source.src = "Build/Spartan.loader.js";
  const loadError = detail => problem("Не удалось загрузить игру. Проверьте соединение и повторите попытку.", detail);
  source.onerror = loadError;
  source.onload = async () => {
    try {
      game = await createUnityInstance(canvas, {
        dataUrl: "Build/Spartan.data.unityweb",
        frameworkUrl: "Build/Spartan.framework.js.unityweb",
        codeUrl: "Build/Spartan.wasm.unityweb",
        streamingAssetsUrl: "StreamingAssets",
        companyName: "Spartan",
        productName: "Спартан",
        productVersion: "0.2.0",
        devicePixelRatio: Math.min(window.devicePixelRatio || 1, 1.6),
        autoSyncPersistentDataPath: true,
        showBanner(message, type) {
          if (type === "error") problem("Игра не запустилась. Проверьте поддержку WebGL 2 в браузере.", message);
          else console.warn(message);
        }
      }, progress);
      if (!ready) timeout = setTimeout(() => problem("Не удалось открыть остров. Попробуйте перезагрузить игру."), 45000);
      showStart();
    } catch (error) { loadError(error); }
  };
  document.head.append(source);
})();

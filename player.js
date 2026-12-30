"use strict";
(() => {
  const element = id => document.getElementById(id);
  const canvas = element("island"), intro = element("intro");
  const full = element("full"), retry = element("retry");
  const sound = element("sound");
  const restore = new URLSearchParams(location.search).get("audio") === "on";
  let mode = location.hash === "#silent" ? "silent" : restore ? "restore" : "sound";
  let context, enabled = mode !== "silent", started = false;
  let game, failed = false, ready = false, timeout, pressed = false;
  const play = element("play");
  const mutedPlay = element("play-muted");

  // Everything the game plays passes one soft ceiling on the way to the speakers. Up to
  // -3.6 dB the curve is a straight line. Above that it rounds off, so a killing blow over
  // the music, an ally and a warning cannot clip. A wave shaper adds no delay. Offline
  // contexts, which Unity uses to convert clips, keep their own direct output.
  (() => {
    const Live = window.AudioContext || window.webkitAudioContext;
    if (!Live || !window.AudioNode || !window.WaveShaperNode) return;
    const connect = AudioNode.prototype.connect, inputs = new WeakMap();
    const knee = .66, top = .985, points = 4097;
    function ceiling(context) {
      if (inputs.has(context)) return inputs.get(context);
      const trim = context.createGain(), shape = context.createWaveShaper();
      const curve = new Float32Array(points);
      for (let i = 0; i < points; i++) {
        const x = 4 * i / (points - 1) - 2, level = Math.abs(x);
        curve[i] = level <= knee ? x : Math.sign(x) * (knee + (top - knee) * Math.tanh((level - knee) / (top - knee)));
      }
      trim.gain.value = .5;
      shape.curve = curve;
      connect.call(trim, shape);
      connect.call(shape, context.destination);
      inputs.set(context, trim);
      return trim;
    }
    AudioNode.prototype.connect = function (target, ...rest) {
      const context = this.context;
      if (context instanceof Live && target === context.destination) target = ceiling(context);
      return connect.call(this, target, ...rest);
    };
  })();

  // Count attempts even if Unity never starts. These two totals stay in this
  // browser. The game stores the rest of the report outside its save journal.
  const pageStats = window.spartanPageStats = { opened: 0, failed: 0 };
  function countLoad(field) {
    try {
      const key = "Spartan.load." + field;
      pageStats[field] = (parseInt(localStorage.getItem(key), 10) || 0) + 1;
      localStorage.setItem(key, String(pageStats[field]));
    } catch (_) { pageStats[field] = pageStats[field] || 1; }
  }
  countLoad("opened");
  try { pageStats.failed = parseInt(localStorage.getItem("Spartan.load.failed"), 10) || 0; } catch (_) {}

  function blocked() {
    return started && enabled && (!context || context.state !== "running");
  }

  function updateSound() {
    const on = enabled && !blocked();
    const unavailable = started && (!context || context.state === "closed");
    const title = unavailable ? "Reload for sound" : on ? "Mute sound" : "Enable sound";
    sound.setAttribute("aria-pressed", String(on));
    sound.setAttribute("aria-label", title);
    sound.title = title;
    element("sound-label").textContent = on ? "Sound on" : title;
    sound.classList.toggle("needs-audio", blocked());
  }

  // Resume Unity's existing context inside the user's gesture, including the first
  // interaction after startup or a tab interruption.
  function resumeAudio() {
    if (!context || context.state === "running" || context.state === "closed") return;
    context.resume().then(updateSound, updateSound);
  }
  function resumeIfPlaying() {
    if (started && enabled && !document.hidden) resumeAudio();
  }
  window.addEventListener("pageshow", resumeIfPlaying);
  window.addEventListener("focus", resumeIfPlaying);
  document.addEventListener("visibilitychange", resumeIfPlaying);

  function setMode(next) {
    mode = next;
    enabled = next !== "silent";
    if (!enabled || location.hash === "#silent") {
      const hash = enabled ? "" : "#silent";
      try {
        history.replaceState(history.state, "", location.pathname + location.search + hash);
      } catch (error) {
        // Audio controls still work when a host restricts URL changes.
        console.warn("Could not update the sound preference in the URL.", error);
      }
    }
    updateSound();
  }

  sound.addEventListener("click", () => {
    if (started && (!context || context.state === "closed")) {
      const url = new URL(location.href);
      url.hash = "";
      url.searchParams.set("audio", "on");
      location.replace(url.href);
      return;
    }
    const turnOn = !enabled || blocked();
    if (turnOn) resumeAudio();
    setMode(turnOn ? "on" : "silent");
    if (started) {
      game.SendMessage("Spartan", "SetWebSound", mode);
      canvas.focus({ preventScroll: true });
    }
  });
  window.addEventListener("spartan-audio", event => {
    enabled = event.detail;
    if (enabled && location.hash === "#silent") setMode("on");
    updateSound();
  });
  for (const type of ["pointerdown", "keydown", "touchend"])
    canvas.addEventListener(type, resumeAudio, { passive: true });

  // These are the sparks around the shield rim. Keep the painted contours
  // fixed, even while particles travel across the scene.
  if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
    const sparks=intro.querySelector(".embers");
    for(let i=0;i<16;i++){
      const spark=document.createElement("i");
      spark.style.setProperty("--drift", ((i*17)%31-15)+"cqw");
      spark.style.setProperty("--rise", -(8+(i*7)%20)+"cqw");
      spark.style.animationDuration=(2.3+(i%6)*.42)+"s";
      spark.style.animationDelay=(-i*.61)+"s";
      sparks.append(spark);
    }
  }
  let percent=0;
  function paintProgress(next) {
    if (next<=percent) return;
    percent=next;
    element("fill").style.width = percent + "%";
    element("percent").textContent = percent + "%";
    element("loading").setAttribute("aria-valuenow", String(percent));
  }
  function progress(value) {
    // Unity's download can finish before the island camera presents a frame.
    if (!started && play.hidden) paintProgress(Math.round(value*98));
  }

  // With sound, the island waits for a real press of Play: the same gesture
  // resumes Web Audio. A silent link starts as soon as the island is ready.
  function offerPlay() {
    if (!play.hidden || percent===100) return;
    paintProgress(100);
    setTimeout(() => {
      if (failed || started) return;
      element("loading").hidden = true;
      if (mode === "restore" || !enabled) {
        play.classList.add("with-sound");
        play.querySelector("span").textContent = "Play with sound";
        mutedPlay.hidden = false;
        // A saved mute stays the default keyboard action.
        if (!restore) mutedPlay.focus({ preventScroll: true });
      }
      play.hidden = false;
      if (mutedPlay.hidden || restore) play.focus({ preventScroll: true });
    }, matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 190);
  }
  function startPlayer(withSound) {
    if (started || failed) return;
    pressed = true;
    if (!withSound) mode = "silent";
    else {
      if (!enabled) mode = "restore";
      resumeAudio();
    }
    if (restore) {
      // The recovery option applies to this action only. Future launches
      // honour any subsequent changes to Music or Effects in Settings.
      const url = new URL(location.href);
      url.searchParams.delete("audio");
      try { history.replaceState(history.state, "", url.href); } catch {}
    }
    play.hidden = true;
    mutedPlay.hidden = true;
    showStart();
  }
  play.addEventListener("click", () => startPlayer(true));
  mutedPlay.addEventListener("click", () => startPlayer(false));

  function showStart() {
    if (!game || !ready || failed || started) return;
    if (mode !== "silent" && !pressed) { offerPlay(); return; }
    started = true;
    clearTimeout(timeout);
    game.SendMessage("Spartan", "BeginWebGame", mode);
    updateSound();
    sound.hidden = false;
    element("loading").hidden = true;
    document.body.classList.add("playing");
    const retire = () => {
      if (!failed) intro.hidden = true;
    };
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) retire();
    else {
      // Let Unity present the first gameplay frame behind the same artwork.
      requestAnimationFrame(() => requestAnimationFrame(() => {
        if (failed) return;
        intro.classList.add("departing");
        intro.addEventListener("transitionend", e => {
          if (e.target === intro && e.propertyName === "opacity") retire();
        });
        setTimeout(retire, 600);
      }));
    }
    canvas.focus({ preventScroll:true });
  }

  function problem(message, details) {
    if (failed) return;
    failed = true;
    if (!started) countLoad("failed");
    clearTimeout(timeout);
    console.error(message, details);
    intro.classList.remove("departing");
    intro.hidden = false;
    element("problem").textContent = message;
    element("problem").hidden = false;
    sound.hidden = true;
    element("loading").hidden = true;
    play.hidden = true;
    mutedPlay.hidden = true;
    retry.hidden = false;
  }

  window.addEventListener("spartan-ready", event => {
    enabled = mode !== "silent" && event.detail.enabled;
    context = event.detail.audio;
    if (context) context.addEventListener("statechange", updateSound);
    ready = true;
    // Ready is the success the load timeout waits for; Play may wait as long as the player likes.
    clearTimeout(timeout);
    showStart();
  }, { once: true });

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
      full.title = document.fullscreenElement ? "Exit fullscreen" : "Enter fullscreen";
      full.setAttribute("aria-label", full.title);
    });
  }

  if (!window.WebAssembly || !window.WebGL2RenderingContext) {
    problem("Spartan requires a browser with WebGL 2 and WebAssembly.");
    return;
  }
  const source = document.createElement("script");
  source.src = "Build/Spartan.loader.js?v=09962";
  const loadError = detail => problem("Couldn’t load the game. Check your connection and try again.", detail);
  source.onerror = loadError;
  source.onload = async () => {
    try {
      game = await createUnityInstance(canvas, {
        dataUrl: "Build/Spartan.data.unityweb?v=09962",
        frameworkUrl: "Build/Spartan.framework.js.unityweb?v=09962",
        codeUrl: "Build/Spartan.wasm.unityweb?v=09962",
        // Only the versioned player data is immutable. A new version has a new URL.
        cacheControl(url) {
          return url.endsWith("/Spartan.data.unityweb?v=09962") ? "immutable" : "must-revalidate";
        },
        streamingAssetsUrl: "StreamingAssets",
        companyName: "Spartan",
        productName: "Spartan",
        productVersion: "0.9.9.62",
        // A narrow desktop canvas needs the same text resolution as the phone.
        devicePixelRatio: matchMedia("(pointer: coarse)").matches ? Math.min(window.devicePixelRatio || 1, 1.6) : 1.6,
        autoSyncPersistentDataPath: true,
        showBanner(message, type) {
          if (type === "error") problem("Couldn’t start Spartan. Check that WebGL 2 is enabled.", message);
          else console.warn(message);
        }
      }, progress);
      if (!ready) timeout = setTimeout(() => problem("The island took too long to load. Please try again."), 45000);
      showStart();
    } catch (error) { loadError(error); }
  };
  document.head.append(source);
})();

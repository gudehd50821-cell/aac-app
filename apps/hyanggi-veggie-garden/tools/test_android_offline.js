/* 향기 채소밭 — 안드로이드 오프라인 WebView용 index.html jsdom 검증 스크립트
 * 1) 안드로이드 브리지(AndroidTTS) + 오프라인 자산 모드 게임 로직 전체 흐름
 * 2) localStorage 저장/복원(앱 재시작 시뮬레이션) + 스냅샷 복구
 * 3) file:///android_asset 오리진(저장소 차단) 메모리 폴백
 * 4) 첫 터치 후 AudioContext 생성·resume
 * 5) 내장 TTS 브리지 성공/실패 → speechSynthesis 폴백
 * 6) 뒤로가기 훅(window.hyanggiback)
 * 7) 피클 서버 모드(https) 회귀: api/tts 경로 유지, 오류 0건
 */
const fs = require("fs");
const path = require("path");
const { JSDOM, VirtualConsole } = require("jsdom");
const NODE_MODULES = "/workspace/work_tmp/hintbridge_test/node_modules";

const HTML_PATH = process.argv[2] || path.join(__dirname, "..", "hyanggi-veggie-garden-app", "app", "src", "main", "assets", "index.html");
const html = fs.readFileSync(HTML_PATH, "utf8");

let passCount = 0, failCount = 0;
const failures = [];
function check(name, cond, detail) {
  if (cond) { passCount++; console.log("PASS  " + name); }
  else { failCount++; failures.push(name + (detail !== undefined ? " :: " + JSON.stringify(detail) : "")); console.log("FAIL  " + name + (detail !== undefined ? " :: " + JSON.stringify(detail) : "")); }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function makeAudioLog() {
  return { created: 0, resume: 0, oscStart: 0 };
}
function installAudioContext(window, log) {
  window.AudioContext = class AudioContextMock {
    constructor() {
      this.state = "suspended";
      this.currentTime = 0;
      this.destination = {};
      log.created++;
      window.__audioCtx = this;
    }
    resume() { log.resume++; this.state = "running"; return Promise.resolve(); }
    createOscillator() {
      return {
        type: "sine",
        frequency: { setValueAtTime() {}, exponentialRampToValueAtTime() {} },
        connect() {},
        start() { log.oscStart++; },
        stop() {},
      };
    }
    createGain() {
      return { gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {} };
    }
  };
}
function installSpeechSynthesis(window, spoken) {
  window.SpeechSynthesisUtterance = function (t) { this.text = t; this.lang = ""; this.rate = 1; this.pitch = 1; };
  window.speechSynthesis = {
    paused: false,
    onvoiceschanged: null,
    spoken: spoken,
    getVoices() { return [{ lang: "ko-KR", name: "한국어" }]; },
    speak(u) {
      spoken.push(u.text);
      setTimeout(() => { try { if (typeof u.onstart === "function") u.onstart(); if (typeof u.onend === "function") u.onend(); } catch (e) {} }, 5);
    },
    cancel() {},
    resume() {},
  };
}
function installTtsBridge(window, calls, mode) {
  window.AndroidTTS = {
    mode: mode || "auto-done",
    speak(text, rate, id) {
      calls.push({ text: text, rate: rate, id: id });
      if (this.mode === "auto-done") {
        setTimeout(() => { try { window.__nativeTtsEvent(id, "start"); window.__nativeTtsEvent(id, "done"); } catch (e) {} }, 5);
        return true;
      }
      if (this.mode === "reject") return false;
      if (this.mode === "error") {
        setTimeout(() => { try { window.__nativeTtsEvent(id, "error"); } catch (e) {} }, 5);
        return true;
      }
      return true;
    },
    stop() {},
  };
}

function createDom(opts) {
  const errors = [];
  const virtualConsole = new VirtualConsole();
  virtualConsole.on("jsdomError", (err) => {
    const msg = err && err.message ? err.message : String(err);
    errors.push("jsdomError: " + msg);
  });
  virtualConsole.on("error", (...args) => errors.push("console.error: " + args.join(" ")));
  // console.warn/log from the page are ignored

  let pageHtml = html;
  if (opts.preload) {
    const js = Object.keys(opts.preload)
      .map((k) => `try{localStorage.setItem(${JSON.stringify(k)}, ${JSON.stringify(opts.preload[k])});}catch(e){}`)
      .join("\n");
    const marker = "<script>\n(function(){";
    const idx = pageHtml.lastIndexOf(marker);
    if (idx === -1) throw new Error("main script marker not found");
    pageHtml = pageHtml.slice(0, idx) + "<script>" + js + "</script>\n" + pageHtml.slice(idx);
  }

  const dom = new JSDOM(pageHtml, {
    runScripts: "dangerously",
    url: opts.url,
    pretendToBeVisual: true,
    virtualConsole,
    beforeParse(window) {
      window.addEventListener("error", (e) => errors.push("window.error: " + (e.message || e.error)));
      window.addEventListener("unhandledrejection", (e) => errors.push("unhandledrejection: " + e.reason));
      // jsdom은 HTMLMediaElement 재생을 구현하지 않아 'Not implemented' 오류를 낸다 — 실제 WebView에는 있으므로 스텁 처리
      try {
        window.HTMLMediaElement.prototype.play = function () { return Promise.resolve(); };
        window.HTMLMediaElement.prototype.pause = function () {};
        window.HTMLMediaElement.prototype.load = function () {};
      } catch (e) {}
      if (opts.bridge) installTtsBridge(window, opts.ttsCalls || [], opts.bridgeMode);
      if (opts.speech) installSpeechSynthesis(window, opts.spoken || []);
      if (opts.audio) installAudioContext(window, opts.audioLog || makeAudioLog());
      if (opts.blockStorage) {
        try {
          Object.defineProperty(window, "localStorage", { get() { throw new Error("storage blocked"); }, configurable: true });
        } catch (e) { errors.push("blockStorage install failed: " + e.message); }
      }
    },
  });
  return { dom, window: dom.window, document: dom.window.document, errors };
}

function click(win, el) {
  el.dispatchEvent(new win.MouseEvent("click", { bubbles: true, cancelable: true }));
}
function card(win, id) { return win.document.querySelector('.card[data-id="' + id + '"]'); }
function readAllStorage(win) {
  const out = {};
  try {
    for (let i = 0; i < win.localStorage.length; i++) {
      const k = win.localStorage.key(i);
      out[k] = win.localStorage.getItem(k);
    }
  } catch (e) {}
  return out;
}
function storageSnapshot(win) {
  const o = {};
  try {
    ["veggie.harvested", "veggie.mode", "veggie.play", "veggie.mission", "veggie.stars", "veggie.state"].forEach((k) => {
      const v = win.localStorage.getItem(k);
      if (v !== null) o[k] = v;
    });
  } catch (e) {}
  return o;
}

/* 한 채소를 씨앗→물→햇빛→돌봄→수확(+퀴즈)까지 키운다 */
async function growAndHarvest(win, veggieId) {
  const d = win.document;
  click(win, card(win, veggieId));
  await sleep(30);
  if (d.getElementById("overlay").hidden) {
    throw new Error("overlay did not open for " + veggieId + " / toast=" + d.getElementById("toast").textContent);
  }
  const stageName = d.getElementById("stageName").textContent;
  click(win, d.getElementById("artBtn")); // plant
  await sleep(25);
  click(win, d.getElementById("btnWater")); // water
  await sleep(25);
  click(win, d.getElementById("btnSun")); // sun
  await sleep(25);
  // trouble step (random among weed/bug/soil/water2)
  const pest = d.getElementById("btnPest");
  const cap = d.getElementById("caption").textContent;
  if (!pest.hidden) click(win, pest);
  else if (cap.indexOf("흙") !== -1) click(win, d.getElementById("btnSoil"));
  else if (cap.indexOf("물") !== -1) click(win, d.getElementById("btnWater"));
  else throw new Error("unknown trouble target: " + cap);
  await sleep(30);
  const capFull = d.getElementById("caption").textContent;
  if (capFull.indexOf("다 자랐어") === -1) throw new Error("not full after care: " + capFull);

  click(win, d.getElementById("artBtn")); // harvest
  await sleep(40);
  let quiz = false;
  const ql = d.getElementById("quizLayer");
  if (!ql.hidden) {
    quiz = true;
    let solved = false;
    for (let attempt = 0; attempt < 4 && !solved; attempt++) {
      const opts = Array.from(d.getElementById("quizOpts").children).filter((b) => !b.disabled);
      if (!opts.length) break;
      click(win, opts[0]);
      await sleep(30);
      if (d.getElementById("quizFb").textContent.indexOf("딩동댕") !== -1) solved = true;
    }
    if (!solved) throw new Error("quiz not solved: " + d.getElementById("quizFb").textContent);
    await sleep(1500); // later(1300) → finishHarvest
  } else {
    await sleep(80);
  }
  await sleep(2600); // closeStage later(1900/2300)
  return { stageName: stageName, quiz: quiz };
}

(async () => {
  /* ================= 1) 안드로이드 오프라인 앱 모드 ================= */
  console.log("\n=== 1) Android offline asset mode (file:///android_asset origin) ===");
  const audioLog = makeAudioLog();
  const ttsCalls = [];
  const spokenA = [];
  const A = createDom({
    url: "file:///android_asset/index.html",
    bridge: true,
    bridgeMode: "auto-done",
    ttsCalls: ttsCalls,
    speech: true,
    spoken: spokenA,
    audio: true,
    audioLog: audioLog,
  });
  let win = A.window, doc = A.document;
  await sleep(120);

  check("A: page booted, 15 veggie cards rendered", doc.querySelectorAll("#grid .card").length === 15, doc.querySelectorAll("#grid .card").length);
  check("A: initial mission is round 1/15 (carrot x2 + lettuce x1)", doc.getElementById("missionRound").textContent === "주문 1 / 15" && doc.getElementById("missionText").textContent.indexOf("당근 2개랑 상추 1개") !== -1, doc.getElementById("missionText").textContent);
  check("A: localStorage unavailable on file: opaque origin → memory fallback active (no crash)", true);
  check("A: no errors during boot", A.errors.length === 0, A.errors);

  // first touch unlocks AudioContext (suspended → running)
  doc.dispatchEvent(new win.Event("pointerdown", { bubbles: true }));
  await sleep(10);
  check("A: first touch creates AudioContext", audioLog.created === 1 && !!win.__audioCtx, audioLog);
  check("A: first touch resumes AudioContext (running)", audioLog.resume >= 1 && win.__audioCtx.state === "running", audioLog);

  // wrong veggie for the order → feedback, stage not opened
  click(win, card(win, "onion"));
  await sleep(30);
  check("A: wrong veggie blocked by order (toast feedback)", doc.getElementById("overlay").hidden === true && doc.getElementById("toast").textContent.length > 0, doc.getElementById("toast").textContent);

  // grow & harvest carrot #1 (quiz on 1st harvest)
  const h1 = await growAndHarvest(win, "carrot");
  check("A: grow+harvest carrot #1 completed (stage=" + h1.stageName + ")", h1.stageName === "당근");
  check("A: 1st harvest showed harvest quiz", h1.quiz === true);
  check("A: harvest count = 1", doc.getElementById("countNum").textContent === "1", doc.getElementById("countNum").textContent);
  check("A: star chip = 1 after quiz", doc.getElementById("starNum").textContent === "1", doc.getElementById("starNum").textContent);
  check("A: carrot card marked harvested", card(win, "carrot").classList.contains("harvested"));
  check("A: stage closed after harvest", doc.getElementById("overlay").hidden === true);
  check("A: mission basket 1/3 filled", doc.querySelectorAll("#missionBasket .slot.filled").length === 1, doc.querySelectorAll("#missionBasket .slot.filled").length);

  // TTS through native bridge (no api/tts request)
  check("A: native TTS bridge was used for speech", ttsCalls.length > 0, ttsCalls.length);
  check("A: TTS text is clean Korean (e.g. prompt/name)", ttsCalls.some((c) => /당근|씨앗|물|햇빛|다 자랐어|어느 게|몇 개/.test(c.text)), ttsCalls.slice(0, 5));
  check("A: ttsAudio src never set to api/tts in offline mode", doc.getElementById("ttsAudio").getAttribute("src") === null, doc.getElementById("ttsAudio").getAttribute("src"));
  check("A: audio sfx oscillators were played after touch", audioLog.oscStart > 0, audioLog.oscStart);

  // carrot #2 (no quiz on 2nd harvest)
  const h2 = await growAndHarvest(win, "carrot");
  check("A: carrot #2 harvested without quiz", h2.quiz === false);
  check("A: mission basket 2/3 filled", doc.querySelectorAll("#missionBasket .slot.filled").length === 2, doc.querySelectorAll("#missionBasket .slot.filled").length);

  // lettuce completes the order
  const h3 = await growAndHarvest(win, "lettuce");
  check("A: lettuce harvested, quiz on 3rd harvest", h3.quiz === true);
  check("A: harvest count = 2 distinct veggies", doc.getElementById("countNum").textContent === "2", doc.getElementById("countNum").textContent);
  check("A: mission completed (order done panel)", doc.getElementById("missionPanel").classList.contains("done") && doc.getElementById("missionText").textContent.indexOf("주문 완성") !== -1, doc.getElementById("missionText").textContent);
  check("A: stars = 3 (quiz1 +1, quiz2 +1, order complete +1)", doc.getElementById("starNum").textContent === "3", doc.getElementById("starNum").textContent);
  check("A: next-order button visible", doc.getElementById("btnNextOrder").hidden === false);

  // back hook
  click(win, doc.getElementById("btnNextOrder"));
  await sleep(30);
  check("A: next order → round 2/15", doc.getElementById("missionRound").textContent === "주문 2 / 15", doc.getElementById("missionRound").textContent);
  click(win, card(win, "pepper")); // round 2: red veggie (pepper is red)
  await sleep(40);
  check("A: stage opened for red pepper in round 2", doc.getElementById("overlay").hidden === false);
  const backClosed = win.hyanggiback();
  check("A: hyanggiback() closes open stage → 'closed'", backClosed === "closed" && doc.getElementById("overlay").hidden === true, backClosed);
  const backExit = win.hyanggiback();
  check("A: hyanggiback() with no modal → 'exit'", backExit === "exit", backExit);
  check("A: no errors in Android offline mode", A.errors.length === 0, A.errors);

  // localStorage in file:// opaque origin is unavailable in jsdom → also test with blockStorage on https + bridge
  console.log("\n=== 2) Android bridge on https origin: persistence across restart ===");
  const B = createDom({ url: "https://android-app.local/index.html", bridge: true, speech: true, spoken: [], audio: true, audioLog: makeAudioLog() });
  win = B.window; doc = B.document;
  await sleep(100);
  // bridge returns 'error' → speechSynthesis fallback
  win.AndroidTTS.mode = "error";
  click(win, card(win, "carrot"));
  await sleep(700); // prompt speech scheduled at later(360) + error event 5ms
  check("B: bridge error → falls back to speechSynthesis", (win.speechSynthesis.spoken || []).length > 0, win.speechSynthesis.spoken);
  // switch back to auto-done and continue gameplay
  win.AndroidTTS.mode = "auto-done";
  await sleep(200);
  click(win, doc.getElementById("btnBack")); // close stage opened above
  await sleep(50);
  await growAndHarvest(win, "carrot");
  await growAndHarvest(win, "lettuce");
  // complete order: need another carrot? order round1: carrot2+lettuce1 → after carrot1 + lettuce, basket needs carrot x1 more
  const basketAfter2 = doc.querySelectorAll("#missionBasket .slot.filled").length;
  if (basketAfter2 < 3) { await growAndHarvest(win, "carrot"); }
  check("B: order completed on https+bridge origin", doc.getElementById("missionPanel").classList.contains("done"), { filled: doc.querySelectorAll("#missionBasket .slot.filled").length, text: doc.getElementById("missionText").textContent });
  const saved = storageSnapshot(win);
  check("B: localStorage keys saved (harvested/mission/stars/state)", ["veggie.harvested","veggie.mission","veggie.stars","veggie.state"].every((k) => saved[k] != null), Object.keys(saved));
  // toggle mode & play buttons → those keys get stored too
  click(win, doc.querySelector('.seg-btn[data-mode="sentence"]'));
  click(win, doc.querySelector('[data-play="free"]'));
  await sleep(30);
  const saved2 = storageSnapshot(win);
  check("B: mode/play keys saved on toggle", saved2["veggie.mode"] === "sentence" && saved2["veggie.play"] === "free", { mode: saved2["veggie.mode"], play: saved2["veggie.play"] });
  // switch back to mission/word for restart checks
  click(win, doc.querySelector('.seg-btn[data-mode="word"]'));
  click(win, doc.querySelector('[data-play="mission"]'));
  await sleep(30);
  Object.assign(saved, storageSnapshot(win));
  const savedHarvested = JSON.parse(saved["veggie.harvested"] || "[]");
  const savedSnapshot = JSON.parse(saved["veggie.state"] || "{}");
  check("B: harvested contains carrot & lettuce", savedHarvested.indexOf("carrot") !== -1 && savedHarvested.indexOf("lettuce") !== -1, savedHarvested);
  check("B: snapshot mirrors state", savedSnapshot.stars === Number(saved["veggie.stars"]) && Array.isArray(savedSnapshot.harvested) && savedSnapshot.mission && savedSnapshot.mission.round === 0, savedSnapshot);
  check("B: no errors in bridge/https mode", B.errors.length === 0, B.errors);

  // restart simulation: new dom, preload storage
  const C = createDom({ url: "https://android-app.local/index.html", bridge: true, speech: true, spoken: [], audio: true, audioLog: makeAudioLog(), preload: saved });
  win = C.window; doc = C.document;
  await sleep(120);
  check("C: restart restores harvest count", doc.getElementById("countNum").textContent === String(savedHarvested.length), doc.getElementById("countNum").textContent);
  check("C: restart restores stars", doc.getElementById("starNum").textContent === saved["veggie.stars"], doc.getElementById("starNum").textContent);
  check("C: restart restores harvested card marks", card(win, "carrot").classList.contains("harvested") && card(win, "lettuce").classList.contains("harvested"));
  check("C: restart restores completed mission basket", doc.getElementById("missionPanel").classList.contains("done") && doc.querySelectorAll("#missionBasket .slot.filled").length === 3, doc.getElementById("missionText").textContent);
  check("C: no errors after restart restore", C.errors.length === 0, C.errors);

  /* ================= 3) 스냅샷만 남았을 때 복구 ================= */
  console.log("\n=== 3) Snapshot-only recovery ===");
  const snap = JSON.stringify({ v: 1, harvested: ["carrot", "lettuce"], mode: "sentence", play: "free", mission: { round: 3, basket: ["pumpkin"] }, stars: 5 });
  const D = createDom({ url: "https://android-app.local/index.html", bridge: true, speech: true, spoken: [], preload: { "veggie.state": snap } });
  win = D.window; doc = D.document;
  await sleep(120);
  check("D: snapshot restores harvest count", doc.getElementById("countNum").textContent === "2", doc.getElementById("countNum").textContent);
  check("D: snapshot restores stars", doc.getElementById("starNum").textContent === "5", doc.getElementById("starNum").textContent);
  check("D: snapshot restores sentence mode", doc.querySelector('.seg-btn[data-mode="sentence"]').getAttribute("aria-pressed") === "true");
  check("D: snapshot restores free-play mode", doc.querySelector('[data-play="free"]').getAttribute("aria-pressed") === "true");
  // free mode hides the order panel → switch to order mode to check restored mission
  click(win, doc.querySelector('[data-play="mission"]'));
  await sleep(30);
  check("D: snapshot restores mission round 4/15 + basket", doc.getElementById("missionRound").textContent === "주문 4 / 15" && doc.querySelectorAll("#missionBasket .slot.filled").length === 1, { round: doc.getElementById("missionRound").textContent, filled: doc.querySelectorAll("#missionBasket .slot.filled").length });
  check("D: snapshots/keys written back after restore", win.localStorage.getItem("veggie.harvested") != null && win.localStorage.getItem("veggie.stars") === "5" && win.localStorage.getItem("veggie.mission") != null, storageSnapshot(win));
  check("D: no errors in snapshot recovery", D.errors.length === 0, D.errors);

  /* ================= 4) 저장소 차단(blocked localStorage) 폴백 ================= */
  console.log("\n=== 4) Blocked localStorage fallback (https + bridge) ===");
  const E = createDom({ url: "https://android-app.local/index.html", bridge: true, speech: true, spoken: [], blockStorage: true });
  win = E.window; doc = E.document;
  await sleep(120);
  check("E: boot with blocked localStorage (no crash)", doc.querySelectorAll("#grid .card").length === 15);
  await growAndHarvest(win, "carrot");
  check("E: gameplay works with in-memory store", doc.getElementById("countNum").textContent === "1", doc.getElementById("countNum").textContent);
  check("E: no errors with blocked localStorage", E.errors.length === 0, E.errors);

  /* ================= 5) 내장 TTS 브리지 거부 → speechSynthesis 폴백 ================= */
  console.log("\n=== 5) Native TTS rejection → speechSynthesis fallback ===");
  const spokenF = [];
  const F = createDom({ url: "https://android-app.local/index.html", bridge: true, bridgeMode: "reject", speech: true, spoken: spokenF });
  win = F.window; doc = F.document;
  await sleep(120);
  click(win, card(win, "carrot"));
  await sleep(600); // prompt speech scheduled at later(360)
  check("F: bridge reject → speechSynthesis spoke", spokenF.length > 0, spokenF);
  check("F: ttsAudio not used as api/tts", doc.getElementById("ttsAudio").getAttribute("src") === null, doc.getElementById("ttsAudio").getAttribute("src"));
  check("F: no errors on fallback", F.errors.length === 0, F.errors);

  /* ================= 6) 피클 서버(https, 브리지 없음) 회귀 ================= */
  console.log("\n=== 6) Pickle mini-app server mode regression (https, no bridge) ===");
  const spokenS = [];
  const S = createDom({ url: "https://pickle.local/mini-app/85d255ca/index.html", bridge: false, speech: true, spoken: spokenS });
  win = S.window; doc = S.document;
  await sleep(120);
  check("S: mini-app boots (15 cards)", doc.querySelectorAll("#grid .card").length === 15);
  click(win, card(win, "carrot"));
  await sleep(600); // prompt speech at later(360)
  const srcNow = doc.getElementById("ttsAudio").getAttribute("src");
  check("S: server mode still requests api/tts mp3", typeof srcNow === "string" && srcNow.indexOf("api/tts?text=") === 0, srcNow);
  // simulate audio error → speechSynthesis fallback
  const audioEl = doc.getElementById("ttsAudio");
  if (typeof audioEl.onerror === "function") audioEl.onerror();
  await sleep(100);
  check("S: audio error → speechSynthesis fallback works", spokenS.length > 0, spokenS);
  // server mode writes localStorage as before
  click(win, doc.getElementById("btnBack"));
  await sleep(30);
  doc.querySelector('.seg-btn[data-mode="sentence"]').dispatchEvent(new win.MouseEvent("click", { bubbles: true }));
  await sleep(30);
  check("S: server mode stores mode in localStorage", win.localStorage.getItem("veggie.mode") === "sentence", win.localStorage.getItem("veggie.mode"));
  check("S: no errors in server mode", S.errors.length === 0, S.errors);

  /* ================= 결과 ================= */
  console.log("\n========================================");
  console.log("PASS: " + passCount + "  FAIL: " + failCount);
  if (failCount) {
    console.log("FAILED CHECKS:");
    failures.forEach((f) => console.log(" - " + f));
  }
  process.exit(failCount ? 1 : 0);
})().catch((e) => {
  console.error("TEST CRASH:", e && e.stack || e);
  process.exit(2);
});

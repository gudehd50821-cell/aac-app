/* 고래 탐정: 아니야! 상자 v1.1 — 안드로이드 오프라인 WebView용 index.html jsdom 검증 스크립트
 * 1) AndroidTTS 브리지 + Web Audio + 발화 확인 잠금 + 2인 턴 + 4개 카테고리(숫자/사물/사람/색깔) + 도장 흐름 + 힌트 버튼
 * 2) 비밀 상자 모드(열기/다음 상자/카테고리/커스텀 아이템/도장 5개 축하)
 * 3) 설정 저장(localStorage) 및 재시작 복원
 * 4) TTS 폴백(브리지 없음/거부/예외 → speechSynthesis), 음소거
 * 5) localStorage 차단(메모리 폴백) + 파일 오리진 + 뒤로가기 훅
 */
const fs = require("fs");
const path = require("path");
const { JSDOM, VirtualConsole } = require("jsdom");
const HTML_CANDIDATES = [
  path.join(__dirname, "..", "whale-detective-app", "app", "src", "main", "assets", "index.html"),
  path.join(__dirname, "..", "app", "src", "main", "assets", "index.html"),
];
const HTML_PATH = process.argv[2] || HTML_CANDIDATES.find((p) => fs.existsSync(p));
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
    getVoices() { return [{ lang: "ko-KR", name: "한국어" }]; },
    speak(u) { spoken.push({ text: u.text, lang: u.lang, rate: u.rate, pitch: u.pitch }); },
    cancel() {},
    resume() {},
  };
}
function installTtsBridge(window, calls, mode) {
  window.AndroidTTS = {
    mode: mode || "ok",
    speak(text, rate) {
      calls.push({ text: text, rate: rate });
      if (this.mode === "ok") return true;
      if (this.mode === "reject") return false;
      if (this.mode === "throw") throw new Error("bridge boom");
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
    if (/Could not parse CSS/i.test(msg)) return; // jsdom CSS 파서 한계는 무시
    errors.push("jsdomError: " + msg);
  });
  virtualConsole.on("error", (...args) => errors.push("console.error: " + args.join(" ")));

  let pageHtml = html;
  if (opts.preload) {
    const js = Object.keys(opts.preload)
      .map((k) => `try{localStorage.setItem(${JSON.stringify(k)}, ${JSON.stringify(opts.preload[k])});}catch(e){}`)
      .join("\n");
    const idx = pageHtml.lastIndexOf("<script>");
    if (idx === -1) throw new Error("script marker not found");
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
  if (!el) throw new Error("click target missing");
  el.dispatchEvent(new win.MouseEvent("click", { bubbles: true, cancelable: true }));
}
function change(win, el, value, checked) {
  if (typeof checked === "boolean") el.checked = checked;
  if (value !== undefined) el.value = value;
  el.dispatchEvent(new win.Event("change", { bubbles: true }));
}
function filledStamps(doc) { return doc.querySelectorAll("#stampSlots .stamp-slot.filled").length; }
function lastTts(calls) { return calls.length ? calls[calls.length - 1].text : ""; }
function panelUnlocked(doc) { return doc.getElementById("dadInlinePanel").classList.contains("unlocked"); }
function labelOfChoice(card) {
  const m = card.querySelector(".choice-main");
  if (m) return m.textContent.trim();
  const s = card.querySelector(".choice-sub");
  return s ? s.textContent.trim() : "";
}
function correctLabelFromGrid(doc) {
  const wrongCell = doc.querySelector("#wrongGrid .is-wrong") || doc.querySelector("#wrongGrid .is-fixed");
  if (!wrongCell) return null;
  const sub = wrongCell.querySelector(".cell-sub");
  return sub ? sub.textContent.replace(" 자리", "").trim() : null;
}
function findChoice(doc, label) {
  return Array.from(doc.querySelectorAll("#choicesGrid .choice-card")).find((c) => labelOfChoice(c) === label);
}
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

(async () => {
  /* ================= 1) 안드로이드 오프라인 앱 모드 ================= */
  console.log("\n=== 1) Android offline mode (file:///android_asset origin) ===");
  const audioLog = makeAudioLog();
  const ttsCalls = [];
  const spokenA = [];
  const A = createDom({
    url: "file:///android_asset/index.html",
    bridge: true, bridgeMode: "ok", ttsCalls: ttsCalls,
    speech: true, spoken: spokenA,
    audio: true, audioLog: audioLog,
  });
  let win = A.window, doc = A.document;
  await sleep(150);

  check("1: page booted with title", doc.title.indexOf("고래 탐정") !== -1, doc.title);
  check("1: app header title rendered", doc.querySelector(".app-title").textContent.indexOf("고래 탐정: 아니야! 상자") !== -1);
  check("1: help button (❓) exists in header", !!doc.getElementById("helpBtn"));
  check("1: wrong mode grid has 9 cells, exactly 1 wrong cell", doc.querySelectorAll("#wrongGrid .grid-cell").length === 9 && doc.querySelectorAll("#wrongGrid .is-wrong").length === 1);
  check("1: 3 answer choice cards rendered", doc.querySelectorAll("#choicesGrid .choice-card").length === 3);
  check("1: initial turn is child", doc.getElementById("turnTitle").textContent.indexOf("향기 차례") !== -1, doc.getElementById("turnTitle").textContent);
  check("1: inline dad panel visible and locked at start", !!doc.getElementById("dadInlinePanel") && !panelUnlocked(doc) && doc.getElementById("gateBanner").textContent.indexOf("아니야!") !== -1, doc.getElementById("gateBanner").textContent);
  check("1: locked choices show lock tags", doc.querySelectorAll("#choicesGrid .choice-card.locked .lock-tag").length === 3);
  check("1: initial prompt is the tease text", doc.getElementById("wrongPromptText").textContent.indexOf("맞지?") !== -1, doc.getElementById("wrongPromptText").textContent);
  check("1: initial speak goes through AndroidTTS bridge (not speechSynthesis)", ttsCalls.length >= 1 && spokenA.length === 0, { tts: ttsCalls.length, speech: spokenA.length });
  check("1: initial TTS text is tease text, rate 1.0", lastTts(ttsCalls).indexOf("맞지?") !== -1 && ttsCalls[0].rate === 1, ttsCalls[0]);
  check("1: no errors at boot", A.errors.length === 0, A.errors);

  // first touch unlocks AudioContext
  doc.dispatchEvent(new win.Event("pointerdown", { bubbles: true }));
  await sleep(20);
  check("1: first touch creates AudioContext", audioLog.created === 1 && !!win.__audioCtx, audioLog);
  check("1: first touch resumes AudioContext", audioLog.resume >= 1 && win.__audioCtx.state === "running", audioLog);

  // locked grid tap / choice tap
  const label0 = correctLabelFromGrid(doc);
  const wrongCell0 = doc.querySelector("#wrongGrid .is-wrong");
  click(win, wrongCell0);
  await sleep(20);
  check("1: locked grid tap → '아니야!' tease prompt, no unlock", lastTts(ttsCalls).indexOf("아니야!") !== -1 && lastTts(ttsCalls).indexOf(label0) !== -1 && !panelUnlocked(doc), lastTts(ttsCalls));
  check("1: locked grid tap shows toast asking '아니야!'", doc.getElementById("toast").textContent.indexOf("아니야!") !== -1, doc.getElementById("toast").textContent);
  check("1: sfx (boing) oscillator started", audioLog.oscStart >= 1, audioLog);

  click(win, doc.querySelector("#choicesGrid .choice-card"));
  await sleep(20);
  check("1: locked choice tap → toast asks to say '아니야!'", doc.getElementById("toast").textContent.indexOf("아니야!") !== -1, doc.getElementById("toast").textContent);
  check("1: locked choice tap gives no stamp", filledStamps(doc) === 0);

  // dad unlocks speech gate via inline button
  click(win, doc.getElementById("dadWrongBtn"));
  await sleep(20);
  check("1: dad inline pass unlocks speech gate", panelUnlocked(doc) && doc.getElementById("toast").textContent.indexOf("보기가 열렸어요") !== -1, doc.getElementById("toast").textContent);
  check("1: gate banner changes to unlocked guidance", doc.getElementById("gateBanner").textContent.indexOf("보기가 열렸어요") !== -1, doc.getElementById("gateBanner").textContent);
  check("1: dad pass speaks praise", lastTts(ttsCalls).indexOf("잘 말했어") !== -1, lastTts(ttsCalls));
  check("1: unlocked choices no longer show lock tag", doc.querySelectorAll("#choicesGrid .choice-card.locked").length === 0);

  // wrong choice
  const label1 = correctLabelFromGrid(doc);
  const wrongChoice = Array.from(doc.querySelectorAll("#choicesGrid .choice-card")).find((c) => labelOfChoice(c) !== label1);
  click(win, wrongChoice);
  await sleep(20);
  check("1: wrong choice → retry prompt, no stamp", lastTts(ttsCalls).indexOf("다시 찾아볼까") !== -1 && filledStamps(doc) === 0, lastTts(ttsCalls));

  // correct choice
  const rightChoice = findChoice(doc, label1);
  check("1: correct answer found in choices (numbers)", !!rightChoice && !!label1, { label1 });
  click(win, rightChoice);
  await sleep(40);
  check("1: correct choice → 1 whale stamp filled", filledStamps(doc) === 1, filledStamps(doc));
  check("1: correct choice → ding-dong praise TTS", lastTts(ttsCalls).indexOf("딩동댕") !== -1, lastTts(ttsCalls));
  check("1: correct choice → fixed cell shown", doc.querySelectorAll("#wrongGrid .is-fixed").length === 1 && doc.querySelectorAll("#wrongGrid .is-wrong").length === 0);
  check("1: correct choice → turn switches to dad", doc.getElementById("turnTitle").textContent.indexOf("아빠 차례") !== -1, doc.getElementById("turnTitle").textContent);
  check("1: dad button switches to dad execute label", doc.getElementById("dadWrongBtn").textContent.indexOf("아빠 실행") !== -1, doc.getElementById("dadWrongBtn").textContent);

  await sleep(2300); // next round generated after 2200ms
  check("1: next round auto-generated with a new wrong cell", doc.querySelectorAll("#wrongGrid .is-wrong").length === 1 && doc.querySelectorAll("#wrongGrid .is-fixed").length === 0);
  check("1: turn remains dad after next round", doc.getElementById("turnTitle").textContent.indexOf("아빠 차례") !== -1);

  // blocked during dad turn
  click(win, doc.querySelector("#wrongGrid .grid-cell"));
  await sleep(20);
  check("1: child tap during dad turn is blocked with toast", doc.getElementById("toast").textContent.indexOf("지금은 아빠 차례예요") !== -1, doc.getElementById("toast").textContent);
  check("1: blocked tap gives no stamp", filledStamps(doc) === 1);

  // dad executes in dad turn
  click(win, doc.getElementById("dadWrongBtn"));
  await sleep(40);
  check("1: dad action in dad turn completes round → stamp 2", filledStamps(doc) === 2, filledStamps(doc));
  check("1: turn returns to child after dad action", doc.getElementById("turnTitle").textContent.indexOf("향기 차례") !== -1, doc.getElementById("turnTitle").textContent);
  await sleep(2300);

  // colors category
  click(win, doc.querySelector('#wrongCategoryPills [data-cat="colors"]'));
  await sleep(40);
  check("1: colors category → 9 color swatch cells + 3 choice swatches", doc.querySelectorAll("#wrongGrid .color-swatch").length === 9 && doc.querySelectorAll("#choicesGrid .color-swatch").length === 3, doc.querySelectorAll("#wrongGrid .color-swatch").length);
  check("1: colors category → speech gate resets locked", !panelUnlocked(doc));
  const labelColor = correctLabelFromGrid(doc);
  click(win, doc.getElementById("dadWrongBtn")); // unlock (child turn)
  await sleep(20);
  const rightColor = findChoice(doc, labelColor);
  check("1: colors correct answer found in choices", !!rightColor, { labelColor });
  click(win, rightColor);
  await sleep(40);
  check("1: colors correct choice → stamp 3 + dad turn", filledStamps(doc) === 3 && doc.getElementById("turnTitle").textContent.indexOf("아빠 차례") !== -1, { stamps: filledStamps(doc), turn: doc.getElementById("turnTitle").textContent });
  await sleep(2300);

  // objects category while dad turn → dad action solves directly
  click(win, doc.querySelector('#wrongCategoryPills [data-cat="objects"]'));
  await sleep(40);
  const objSubs = Array.from(doc.querySelectorAll("#wrongGrid .cell-sub")).map((e) => e.textContent);
  const OBJ_NAMES = ["비행기", "자동차", "배", "고래", "개구리", "토끼", "주전자", "컵", "우유"];
  check("1: objects category → 9 emoji cells with 사물 names", doc.querySelectorAll("#wrongGrid .cell-main").length === 9 && OBJ_NAMES.every((n) => objSubs.indexOf(n) !== -1), objSubs);
  click(win, doc.getElementById("dadWrongBtn")); // dad turn → auto-solve
  await sleep(40);
  check("1: objects dad action → stamp 4 + child turn", filledStamps(doc) === 4 && doc.getElementById("turnTitle").textContent.indexOf("향기 차례") !== -1, filledStamps(doc));
  await sleep(2300);

  // people category
  click(win, doc.querySelector('#wrongCategoryPills [data-cat="people"]'));
  await sleep(40);
  const pplSubs = Array.from(doc.querySelectorAll("#wrongGrid .cell-sub")).map((e) => e.textContent);
  const PPL_NAMES = ["할아버지", "할머니", "아빠", "엄마", "선생님", "경찰", "아기", "소방관", "의사"];
  check("1: people category → 9 emoji cells with 사람 names", doc.querySelectorAll("#wrongGrid .cell-main").length === 9 && PPL_NAMES.every((n) => pplSubs.indexOf(n) !== -1), pplSubs);

  // help button (❓) speaks hint
  const beforeHelp = ttsCalls.length;
  click(win, doc.getElementById("helpBtn"));
  await sleep(20);
  check("1: help button speaks hint with correct answer label", ttsCalls.length > beforeHelp && lastTts(ttsCalls).indexOf("틀렸으면 '아니야!'라고 말해줘") !== -1, lastTts(ttsCalls));

  // numbers pill back
  click(win, doc.querySelector('#wrongCategoryPills [data-cat="numbers"]'));
  await sleep(40);
  const numSub = doc.querySelector("#wrongGrid .is-wrong .cell-sub").textContent;
  check("1: numbers category → wrong cell sub is 'N 자리'", /^\d 자리$/.test(numSub), numSub);

  // settings modal + back hook
  click(win, doc.getElementById("settingsBtn"));
  await sleep(10);
  check("1: settings modal opens", doc.getElementById("settingsModal").classList.contains("open"));
  check("1: back hook closes settings modal → 'closed'", win.whaledetectiveback() === "closed" && !doc.getElementById("settingsModal").classList.contains("open"));
  check("1: back hook with no modal → 'exit'", win.whaledetectiveback() === "exit");

  // mute quick toggle (TTS disabled → no new bridge calls)
  click(win, doc.getElementById("muteBtn"));
  await sleep(10);
  check("1: mute button turns both TTS and SFX off (🔇)", doc.getElementById("muteBtn").textContent === "🔇" && doc.getElementById("optTtsEnabled").checked === false && doc.getElementById("optSfxEnabled").checked === false);
  const ttsBeforeMute = ttsCalls.length;
  click(win, doc.querySelector('#wrongCategoryPills [data-cat="numbers"]'));
  await sleep(30);
  check("1: muted → speaking produces no TTS calls", ttsCalls.length === ttsBeforeMute, { before: ttsBeforeMute, after: ttsCalls.length });
  click(win, doc.getElementById("muteBtn"));
  await sleep(10);
  check("1: unmute restores TTS + SFX (🔊)", doc.getElementById("muteBtn").textContent === "🔊" && doc.getElementById("optTtsEnabled").checked === true && doc.getElementById("optSfxEnabled").checked === true);
  check("1: file origin storage limited but app never errors (memory fallback)", A.errors.length === 0, A.errors);
  win.close();

  /* ================= 2) 설정 저장 & 재시작 복원 ================= */
  console.log("\n=== 2) Settings persistence (http origin) ===");
  const ttsB = [], spokenB = [];
  const B = createDom({ url: "http://localhost/index.html", bridge: true, bridgeMode: "ok", ttsCalls: ttsB, speech: true, spoken: spokenB, audio: true });
  win = B.window; doc = B.document;
  await sleep(150);
  check("2: boot ok on http origin", B.errors.length === 0, B.errors);
  let storageOk = false;
  try { storageOk = win.localStorage.getItem("whale_detective_settings") === null; } catch (e) { storageOk = false; }
  check("2: localStorage available on http origin", storageOk);

  click(win, doc.getElementById("settingsBtn"));
  await sleep(10);
  change(win, doc.getElementById("optTtsRate"), "0.8");
  change(win, doc.getElementById("optTurnMode"), undefined, false);
  change(win, doc.getElementById("optSpeechGate"), undefined, false);
  // empty custom name rejected
  doc.getElementById("customNameInput").value = "";
  click(win, doc.getElementById("addCustomItemBtn"));
  await sleep(10);
  check("2: empty custom item name shows toast, not added", doc.getElementById("toast").textContent.indexOf("아이템 이름을 입력") !== -1 && doc.querySelectorAll("#customItemsList .custom-chip").length === 0, doc.getElementById("toast").textContent);
  // valid custom item (objects category)
  doc.getElementById("customEmojiInput").value = "🦖";
  doc.getElementById("customNameInput").value = "티라노";
  doc.getElementById("customCatInput").value = "objects";
  click(win, doc.getElementById("addCustomItemBtn"));
  await sleep(10);
  check("2: custom item added and chip rendered", doc.querySelectorAll("#customItemsList .custom-chip").length === 1 && doc.querySelector("#customItemsList .custom-chip").textContent.indexOf("티라노") !== -1, doc.getElementById("customItemsList").textContent);
  check("2: custom add toast shown", doc.getElementById("toast").textContent.indexOf("티라노") !== -1 && doc.getElementById("toast").textContent.indexOf("추가 완료") !== -1);
  click(win, doc.getElementById("closeSettingsBtn"));
  await sleep(10);
  check("2: turnMode off hides turn banner", doc.getElementById("turnBanner").classList.contains("hidden"));
  check("2: speechGate off unlocks inline dad panel (choices open)", panelUnlocked(doc));
  const savedSettings = JSON.parse(win.localStorage.getItem("whale_detective_settings"));
  check("2: settings saved to localStorage (rate 0.8 / turnMode false / speechGate false)", savedSettings.ttsRate === 0.8 && savedSettings.turnMode === false && savedSettings.speechGate === false, savedSettings);
  const savedItems = JSON.parse(win.localStorage.getItem("whale_detective_custom_items"));
  check("2: custom item saved to localStorage (cat objects)", Array.isArray(savedItems) && savedItems.length === 1 && savedItems[0].name === "티라노" && savedItems[0].emoji === "🦖" && savedItems[0].cat === "objects", savedItems);
  const storageSnapshot = readAllStorage(win);
  win.close();

  const ttsB2 = [];
  const B2 = createDom({ url: "http://localhost/index.html", preload: storageSnapshot, bridge: true, bridgeMode: "ok", ttsCalls: ttsB2, speech: true, spoken: [], audio: true });
  win = B2.window; doc = B2.document;
  await sleep(150);
  check("2R: restart restored custom item chip", doc.querySelectorAll("#customItemsList .custom-chip").length === 1 && doc.getElementById("customItemsList").textContent.indexOf("티라노") !== -1);
  check("2R: restart restored settings UI (rate 0.8, turnMode off, speechGate off)", doc.getElementById("optTtsRate").value === "0.8" && doc.getElementById("optTurnMode").checked === false && doc.getElementById("optSpeechGate").checked === false);
  check("2R: restart restored banner hidden + panel unlocked", doc.getElementById("turnBanner").classList.contains("hidden") && panelUnlocked(doc));
  check("2R: restart initial TTS uses restored rate 0.8 via bridge", ttsB2.length >= 1 && ttsB2[0].rate === 0.8, ttsB2[0]);
  check("2R: no errors after restore", B2.errors.length === 0, B2.errors);
  win.close();

  /* ================= 3) 비밀 상자 모드 + 커스텀 아이템 + 도장 5개 축하 ================= */
  console.log("\n=== 3) Mystery box mode, custom item, 5-stamp celebration ===");
  const ttsC = [], spokenC = [], audioLogC = makeAudioLog();
  const C = createDom({ url: "http://localhost/index.html", bridge: true, bridgeMode: "ok", ttsCalls: ttsC, speech: true, spoken: spokenC, audio: true, audioLog: audioLogC });
  win = C.window; doc = C.document;
  await sleep(150);

  click(win, doc.getElementById("tabMystery"));
  await sleep(40);
  check("3: mystery tab switches view", !doc.getElementById("viewMystery").classList.contains("hidden") && doc.getElementById("viewWrong").classList.contains("hidden") && doc.getElementById("tabMystery").classList.contains("active"));
  check("3: entering mystery speaks prompt via bridge", lastTts(ttsC).indexOf("흔들흔들~ 비밀 상자야") !== -1, lastTts(ttsC));
  check("3: box starts closed with ask prompt", !doc.getElementById("mysteryBox").classList.contains("opened") && doc.getElementById("mysteryPromptText").textContent.indexOf("상자 안에 뭐가") !== -1);
  check("3: mystery inline button visible", !!doc.getElementById("dadMysteryBtn") && doc.getElementById("dadMysteryBtn").textContent.indexOf("아빠 확인") !== -1, doc.getElementById("dadMysteryBtn").textContent);
  click(win, doc.getElementById("mysteryBoxWrapper"));
  await sleep(20);
  check("3: tapping locked box does not open it, asks to say '이게 뭐예요'", !doc.getElementById("mysteryBox").classList.contains("opened") && lastTts(ttsC).indexOf("궁금하면 '이게 뭐예요?'라고 물어봐요") !== -1, lastTts(ttsC));
  check("3: locked box tap shows toast", doc.getElementById("toast").textContent.indexOf("이게 뭐예요") !== -1, doc.getElementById("toast").textContent);

  click(win, doc.getElementById("dadMysteryBtn")); // child turn → open box
  await sleep(40);
  check("3: dad open action reveals box + stamp 1", doc.getElementById("mysteryBox").classList.contains("opened") && filledStamps(doc) === 1, filledStamps(doc));
  const revealedName = doc.querySelector("#revealInfo .reveal-name").textContent.trim();
  check("3: revealed item name and category label shown (no separate next button)", revealedName.length > 0 && doc.querySelector("#revealInfo .reveal-cat").textContent.trim().length > 0 && !doc.getElementById("nextMysteryBtn"), revealedName);
  check("3: dad mystery button becomes '다음 비밀 상자' after open", doc.getElementById("dadMysteryBtn").textContent.indexOf("다음 비밀 상자") !== -1, doc.getElementById("dadMysteryBtn").textContent);
  check("3: opening box speaks '짜잔' + switches to dad turn", lastTts(ttsC).indexOf("짜잔! 이건") !== -1 && doc.getElementById("turnTitle").textContent.indexOf("아빠 차례") !== -1, lastTts(ttsC));

  click(win, doc.getElementById("dadMysteryBtn")); // dad turn + opened → next box
  await sleep(30);
  check("3: dad next box closes box for new item", !doc.getElementById("mysteryBox").classList.contains("opened") && doc.getElementById("mysteryPromptText").textContent.indexOf("상자 안에 뭐가") !== -1);
  check("3: dad turn persists after next box", doc.getElementById("turnTitle").textContent.indexOf("아빠 차례") !== -1);

  click(win, doc.getElementById("dadMysteryBtn")); // dad turn + closed → open
  await sleep(30);
  check("3: dad action in dad turn opens box → stamp 2 + child turn", doc.getElementById("mysteryBox").classList.contains("opened") && filledStamps(doc) === 2 && doc.getElementById("turnTitle").textContent.indexOf("향기 차례") !== -1, filledStamps(doc));

  click(win, doc.getElementById("dadMysteryBtn")); // child turn + opened → next box
  await sleep(30);
  check("3: pressed again after reveal → next closed box without extra stamp", !doc.getElementById("mysteryBox").classList.contains("opened") && filledStamps(doc) === 2 && doc.getElementById("revealInfo").textContent.indexOf("이게 뭐예요") !== -1);

  // category pill: insects_sea
  click(win, doc.querySelector('#mysteryCategoryPills [data-cat="insects_sea"]'));
  await sleep(30);
  check("3: insects_sea pill active", doc.querySelector('#mysteryCategoryPills [data-cat="insects_sea"]').classList.contains("active"));
  click(win, doc.getElementById("dadMysteryBtn"));
  await sleep(30);
  const seaName = doc.querySelector("#revealInfo .reveal-name").textContent.trim();
  const SEA_NAMES = ["사슴벌레", "장수풍뎅이", "나비", "무당벌레", "개미", "꿀벌", "상어", "문어", "거북이", "돌고래"];
  check("3: insects_sea reveal is an insect/sea creature + category label 곤충·바다", SEA_NAMES.indexOf(seaName) !== -1 && doc.querySelector("#revealInfo .reveal-cat").textContent.trim() === "곤충·바다", { seaName });
  click(win, doc.getElementById("dadMysteryBtn")); // next box (dad turn, opened)
  await sleep(30);

  // add custom item (objects) via settings and verify it appears in box pool
  click(win, doc.getElementById("settingsBtn"));
  doc.getElementById("customEmojiInput").value = "🦖";
  doc.getElementById("customNameInput").value = "티라노";
  doc.getElementById("customCatInput").value = "objects";
  click(win, doc.getElementById("addCustomItemBtn"));
  await sleep(10);
  // turn off turnMode & speechGate to loop quickly
  change(win, doc.getElementById("optTurnMode"), undefined, false);
  change(win, doc.getElementById("optSpeechGate"), undefined, false);
  click(win, doc.getElementById("closeSettingsBtn"));
  await sleep(10);
  click(win, doc.querySelector('#mysteryCategoryPills [data-cat="objects"]'));
  await sleep(20);
  check("3: objects mystery pill active", doc.querySelector('#mysteryCategoryPills [data-cat="objects"]').classList.contains("active"));

  let sawCustom = false;
  for (let i = 0; i < 80 && !sawCustom; i++) {
    // closed → open; opened → next box
    click(win, doc.getElementById("dadMysteryBtn"));
    await sleep(4);
    if (doc.getElementById("mysteryBox").classList.contains("opened")) {
      const nm = doc.querySelector("#revealInfo .reveal-name").textContent.trim();
      if (nm === "티라노") sawCustom = true;
    }
  }
  check("3: custom item '티라노' appears in objects mystery box pool", sawCustom, "loop 80 tries");
  await sleep(1000); // celebration modal opens 900ms after 5th stamp
  check("3: 5 stamps → celebration modal opens", doc.getElementById("celebrationModal").classList.contains("open") && filledStamps(doc) === 5, { open: doc.getElementById("celebrationModal").classList.contains("open"), stamps: filledStamps(doc) });
  check("3: celebration confetti pieces spawned", doc.querySelectorAll(".confetti-piece").length > 0, doc.querySelectorAll(".confetti-piece").length);
  check("3: celebration TTS spoken", ttsC.some((c) => c.text.indexOf("고래 도장 다섯 개 완성") !== -1));
  check("3: back hook closes celebration modal → 'closed'", win.whaledetectiveback() === "closed" && !doc.getElementById("celebrationModal").classList.contains("open"));
  doc.getElementById("celebrationModal").classList.add("open");
  click(win, doc.getElementById("resetStampsBtn"));
  await sleep(10);
  check("3: reset stamps → 0 filled, celebration closed", filledStamps(doc) === 0 && !doc.getElementById("celebrationModal").classList.contains("open"));
  check("3: no errors throughout mystery flow", C.errors.length === 0, C.errors);
  win.close();

  /* ================= 4) TTS 폴백 & 음소거 ================= */
  console.log("\n=== 4) TTS fallback ===");
  // (a) no bridge, speechSynthesis present
  const spokenD = [];
  const D = createDom({ url: "http://localhost/index.html", speech: true, spoken: spokenD, audio: true });
  await sleep(150);
  check("4a: no bridge → speechSynthesis used with ko-KR", spokenD.length >= 1 && spokenD[0].lang === "ko-KR" && spokenD[0].text.indexOf("맞지?") !== -1, spokenD[0]);
  check("4a: no errors (no bridge)", D.errors.length === 0, D.errors);
  D.window.close();

  // (b) bridge rejects (returns false) → speechSynthesis fallback
  const ttsE = [], spokenE = [];
  const E = createDom({ url: "http://localhost/index.html", bridge: true, bridgeMode: "reject", ttsCalls: ttsE, speech: true, spoken: spokenE, audio: true });
  await sleep(150);
  check("4b: bridge reject → bridge called then speechSynthesis fallback", ttsE.length >= 1 && spokenE.length >= 1 && spokenE[0].text.indexOf("맞지?") !== -1, { bridge: ttsE.length, speech: spokenE.length });
  check("4b: no errors (bridge reject)", E.errors.length === 0, E.errors);
  E.window.close();

  // (c) bridge throws → caught, speechSynthesis fallback
  const ttsF = [], spokenF = [];
  const F = createDom({ url: "http://localhost/index.html", bridge: true, bridgeMode: "throw", ttsCalls: ttsF, speech: true, spoken: spokenF, audio: true });
  await sleep(150);
  check("4c: bridge throw → caught, speechSynthesis fallback works", ttsF.length >= 1 && spokenF.length >= 1 && spokenF[0].text.indexOf("맞지?") !== -1, { bridge: ttsF.length, speech: spokenF.length });
  check("4c: bridge throw produces no runtime errors", F.errors.length === 0, F.errors);
  F.window.close();

  // (d) bridge ok → speechSynthesis NOT used
  const ttsG = [], spokenG = [];
  const G = createDom({ url: "http://localhost/index.html", bridge: true, bridgeMode: "ok", ttsCalls: ttsG, speech: true, spoken: spokenG, audio: true });
  await sleep(150);
  check("4d: bridge ok → speechSynthesis never used", ttsG.length >= 1 && spokenG.length === 0, { bridge: ttsG.length, speech: spokenG.length });
  G.window.close();

  /* ================= 5) localStorage 차단 + 파일 오리진 ================= */
  console.log("\n=== 5) Storage blocked fallback ===");
  const ttsH = [];
  const H = createDom({ url: "http://localhost/index.html", bridge: true, bridgeMode: "ok", ttsCalls: ttsH, audio: true, blockStorage: true });
  win = H.window; doc = H.document;
  await sleep(150);
  check("5: boots without errors when localStorage throws", H.errors.length === 0, H.errors);
  check("5: grid rendered with storage blocked", doc.querySelectorAll("#wrongGrid .grid-cell").length === 9);
  click(win, doc.getElementById("settingsBtn"));
  doc.getElementById("customEmojiInput").value = "🐙";
  doc.getElementById("customNameInput").value = "문어친구";
  click(win, doc.getElementById("addCustomItemBtn"));
  await sleep(10);
  check("5: adding custom item works in memory when storage blocked", doc.querySelectorAll("#customItemsList .custom-chip").length === 1 && doc.getElementById("customItemsList").textContent.indexOf("문어친구") !== -1);
  change(win, doc.getElementById("optTurnMode"), undefined, false);
  click(win, doc.getElementById("muteBtn"));
  await sleep(10);
  check("5: settings changes work with storage blocked", doc.getElementById("turnBanner").classList.contains("hidden") && doc.getElementById("muteBtn").textContent === "🔇");
  click(win, doc.getElementById("closeSettingsBtn"));
  // play one full round with storage blocked (no errors)
  click(win, doc.getElementById("dadWrongBtn"));
  await sleep(20);
  const lblH = correctLabelFromGrid(doc);
  const rightH = findChoice(doc, lblH);
  click(win, rightH);
  await sleep(40);
  check("5: round completes in memory when storage blocked", filledStamps(doc) === 1);
  check("5: still no errors after interactions", H.errors.length === 0, H.errors);
  win.close();

  console.log("\n========================================");
  console.log("PASS " + passCount + " / FAIL " + failCount);
  if (failures.length) console.log("FAILURES:\n" + failures.join("\n"));
  process.exitCode = failCount ? 1 : 0;
})().catch((e) => {
  console.error("TEST RUNNER ERROR:", e && e.stack || e);
  process.exitCode = 2;
});

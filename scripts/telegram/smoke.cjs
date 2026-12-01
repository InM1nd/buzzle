/**
 * Headless smoke test of the web build at a phone viewport, with a mocked Telegram.WebApp and without it.
 *   NODE_PATH=<dir with puppeteer-core> node scripts/telegram/smoke.cjs [URL]   (default http://127.0.0.1:8098/buzzle/)
 * Screenshots go to screens/telegram/. Exits non-zero on a failed check.
 */
const puppeteer = require("puppeteer-core");
const fs = require("fs");
const URL = process.argv[2] || "http://127.0.0.1:8098/buzzle/";
const VERSION = require("../../app.json").expo.version;
// Keep the general navigation and migration checks away from seasonal auto-open dialogs.
const NOW = new Date(2026, 10, 12, 12).getTime();
const DAY = Math.floor((NOW - new Date(NOW).getTimezoneOffset() * 6e4) / 864e5);
const OUT = __dirname + "/../../screens/telegram";
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (ok, msg) => { console.log((ok ? "ok   " : "FAIL ") + msg); if (!ok) failed++; };

const MOCK = require("./tg-mock.cjs");

async function open(browser, { telegram, seed, clearLocal = true, clearCloud = false }) {
  const page = await browser.newPage();
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await page.setRequestInterception(true);
  page.on("request", (r) => {
    if (telegram && r.url().startsWith("https://telegram.org/js/telegram-web-app.js")) return r.respond({ status: 200, contentType: "application/javascript", body: MOCK });
    r.continue();
  });
  page.on("pageerror", (e) => { console.log("PAGEERROR", e.message); failed++; });
  await page.evaluateOnNewDocument((clearLocal, clearCloud, seed, now) => {
    const RealDate = Date;
    const offset = now - RealDate.now();
    window.Date = class extends RealDate {
      constructor(...args) { super(...(args.length ? args : [RealDate.now() + offset])); }
      static now() { return RealDate.now() + offset; }
    };
    if (sessionStorage.getItem("__init")) return;
    sessionStorage.setItem("__init", "1");
    if (clearLocal) Object.keys(localStorage).filter((k) => k.startsWith("bzz:")).forEach((k) => localStorage.removeItem(k));
    if (clearCloud) Object.keys(localStorage).filter((k) => k.startsWith("__cloud__:")).forEach((k) => localStorage.removeItem(k));
    if (seed) localStorage.setItem("bzz:state:v1", seed);
  }, clearLocal, clearCloud, seed || null, NOW);
  const t0 = Date.now();
  await page.goto(URL, { waitUntil: "load" });
  await page.waitForFunction(() => !document.getElementById("bzz-boot"), { timeout: 20000 });
  const ms = Date.now() - t0;
  await page.evaluate(() => document.fonts.ready);
  await sleep(1200);
  return { page, ms };
}
const byLabel = (page, l) => page.evaluate((l) => { const el = document.querySelector(`[aria-label="${l}"]`); if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, top: r.top }; }, l);
const byText = (page, t) => page.evaluate((t) => {
  const el = [...document.querySelectorAll("div,span")].find((e) => e.textContent.trim() === t && [...e.children].every((c) => c.textContent.trim() !== t));
  if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
}, t);
async function tap(page, sel, wait = 600) {
  const b = sel.label ? await byLabel(page, sel.label) : await byText(page, sel.text);
  if (!b) throw new Error("not found: " + JSON.stringify(sel));
  await page.touchscreen.tap(b.x, b.y);
  await sleep(wait);
}
const shot = (page, n) => page.screenshot({ path: `${OUT}/${n}.png` }).then(() => console.log("     saved screens/telegram/" + n + ".png"));

(async () => {
  const browser = await puppeteer.launch({ executablePath: process.env.CHROME || "/usr/bin/google-chrome", headless: true, args: ["--no-sandbox", "--force-color-profile=srgb"] });
  try {
    // 1) inside (mocked) Telegram, fresh player
    let { page, ms } = await open(browser, { telegram: true });
    console.log(`     boot (mock Telegram, fresh): ${ms} ms`);
    let calls = await page.evaluate(() => window.__tg.calls.slice());
    for (const c of ["ready", "expand", "disableVerticalSwipes", "requestFullscreen", "setHeaderColor:#FFF6E3"]) check(calls.includes(c), "Telegram " + c);
    // v1.4: language picker first; Telegram language (uk) is pre-selected, the player confirms
    check(!!(await byText(page, "Обери мову")), "language picker on first launch (speaks the suggested language)");
    check(await page.evaluate(() => document.querySelector('[aria-label="Українська"]')?.getAttribute("aria-checked") === "true"), "Telegram account language (uk) pre-selected");
    check(!(await byText(page, "Привіт, я Дзизя!")), "nothing starts before the player confirms");
    await shot(page, "tg-00-language");
    await tap(page, { label: "Русский" }, 400);
    check(!!(await byText(page, "Выбери язык")), "picker switches its own language on selection");
    await tap(page, { label: "Продолжить" }, 1200);
    check(!!(await byText(page, "Привет, я Жужа!")), "tutorial in the chosen language (ru)");
    await shot(page, "tg-01-tutorial");
    await tap(page, { text: "Пропустить" }, 900);
    await tap(page, { label: "Забрать награду" }, 2200);
    const gear = await byLabel(page, "Настройки");
    check(gear && gear.top >= 70, `top bar below Telegram header (gear top ${gear && Math.round(gear.top)} px)`);
    await shot(page, "tg-02-hive");
    await tap(page, { label: "Пчёлы" }, 900);
    check(await page.evaluate(() => window.Telegram.WebApp.BackButton.isVisible), "BackButton shown off the home screen");
    await page.evaluate(() => window.__tg.press()); await sleep(700);
    check(await page.evaluate(() => {
      const garden = document.querySelector('[aria-label="Сад"]');
      const segments = garden?.closest('[role="tablist"]');
      return !!segments && getComputedStyle(segments).opacity === "1";
    }), "BackButton returns to the hive");
    check(!(await page.evaluate(() => window.Telegram.WebApp.BackButton.isVisible)), "BackButton hidden on the home screen");
    await tap(page, { label: "Настройки" }, 700);
    check(!!(await byText(page, "В веб- и Telegram-версии напоминания появятся позже.")), "reminders marked as coming later on web");
    check(!!(await byText(page, "В Telegram игра обновляется сама.")), "Telegram: no APK updater, updates come by themselves");
    // switch the language in settings: the whole UI follows
    await tap(page, { label: "English" }, 900);
    check(!!(await byText(page, "Settings")) && !!(await byLabel(page, "Hive")), "language switch in settings (en) applies at once");
    await tap(page, { label: "Русский" }, 900);
    check(!!(await byText(page, "Настройки")), "and back to Russian");
    const lang = await page.evaluate(() => JSON.parse(localStorage.getItem("bzz:state:v1")).settings.lang);
    check(lang === "ru", "language saved");
    await shot(page, "tg-03-settings");
    await page.evaluate(() => window.__tg.press()); await sleep(600);
    await tap(page, { label: "Играть" }, 700);
    await tap(page, { label: "Играть ежедневную головоломку" }, 2200);
    const board = await page.evaluate(() => { const el = document.querySelector('[aria-label="Игровое поле"]'); const r = el.getBoundingClientRect(); return { l: r.left, t: r.top, w: r.width, ta: getComputedStyle(el).touchAction }; });
    check(board.ta === "none", "puzzle board has touch-action: none");
    // drag across the board (whatever it hits; the game ignores invalid steps)
    const s = board.w / 11, h = Math.sqrt(3) * s;
    const pt = (c, r) => ({ x: board.l + s + c * 1.5 * s, y: board.t + h / 2 + r * h + (c & 1 ? h / 2 : 0) });
    await page.mouse.move(pt(3, 3).x, pt(3, 3).y); await page.mouse.down();
    for (const [c, r] of [[3, 4], [4, 4], [4, 3], [5, 3]]) { await page.mouse.move(pt(c, r).x, pt(c, r).y, { steps: 4 }); await sleep(40); }
    await shot(page, "tg-04-puzzle");
    await page.mouse.up(); await sleep(900);
    await page.evaluate(() => window.__tg.press()); await sleep(600);
    check(!!(await byText(page, "Закончить раунд?")), "BackButton in a round asks before leaving");
    await shot(page, "tg-04b-puzzle-back");
    calls = await page.evaluate(() => window.__tg.calls.slice());
    check(calls.some((c) => c.startsWith("haptic.")), "Telegram HapticFeedback used");
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange"))); // not hidden -> no flush; wait for debounce instead
    await sleep(5500);
    const cloudKeys = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("__cloud__:")));
    check(cloudKeys.includes("__cloud__:bzz_meta"), `save written to CloudStorage (${cloudKeys.length} keys)`);
    const honey = await page.evaluate(() => JSON.parse(localStorage.getItem("bzz:state:v1")).honey);
    await page.close();

    // 2) new device: empty local cache, same cloud -> progress restored
    ({ page, ms } = await open(browser, { telegram: true, clearLocal: true }));
    const restored = await page.evaluate(() => JSON.parse(localStorage.getItem("bzz:state:v1") || "{}"));
    check(restored.honey === honey && restored.settings?.tutorialDone, `progress restored from CloudStorage (honey ${restored.honey})`);
    await page.close();

    // 3) existing browser save + empty cloud -> migrated into the cloud; screenshot of a played hive
    const seeds = fs.existsSync("/tmp/bzz-seeds.json") ? JSON.parse(fs.readFileSync("/tmp/bzz-seeds.json", "utf8")) : null;
    if (seeds) {
      const lastTick = NOW - 3 * 3600e3;
      const mid = { ...seeds.mid, hive: { ...seeds.mid.hive, lastTick }, garden: { ...seeds.mid.garden, lastTick }, clock: { ...seeds.mid.clock, maxSeen: lastTick } };
      ({ page, ms } = await open(browser, { telegram: true, seed: JSON.stringify(mid), clearCloud: true }));
      console.log(`     boot (mock Telegram, played save): ${ms} ms`);
      await sleep(1500);
      const hasLogin = await byLabel(page, "Забрать награду"); if (hasLogin) await tap(page, { label: "Забрать награду" }, 2200);
      await sleep(1800);
      await shot(page, "tg-05-hive-played");
      await tap(page, { label: "Сад" }, 900);
      await shot(page, "tg-06-garden");
      const meta = await page.evaluate(() => localStorage.getItem("__cloud__:bzz_meta"));
      check(!!meta, "existing local save migrated to CloudStorage");
      // Surprises has its own tab. The invite button is in Settings.
      await tap(page, { label: "Сюрпризы" }, 900);
      check(!!(await byText(page, "Сундуки")), "surprise tab renders");
      await shot(page, "loot-01-tab");
      await tap(page, { label: "Настройки" }, 700);
      await page.evaluate(() => document.querySelector('[aria-label="Пригласить друга"]').scrollIntoView({ block: "center" }));
      await sleep(400);
      await tap(page, { label: "Пригласить друга" }, 600);
      const link = await page.evaluate(() => window.__tg.calls.find((c) => c.startsWith("openTelegramLink:")) || "");
      check(link.startsWith("openTelegramLink:https://t.me/share/url?url=") && decodeURIComponent(link).includes("https://t.me/Buzzle_game_bot/Buzzle"), "invite uses openTelegramLink → t.me/share/url with the bot link");

      // v1.2.1: rename a bee
      await page.evaluate(() => window.__tg.press()); await sleep(600);
      await tap(page, { label: "Пчёлы" }, 900);
      await tap(page, { label: "Пушинка" }, 900);
      await tap(page, { label: "Переименовать пчелу" }, 600);
      await page.focus('[aria-label="Имя пчелы"]');
      await page.keyboard.type("Зефирка ");
      await page.keyboard.sendCharacter("🐝");
      await sleep(400);
      await shot(page, "rename-01-editor");
      await tap(page, { label: "Сохранить имя" }, 900);
      check(!!(await byText(page, "Зефирка 🐝")), "renamed bee shows its new name");
      await shot(page, "rename-02-sheet");
      await tap(page, { label: "Закрыть" }, 700);
      check(!!(await byLabel(page, "Зефирка 🐝 (Пушинка)")), "collection card uses the custom name");
      await page.evaluate(() => { document.querySelectorAll("div").forEach((d) => { if (d.scrollTop) d.scrollTop = 0; }); });
      await sleep(400);
      await shot(page, "rename-03-collection");
      const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("bzz:state:v1")).beeNames);
      check(saved && saved.pushinka === "Зефирка 🐝", "custom name saved (local)");
      await sleep(4800);
      const cloud = await page.evaluate(() => { const m = JSON.parse(localStorage.getItem("__cloud__:bzz_meta")); let j = ""; for (let i = 0; i < m.n; i++) j += localStorage.getItem(`__cloud__:bzz_${m.slot}_${i}`); return JSON.parse(j).beeNames; });
      check(cloud && cloud.pushinka === "Зефирка 🐝", "custom name saved to CloudStorage");
      await page.close();
    }

    // 3b) A 1.3 save (v4) -> picker pre-selects Russian, then "What's new" once for the current release.
    {
      const v4 = { version: 4, honey: 777, jelly: 2, settings: { tutorialDone: true, haptics: true, notifications: false }, login: { lastDay: DAY, index: 1, streak: 1 }, daily: { results: { 20500: { stars: 1, score: 1100 } } }, clock: { maxSeen: NOW, maxDay: 0 } };
      ({ page } = await open(browser, { telegram: true, seed: JSON.stringify(v4), clearCloud: true }));
      check(await page.evaluate(() => document.querySelector('[aria-label="Русский"]')?.getAttribute("aria-checked") === "true"), "existing player: picker pre-selects their Russian");
      await tap(page, { label: "Продолжить" }, 1200);
      check(!!(await byText(page, `Что нового в ${VERSION}`)), "existing player: «What's new» once after the update");
      await shot(page, "tg-07-whats-new");
      await tap(page, { text: "Отлично!" }, 900);
      const st = await page.evaluate(() => JSON.parse(localStorage.getItem("bzz:state:v1")));
      check(st.settings.langPicked && st.settings.lang === "ru" && st.settings.lastVersion === VERSION, "picker and What's new remembered");
      check(st.early && st.early.early === true && st.early.version === "≤1.3" && /^\d{4}-\d\d-\d\d$/.test(st.early.firstSeen), `early-player flag set (${st.early && st.early.firstSeen})`);
      await sleep(5000);
      const cloudEarly = await page.evaluate(() => { const m = JSON.parse(localStorage.getItem("__cloud__:bzz_meta")); let j = ""; for (let i = 0; i < m.n; i++) j += localStorage.getItem(`__cloud__:bzz_${m.slot}_${i}`); return JSON.parse(j).early; });
      check(cloudEarly && cloudEarly.version === "≤1.3", "early-player flag synced to CloudStorage");
      await page.close();
      ({ page } = await open(browser, { telegram: true, clearLocal: false }));
      check(!(await byText(page, `Что нового в ${VERSION}`)) && !(await byText(page, "Выбери язык")), "neither picker nor What's new comes back");
      await page.close();
    }

    // 4) normal mobile browser (real telegram-web-app.js loads but reports no Telegram) -> localStorage only
    ({ page, ms } = await open(browser, { telegram: false }));
    console.log(`     boot (plain browser): ${ms} ms`);
    check(!!(await byText(page, "Choose your language")), "plain browser: picker defaults to English");
    check(await page.evaluate(() => document.querySelector('[aria-label="English"]')?.getAttribute("aria-checked") === "true"), "English selected by default");
    await tap(page, { label: "Continue" }, 1200);
    check(!!(await byText(page, "Hi, I'm Buzzy!")), "boots in a plain browser (English tutorial)");
    await shot(page, "web-01-browser");
    await page.close();
  } finally {
    await browser.close();
  }
  console.log(failed ? `${failed} check(s) failed` : "all checks passed");
  process.exit(failed ? 1 : 0);
})();

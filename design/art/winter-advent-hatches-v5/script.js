const today = 12;
const missed = new Set([4, 7, 10]);
const opened = new Set([1, 2, 3, 5, 6, 8, 9, 11]);
const rewards = {
  1: ["Гирлянда", "garland"],
  2: ["Фрагмент зимней пчелы", "fragment"],
  3: ["Семена морозника", "seed"],
  5: ["Восковая сота", "chest"],
  6: ["Зимняя шапка и шарф", "hat"],
  8: ["Пряничный домик", "house"],
  9: ["Фрагмент зимней пчелы", "fragment"],
  11: ["Восковая сота", "chest"],
  12: ["Оленьи рожки", "antlers"],
};
const symbols = {
  claimed: "M2.7 6.3 5 8.5 9.5 3.5",
  missed: "M4 2 2 5h3.2M2 5c1-2 2.6-2.9 4.4-2.9 2.2 0 3.6 1.8 3.6 3.7S8.8 9.5 6.7 9.5",
  available: "M6 1.3v9.4M1.3 6h9.4M2.7 2.7l6.6 6.6m0-6.6-6.6 6.6",
};
const stateLabels = { claimed:"получено", missed:"можно добрать", available:"доступно сегодня", future:"ещё закрыто" };
const dialog = document.querySelector("dialog");
const days = document.getElementById("days");
const count = document.getElementById("count");
const progress = document.getElementById("progress");
const title = document.getElementById("dialog-title");
const dateLabel = document.getElementById("dialog-date");
const todayLabel = document.getElementById("today-label");
const resultTitle = document.getElementById("result-title");
const resultDetail = document.getElementById("result-detail");
const resultArt = document.getElementById("result-art");
const replay = dialog.querySelector(".replay");
let timer;

function dayState(day) {
  if (opened.has(day)) return "claimed";
  if (missed.has(day)) return "missed";
  return day === today ? "available" : "future";
}

function createTile(day, featured = false) {
  const state = dayState(day);
  const tile = document.createElement("button");
  tile.type = "button";
  tile.dataset.day = String(day);
  tile.className = `day ${state}${featured ? " featured" : ""}`;
  if (day === 24) tile.classList.add("final-day");
  tile.setAttribute("aria-label", `Окошко ${day}, ${stateLabels[state]}`);

  const sprite = state === "claimed" ? rewards[day][1] : "hatch";
  const symbol = state === "future" ? ""
    : `<svg class="symbol" viewBox="0 0 12 12" aria-hidden="true"><path d="${symbols[state]}"/></svg>`;
  const image = `<img class="day-art" src="art/${sprite}.webp" alt="">`;
  const door = state === "future"
    ? `<span class="locked-door" aria-hidden="true">${image}<span class="door-lock"><span></span></span></span>`
    : image;
  const artwork = day === 24 && state === "future"
    ? `<span class="final-art">${door}<img class="final-gift" src="art/gift-closed.webp" alt=""></span>`
    : door;
  if (featured) {
    const heading = state === "claimed" ? rewards[day][0]
      : day === today ? "Подарок дня"
      : day === 24 ? "Последнее окошко" : "Подарок адвента";
    tile.innerHTML = `<span class="feature-copy">
        <span class="feature-date">${day} декабря</span>
        <strong>${heading}</strong>
      </span>
      ${artwork}
      ${symbol}`;
  } else {
    tile.innerHTML = `<span class="day-number">${day}</span>${symbol}${artwork}`;
  }
  return tile;
}

function updateCalendar() {
  const rows = [];
  for (let start = 1; start <= 24; start += 6) {
    const group = document.createElement("div");
    group.className = "week";
    for (let day = start; day < start + 5; day++) group.append(createTile(day));
    rows.push(group, createTile(start + 5, true));
  }
  days.replaceChildren(...rows);
  count.textContent = `${opened.size} из 24 открыто`;
  progress.value = opened.size;
  todayLabel.textContent = opened.has(today) ? "Подарок дня получен" : "Сегодня · 12 декабря";
}

function setResult(heading, detail, image = "") {
  resultTitle.textContent = heading;
  resultDetail.textContent = detail;
  resultArt.hidden = !image;
  if (image) resultArt.src = `art/${image}.webp`;
  else resultArt.removeAttribute("src");
}

function playOpening() {
  clearTimeout(timer);
  dialog.className = "dialog";
  replay.hidden = true;
  setResult("Подарок дня", "Окошко открывается");
  void dialog.offsetWidth;
  dialog.classList.add("arriving");
  const duration = matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 1590;
  timer = setTimeout(() => {
    setResult("Оленьи рожки", "Праздничный наряд", "antlers");
    replay.hidden = false;
  }, duration);
}

function inspectDay(day) {
  const state = dayState(day);
  const origin = document.activeElement;
  clearTimeout(timer);
  dialog.className = "dialog";
  replay.hidden = true;
  dateLabel.textContent = `${day} декабря`;
  title.textContent = `Окошко ${day}`;
  if (state === "available") {
    opened.add(day);
    updateCalendar();
    dialog.showModal();
    dialog.addEventListener("close", () => days.querySelector(`[data-day="${day}"]`).focus(), {once:true});
    playOpening();
    return;
  }
  dialog.classList.add("information");
  if (state === "claimed") {
    dialog.classList.add("reward-art");
    const [name, sprite] = rewards[day];
    setResult(name, "Награда получена", sprite);
    replay.hidden = day !== today;
  } else if (state === "missed") {
    setResult("Пропущенное окошко", "Можно открыть за сыгранный раунд или 10 пыльцы до 31 декабря.");
  } else {
    setResult("Пока закрыто", `Этот подарок можно открыть ${day} декабря.`);
  }
  dialog.showModal();
  dialog.addEventListener("close", () => origin.focus(), {once:true});
}

document.querySelector(".calendar").addEventListener("click", event => {
  const tile = event.target.closest("button[data-day]");
  if (tile) inspectDay(Number(tile.dataset.day));
});
for (const button of dialog.querySelectorAll(".close, .done")) {
  button.addEventListener("click", () => dialog.close());
}
replay.addEventListener("click", playOpening);
dialog.addEventListener("close", () => clearTimeout(timer));
updateCalendar();

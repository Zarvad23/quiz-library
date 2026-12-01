"use strict";

const MonitorView = {
  query: "",
  compact: false,
  sort: "score",
  expanded: false,
  native: false,
  releasing: false,
  pending: null,
};

function monitorControls() {
  return `<div class="monitor-toolbar">
    <label>Сеанс<select id="run-filter">${monitorSessions(S.monitor)}</select></label>
    <label>Команда<input id="monitor-search" type="search" value="${esc(MonitorView.query)}" placeholder="Поиск по названию"></label>
    <label>Слайд<select id="monitor-jump">${monitorSlideOptions(S.monitor)}</select></label>
    <details class="monitor-view-options"><summary class="btn light">Вид таблицы</summary><div class="panel">
      <label>Порядок команд<select id="monitor-sort"><option value="score" ${MonitorView.sort === "score" ? "selected" : ""}>По баллам</option><option value="name" ${MonitorView.sort === "name" ? "selected" : ""}>По названию</option></select></label>
      <label class="monitor-check"><input id="monitor-compact" type="checkbox" ${MonitorView.compact ? "checked" : ""}> Компактные строки</label>
      <label class="monitor-check"><input id="monitor-show-info" type="checkbox" ${S.monitorShowInfo ? "checked" : ""}> Информационные слайды и ссылки</label>
    </div></details>
    <div class="monitor-downloads" role="group" aria-label="Выгрузка результатов">
      <a id="monitor-export" class="btn light" href="#" hidden>Скачать Excel</a>
      <a id="monitor-export-csv" class="btn light" href="#" hidden title="Скачать результаты в CSV">CSV</a>
    </div>
  </div>`;
}

function monitorSessions(data) {
  return (
    '<option value="">Текущая игра</option>' +
    data.history
      .map(
        (run) =>
          `<option value="${esc(run.id)}" ${S.runFilter === run.id ? "selected" : ""}>${esc(run.title)} · ${new Date(run.started * 1000).toLocaleString("ru-RU")}${run.ended ? " · завершена" : ""}</option>`,
      )
      .join("")
  );
}

function monitorQuestionText(question) {
  const title = questionLabel(question);
  // Remove only a leading numbered heading followed by a separator and text.
  return title.replace(
    /^(?:вопрос|задание|слайд)\s+(?:№\s*)?\d+\s*[.:)–—-]\s*(?=\S)/iu,
    "",
  );
}

function monitorSlideOptions(data) {
  return (
    '<option value="">Выбрать слайд</option>' +
    monitorQuestions(data.quiz)
      .map(
        (q) =>
          `<option value="${esc(q.id)}">${q.ordinal}. ${esc(monitorQuestionText(q).slice(0, 100))}</option>`,
      )
      .join("")
  );
}

function monitorPacing({ run, quiz }) {
  if (!run?.paced || run.ended) return "";
  const count = run.released || 0;
  const next = quiz.questions[count];
  return `<section class="monitor-pacing" aria-label="Управление показом слайдов">
    <div><strong>Открыто ${count} / ${quiz.questions.length}</strong><span>${next ? "Далее: " + esc(questionLabel(next, count)) : "Все слайды открыты"}</span></div>
    ${next ? `<button class="btn primary" data-host-action="release-next" data-run="${esc(run.id)}" data-expected="${count}" ${MonitorView.releasing ? "disabled" : ""}>Показать слайд ${count + 1} ${icon("arrow")}</button>` : ""}
  </section>`;
}

function monitorAnswer(question, answer, teamId) {
  if (!answer)
    return '<span class="monitor-no-answer" aria-label="Нет ответа">—</span>';
  if (question.type === "fields")
    return fieldsMonitorHTML(question, answer, teamId);
  const material = isMaterialSlide(question);
  const state = !answer.final
    ? "draft"
    : material
      ? "neutral"
      : answer.correct
        ? "ok"
        : "bad";
  const label = {
    draft: "Черновик",
    neutral: "Просмотрено",
    ok: "Верно",
    bad: "Неверно",
  }[state];
  const mark = { draft: "◌", neutral: "→", ok: "✓", bad: "×" }[state];
  const details = !answer.final
    ? "Черновик"
    : material
      ? ""
      : `${answer.score}/${question.points} б.${question.type === "text" ? ` · ${answer.similarity}% сходства` : ""}`;
  return `<button class="answer-cell ${state}" data-action="inspect" data-team="${esc(teamId)}" data-question="${esc(question.id)}">
    <b><span aria-label="${label}">${mark}</span> ${esc(material ? "Просмотрено" : answerText(question, answer) || "—")}</b>
    ${details ? `<small>${esc(details)}</small>` : ""}
  </button>`;
}

function monitorRows(data, questions) {
  const { quiz, teams, run } = data;
  const query = MonitorView.query.trim().toLocaleLowerCase("ru");
  const matches = teams.filter((team) =>
    team.name.toLocaleLowerCase("ru").includes(query),
  );
  const ordered = matches.sort(
    (a, b) =>
      (MonitorView.sort === "score" ? b.score - a.score : 0) ||
      a.name.localeCompare(b.name, "ru"),
  );
  const columns = Math.max(1, questions.length) + 2;
  if (!ordered.length)
    return `<tr><td class="monitor-empty-row" colspan="${columns}">${teams.length ? "Команды не найдены" : "Пока нет команд"}</td></tr>`;
  return ordered
    .map((team) => {
      const answers = new Map(
        team.answers.map((answer) => [answer.question_id, answer]),
      );
      const completed = team.answers.filter((answer) => answer.final).length;
      const finished = completed === quiz.questions.length;
      const online = !run.ended && data.now - team.seen < 15;
      return `<tr>
      <td class="monitor-score-cell"><strong class="score">${esc(team.score)}</strong></td>
      <th class="monitor-team-cell" scope="row"><b>${esc(team.name)}</b><small>
        ${!run.ended ? `<i class="presence ${online ? "online" : ""}"></i>${online ? "На связи" : "Нет связи"} · ` : ""}
        ${finished ? "Финиш" : `${completed} / ${quiz.questions.length}`}
      </small></th>
      ${questions.length ? questions.map((q) => `<td>${monitorAnswer(q, answers.get(q.id), team.id)}</td>`).join("") : "<td></td>"}
    </tr>`;
    })
    .join("");
}

function monitorTable(data, questions) {
  return `<colgroup><col class="monitor-score-col"><col class="monitor-team-col">${"<col>".repeat(Math.max(1, questions.length))}</colgroup>
  <thead><tr><th class="monitor-score-cell" scope="col">Баллы</th><th class="monitor-team-cell" scope="col">Команда</th>
  ${
    questions
      .map((q) => {
        const label = monitorQuestionText(q);
        const locked =
          data.run.paced && !data.run.ended && q.ordinal > data.run.released;
        return `<th scope="col" data-monitor-column="${esc(q.id)}" title="${esc(label)}"><span>${isMaterialSlide(q) ? "Слайд" : "Вопрос"} ${q.ordinal}${locked ? " · закрыт" : ""}</span><small>${esc(label)}</small></th>`;
      })
      .join("") || '<th scope="col">Нет видимых слайдов</th>'
  }</tr></thead>
  <tbody>${monitorRows(data, questions)}</tbody>`;
}

function monitorSummary({ quiz, teams, run }) {
  if (!run) return "";
  const answerIds = new Set(
    quiz.questions.filter((q) => !isMaterialSlide(q)).map((q) => q.id),
  );
  let finished = 0,
    answers = 0;
  for (const team of teams) {
    const submitted = team.answers.filter((answer) => answer.final);
    if (submitted.length === quiz.questions.length) finished++;
    answers += submitted.filter((answer) =>
      answerIds.has(answer.question_id),
    ).length;
  }
  return `<div class="monitor-counts"><span>Команды <b>${teams.length}</b></span><span>Ответы <b>${answers}</b></span><span>Финиш <b>${finished}/${teams.length}</b></span></div>
    <div class="monitor-legend"><span class="ok">✓ Верно</span><span class="partial">◐ Частично</span><span class="bad">× Неверно</span><span class="draft">◌ Черновик</span><span>— Нет ответа</span></div>`;
}

function monitor(data) {
  S.monitor = data;
  S.monitorShowInfo ??= localStorage.getItem("pereplet_monitor_info") === "1";
  return shell(
    `<section id="monitor-content" class="monitor-board ${MonitorView.compact ? "monitor-compact" : ""}">
    <header class="monitor-heading">
      <div><h1 id="monitor-title"></h1><p id="monitor-session-status"></p></div>
      <div class="monitor-heading-actions"><span id="connection" class="status"></span>
        <button id="monitor-fullscreen" class="btn light" aria-pressed="false">⛶ На весь экран</button></div>
    </header>
    ${monitorControls()}
    <div id="monitor-pacing"></div>
    <div id="monitor-summary" class="monitor-summary"></div>
    <div id="monitor-empty" class="empty panel"><h2>Нет активной игры</h2><a href="#library" class="btn primary">К викторинам</a></div>
    <div class="table-scroll monitor-scroll panel" role="region" aria-label="Ответы команд" tabindex="0" hidden><table class="monitor-table"></table></div>
  </section>`,
    "monitor",
  );
}

// Update only changed regions so keyboard focus and the scroll container stay in place.
function updateMonitorMarkup(node, html) {
  if (node.monitorMarkup === html) return;
  node.monitorMarkup = html;
  node.innerHTML = html;
}

function updateMonitorTable(data, preserveScroll = true) {
  const content = $("#monitor-content");
  if (!content) return;
  const scroll = content.querySelector(".table-scroll");
  const table = scroll.querySelector("table");
  const questions = monitorQuestions(data.quiz);
  const x = preserveScroll ? scroll.scrollLeft : 0;
  const y = preserveScroll ? scroll.scrollTop : 0;
  const answer = table.contains(document.activeElement)
    ? document.activeElement.dataset
    : null;
  scroll.hidden = !data.run;
  table.style.setProperty("--monitor-questions", questions.length);
  table.classList.toggle(
    "monitor-has-fields",
    questions.some((q) => q.type === "fields"),
  );
  updateMonitorMarkup(table, data.run ? monitorTable(data, questions) : "");
  scroll.scrollLeft = x;
  scroll.scrollTop = y;
  if (
    answer?.team &&
    document.activeElement === document.body &&
    preserveScroll
  ) {
    table
      .querySelector(
        `[data-team="${CSS.escape(answer.team)}"][data-question="${CSS.escape(answer.question)}"]`,
      )
      ?.focus({ preventScroll: true });
  }
}

function updateMonitor(data) {
  const content = $("#monitor-content");
  if (!content) return;
  const sameRun = content.dataset.run === (data.run?.id || "");
  content.dataset.run = data.run?.id || "";
  S.monitor = data;
  const title = $("#monitor-title");
  const name = data.quiz?.title || "Монитор игры";
  if (title.textContent !== name) {
    title.textContent = name;
    title.title = name;
  }
  $("#monitor-session-status").textContent = data.run?.ended
    ? "Игра завершена"
    : data.run
      ? "Игра идёт"
      : "";
  $("#connection").textContent = data.run?.ended ? "Архив" : "Данные актуальны";
  $("#connection").classList.remove("bad");
  $("#monitor-empty").hidden = !!data.run;
  const excel = $("#monitor-export");
  const csv = $("#monitor-export-csv");
  excel.hidden = !data.run || data.excelExport === false;
  csv.hidden = !data.run;
  csv.textContent = excel.hidden ? "Скачать CSV" : "CSV";
  if (data.run) {
    const url = "api.php?action=export&run=" + encodeURIComponent(data.run.id);
    excel.href = url + "&format=xlsx";
    csv.href = url + "&format=csv";
  }
  if ($("#run-filter") !== document.activeElement)
    updateMonitorMarkup($("#run-filter"), monitorSessions(data));
  if ($("#monitor-jump") !== document.activeElement || !sameRun)
    updateMonitorMarkup($("#monitor-jump"), monitorSlideOptions(data));
  $("#monitor-jump").disabled = !monitorQuestions(data.quiz).length;
  const pacing = $("#monitor-pacing");
  const focusRelease = pacing.contains(document.activeElement);
  updateMonitorMarkup(pacing, monitorPacing(data));
  if (focusRelease && document.activeElement === document.body)
    pacing.querySelector("button")?.focus({ preventScroll: true });
  updateMonitorMarkup($("#monitor-summary"), monitorSummary(data));
  updateMonitorTable(data, sameRun);
}

async function refreshMonitor(force = false) {
  if (document.hidden || $("dialog[open]") || !$("#monitor-content")) return;
  const version = pageVersion,
    filter = S.runFilter;
  if (
    !force &&
    MonitorView.pending?.version === version &&
    MonitorView.pending.filter === filter
  )
    return;
  const pending = { version, filter };
  MonitorView.pending = pending;
  const current = () =>
    version === pageVersion &&
    MonitorView.pending === pending &&
    filter === S.runFilter;
  try {
    const data = await api(
      "monitor" + (filter ? "&run=" + encodeURIComponent(filter) : ""),
    );
    if (current() && !$("dialog[open]")) updateMonitor(data);
  } catch {
    const connection = $("#connection");
    if (current() && connection) {
      connection.textContent = "Нет связи с сервером";
      connection.classList.add("bad");
    }
  } finally {
    if (MonitorView.pending === pending) MonitorView.pending = null;
  }
}

function syncMonitorFullscreen() {
  document.documentElement.classList.toggle(
    "monitor-expanded",
    MonitorView.expanded,
  );
  const button = $("#monitor-fullscreen");
  if (!button) return;
  button.textContent = MonitorView.expanded
    ? "↙ Выйти из полноэкранного режима"
    : "⛶ На весь экран";
  button.setAttribute("aria-pressed", String(MonitorView.expanded));
}

function leaveMonitorFullscreen() {
  MonitorView.expanded = false;
  const exitNative =
    MonitorView.native &&
    document.fullscreenElement === document.documentElement;
  MonitorView.native = false;
  syncMonitorFullscreen();
  if (exitNative) document.exitFullscreen().catch(() => {});
}

async function toggleMonitorFullscreen() {
  if (MonitorView.expanded) {
    leaveMonitorFullscreen();
    return;
  }
  MonitorView.expanded = true;
  syncMonitorFullscreen();
  // Fullscreen the document so answer and grading dialogs remain visible.
  try {
    if (
      !document.fullscreenElement &&
      document.documentElement.requestFullscreen
    ) {
      await document.documentElement.requestFullscreen();
      MonitorView.native = true;
      if (!MonitorView.expanded || !$("#monitor-content"))
        leaveMonitorFullscreen();
    }
  } catch {
    // The expanded layout also works when the browser disallows native fullscreen.
  }
}

if (!IS_PAGE_PREVIEW) {
  document.addEventListener("fullscreenchange", () => {
    if (MonitorView.native && !document.fullscreenElement)
      leaveMonitorFullscreen();
  });
  document.addEventListener("keydown", (event) => {
    if (
      event.key === "Escape" &&
      MonitorView.expanded &&
      !document.fullscreenElement &&
      !$("dialog[open]")
    )
      leaveMonitorFullscreen();
  });
  document.addEventListener("click", (event) => {
    if (event.target.closest("#monitor-fullscreen")) toggleMonitorFullscreen();
    const options = $(".monitor-view-options[open]");
    if (options && !options.contains(event.target)) options.open = false;
  });
  document.addEventListener("input", (event) => {
    if (event.target.id !== "monitor-search") return;
    MonitorView.query = event.target.value;
    const scroll = $(".monitor-scroll");
    if (scroll) scroll.scrollTop = 0;
    updateMonitorTable(S.monitor);
  });
  document.addEventListener("change", (event) => {
    const target = event.target;
    if (target.id === "monitor-sort") {
      MonitorView.sort = target.value;
      $(".monitor-scroll").scrollTop = 0;
      updateMonitorTable(S.monitor);
    }
    if (target.id === "monitor-compact") {
      MonitorView.compact = target.checked;
      $("#monitor-content").classList.toggle("monitor-compact", target.checked);
    }
    if (target.id === "monitor-show-info") {
      S.monitorShowInfo = target.checked;
      localStorage.setItem("pereplet_monitor_info", target.checked ? "1" : "0");
      updateMonitor(S.monitor);
    }
    if (target.id === "monitor-jump") {
      const col = $('[data-monitor-column="' + CSS.escape(target.value) + '"]');
      target.value = "";
      if (col) {
        const scroll = $(".monitor-scroll");
        const pinned = $(".monitor-table thead .monitor-team-cell");
        scroll.scrollLeft +=
          col.getBoundingClientRect().left -
          pinned.getBoundingClientRect().right;
      }
    }
  });
}

// Run in the browser console on a disposable monitor page.
(() => {
  clearInterval(poll);
  const fields = Array.from({ length: 12 }, (_, i) => ({
    id: `part-${i}`,
    label: `Поле ${i + 1}. Укажите географический объект`,
    accepted: ["Озеро Байкал"],
    points: 1,
  }));
  const slides = [
    {
      id: "region",
      type: "single",
      text: "Вопрос 1. Где находится озеро Байкал?",
      options: ["Сибирь", "Урал"],
      correct: [0],
      points: 1,
    },
    {
      id: "rivers",
      type: "fields",
      text: "Вопрос №2 — Реки и озёра",
      fields: fields.slice(0, 4),
      points: 4,
    },
    {
      id: "places",
      type: "fields",
      text: "Задание 3: Географические объекты",
      fields,
      points: 12,
    },
    {
      id: "nature",
      type: "single",
      text: "Назовите природную зону",
      options: ["Тайга", "Тундра"],
      correct: [0],
      points: 1,
    },
  ];
  const names = [
    "Эрудиты",
    "Исследователи",
    "Картографы",
    "Северяне",
    "Знатоки",
    "Меридиан",
    "Компас",
    "Горизонт",
    "Географы",
    "Путешественники",
  ];
  const teams = names.map((name, i) => ({
    id: `team-${i}`,
    name,
    seen: 100,
    score: 13 - i,
    answers: slides.slice(0, 3).map((question) => {
      const parts = question.fields?.map((field, j) => ({
        field_id: field.id,
        correct: j % 4 !== i % 4,
        similarity: 92,
        score: Number(j % 4 !== i % 4),
      }));
      return {
        question_id: question.id,
        final: i !== 9,
        correct: !parts,
        value: parts
          ? Object.fromEntries(
              parts.map((part, j) => [
                part.field_id,
                [
                  "Иртыш",
                  "Озеро Байкал",
                  "Самая протяжённая река на этой территории",
                  "Ладожское озеро",
                ][j % 4],
              ]),
            )
          : [0],
        parts,
        score: parts ? parts.reduce((sum, part) => sum + part.score, 0) : 1,
      };
    }),
  }));
  const fixture = {
    run: { id: "geo-demo", paced: true, released: 3, started: 1, ended: null },
    now: 100,
    history: [],
    quiz: {
      title:
        "ПРОЕКТ «ИНТЕЛЛЕКТУАЛЬНЫЕ ИГРЫ — КТО? ГДЕ? КОГДА? ГЕОГРАФИЯ РОССИИ»",
      questions: slides,
    },
    teams,
  };
  $("#app").innerHTML = monitor(fixture);
  updateMonitor(fixture);
  const rows = $$(".monitor-table tbody tr");
  const heights = rows.map((row) => row.getBoundingClientRect().height);
  const row = rows[0],
    cell = row.querySelector('[data-question="places"]');
  const short = row.querySelector('[data-question="rivers"]');
  const similarHeight = Math.abs(cell.offsetHeight - short.offsetHeight) <= 1;
  cell.click();
  const completeDetails = $$("dialog[open] .field-grade-form").length === 12;
  $("dialog")?.close();
  const compact = $("#monitor-compact");
  compact.checked = true;
  compact.dispatchEvent(new Event("change", { bubbles: true }));
  const previewHidden =
    getComputedStyle(cell.querySelector(".monitor-field-preview")).display ===
    "none";
  compact.checked = false;
  compact.dispatchEvent(new Event("change", { bubbles: true }));
  const heading = $("#monitor-title");
  const oneLineTitle =
    innerWidth < 1000 ||
    heading.getBoundingClientRect().height <=
      parseFloat(getComputedStyle(heading).lineHeight) + 1;
  const questionText = $("[data-monitor-column='region'] small").textContent;
  const cleanLabels =
    questionText === "Где находится озеро Байкал?" &&
    $("#monitor-jump").options[2].textContent === "2. Реки и озёра" &&
    monitorQuestionText({ text: "Вопрос 1 класса" }) === "Вопрос 1 класса" &&
    slides[0].text === "Вопрос 1. Где находится озеро Байкал?";
  const readableText =
    parseFloat(
      getComputedStyle(row.querySelector(".monitor-team-cell b")).fontSize,
    ) >= 15 &&
    parseFloat(getComputedStyle(cell.querySelector("b")).fontSize) >= 15;
  window.monitorFieldsTest = {
    passed:
      cleanLabels &&
      oneLineTitle &&
      heading.title === fixture.quiz.title &&
      readableText &&
      similarHeight &&
      heights.every((height) => height < 100) &&
      completeDetails &&
      previewHidden &&
      cell.textContent.includes("9/12 верно") &&
      cell.textContent.includes("9/12 б.") &&
      rows[9].textContent.includes("Черновик"),
    cleanLabels,
    oneLineTitle,
    readableText,
    heights,
    similarHeight,
    completeDetails,
    previewHidden,
  };
})();

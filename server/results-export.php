<?php
declare(strict_types=1);

function result_answers(array $questions, array $teams): Generator
{
    foreach ($teams as $team) {
        $answers = array_column($team["answers"], null, "question_id");
        foreach ($questions as $index => $question) {
            $answer = $answers[$question["id"]] ?? null;
            if (!$answer || is_material_slide($question)) {
                continue;
            }

            $base = [
                "team" => $team["name"],
                "teamScore" => $team["score"],
                "slide" => $index + 1,
                "question" => $question["text"],
                "final" => (bool) $answer["final"],
            ];
            if ($question["type"] === "fields") {
                $parts = array_column($answer["parts"] ?? [], null, "field_id");
                foreach ($question["fields"] as $field) {
                    $part = $parts[$field["id"]] ?? [];
                    $input = $part["input_field_id"] ?? $field["id"];
                    yield $base + [
                        "field" => $field["label"],
                        "value" => (string) ($answer["value"][$input] ?? ""),
                        "correct" => (bool) ($part["correct"] ?? false),
                        "similarity" => (float) ($part["similarity"] ?? 0),
                        "score" => (float) ($part["score"] ?? 0),
                        "maximum" => (float) $field["points"],
                    ];
                }
                continue;
            }

            $value = $answer["value"];
            if (is_array($value)) {
                $value = implode(
                    ", ",
                    array_map(
                        fn($index) => $question["options"][$index] ?? "",
                        $value,
                    ),
                );
            }
            yield $base + [
                "field" => "",
                "value" => (string) $value,
                "correct" => (bool) $answer["correct"],
                "similarity" => (float) $answer["similarity"],
                "score" => (float) $answer["score"],
                "maximum" => (float) $question["points"],
            ];
        }
    }
}

function export_results_csv(array $quiz, array $teams): void
{
    header("Content-Type: text/csv; charset=utf-8");
    header('Content-Disposition: attachment; filename="quiz-results.csv"');
    $file = fopen("php://output", "w");
    fwrite($file, "\xEF\xBB\xBF");
    fputcsv(
        $file,
        [
            "Команда",
            "Баллы",
            "Вопрос",
            "Ответ",
            "Отправлен",
            "Верно",
            "Совпадение %",
            "Баллы за ответ",
            "Максимум за ответ",
        ],
        ";",
        '"',
        "",
        "\r\n",
    );
    foreach (result_answers($quiz["questions"], $teams) as $answer) {
        $text = implode(
            " — ",
            array_filter(
                [$answer["question"], $answer["field"]],
                fn($v) => $v !== "",
            ),
        );
        $row = [
            $answer["team"],
            $answer["teamScore"],
            $text,
            $answer["value"],
            $answer["final"] ? "Да" : "Черновик",
            $answer["correct"] ? "Да" : "Нет",
            $answer["similarity"],
            $answer["final"] ? $answer["score"] : 0,
            $answer["maximum"],
        ];
        $row = array_map(
            fn($v) => is_string($v) &&
            preg_match('/^(?:[\t\r\n]|[\p{Z}\s]*[=+@\-])/u', $v)
                ? "'" . $v
                : $v,
            $row,
        );
        fputcsv($file, $row, ";", '"', "", "\r\n");
    }
    fclose($file);
}

function result_totals(array $questions, array $teams): Generator
{
    $maximum = array_sum(
        array_map(
            fn($question) => is_material_slide($question)
                ? 0
                : $question["points"],
            $questions,
        ),
    );
    $gradedIds = array_fill_keys(
        array_column(
            array_filter(
                $questions,
                fn($question) => !is_material_slide($question),
            ),
            "id",
        ),
        true,
    );
    foreach ($teams as $team) {
        $submitted = array_filter(
            $team["answers"],
            fn($answer) => $answer["final"],
        );
        $answered = count(
            array_filter(
                $submitted,
                fn($answer) => isset($gradedIds[$answer["question_id"]]),
            ),
        );
        yield [
            $team["name"],
            (float) $team["score"],
            $maximum,
            $answered,
            count($gradedIds),
            count($submitted) === count($questions)
                ? "Завершила"
                : ($submitted
                    ? "В процессе"
                    : "Нет отправленных ответов"),
        ];
    }
}

function result_detail_rows(array $questions, array $teams): Generator
{
    foreach (result_answers($questions, $teams) as $answer) {
        $final = $answer["final"];
        yield [
            $answer["team"],
            $answer["slide"],
            $answer["question"],
            $answer["field"],
            $answer["value"],
            $final ? "Отправлен" : "Черновик",
            $final ? ($answer["correct"] ? "Да" : "Нет") : null,
            $final ? $answer["similarity"] : null,
            $final ? $answer["score"] : null,
            $answer["maximum"],
        ];
    }
}

function export_results_xlsx(array $run, array $quiz, array $teams): void
{
    if (!class_exists(ZipArchive::class)) {
        fail(
            "Для Excel нужно включить расширение ZIP в PHP. Можно скачать CSV.",
            503,
        );
    }
    require_once __DIR__ . "/xlsx.php";
    usort(
        $teams,
        fn($a, $b) => $b["score"] <=> $a["score"] ?:
        strnatcasecmp($a["name"], $b["name"]),
    );

    $file = tempnam(sys_get_temp_dir(), "pereplet-");
    if ($file === false) {
        throw new RuntimeException("Не удалось создать файл выгрузки.");
    }

    try {
        create_results_workbook($file, [
            [
                "name" => "Итоги",
                "head" => [
                    "Команда",
                    "Баллы",
                    "Макс. баллов",
                    "Ответов",
                    "Вопросов",
                    "Прохождение",
                ],
                "widths" => [30, 12, 16, 13, 13, 29],
                "rows" => result_totals($quiz["questions"], $teams),
            ],
            [
                "name" => "Ответы",
                "head" => [
                    "Команда",
                    "Слайд",
                    "Вопрос",
                    "Поле",
                    "Ответ",
                    "Статус",
                    "Верно",
                    "Совпадение, %",
                    "Баллы",
                    "Макс. баллов",
                ],
                "widths" => [30, 9, 36, 19, 29, 15, 11, 18, 12, 16],
                "rows" => result_detail_rows($quiz["questions"], $teams),
            ],
        ]);
        $title = trim(
            preg_replace("/[^\p{L}\p{N} _-]+/u", " ", $quiz["title"]),
            " -_",
        );
        $name =
            ($title !== "" ? mb_substr($title, 0, 60) : "Викторина") .
            " — " .
            date("Y-m-d H-i", (int) $run["started"]) .
            ".xlsx";
        header(
            "Content-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        );
        header(
            'Content-Disposition: attachment; filename="quiz-results.xlsx"; filename*=UTF-8\'\'' .
                rawurlencode($name),
        );
        readfile($file);
    } finally {
        unlink($file);
    }
}

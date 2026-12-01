<?php
declare(strict_types=1);

const XLSX_MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const XLSX_DOC_REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const XLSX_PKG_REL = "http://schemas.openxmlformats.org/package/2006/relationships";
const XLSX_DECL = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';

function xlsx_escape(string $text): string
{
    return htmlspecialchars(
        $text,
        ENT_XML1 | ENT_QUOTES | ENT_SUBSTITUTE | ENT_DISALLOWED,
        "UTF-8",
    );
}

function xlsx_text(string $text): string
{
    // Excel reserves _xHHHH_ for escaped characters. Protect literal occurrences.
    return xlsx_escape(preg_replace("/_(?=x[0-9a-f]{4}_)/i", "_x005F_", $text));
}

function xlsx_row(
    int $number,
    array $cells,
    int $height,
    bool $header = false,
): string {
    $style = $header ? 1 : 0;
    $xml =
        '<row r="' .
        $number .
        '"' .
        ($height > 19 ? ' ht="' . $height . '" customHeight="1"' : "") .
        ">";
    foreach ($cells as $column => $value) {
        if ($value === null) {
            continue;
        }
        // The results sheets have fewer than 26 columns.
        $ref = chr(65 + $column) . $number;
        $cell = '<c r="' . $ref . '" s="' . $style . '"';
        if (is_int($value) || is_float($value)) {
            $xml .= $cell . "><v>" . $value . "</v></c>";
        } else {
            $xml .=
                $cell .
                ' t="inlineStr"><is><t xml:space="preserve">' .
                xlsx_text((string) $value) .
                "</t></is></c>";
        }
    }
    return $xml . "</row>";
}

function xlsx_row_height(array $cells, array $widths): int
{
    $lines = 1;
    foreach ($cells as $column => $value) {
        if (!is_string($value)) {
            continue;
        }
        // Allow room for proportional fonts and for words moved to the next line.
        $capacity = max(1, (int) floor($widths[$column] * 0.85));
        $wrapped = 0;
        foreach (preg_split('/\r\n|\r|\n/', $value) as $line) {
            $wrapped += max(1, (int) ceil(mb_strwidth($line) / $capacity));
        }
        $lines = max($lines, $wrapped);
    }
    return min(409, $lines * 15 + 4);
}

function xlsx_write_sheet(string $path, array $sheet): void
{
    $file = fopen($path, "wb");
    if (!$file) {
        throw new RuntimeException("Не удалось записать лист Excel.");
    }
    $write = function (string $xml) use ($file): void {
        if (fwrite($file, $xml) !== strlen($xml)) {
            throw new RuntimeException("Не удалось записать лист Excel.");
        }
    };
    try {
        $write(
            XLSX_DECL .
                '<worksheet xmlns="' .
                XLSX_MAIN .
                '">' .
                '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>' .
                '<selection pane="bottomLeft" activeCell="A2" sqref="A2"/></sheetView></sheetViews>' .
                '<sheetFormatPr defaultRowHeight="19"/><cols>',
        );
        foreach ($sheet["widths"] as $i => $width) {
            $column = $i + 1;
            $write(
                '<col min="' .
                    $column .
                    '" max="' .
                    $column .
                    '" width="' .
                    $width .
                    '" customWidth="1"/>',
            );
        }
        $write("</cols><sheetData>" . xlsx_row(1, $sheet["head"], 25, true));
        $number = 1;
        foreach ($sheet["rows"] as $row) {
            $write(
                xlsx_row(
                    ++$number,
                    $row,
                    xlsx_row_height($row, $sheet["widths"]),
                ),
            );
        }
        $lastColumn = chr(64 + count($sheet["head"]));
        $write(
            '</sheetData><autoFilter ref="A1:' .
                $lastColumn .
                $number .
                '"/></worksheet>',
        );
    } finally {
        fclose($file);
    }
}

function xlsx_styles(): string
{
    return '<styleSheet xmlns="' .
        XLSX_MAIN .
        '">' .
        '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font>' .
        '<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts>' .
        '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>' .
        '<fill><patternFill patternType="solid"><fgColor rgb="FF163C32"/><bgColor indexed="64"/></patternFill></fill></fills>' .
        '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' .
        '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' .
        '<cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>' .
        '<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf></cellXfs>' .
        '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';
}

function create_results_workbook(string $path, array $sheets): void
{
    $zip = new ZipArchive();
    if (
        $zip->open($path, ZipArchive::CREATE | ZipArchive::OVERWRITE) !== true
    ) {
        throw new RuntimeException("Не удалось создать книгу Excel.");
    }
    $tmp = [];
    $closed = false;
    try {
        $elements = "";
        $overrides = "";
        $rels =
            '<Relationship Id="styles" Type="' .
            XLSX_DOC_REL .
            '/styles" Target="styles.xml"/>';
        foreach ($sheets as $i => $sheet) {
            $id = $i + 1;
            $sheetPath = "worksheets/sheet$id.xml";
            $elements .=
                '<sheet name="' .
                xlsx_escape($sheet["name"]) .
                '" sheetId="' .
                $id .
                '" r:id="sheet' .
                $id .
                '"/>';
            $rels .=
                '<Relationship Id="sheet' .
                $id .
                '" Type="' .
                XLSX_DOC_REL .
                '/worksheet" Target="' .
                $sheetPath .
                '"/>';
            $overrides .=
                '<Override PartName="/xl/' .
                $sheetPath .
                '" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>';

            $temp = tempnam(sys_get_temp_dir(), "sheet-");
            if ($temp === false) {
                throw new RuntimeException("Не удалось создать лист Excel.");
            }
            $tmp[] = $temp;
            xlsx_write_sheet($temp, $sheet);
            if (!$zip->addFile($temp, "xl/" . $sheetPath)) {
                throw new RuntimeException("Не удалось добавить лист Excel.");
            }
        }
        $parts = [
            "[Content_Types].xml" =>
                '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' .
                '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' .
                '<Default Extension="xml" ContentType="application/xml"/>' .
                '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' .
                '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' .
                $overrides .
                "</Types>",
            "_rels/.rels" =>
                '<Relationships xmlns="' .
                XLSX_PKG_REL .
                '"><Relationship Id="workbook" Type="' .
                XLSX_DOC_REL .
                '/officeDocument" Target="xl/workbook.xml"/></Relationships>',
            "xl/workbook.xml" =>
                '<workbook xmlns="' .
                XLSX_MAIN .
                '" xmlns:r="' .
                XLSX_DOC_REL .
                '">' .
                "<bookViews><workbookView/></bookViews><sheets>" .
                $elements .
                "</sheets></workbook>",
            "xl/_rels/workbook.xml.rels" =>
                '<Relationships xmlns="' .
                XLSX_PKG_REL .
                '">' .
                $rels .
                "</Relationships>",
            "xl/styles.xml" => xlsx_styles(),
        ];
        foreach ($parts as $name => $xml) {
            if (!$zip->addFromString($name, XLSX_DECL . $xml)) {
                throw new RuntimeException("Не удалось записать книгу Excel.");
            }
        }
        $closed = $zip->close();
        if (!$closed) {
            throw new RuntimeException("Не удалось сохранить книгу Excel.");
        }
    } finally {
        if (!$closed) {
            unset($zip);
        }
        foreach ($tmp as $temp) {
            unlink($temp);
        }
    }
}

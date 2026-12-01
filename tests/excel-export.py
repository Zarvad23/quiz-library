"""Verify the downloadable workbook from the host API on a disposable quiz."""
import io
import json
import os
from pathlib import Path
import xml.etree.ElementTree as ET
import zipfile
import http.cookiejar
import urllib.error
import urllib.request

URL = os.environ["QUIZ_TEST_URL"]
PASSWORD = Path(os.environ["QUIZ_TEST_PASSWORD_FILE"]).read_text().strip()


class Client:
    def __init__(self):
        self.opener = urllib.request.build_opener(
            urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar())
        )
        self.csrf = self.token = ""
        self.csrf = self.call("bootstrap")["csrf"]

    def request(self, action, data=None, status=200):
        request = urllib.request.Request(
            f"{URL}/api.php?action={action}",
            data=None if data is None else json.dumps(data).encode(),
            headers={
                "Content-Type": "application/json",
                "X-CSRF-Token": self.csrf,
                "X-Team-Token": self.token,
            },
        )
        try:
            response = self.opener.open(request, timeout=30)
        except urllib.error.HTTPError as error:
            response = error
        with response:
            body = response.read()
            assert response.code == status, (action, response.code, body[:300])
            return response.headers, body

    def call(self, action, data=None, status=200):
        return json.loads(self.request(action, data, status)[1])


host, participant = Client(), Client()
host.call("login", {"password": PASSWORD})
quiz = {
    "title": "География России",
    "questions": [
        {"id": "intro", "type": "info", "text": "Вступление"},
        {"id": "fields", "type": "fields", "text": "Реки и озёра", "fields": [
            {"id": "river", "label": "Река", "accepted": ["Волга"], "points": 1},
            {"id": "lake", "label": "Озеро", "accepted": ["Байкал"], "points": 2},
        ]},
        {"id": "code", "type": "text", "text": "Запишите код с карты", "accepted": ["01-02"], "points": 1},
        {"id": "year", "type": "text", "text": "Номер маршрута", "accepted": ["0007"], "points": 1},
    ],
}
quiz_id = host.call("save_quiz", {"content": quiz})["id"]
run = host.call("activate", {"id": quiz_id})["id"]
target = f"export&run={run}&format=xlsx"
participant.request(target, status=401)
host.request("export&run=missing&format=xlsx", status=404)
assert host.call("monitor")["excelExport"]


def register(name):
    client = Client()
    team = client.call("join", {"name": name})
    client.token = team["token"]
    return client


def answer(client, question, value, final=True):
    client.call("answer", {"run": run, "question": question, "value": value, "final": final})


team_name = 'Картографы & друзья "Север"'
client = register(team_name)
answer(client, "intro", "")
answer(client, "fields", {"river": "Волга", "lake": "Онежское"})
answer(client, "code", "01-02")
answer(client, "year", "0007")
team = next(t for t in host.call("monitor")["teams"] if t["name"] == team_name)
host.call("grade", {"run": run, "team": team["id"], "question": "fields", "field": "lake", "score": 1.5})
draft = register("В пути")
answer(draft, "intro", "")
answer(draft, "fields", {"river": "Тобол", "lake": "Байкал"}, False)
register("Без ответов")
formula = register("Горизонт")
answer(formula, "intro", "")
answer(formula, "fields", {"river": "Волга", "lake": "Байкал"})
answer(formula, "code", "=2+3")
answer(formula, "year", "0007")
host.call("stop", {})
headers, content = host.request(target)
assert headers.get_content_type() == "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
assert "filename*=UTF-8''" in headers["Content-Disposition"]
if sample := os.environ.get("QUIZ_EXCEL_SAMPLE"):
    Path(sample).write_bytes(content)

ns = {"s": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}
with zipfile.ZipFile(io.BytesIO(content)) as xlsx:
    assert xlsx.testzip() is None
    for name in xlsx.namelist():
        ET.fromstring(xlsx.read(name))
    workbook = ET.fromstring(xlsx.read("xl/workbook.xml"))
    assert [s.attrib["name"] for s in workbook.findall(".//s:sheet", ns)] == ["Итоги", "Ответы"]

    def cells(number):
        sheet = ET.fromstring(xlsx.read(f"xl/worksheets/sheet{number}.xml"))
        assert sheet.find(".//s:pane", ns).attrib["state"] == "frozen"
        assert sheet.find("s:autoFilter", ns) is not None
        assert sheet.find(".//s:f", ns) is None
        typed_rows = []
        for row in sheet.findall(".//s:row", ns):
            typed_rows.append({
                cell.attrib["r"][0]: (
                    cell.findtext("s:is/s:t", "", ns)
                    if cell.attrib.get("t") == "inlineStr"
                    else float(cell.findtext("s:v", namespaces=ns))
                )
                for cell in row
            })
        return typed_rows

    totals = {row["A"]: row for row in cells(1)[1:]}
    assert len(totals) == 4
    assert totals[team_name]["B"] == 4.5 and totals[team_name]["C"] == 5
    assert totals["Без ответов"]["B"] == 0
    details = cells(2)[1:]
    assert all(row["C"] != "Вступление" for row in details)
    own = [row for row in details if row["A"] == team_name]
    assert [row["B"] for row in own] == [2, 2, 3, 4]
    assert own[1]["D"] == "Озеро" and own[1]["I"] == 1.5
    assert own[2]["E"] == "01-02" and own[3]["E"] == "0007"
    assert "=2+3" in [row["E"] for row in details]
    for row in details:
        if row["A"] == "В пути":
            assert row["F"] == "Черновик" and "I" not in row and "G" not in row

print("PASS: archived XLSX download, separate totals and details, numeric fractional grades, literal answers, drafts, empty teams, host access, and frozen/filterable headers.")

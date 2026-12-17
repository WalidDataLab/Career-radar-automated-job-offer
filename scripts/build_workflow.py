"""Assemble workflow/career-radar.json from the files in src/.

Edit the JavaScript in src/, then run:  python scripts/build_workflow.py
"""
import json
import uuid
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "src"
SHEET = {"__rl": True, "mode": "url", "value": "https://docs.google.com/spreadsheets/d/YOUR_SHEET_ID/edit"}


def nid():
    return str(uuid.uuid4())


def code(name):
    return (SRC / name).read_text(encoding="utf-8")


nodes = [
    {"parameters": {"rule": {"interval": [{"field": "cronExpression", "expression": "0 1,7,13,19 * * *"}]}},
     "id": nid(), "name": "Every 6 hours", "type": "n8n-nodes-base.scheduleTrigger", "typeVersion": 1.2, "position": [0, 0]},
    {"parameters": {}, "id": nid(), "name": "Run manually", "type": "n8n-nodes-base.manualTrigger", "typeVersion": 1, "position": [0, 200]},
    {"parameters": {"operation": "read", "documentId": SHEET, "sheetName": {"__rl": True, "mode": "name", "value": "companies"}, "options": {}},
     "id": nid(), "name": "Read companies", "type": "n8n-nodes-base.googleSheets", "typeVersion": 4.5, "position": [240, 100], "alwaysOutputData": True},
    {"parameters": {"operation": "read", "documentId": SHEET, "sheetName": {"__rl": True, "mode": "name", "value": "seen_jobs"}, "options": {}},
     "id": nid(), "name": "Read seen_jobs", "type": "n8n-nodes-base.googleSheets", "typeVersion": 4.5, "position": [480, 100], "alwaysOutputData": True, "executeOnce": True},
    {"parameters": {"jsCode": code("fetch-filter-dedupe.js")}, "id": nid(), "name": "Fetch, filter & dedupe", "type": "n8n-nodes-base.code", "typeVersion": 2, "position": [720, 100]},
    {"parameters": {"jsCode": code("build-digest-email.js")}, "id": nid(), "name": "Build digest email", "type": "n8n-nodes-base.code", "typeVersion": 2, "position": [960, 0]},
    {"parameters": {"sendTo": "YOUR_EMAIL@example.com", "subject": "={{ $json.subject }}", "emailType": "html", "message": "={{ $json.html }}", "options": {"appendAttribution": False}},
     "id": nid(), "name": "Send Gmail", "type": "n8n-nodes-base.gmail", "typeVersion": 2.1, "position": [1200, 0], "webhookId": nid()},
    {"parameters": {"jsCode": code("rows-to-save.js")}, "id": nid(), "name": "Rows to save", "type": "n8n-nodes-base.code", "typeVersion": 2, "position": [960, 220]},
    {"parameters": {"operation": "append", "documentId": SHEET, "sheetName": {"__rl": True, "mode": "name", "value": "seen_jobs"},
                    "columns": {"mappingMode": "autoMapInputData", "value": {}, "matchingColumns": [],
                                "schema": [{"id": c, "displayName": c, "required": False, "defaultMatch": False, "display": True, "type": "string", "canBeUsedToMatch": True}
                                           for c in ["key", "company", "title", "location", "url", "posted", "first_seen"]],
                                "attemptToConvertTypes": False, "convertFieldsToString": True},
                    "options": {}},
     "id": nid(), "name": "Append to seen_jobs", "type": "n8n-nodes-base.googleSheets", "typeVersion": 4.5, "position": [1200, 220]},
    {"parameters": {"content": "## career-radar\nRuns every 6 h (01:00, 07:00, 13:00, 19:00 Europe/Paris).\n\n**Add a company**: one row in the `companies` sheet (company, ats, config JSON, active). No workflow change if its career site uses a supported `ats`.\n\n**Keywords, area, scoring**: `SETTINGS` block at the top of *Fetch, filter & dedupe*.\n\n**Memory**: `seen_jobs` sheet — delete a row to receive that offer again.",
                    "height": 360, "width": 520, "color": 5},
     "id": nid(), "name": "Sticky Note", "type": "n8n-nodes-base.stickyNote", "typeVersion": 1, "position": [-40, -420]},
]
connections = {
    "Every 6 hours": {"main": [[{"node": "Read companies", "type": "main", "index": 0}]]},
    "Run manually": {"main": [[{"node": "Read companies", "type": "main", "index": 0}]]},
    "Read companies": {"main": [[{"node": "Read seen_jobs", "type": "main", "index": 0}]]},
    "Read seen_jobs": {"main": [[{"node": "Fetch, filter & dedupe", "type": "main", "index": 0}]]},
    "Fetch, filter & dedupe": {"main": [[{"node": "Build digest email", "type": "main", "index": 0}, {"node": "Rows to save", "type": "main", "index": 0}]]},
    "Build digest email": {"main": [[{"node": "Send Gmail", "type": "main", "index": 0}]]},
    "Rows to save": {"main": [[{"node": "Append to seen_jobs", "type": "main", "index": 0}]]},
}
wf = {"name": "career-radar", "nodes": nodes, "connections": connections, "active": False,
      "settings": {"executionOrder": "v1", "timezone": "Europe/Paris", "saveManualExecutions": True}, "pinData": {}}
out = ROOT / "workflow" / "career-radar.json"
out.write_text(json.dumps(wf, ensure_ascii=False, indent=2), encoding="utf-8")
print(f"wrote {out.relative_to(ROOT)}")

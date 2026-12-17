# career-radar

![career-radar — automated job-offer monitoring from official career sites](docs/banner.png)

**An n8n automation that watches company career sites and emails you only the new internship offers that match your profile.**

Built to find Data Analyst / Business Intelligence internships in the Lyon area, but every rule — companies, location, contract type, keywords, scoring — is configurable.

- **Official sources only.** Offers come from each company's own career site or from the applicant-tracking system the company itself publishes to (Workday, SmartRecruiters, SAP SuccessFactors…). No job boards, no aggregators, no reposts.
- **One workflow, many companies.** Each company is one row in a Google Sheet. Adding a company that uses a supported platform needs no change to the workflow.
- **Smart filtering.** Location + contract + role matching on the title, then a weighted keyword score on the description for internships whose title is too vague.
- **New offers only.** Already-sent offers are remembered in the sheet; you get one digest email per run, grouped by company.
- **Self-monitoring.** If a site fails or suddenly returns zero offers, the email says so.

---

## How it works

![The career-radar workflow in n8n](docs/workflow.png)

*The workflow in n8n — a real run: 41 companies read, 6 new offers emailed and saved.*

```mermaid
flowchart LR
    T1[⏰ Every 6 hours] --> A
    T2[▶️ Run manually] --> A
    A[📄 Read companies<br/>Google Sheet] --> B[📄 Read seen_jobs<br/>Google Sheet]
    B --> C[🧠 Fetch, filter & dedupe<br/>Code node]
    C --> D[✉️ Build digest email]
    D --> E[📧 Send Gmail]
    C --> F[🗂️ Rows to save]
    F --> G[📄 Append to seen_jobs]
```

1. **Read companies** — one row per company: `company`, `ats`, `config` (JSON), `careers_url`, `active`.
2. **Read seen_jobs** — every offer already emailed (the workflow's memory).
3. **Fetch, filter & dedupe** — for each active company:
   - picks the **adapter** matching its `ats` and fetches the offers (paginated, polite: 2.5 s between calls to the same site — 0.5 s for the SmartRecruiters public API, tested without rate limiting — automatic retry on HTTP 429 / 5xx honouring `Retry-After`);
   - normalises every offer to `{ id, title, location, url, posted }`;
   - keeps offers that are **in the target area**, **internships** (not apprenticeship-only) and **match the wanted roles**; when the location is vague ("Plusieurs emplacements"), the description confirms the city;
   - for area internships with a neutral title, reads the **description** and keeps it if its **keyword score** is high enough (results are cached between scheduled runs);
   - drops offers already in `seen_jobs`.
4. **Build digest email** — one HTML email grouped by company, with a "via la description: SQL, Power BI…" note when an offer passed through scoring, plus a *Sources à vérifier* section for failing sources (health-only alerts are sent once a day).
5. **Append to seen_jobs** — stores the new offers so they are never sent twice.

---

## Supported platforms (adapters)

| `ats` | Platform | Data format | Examples |
|---|---|---|---|
| `smartrecruiters` | SmartRecruiters public API | JSON | Alten, Devoteam, Eurofins, Egis, Assystem, Artelia, Veolia, Mazars… |
| `workday` | Workday CXS | JSON | |
| `phenom` | Phenom People | JSON | Orange, Thales |
| `sf_csb` | SAP SuccessFactors Career Site Builder | JSON | ENGIE |
| `sf_html` | SAP SuccessFactors classic search page | HTML | Renault Trucks (Volvo Group) |
| `sf_rss` | SAP SuccessFactors RSS feed (max 20 results per query) | XML | |
| `talentbrew` | Radancy TalentBrew | JSON wrapping HTML | VINCI, Sanofi |
| `attrax` | Attrax | HTML | Sopra Steria, Accor |
| `talentry` | Talentry | JSON | SNCF |
| `capgemini` · `accenture` · `talan` · `edf` | Company-specific APIs | JSON | |
| `njoyn` | Njoyn | HTML | CGI (inactive) |

The sheet template ships with **41 companies** (40 active).

---

## Filtering & scoring

All rules live in the `SETTINGS` block at the top of [`src/fetch-filter-dedupe.js`](src/fetch-filter-dedupe.js). **[docs/customizing-the-match.md](docs/customizing-the-match.md)** explains each rule and how to switch to another city, to apprenticeships (alternance), to permanent jobs or to another role.

| Step | Rule (default) |
|---|---|
| Area | Lyon and its metropolitan area (Villeurbanne, Saint-Priest, Vénissieux, Écully…), `69xxx` postcodes |
| Contract | internship (`stage`, `stagiaire`, `intern`, `fin d'études`…) in the title or in the site's own contract field; apprenticeship-only offers are dropped |
| Role (title) | Data Analyst, Business Analyst, BI / décisionnel / reporting, Power BI / Power Platform, automation / RPA |
| Excluded (title) | Data Scientist, machine / deep learning, SOC, cyber — unless the title also names a wanted role |

**Description scoring** — only for area internships whose title is neutral. An offer passes from **2.5 points**:

| Weight | Terms |
|---|---|
| 1.5 | Power BI, SQL |
| 1 | Qlik, Tableau, Looker, DAX, Power Query, Power Automate, Power Apps, reporting, dashboards / tableaux de bord, dataviz |
| 0.5 | Excel, Python, VBA, automation / automatisation, KPI |

BI tools weigh more than generic tools on purpose: *Excel + Python* alone is common in engineering internships and should not be enough.

---

## Setup

**Requirements:** a running n8n instance, a Google account (Sheets + Gmail).

1. **Google Sheet**
   Create a spreadsheet with two tabs, `companies` and `seen_jobs`, and import [`sheet-template/companies.csv`](sheet-template/companies.csv) and [`sheet-template/seen_jobs.csv`](sheet-template/seen_jobs.csv) into them (*File → Import → Replace current sheet*).
2. **Import the workflow**
   In n8n: *Import from file* → [`workflow/career-radar.json`](workflow/career-radar.json).
3. **Credentials**
   Create *Google Sheets OAuth2 API* and *Gmail OAuth2 API* credentials, then select them in the three Google Sheets nodes and in *Send Gmail*.
4. **Point the nodes to your sheet**
   In the three Google Sheets nodes choose your spreadsheet (*From list*) and the right tab. In *Send Gmail*, set the recipient(s) — comma-separated for several.
5. **Test, then activate**
   *Execute workflow* once. The first run sends the offers currently open ("Veille activée"); later runs only send new ones.

> **Self-hosted n8n with task runners:** a full run takes a few minutes. If you hit a Code-node timeout, raise `N8N_RUNNERS_TASK_TIMEOUT` (e.g. `900`).

---

## Customizing

- **[Customizing the match](docs/customizing-the-match.md)** — city, internship vs apprenticeship vs CDI, target role, scoring weights.
- **[Adding a company](docs/adding-a-company.md)** — see below.

## Adding a company

See **[docs/adding-a-company.md](docs/adding-a-company.md)** — how to recognise the platform behind a career site with the browser DevTools, and the `config` keys each adapter accepts.

Typical SmartRecruiters row:

```json
{"api": "https://api.smartrecruiters.com/v1/companies/Veolia/postings", "company": "Veolia", "country": "fr", "region": "Auvergne-Rhône-Alpes"}
```

---

## Project structure

```
career-radar/
├── workflow/career-radar.json      # importable n8n workflow (built from src/)
├── src/
│   ├── fetch-filter-dedupe.js      # adapters, filters, scoring, dedupe
│   ├── build-digest-email.js       # HTML digest + health section
│   └── rows-to-save.js             # rows appended to seen_jobs
├── sheet-template/
│   ├── companies.csv               # 41 companies with their config
│   └── seen_jobs.csv               # header only
├── scripts/build_workflow.py       # rebuilds the workflow JSON after editing src/
└── docs/
    ├── banner.png / workflow.png     # README images
    ├── customizing-the-match.md    # area, contract, role, scoring — with recipes
    └── adding-a-company.md         # find a site's platform, config keys
```

Edit the JavaScript in `src/`, then run `python scripts/build_workflow.py` to regenerate the workflow file.

---

## Responsible use

- Only public endpoints that the career sites themselves call are used; no login, no CAPTCHA bypass.
- Requests are spaced (2.5 s per site), retried with back-off on rate limits, and limited to 4 runs a day.
- Check each site's terms of use before adding it, and keep the volume low.

## Roadmap

- Power BI dashboard on `seen_jobs` (offers per company, per month, most requested tools)
- More adapters (Greenhouse, Lever, Teamtailor)
- Optional Telegram / Slack notifications

## Disclaimer

Company names and logos are the property of their respective owners and are shown for illustration only. This project is not affiliated with or endorsed by any of these companies.

## License

[MIT](LICENSE) © 2026 Walid Najjar

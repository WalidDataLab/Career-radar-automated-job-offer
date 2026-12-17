# Adding a company

Each company is one row in the `companies` sheet:

| column | role |
|---|---|
| `company` | display name (used in the email and in the dedupe key) |
| `ats` | which adapter fetches the offers |
| `config` | JSON with the adapter settings — `api` is always the endpoint URL (without query string) |
| `careers_url` | the official career page (fallback link, and for humans) |
| `active` | `TRUE` / `FALSE` |
| `notes` | free text, ignored by the workflow |

If the company uses a platform that already has an adapter, adding it is just a new row.

---

## 1. Find the platform behind the career site

1. Open the company's career page in Chrome, press **F12** → **Network** → filter **Fetch/XHR**, then click 🚫 to clear.
2. Run a search on the site (e.g. "stage").
3. Click the requests that appear and look at **Response / Preview**: the one containing the job titles is the endpoint.
4. Right-click a column header → enable **Domain** to see which server answers.

| You see… | `ats` |
|---|---|
| `api.smartrecruiters.com` or "Apply" links to `jobs.smartrecruiters.com/{Company}/…` | `smartrecruiters` |
| `…myworkdayjobs.com/wday/cxs/{tenant}/{site}/jobs` | `workday` |
| `POST /widgets` and a `phApp` variable in the page | `phenom` |
| `POST /services/recruiting/v1/jobs` | `sf_csb` (if it answers 401, use `sf_html`) |
| a `/search/?q=…&locationsearch=…` page listing `tr.data-row` rows | `sf_html` |
| `/search-jobs/results?…` returning `{ results: "<html…>" }` | `talentbrew` |
| `attrax-vacancy-tile` in the page HTML | `attrax` |
| `POST /internal-gw/search` | `talentry` |

Quick check of the response: starts with `{` / `[` → JSON API · `<!DOCTYPE html>` → HTML page · `<?xml … <rss>` → RSS feed.

---

## 2. Config keys per adapter

| `ats` | keys | notes |
|---|---|---|
| `smartrecruiters` | `api`, `company`, `country`, `region` | `company` = identifier in `jobs.smartrecruiters.com/{company}`. Avoid `region`: offers with an empty or differently spelled region (`Rhône Alpes`) are silently dropped by the API |
| `workday` | `api`, `host`, `tenant`, `site`, `locale`, `appliedFacets`, `searchText` | location facet ids are listed in the `facets` part of the response |
| `phenom` | `api`, `host`, `lang`, `country`, `keywords`, `selected_fields`, `jobPath` | |
| `sf_csb` | `api`, `host`, `locale`, `locations[]` (or `location`), `keywords` | the location search is literal: list the nearby cities too |
| `sf_html` | `api`, `host`, `locale`, `searches[]` | each search is `{"q": "", "location": "France"}`; reads every page, complete list |
| `sf_rss` | `api`, `host`, `locale`, `queries[]` | max 20 results per query and relevance-ranked → can miss offers; prefer `sf_html` |
| `talentbrew` | `api`, `host`, `lang`, `keywords`, `facets[]` | prefer a region facet with an empty keyword, e.g. `"keywords": "", "facets": [{"id": "3017382-11071625", "type": 3}]` (Auvergne-Rhône-Alpes). Facet ids are the `data-id` / `data-facet-type` of the filter checkboxes in the `filters` part of the response. A keyword such as `stage` misses offers whose text doesn't contain it |
| `attrax` | `api`, `host`, `q` | |
| `talentry` | `api`, `host`, `keyword` | |
| `capgemini` | `api`, `location`, `country_code` | |
| `accenture` | `api`, `country`, `lang`, `site` | |
| `talan` | `api`, `lang`, `country`, `jobUrl` | `jobUrl` contains `{id}` |
| `edf` | `api`, `apiKey`, `contract` | the public key is sent by edf.fr's own job page — find it in the `x-api-key` request header (DevTools) |
| `njoyn` | `api`, `host`, `clid`, `city` | |

Keys are case-sensitive (`apiKey` ≠ `apikey`). Unknown keys are ignored.

---

## 3. Discovering companies on SmartRecruiters

SmartRecruiters has a public cross-company search used by `jobs.smartrecruiters.com`:

```
https://jobs.smartrecruiters.com/sr-jobs/search?limit=100&keyword=Lyon%20stage
```

It returns at most 100 offers per query (no paging), so vary the keywords and group the results by `company.identifier`. Use it **only for discovery** — monitoring stays on each company's own postings endpoint. Skip recruitment agencies.

---

## 4. Check it works

Run the workflow and open the last item of *Fetch, filter & dedupe* (`_type: "summary"`). Each company has a `health` entry:

```json
{ "company": "Veolia", "ok": true, "raw": 83, "kept": 0, "viaDesc": 0, "descErrors": 0, "error": "" }
```

- `ok: false` → the request failed (`error` says why)
- `raw: 0` → nothing was read — wrong `api` / `company`, or the site changed
- `raw` = offers read, `kept` = offers that passed the filters (title or description)

---

## 5. Audit a source (are we missing offers?)

Compare what the adapter returns with what the site publishes, for the same scope:

1. On the site, list every offer of the area with the widest possible query (no keyword, region/city filter only), and keep the internships.
2. Run the adapter's request and do the same.
3. Every offer of step 1 must be in step 2.

Gaps found this way so far, and the fix:

| Source | Gap | Fix |
|---|---|---|
| SmartRecruiters `region` filter | offers with no region or `Rhône Alpes` instead of `Auvergne-Rhône-Alpes`. Tested alternative `region=Rhône Alpes` + `q=Lyon`: 55 requests instead of 86, but still missed 15 Lyon-area offers (no region, city = Villeurbanne, Feyzin…). `city` is exact and single-valued (one request per city) | read all of France, filter locally; 0.5 s pace for this API |
| TalentBrew keyword `stage` | internships whose text says `stagiaire` / `internship` only | region facet + empty keyword |
| SuccessFactors RSS | relevance-ranked, max 20 → some offers never returned | `sf_html` (full search page) |
| "Plusieurs emplacements", "2 sites" | no city in the location field | the description is read to confirm the city |

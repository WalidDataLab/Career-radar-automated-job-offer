# How matching works — and how to change it

Every offer goes through the same pipeline, whatever site it comes from:

```
fetch (sheet config)  →  area?  →  contract?  →  role in the title?  ──yes──▶ KEEP
                                                      │ no (title is neutral)
                                                      ▼
                                       description score ≥ threshold?  ──yes──▶ KEEP (via description)
                                                      │ no
                                                      ▼
                                                    drop
```

There are **two places** to change behaviour:

| Where | What it controls |
|---|---|
| `SETTINGS` at the top of the **Fetch, filter & dedupe** node (`src/fetch-filter-dedupe.js`) | the rules: area, contract, role, description scoring |
| the **`config`** column of the `companies` sheet | what each site is *asked for* (search keyword, city, region…) before the rules run |

Changing the rules is usually enough. When some sites search server-side (keyword `stage`, location `Lyon`…), change their `config` too — otherwise they never return the offers the new rules are looking for.

All text is compared **without accents** and **case-insensitively** (`Décisionnel` = `decisionnel`), except where a regex says otherwise.

---

## 1. Area — `locationRegex`

```js
locationRegex: /\b(lyon|villeurbanne|venissieux|saint[- ]?priest|...|69\d{3})\b|\((69|rhone)\)/i,
locationExclude: /gare de lyon/i,
```

An offer is in the area when its location matches `locationRegex` (after removing `locationExclude`). Some sites already filter by location server-side; those offers are trusted.

**Example — Paris and its inner suburbs**

```js
locationRegex: /\b(paris|la defense|courbevoie|puteaux|nanterre|issy[- ]les[- ]moulineaux|boulogne[- ]billancourt|levallois|neuilly|saint[- ]denis|montreuil|7[5]\d{3}|9[234]\d{3})\b|\((75|92|93|94)\)/i,
locationExclude: /(?!)/,   // nothing to exclude
```

**Sheet `config` to change for a new area**

| `ats` | key | Lyon value | example for Paris |
|---|---|---|---|
| `capgemini` | `location` | `Lyon` | `Paris` |
| `sf_csb` (ENGIE) | `location` | `Lyon` | `Paris` |
| `smartrecruiters` | `region` | `Auvergne-Rhône-Alpes` | check the exact label in the API response (`location.region`) — some companies use `Île-de-France`, others `IDF`; or remove `region` to read all of France |
| `phenom` (Thales) | `keywords` | `Lyon` | `Paris` |
| `attrax` | `q` | `stage lyon` | `stage paris` |
| `sf_rss` | `queries` | `stage Lyon`, `stagiaire Saint Priest`… | `stage Paris`, `stagiaire Paris`… |
| `workday` | `appliedFacets.locations` | Lyon facet ids | ids from the `facets` of the response |

---

## 2. Contract — `contractRegex` / `contractExcludeRegex`

```js
contractRegex:        /\b(stage|stagiaire|intern|internship|fin d.etudes|pfe)\b/i,
contractExcludeRegex: /\b(alternan\w*|apprenti\w*|apprentissage|work[- ]?study)\b/i,
```

- The contract is accepted when `contractRegex` matches the **title** or the **site's own contract field** (`Stage`, `internship`, `Convention de stage`…).
- It is refused when the title names an excluded contract **and not** the wanted one ("Alternance – Data Analyst" is dropped, "Stage ou Alternance – BI" is kept).

**Apprenticeship (alternance) instead of internship**

```js
contractRegex:        /\b(alternan\w*|apprenti\w*|apprentissage|contrat (de )?pro\w*|work[- ]?study)\b/i,
contractExcludeRegex: /\b(stage|stagiaire|fin d.etudes|pfe)\b/i,
```

Then, in the sheet, replace the search word `stage` by `alternance`:

| company | key | from | to |
|---|---|---|---|
| Orange (`phenom`) | `keywords` | `stage` | `alternance` |
| VINCI, Sanofi (`talentbrew`) | `keywords` | `stage` | `alternance` |
| SNCF (`talentry`) | `keyword` | `stage` | `alternance` |
| Sopra Steria, Accor (`attrax`) | `q` | `stage lyon` | `alternance lyon` |
| Renault Trucks (`sf_rss`) | `queries` | `stage …`, `stagiaire …` | `alternance Lyon`, `alternant Lyon`, `apprentissage Lyon`… |
| EDF (`edf`) | `contract` | `Stage` | the label shown in edf.fr's contract filter (e.g. `Alternance`) |

SmartRecruiters, Capgemini, Accenture, Talan and ENGIE read all offers and need no change.

**Internship *and* apprenticeship**

```js
contractRegex:        /\b(stage|stagiaire|intern|internship|fin d.etudes|pfe|alternan\w*|apprenti\w*|apprentissage)\b/i,
contractExcludeRegex: /(?!)/,   // never matches
```

…and use two rows per server-side company if needed (one with `stage`, one with `alternance`), or a broader keyword.

**Permanent jobs (CDI)**

```js
contractRegex:        /\b(cdi|permanent|full[- ]time|temps plein)\b/i,
contractExcludeRegex: /\b(stage|stagiaire|alternan\w*|apprenti\w*|cdd|interim)\b/i,
```

---

## 3. Role — `dataRegex`, `excludeRegex`, `keepAnywayRegex`

```js
dataRegex:       /\b(data ?analy\w*|business ?analy\w*|business intelligence|bi|decisionnel\w*|power ?(bi|platform|apps?|automate)|reporting|dashboards?|...|automation|automatisation|rpa)\b/i,
excludeRegex:    /\b(data ?scien\w*|machine learning|deep learning|soc|cyber\w*|pentest\w*)\b/i,
keepAnywayRegex: /\b(data ?analy\w*|business ?analy\w*|business intelligence|power ?(bi|platform))\b/i,
```

- **`dataRegex`** — the title must contain one of these to be kept directly.
- **`excludeRegex`** — titles with these words are dropped, and their description is not even scored…
- **`keepAnywayRegex`** — …unless the title also contains one of these ("Data Analyst / Data Scientist" is kept).

**Example — management control / finance**

```js
dataRegex:    /\b(controle de gestion|controleur de gestion|fp&a|business partner finance|analyste financier\w*|reporting financier|consolidation)\b/i,
excludeRegex: /\b(comptable|audit)\b/i,
```

**Example — data science instead (the opposite of the default)**

```js
dataRegex:    /\b(data ?scien\w*|machine learning|deep learning|ia|intelligence artificielle|nlp|computer vision)\b/i,
excludeRegex: /(?!)/,
```

Tip: test a regex in the browser console before pasting it:
`/\b(controle de gestion)\b/i.test("Stage Contrôle de gestion".normalize('NFD').replace(/[\u0300-\u036f]/g,''))`

---

## 4. Description scoring — `descTerms`, `descMinScore`

Only for offers that passed **area + contract** but whose title is neutral (and not excluded). The description is fetched once and cached between scheduled runs.

```js
descTerms: [
  ['Power BI', /\bpower ?bi\b/i, 1.5], ['SQL', /\bsql\b/i, 1.5],
  ['Qlik', /\bqlik\w*/i, 1], ['reporting', /\breporting\b/i, 1], ...
  ['Excel', /\bexcel\b/i, 0.5], ['Python', /\bpython\b/i, 0.5], ...
],
descMinScore: 2.5,
descRequireBI: false,
maxDescFetchPerRun: 30,
```

Each entry is `[label shown in the email, regex, points]`. A term counts once, however many times it appears.

| Want to… | Change |
|---|---|
| be stricter | raise `descMinScore` (e.g. `3`) |
| catch more | lower it (e.g. `2`) |
| value a tool more | raise its points (e.g. `['Python', /\bpython\b/i, 1]`) |
| add a tool | add an entry, e.g. `['dbt', /\bdbt\b/i, 1]` |
| require at least one BI tool | `descRequireBI: true` (list in `descBIAnchors`) |
| turn description scoring off | `descMinScore: 999` |

How the default weights behave on real offers:

| Offer (Lyon internships) | Terms found | Score | Result |
|---|---|---|---|
| Contrôle commande procédés | Power BI, reporting, tableaux de bord | 3.5 | ✅ |
| Amélioration processus transport | SQL, Python, automatisation | 2.5 | ✅ |
| Data ingénierie | SQL, Python | 2.0 | ❌ |
| Génie civil – géotechnique | Excel, Python, VBA, automatisation | 2.0 | ❌ |

---

## 5. Ready-made profiles

| Profile | `contractRegex` | `dataRegex` | notes |
|---|---|---|---|
| Data / BI internship, Lyon (default) | stage… | Data Analyst, BA, BI, Power Platform, automation | — |
| Data / BI apprenticeship, Lyon | alternance… | same | change `stage` → `alternance` in the sheet (§2) |
| Data / BI internship, Paris | stage… | same | change `locationRegex` + city/region keys (§1) |
| Finance internship, Lyon | stage… | contrôle de gestion, FP&A… | adapt `descTerms` (Excel, SAP, consolidation…) |

After any change: **Save** the node, run **Execute workflow**, and read the `health` entries (`raw` = offers read, `kept` = offers matched, `viaDesc` = matched through the description).

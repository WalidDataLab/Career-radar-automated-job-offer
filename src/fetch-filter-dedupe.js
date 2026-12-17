// =====================================================================
//  career-radar — fetch + filter + dedupe (n8n Code node)
//  One adapter per job-site technology. A company = one row in the
//  "companies" sheet: company | ats | config (JSON) | careers_url | active
//  config.api = the endpoint URL (without query string). If empty, the
//  adapter falls back to its built-in default.
// =====================================================================

// ---------- SETTINGS (edit here) ----------
const SETTINGS = {
  // Lyon metropolitan area (matched on the job location, accents ignored)
  locationRegex: /\b(lyon|villeurbanne|venissieux|saint[- ]?priest|bron|ecully|limonest|dardilly|vaulx[- ]en[- ]velin|caluire|oullins|rillieux|meyzieu|decines|tassin|champagne[- ]au[- ]mont[- ]d.or|marcy[- ]l.etoile|craponne|saint[- ]genis|givors|chassieu|corbas|mions|neuville[- ]sur[- ]saone|genas|saint[- ]fons|pierre[- ]benite|sainte[- ]foy[- ]les[- ]lyon|charbonnieres|francheville|irigny|feyzin|69\d{3})\b|\((69|rhone)\)/i,
  // locations that don't name a city ("Plusieurs emplacements", "2 sites"…): the description decides
  ambiguousLocationRegex: /\b(plusieurs (emplacements|sites|lieux|localisations)|multiple locations|\d+ (sites|locations|lieux|emplacements))\b/i,
  // words that make a false Lyon match
  locationExclude: /gare de lyon/i,
  // wanted roles (title): Data Analyst, Business Analyst, BI, Power Platform, automation
  dataRegex: /\b(data ?analy\w*|analyste?s? (de |des )?donnees|analyses? (de |des )?donnees|business ?analy\w*|analyste (business|fonctionnel\w*|bi|decisionnel\w*|reporting)|business intelligence|bi|decisionnel\w*|power ?(bi|platform|apps?|automate)|tableau|qlik|looker|reporting|dashboards?|tableaux? de bord|dataviz|data ?visuali[sz]ation|automation|automatisation|hyper ?automation|rpa)\b/i,
  // titles to drop even if they match: data science / ML, security
  excludeRegex: /\b(data ?scien\w*|machine learning|deep learning|soc|cyber\w*|pentest\w*)\b/i,
  // ...unless the title also clearly names a wanted role ("Data Analyst / Data Scientist")
  keepAnywayRegex: /\b(data ?analy\w*|business ?analy\w*|business intelligence|power ?(bi|platform))\b/i,
  // wanted contract — matched on the title AND on the site's own contract field
  contractRegex: /\b(stage|stagiaire|intern|internship|fin d.etudes|pfe)\b/i,
  // contract to drop when it's the only one named in the title (e.g. "Alternance - …")
  contractExcludeRegex: /\b(alternan\w*|apprenti\w*|apprentissage|work[- ]?study)\b/i,
  maxPages: 15,
  // description scoring — only for Lyon internships whose TITLE didn't match the wanted roles
  descTerms: [
    // BI tools — strongest signal
    ['Power BI', /\bpower ?bi\b/i, 1.5], ['SQL', /\bsql\b/i, 1.5],
    ['Qlik', /\bqlik\w*/i, 1], ['Tableau', /\bTableau\b(?!\s+de\s+bord)/, 1], ['Looker', /\blooker\b/i, 1],
    ['DAX', /\bDAX\b/, 1], ['Power Query', /\bpower ?query\b/i, 1],
    // Power Platform
    ['Power Automate', /\bpower ?automate\b/i, 1], ['Power Apps', /\bpower ?apps?\b/i, 1],
    // BI activity keywords
    ['reporting', /\breporting\b/i, 1], ['tableaux de bord', /\b(tableaux? de bord|dashboards?)\b/i, 1],
    ['dataviz', /\b(dataviz|data ?visuali[sz]ation)\b/i, 1],
    // common everywhere (also in engineering) — weak signal
    ['Excel', /\bexcel\b/i, 0.5], ['Python', /\bpython\b/i, 0.5], ['VBA', /\bvba\b/i, 0.5],
    ['automatisation', /\b(automati[sz]ation|automation|automatiser|rpa)\b/i, 0.5], ['KPI', /\bkpis?\b/i, 0.5],
  ],
  descMinScore: 2.5,
  // true = the description must also mention a BI tool/keyword (SQL, Power BI, Qlik, Tableau,
  // Looker, DAX, Power Query, reporting, tableaux de bord, dataviz). Avoids "Excel + Python"
  // engineering internships. false = only the score counts.
  descRequireBI: false,
  descBIAnchors: ['SQL', 'Power BI', 'Qlik', 'Tableau', 'Looker', 'DAX', 'Power Query', 'reporting', 'tableaux de bord', 'dataviz'],
  maxDescFetchPerRun: 30,   // page fetches per run (descriptions already read are cached)
  // politeness: minimum pause between two requests to the same site, and retry waits
  minGapMs: 2500,
  // faster pace for sites tested to accept it (72 requests with no pause: no HTTP 429)
  hostGapMs: { 'api.smartrecruiters.com': 500 },
  retryWaitsMs: [10000, 30000, 60000],
  userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36',
};

// ---------- helpers ----------
// n8n's built-in HTTP helper; falls back to fetch if the Code sandbox doesn't expose it
const helpers = (this && this.helpers && typeof this.helpers.httpRequest === 'function') ? this.helpers : {
  async httpRequest(o) {
    const r = await fetch(o.url, { method: o.method || 'GET', headers: o.headers || {}, body: o.body == null ? undefined : (typeof o.body === 'object' ? JSON.stringify(o.body) : o.body) });
    const t = await r.text();
    if (!r.ok) throw new Error(`HTTP ${r.status} ${o.url}`);
    if (o.json) { try { return JSON.parse(t); } catch (e) { return t; } }
    return t;
  },
};
const UA = { 'User-Agent': SETTINGS.userAgent, 'Accept-Language': 'fr-FR,fr;q=0.9,en;q=0.8' };
const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’']/g, "'");
const qs = (o) => Object.entries(o).map(([k, v]) => encodeURIComponent(k) + '=' + encodeURIComponent(v)).join('&');
const parseMaybe = (r) => { if (typeof r === 'string') { try { return JSON.parse(r); } catch (e) { return r; } } return r; };
const decode = (s) => String(s || '')
  .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  .replace(/&#x([0-9a-f]+);/gi, (m, h) => String.fromCharCode(parseInt(h, 16)))
  .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
  .replace(/&#0?39;|&#x27;|&apos;/g, "'").replace(/&nbsp;/g, ' ')
  .replace(/&#(\d+);/g, (m, d) => String.fromCharCode(+d))
  .replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

// polite requests: a pause between two calls to the same site, and retries on
// rate limits / temporary errors (429, 502, 503, 504), honouring Retry-After
const sleep = (ms) => (typeof setTimeout === 'function' ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve());
const lastCall = {};
async function request(opts) {
  const host = (String(opts.url).match(/^https?:\/\/([^/]+)/) || [])[1] || '';
  const waits = SETTINGS.retryWaitsMs;
  for (let attempt = 0; ; attempt++) {
    const minGap = SETTINGS.hostGapMs && SETTINGS.hostGapMs[host] != null ? SETTINGS.hostGapMs[host] : SETTINGS.minGapMs;
    const gap = minGap - (Date.now() - (lastCall[host] || 0));
    if (gap > 0) await sleep(gap);
    lastCall[host] = Date.now();
    try {
      return await helpers.httpRequest(opts);
    } catch (e) {
      const status = (e && (e.httpCode || (e.response && e.response.status) || e.statusCode)) || ((String(e && e.message).match(/\b(429|50[234])\b/) || [])[1]);
      if (!/^(429|502|503|504)$/.test(String(status)) || attempt >= waits.length) throw e;
      const ra = e && e.response && e.response.headers && +e.response.headers['retry-after'];
      await sleep(ra ? Math.min(ra, 120) * 1000 : waits[attempt]);
    }
  }
}

async function get(url, headers = {}, json = true) {
  const r = await request({ method: 'GET', url, headers: { ...UA, ...headers }, json });
  return json ? parseMaybe(r) : String(r);
}
async function post(url, body, headers = {}, json = true) {
  const r = await request({ method: 'POST', url, body, headers: { ...UA, 'Content-Type': 'application/json', Accept: 'application/json', ...headers }, json });
  return parseMaybe(r);
}

// every adapter returns [{ id, title, location, url, posted, contract (the site's own contract text), trustLocation, description?, detailUrl? }]
const ADAPTERS = {

  // Capgemini own API (server-side location filter)
  async capgemini(c) {
    const out = [];
    for (let page = 1; page <= SETTINGS.maxPages; page++) {
      const r = await get(`${c.api || 'https://cg-jobstream-api.azurewebsites.net/api/job-search'}?${qs({ location: c.location || 'Lyon', country_code: c.country_code || 'fr-fr', size: 100, page })}`);
      const data = r.data || [];
      for (const j of data) out.push({ id: j.id, title: j.title, location: j.location, url: (j.ref && j.source) ? `https://www.capgemini.com/${c.country_code || 'fr-fr'}/jobs/${j.ref}+${String(j.source).toLowerCase()}` : j.apply_job_url, posted: j.updated_at || j.indexed_at, contract: j.contract_type, trustLocation: true, description: j.description_stripped || decode(j.description) });
      if (data.length < 100) break;
    }
    return out;
  },

  // Phenom People sites (Orange, Thales)
  async phenom(c) {
    const out = [];
    for (let from = 0, page = 0; page < SETTINGS.maxPages; page++, from += 100) {
      const body = { lang: c.lang || 'fr_fr', deviceType: 'desktop', country: c.country || 'fr', pageName: 'search-results', ddoKey: 'refineSearch', sortBy: 'Most recent', subsearch: '', from, jobs: true, counts: false, all_fields: [], size: 100, clearAll: false, jdsource: 'facets', isSliderEnable: false, pageId: 'page20', siteType: 'external', keywords: c.keywords || 'stage', global: true, selected_fields: c.selected_fields || {}, locationData: {} };
      const r = await post(c.api || c.host + '/widgets', body);
      const rs = r.refineSearch || {};
      const jobs = (rs.data && rs.data.jobs) || [];
      for (const j of jobs) {
        const locs = (j.multi_location && j.multi_location.length ? j.multi_location : [j.location || j.cityStateCountry || j.city]).join(' / ');
        out.push({ id: j.jobId, title: j.title, location: locs, url: `${c.host}${c.jobPath || '/fr/fr/job/'}${j.jobId}`, posted: j.postedDate || j.dateCreated, contract: j.contractType, description: [j.descriptionTeaser, (j.ml_skills || []).join(', ')].join(' '), detailUrl: `${c.host}${c.jobPath || '/fr/fr/job/'}${j.jobId}`, detailRaw: true, detailPick: (html) => { const m = String(html).match(/"description"\s*:\s*"((?:[^"\\]|\\.)*)"/); try { return m ? JSON.parse('"' + m[1] + '"') : ''; } catch (e) { return ''; } } });
      }
      if (!jobs.length || from + 100 >= (rs.totalHits || 0)) break;
    }
    return out;
  },

  // Workday CXS API (Sanofi) — location filtered server-side by facet ids
  async workday(c) {
    const out = [];
    const api = c.api || `${c.host}/wday/cxs/${c.tenant}/${c.site}/jobs`;
    for (let offset = 0, page = 0; page < SETTINGS.maxPages; page++, offset += 20) {
      const r = await post(api, { appliedFacets: c.appliedFacets || {}, limit: 20, offset, searchText: c.searchText || '' });
      const list = r.jobPostings || [];
      for (const j of list) out.push({ id: (j.bulletFields && j.bulletFields[0]) || j.externalPath, title: j.title, location: j.locationsText, url: `${c.host}/${c.locale || 'fr-FR'}/${c.site}${j.externalPath}`, posted: j.postedOn, contract: (j.bulletFields || []).join(' '), trustLocation: !!(c.appliedFacets && Object.keys(c.appliedFacets).length), detailUrl: `${c.host}/wday/cxs/${c.tenant}/${c.site}${j.externalPath}`, detailPick: (d) => d && d.jobPostingInfo && d.jobPostingInfo.jobDescription });
      if (list.length < 20) break;
    }
    return out;
  },

  // Attrax career sites (Sopra Steria, Accor) — HTML tiles
  async attrax(c) {
    const out = []; const seen = new Set();
    for (let page = 1; page <= SETTINGS.maxPages; page++) {
      const html = await get(`${c.api || c.host + (c.path || '/jobs')}?${qs({ q: c.q || 'stage lyon', page })}`, { Accept: 'text/html' }, false);
      const tiles = html.split(/<div class="attrax-vacancy-tile[ "]/).slice(1);
      let added = 0;
      for (const t of tiles) {
        const id = (t.match(/data-jobid="(\d+)"/) || [])[1];
        const a = t.match(/<a[^>]*class="attrax-vacancy-tile__title[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/);
        if (!id || !a || seen.has(id)) continue;
        seen.add(id); added++;
        const loc = (t.match(/attrax-vacancy-tile__location-freetext[\s\S]*?attrax-vacancy-tile__item-value">([\s\S]*?)<\/p>/) || [])[1];
        const classes = (t.match(/^([^"]*)"/) || [])[1] || '';
        const locText = decode(loc);
        const parts = locText.split(',').map(s => s.trim());
        const city = parts.length >= 2 ? parts[parts.length - 2] : locText; // "Hotel, City, Country"
        out.push({ id, title: decode(a[2]), location: city, url: c.host + a[1], posted: null, contract: classes.replace(/attrax-vacancy-tile--/g, ' ') });
      }
      if (!added) break;
    }
    return out;
  },

  // Radancy TalentBrew (VINCI) — JSON wrapping HTML
  async talentbrew(c) {
    const out = [];
    let pages = 1;
    // optional facet filters, e.g. region Auvergne-Rhône-Alpes: [{ "id": "3017382-11071625", "type": 3 }]
    const facetParams = {};
    (c.facets || []).forEach((f, i) => { facetParams[`FacetFilters[${i}].ID`] = f.id; facetParams[`FacetFilters[${i}].FacetType`] = f.type; facetParams[`FacetFilters[${i}].IsApplied`] = 'true'; });
    for (let page = 1; page <= Math.min(pages, SETTINGS.maxPages); page++) {
      const url = `${c.api || `${c.host}/${c.lang || 'fr'}/search-jobs/results`}?${qs({ ActiveFacetID: 0, CurrentPage: page, RecordsPerPage: 100, Distance: 50, RadiusUnitType: 0, Keywords: c.keywords != null ? c.keywords : 'stage', Location: '', ShowRadius: 'False', IsPagination: 'True', FacetType: 0, SearchResultsModuleName: 'Search Results', SearchFiltersModuleName: 'Search Filters', SortCriteria: 0, SortDirection: 0, SearchType: 5, ...facetParams })}`;
      const r = await get(url, { 'X-Requested-With': 'XMLHttpRequest', Accept: 'application/json' });
      const html = r.results || '';
      pages = +((html.match(/data-total-pages="(\d+)"/) || [])[1] || 1);
      // one <a data-job-id> per offer; title in a "...jobtitle" span (VINCI) or an <h2> (Sanofi)
      const re = /<a\b[^>]*href="([^"]+)"[^>]*data-job-id="(\d+)"[^>]*>([\s\S]*?)<\/a>/g;
      let m;
      while ((m = re.exec(html))) {
        const inner = m[3];
        const title = decode((inner.match(/class="[^"]*jobtitle[^"]*"[^>]*>([\s\S]*?)<\/span>/) || inner.match(/<h[23][^>]*>([\s\S]*?)<\/h[23]>/) || [])[1]);
        const loc = decode((inner.match(/class="[^"]*job-location[^"]*"[^>]*>([\s\S]*?)<\/span>/) || [])[1]).replace(/^(site|lieu|location)\s*:\s*/i, '');
        const type = decode((inner.match(/link-job-type">([\s\S]*?)<\/span>/) || [])[1]);
        if (title) out.push({ id: m[2], title, location: loc, url: c.host + m[1], posted: null, contract: type });
      }
    }
    return out;
  },

  // Accenture own search API (multipart form)
  async accenture(c) {
    const out = [];
    for (let start = 0, page = 0; page < SETTINGS.maxPages; page++, start += 100) {
      const fields = { startIndex: start, maxResultSize: 100, jobKeyword: c.keyword || '', jobCountry: c.country || 'France', jobLanguage: c.lang || 'fr-fr', countrySite: c.site || 'fr-fr', sortBy: 1, searchType: 'vectorSearch', enableQueryBoost: true, minScore: 0.6, getFeedbackJudgmentEnabled: true, useCleanEmbedding: true, score: true, totalHits: true, debugQuery: false, jobFilters: '[]' };
      const boundary = '----n8nBoundary' + Date.now();
      const body = Object.entries(fields).map(([k, v]) => `--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`).join('') + `--${boundary}--\r\n`;
      const r = parseMaybe(await request({ method: 'POST', url: c.api || 'https://www.accenture.com/api/accenture/elastic/findjobs', body, headers: { ...UA, 'Content-Type': `multipart/form-data; boundary=${boundary}`, 'CSRF-Token': '', Accept: 'application/json' }, json: false }));
      const data = r.data || [];
      for (const j of data) out.push({ id: j.requisitionId || j.guid, title: j.title, location: (j.location || []).join(' / '), url: String(j.jobDetailUrl || '').replace('{0}', c.site || 'fr-fr'), posted: j.updateDate, contract: j.employeeType, description: [j.jobDescriptionClean, j.qualificationClean].join(' ') });
      const total = (r.totalHits && +r.totalHits.total) || 0;
      if (!data.length || start + 100 >= total) break;
    }
    return out;
  },

  // SmartRecruiters public API (Devoteam, Alten, Eurofins, Egis, Assystem, Artelia)
  async smartrecruiters(c) {
    const out = [];
    for (let offset = 0, page = 0; page < SETTINGS.maxPages; page++, offset += 100) {
      const r = await get(`${c.api || `https://api.smartrecruiters.com/v1/companies/${encodeURIComponent(c.company)}/postings`}?${qs({ country: c.country || 'fr', ...(c.region ? { region: c.region } : {}), limit: 100, offset })}`);
      const list = r.content || [];
      for (const p of list) {
        out.push({ id: p.id, title: p.name, location: (p.location && (p.location.city || p.location.fullLocation)) || '', url: `https://jobs.smartrecruiters.com/${c.company}/${p.id}`, posted: p.releasedDate, contract: [p.experienceLevel && p.experienceLevel.id, p.typeOfEmployment && p.typeOfEmployment.id, p.typeOfEmployment && p.typeOfEmployment.label].join(' '), detailUrl: `${c.api || `https://api.smartrecruiters.com/v1/companies/${encodeURIComponent(c.company)}/postings`}/${p.id}`, detailPick: (d) => d && d.jobAd && d.jobAd.sections && Object.values(d.jobAd.sections).map((x) => x && x.text).join(' ') });
      }
      if (offset + 100 >= (r.totalFound || 0)) break;
    }
    return out;
  },

  // Talan own API (single call, all jobs)
  async talan(c) {
    const r = await get(`${c.api || 'https://www.talan.com/api/jobs'}?lang=${c.lang || 'fr'}`);
    const list = Array.isArray(r) ? r : [];
    return list.filter(j => !c.country || (j.location && j.location.country === c.country)).map(j => ({ id: j.id, title: j.title, location: (j.location && j.location.city) || '', url: (c.jobUrl || 'https://www.talan.com/france/fr/careers/offers/detail/{id}').replace('{id}', j.id), posted: j.publishedAt, contract: [j.internship ? 'internship' : '', j.contractType && j.contractType.label].join(' ') }));
  },

  // EDF own API (contract filtered server-side)
  async edf(c) {
    const body = { size: 500, from: 0, contract_type: [c.contract || 'Stage'], fields: ['jobname', 'id', 'reference', 'contract_type', 'city_name', 'dep_name', 'offer_url', 'modification_date'], sort: { attribute: 'modification_date', order: 'desc' } };
    const r = await post(c.api || 'https://gao11xlnx3.execute-api.eu-west-1.amazonaws.com/prod/offers', body, { 'x-api-key': c.apiKey });
    return (r.results || []).map(o => ({ id: o.id, title: o.jobname, location: `${o.city_name || ''} (${o.dep_name || ''})`, url: o.offer_url || `https://www.edf.fr/edf-recrute/offre/detail/${o.id}`, posted: o.modification_date, contract: o.contract_type }));
  },

  // SAP SuccessFactors Career Site Builder JSON (ENGIE)
  async sf_csb(c) {
    const out = []; const seen = new Set();
    for (const location of (c.locations || [c.location || 'Lyon'])) {
    let read = 0;
    for (let page = 0; page < SETTINGS.maxPages; page++) {
      const r = await post(c.api || `${c.host}/services/recruiting/v1/jobs`, { locale: c.locale || 'fr_FR', pageNumber: page, sortBy: 'date', keywords: c.keywords || '', location, facetFilters: {}, brand: '', skills: [], categoryId: 0, alertId: '', rcmCandidateId: '' });
      const list = r.jobSearchResult || [];
      read += list.length;
      for (const x of list) {
        const j = x.response || {};
        if (seen.has(j.id)) continue;
        seen.add(j.id);
        out.push({ id: j.id, title: j.unifiedStandardTitle, location: (j.jobLocationShort || []).join(' / '), url: `${c.host}/job/${j.urlTitle}/${j.id}-${c.locale || 'fr_FR'}`, posted: j.unifiedStandardStart, contract: (j.filter8 || []).join(' ') });
      }
      if (!list.length || read >= (r.totalJobs || 0)) break;
    }
    }
    return out;
  },

  // SAP SuccessFactors RSS feed (Volvo Group / Renault Trucks) — max 20 items per query
  async sf_rss(c) {
    const out = []; const seen = new Set();
    for (const q of (c.queries || ['stage Lyon'])) {
      const xml = await get(`${c.api || c.host + '/services/rss/job/'}?${qs({ locale: c.locale || 'fr_FR', keywords: q })}`, { Accept: 'application/rss+xml' }, false);
      const items = xml.split('<item>').slice(1);
      for (const it of items) {
        const rawTitle = decode((it.match(/<title>([\s\S]*?)<\/title>/) || [])[1]);
        const link = decode((it.match(/<link>([\s\S]*?)<\/link>/) || [])[1]);
        if (!link || seen.has(link)) continue;
        seen.add(link);
        const loc = (rawTitle.match(/\(([^()]*)\)\s*$/) || [])[1] || '';
        const title = rawTitle.replace(/\s*\([^()]*\)\s*$/, '');
        const id = (link.match(/\/(\d+)\/?(\?|$)/) || [])[1] || link;
        out.push({ id, title, location: loc, url: link, posted: decode((it.match(/<pubDate>([\s\S]*?)<\/pubDate>/) || [])[1]), description: decode((it.match(/<description>([\s\S]*?)<\/description>/) || [])[1]) });
      }
    }
    return out;
  },

  // SAP SuccessFactors classic search page (Volvo Group / Renault Trucks) — complete, server-side rendered
  async sf_html(c) {
    const out = []; const seen = new Set();
    for (const s of (c.searches || [{ q: '', location: 'France' }])) {
      let start = 0;
      for (let page = 0; page < SETTINGS.maxPages; page++) {
        const html = await get(`${c.api || c.host + '/search/'}?${qs({ q: s.q || '', locationsearch: s.location || '', locale: c.locale || 'fr_FR', startrow: start })}`, { Accept: 'text/html' }, false);
        const rows = html.match(/<tr class="data-row[\s\S]*?<\/tr>/g) || [];
        for (const r of rows) {
          const a = r.match(/<a[^>]*href="([^"]+)"[^>]*class="jobTitle-link"[^>]*>([\s\S]*?)<\/a>/) || r.match(/<a[^>]*class="jobTitle-link"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/);
          if (!a) continue;
          const href = decode(a[1]);
          const id = (href.match(/\/(\d+)\/?$/) || [])[1] || href;
          if (seen.has(id)) continue;
          seen.add(id);
          const loc = decode((r.match(/<td class="colLocation[^"]*"[^>]*>[\s\S]*?<span class="jobLocation">([\s\S]*?)<\/span>/) || r.match(/<span class="jobLocation">([\s\S]*?)<\/span>/) || [])[1]);
          out.push({ id, title: decode(a[2]), location: loc, url: c.host + href, posted: decode((r.match(/<span class="jobDate[^"]*">([\s\S]*?)<\/span>/) || [])[1]) });
        }
        const total = +((html.match(/(?:sur|of)\s*<b>(\d+)<\/b>/) || [])[1] || 0);
        start += rows.length;
        if (!rows.length || start >= total) break;
      }
    }
    return out;
  },

  // Talentry gateway (SNCF)
  async talentry(c) {
    const out = [];
    for (let page = 1; page <= SETTINGS.maxPages; page++) {
      const r = await post(c.api || `${c.host}/internal-gw/search`, { facets: { job: [c.keyword || 'stage'] }, currentPage: page, loadOffers: true });
      const jobs = (r.jobs && r.jobs.offers) || [];
      for (const o of jobs) {
        out.push({ id: o.id, title: o.title, location: o.location, url: `${c.host}/nos-offres/${o.id}`, posted: o.publicationDate, contract: (o.customTags || []).map((t) => t.value).join(' ') });
      }
      const size = (r.jobs && r.jobs.pageSize) || 20;
      if (jobs.length < size) break;
    }
    return out;
  },

  // CGI (Njoyn) — classic server-rendered list; kept for when the site answers again
  async njoyn(c) {
    const html = await get(`${c.api || c.host + '/corp/xweb/xweb.asp'}?${qs({ CLID: c.clid, page: 'joblisting', CountryID: 'FR', lang: 2, CityID: c.city || 'Lyon', RPP: 1000 })}`, { Accept: 'text/html' }, false);
    const out = [];
    const re = /<a[^>]+href="([^"]*page=jobdetails[^"]*JobID=([^"&]+)[^"]*)"[^>]*>([\s\S]*?)<\/a>/gi;
    let m;
    while ((m = re.exec(html))) out.push({ id: m[2], title: decode(m[3]), location: c.city || 'Lyon', url: m[1].startsWith('http') ? decode(m[1]) : `${c.host}/corp/xweb/${decode(m[1])}`, posted: null, trustLocation: true });
    return out;
  },
};

// ---------- filter ----------
function classify(job) {
  const t = norm(job.title);
  const loc = norm(job.location).replace(SETTINGS.locationExclude, '');
  const inLyon = job.trustLocation || SETTINGS.locationRegex.test(loc);
  const locAmbiguous = !inLyon && SETTINGS.ambiguousLocationRegex.test(loc);
  const contract = norm(job.contract);
  const titleContract = SETTINGS.contractRegex.test(t);
  const otherContractOnly = SETTINGS.contractExcludeRegex.test(t) && !titleContract;
  const isStage = (titleContract || SETTINGS.contractRegex.test(contract)) && !otherContractOnly;
  const excluded = SETTINGS.excludeRegex.test(t) && !SETTINGS.keepAnywayRegex.test(t);
  const isData = SETTINGS.dataRegex.test(t) && !excluded;
  // a Lyon internship whose title is neutral: its description gets a chance
  const descCandidate = inLyon && isStage && !isData && !excluded;
  return { inLyon, locAmbiguous, isStage, isData, excluded, descCandidate, keep: inLyon && isStage && isData };
}

function scoreDescription(text) {
  const d = norm(text);
  let score = 0; const hits = [];
  for (const [name, re, pts] of SETTINGS.descTerms) if (re.test(d)) { score += pts; hits.push(name); }
  const anchored = hits.some((h) => SETTINGS.descBIAnchors.includes(h));
  return { score, hits, pass: score >= SETTINGS.descMinScore && (!SETTINGS.descRequireBI || anchored) };
}

async function getDescription(job) {
  if (job.description && job.description.length > 200) return job.description;
  if (job.detailUrl) {
    const d = job.detailRaw ? await get(job.detailUrl, { Accept: 'text/html' }, false) : await get(job.detailUrl);
    const txt = job.detailPick ? job.detailPick(d) : d;
    return decode(typeof txt === 'string' ? txt : JSON.stringify(txt || ''));
  }
  if (!job.url) return job.description || '';
  const html = await get(job.url, { Accept: 'text/html' }, false);
  return decode(String(html).replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' '));
}


// ---------- main ----------
const companies = $('Read companies').all().map(i => i.json)
  .filter(r => r.company && r.ats && !['false', '0', 'no', 'non'].includes(String(r.active).trim().toLowerCase()));
const seenRows = $('Read seen_jobs').all().map(i => i.json).filter(r => r.key);
const seen = new Set(seenRows.map(r => String(r.key)));
const seedMode = seenRows.length === 0;          // first run: fill the sheet, no email
const now = new Date().toISOString();

const newJobs = [];
const health = [];
// description cache (kept between scheduled runs; manual test runs don't save it)
let cache = {};
try { cache = $getWorkflowStaticData('global'); } catch (e) { cache = {}; }
cache.desc = cache.desc || {};
const DAY = 864e5;
for (const k of Object.keys(cache.desc)) if (Date.now() - (cache.desc[k].t || 0) > 60 * DAY) delete cache.desc[k];
let descFetches = 0;

for (const co of companies) {
  let cfg = {};
  try { cfg = typeof co.config === 'object' ? co.config : JSON.parse(co.config || '{}'); }
  catch (e) { health.push({ company: co.company, ok: false, raw: 0, kept: 0, error: 'config JSON invalide' }); continue; }
  const adapter = ADAPTERS[String(co.ats).trim()];
  if (!adapter) { health.push({ company: co.company, ok: false, raw: 0, kept: 0, error: 'adapter inconnu : ' + co.ats }); continue; }
  try {
    const jobs = await adapter(cfg);
    const keysThisRun = new Set();
    let kept = 0;
    let viaDesc = 0, descErrors = 0;
    for (const j of jobs) {
      if (!j || !j.id || !j.title) continue;
      const key = `${co.company}|${j.id}`;
      if (keysThisRun.has(key)) continue;
      const c = classify(j);
      if (!c.isStage || c.excluded) continue;
      if (!c.inLyon && !c.locAmbiguous) continue;
      let reason = '';
      if (!c.inLyon || !c.isData) {
        // read the description: to confirm a vague location and/or to score a neutral title
        if (seen.has(key)) continue;
        let hit = cache.desc[key];
        if (!hit || (!c.inLyon && hit.ly === undefined)) {
          const free = j.description && j.description.length > 200;
          if (!free && descFetches >= SETTINGS.maxDescFetchPerRun) continue;
          try {
            if (!free) descFetches++;
            const text = await getDescription(j);
            const sc = scoreDescription(text);
            hit = cache.desc[key] = { s: sc.score, h: sc.hits, p: sc.pass, ly: SETTINGS.locationRegex.test(norm(text).replace(SETTINGS.locationExclude, '')), t: Date.now() };
          } catch (e) { descErrors++; continue; }
        }
        if (!c.inLyon && !hit.ly) continue;
        if (!c.isData) {
          if (!hit.p) continue;
          reason = `via la description : ${hit.h.join(', ')}`;
          viaDesc++;
        }
        if (!c.inLyon) reason = (reason ? reason + ' · ' : '') + 'lieu confirmé dans la description';
      }
      keysThisRun.add(key);
      kept++;
      if (seen.has(key)) continue;
      newJobs.push({ _type: 'job', key, company: co.company, title: j.title, location: j.location || '', url: j.url || co.careers_url || '', posted: j.posted ? String(j.posted) : '', first_seen: now, reason });
    }
    health.push({ company: co.company, ok: true, raw: jobs.length, kept, viaDesc, descErrors, error: '' });
  } catch (e) {
    health.push({ company: co.company, ok: false, raw: 0, kept: 0, error: String((e && (e.message || e.description)) || e).slice(0, 200) });
  }
}

const problems = health.filter(h => !h.ok || h.raw === 0);
return [
  ...newJobs.map(j => ({ json: j })),
  { json: { _type: 'summary', seedMode, newCount: newJobs.length, checked: companies.length, descFetches, health, problems } },
];

// Build one digest email. Returns no item when there is nothing to send.
const all = $input.all().map(i => i.json);
const jobs = all.filter(j => j._type === 'job');
const summary = all.find(j => j._type === 'summary') || { problems: [], health: [], seedMode: false };
const problems = summary.problems || [];

// health-only alerts: once a day, on the morning run
const parisHour = $now.setZone('Europe/Paris').hour;
const morningRun = parisHour >= 6 && parisHour < 12;

const EMAIL_ON_FIRST_RUN = true;   // first run = current offers ("état initial")
const sendJobs = jobs.length > 0 && (!summary.seedMode || EMAIL_ON_FIRST_RUN);
const sendHealth = problems.length > 0 && (sendJobs || morningRun);
if (!sendJobs && !sendHealth) return [];

const esc = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const byCompany = {};
for (const j of jobs) (byCompany[j.company] = byCompany[j.company] || []).push(j);

let html = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#1f2937;max-width:720px">`;
if (sendJobs) {
  html += summary.seedMode
    ? `<h2 style="margin:0 0 4px">${jobs.length} offre${jobs.length > 1 ? 's' : ''} de stage Data / BI en cours — Lyon</h2><p style="margin:0 0 8px">Premier passage : voici l'état actuel. Les prochains emails ne contiendront que les nouvelles offres.</p>`
    : `<h2 style="margin:0 0 4px">${jobs.length} nouvelle${jobs.length > 1 ? 's' : ''} offre${jobs.length > 1 ? 's' : ''} de stage Data / BI — Lyon</h2>`;
  html += `<p style="margin:0 0 16px;color:#6b7280">Sources : sites carrières officiels des entreprises suivies.</p>`;
  for (const [company, list] of Object.entries(byCompany)) {
    html += `<h3 style="margin:18px 0 6px;border-bottom:1px solid #e5e7eb;padding-bottom:4px">${esc(company)} <span style="color:#6b7280;font-weight:normal">(${list.length})</span></h3><ul style="padding-left:18px;margin:0">`;
    for (const j of list) {
      html += `<li style="margin:0 0 8px"><a href="${esc(j.url)}" style="color:#1d4ed8;font-weight:bold;text-decoration:none">${esc(j.title)}</a><br><span style="color:#6b7280">${esc(j.location)}${j.posted ? ' · ' + esc(String(j.posted).slice(0, 10)) : ''}</span>${j.reason ? `<br><span style="color:#047857;font-size:12px">✓ ${esc(j.reason)}</span>` : ''}</li>`;
    }
    html += `</ul>`;
  }
}
if (problems.length) {
  html += `<h3 style="margin:24px 0 6px;color:#b45309">Sources à vérifier (${problems.length})</h3><ul style="padding-left:18px;margin:0;color:#6b7280">`;
  for (const p of problems) html += `<li>${esc(p.company)} — ${p.ok ? '0 offre lue (le site a peut-être changé)' : esc(p.error)}</li>`;
  html += `</ul>`;
}
html += `<p style="margin-top:24px;color:#9ca3af;font-size:12px">${summary.checked || 0} entreprises vérifiées · career-radar</p></div>`;

const subject = sendJobs && summary.seedMode
  ? `📋 Veille stages Data/BI Lyon activée — ${jobs.length} offre${jobs.length > 1 ? 's' : ''} en cours`
  : sendJobs
  ? `🔔 ${jobs.length} nouveau${jobs.length > 1 ? 'x' : ''} stage${jobs.length > 1 ? 's' : ''} Data/BI à Lyon`
  : `⚠️ Veille stages : ${problems.length} source${problems.length > 1 ? 's' : ''} à vérifier`;
return [{ json: { subject, html } }];

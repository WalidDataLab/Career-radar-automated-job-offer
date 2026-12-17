// Rows to append to the seen_jobs sheet (one per new job)
return $input.all()
  .map(i => i.json)
  .filter(j => j._type === 'job')
  .map(j => ({ json: { key: j.key, company: j.company, title: j.title, location: j.location, url: j.url, posted: j.posted, first_seen: j.first_seen } }));

import type { AcceptanceCriterionNode, EvidenceGraphResult } from './evidence-graph';

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => {
    const entities: Record<string, string> = {
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    };
    return entities[character] ?? character;
  });
}

function criterionRows(criteria: AcceptanceCriterionNode[]): string {
  return criteria
    .map(
      (node) =>
        `<tr><th scope="row">${escapeHtml(node.acId)} (${escapeHtml(node.reqId ?? 'unassigned')})</th><td>${escapeHtml(node.status)}</td><td>${escapeHtml(node.taskIds.join(', ') || '—')}</td><td>${escapeHtml(node.checkReports.join(', ') || '—')}</td></tr>`,
    )
    .join('');
}

function renderEvidenceGraphHtml(result: EvidenceGraphResult): string {
  const errors = [...result.errors]
    .sort()
    .map((error) => `<li>${escapeHtml(error)}</li>`)
    .join('');
  const requirements = [...result.requirements]
    .sort((left, right) => left.reqId.localeCompare(right.reqId))
    .map(
      (node) =>
        `<tr><th scope="row">${escapeHtml(node.reqId)}</th><td>${escapeHtml(node.status)}</td><td>${escapeHtml(node.taskIds.join(', ') || '—')}</td><td>${escapeHtml(node.checkReports.join(', ') || '—')}</td></tr>${criterionRows(result.acceptanceCriteria?.filter((ac) => ac.reqId === node.reqId) ?? [])}`,
    )
    .join('');
  const orphans = criterionRows(
    (result.acceptanceCriteria ?? []).filter(
      (ac) => !result.requirements.some((node) => node.reqId === ac.reqId),
    ),
  );
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<title>Evidence graph — ${escapeHtml(result.featureSlug)}</title>
<style>body{font:16px system-ui,sans-serif;margin:clamp(.5rem,4vw,2rem);overflow-wrap:anywhere;line-height:1.5}table{border-collapse:collapse;width:100%}th,td{border:1px solid #bbb;padding:.5rem;text-align:left;vertical-align:top}th{background:#f3f3f3}.errors{color:#8b0000}</style>
</head>
<body>
<main>
<h1>Evidence graph — ${escapeHtml(result.featureSlug)}</h1>
<p>Evidence contract: ${escapeHtml(result.evidenceContract)}</p>
<p>Contract compatible: ${result.contractCompatible ? 'yes' : 'no'}</p>
${errors ? `<section class="errors"><h2>Errors</h2><ul>${errors}</ul></section>` : ''}
<table><thead><tr><th scope="col">Requirement</th><th scope="col">Status</th><th scope="col">Tasks</th><th scope="col">Checks</th></tr></thead><tbody>${requirements}${orphans}</tbody></table>
</main>
</body>
</html>
`;
}

export { renderEvidenceGraphHtml };

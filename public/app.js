'use strict';
const $ = (id) => document.getElementById(id);
let flows = [];

function delayLabel(hours) {
  if (hours === 0) return 'immediately';
  if (hours < 24) return `+${hours}h`;
  return `+${hours / 24}d`;
}

async function loadFlows() {
  const data = await (await fetch('/api/flows')).json();
  flows = data.flows;
  $('flows').innerHTML = flows.map((f) => `
    <article class="card">
      <span class="trigger">trigger: ${f.trigger}</span>
      <h3>${f.name}</h3>
      <p>${f.purpose}</p>
      <ol>${f.steps.map((s) => `<li>${s.id} <em>(${delayLabel(s.delayHours)}${s.branch ? `, branches on ${s.branch.on}` : ''})</em></li>`).join('')}</ol>
      <p><small>Exits on: ${f.exitOn.join(', ')}</small></p>
    </article>`).join('');
  $('checklist').innerHTML = '<table><tr><th>Area</th><th>Check</th><th>Owner</th></tr>' +
    data.deliverabilityChecklist.map((c) => `<tr><td>${c.area}</td><td style="text-align:left">${c.item}</td><td>${c.owner}</td></tr>`).join('') + '</table>';
  $('flowSelect').innerHTML = flows.map((f) => `<option value="${f.id}">${f.name}</option>`).join('');
  syncSteps();
}

function syncSteps() {
  const flow = flows.find((f) => f.id === $('flowSelect').value);
  $('stepSelect').innerHTML = flow.steps.map((s) => `<option value="${s.id}">${s.id}</option>`).join('');
  preview();
}

async function preview() {
  const q = new URLSearchParams({ flow: $('flowSelect').value, step: $('stepSelect').value });
  const data = await (await fetch(`/api/preview?${q}`)).json();
  $('subjects').innerHTML = data.subjects.map((s) => `<li>${s}</li>`).join('');
  $('textPreview').textContent = data.text;
  $('htmlPreview').srcdoc = data.html;
}

async function simulate() {
  const data = await (await fetch('/api/simulate?count=600&seed=42')).json();
  const rows = Object.entries(data.flows).map(([id, m]) =>
    `<tr><td>${id}</td><td>${m.enrolled}</td><td>${m.sent}</td><td>${m.openRatePct}%</td><td>${m.clickRatePct}%</td><td>${m.conversionRatePct}%</td><td>${m.suppressed}</td><td>${m.deferred}</td></tr>`).join('');
  $('simOut').innerHTML = `<p><em>${data.disclaimer}</em></p>
    <table><tr><th>Flow</th><th>Enrolled</th><th>Sent</th><th>Open</th><th>Click</th><th>Convert</th><th>Suppressed</th><th>Deferred (cap)</th></tr>${rows}</table>`;
}

$('flowSelect').addEventListener('change', syncSteps);
$('stepSelect').addEventListener('change', preview);
$('runSim').addEventListener('click', simulate);
loadFlows();

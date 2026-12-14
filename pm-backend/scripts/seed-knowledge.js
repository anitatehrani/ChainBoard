#!/usr/bin/env node
'use strict';

// Adds a demo project for the AI task assistant: a (fictional) cold-chain
// traceability pilot between three organizations, with tasks and two knowledge
// documents (a project brief and an SOP) from scripts/demo-knowledge/.
//
//   1. start the network, IPFS and the backend (bash start.sh), and run `npm run seed` once
//   2. npm run seed-knowledge                     (optionally: BASE_URL=http://localhost:3000)
//   3. npm run seed-knowledge -- --ask            also asks the assistant for steps on one
//                                                 task (needs ANTHROPIC_API_KEY on the server)
//
// Like seed-demo.js it only uses the normal HTTP API, so every change is a real transaction.

const fs = require('node:fs');
const path = require('node:path');

const BASE = (process.env.BASE_URL || 'http://localhost:3000').replace(/\/$/, '');
const PASSWORD = process.env.DEMO_PASSWORD || 'Blockchain&IPFS-Genova-2026';
const ASK = process.argv.includes('--ask');
const PROJECT = 'demo-coldchain';

async function call(cookie, method, urlPath, body, headers = {}) {
    const isBuffer = Buffer.isBuffer(body);
    const res = await fetch(`${BASE}/api${urlPath}`, {
        method,
        headers: {
            ...(isBuffer ? {} : { 'Content-Type': 'application/json' }),
            Origin: BASE,
            ...(cookie ? { Cookie: cookie } : {}),
            ...headers
        },
        body: body === undefined ? undefined : (isBuffer ? body : JSON.stringify(body))
    });
    const set = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
    const sid = set.find(c => c.startsWith('sid='));
    let data = null;
    try { data = await res.json(); } catch { /* empty */ }
    return { status: res.status, data, cookie: sid ? sid.split(';')[0] : cookie };
}

async function login(identifier) {
    const r = await call('', 'POST', '/auth/login', { identifier, password: PASSWORD });
    if (r.status !== 200) throw new Error(`Could not sign in as ${identifier}. Run "npm run seed" first.`);
    return r.cookie;
}

function ok(label, r, allow = /already/i) {
    if (r.status >= 200 && r.status < 300) { console.log(`  + ${label}`); return r.data; }
    const msg = (r.data && r.data.error) || `HTTP ${r.status}`;
    if (allow.test(msg)) { console.log(`  = ${label} (already there)`); return null; }
    throw new Error(`${label}: ${msg}`);
}

async function main() {
    const anita = await login('anita.tehrani');
    console.log('Project');
    ok('project Cold-Chain Traceability Pilot', await call(anita, 'POST', '/projects', {
        projectId: PROJECT, name: 'Cold-Chain Traceability Pilot',
        description: 'Manufacturer, carrier and distributor trace vaccine shipments together (fictional demo)'
    }));
    ok('Marco Rossi as admin', await call(anita, 'POST', `/projects/${PROJECT}/members`, { memberId: 'marco.rossi@example.com', role: 'admin' }));
    ok('Giulia Bianchi as contributor', await call(anita, 'POST', `/projects/${PROJECT}/members`, { memberId: 'giulia.bianchi@example.com', role: 'contributor' }));

    console.log('Tasks');
    const tasks = [
        ['cc-01', 'Configure temperature loggers for the test shipment', 'Set up the loggers for the week-2 test shipment from Genova to Milano.', 'high'],
        ['cc-02', 'Define the excursion reporting flow', 'Who reports what, to whom, and by when, when a pallet goes out of range.', 'high'],
        ['cc-03', 'Train site leads on the hand-over checklist', 'One session per organization before the first 10 lots ship.', 'medium']
    ];
    for (const [taskId, title, description, priority] of tasks) {
        ok(title, await call(anita, 'POST', '/tasks', { taskId, projectId: PROJECT, title, description, priority }));
    }

    console.log('Knowledge documents');
    const dir = path.join(__dirname, 'demo-knowledge');
    for (const file of fs.readdirSync(dir).filter(f => f.endsWith('.md')).sort()) {
        const r = await call(anita, 'POST', `/projects/${PROJECT}/knowledge`, fs.readFileSync(path.join(dir, file)), {
            'Content-Type': 'application/octet-stream', 'X-File-Name': encodeURIComponent(file), 'X-File-Type': 'text/markdown'
        });
        ok(file, r, /already in the project knowledge/i);
    }

    if (ASK) {
        console.log('Assistant');
        const r = await call(anita, 'POST', '/tasks/cc-02/assistant', { kind: 'steps' });
        const out = ok('steps for "Define the excursion reporting flow"', r, /^$/);
        console.log(`\n${out.answer.answer}\n\n  model ${out.record.model}, ${out.answer.sources.length} sources, answer sha256 ${out.record.answerSha256}`);
    }
    console.log(`\nDone. Open the project "Cold-Chain Traceability Pilot" and any of its tasks.`);
}

main().catch(err => { console.error(`\n${err.message}`); process.exit(1); });

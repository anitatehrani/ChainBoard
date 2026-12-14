'use strict';

// The RAG task assistant: knowledge documents on the ledger, retrieval, answers
// recorded as fingerprints, and tamper detection. Uses the real chaincode on the
// mock ledger, an in-memory IPFS, the hash embedder and a fake language model.

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startTestApp } = require('./helpers/harness');
const { createRagService } = require('../lib/rag/service');
const { createMemoryIpfs } = require('../lib/rag/ipfs');
const { createHashEmbedder } = require('../lib/rag/embed');
const { KnowledgeIndex } = require('../lib/rag/store');
const { chunkText } = require('../lib/rag/text');
const { verifyBundle, recordOf, citedSources } = require('../lib/rag/assistant');
const { buildReport, verifyReport } = require('../lib/audit');

const BRIEF = `# Cold chain pilot: project brief

## Temperature logging
Every shipment of vaccines must log temperature every 5 minutes with a calibrated sensor.
Readings above 8 °C for more than 30 minutes are an excursion and must be reported to the QA lead within 24 hours.

## Lot identifiers
Lot ids follow the pattern ORG-YYYY-NNNN. The distributor scans the lot id at every hand-over.

## Hand-over checklist
1. Scan the lot id. 2. Download the logger data. 3. Sign the hand-over in ChainBoard.`;

const OTHER = `# Office move
The office moves to Via Balbi in March. Bring your badge.`;

const prompts = [];
const fakeLlm = {
    name: 'fake-model-1',
    async generate({ system, prompt }) {
        prompts.push({ system, prompt });
        if (/REQUEST: .*nothing/i.test(prompt)) return { text: 'General advice: start small.', model: 'fake-model-1' };
        return { text: 'Log the temperature every 5 minutes [S1]. Report excursions to the QA lead [S1].', model: 'fake-model-1' };
    }
};

let t, owner, member, outsider, ipfs;
const upload = (cookie, projectId, name, text, type = 'text/markdown') => t.request('POST', `/api/projects/${projectId}/knowledge`, {
    cookie, raw: Buffer.from(text),
    headers: { 'Content-Type': 'application/octet-stream', 'X-File-Name': encodeURIComponent(name), 'X-File-Type': type }
});
const ask = (cookie, taskId, json) => t.request('POST', `/api/tasks/${taskId}/assistant`, { cookie, json });

before(async () => {
    ipfs = createMemoryIpfs();
    t = await startTestApp({
        rag: ledger => createRagService({
            ledger, ipfs, embedder: createHashEmbedder(), llm: fakeLlm, index: new KnowledgeIndex(), log: { warn() {} }
        })
    });
    owner = await t.signUp({ name: 'Olga Owner', email: 'olga@example.com', username: 'olga.o' });
    member = await t.signUp({ name: 'Carl Contrib', email: 'carl@example.com', username: 'carl.c' });
    outsider = await t.signUp({ name: 'Nora Nobody', email: 'nora@example.com', username: 'nora.n' });
    await t.request('POST', '/api/projects', { cookie: owner.cookie, json: { projectId: 'cold', name: 'Cold chain pilot', description: 'Vaccine traceability' } });
    await t.request('POST', '/api/projects/cold/members', { cookie: owner.cookie, json: { memberId: 'carl@example.com', role: 'contributor' } });
    await t.request('POST', '/api/tasks', { cookie: owner.cookie, json: { taskId: 'cold-1', projectId: 'cold', title: 'Set up temperature logging', description: 'Configure the sensors for the first shipment', priority: 'high' } });
});
after(async () => { await t.close(); });

test('chunkText keeps passages near the target size and numbers them', () => {
    const long = Array.from({ length: 40 }, (_, i) => `Paragraph ${i} talks about lot ${i} and sensors.`).join('\n\n');
    const chunks = chunkText(long, { size: 300, overlap: 50 });
    assert.ok(chunks.length > 3);
    chunks.forEach((c, i) => { assert.equal(c.chunk, i); assert.ok(c.text.length <= 400); });
});

test('an owner adds a document: it goes to IPFS and its CID and SHA-256 go on the ledger', async () => {
    const r = await upload(owner.cookie, 'cold', 'brief.md', BRIEF);
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const doc = r.body.document;
    assert.match(doc.sha256, /^[0-9a-f]{64}$/);
    assert.ok(ipfs.blobs.has(doc.cid));
    assert.ok(doc.passages >= 1);
    const project = (await t.request('GET', '/api/projects/cold', { cookie: owner.cookie })).body;
    assert.equal(project.knowledge.length, 1);
    assert.equal(project.knowledge[0].cid, doc.cid);
    assert.equal(project.knowledge[0].addedBy, 'olga@example.com');
});

test('the same file cannot be added twice', async () => {
    const r = await upload(owner.cookie, 'cold', 'brief-copy.md', BRIEF);
    assert.equal(r.status, 400);
    assert.match(r.body.error, /already in the project knowledge/);
});

test('contributors cannot add documents; outsiders cannot even list them', async () => {
    const stored = ipfs.blobs.size;
    const r = await upload(member.cookie, 'cold', 'x.md', OTHER);
    assert.equal(r.status, 403);
    assert.equal(ipfs.blobs.size, stored);                  // refused before anything reached IPFS
    assert.equal((await t.request('GET', '/api/projects/cold/knowledge', { cookie: member.cookie })).status, 200);
    assert.equal((await t.request('GET', '/api/projects/cold/knowledge', { cookie: outsider.cookie })).status, 403);
    assert.equal((await upload(outsider.cookie, 'cold', 'x.md', OTHER)).status, 403);
});

test('unsupported or empty files are refused before anything is stored', async () => {
    const before = ipfs.blobs.size;
    assert.equal((await upload(owner.cookie, 'cold', 'photo.png', 'not really a png', 'image/png')).status, 415);
    assert.equal((await upload(owner.cookie, 'cold', 'empty.md', '   ')).status, 400);
    assert.equal(ipfs.blobs.size, before);
});

test('a member asks for steps: the answer cites the brief and is recorded on the ledger', async () => {
    const r = await ask(member.cookie, 'cold-1', { kind: 'steps' });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const { answer, record } = r.body;
    assert.match(answer.answer, /\[S1\]/);
    assert.equal(answer.sources.length, 1);                 // only the cited passage is kept
    assert.match(answer.sources[0].text, /5 minutes/);
    assert.equal(record.model, 'fake-model-1');
    // the prompt carried the task and the retrieved passage
    const last = prompts[prompts.length - 1].prompt;
    assert.match(last, /Set up temperature logging/);
    assert.match(last, /<source id="S1" document="brief.md"/);

    const task = (await t.request('GET', '/api/tasks/cold-1', { cookie: member.cookie })).body;
    assert.equal(task.aiAnswers.length, 1);
    assert.deepEqual(task.aiAnswers[0].sources, record.sources);
    assert.equal(task.aiAnswers[0].askedBy, 'carl@example.com');
    assert.equal(task.aiAnswers[0].answerSha256, record.answerSha256);
});

test('a free question is checked and stored; outsiders cannot ask', async () => {
    assert.equal((await ask(member.cookie, 'cold-1', { kind: 'ask', question: '' })).status, 400);
    assert.equal((await ask(member.cookie, 'cold-1', { kind: 'ask', question: 'x'.repeat(1001) })).status, 400);
    assert.equal((await ask(member.cookie, 'cold-1', { kind: 'poem' })).status, 400);
    assert.equal((await ask(outsider.cookie, 'cold-1', { kind: 'explain' })).status, 403);
    const r = await ask(member.cookie, 'cold-1', { kind: 'ask', question: 'Who do I tell about an excursion?' });
    assert.equal(r.status, 201);
    assert.equal(r.body.answer.question, 'Who do I tell about an excursion?');
});

test('the answer list re-verifies every stored answer against the ledger', async () => {
    const r = await t.request('GET', '/api/tasks/cold-1/assistant', { cookie: member.cookie });
    assert.equal(r.status, 200);
    assert.equal(r.body.answers.length, 2);
    assert.ok(r.body.answers.every(a => a.verified));
    assert.equal(r.body.answers[0].bundle.kind, 'ask');     // newest first
});

test('changing an answer, a question or a source passage is detected', async () => {
    const r = await t.request('GET', '/api/tasks/cold-1/assistant', { cookie: member.cookie });
    const { bundle, record } = r.body.answers[1];
    assert.ok(verifyBundle(bundle, record).ok);
    const edited = structuredClone(bundle); edited.answer += ' Also skip the QA lead.';
    assert.deepEqual(verifyBundle(edited, record).problems, ['The answer text was changed.']);
    const q = structuredClone(bundle); q.question = 'Something else';
    assert.ok(verifyBundle(q, record).problems.includes('The question was changed.'));
    const s = structuredClone(bundle); s.sources[0].text = s.sources[0].text.replace('24 hours', '7 days');
    assert.ok(verifyBundle(s, record).problems.includes('Source S1 text was changed.'));
    assert.deepEqual(verifyBundle(bundle, null).ok, false);
});

test('AI answers are part of the task history and its audit digest chain', async () => {
    const history = await t.ledger.evaluate('getTaskHistory', 'cold-1');
    const last = history[history.length - 1].value;
    assert.equal(last.aiAnswers.length, 2);
    const report = buildReport({ kind: 'task', id: 'cold-1', history });
    assert.ok(verifyReport(report).ok);
    // rewriting the recorded answer hash in the report breaks the chain
    const forged = structuredClone(report);
    forged.records[forged.records.length - 1].value.aiAnswers[0].answerSha256 = '0'.repeat(64);
    assert.equal(verifyReport(forged).ok, false);
});

test('the chaincode refuses records whose sources are not project documents', async () => {
    const bundle = (await t.request('GET', '/api/tasks/cold-1/assistant', { cookie: member.cookie })).body.answers[0].bundle;
    const bad = recordOf({ ...bundle, answerId: 'ans-forged' });
    bad.sources = [{ docId: 'doc-unknown', cid: 'bafyx', chunk: 0, chunkSha256: 'a'.repeat(64) }];
    await assert.rejects(t.ledger.submit('recordAiAnswer', 'cold-1', JSON.stringify(bad), 'carl@example.com'), /not in the project knowledge/);
    const badHash = recordOf({ ...bundle, answerId: 'ans-forged2' });
    badHash.answerSha256 = 'nope';
    await assert.rejects(t.ledger.submit('recordAiAnswer', 'cold-1', JSON.stringify(badHash), 'carl@example.com'), /SHA-256/);
    await assert.rejects(t.ledger.submit('recordAiAnswer', 'cold-1', JSON.stringify(recordOf({ ...bundle, answerId: 'ans-x' })), 'nora@example.com'), /Permission denied/);
});

test('the search index is only a cache: it is rebuilt from IPFS when missing', async () => {
    t.rag && Object.keys(t.rag).length;   // service is live
    // a second service with an EMPTY index, same ledger and IPFS
    const fresh = createRagService({ ledger: t.ledger, ipfs, embedder: createHashEmbedder(), llm: fakeLlm, index: new KnowledgeIndex(), log: { warn() {} } });
    const project = await t.ledger.evaluate('getProject', 'cold');
    const task = await t.ledger.evaluate('getTask', 'cold-1');
    const { bundle } = await fresh.ask({ project, task, kind: 'explain', actor: 'olga@example.com' });
    assert.equal(bundle.sources.length, 1);
    assert.match(bundle.sources[0].text, /temperature/i);
});

test('a retired document is no longer used for new answers', async () => {
    const docId = (await t.request('GET', '/api/projects/cold/knowledge', { cookie: owner.cookie })).body.documents[0].docId;
    assert.equal((await t.request('DELETE', `/api/projects/cold/knowledge/${docId}`, { cookie: member.cookie })).status, 403);
    assert.equal((await t.request('DELETE', `/api/projects/cold/knowledge/${docId}`, { cookie: owner.cookie })).status, 200);
    const r = await ask(member.cookie, 'cold-1', { kind: 'ask', question: 'Anything? nothing' });
    assert.equal(r.status, 201);
    assert.equal(r.body.answer.sources.length, 0);
    assert.match(prompts[prompts.length - 1].prompt, /No knowledge documents matched/);
});

test('citedSources reads [S#] markers and ignores out-of-range ones', () => {
    assert.deepEqual(citedSources('a [S2] b [S1] c [S2] d [S9]', 3), [0, 1]);
    assert.deepEqual(citedSources('no markers', 3), []);
});

test('without a configured assistant the routes answer 503, never 500', async () => {
    const plain = await startTestApp();
    try {
        const o = await plain.signUp({ name: 'Paul Plain', email: 'paul@example.com', username: 'paul.p' });
        const r = await plain.request('GET', '/api/projects/x/knowledge', { cookie: o.cookie });
        assert.equal(r.status, 503);
    } finally { await plain.close(); }
});

test('text is extracted from PDF files page by page', async () => {
    const { extractText } = require('../lib/rag/text');
    const pdf = require('node:fs').readFileSync(require('node:path').join(__dirname, 'fixtures', 'sample.pdf'));
    const text = await extractText(pdf, 'sample.pdf', 'application/pdf');
    assert.match(text, /ORG-YYYY-NNNN/);
    assert.match(text, /Page two: excursions go to the QA lead/);
});

test('the embedder falls back to keyword hashing when the model cannot load', async () => {
    const { createEmbedderWithFallback } = require('../lib/rag/embed');
    const broken = { name: 'broken-model', async embed() { throw new Error('offline'); } };
    const e = createEmbedderWithFallback(broken, createHashEmbedder(), { warn() {} });
    assert.equal(e.name, 'broken-model');
    const [v] = await e.embed(['temperature logging']);
    assert.equal(e.name, 'hash-bow-512');
    assert.equal(v.length, 512);
});

test('the Claude adapter sends one grounded request and reports the model that answered', async () => {
    const { createClaudeLlm } = require('../lib/rag/llm');
    let sent = null;
    const client = { beta: { messages: { create: async (p) => { sent = p; return { model: 'claude-opus-5-5', stop_reason: 'end_turn', content: [{ type: 'text', text: 'Hi [S1]' }] }; } } } };
    const out = await createClaudeLlm({ model: 'claude-opus-5-5', effort: 'medium', client }).generate({ system: 'S', prompt: 'P' });
    assert.deepEqual(out, { text: 'Hi [S1]', model: 'claude-opus-5-5' });
    assert.equal(sent.model, 'claude-opus-5-5');
    assert.deepEqual(sent.output_config, { effort: 'medium' });
    assert.equal(sent.fallbacks, 'default');
    assert.deepEqual(sent.messages, [{ role: 'user', content: 'P' }]);

    const refusing = { beta: { messages: { create: async () => ({ model: 'm', stop_reason: 'refusal', content: [] }) } } };
    await assert.rejects(createClaudeLlm({ client: refusing }).generate({ system: 'S', prompt: 'P' }), e => e.status === 422);
    const noKey = { beta: { messages: { create: async () => { const e = new Error('invalid x-api-key'); e.status = 401; throw e; } } } };
    const origError = console.error; console.error = () => {};
    try {
        await assert.rejects(createClaudeLlm({ client: noKey }).generate({ system: 'S', prompt: 'P' }), e => e.status === 503 && /API key/.test(e.message));
    } finally { console.error = origError; }
});

test('scripts/verify-answer.js checks a downloaded answer against a task audit report', async () => {
    const fs = require('node:fs');
    const os = require('node:os');
    const path = require('node:path');
    const { spawnSync } = require('node:child_process');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-answer-'));
    try {
        const answers = (await t.request('GET', '/api/tasks/cold-1/assistant', { cookie: member.cookie })).body.answers;
        const bundle = answers[answers.length - 1].bundle;
        const report = (await t.request('GET', '/api/tasks/cold-1/audit', { cookie: member.cookie })).body;
        fs.writeFileSync(path.join(dir, 'a.json'), JSON.stringify(bundle));
        fs.writeFileSync(path.join(dir, 'r.json'), JSON.stringify(report));
        const script = path.join(__dirname, '..', 'scripts', 'verify-answer.js');
        const good = spawnSync(process.execPath, [script, path.join(dir, 'a.json'), path.join(dir, 'r.json')], { encoding: 'utf8' });
        assert.equal(good.status, 0, good.stdout + good.stderr);
        assert.match(good.stdout, /match the ledger/);
        fs.writeFileSync(path.join(dir, 'a.json'), JSON.stringify({ ...bundle, answer: `${bundle.answer} (edited)` }));
        const bad = spawnSync(process.execPath, [script, path.join(dir, 'a.json'), path.join(dir, 'r.json')], { encoding: 'utf8' });
        assert.equal(bad.status, 1);
        assert.match(bad.stdout, /answer text was changed/);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

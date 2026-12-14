'use strict';

// Ties the RAG pieces together for the API routes. Every dependency is passed in,
// so the tests use an in-memory IPFS, a hash embedder and a fake model, and the
// real server uses Kubo, the local embedding model and Claude.

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { sha256 } = require('./hash');
const { extractText, chunkText, mimeFor } = require('./text');
const A = require('./assistant');

class RagError extends Error {
    constructor(message, status = 400) { super(message); this.name = 'RagError'; this.status = status; }
}

function createRagService({ ledger, ipfs, embedder, llm, index, answersDir = null, topK = 6, log = console }) {
    const answers = new Map();   // used when answersDir is null (tests)

    function saveBundle(bundle) {
        if (!answersDir) { answers.set(bundle.answerId, bundle); return; }
        fs.mkdirSync(answersDir, { recursive: true });
        fs.writeFileSync(path.join(answersDir, `${bundle.answerId}.json`), JSON.stringify(bundle, null, 2));
    }
    function loadBundle(answerId) {
        if (!/^[A-Za-z0-9._:-]{1,80}$/.test(answerId)) return null;
        if (!answersDir) return answers.get(answerId) || null;
        const file = path.join(answersDir, `${answerId}.json`);
        return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
    }

    async function indexDocument(projectId, doc, text) {
        const chunks = chunkText(text);
        const vectors = await embedder.embed(chunks.map(c => c.text));
        index.put({
            projectId, docId: doc.docId, sha256: doc.sha256, cid: doc.cid, fileName: doc.fileName,
            embedder: embedder.name,
            chunks: chunks.map((c, i) => ({ chunk: c.chunk, text: c.text, sha256: sha256(c.text), vector: vectors[i] }))
        });
        return chunks.length;
    }

    // Upload: extract text first (so an unusable file is refused before anything is
    // stored), then IPFS, then the ledger, then the search index.
    async function addDocument({ projectId, fileName, mimeType, buffer, actor }) {
        if (!buffer || !buffer.length) throw new RagError('The file is empty.');
        const name = String(fileName || '').trim().slice(0, 200);
        if (!name) throw new RagError('Missing file name.');
        const type = mimeFor(name, mimeType);
        let text;
        try { text = await extractText(buffer, name, type); } catch (err) {
            throw new RagError(err.status === 415 ? err.message : `Could not read the text of ${name}.`, err.status || 400);
        }
        if (text.length < 20) throw new RagError('No text was found in this file (scanned PDFs are not supported yet).');

        const cid = await ipfs.add(buffer, name);
        const doc = {
            docId: `doc-${crypto.randomBytes(6).toString('hex')}`,
            fileName: name, cid, sha256: sha256(buffer), size: buffer.length, mimeType: type
        };
        const project = await ledger.submit('addProjectDocument', projectId, JSON.stringify(doc), actor);
        const passages = await indexDocument(projectId, doc, text);
        return { project, document: { ...doc, passages } };
    }

    // The index is a cache: any active document that is missing (new server, deleted
    // data/ folder, a document added by another organization's backend) is fetched
    // from IPFS, checked against the SHA-256 on the ledger, and indexed again.
    async function ensureIndexed(projectId, docs) {
        for (const doc of docs) {
            if (index.has(projectId, doc.docId, doc.sha256, embedder.name)) continue;
            const buffer = await ipfs.cat(doc.cid);
            if (sha256(buffer) !== doc.sha256) {
                log.warn(`[rag] ${doc.fileName} (${doc.cid}) does not match the hash on the ledger; skipped`);
                continue;
            }
            await indexDocument(projectId, doc, await extractText(buffer, doc.fileName, doc.mimeType));
        }
    }

    function activeDocs(project) {
        return (project.knowledge || []).filter(d => !d.retired);
    }

    async function ask({ project, task, kind, question, actor, now = new Date() }) {
        const q = A.questionFor(kind, question);
        if (q.error) throw new RagError(q.error);
        if (!llm) throw new RagError('The AI assistant is not configured on this server (set ANTHROPIC_API_KEY).', 503);

        const docs = activeDocs(project);
        let passages = [];
        if (docs.length) {
            await ensureIndexed(project.projectId, docs);
            const queryText = A.retrievalQuery(task, q.question, kind);
            const [vector] = await embedder.embed([queryText]);
            passages = index.search(project.projectId, {
                vector, text: queryText, docIds: docs.map(d => d.docId), embedder: embedder.name, k: topK
            });
        }

        const prompt = A.buildPrompt({ project, task, question: q.question, passages });
        const { text, model } = await llm.generate({ system: A.SYSTEM, prompt });

        // Keep only the passages the answer cites, renumbered in order, so the record
        // lists exactly what the answer relied on. If it cites none, keep them all.
        const cited = A.citedSources(text, passages.length);
        let answer = text;
        let used = passages;
        if (cited.length) {
            const renumber = new Map(cited.map((idx, i) => [idx + 1, i + 1]));
            answer = text.replace(/\[S(\d+)\]/g, (m, n) => (renumber.has(Number(n)) ? `[S${renumber.get(Number(n))}]` : m));
            used = cited.map(i => passages[i]);
        }

        const bundle = A.buildBundle({
            answerId: A.newAnswerId(), taskId: task.taskId, projectId: project.projectId,
            kind, question: q.question, answer, model, passages: used,
            askedBy: actor, createdAt: now.toISOString()
        });
        let answerCid = '';
        try {
            answerCid = await ipfs.add(Buffer.from(JSON.stringify(bundle, null, 2)), `${bundle.answerId}.json`);
        } catch (err) {
            log.warn(`[rag] answer not stored on IPFS (${err.message}); keeping it on this server only`);
        }
        const record = A.recordOf(bundle, answerCid);
        saveBundle(bundle);
        const updated = await ledger.submit('recordAiAnswer', task.taskId, JSON.stringify(record), actor);
        return { bundle, record, task: updated };
    }

    async function answersFor(task) {
        return Promise.all((task.aiAnswers || []).map(async record => {
            let bundle = loadBundle(record.answerId);
            // Asked through another organization's backend: read the bundle from IPFS.
            if (!bundle && record.answerCid) {
                try { bundle = JSON.parse((await ipfs.cat(record.answerCid)).toString('utf8')); } catch { bundle = null; }
            }
            const check = bundle ? A.verifyBundle(bundle, record) : { ok: false, problems: ['The answer text is not stored on this server.'] };
            return { record, bundle, verified: check.ok, problems: check.problems };
        }));
    }

    return { addDocument, ensureIndexed, ask, answersFor, loadBundle, activeDocs };
}

module.exports = { createRagService, RagError };

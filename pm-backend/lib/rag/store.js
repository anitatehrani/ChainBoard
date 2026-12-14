'use strict';

// The off-chain search index. One JSON file under data/, like the session store.
// It is only a CACHE: every passage can be rebuilt from the document on IPFS, and the
// ledger (project.knowledge) is what says which documents exist and what their bytes
// hash to. Deleting the file is always safe.

const fs = require('node:fs');
const path = require('node:path');
const { tokens } = require('./embed');

function cosine(a, b) {
    let s = 0;
    const n = Math.min(a.length, b.length);
    for (let i = 0; i < n; i++) s += a[i] * b[i];
    return s;
}

class KnowledgeIndex {
    constructor({ file = null } = {}) {
        this.file = file;
        this.docs = {};   // key `${projectId}/${docId}` -> { projectId, docId, sha256, cid, fileName, embedder, chunks: [{chunk, text, sha256, vector}] }
        if (file && fs.existsSync(file)) {
            try { this.docs = JSON.parse(fs.readFileSync(file, 'utf8')).docs || {}; } catch { this.docs = {}; }
        }
    }

    _save() {
        if (!this.file) return;
        fs.mkdirSync(path.dirname(this.file), { recursive: true });
        const tmp = `${this.file}.tmp`;
        fs.writeFileSync(tmp, JSON.stringify({ version: 1, docs: this.docs }));
        fs.renameSync(tmp, this.file);
    }

    has(projectId, docId, sha256, embedder) {
        const d = this.docs[`${projectId}/${docId}`];
        return !!d && d.sha256 === sha256 && (!embedder || d.embedder === embedder);
    }

    put(entry) {
        this.docs[`${entry.projectId}/${entry.docId}`] = entry;
        this._save();
    }

    chunksOf(projectId, docId) {
        const d = this.docs[`${projectId}/${docId}`];
        return d ? d.chunks : [];
    }

    // Hybrid score: cosine similarity of the vectors plus a small bonus for shared
    // words, so exact names and codes in a task ("ISO 22005", "lot-id") still match.
    search(projectId, { vector, text, docIds, embedder, k = 6 }) {
        const allowed = new Set(docIds);
        const qWords = new Set(tokens(text));
        const hits = [];
        for (const d of Object.values(this.docs)) {
            if (d.projectId !== projectId || !allowed.has(d.docId) || d.embedder !== embedder) continue;
            for (const c of d.chunks) {
                const words = new Set(tokens(c.text));
                let shared = 0;
                for (const w of qWords) if (words.has(w)) shared++;
                const lexical = qWords.size ? shared / qWords.size : 0;
                hits.push({ docId: d.docId, fileName: d.fileName, cid: d.cid, chunk: c.chunk, text: c.text, chunkSha256: c.sha256, score: cosine(vector, c.vector) + 0.25 * lexical });
            }
        }
        hits.sort((a, b) => b.score - a.score);
        return hits.slice(0, k);
    }
}

module.exports = { KnowledgeIndex, cosine };

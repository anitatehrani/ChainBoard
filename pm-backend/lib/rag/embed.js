'use strict';

// Embedders turn text into vectors for semantic search. Two implementations share
// one interface:  { name, embed(texts: string[]) -> Promise<number[][]> }
//
//   createLocalEmbedder()  a small sentence-embedding model (all-MiniLM-L6-v2, ~25 MB)
//                          that runs inside the backend with transformers.js. Documents
//                          never leave the machine for indexing. The model is downloaded
//                          once from Hugging Face and cached.
//   createHashEmbedder()   a deterministic bag-of-words hash. No download, no model; used
//                          by the tests and as a fallback when the model cannot be loaded.

const { sha256 } = require('./hash');

function normalizeVec(v) {
    let n = 0;
    for (const x of v) n += x * x;
    n = Math.sqrt(n) || 1;
    return v.map(x => x / n);
}

const STOP = new Set('a an and are as at be by for from has have in is it its of on or that the this to was were will with you your we our can should how what which'.split(' '));

function tokens(text) {
    return String(text).toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}\s]/gu, ' ')
        .split(/\s+/).filter(w => w.length > 1 && !STOP.has(w));
}

function createHashEmbedder({ dims = 512 } = {}) {
    return {
        name: `hash-bow-${dims}`,
        async embed(texts) {
            return texts.map(text => {
                const v = new Array(dims).fill(0);
                for (const w of tokens(text)) {
                    const h = parseInt(sha256(w).slice(0, 8), 16);
                    v[h % dims] += 1;
                }
                return normalizeVec(v);
            });
        }
    };
}

function createLocalEmbedder({ model = 'Xenova/all-MiniLM-L6-v2', cacheDir } = {}) {
    let pipePromise = null;
    async function pipe() {
        if (!pipePromise) {
            pipePromise = (async () => {
                const tf = await import('@huggingface/transformers');
                if (cacheDir) tf.env.cacheDir = cacheDir;
                return tf.pipeline('feature-extraction', model);
            })().catch(err => { pipePromise = null; throw err; });
        }
        return pipePromise;
    }
    return {
        name: model,
        async embed(texts) {
            const extractor = await pipe();
            const out = [];
            for (let i = 0; i < texts.length; i += 16) {
                const batch = texts.slice(i, i + 16);
                const tensor = await extractor(batch, { pooling: 'mean', normalize: true });
                out.push(...tensor.tolist());
            }
            return out;
        }
    };
}

// Uses the local model and falls back to the hash embedder if the model cannot be
// loaded (offline, no Hugging Face access). The index records which embedder made
// each vector, so the two are never mixed in one search.
function createEmbedderWithFallback(primary, fallback = createHashEmbedder(), log = console) {
    let useFallback = false;
    return {
        get name() { return useFallback ? fallback.name : primary.name; },
        async embed(texts) {
            if (!useFallback) {
                try { return await primary.embed(texts); } catch (err) {
                    log.warn(`[rag] could not load the embedding model (${err.message}); using keyword hashing instead`);
                    useFallback = true;
                }
            }
            return fallback.embed(texts);
        }
    };
}

module.exports = { createHashEmbedder, createLocalEmbedder, createEmbedderWithFallback, tokens, normalizeVec };

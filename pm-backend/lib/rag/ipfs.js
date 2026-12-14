'use strict';

// Minimal client for the local IPFS (Kubo) HTTP API: add bytes, read them back.
// The browser already talks to the same node for task attachments.

function createIpfsClient({ apiUrl = 'http://127.0.0.1:5001', fetchImpl = fetch } = {}) {
    const base = apiUrl.replace(/\/$/, '');
    async function call(pathAndQuery, init) {
        let res;
        try {
            res = await fetchImpl(`${base}/api/v0/${pathAndQuery}`, { method: 'POST', ...init });
        } catch (err) {
            const e = new Error(`IPFS is not reachable at ${base}. Start it with "ipfs daemon".`);
            e.status = 503;
            e.cause = err;
            throw e;
        }
        if (!res.ok) {
            const e = new Error(`IPFS answered ${res.status}: ${(await res.text()).slice(0, 200)}`);
            e.status = 502;
            throw e;
        }
        return res;
    }
    return {
        async add(buffer, fileName = 'file') {
            const form = new FormData();
            form.append('file', new Blob([buffer]), fileName);
            const res = await call('add?cid-version=1&pin=true', { body: form });
            const out = JSON.parse((await res.text()).trim().split('\n').pop());
            return out.Hash;
        },
        async cat(cid) {
            const res = await call(`cat?arg=${encodeURIComponent(cid)}`);
            return Buffer.from(await res.arrayBuffer());
        }
    };
}

// In-memory stand-in used by the tests (content-addressed by SHA-256, so the same
// bytes always get the same id, like real IPFS).
function createMemoryIpfs() {
    const { sha256 } = require('./hash');
    const blobs = new Map();
    return {
        blobs,
        async add(buffer) {
            const cid = `bafymem${sha256(buffer).slice(0, 40)}`;
            blobs.set(cid, Buffer.from(buffer));
            return cid;
        },
        async cat(cid) {
            if (!blobs.has(cid)) { const e = new Error(`IPFS: ${cid} not found`); e.status = 404; throw e; }
            return blobs.get(cid);
        }
    };
}

module.exports = { createIpfsClient, createMemoryIpfs };

'use strict';

// Turning an uploaded document into searchable passages.
//   extractText(buffer, fileName, mimeType) -> plain text (PDF, Markdown, text, JSON, CSV)
//   chunkText(text)                         -> [{ chunk, text }] passages of ~1,200 characters

const TEXT_TYPES = /^(text\/|application\/(json|x-yaml|yaml|xml|csv))/;
const TEXT_EXT = /\.(md|markdown|txt|text|json|csv|ya?ml|xml|rst|adoc)$/i;

function kindOf(fileName, mimeType) {
    if (/\.pdf$/i.test(fileName) || mimeType === 'application/pdf') return 'pdf';
    if (TEXT_EXT.test(fileName) || TEXT_TYPES.test(mimeType || '')) return 'text';
    return null;
}

function mimeFor(fileName, mimeType) {
    if (mimeType && mimeType !== 'application/octet-stream') return mimeType;
    if (/\.pdf$/i.test(fileName)) return 'application/pdf';
    if (/\.(md|markdown)$/i.test(fileName)) return 'text/markdown';
    if (/\.json$/i.test(fileName)) return 'application/json';
    if (/\.csv$/i.test(fileName)) return 'text/csv';
    return 'text/plain';
}

async function extractText(buffer, fileName, mimeType) {
    const kind = kindOf(fileName, mimeType);
    if (!kind) {
        const err = new Error('Only PDF, Markdown, text, JSON and CSV files can be added to the knowledge base.');
        err.status = 415;
        throw err;
    }
    let text;
    if (kind === 'pdf') {
        const { extractText: pdfText, getDocumentProxy } = await import('unpdf');
        const pdf = await getDocumentProxy(new Uint8Array(buffer));
        const out = await pdfText(pdf, { mergePages: false });
        text = (Array.isArray(out.text) ? out.text : [out.text]).join('\n\n');
    } else {
        text = buffer.toString('utf8');
    }
    return normalize(text);
}

function normalize(text) {
    return String(text || '')
        .replace(/\r\n?/g, '\n')
        .replace(/[ \t]+\n/g, '\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
}

// Splits on paragraphs first, then on sentences for very long paragraphs, and packs
// the pieces into passages of about `size` characters with a little overlap, so a
// passage keeps enough context to be understood on its own.
function chunkText(text, { size = 1200, overlap = 150 } = {}) {
    const pieces = [];
    for (const para of normalize(text).split(/\n\s*\n/)) {
        const p = para.trim();
        if (!p) continue;
        if (p.length <= size) { pieces.push(p); continue; }
        const sentences = p.match(/[^.!?\n]+[.!?]*\s*|\n/g) || [p];
        let buf = '';
        for (const s of sentences) {
            if ((buf + s).length > size && buf) { pieces.push(buf.trim()); buf = ''; }
            if (s.length > size) {
                for (let i = 0; i < s.length; i += size) pieces.push(s.slice(i, i + size).trim());
            } else {
                buf += s;
            }
        }
        if (buf.trim()) pieces.push(buf.trim());
    }

    const chunks = [];
    let current = '';
    for (const piece of pieces) {
        if (current && (current.length + piece.length + 2) > size) {
            chunks.push(current);
            const tail = current.slice(-overlap);
            const cut = tail.indexOf(' ');
            current = (cut >= 0 ? tail.slice(cut + 1) : tail) + '\n\n' + piece;
        } else {
            current = current ? `${current}\n\n${piece}` : piece;
        }
    }
    if (current) chunks.push(current);
    return chunks.map((t, i) => ({ chunk: i, text: t }));
}

module.exports = { extractText, chunkText, kindOf, mimeFor, normalize };

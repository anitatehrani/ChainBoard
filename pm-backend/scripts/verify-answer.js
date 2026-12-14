'use strict';

// Re-checks an AI answer offline, without the server:
//
//   npm run verify-answer -- answer.json task-audit.json
//
// answer.json      the answer bundle ("Download answer" in the task assistant, or
//                  `ipfs cat <answerCid>`)
// task-audit.json  the task's audit report ("Verify audit trail" -> download)
//
// It verifies the audit report's digest chain, finds the answer's record in the
// task's ledger history, and re-computes every fingerprint: the question, the answer
// text and each source passage. Any edit is reported. Exit code 0 = all good.

const fs = require('node:fs');
const { verifyReport } = require('../lib/audit');
const { verifyBundle } = require('../lib/rag/assistant');

const [answerFile, auditFile] = process.argv.slice(2);
if (!answerFile || !auditFile) {
    console.error('Usage: npm run verify-answer -- <answer.json> <task-audit.json>');
    process.exit(2);
}
const bundle = JSON.parse(fs.readFileSync(answerFile, 'utf8'));
const report = JSON.parse(fs.readFileSync(auditFile, 'utf8'));

const chain = verifyReport(report);
let record = null;
let recordNo = null;
for (const r of report.records || []) {
    const found = ((r.value && r.value.aiAnswers) || []).find(a => a.answerId === bundle.answerId);
    if (found) { record = found; recordNo = r.n; break; }   // first record that contains it = when it was written
}
const check = verifyBundle(bundle, record);

console.log(`Answer ${bundle.answerId} (${bundle.kind}) for task ${bundle.taskId}`);
console.log(`  model: ${bundle.model}   prompt: ${bundle.promptVersion}   sources: ${bundle.sources.length}`);
console.log(`  audit report chain: ${chain.ok ? 'OK' : 'BROKEN'} (head ${chain.headDigest || '-'})`);
console.log(`  ledger record: ${record ? `found in history record #${recordNo}` : 'NOT FOUND'}`);
for (const p of [...chain.problems, ...check.problems]) console.log(`  ✗ ${p}`);
const ok = chain.ok && check.ok;
console.log(ok ? '  ✓ The answer, its question and its sources match the ledger.' : '  ✗ Verification failed.');
process.exit(ok ? 0 : 1);

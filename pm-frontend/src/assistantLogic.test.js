import { test } from 'node:test'
import assert from 'node:assert/strict'
import { splitCitations, paragraphs, questionProblem, formatBytes, fileProblem, sortDocuments, kindLabel } from './assistantLogic.js'
import { describeChange } from './taskLogic.js'
import { describeProjectChange } from './projectLogic.js'

test('splitCitations turns [S#] markers into citation pieces', () => {
  assert.deepEqual(splitCitations('Log it [S1]. Report [S2] now [S9].', 2), [
    { text: 'Log it ' }, { cite: 1 }, { text: '. Report ' }, { cite: 2 }, { text: ' now [S9].' }
  ])
  assert.deepEqual(splitCitations('', 1), [])
})

test('paragraphs split on blank lines', () => {
  assert.deepEqual(paragraphs('a\nb\n\n\nc '), ['a\nb', 'c'])
})

test('questionProblem and fileProblem explain what is wrong', () => {
  assert.equal(questionProblem('  '), 'Type a question first.')
  assert.match(questionProblem('x'.repeat(1001)), /limited/)
  assert.equal(questionProblem('Why?'), '')
  assert.equal(fileProblem(null), 'Choose a file first.')
  assert.match(fileProblem({ name: 'a.png', size: 3 }), /Only PDF/)
  assert.match(fileProblem({ name: 'a.pdf', size: 11 * 1024 * 1024 }), /10 MB/)
  assert.equal(fileProblem({ name: 'Brief.PDF', size: 300 }), '')
})

test('formatBytes, sortDocuments and kindLabel', () => {
  assert.equal(formatBytes(512), '512 B')
  assert.equal(formatBytes(2048), '2.0 KB')
  assert.equal(formatBytes(3 * 1024 * 1024), '3.0 MB')
  const docs = [{ docId: 'a', retired: true }, { docId: 'b' }, { docId: 'c' }]
  assert.deepEqual(sortDocuments(docs).map(d => d.docId), ['c', 'b', 'a'])
  assert.equal(kindLabel('steps'), 'Suggested steps')
})

test('task history names a recorded AI answer', () => {
  const a = { status: 'todo', aiAnswers: [] }
  const b = { ...a, aiAnswers: [{ sources: [{}, {}] }] }
  assert.deepEqual(describeChange(a, b), ['AI answer recorded (2 sources)'])
})

test('project history names knowledge documents added and retired', () => {
  const a = { status: 'active', members: [], knowledge: [] }
  const b = { ...a, knowledge: [{ docId: 'd1', fileName: 'brief.pdf' }] }
  const c = { ...a, knowledge: [{ docId: 'd1', fileName: 'brief.pdf', retired: true }] }
  assert.deepEqual(describeProjectChange(a, b), ['Knowledge document added: brief.pdf'])
  assert.deepEqual(describeProjectChange(b, c), ['Knowledge document retired: brief.pdf'])
})

import { parseBlocks, parseInline } from './assistantLogic.js'

test('parseBlocks reads headings, lists and paragraphs', () => {
  const md = '## Plan\nFirst line\nsecond line\n\n1. **Do** it [S1]\n2. Check\n\n- a\n- b\n\nEnd.'
  assert.deepEqual(parseBlocks(md), [
    { type: 'h', text: 'Plan' },
    { type: 'p', text: 'First line second line' },
    { type: 'ol', start: 1, items: ['**Do** it [S1]', 'Check'] },
    { type: 'ul', items: ['a', 'b'] },
    { type: 'p', text: 'End.' }
  ])
})

test('parseInline reads bold, italic, code and citations, never HTML', () => {
  assert.deepEqual(parseInline('**Do** it `now` *please* [S1] [S5] <b>x</b>', 2), [
    { text: 'Do', bold: true }, { text: ' it ' }, { text: 'now', code: true }, { text: ' ' },
    { text: 'please', italic: true }, { text: ' ' }, { cite: 1 }, { text: ' [S5] <b>x</b>' }
  ])
})

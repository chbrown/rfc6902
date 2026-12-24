import test from 'ava'

import {applyPatch, createTests} from '../index'
import {AddOperation, RemoveOperation, ReplaceOperation, MoveOperation, CopyOperation, TestOperation} from '../diff'

test('simple patch', t => {
  // > For example, given the JSON document
  const obj = {itemCodes: ['123', '456', '789']}

  // > and the following patch
  const patch: RemoveOperation[] = [{op: 'remove', path: '/itemCodes/1'}]

  // > should generate the following test
  const expected: TestOperation[] = [{op: 'test', path: '/itemCodes/1', value: '456'}]

  const actual = createTests(obj, patch)
  t.deepEqual(actual, expected, `patch "${JSON.stringify(patch)}" should generate the expected test`)

  const actualApply = applyPatch(obj, actual)
  t.deepEqual(actualApply, [null], `tests "${JSON.stringify(actual)}" should apply without errors`)
})

test('complex patch', t => {
  // > For example, given the JSON document
  const obj = {
    items: [
      {
        code: '123',
        description: 'item # 123',
        componentCodes: ['456', '789'],
      }, {
        code: '456',
        description: 'item # 456',
        componentCodes: ['789'],
      }, {
        code: '789',
        description: 'item # 789',
        componentCodes: [],
      },
    ],
  }

  // > and the following patch
  const patch: RemoveOperation[] = [{op: 'remove', path: '/items/1'}]

  // > should generate the following test
  const expected: TestOperation[] = [
    {
      op: 'test',
      path: '/items/1',
      value: {
        code: '456',
        description: 'item # 456',
        componentCodes: ['789'],
      },
    },
  ]

  const actual = createTests(obj, patch)
  t.deepEqual(actual, expected, `patch "${JSON.stringify(patch)}" should generate the expected test`)

  const actualApply = applyPatch(obj, actual)
  t.deepEqual(actualApply, [null], `tests "${JSON.stringify(actual)}" should apply without errors`)
})

test('simple patch with add', t => {
  // > For example, given the JSON document
  const obj = {itemCodes: ['123', '456', '789']}

  // > and the following patch
  const patch: AddOperation[] = [{op: 'add', path: '/itemCodes/-', value: 'abc'}]

  // > should generate the following test
  const expected: TestOperation[] = []

  const actual = createTests(obj, patch)
  t.deepEqual(actual, expected, `patch "${JSON.stringify(patch)}" should generate no tests`)
})

test('simple patch with move', t => {
  // > For example, given the JSON document
  const obj = {itemCodes: ['123', '456', '789'], alternateItemCodes: ['abc']}

  // > and the following patch
  const patch: MoveOperation[] = [{op: 'move', from: '/itemCodes/1', path: '/alternateItemCodes/0'}]

  // > should generate the following test
  const expected: TestOperation[] = [
    {op: 'test', path: '/alternateItemCodes/0', value: 'abc'},
    {op: 'test', path: '/itemCodes/1', value: '456'},
  ]

  const actual = createTests(obj, patch)
  t.deepEqual(actual, expected, `patch "${JSON.stringify(patch)}" should generate no tests`)

  const actualApply = applyPatch(obj, actual)
  t.deepEqual(actualApply, [null, null], `tests "${JSON.stringify(actual)}" should apply without errors`)
})

test('simple patch with copy', t => {
  // > For example, given the JSON document
  const obj = {itemCodes: ['123', '456', '789'], alternateItemCodes: []}

  // > and the following patch
  const patch: CopyOperation[] = [
    {
      op: 'copy',
      from: '/itemCodes/1',
      path: '/alternateItemCodes/0',
    },
  ]

  // > should generate the following test
  const expected: TestOperation[] = [
    {op: 'test', path: '/itemCodes/1', value: '456'},
  ]

  const actual = createTests(obj, patch)
  t.deepEqual(actual, expected, `patch "${JSON.stringify(patch)}" should generate the expected test`)

  const actualApply = applyPatch(obj, actual)
  t.deepEqual(actualApply, [null], `tests "${JSON.stringify(actual)}" should apply without errors`)
})

test('simple patch with replace', t => {
  // > For example, given the JSON document
  const obj = {itemCodes: ['123', '456', '789']}

  // > and the following patch
  const patch: ReplaceOperation[] = [{op: 'replace', path: '/itemCodes/1', value: 'abc'}]

  // > should generate the following test
  const expected: TestOperation[] = [{op: 'test', path: '/itemCodes/1', value: '456'}]

  const actual = createTests(obj, patch)
  t.deepEqual(actual, expected, `patch "${JSON.stringify(patch)}" should generate the expected test`)

  const actualApply = applyPatch(obj, actual)
  t.deepEqual(actualApply, [null], `tests "${JSON.stringify(actual)}" should apply without errors`)
})

test('skips tests for missing paths while preserving falsy values', t => {
  const obj = {a: 1, n: null, f: false, z: 0, s: ''}
  const actual = createTests(obj, [
    {op: 'move', from: '/a', path: '/b'},
    {op: 'copy', from: '/n', path: '/c'},
    {op: 'replace', path: '/missing', value: 2},
    {op: 'replace', path: '/f', value: true},
    {op: 'replace', path: '/z', value: 1},
    {op: 'remove', path: '/s'},
  ])
  const expected: TestOperation[] = [
    {op: 'test', path: '/a', value: 1},
    {op: 'test', path: '/n', value: null},
    {op: 'test', path: '/f', value: false},
    {op: 'test', path: '/z', value: 0},
    {op: 'test', path: '/s', value: ''},
  ]
  t.deepEqual(actual, expected)
  t.deepEqual(applyPatch(obj, JSON.parse(JSON.stringify(actual))), [null, null, null, null, null])
})

test('captures values as of the call, not later changes to the input', t => {
  const obj = {author: {name: 'ann'}, tags: ['a']}
  const tests = createTests(obj, [
    {op: 'replace', path: '/author', value: null},
    {op: 'remove', path: '/tags'},
  ])
  t.deepEqual(applyPatch(obj, tests), [null, null], 'should pass on the unchanged input')
  obj.author.name = 'bob'
  obj.tags.push('b')
  t.deepEqual(applyPatch(obj, tests).map(result => result && result.name), ['TestError', 'TestError'])
})

test('still passes on unchanged values that cannot be copied faithfully', t => {
  const obj = {regexp: /a/, bytes: new Uint8Array([1]), proto: JSON.parse('{"__proto__": 1}')}
  const tests = createTests(obj, [
    {op: 'remove', path: '/regexp'},
    {op: 'remove', path: '/bytes'},
    {op: 'remove', path: '/proto'},
  ])
  t.deepEqual(applyPatch(obj, tests), [null, null, null])
})

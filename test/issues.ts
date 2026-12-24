import test, {ExecutionContext} from 'ava'

import {applyPatch, createPatch} from '../index'
import {Operation, VoidableDiff} from '../diff'
import {Pointer} from '../pointer'
import {clone} from '../util'

import {resultName} from './_index'

function checkRoundtrip(t: ExecutionContext,
                        input: any,
                        output: any,
                        expected_patch: Operation[],
                        diff?: VoidableDiff,
                        actual_patch: Operation[] = createPatch(input, output, diff)) {
  t.deepEqual(actual_patch, expected_patch, 'should produce patch equal to expectation')
  const actual_output = clone(input)
  const patch_results = applyPatch(actual_output, actual_patch)
  t.deepEqual(actual_output, output, 'should apply patch to arrive at output')
  t.deepEqual(patch_results.length, actual_patch.length, 'should apply all patches')
  t.true(patch_results.every(result => result == null), 'should apply patch successfully')
}

test('issues/3', t => {
  const input = {arr: ['1', '2', '2']}
  const output = {arr: ['1']}
  const expected_patch: Operation[] = [
    {op: 'remove', path: '/arr/1'},
    {op: 'remove', path: '/arr/1'},
  ]
  checkRoundtrip(t, input, output, expected_patch)
})

test('issues/4', t => {
  const input = ['A', 'B']
  const output = ['B', 'A']
  const expected_patch: Operation[] = [
    {op: 'add', path: '/0', value: 'B'},
    {op: 'remove', path: '/2'},
  ]
  checkRoundtrip(t, input, output, expected_patch)
})

test('issues/5', t => {
  const input: string[] = []
  const output = ['A', 'B']
  const expected_patch: Operation[] = [
    {op: 'add', path: '/-', value: 'A'},
    {op: 'add', path: '/-', value: 'B'},
  ]
  checkRoundtrip(t, input, output, expected_patch)
})

test('issues/9', t => {
  const input = [{A: 1, B: 2}, {C: 3}]
  const output = [{A: 1, B: 20}, {C: 3}]
  const expected_patch: Operation[] = [
    {op: 'replace', path: '/0/B', value: 20},
  ]
  checkRoundtrip(t, input, output, expected_patch)
})

test('issues/12', t => {
  const input = {name: 'ABC', repositories: ['a', 'e']}
  const output = {name: 'ABC', repositories: ['a', 'b', 'c', 'd', 'e']}
  const expected_patch: Operation[] = [
    {op: 'add', path: '/repositories/1', value: 'b'},
    {op: 'add', path: '/repositories/2', value: 'c'},
    {op: 'add', path: '/repositories/3', value: 'd'},
  ]
  checkRoundtrip(t, input, output, expected_patch)
})

test('issues/15', t => {
  const customDiff: VoidableDiff = (input: any, output: any, ptr: Pointer) => {
    if (input instanceof Date && output instanceof Date && input.valueOf() != output.valueOf()) {
      return [{op: 'replace', path: ptr.toString(), value: output}]
    }
  }
  const input = {date: new Date(0)}
  const output = {date: new Date(1)}
  const expected_patch: Operation[] = [
    {op: 'replace', path: '/date', value: new Date(1)},
  ]
  checkRoundtrip(t, input, output, expected_patch, customDiff)
})

test('issues/15/array', t => {
  const customDiff: VoidableDiff = (input: any, output: any, ptr: Pointer) => {
    if (input instanceof Date && output instanceof Date && input.valueOf() != output.valueOf()) {
      return [{op: 'replace', path: ptr.toString(), value: output}]
    }
  }
  const input = [new Date(0)]
  const output = [new Date(1)]
  const expected_patch: Operation[] = [
    {op: 'replace', path: '/0', value: new Date(1)},
  ]
  checkRoundtrip(t, input, output, expected_patch, customDiff)
})

test('issues/15/no-custom-diff', t => {
  checkRoundtrip(t, {date: new Date(0)}, {date: new Date(1)}, [
    {op: 'replace', path: '/date', value: new Date(1)},
  ])
  checkRoundtrip(t, [new Date(0)], [new Date(1)], [
    {op: 'replace', path: '/0', value: new Date(1)},
  ])
  checkRoundtrip(t, {date: new Date(0)}, {date: new Date(0)}, [])
  checkRoundtrip(t, {date: new Date(NaN)}, {date: new Date(NaN)}, [])
  checkRoundtrip(t, {date: new Date(0)}, {date: {}}, [
    {op: 'replace', path: '/date', value: {}},
  ])
  checkRoundtrip(t, [new Date(0), new Date(1)], [new Date(1)], [
    {op: 'remove', path: '/0'},
  ])
})

test('Map values are compared by contents', t => {
  checkRoundtrip(t, {m: new Map([['a', {x: 1}]])}, {m: new Map([['a', {x: 1}]])}, [])
  checkRoundtrip(t, {m: new Map([['a', {x: 1}]])}, {m: new Map([['a', {x: 2}]])}, [
    {op: 'replace', path: '/m', value: new Map([['a', {x: 2}]])},
  ])
  checkRoundtrip(t, {m: new Map([['a', 1]])}, {m: new Map([['b', 1]])}, [
    {op: 'replace', path: '/m', value: new Map([['b', 1]])},
  ])
  checkRoundtrip(t, {m: new Map()}, {m: new Set()}, [
    {op: 'replace', path: '/m', value: new Set()},
  ])
})

test('Set values are compared by contents', t => {
  // (not checkRoundtrip, since t.deepEqual considers Set order)
  t.deepEqual(createPatch({s: new Set([1, 2])}, {s: new Set([2, 1])}), [])
  checkRoundtrip(t, {s: new Set([{x: 1}])}, {s: new Set([{x: 1}])}, [])
  checkRoundtrip(t, {s: new Set([1, 2])}, {s: new Set([1, 3])}, [
    {op: 'replace', path: '/s', value: new Set([1, 3])},
  ])
  // each element needs a distinct match
  checkRoundtrip(t, {s: new Set([{x: 1}, {x: 1}])}, {s: new Set([{x: 1}, {y: 1}])}, [
    {op: 'replace', path: '/s', value: new Set([{x: 1}, {y: 1}])},
  ])
  checkRoundtrip(t, {s: new Set()}, {s: {}}, [
    {op: 'replace', path: '/s', value: {}},
  ])
})

test('class instances are still diffed field by field', t => {
  class Point {
    constructor(public x: number, public y: number) {}
  }
  t.deepEqual(createPatch({p: new Point(1, 2)}, {p: new Point(1, 3)}), [
    {op: 'replace', path: '/p/y', value: 3},
  ])
})

test('other built-ins are atomic', t => {
  t.deepEqual(createPatch({r: /a/}, {r: /b/}), [
    {op: 'replace', path: '/r', value: /b/},
  ])
  const bytes = new Uint8Array([1, 2])
  t.deepEqual(createPatch({b: bytes}, {b: bytes}), [])
  t.deepEqual(createPatch({b: new Uint8Array([1, 2])}, {b: new Uint8Array([1, 3])}), [
    {op: 'replace', path: '/b', value: new Uint8Array([1, 3])},
  ])
})

test('test operation compares Dates by value', t => {
  const results = applyPatch({date: new Date(0)}, [
    {op: 'test', path: '/date', value: new Date(0)},
    {op: 'test', path: '/date', value: new Date(1)},
  ])
  t.is(results[0], null)
  t.truthy(results[1], 'test against a different Date should fail')
  t.is(results[1]?.message, 'Test failed: 1970-01-01T00:00:00.000Z != 1970-01-01T00:00:00.001Z',
       'error message should show the Dates down to the millisecond')
})

test('issues/29', t => {
  /**
  Custom diff function that short-circuits recursion when the last token
  in the current pointer is the key "stop_recursing", such that that key's
  values are compared as primitives rather than objects/arrays.
  */
  const customDiff: VoidableDiff = (input: any, output: any, ptr: Pointer) => {
    if (ptr.tokens[ptr.tokens.length - 1] === 'stop_recursing') {
      // do not compare arrays, replace instead
      return [{op: 'replace', path: ptr.toString(), value: output}]
    }
  }

  const input = {
    normal: ['a', 'b'],
    stop_recursing: ['a', 'b'],
  }
  const output = {
    normal: ['a'],
    stop_recursing: ['a'],
  }
  const expected_patch: Operation[] = [
    {op: 'remove', path: '/normal/1'},
    {op: 'replace', path: '/stop_recursing', value: ['a']},
  ]
  const actual_patch = createPatch(input, output, customDiff)
  checkRoundtrip(t, input, output, expected_patch, undefined, actual_patch)

  const nested_input = {root: input}
  const nested_output = {root: output}
  const nested_expected_patch: Operation[] = [
    {op: 'remove', path: '/root/normal/1'},
    {op: 'replace', path: '/root/stop_recursing', value: ['a']},
  ]
  const nested_actual_patch = createPatch(nested_input, nested_output, customDiff)
  checkRoundtrip(t, nested_input, nested_output, nested_expected_patch, undefined, nested_actual_patch)
})

test('issues/32', t => {
  const input = 'a'
  const output = 'b'
  const expected_patch: Operation[] = [
    {op: 'replace', path: '', value: 'b'},
  ]
  const actual_patch = createPatch(input, output)
  t.deepEqual(actual_patch, expected_patch, 'should produce patch equal to expectation')
  const actual_output = clone(input)
  const results = applyPatch(input, actual_patch)
  t.deepEqual(actual_output, 'a', 'should not change input')
  t.deepEqual(results.map(resultName), ['MissingError'], 'should result in MissingError')
})

test('issues/33', t => {
  const object = {root: {0: 4}}
  const array = {root: [4]}
  checkRoundtrip(t, object, array, [
    {op: 'replace', path: '/root', value: [4]},
  ])
  checkRoundtrip(t, array, object, [
    {op: 'replace', path: '/root', value: {0: 4}},
  ])
})

test('issues/34', t => {
  const input = [3, 4]
  const output = [3, 4]
  delete output[0]
  const expected_patch: Operation[] = [
    {op: 'replace', path: '/0', value: undefined},
  ]
  checkRoundtrip(t, input, output, expected_patch)
})

test('issues/35', t => {
  const input = {name: 'bob', image: undefined, cat: null}
  const output = {name: 'bob', image: 'foo.jpg', cat: 'nikko'}
  const expected_patch: Operation[] = [
    {op: 'add', path: '/image', value: 'foo.jpg'},
    {op: 'replace', path: '/cat', value: 'nikko'},
  ]
  checkRoundtrip(t, input, output, expected_patch)
})

test('issues/36', t => {
  const input = [undefined, 'B'] // same as: const input = ['A', 'B']; delete input[0]
  const output = ['A', 'B']
  const expected_patch: Operation[] = [
    // could also be {op: 'add', ...} -- the spec isn't clear on what constitutes existence for arrays
    {op: 'replace', path: '/0', value: 'A'},
  ]
  checkRoundtrip(t, input, output, expected_patch)
})

test('issues/37', t => {
  const value = {id: 'chbrown'}
  const patch_results = applyPatch(value, [
    {op: 'copy', from: '/id', path: '/name'},
  ])
  const expected_value = {id: 'chbrown', name: 'chbrown'}
  t.deepEqual(value, expected_value, 'should apply patch to arrive at output')
  t.true(patch_results.every(result => result == null), 'should apply patch successfully')
})

test('issues/38', t => {
  const value = {
    current: {timestamp: 23},
    history: [],
  }
  const patch_results = applyPatch(value, [
    {op: 'copy',    from: '/current', path: '/history/-'},
    {op: 'replace', path: '/current/timestamp', value: 24},
    {op: 'copy',    from: '/current', path: '/history/-'},
  ])
  const expected_value = {
    current: {timestamp: 24},
    history: [
      {timestamp: 23},
      {timestamp: 24},
    ],
  }
  t.deepEqual(value, expected_value, 'should apply patch to arrive at output')
  t.true(patch_results.every(result => result == null), 'should apply patch successfully')
})

test('issues/44', t => {
  const value = {}
  const author = {firstName: 'Chris'}
  const patch_results = applyPatch(value, [
    {op: 'add', path: '/author', value: author},
    {op: 'add', path: '/author/lastName', value: 'Brown'},
  ])
  const expected_value = {
    author: {firstName: 'Chris', lastName: 'Brown'},
  }
  t.deepEqual(value, expected_value, 'should apply patch to arrive at output')
  t.true(patch_results.every(result => result == null), 'should apply patch successfully')
  t.deepEqual(author, {firstName: 'Chris'}, 'patch reference should not be changed')
})

test('issues/72', t => {
  // adapted from PR #88: large arrays used to overflow the stack (or run out of
  // memory), since diffArrays recursed through the whole cost matrix
  const input: any[] = []
  for (let i = 0; i < 2000; i++) {
    input.push([i, i * 2])
  }
  checkRoundtrip(t, input, clone(input), [])
  const output = clone(input)
  output.splice(100, 1, [100, 101, 102])
  output.splice(200, 0, 'insert to the middle')
  output.push('push to the end')
  const expected_patch: Operation[] = [
    {op: 'replace', path: '/100/1', value: 101},
    {op: 'add', path: '/100/-', value: 102},
    {op: 'add', path: '/200', value: 'insert to the middle'},
    {op: 'add', path: '/-', value: 'push to the end'},
  ]
  checkRoundtrip(t, input, output, expected_patch)
})

test('issues/76', t => {
  t.true(({} as any).polluted === undefined, 'Object prototype should not be polluted')
  const value = {}
  applyPatch(value, [
    {op: 'add', path: '/__proto__/polluted', value: 'Hello!'}
  ])
  t.true(({} as any).polluted === undefined, 'Object prototype should still not be polluted')
})

test('issues/78', t => {
  const user: any = {firstName: 'Chris'}
  const patch_results = applyPatch(user, [
    {op: 'add', path: '/createdAt', value: new Date('2010-08-10T22:10:48Z')},
  ])
  t.true(patch_results.every(result => result == null), 'should apply patch successfully')
  t.deepEqual(user['createdAt'].getTime(), 1281478248000, 'should add Date recoverably')
})

test('issues/97', t => {
  const commits: any[] = []
  const user = {firstName: 'Chris', commits: ['80f1243']}
  const patch_results = applyPatch(user, [
    {op: 'replace', path: '/commits', value: commits},
    {op: 'add', path: '/commits/-', value: '5d565c8'},
  ])
  t.true(patch_results.every(result => result == null), 'should apply patch successfully')
  t.deepEqual(user, {firstName: 'Chris', commits: ['5d565c8']}, 'should alter user correctly')
  t.is(commits.length, 0, 'original array should not be modified')
})

test('minimal array diff', t => {
  // diffArrays is documented to compute the shortest sequence of operations,
  // but a colliding memoization key made it return a sub-optimal patch here:
  // removing the leading 'A' and appending 'C' is two operations, not three.
  const input = ['A', 'B', 'A']
  const output = ['B', 'A', 'C']
  const expected_patch: Operation[] = [
    {op: 'remove', path: '/0'},
    {op: 'add', path: '/-', value: 'C'},
  ]
  checkRoundtrip(t, input, output, expected_patch)
})

test('clone prototype pollution', t => {
  // a JSON-parsed own '__proto__' key must not replace the clone's prototype
  const source = JSON.parse('{"__proto__":{"polluted":"yes"},"name":"Chris"}')
  const result: any = clone(source)
  t.is(Object.getPrototypeOf(result), Object.prototype, 'clone prototype should not be replaced')
  t.is(result.polluted, undefined, 'clone should not inherit attacker-controlled properties')
  t.is(result.name, 'Chris', 'other keys should still be cloned')
  t.is(({} as any).polluted, undefined, 'Object prototype should not be polluted')
})

test('applyPatch prototype pollution via terminal unsafe token', t => {
  // a path ending in '__proto__' must not replace the target's prototype
  for (const op of ['add', 'replace'] as const) {
    const value: any = {}
    const results = applyPatch(value, [{op, path: '/__proto__', value: {polluted: 'yes'}}])
    t.is(results[0] && results[0].name, 'MissingError', `${op} to /__proto__ should fail`)
    t.is(Object.getPrototypeOf(value), Object.prototype, `${op} should not replace prototype`)
    t.is(value.polluted, undefined, `${op} should not inherit attacker-controlled properties`)
  }
  const value: any = {a: {polluted: 'yes'}}
  for (const op of ['copy', 'move'] as const) {
    const results = applyPatch(value, [{op, from: '/a', path: '/__proto__'}])
    t.is(results[0] && results[0].name, 'MissingError', `${op} to /__proto__ should fail`)
    t.is(Object.getPrototypeOf(value), Object.prototype, `${op} should not replace prototype`)
  }
  t.deepEqual(value, {a: {polluted: 'yes'}}, 'failed operations should not modify the document')
})

test('applyPatch rejects __proto__ anywhere in the path', t => {
  for (const path of ['/__proto__/polluted', '/a/__proto__', '/a/__proto__/polluted']) {
    const value: any = {a: {}}
    const results = applyPatch(value, [{op: 'add', path, value: 'yes'}])
    t.is(results[0] && results[0].name, 'MissingError', `add to ${path} should fail`)
    t.deepEqual(value, {a: {}}, `add to ${path} should not modify the document`)
  }
  t.is(({} as any).polluted, undefined, 'Object prototype should not be polluted')
})

test('applyPatch does not traverse inherited members (#111)', t => {
  const paths = [
    '/toString/polluted',
    '/hasOwnProperty/polluted',
    '/constructor/prototype/polluted',
    '/a/push/polluted',
    '/a/length',
    '/s/length',
    '/s/0',
  ]
  for (const path of paths) {
    const value: any = {a: [], s: 'abc'}
    const results = applyPatch(value, [{op: 'add', path, value: 'yes'}])
    t.is(results[0] && results[0].name, 'MissingError', `add to ${path} should fail`)
    t.deepEqual(value, {a: [], s: 'abc'}, `add to ${path} should not modify the document`)
  }
  t.is(({} as any).toString.polluted, undefined, 'Object.prototype.toString should not be polluted')
  t.is(({} as any).hasOwnProperty.polluted, undefined, 'Object.prototype.hasOwnProperty should not be polluted')
  t.is(({} as any).polluted, undefined, 'Object.prototype should not be polluted')
  t.is(([] as any).push.polluted, undefined, 'Array.prototype.push should not be polluted')
  // inherited members don't exist as far as 'from', 'remove', and 'test' are concerned
  const value: any = {}
  const results = applyPatch(value, [
    {op: 'copy', from: '/constructor', path: '/ctor'},
    {op: 'move', from: '/toString', path: '/str'},
    {op: 'remove', path: '/hasOwnProperty'},
    {op: 'replace', path: '/valueOf', value: 1},
    {op: 'test', path: '/toString', value: {}},
  ])
  t.deepEqual(results.map(result => result && result.name),
    ['MissingError', 'MissingError', 'MissingError', 'MissingError', 'TestError'])
  t.deepEqual(value, {}, 'failed operations should not modify the document')
})

test('applyPatch handles own "constructor" and "prototype" keys as plain data', t => {
  const value: any = JSON.parse('{"constructor":{"prototype":{"name":"A"}}}')
  const results = applyPatch(value, [
    {op: 'replace', path: '/constructor/prototype/name', value: 'B'},
    {op: 'add', path: '/prototype', value: 'C'},
  ])
  t.deepEqual(results, [null, null])
  t.deepEqual(value, {constructor: {prototype: {name: 'B'}}, prototype: 'C'})
  t.is(Object.getPrototypeOf(value), Object.prototype, 'prototype should not be replaced')
  t.is(({} as any).name, undefined, 'Object prototype should not be polluted')
})

test('createPatch/applyPatch roundtrip with __proto__ key', t => {
  // diffing untrusted JSON must not yield a patch that swaps the target's prototype
  const output = JSON.parse('{"__proto__":{"polluted":"yes"}}')
  const value: any = {}
  applyPatch(value, createPatch({}, output))
  t.is(Object.getPrototypeOf(value), Object.prototype, 'prototype should not be replaced')
  t.is(value.polluted, undefined, 'should not inherit attacker-controlled properties')
})

test('failing test operation on values that String() cannot convert', t => {
  const input: any = JSON.parse('{"a":{"toString":1},"b":[{"toString":1}]}')
  input.c = Object.create(null)
  const results = applyPatch(input, [
    {op: 'test', path: '/a', value: 1},
    {op: 'test', path: '/b', value: 1},
    {op: 'test', path: '/c', value: 1},
  ])
  t.deepEqual(results.map(result => result && result.name), ['TestError', 'TestError', 'TestError'])
  t.is(results[0]?.message, 'Test failed: [object Object] != 1')
})

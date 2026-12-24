import {Pointer} from './pointer'
export {Pointer}

import {apply, Options} from './patch'
import {Operation, TestOperation, isDestructive, Diff, VoidableDiff, diffAny, isEqual} from './diff'
import {clone} from './util'

export {Operation, TestOperation, Options}
export type Patch = Operation[]

/**
Apply a 'application/json-patch+json'-type patch to an object.

`patch` *must* be an array of operations.

> Operation objects MUST have exactly one "op" member, whose value
> indicates the operation to perform.  Its value MUST be one of "add",
> "remove", "replace", "move", "copy", or "test"; other values are
> errors.

This method mutates the target object in-place.

@param object The object to apply the patch to
@param patch Array of operations to apply
@param options Optional customization of patch application behavior
@returns list of results, one for each operation: `null` indicated success,
         otherwise, the result will be an instance of one of the Error classes:
         MissingError, InvalidOperationError, or TestError.
*/
export function applyPatch(object: any, patch: Operation[], options?: Options) {
  return patch.map(operation => apply(object, operation, options))
}

function wrapVoidableDiff(diff: VoidableDiff): Diff {
  function wrappedDiff(input: any, output: any, ptr: Pointer): Operation[] {
    const custom_patch = diff(input, output, ptr)
    // ensure an array is always returned
    return Array.isArray(custom_patch) ? custom_patch : diffAny(input, output, ptr, wrappedDiff)
  }
  return wrappedDiff
}

/**
Produce a 'application/json-patch+json'-type patch to get from one object to
another.

This does not alter `input` or `output` unless they have a property getter with
side-effects (which is not a good idea anyway).

`diff` is called on the root `(input, output)` pair and on each pair of
values compared recursively (under shared object keys or in arrays, primitives
included), producing nested patches. Return `undefined` to fall back to
default behaviour.

Returns list of operations to perform on `input` to produce `output`.
*/
export function createPatch(input: any, output: any, diff?: VoidableDiff): Operation[] {
  const ptr = new Pointer()
  // a new Pointer gets a default path of [''] if not specified
  return (diff ? wrapVoidableDiff(diff) : diffAny)(input, output, ptr)
}

/**
Create a test operation based on `input`'s current evaluation of the JSON
Pointer `path`; if such a pointer cannot be resolved, returns undefined.
*/
function createTest(input: any, path: string): TestOperation | undefined {
  const endpoint = Pointer.fromJSON(path).evaluate(input)
  if (endpoint.value !== undefined) {
    // copy the value, so that later changes to `input` don't change the test;
    // but keep the original if it can't be copied faithfully (e.g., a RegExp)
    const value = clone(endpoint.value)
    return {op: 'test', path, value: isEqual(endpoint.value, value) ? value : endpoint.value}
  }
}

/**
Produce an 'application/json-patch+json'-type list of tests, to verify that
existing values in an object are identical to the those captured at some
checkpoint (whenever this function is called).

This does not alter `input` or `output` unless they have a property getter with
side-effects (which is not a good idea anyway).

Returns list of test operations.
*/
export function createTests(input: any, patch: Operation[]): TestOperation[] {
  const tests = new Array<TestOperation>()
  patch.filter(isDestructive).forEach(operation => {
    const pathTest = createTest(input, operation.path)
    if (pathTest) tests.push(pathTest)
    if ('from' in operation) {
      const fromTest = createTest(input, operation.from)
      if (fromTest) tests.push(fromTest)
    }
  })
  return tests
}

import {Pointer, PointerEvaluation} from './pointer'
import {isPlainObject, clone, hasOwnProperty} from './util'
import {AddOperation,
        RemoveOperation,
        ReplaceOperation,
        MoveOperation,
        CopyOperation,
        TestOperation,
        Operation,
        isEqual} from './diff'

export interface Options {
  /**
  When true, "add" operations with path ending in "/-" will implicitly
  create an empty array where possible.

  For example, with this option enabled, for the object `{live: true}`,
  the operation `add "/tag/-" 123` will result in `{live: true, tag: [123]}`.
  Subsequent operations behave normally: another `add "/tag/-" 456` will result
  in `{live: true, tag: [123, 456]}`.

  If the indicated array property already exists but is not an array, this will
  produce an error.

  Only the leaf array will be inferred; missing parent objects will still
  produce errors.
  */
  implicitArrayCreation?: boolean
}

export class MissingError extends Error {
  constructor(public path: string) {
    super(`Value required at path: ${path}`)
    this.name = 'MissingError'
  }
}

// Date's default string drops milliseconds (and toISOString throws on invalid Dates)
function formatTestValue(value: any): string {
  return value instanceof Date && !isNaN(value.getTime()) ? value.toISOString() : String(value)
}

export class TestError extends Error {
  constructor(public actual: any, public expected: any) {
    super(`Test failed: ${formatTestValue(actual)} != ${formatTestValue(expected)}`)
    this.name = 'TestError'
  }
}

/**
Whether `endpoint` is a location that a value can be added at: it must have a parent,
and, if that parent is an Array, the key must be "-" or an index <= the Array's length
(`key == length` is the valid append case).

Pointer#evaluate has already checked that Array keys are syntactically valid.
*/
function isAddable(endpoint: PointerEvaluation): boolean {
  if (endpoint.parent === undefined || endpoint.parent === null) {
    return false
  }
  if (Array.isArray(endpoint.parent)) {
    return endpoint.key === '-' || Number(endpoint.key) <= endpoint.parent.length
  }
  return true
}

/**
Whether `endpoint` refers to an existing location in the document.
For an Array, any index in `[0, length)` exists even when its value is `undefined`
(including sparse holes). For an Object, `undefined` values are treated as absent,
matching JSON semantics. For the root pointer (`parent === null`), the document
exists unless `undefined`.
*/
function exists(endpoint: PointerEvaluation): boolean {
  if (endpoint.parent === undefined) {
    return false
  }
  if (Array.isArray(endpoint.parent)) {
    return endpoint.key !== '-' && Number(endpoint.key) < endpoint.parent.length
  }
  return endpoint.value !== undefined
}

function _add(object: any, key: string, value: any): void {
  if (Array.isArray(object)) {
    // `key` must be an index
    if (key == '-') {
      object.push(value)
    }
    else {
      const index = parseInt(key, 10)
      object.splice(index, 0, value)
    }
  }
  else {
    object[key] = value
  }
}

function _remove(object: any, key: string): void {
  if (Array.isArray(object)) {
    // '-' syntax doesn't make sense when removing
    const index = parseInt(key, 10)
    object.splice(index, 1)
  }
  else {
    // not sure what the proper behavior is when path = ''
    delete object[key]
  }
}

/**
>  o  If the target location specifies an array index, a new value is
>     inserted into the array at the specified index.
>  o  If the target location specifies an object member that does not
>     already exist, a new member is added to the object.
>  o  If the target location specifies an object member that does exist,
>     that member's value is replaced.
*/
export function add(object: any, operation: AddOperation, options?: Options): MissingError | InvalidOperationError | null {
  // RFC 6902 §4: every operation object MUST contain a "path" member.
  // Pointer.fromJSON enforces the string/syntax contract itself (and throws on violation);
  // this only guards the missing/null case.
  if (operation.path == null) {
    return new InvalidOperationError(operation)
  }
  // Verify RFC 6902 compliance; `undefined` is a legitimate value here,
  // so check own-property membership, not `operation.value === undefined`
  // (and not `in`, which would also see a polluted Object.prototype).
  if (!hasOwnProperty.call(operation, 'value')) {
    return new InvalidOperationError(operation)
  }

  const pointer = Pointer.fromJSON(operation.path)
  // Handle implicit array creation for terminal "/-" paths
  if (options?.implicitArrayCreation && pointer.tokens[pointer.tokens.length - 1] === '-') {
    // Try to evaluate the parent (the array itself)
    const parentEndpoint = pointer.parent().evaluate(object)
    // If the array property doesn't exist but its parent does,
    // and this parent is a plain object (not an array),
    // create an (empty) array that we will add to below.
    if (parentEndpoint.value === undefined && isPlainObject(parentEndpoint.parent)) {
      parentEndpoint.parent[parentEndpoint.key] = []
    }
  }

  const endpoint = pointer.evaluate(object)
  // it's not exactly a "MissingError" in the same way that `remove` is -- more like a MissingParent, or something
  if (!isAddable(endpoint)) {
    return new MissingError(operation.path)
  }

  // When using implicitArrayCreation, validate that "/-" targets are actually arrays
  if (options?.implicitArrayCreation && endpoint.key === '-' && !Array.isArray(endpoint.parent)) {
    return new MissingError(operation.path)
  }

  _add(endpoint.parent, endpoint.key, clone(operation.value))
  return null
}

/**
> The "remove" operation removes the value at the target location.
> The target location MUST exist for the operation to be successful.
*/
export function remove(object: any, operation: RemoveOperation, options?: Options): MissingError | InvalidOperationError | null {
  // RFC 6902 §4: every operation object MUST contain a "path" member.
  if (operation.path == null) {
    return new InvalidOperationError(operation)
  }
  // endpoint has parent, key, and value properties
  const endpoint = Pointer.fromJSON(operation.path).evaluate(object)
  // the root pointer "" has no parent to remove from (mirrors `replace`)
  if (endpoint.parent === null || !exists(endpoint)) {
    return new MissingError(operation.path)
  }
  _remove(endpoint.parent, endpoint.key)
  return null
}

/**
> The "replace" operation replaces the value at the target location
> with a new value.  The operation object MUST contain a "value" member
> whose content specifies the replacement value.
> The target location MUST exist for the operation to be successful.

> This operation is functionally identical to a "remove" operation for
> a value, followed immediately by an "add" operation at the same
> location with the replacement value.

Even more simply, it's like the add operation with an existence check.
*/
export function replace(object: any, operation: ReplaceOperation, options?: Options): MissingError | InvalidOperationError | null {
  // RFC 6902 §4: every operation object MUST contain a "path" member.
  if (operation.path == null) {
    return new InvalidOperationError(operation)
  }
  // Verify RFC 6902 compliance; `undefined` is a legitimate value here.
  // See comment in `add` above.
  if (!hasOwnProperty.call(operation, 'value')) {
    return new InvalidOperationError(operation)
  }

  const endpoint = Pointer.fromJSON(operation.path).evaluate(object)
  if (endpoint.parent === null || !exists(endpoint)) {
    return new MissingError(operation.path)
  }
  endpoint.parent[endpoint.key] = clone(operation.value)
  return null
}

/**
> The "move" operation removes the value at a specified location and
> adds it to the target location.
> The operation object MUST contain a "from" member, which is a string
> containing a JSON Pointer value that references the location in the
> target document to move the value from.
> This operation is functionally identical to a "remove" operation on
> the "from" location, followed immediately by an "add" operation at
> the target location with the value that was just removed.

> The "from" location MUST NOT be a proper prefix of the "path"
> location; i.e., a location cannot be moved into one of its children.
*/
export function move(object: any, operation: MoveOperation, options?: Options): MissingError | InvalidOperationError | null {
  // RFC 6902 §4.4: the operation object MUST contain "path" and "from" members.
  if (operation.path == null || operation.from == null) {
    return new InvalidOperationError(operation)
  }
  const from_pointer = Pointer.fromJSON(operation.from)
  const from_endpoint = from_pointer.evaluate(object)
  if (!exists(from_endpoint)) {
    return new MissingError(operation.from)
  }
  const pointer = Pointer.fromJSON(operation.path)
  // a location cannot be moved into one of its own children; doing so would
  // detach the destination along with the value and silently lose data
  if (from_pointer.tokens.length < pointer.tokens.length &&
      from_pointer.tokens.every((token, index) => token === pointer.tokens[index])) {
    return new MissingError(operation.path)
  }
  // the root has no parent to remove it from
  if (from_endpoint.parent === null) {
    return new MissingError(operation.path)
  }
  // RFC 6902 §4.4: a remove at "from" followed by an add at "path", so "path"
  // is evaluated after the removal, which can shift array indices along it
  _remove(from_endpoint.parent, from_endpoint.key)
  const endpoint = pointer.evaluate(object)
  if (!isAddable(endpoint)) {
    _add(from_endpoint.parent, from_endpoint.key, from_endpoint.value)
    return new MissingError(operation.path)
  }
  _add(endpoint.parent, endpoint.key, from_endpoint.value)
  return null
}

/**
> The "copy" operation copies the value at a specified location to the
> target location.
> The operation object MUST contain a "from" member, which is a string
> containing a JSON Pointer value that references the location in the
> target document to copy the value from.
> The "from" location MUST exist for the operation to be successful.

> This operation is functionally identical to an "add" operation at the
> target location using the value specified in the "from" member.

Alternatively, it's like 'move' without the 'remove'.
*/
export function copy(object: any, operation: CopyOperation, options?: Options): MissingError | InvalidOperationError | null {
  // RFC 6902 §4.5: the operation object MUST contain "path" and "from" members.
  // Pointer.fromJSON enforces the string/syntax contract itself (and throws
  // on violation); this only guards the missing/null case.
  if (operation.path == null || operation.from == null) {
    return new InvalidOperationError(operation)
  }
  const from_endpoint = Pointer.fromJSON(operation.from).evaluate(object)
  if (!exists(from_endpoint)) {
    return new MissingError(operation.from)
  }
  const endpoint = Pointer.fromJSON(operation.path).evaluate(object)
  if (!isAddable(endpoint)) {
    return new MissingError(operation.path)
  }
  _add(endpoint.parent, endpoint.key, clone(from_endpoint.value))
  return null
}

/**
> The "test" operation tests that a value at the target location is
> equal to a specified value.
> The operation object MUST contain a "value" member that conveys the
> value to be compared to the target location's value.
> The target location MUST be equal to the "value" value for the
> operation to be considered successful.
*/
export function test(object: any, operation: TestOperation, options?: Options): TestError | InvalidOperationError | null {
  // RFC 6902 §4: every operation object MUST contain a "path" member.
  if (operation.path == null) {
    return new InvalidOperationError(operation)
  }
  const endpoint = Pointer.fromJSON(operation.path).evaluate(object)
  if (!isEqual(endpoint.value, operation.value)) {
    return new TestError(endpoint.value, operation.value)
  }
  return null
}

export class InvalidOperationError extends Error {
  constructor(public operation: Operation) {
    super(`Invalid operation: ${operation.op}`)
    this.name = 'InvalidOperationError'
  }
}

/**
Switch on `operation.op`, applying the corresponding patch function for each
case to `object`.
*/
export function apply(object: any, operation: Operation, options?: Options): MissingError | InvalidOperationError | TestError | null {
  // not sure why TypeScript can't infer typesafety of:
  //   {add, remove, replace, move, copy, test}[operation.op](object, operation)
  // (seems like a bug)
  switch (operation.op) {
    case 'add':     return add(object, operation, options)
    case 'remove':  return remove(object, operation, options)
    case 'replace': return replace(object, operation, options)
    case 'move':    return move(object, operation, options)
    case 'copy':    return copy(object, operation, options)
    case 'test':    return test(object, operation, options)
  }
  return new InvalidOperationError(operation)
}

(function (global, factory) {
    typeof exports === 'object' && typeof module !== 'undefined' ? factory(exports) :
    typeof define === 'function' && define.amd ? define(['exports'], factory) :
    (global = typeof globalThis !== 'undefined' ? globalThis : global || self, factory(global.rfc6902 = {}));
})(this, (function (exports) { 'use strict';

    const hasOwnProperty = Object.prototype.hasOwnProperty;
    /**
    Check whether `value` is an object whose contents are its own properties,
    so that it can be compared field by field.

    This is true for object literals, `JSON.parse` output, `Object.create(null)`,
    and instances of ordinary classes, but false for arrays and for built-ins whose
    state lives in internal slots (`Date`, `Map`, `Set`, `RegExp`, typed arrays,
    boxed primitives, etc.). Unlike `instanceof` or prototype checks, it works for
    objects from other realms (iframes, `vm` contexts).
    */
    function isPlainObject(value) {
        return Object.prototype.toString.call(value) === '[object Object]';
    }
    function isNonPrimitive(value) {
        // loose-equality checking for null is faster than strict checking for each of null/undefined/true/false
        // checking null first, then calling typeof, is faster than vice-versa
        return value != null && typeof value == 'object';
    }
    /**
    Recursively copy a value.

    @param source - should be a JavaScript primitive, Array, Date, Map, Set, or (plain old) Object.
    @returns copy of source where every Array and Object have been recursively
             reconstructed from their constituent elements
    */
    function clone(source) {
        if (!isNonPrimitive(source)) {
            // short-circuiting is faster than a single return
            return source;
        }
        // x.constructor == Array is the fastest way to check if x is an Array
        if (source.constructor == Array) {
            // construction via imperative for-loop is faster than source.map(arrayVsObject)
            const length = source.length;
            // setting the Array length during construction is faster than just `[]` or `new Array()`
            const arrayTarget = new Array(length);
            for (let i = 0; i < length; i++) {
                arrayTarget[i] = clone(source[i]);
            }
            return arrayTarget;
        }
        // Date
        if (source.constructor == Date) {
            const dateTarget = new Date(+source);
            return dateTarget;
        }
        // Map (keys are not cloned, since they're compared by identity)
        if (source.constructor == Map) {
            const mapTarget = new Map();
            for (const [key, value] of source) {
                mapTarget.set(key, clone(value));
            }
            return mapTarget;
        }
        // Set
        if (source.constructor == Set) {
            const setTarget = new Set();
            for (const value of source) {
                setTarget.add(clone(value));
            }
            return setTarget;
        }
        // Object
        const objectTarget = {};
        // declaring the variable (with const) inside the loop is faster
        for (const key in source) {
            // hasOwnProperty costs a bit of performance, but it's semantically necessary
            // using a global helper is MUCH faster than calling source.hasOwnProperty(key)
            // assigning to '__proto__' would replace objectTarget's prototype (prototype pollution)
            if (hasOwnProperty.call(source, key) && key != '__proto__') {
                objectTarget[key] = clone(source[key]);
            }
        }
        return objectTarget;
    }

    /**
    Unescape token part of a JSON Pointer string

    `token` should *not* contain any '/' characters.

    > Evaluation of each reference token begins by decoding any escaped
    > character sequence.  This is performed by first transforming any
    > occurrence of the sequence '~1' to '/', and then transforming any
    > occurrence of the sequence '~0' to '~'.  By performing the
    > substitutions in this order, an implementation avoids the error of
    > turning '~01' first into '~1' and then into '/', which would be
    > incorrect (the string '~01' correctly becomes '~1' after
    > transformation).

    Here's my take:

    ~1 is unescaped with higher priority than ~0 because it is a lower-order escape character.
    I say "lower order" because '/' needs escaping due to the JSON Pointer serialization technique.
    Whereas, '~' is escaped because escaping '/' uses the '~' character.
    */
    function unescapeToken(token) {
        return token.replace(/~1/g, '/').replace(/~0/g, '~');
    }
    /** Escape token part of a JSON Pointer string

    > '~' needs to be encoded as '~0' and '/'
    > needs to be encoded as '~1' when these characters appear in a
    > reference token.

    This is the exact inverse of `unescapeToken()`, so the reverse replacements must take place in reverse order.
    */
    function escapeToken(token) {
        return token.replace(/~/g, '~0').replace(/\//g, '~1');
    }
    /**
    JSON Pointer representation
    */
    class Pointer {
        constructor(tokens = ['']) {
            this.tokens = tokens;
        }
        /**
        `path` *must* be a properly escaped string.
        */
        static fromJSON(path) {
            const tokens = path.split('/').map(unescapeToken);
            if (tokens[0] !== '')
                throw new Error(`Invalid JSON Pointer: ${path}`);
            return new Pointer(tokens);
        }
        toString() {
            return this.tokens.map(escapeToken).join('/');
        }
        /**
        Returns an object with 'parent', 'key', and 'value' properties.
        In the special case that this Pointer's path == "",
        this object will be {parent: null, key: '', value: object}.
        Otherwise, parent and key will have the property such that parent[key] == value.
      
        Only the document's own members are resolved: value is undefined for inherited
        properties (e.g., "toString") and for in-range-but-absent array indices
        (e.g., "-" or an index >= length).
      
        If any token cannot address a member of its parent, the path is unresolvable and
        this returns {parent: undefined, key, value: undefined}. That happens when:
        - the parent is not an Object or Array (e.g., missing, a string, or a function)
        - the parent is an Array and the token is neither "-" nor an RFC 6901 array index
        - the parent is an Object and the token is "__proto__", since assigning to it
          would replace the parent's prototype
        */
        evaluate(object) {
            let parent = null;
            let key = '';
            let value = object;
            for (let i = 1, l = this.tokens.length; i < l; i++) {
                parent = value;
                key = this.tokens[i];
                if (parent == null || typeof parent != 'object') {
                    return { parent: undefined, key, value: undefined };
                }
                if (Array.isArray(parent)) {
                    if (key == '-') {
                        value = undefined;
                        continue;
                    }
                    // RFC 6901 §4: only digits, without leading 0's, sign, decimal point, or exponent
                    if (!/^(0|[1-9][0-9]*)$/.test(key)) {
                        return { parent: undefined, key, value: undefined };
                    }
                    value = Number(key) < parent.length ? parent[Number(key)] : undefined;
                }
                else {
                    if (key == '__proto__') {
                        return { parent: undefined, key, value: undefined };
                    }
                    // never resolve inherited members, which could be shared globals (prototype pollution)
                    value = hasOwnProperty.call(parent, key) ? parent[key] : undefined;
                }
            }
            return { parent, key, value };
        }
        get(object) {
            return this.evaluate(object).value;
        }
        set(object, value) {
            const endpoint = this.evaluate(object);
            if (endpoint.parent) {
                endpoint.parent[endpoint.key] = value;
            }
        }
        push(token) {
            // mutable
            this.tokens.push(token);
        }
        /**
        `token` should be a String. It'll be coerced to one anyway.
      
        immutable (shallowly)
        */
        add(token) {
            const tokens = this.tokens.concat(String(token));
            return new Pointer(tokens);
        }
        /**
        Create a new Pointer representing the parent of this one.
      
        The parent of the empty pointer is the empty pointer.
      
        immutable (shallowly)
        */
        parent() {
            const tokens = this.tokens.length > 1 ? this.tokens.slice(0, -1) : [''];
            return new Pointer(tokens);
        }
    }

    function isDestructive({ op }) {
        return op === 'remove' || op === 'replace' || op === 'copy' || op === 'move';
    }
    /**
    List the keys in `minuend` that are not in `subtrahend`.

    A key is only considered if it is both 1) an own-property (o.hasOwnProperty(k))
    of the object, and 2) has a value that is not undefined. This is to match JSON
    semantics, where JSON object serialization drops keys with undefined values.

    @param minuend Object of interest
    @param subtrahend Object of comparison
    @returns Array of keys that are in `minuend` but not in `subtrahend`.
    */
    function subtract(minuend, subtrahend) {
        const keys = [];
        for (const key in minuend) {
            if (hasOwnProperty.call(minuend, key) &&
                minuend[key] !== undefined &&
                !(hasOwnProperty.call(subtrahend, key) && subtrahend[key] !== undefined)) {
                keys.push(key);
            }
        }
        return keys;
    }
    /**
    List the keys that shared by all `a` and `b`.

    The semantics of what constitutes a "key" is described in {@link subtract}.

    @param a First object to compare
    @param b Second object to compare
    @returns Array of keys that are in ("own-properties" of) `a` and `b`.
    */
    function intersection2(a, b) {
        const keys = [];
        for (const key in a) {
            if (hasOwnProperty.call(a, key) &&
                a[key] !== undefined &&
                hasOwnProperty.call(b, key) &&
                b[key] !== undefined) {
                keys.push(key);
            }
        }
        return keys;
    }
    function isArrayAdd(array_operation) {
        return array_operation.op === 'add';
    }
    function isArrayRemove(array_operation) {
        return array_operation.op === 'remove';
    }
    /**
    Calculate the shortest sequence of operations to get from `input` to `output`,
    using a dynamic programming implementation of the Levenshtein distance algorithm.

    To get from the input ABC to the output AZ we could just delete all the input
    and say "insert A, insert Z" and be done with it. That's what we do if the
    input is empty. But we can be smarter.

              output
                   A   Z
                   -   -
              [0]  1   2
    input A |  1  [0]  1
          B |  2  [1]  1
          C |  3   2  [2]

    1) start at 0,0 (+0)
    2) keep A (+0)
    3) remove B (+1)
    4) replace C with Z (+1)

    If the `input` (source) is empty, they'll all be in the top row, resulting in an
    array of 'add' operations.
    If the `output` (target) is empty, everything will be in the left column,
    resulting in an array of 'remove' operations.

    The common prefix and suffix of `input` and `output` are skipped before filling
    in the cost matrix. Keeping equal elements is always optimal, so this doesn't
    change the cost, only (potentially) which of several equally cheap sequences of
    operations is returned; e.g., [A, A] -> [A] removes the second A, not the first.

    @returns A list of add/remove/replace operations.
    */
    function diffArrays(input, output, ptr, diff = diffAny) {
        // handle weird objects masquerading as Arrays that don't have proper length
        // properties by using 0 for everything but positive numbers
        const input_length = (isNaN(input.length) || input.length <= 0) ? 0 : input.length;
        const output_length = (isNaN(output.length) || output.length <= 0) ? 0 : output.length;
        // we only need to know whether two elements are equal, so for the default
        // diff, use the equivalent but much cheaper isEqual (a custom diff might
        // consider elements equal that isEqual wouldn't, so it has to be called)
        const equal = diff === diffAny ?
            (input_index, output_index) => isEqual(input[input_index], output[output_index]) :
            (input_index, output_index) => !diff(input[input_index], output[output_index], ptr.add(String(input_index))).length;
        // skip the common prefix and suffix
        let start = 0;
        while (start < input_length && start < output_length && equal(start, start)) {
            start++;
        }
        let input_end = input_length;
        let output_end = output_length;
        while (input_end > start && output_end > start && equal(input_end - 1, output_end - 1)) {
            input_end--;
            output_end--;
        }
        // the cost matrix (see layout above) only covers input.slice(start, input_end)
        // and output.slice(start, output_end)
        const rows = input_end - start;
        const columns = output_end - start;
        // position (i, j) in the cost matrix is stored at index i * width + j
        const width = columns + 1;
        // moves[i * width + j] is the last move on the cheapest path to (i, j),
        // i.e., the cheapest way to get from input.slice(start, start + i) to
        // output.slice(start, start + j)
        // (there may be other ways that are just as cheap)
        const moves = new Uint8Array((rows + 1) * width);
        // the total cost of that path (+1 for each add/remove/replace) for each
        // position in the current row; we only need the previous row to compute it
        let previous_costs = new Uint32Array(width);
        let current_costs = new Uint32Array(width);
        // topmost row: add everything
        for (let j = 1; j <= columns; j++) {
            previous_costs[j] = j;
            moves[j] = 2 /* Move.Add */;
        }
        for (let i = 1; i <= rows; i++) {
            // leftmost column: remove everything
            current_costs[0] = i;
            moves[i * width] = 1 /* Move.Remove */;
            for (let j = 1; j <= columns; j++) {
                if (equal(start + i - 1, start + j - 1)) {
                    // equal (no operations => no cost)
                    current_costs[j] = previous_costs[j - 1];
                    moves[i * width + j] = 0 /* Move.Keep */;
                }
                else {
                    // the meat of the algorithm: take the cheapest alternative, where ties
                    // go to (in order of preference) remove, add, replace
                    let cost = previous_costs[j] + 1;
                    let move = 1 /* Move.Remove */;
                    const add_cost = current_costs[j - 1] + 1;
                    if (add_cost < cost) {
                        cost = add_cost;
                        move = 2 /* Move.Add */;
                    }
                    // the general plan is to replace it, but we can be smarter, recursing
                    // into the structure and replacing only part of it if possible
                    // (which is handled when converting to proper Operations below)
                    const replace_cost = previous_costs[j - 1] + 1;
                    if (replace_cost < cost) {
                        cost = replace_cost;
                        move = 3 /* Move.Replace */;
                    }
                    current_costs[j] = cost;
                    moves[i * width + j] = move;
                }
            }
            // this row becomes the previous row for the next one, and we reuse the old
            // previous row's buffer for the next row (every cell gets overwritten)
            [previous_costs, current_costs] = [current_costs, previous_costs];
        }
        // trace back from the bottom-right corner to collect the operations
        const array_operations = [];
        for (let i = rows, j = columns; i > 0 || j > 0;) {
            // the index in `input` of the element at row i
            const index = start + i - 1;
            switch (moves[i * width + j]) {
                case 0 /* Move.Keep */:
                    i--;
                    j--;
                    break;
                case 1 /* Move.Remove */:
                    array_operations.push({ op: 'remove', index });
                    i--;
                    break;
                case 2 /* Move.Add */:
                    array_operations.push({ op: 'add', index, value: output[start + j - 1] });
                    j--;
                    break;
                case 3 /* Move.Replace */:
                    array_operations.push({ op: 'replace', index, original: input[index], value: output[start + j - 1] });
                    i--;
                    j--;
                    break;
            }
        }
        array_operations.reverse();
        // convert array_operations into proper Operations, keeping track of how much
        // earlier adds and removes have shifted the indices of later elements
        const operations = [];
        let padding = 0;
        for (const array_operation of array_operations) {
            if (isArrayAdd(array_operation)) {
                const padded_index = array_operation.index + 1 + padding;
                const index_token = padded_index < (input_length + padding) ? String(padded_index) : '-';
                operations.push({
                    op: array_operation.op,
                    path: ptr.add(index_token).toString(),
                    value: array_operation.value,
                });
                padding++;
            }
            else if (isArrayRemove(array_operation)) {
                operations.push({
                    op: array_operation.op,
                    path: ptr.add(String(array_operation.index + padding)).toString(),
                });
                padding--;
            }
            else { // replace
                const replace_ptr = ptr.add(String(array_operation.index + padding));
                // push one at a time, since spreading a huge sub-diff could exceed the maximum number of arguments
                for (const operation of diff(array_operation.original, array_operation.value, replace_ptr)) {
                    operations.push(operation);
                }
            }
        }
        return operations;
    }
    function diffObjects(input, output, ptr, diff = diffAny) {
        // if a key is in input but not output -> remove it
        const operations = [];
        subtract(input, output).forEach(key => {
            operations.push({ op: 'remove', path: ptr.add(key).toString() });
        });
        // if a key is in output but not input -> add it
        subtract(output, input).forEach(key => {
            operations.push({ op: 'add', path: ptr.add(key).toString(), value: output[key] });
        });
        // if a key is in both, diff it recursively
        intersection2(input, output).forEach(key => {
            operations.push(...diff(input[key], output[key], ptr.add(key)));
        });
        return operations;
    }
    /**
    Compare two non-plain objects (see {@link isPlainObject}) as atomic values,
    which are either equal or must be replaced wholesale.

    `Date`s are equal if they represent the same time, and `Map`s and `Set`s are
    equal if their entries are (as determined by `equal`). Any other non-plain
    objects (e.g., `RegExp`s or typed arrays) are only equal if they're identical,
    which has already been ruled out by the time this is called.
    */
    function equalAtomic(input, output, equal) {
        if (input instanceof Date && output instanceof Date) {
            // Object.is treats two invalid dates (NaN) as equal
            return Object.is(input.getTime(), output.getTime());
        }
        if (input instanceof Map && output instanceof Map) {
            if (input.size !== output.size) {
                return false;
            }
            for (const [key, value] of input) {
                if (!output.has(key) || !equal(value, output.get(key))) {
                    return false;
                }
            }
            return true;
        }
        if (input instanceof Set && output instanceof Set) {
            if (input.size !== output.size) {
                return false;
            }
            // match each input element to a distinct output element, trying identity first
            const unmatched = new Set(output);
            for (const value of input) {
                if (unmatched.has(value)) {
                    unmatched.delete(value);
                    continue;
                }
                let match_found = false;
                for (const candidate of unmatched) {
                    if (equal(value, candidate)) {
                        unmatched.delete(candidate);
                        match_found = true;
                        break;
                    }
                }
                if (!match_found) {
                    return false;
                }
            }
            return true;
        }
        return false;
    }
    /**
    Determine whether `input` and `output` are equal by the same standard as
    {@link diffAny}, i.e., whether `diffAny(input, output, ptr)` would return an
    empty array, but without building any operations (or pointers) along the way.
    */
    function isEqual(input, output) {
        if (input === output) {
            return true;
        }
        if (Array.isArray(input) && Array.isArray(output)) {
            if (input.length !== output.length) {
                return false;
            }
            for (let i = 0; i < input.length; i++) {
                if (!isEqual(input[i], output[i])) {
                    return false;
                }
            }
            return true;
        }
        if (isPlainObject(input) && isPlainObject(output)) {
            // keys are own properties whose values are not undefined, as in subtract / intersection2
            for (const key in input) {
                if (hasOwnProperty.call(input, key) && input[key] !== undefined) {
                    if (!(hasOwnProperty.call(output, key) && output[key] !== undefined) || !isEqual(input[key], output[key])) {
                        return false;
                    }
                }
            }
            for (const key in output) {
                if (hasOwnProperty.call(output, key) && output[key] !== undefined &&
                    !(hasOwnProperty.call(input, key) && input[key] !== undefined)) {
                    return false;
                }
            }
            return true;
        }
        if (isNonPrimitive(input) && isNonPrimitive(output)) {
            return equalAtomic(input, output, isEqual);
        }
        // diffAny would replace `input` with `output` wholesale
        return false;
    }
    /**
    `diffAny()` returns an empty array if `input` and `output` are materially equal
    (i.e., would produce equivalent JSON); otherwise it produces an array of patches
    that would transform `input` into `output`.

    > Here, "equal" means that the value at the target location and the
    > value conveyed by "value" are of the same JSON type, and that they
    > are considered equal by the following rules for that type:
    > o  strings: are considered equal if they contain the same number of
    >    Unicode characters and their code points are byte-by-byte equal.
    > o  numbers: are considered equal if their values are numerically
    >    equal.
    > o  arrays: are considered equal if they contain the same number of
    >    values, and if each value can be considered equal to the value at
    >    the corresponding position in the other array, using this list of
    >    type-specific rules.
    > o  objects: are considered equal if they contain the same number of
    >    members, and if each member can be considered equal to a member in
    >    the other object, by comparing their keys (as strings) and their
    >    values (using this list of type-specific rules).
    > o  literals (false, true, and null): are considered equal if they are
    >    the same.
    */
    function diffAny(input, output, ptr, diff = diffAny) {
        // strict equality handles literals, numbers, and strings (a sufficient but not necessary cause)
        if (input === output) {
            return [];
        }
        if (Array.isArray(input) && Array.isArray(output)) {
            return diffArrays(input, output, ptr, diff);
        }
        if (isPlainObject(input) && isPlainObject(output)) {
            return diffObjects(input, output, ptr, diff);
        }
        if (isNonPrimitive(input) && isNonPrimitive(output) && equalAtomic(input, output, (a, b) => !diff(a, b, ptr).length)) {
            return [];
        }
        // at this point we know that input and output are materially different;
        // could be array -> object, object -> array, boolean -> undefined,
        // number -> string, Date -> Date, or some other combination,
        // but nothing that can be split up into multiple patches:
        // so `output` must replace `input` wholesale.
        return [{ op: 'replace', path: ptr.toString(), value: output }];
    }

    class MissingError extends Error {
        constructor(path) {
            super(`Value required at path: ${path}`);
            this.path = path;
            this.name = 'MissingError';
        }
    }
    // Date's default string drops milliseconds (and toISOString throws on invalid Dates)
    function formatTestValue(value) {
        return value instanceof Date && !isNaN(value.getTime()) ? value.toISOString() : String(value);
    }
    class TestError extends Error {
        constructor(actual, expected) {
            super(`Test failed: ${formatTestValue(actual)} != ${formatTestValue(expected)}`);
            this.actual = actual;
            this.expected = expected;
            this.name = 'TestError';
        }
    }
    /**
    Whether `endpoint` is a location that a value can be added at: it must have a parent,
    and, if that parent is an Array, the key must be "-" or an index <= the Array's length
    (`key == length` is the valid append case).

    Pointer#evaluate has already checked that Array keys are syntactically valid.
    */
    function isAddable(endpoint) {
        if (endpoint.parent === undefined || endpoint.parent === null) {
            return false;
        }
        if (Array.isArray(endpoint.parent)) {
            return endpoint.key === '-' || Number(endpoint.key) <= endpoint.parent.length;
        }
        return true;
    }
    function _add(object, key, value) {
        if (Array.isArray(object)) {
            // `key` must be an index
            if (key == '-') {
                object.push(value);
            }
            else {
                const index = parseInt(key, 10);
                object.splice(index, 0, value);
            }
        }
        else {
            object[key] = value;
        }
    }
    function _remove(object, key) {
        if (Array.isArray(object)) {
            // '-' syntax doesn't make sense when removing
            const index = parseInt(key, 10);
            object.splice(index, 1);
        }
        else {
            // not sure what the proper behavior is when path = ''
            delete object[key];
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
    function add(object, operation, options) {
        // RFC 6902 §4: every operation object MUST contain a "path" member.
        // Pointer.fromJSON enforces the string/syntax contract itself (and throws on violation);
        // this only guards the missing/null case.
        if (operation.path == null) {
            return new InvalidOperationError(operation);
        }
        // Verify RFC 6902 compliance; `undefined` is a legitimate value here,
        // so check own-property membership, not `operation.value === undefined`
        // (and not `in`, which would also see a polluted Object.prototype).
        if (!hasOwnProperty.call(operation, 'value')) {
            return new InvalidOperationError(operation);
        }
        const pointer = Pointer.fromJSON(operation.path);
        // Handle implicit array creation for terminal "/-" paths
        if ((options === null || options === void 0 ? void 0 : options.implicitArrayCreation) && pointer.tokens[pointer.tokens.length - 1] === '-') {
            // Try to evaluate the parent (the array itself)
            const parentEndpoint = pointer.parent().evaluate(object);
            // If the array property doesn't exist but its parent does,
            // and this parent is a plain object (not an array),
            // create an (empty) array that we will add to below.
            if (parentEndpoint.value === undefined && isPlainObject(parentEndpoint.parent)) {
                parentEndpoint.parent[parentEndpoint.key] = [];
            }
        }
        const endpoint = pointer.evaluate(object);
        // it's not exactly a "MissingError" in the same way that `remove` is -- more like a MissingParent, or something
        if (!isAddable(endpoint)) {
            return new MissingError(operation.path);
        }
        // When using implicitArrayCreation, validate that "/-" targets are actually arrays
        if ((options === null || options === void 0 ? void 0 : options.implicitArrayCreation) && endpoint.key === '-' && !Array.isArray(endpoint.parent)) {
            return new MissingError(operation.path);
        }
        _add(endpoint.parent, endpoint.key, clone(operation.value));
        return null;
    }
    /**
    > The "remove" operation removes the value at the target location.
    > The target location MUST exist for the operation to be successful.
    */
    function remove(object, operation, options) {
        // RFC 6902 §4: every operation object MUST contain a "path" member.
        if (operation.path == null) {
            return new InvalidOperationError(operation);
        }
        // endpoint has parent, key, and value properties
        const endpoint = Pointer.fromJSON(operation.path).evaluate(object);
        // the root pointer "" has no parent to remove from (mirrors `replace`)
        if (endpoint.parent === null) {
            return new MissingError(operation.path);
        }
        if (endpoint.value === undefined) {
            return new MissingError(operation.path);
        }
        _remove(endpoint.parent, endpoint.key);
        return null;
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
    function replace(object, operation, options) {
        // RFC 6902 §4: every operation object MUST contain a "path" member.
        if (operation.path == null) {
            return new InvalidOperationError(operation);
        }
        // Verify RFC 6902 compliance; `undefined` is a legitimate value here.
        // See comment in `add` above.
        if (!hasOwnProperty.call(operation, 'value')) {
            return new InvalidOperationError(operation);
        }
        const endpoint = Pointer.fromJSON(operation.path).evaluate(object);
        if (endpoint.parent === null) {
            return new MissingError(operation.path);
        }
        // this existence check treats arrays as a special case
        if (Array.isArray(endpoint.parent)) {
            if (endpoint.key === '-' || Number(endpoint.key) >= endpoint.parent.length) {
                return new MissingError(operation.path);
            }
        }
        else if (endpoint.value === undefined) {
            return new MissingError(operation.path);
        }
        endpoint.parent[endpoint.key] = clone(operation.value);
        return null;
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
    function move(object, operation, options) {
        // RFC 6902 §4.4: the operation object MUST contain "path" and "from" members.
        if (operation.path == null || operation.from == null) {
            return new InvalidOperationError(operation);
        }
        const from_pointer = Pointer.fromJSON(operation.from);
        const from_endpoint = from_pointer.evaluate(object);
        if (from_endpoint.value === undefined) {
            return new MissingError(operation.from);
        }
        const pointer = Pointer.fromJSON(operation.path);
        // a location cannot be moved into one of its own children; doing so would
        // detach the destination along with the value and silently lose data
        if (from_pointer.tokens.length < pointer.tokens.length &&
            from_pointer.tokens.every((token, index) => token === pointer.tokens[index])) {
            return new MissingError(operation.path);
        }
        // the root has no parent to remove it from
        if (from_endpoint.parent === null) {
            return new MissingError(operation.path);
        }
        // RFC 6902 §4.4: a remove at "from" followed by an add at "path", so "path"
        // is evaluated after the removal, which can shift array indices along it
        _remove(from_endpoint.parent, from_endpoint.key);
        const endpoint = pointer.evaluate(object);
        if (!isAddable(endpoint)) {
            _add(from_endpoint.parent, from_endpoint.key, from_endpoint.value);
            return new MissingError(operation.path);
        }
        _add(endpoint.parent, endpoint.key, from_endpoint.value);
        return null;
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
    function copy(object, operation, options) {
        // RFC 6902 §4.5: the operation object MUST contain "path" and "from" members.
        // Pointer.fromJSON enforces the string/syntax contract itself (and throws
        // on violation); this only guards the missing/null case.
        if (operation.path == null || operation.from == null) {
            return new InvalidOperationError(operation);
        }
        const from_endpoint = Pointer.fromJSON(operation.from).evaluate(object);
        if (from_endpoint.value === undefined) {
            return new MissingError(operation.from);
        }
        const endpoint = Pointer.fromJSON(operation.path).evaluate(object);
        if (!isAddable(endpoint)) {
            return new MissingError(operation.path);
        }
        _add(endpoint.parent, endpoint.key, clone(from_endpoint.value));
        return null;
    }
    /**
    > The "test" operation tests that a value at the target location is
    > equal to a specified value.
    > The operation object MUST contain a "value" member that conveys the
    > value to be compared to the target location's value.
    > The target location MUST be equal to the "value" value for the
    > operation to be considered successful.
    */
    function test(object, operation, options) {
        // RFC 6902 §4: every operation object MUST contain a "path" member.
        if (operation.path == null) {
            return new InvalidOperationError(operation);
        }
        const endpoint = Pointer.fromJSON(operation.path).evaluate(object);
        if (!isEqual(endpoint.value, operation.value)) {
            return new TestError(endpoint.value, operation.value);
        }
        return null;
    }
    class InvalidOperationError extends Error {
        constructor(operation) {
            super(`Invalid operation: ${operation.op}`);
            this.operation = operation;
            this.name = 'InvalidOperationError';
        }
    }
    /**
    Switch on `operation.op`, applying the corresponding patch function for each
    case to `object`.
    */
    function apply(object, operation, options) {
        // not sure why TypeScript can't infer typesafety of:
        //   {add, remove, replace, move, copy, test}[operation.op](object, operation)
        // (seems like a bug)
        switch (operation.op) {
            case 'add': return add(object, operation, options);
            case 'remove': return remove(object, operation);
            case 'replace': return replace(object, operation);
            case 'move': return move(object, operation);
            case 'copy': return copy(object, operation);
            case 'test': return test(object, operation);
        }
        return new InvalidOperationError(operation);
    }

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
    function applyPatch(object, patch, options) {
        return patch.map(operation => apply(object, operation, options));
    }
    function wrapVoidableDiff(diff) {
        function wrappedDiff(input, output, ptr) {
            const custom_patch = diff(input, output, ptr);
            // ensure an array is always returned
            return Array.isArray(custom_patch) ? custom_patch : diffAny(input, output, ptr, wrappedDiff);
        }
        return wrappedDiff;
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
    function createPatch(input, output, diff) {
        const ptr = new Pointer();
        // a new Pointer gets a default path of [''] if not specified
        return (diff ? wrapVoidableDiff(diff) : diffAny)(input, output, ptr);
    }
    /**
    Create a test operation based on `input`'s current evaluation of the JSON
    Pointer `path`; if such a pointer cannot be resolved, returns undefined.
    */
    function createTest(input, path) {
        const endpoint = Pointer.fromJSON(path).evaluate(input);
        if (endpoint.value !== undefined) {
            return { op: 'test', path, value: endpoint.value };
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
    function createTests(input, patch) {
        const tests = new Array();
        patch.filter(isDestructive).forEach(operation => {
            const pathTest = createTest(input, operation.path);
            if (pathTest)
                tests.push(pathTest);
            if ('from' in operation) {
                const fromTest = createTest(input, operation.from);
                if (fromTest)
                    tests.push(fromTest);
            }
        });
        return tests;
    }

    exports.Pointer = Pointer;
    exports.applyPatch = applyPatch;
    exports.createPatch = createPatch;
    exports.createTests = createTests;

}));

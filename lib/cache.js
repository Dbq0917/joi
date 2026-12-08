'use strict';

const { assert, clone } = require('@hapi/hoek');

const Common = require('./common');


const internals = {
    max: 1000,
    supported: new Set(['undefined', 'boolean', 'number', 'string', 'bigint']),
    maxDepth: 64,
    fallback: Symbol('fallback'),
    negativeZero: Symbol('negative zero')
};


exports.provider = {

    provision(options) {

        return new internals.Cache(options);
    }
};


// Least Recently Used (LRU) Cache

internals.Cache = class {

    constructor(options = {}) {

        Common.assertOptions(options, ['max']);
        assert(options.max === undefined || options.max && options.max > 0 && isFinite(options.max), 'Invalid max cache size');

        this._max = options.max || internals.max;

        this._map = new Map();                          // Map of nodes by primitive key
        this._objects = new Map();                      // Map of nodes by canonical object key
        this._quick = new Map();                        // Map of nodes by JSON-safe object key
        this._list = new internals.List();              // List of nodes (most recently used in head)
    }

    get length() {

        return this._map.size + this._objects.size;
    }

    set(key, value) {

        let map = this._map;
        let nodeKey = Object.is(key, -0) ? internals.negativeZero : key;

        if (key !== null &&
            typeof key === 'object') {

            nodeKey = internals.canonicalKey(key);
            if (nodeKey === null) {
                return;
            }

            map = this._objects;
        }
        else if (key !== null &&
            !internals.supported.has(typeof key)) {

            return;
        }

        let node = map.get(nodeKey);
        if (node) {
            node.value = value;
            node.entry = null;
            this._list.first(node);
            if (map === this._objects) {
                this._quickKey(node, key);
            }

            return;
        }

        const quick = map === this._objects ? internals.quickKey(key) : null;
        node = this._list.unshift({ key: nodeKey, value, object: map === this._objects, quick });
        map.set(nodeKey, node);
        if (quick) {
            this._quick.set(quick, node);
        }

        this._compact();
    }

    get(key) {

        const node = this._node(key);
        if (node) {
            this._list.first(node);
            return internals.clone(node.value);
        }
    }

    getEntry(key) {

        const node = this._node(key);
        if (node &&
            node.entry) {

            this._list.first(node);
            return internals.clone(node.entry);
        }
    }

    setEntry(key) {

        const node = this._node(key);
        if (!node) {
            return;
        }

        node.entry = { value: node.value.value };
    }

    _node(key) {

        if (key !== null &&
            typeof key === 'object') {

            const quick = internals.quickKey(key);
            if (quick) {
                const node = this._quick.get(quick);
                if (node) {
                    return node;
                }
            }

            const canonical = internals.canonicalKey(key);
            if (canonical === null) {
                return;
            }

            return this._objects.get(canonical);
        }

        if (key !== null &&
            !internals.supported.has(typeof key)) {

            return;
        }

        return this._map.get(Object.is(key, -0) ? internals.negativeZero : key);
    }

    _compact() {

        if (this.length > this._max) {
            const node = this._list.pop();
            if (node.object) {
                this._objects.delete(node.key);
                if (node.quick) {
                    this._quick.delete(node.quick);
                }
            }
            else {
                this._map.delete(node.key);
            }
        }
    }

    _quickKey(node, key) {

        const quick = internals.quickKey(key);
        if (!quick ||
            quick === node.quick) {

            return;
        }

        this._quick.delete(node.quick);
        node.quick = quick;
        this._quick.set(quick, node);
    }
};


internals.canonicalKey = function (value) {

    try {
        const encoded = internals.encodeValue(value, new WeakSet(), 0);
        return encoded === null ? null : `c${internals.hash(encoded)}`;
    }
    catch {
        return null;
    }
};


internals.quickKey = function (value) {

    try {
        if (!internals.jsonSafe(value, new WeakSet(), 0)) {
            return null;
        }

        return `q${internals.hash(JSON.stringify(value))}`;
    }
    catch {
        return null;
    }
};


internals.hash = function (value) {

    let first = 0x811c9dc5;
    let second = 0x9e3779b9;
    let third = 0xc2b2ae35;
    for (let i = 0; i < value.length; ++i) {
        const code = value.charCodeAt(i);
        first = Math.imul(first ^ code, 0x01000193);
        second = Math.imul(second ^ code, 0x85ebca6b);
        third = Math.imul(third ^ code, 0x27d4eb2f);
    }

    return `${(first >>> 0).toString(36)}:${(second >>> 0).toString(36)}:${(third >>> 0).toString(36)}`;
};


internals.jsonSafe = function (value, seen, depth) {

    if (depth > internals.maxDepth) {
        return false;
    }

    const type = typeof value;
    switch (type) {
        case 'string':
        case 'boolean':
            return true;

        case 'number':
            return Number.isFinite(value) &&
                !Object.is(value, -0);

        case 'undefined':
        case 'bigint':
        case 'symbol':
        case 'function':
            return false;
    }

    if (value === null) {
        return true;
    }

    if (seen.has(value)) {
        return false;
    }

    seen.add(value);
    let safe;
    if (Array.isArray(value)) {
        const keys = Object.keys(value);
        safe = keys.length === value.length &&
            Object.getOwnPropertyNames(value).length === value.length + 1 &&
            !Object.getOwnPropertySymbols(value).length;

        if (safe) {
            for (let i = 0; i < value.length; ++i) {
                if (!internals.jsonSafe(value[i], seen, depth + 1)) {
                    safe = false;
                    break;
                }
            }
        }
    }
    else {
        const proto = Object.getPrototypeOf(value);
        safe = proto === Object.prototype;

        if (safe) {
            const keys = Object.keys(value);
            safe = Object.getOwnPropertyNames(value).length === keys.length &&
                !Object.getOwnPropertySymbols(value).length;

            if (safe) {
                for (const key of keys) {
                    if (!internals.jsonSafe(value[key], seen, depth + 1)) {
                        safe = false;
                        break;
                    }
                }
            }
        }
    }

    seen.delete(value);
    return safe;
};


internals.encodeValue = function (value, seen, depth) {

    if (depth > internals.maxDepth) {
        return null;
    }

    const type = typeof value;
    switch (type) {
        case 'undefined':
            return 'u';

        case 'boolean':
            return value ? 'b1' : 'b0';

        case 'number':
            return internals.encodeNumber(value);

        case 'string':
            return `s${value.length}:${value}`;

        case 'bigint':
            return `i${value}`;

        case 'symbol':
        case 'function':
            return null;
    }

    if (value === null) {
        return 'l';
    }

    if (seen.has(value)) {
        return null;
    }

    seen.add(value);
    let encoded;
    if (Array.isArray(value)) {
        encoded = internals.encodeArray(value, seen, depth);
    }
    else {
        const proto = Object.getPrototypeOf(value);
        if (proto === Date.prototype) {
            encoded = internals.encodeDate(value);
        }
        else if (proto === RegExp.prototype) {
            encoded = internals.encodeRegExp(value);
        }
        else if (Buffer && proto === Buffer.prototype) {                 // $lab:coverage:ignore$
            encoded = internals.encodeBuffer(value);
        }
        else if (proto === Object.prototype ||
            proto === null) {

            encoded = internals.encodeObject(value, seen, depth, proto === null);
        }
        else {
            encoded = null;
        }
    }

    seen.delete(value);
    return encoded;
};


internals.encodeNumber = function (value) {

    if (Number.isNaN(value)) {
        return 'nN';
    }

    if (value === Infinity) {
        return 'nI';
    }

    if (value === -Infinity) {
        return 'nJ';
    }

    if (Object.is(value, -0)) {
        return 'nz';
    }

    return `n${value}`;
};


internals.encodeArray = function (value, seen, depth) {

    if (Object.keys(value).length !== value.length ||                   // Sparse arrays or extra properties
        Object.getOwnPropertyNames(value).length !== value.length + 1 ||
        Object.getOwnPropertySymbols(value).length) {

        return null;
    }

    let encoded = `a${value.length}[`;
    for (let i = 0; i < value.length; ++i) {
        const child = internals.encodeValue(value[i], seen, depth + 1);
        if (child === null) {
            return null;
        }

        encoded += child;
    }

    return `${encoded}]`;
};


internals.encodeObject = function (value, seen, depth, nullProto) {

    const keys = Object.keys(value);
    if (Object.getOwnPropertyNames(value).length !== keys.length ||     // Non-enumerable properties
        Object.getOwnPropertySymbols(value).length) {

        return null;
    }

    keys.sort();
    let encoded = `${nullProto ? 'O' : 'o'}${keys.length}{`;
    for (const key of keys) {
        encoded += `s${key.length}:${key}=`;
        const child = internals.encodeValue(value[key], seen, depth + 1);
        if (child === null) {
            return null;
        }

        encoded += child;
    }

    return `${encoded}}`;
};


internals.encodeDate = function (value) {

    if (Object.getOwnPropertyNames(value).length ||
        Object.getOwnPropertySymbols(value).length) {

        return null;
    }

    return `d${internals.encodeNumber(value.getTime())}`;
};


internals.encodeRegExp = function (value) {

    const names = Object.getOwnPropertyNames(value);
    if (names.length !== 1 ||
        names[0] !== 'lastIndex') {

        return null;
    }

    return `r${value.source.length}:${value.source}/${value.flags}/${value.lastIndex}`;
};


internals.encodeBuffer = function (value) {                             // $lab:coverage:ignore$

    if (Object.keys(value).length !== value.length) {
        return null;
    }

    return `B${value.toString('base64')}`;
};


internals.clone = function (value) {

    const fast = internals.cloneValue(value, new WeakSet(), 0);
    return fast === internals.fallback ? clone(value) : fast;
};


internals.cloneValue = function (value, seen, depth) {

    if (value === null ||
        typeof value !== 'object') {

        return value;
    }

    if (depth > internals.maxDepth ||
        seen.has(value)) {

        return internals.fallback;
    }

    seen.add(value);
    let cloned;
    if (Array.isArray(value)) {
        cloned = internals.cloneArray(value, seen, depth);
    }
    else {
        const proto = Object.getPrototypeOf(value);
        if (proto === Object.prototype) {
            cloned = internals.cloneObject(value, seen, depth, false);
        }
        else if (proto === null) {
            cloned = internals.cloneObject(value, seen, depth, true);
        }
        else if (proto === Date.prototype) {
            cloned = new Date(value.getTime());
        }
        else if (proto === RegExp.prototype) {
            cloned = new RegExp(value.source, value.flags);
            cloned.lastIndex = value.lastIndex;
        }
        else if (Buffer && proto === Buffer.prototype) {                // $lab:coverage:ignore$
            cloned = Buffer.from(value);
        }
        else {
            cloned = internals.fallback;
        }
    }

    seen.delete(value);
    return cloned;
};


internals.cloneArray = function (value, seen, depth) {

    if (Object.keys(value).length !== value.length ||                   // Sparse arrays or extra properties
        Object.getOwnPropertyNames(value).length !== value.length + 1 ||
        Object.getOwnPropertySymbols(value).length) {

        return internals.fallback;
    }

    const cloned = new Array(value.length);
    for (let i = 0; i < value.length; ++i) {
        const child = internals.cloneValue(value[i], seen, depth + 1);
        if (child === internals.fallback) {
            return internals.fallback;
        }

        cloned[i] = child;
    }

    return cloned;
};


internals.cloneObject = function (value, seen, depth, nullProto) {

    const keys = Object.keys(value);
    if (Object.getOwnPropertyNames(value).length !== keys.length ||     // Non-enumerable properties
        Object.getOwnPropertySymbols(value).length) {

        return internals.fallback;
    }

    const cloned = nullProto ? Object.create(null) : {};
    for (const key of keys) {
        const child = internals.cloneValue(value[key], seen, depth + 1);
        if (child === internals.fallback) {
            return internals.fallback;
        }

        cloned[key] = child;
    }

    return cloned;
};


internals.List = class {

    constructor() {

        this.tail = null;
        this.head = null;
    }

    unshift(node) {

        node.next = null;
        node.prev = this.head;

        if (this.head) {
            this.head.next = node;
        }

        this.head = node;

        if (!this.tail) {
            this.tail = node;
        }

        return node;
    }

    first(node) {

        if (node === this.head) {
            return;
        }

        this._remove(node);
        this.unshift(node);
    }

    pop() {

        return this._remove(this.tail);
    }

    _remove(node) {

        const { next, prev } = node;

        next.prev = prev;

        if (prev) {
            prev.next = next;
        }

        if (node === this.tail) {
            this.tail = next;
        }

        node.prev = null;
        node.next = null;

        return node;
    }
};

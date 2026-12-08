'use strict';

const Code = require('@hapi/code');
const Lab = require('@hapi/lab');
const Joi = require('..');


const internals = {
    deep: function (depth) {

        let value = 1;
        for (let i = 0; i < depth; ++i) {
            value = { next: value };
        }

        return value;
    }
};


const { describe, it } = exports.lab = Lab.script();
const { expect } = Code;


describe('Cache', () => {

    describe('schema', () => {

        it('caches values', () => {

            const schema = Joi.string().pattern(/abc/).cache();

            const validate = schema._definition.rules.pattern.validate;
            let count = 0;
            schema._definition.rules.pattern.validate = function (...args) {

                ++count;
                return validate(...args);
            };

            expect(schema.validate('xabcd').error).to.not.exist();
            expect(schema.validate('xabcd').error).to.not.exist();
            expect(schema.validate('xabcd').error).to.not.exist();

            expect(count).to.equal(1);

            schema._definition.rules.pattern.validate = validate;
        });

        it('caches values (object key)', () => {

            const a = Joi.string().pattern(/abc/).cache();
            const schema = Joi.object({ a });

            const validate = a._definition.rules.pattern.validate;
            let count = 0;
            a._definition.rules.pattern.validate = function (...args) {

                ++count;
                return validate(...args);
            };

            expect(schema.validate({ a: 'xabcd' }).error).to.not.exist();
            expect(schema.validate({ a: 'xabcd' }).error).to.not.exist();
            expect(schema.validate({ a: 'xabcd' }).error).to.not.exist();

            expect(count).to.equal(1);

            a._definition.rules.pattern.validate = validate;
        });

        it('caches object content by value', () => {

            const cache = Joi.cache.provision();
            const schema = Joi.object({
                a: Joi.number(),
                b: Joi.object({
                    c: Joi.array().items(Joi.number())
                })
            }).cache(cache);

            expect(schema.validate({ a: 1, b: { c: [1, 2] } }).error).to.not.exist();
            expect(schema.validate({ b: { c: [1, 2] }, a: 1 }).error).to.not.exist();

            expect(cache).to.have.length(1);
        });

        it('grows cache entries with distinct content', () => {

            const cache = Joi.cache.provision({ max: 5 });
            const schema = Joi.any().cache(cache);

            for (let i = 0; i < 8; ++i) {
                expect(schema.validate({ value: i }).error).to.not.exist();
            }

            expect(cache).to.have.length(5);
        });

        it('does not expose cached values to callers', () => {

            const schema = Joi.object({ a: Joi.number(), b: Joi.object({ c: Joi.string() }) }).cache();
            const first = schema.validate({ a: 1, b: { c: 'x' } });
            first.value.a = 100;
            first.value.b.c = 'changed';

            const second = schema.validate({ a: 1, b: { c: 'x' } });
            expect(second.value).to.equal({ a: 1, b: { c: 'x' } });

            second.value.a = 200;
            const third = schema.validate({ b: { c: 'x' }, a: 1 });
            expect(third.value).to.equal({ a: 1, b: { c: 'x' } });
        });

        it('does not expose cached errors to callers', () => {

            const schema = Joi.object({ a: Joi.number() }).cache();
            const input = { a: 'x' };
            const expected = schema.validate(input, { cache: false }).error;

            const first = schema.validate(input);
            first.error.message = 'changed';
            first.error.details[0].path.push('changed');

            const second = schema.validate({ a: 'x' });
            expect(second.error).to.equal(expected);
        });

        it('does not use the entry shortcut when warnings or artifacts are present', () => {

            const cache = Joi.cache.provision();
            const warned = Joi.object({ a: Joi.string().min(10).warn() }).cache(cache);
            const artifact = Joi.object({ a: Joi.number().artifact('x') }).cache(Joi.cache.provision());

            const warning = warned.validate({ a: 'x' });
            expect(warning.warning).to.exist();

            const artifacts = artifact.validate({ a: 1 });
            expect(artifacts.artifacts).to.exist();
        });

        it('does not use the entry shortcut for custom caches or debug mode', () => {

            const custom = {
                set() {},
                get() {}
            };

            const schema = Joi.object({ a: Joi.number() }).cache(custom);
            expect(schema.validate({ a: 1 }).error).to.not.exist();

            const partial = {
                set() {},
                get() {},
                getEntry() {}
            };

            const partialSchema = Joi.object({ a: Joi.number() }).cache(partial);
            expect(partialSchema.validate({ a: 1 }).error).to.not.exist();

            const debug = Joi.object({ a: Joi.number() }).cache();
            expect(debug.validate({ a: 1 }, { debug: true }).debug).to.exist();
        });

        it('caches errors', () => {

            const schema = Joi.string().pattern(/abc/).cache();

            const validate = schema._definition.rules.pattern.validate;
            let count = 0;
            schema._definition.rules.pattern.validate = function (...args) {

                ++count;
                return validate(...args);
            };

            const err = schema.validate('xbcd').error;
            expect(schema.validate('xbcd').error).to.equal(err);
            expect(schema.validate('xbcd').error).to.equal(err);
            expect(schema.validate('xbcd').error).to.equal(err);

            expect(count).to.equal(1);

            schema._definition.rules.pattern.validate = validate;
        });

        it('skips caching when prefs disabled', () => {

            const cache = Joi.cache.provision();
            const schema = Joi.string().pattern(/abc/).cache(cache);

            const validate = schema._definition.rules.pattern.validate;
            let count = 0;
            schema._definition.rules.pattern.validate = function (...args) {

                ++count;
                return validate(...args);
            };

            expect(schema.validate('xabcd', { cache: false }).error).to.not.exist();
            expect(schema.validate('xabcd', { cache: false }).error).to.not.exist();
            expect(schema.validate('xabcd', { cache: false }).error).to.not.exist();

            expect(count).to.equal(3);

            schema._definition.rules.pattern.validate = validate;
        });

        it('skips caching when schema contains refs', () => {

            const a = Joi.string().allow(Joi.ref('b')).pattern(/abc/).cache();
            const schema = Joi.object({
                a,
                b: Joi.any()
            });

            const validate = a._definition.rules.pattern.validate;
            let count = 0;
            a._definition.rules.pattern.validate = function (...args) {

                ++count;
                return validate(...args);
            };

            expect(schema.validate({ a: 'xabcd' }).error).to.not.exist();
            expect(schema.validate({ a: 'xabcd' }).error).to.not.exist();
            expect(schema.validate({ a: 'xabcd' }).error).to.not.exist();

            expect(count).to.equal(3);

            a._definition.rules.pattern.validate = validate;
        });
    });

    describe('provider', () => {

        describe('provision()', () => {

            it('generates cache', () => {

                const cache = Joi.cache.provision({ max: 5 });

                cache.set(1, 'x');
                expect(cache.get(1)).to.equal('x');

                cache.set(2, 'y');
                expect(cache.get(2)).to.equal('y');

                cache.set(3, 'z');
                expect(cache.get(3)).to.equal('z');

                cache.set('a', 'b');
                expect(cache.get('a')).to.equal('b');

                cache.set('b', 'c');
                expect(cache.get('b')).to.equal('c');

                cache.set(1, 'x');
                cache.set(1, 'y');

                cache.set({}, 'object');
                expect(cache.get({})).to.equal('object');

                cache.set(1, 'v');
                expect(cache.get(1)).to.equal('v');

                cache.set(null, 'x');
                expect(cache.get(null)).to.equal('x');

                expect(cache).to.have.length(5);

                expect(cache.get(2)).to.not.exist();
                expect(cache.get(1)).to.equal('v');
            });

            it('matches structurally equal objects', () => {

                const cache = Joi.cache.provision({ max: 20 });
                const value = { a: 1, b: { c: [1, 2, 3] } };

                cache.set(value, 'first');
                expect(cache.get({ b: { c: [1, 2, 3] }, a: 1 })).to.equal('first');

                const other = { a: 2, b: { c: [1, 2, 3] } };
                cache.set(other, 'second');
                expect(cache.get({ b: { c: [1, 2, 3] }, a: 2 })).to.equal('second');
                expect(cache).to.have.length(2);

                cache.set([1, 2], 'array');
                expect(cache.get([1, 2])).to.equal('array');
                expect(cache).to.have.length(3);
            });

            it('updates existing object entries', () => {

                const cache = Joi.cache.provision({ max: 10 });

                cache.set({ a: 1 }, 'first');
                cache.set({ a: 1 }, 'second');
                expect(cache.get({ a: 1 })).to.equal('second');
                expect(cache).to.have.length(1);

                cache.set({ a: 1, b: 2 }, 'ordered');
                cache.set({ b: 2, a: 1 }, 'reordered');
                expect(cache.get({ a: 1, b: 2 })).to.equal('reordered');
                expect(cache).to.have.length(2);

                cache.set(new Date(0), 'date');
                cache.set(new Date(0), 'date updated');
                expect(cache.get(new Date(0))).to.equal('date updated');
                expect(cache).to.have.length(3);
            });

            it('distinguishes primitive values inside objects', () => {

                const cache = Joi.cache.provision({ max: 20 });
                const values = [
                    [{ n: 0 }, 'zero'],
                    [{ n: -0 }, 'negative zero'],
                    [{ n: NaN }, 'nan'],
                    [{ n: Infinity }, 'infinity'],
                    [{ n: -Infinity }, 'negative infinity'],
                    [{ n: 1 }, 'one'],
                    [{ n: '1' }, 'string one'],
                    [{ n: undefined }, 'undefined'],
                    [{ n: null }, 'null'],
                    [{ n: true }, 'true'],
                    [{ n: false }, 'false'],
                    [{ n: 1n }, 'bigint']
                ];

                for (const [key, value] of values) {
                    cache.set(key, value);
                }

                for (const [key, value] of values) {
                    expect(cache.get(key)).to.equal(value);
                }

                expect(cache).to.have.length(values.length);
            });

            it('matches special object types by content', () => {

                const cache = Joi.cache.provision({ max: 10 });

                cache.set(new Date(0), 'date');
                expect(cache.get(new Date(0))).to.equal('date');

                cache.set(/abc/gi, 'regexp');
                expect(cache.get(/abc/gi)).to.equal('regexp');

                cache.set(Buffer.from('abc'), 'buffer');
                expect(cache.get(Buffer.from('abc'))).to.equal('buffer');

                const empty = Object.create(null);
                empty.a = 1;
                cache.set(empty, 'null prototype');
                expect(cache.get(Object.assign(Object.create(null), { a: 1 }))).to.equal('null prototype');

                expect(cache).to.have.length(4);
            });

            it('distinguishes primitive edge values', () => {

                const cache = Joi.cache.provision({ max: 10 });
                cache.set(-0, 'negative zero');
                cache.set(0, 'zero');
                cache.set(NaN, 'nan');
                cache.set(1n, 'bigint');

                expect(cache.get(-0)).to.equal('negative zero');
                expect(cache.get(0)).to.equal('zero');
                expect(cache.get(NaN)).to.equal('nan');
                expect(cache.get(1n)).to.equal('bigint');
                expect(cache).to.have.length(4);
            });

            it('ignores unsupported keys', () => {

                const cache = Joi.cache.provision({ max: 10 });
                const fn = () => {};
                const symbol = Symbol('x');
                const cyclic = {};
                cyclic.self = cyclic;
                const throwing = {};
                Object.defineProperty(throwing, 'a', {
                    enumerable: true,
                    get() {

                        throw new Error('unreadable');
                    }
                });

                cache.set(fn, 'function');
                cache.set(symbol, 'symbol');
                cache.set(new Map(), 'map');
                cache.set(cyclic, 'cyclic');
                expect(() => cache.set(throwing, 'throwing')).to.not.throw();
                cache.set({ fn: () => {} }, 'nested function');
                cache.set({ symbol }, 'nested symbol');
                cache.set({ map: new Map() }, 'nested map');
                cache.set([new Map()], 'array map');
                cache.set({ deep: internals.deep(70) }, 'deep');

                expect(cache.get(fn)).to.not.exist();
                expect(cache.get(symbol)).to.not.exist();
                expect(cache.get(new Map())).to.not.exist();
                expect(cache.get(cyclic)).to.not.exist();
                expect(cache.get(throwing)).to.not.exist();
                expect(cache.get({ fn: () => {} })).to.not.exist();
                expect(cache.get({ symbol })).to.not.exist();
                expect(cache.get({ map: new Map() })).to.not.exist();
                expect(cache.get([new Map()])).to.not.exist();
                expect(cache.get({ deep: internals.deep(70) })).to.not.exist();
                expect(cache).to.have.length(0);
            });

            it('ignores objects with hidden or extra properties', () => {

                const cache = Joi.cache.provision({ max: 10 });

                const hidden = { a: 1 };
                Object.defineProperty(hidden, 'b', { value: 2, enumerable: false });

                const symbolic = { a: 1, [Symbol('b')]: 2 };

                const sparse = [1];
                sparse.length = 2;

                const extra = [1];
                extra.b = 2;

                const symbolicArray = [1];
                symbolicArray[Symbol('b')] = 2;

                const hiddenArray = [1];
                Object.defineProperty(hiddenArray, 'b', { value: 2, enumerable: false });

                const date = new Date(0);
                date.extra = true;

                const symbolicDate = new Date(0);
                symbolicDate[Symbol('extra')] = true;

                const fakeRegExp = Object.create(RegExp.prototype);
                Object.defineProperty(fakeRegExp, 'replacement', { value: true, enumerable: true });

                cache.set(hidden, 'hidden');
                cache.set(symbolic, 'symbolic');
                cache.set(sparse, 'sparse');
                cache.set(extra, 'extra');
                cache.set(symbolicArray, 'symbolic array');
                cache.set(hiddenArray, 'hidden array');
                cache.set(date, 'date extra');
                cache.set(symbolicDate, 'date symbolic');
                cache.set(fakeRegExp, 'regexp extra');
                cache.set(new RegExp('abc', 'g') && Object.assign(/abc/g, { extra: true }), 'regexp extra');
                cache.set(Object.assign(Buffer.from('abc'), { extra: true }), 'buffer extra');

                expect(cache.get({ a: 1 })).to.not.exist();
                expect(cache.get(hidden)).to.not.exist();
                expect(cache.get(symbolic)).to.not.exist();
                expect(cache.get(sparse)).to.not.exist();
                expect(cache.get(extra)).to.not.exist();
                expect(cache.get([1, undefined])).to.not.exist();
                expect(cache.get([1])).to.not.exist();
                expect(cache.get(symbolicArray)).to.not.exist();
                expect(cache.get(hiddenArray)).to.not.exist();
                expect(cache.get(date)).to.not.exist();
                expect(cache.get(symbolicDate)).to.not.exist();
                expect(cache.get(fakeRegExp)).to.not.exist();
                expect(cache.get(Object.assign(/abc/g, { extra: true }))).to.not.exist();
                expect(cache.get(Object.assign(Buffer.from('abc'), { extra: true }))).to.not.exist();
                expect(cache).to.have.length(0);
            });

            it('evicts object entries with and without quick keys', () => {

                const objects = Joi.cache.provision({ max: 1 });
                objects.set({ a: 1 }, 'first');
                objects.set({ b: 1 }, 'second');
                expect(objects).to.have.length(1);
                expect(objects.get({ a: 1 })).to.not.exist();

                const dates = Joi.cache.provision({ max: 1 });
                dates.set(new Date(0), 'first');
                dates.set(new Date(1), 'second');
                expect(dates).to.have.length(1);
            });

            it('clones cached values without sharing references', () => {

                const cache = Joi.cache.provision({ max: 10 });

                const value = { a: { b: [1, 2] }, date: new Date(0), regexp: /a/g, buffer: Buffer.from('x') };
                cache.set('value', value);

                const first = cache.get('value');
                first.a.b.push(3);
                first.date.setTime(1);
                first.regexp.lastIndex = 2;
                first.buffer[0] = 0;

                const second = cache.get('value');
                expect(second.a.b).to.equal([1, 2]);
                expect(second.date.getTime()).to.equal(0);
                expect(second.regexp.lastIndex).to.equal(0);
                expect(second.buffer).to.equal(Buffer.from('x'));
            });

            it('clones using fallbacks for unsupported values', () => {

                const cache = Joi.cache.provision({ max: 40 });
                const map = new Map([['a', 1]]);
                const cyclic = {};
                cyclic.self = cyclic;
                const deep = { value: internals.deep(70) };
                const hidden = { a: 1 };
                Object.defineProperty(hidden, 'b', { value: 2, enumerable: false });
                const symbolic = { a: 1, [Symbol('b')]: 2 };
                const sparse = [1];
                sparse.length = 2;
                const hiddenArray = [1];
                Object.defineProperty(hiddenArray, 'b', { value: 2, enumerable: false });
                const symbolicArray = [1];
                symbolicArray[Symbol('b')] = 2;
                const empty = Object.create(null);
                empty.a = 1;

                cache.set('map', map);
                cache.set('cyclic', cyclic);
                cache.set('deep', deep);
                cache.set('hidden', hidden);
                cache.set('symbolic', symbolic);
                cache.set('sparse', sparse);
                cache.set('hidden array', hiddenArray);
                cache.set('symbolic array', symbolicArray);
                cache.set('nested map', { map: new Map([['a', 1]]) });
                cache.set('array map', [new Map([['a', 1]])]);
                cache.set('null prototype', empty);

                const cloned = cache.get('map');
                expect(cloned).to.equal(new Map([['a', 1]]));

                const clonedCyclic = cache.get('cyclic');
                expect(clonedCyclic.self).to.equal(clonedCyclic);

                expect(cache.get('deep')).to.equal(deep);
                expect(cache.get('hidden')).to.equal(hidden);
                expect(cache.get('symbolic')).to.equal(symbolic);
                expect(cache.get('sparse')).to.equal(sparse);
                expect(cache.get('hidden array')).to.equal(hiddenArray);
                expect(cache.get('symbolic array')).to.equal(symbolicArray);
                expect(cache.get('nested map')).to.equal({ map: new Map([['a', 1]]) });
                expect(cache.get('array map')).to.equal([new Map([['a', 1]])]);

                const clonedEmpty = cache.get('null prototype');
                expect(Object.getPrototypeOf(clonedEmpty)).to.equal(null);
                expect(clonedEmpty.a).to.equal(1);
            });

            it('handles missing entry nodes', () => {

                const cache = Joi.cache.provision({ max: 10 });
                cache.setEntry(1);
                expect(cache.getEntry(1)).to.not.exist();
            });
        });

        describe('Joi.cache', () => {

            it('generates cache with default max', () => {

                const cache = Joi.cache.provision();
                for (let i = 0; i < 1020; ++i) {
                    cache.set(i, i + 10);
                    expect(cache.get(i)).to.equal(i + 10);
                }

                expect(cache).to.have.length(1000);
            });

            it('errors on invalid max option', () => {

                expect(() => Joi.cache.provision({ max: null })).to.throw('Invalid max cache size');
                expect(() => Joi.cache.provision({ max: Infinity })).to.throw('Invalid max cache size');
                expect(() => Joi.cache.provision({ max: -1 })).to.throw('Invalid max cache size');
                expect(() => Joi.cache.provision({ max: 0 })).to.throw('Invalid max cache size');
            });
        });
    });
});

'use strict';

const Joi = require('..');


const internals = {
    contents: 500,
    rounds: 8,
    max: 1000
};


internals.schema = function () {

    return Joi.object({
        orderId: Joi.string().guid().required(),
        customerId: Joi.string().required(),
        currency: Joi.string().valid('USD', 'EUR', 'CNY', 'JPY').required(),
        amount: Joi.number().positive().required(),
        items: Joi.array().items(Joi.object({
            sku: Joi.string().required(),
            qty: Joi.number().integer().min(1).required(),
            price: Joi.number().positive().required()
        })).min(1).required(),
        address: Joi.object({
            line1: Joi.string().required(),
            city: Joi.string().required(),
            country: Joi.string().length(2).required(),
            zip: Joi.string().required()
        }).required(),
        createdAt: Joi.string().isoDate().required()
    }).unknown(false);
};


internals.bodies = function () {

    const bodies = [];
    for (let i = 0; i < internals.contents; ++i) {
        bodies.push({
            orderId: `00000000-0000-0000-0000-${String(i).padStart(12, '0')}`,
            customerId: `customer-${i}`,
            currency: ['USD', 'EUR', 'CNY', 'JPY'][i % 4],
            amount: i % 1000 + 1.25,
            items: [
                { sku: `SKU-${i % 50}`, qty: i % 5 + 1, price: 9.99 + i % 10 },
                { sku: `ALT-${i % 20}`, qty: 1, price: 1.5 }
            ],
            address: {
                line1: `Line ${i}`,
                city: `City ${i % 30}`,
                country: 'US',
                zip: String(10000 + i % 100)
            },
            createdAt: '2025-01-01T00:00:00.000Z'
        });
    }

    return bodies;
};


internals.fresh = function (bodies) {

    return bodies.map((body) => JSON.parse(JSON.stringify(body)));
};


internals.samples = function (bodies) {

    const samples = [];
    for (let i = 0; i < internals.rounds; ++i) {
        samples.push(...internals.fresh(bodies));
    }

    return samples;
};


internals.measure = function (schema, samples) {

    const start = process.hrtime.bigint();
    for (const body of samples) {
        schema.validate(body);
    }

    return Number(process.hrtime.bigint() - start) / 1000;
};


internals.memory = function (bodies) {

    if (typeof global.gc !== 'function') {
        return null;
    }

    const baseline = () => {

        global.gc();
        global.gc();
        return process.memoryUsage().heapUsed;
    };

    let before = baseline();
    const input = (() => {

        const held = internals.fresh(bodies);
        const used = baseline() - before;
        held.length = 0;
        return used;
    })();

    before = baseline();
    const cache = Joi.cache.provision({ max: internals.max });
    const cached = internals.schema().cache(cache);
    for (const body of internals.fresh(bodies)) {
        cached.validate(body);
    }

    const cacheMemory = baseline() - before;
    return {
        input,
        cache: cacheMemory,
        heap: before,
        heapGrowth: `${(cacheMemory / before * 100).toFixed(2)} %`,
        entries: cache.length
    };
};


const bodies = internals.bodies();
const uncached = internals.schema();
const cache = Joi.cache.provision({ max: internals.max });
const cached = internals.schema().cache(cache);
const uncachedSamples = internals.samples(bodies);
const cachedSamples = internals.samples(bodies);

// Warm both paths

internals.measure(uncached, uncachedSamples.slice(0, internals.contents));
internals.measure(cached, cachedSamples.slice(0, internals.contents));
internals.measure(uncached, uncachedSamples.slice(0, internals.contents));
internals.measure(cached, cachedSamples.slice(0, internals.contents));

let lookups = 0;
let hits = 0;
const getEntry = cache.getEntry.bind(cache);
cache.getEntry = function (key) {

    ++lookups;
    const found = getEntry(key);
    if (found) {
        ++hits;
    }

    return found;
};

if (typeof global.gc === 'function') {
    global.gc();
}

const uncachedUs = internals.measure(uncached, uncachedSamples);

if (typeof global.gc === 'function') {
    global.gc();
}

const cachedUs = internals.measure(cached, cachedSamples);
const ratio = cachedUs / uncachedUs;
const hitRate = lookups ? hits / lookups : 0;

const result = {
    contents: internals.contents,
    entries: cache.length,
    lookups,
    hits,
    hitRate: `${(hitRate * 100).toFixed(2)} %`,
    uncachedMs: (uncachedUs / 1000).toFixed(2),
    cachedMs: (cachedUs / 1000).toFixed(2),
    ratio: `${(ratio * 100).toFixed(2)} %`,
    memory: internals.memory(bodies)
};

console.log(JSON.stringify(result, null, 2));

if (ratio >= 0.7) {
    console.error(`Cached validation is ${(ratio * 100).toFixed(2)}% of uncached time (target: < 70%)`);
    process.exitCode = 1;
}

if (hitRate < 0.9) {
    console.error(`Cache hit rate is ${(hitRate * 100).toFixed(2)}% (target: >= 90%)`);
    process.exitCode = 1;
}

if (result.memory &&
    parseFloat(result.memory.heapGrowth) >= 20) {

    console.error(`Cache heap growth is ${result.memory.heapGrowth} (target: < 20%)`);
    process.exitCode = 1;
}

/**
 * @file mobilyze-lite-moonlit/logger.js
 * @description Structured logger isolated under MobilyzeMoonlit namespace.
 */

'use strict';

const PREFIX = 'MobilyzeMoonlit';

let _verbose = false;

function _emit(level, module, event, data) {
    const entry = {
        timestamp: new Date().toISOString(),
        extension: PREFIX,
        module: module.toUpperCase(),
        event,
        data,
    };

    // eslint-disable-next-line no-console
    console[level](`[${PREFIX}:${entry.module}] ${event}`, entry);
}

export function setVerbose(value) {
    _verbose = !!value;
}

export function log(module, event, data = {}) {
    if (!_verbose) return;
    _emit('log', module, event, data);
}

export function warn(module, event, data = {}) {
    _emit('warn', module, event, data);
}

export function error(module, event, data = {}) {
    _emit('error', module, event, data);
}

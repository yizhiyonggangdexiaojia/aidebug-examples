'use strict';

rpc.exports = {
    add(left, right) { return left + right; },
    echo(value) { return value; },
    pid() { return Process.id; },
    emit() { send({ example: 'rpc-message', pid: Process.id }); }
};

send({ example: 'rpc-ready', pid: Process.id });

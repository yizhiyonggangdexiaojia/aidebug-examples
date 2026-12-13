#!/usr/bin/env node
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { Session } = require('aidebug');

async function main() {
    const argv = process.argv.slice(2);
    const index = argv.indexOf('--serial');
    if (index < 0 || !argv[index + 1]) {
        throw new Error('usage: node clients/node-rpc.js --serial SERIAL [--attach]');
    }
    const session = new Session({
        serial: argv[index + 1],
        process: 'dev.aidebug.examples.demo',
        mode: argv.includes('--attach') ? 'attach' : 'spawn'
    });
    let received = false;
    try {
        const info = await session.open();
        console.log('Session:', info.pid, info.state);
        const source = fs.readFileSync(path.join(__dirname, '../scripts/06-rpc.js'), 'utf8');
        const script = await session.createScript(source, 'rpc-example');
        script.on('message', message => {
            if (message.type === 'error') console.error('Script error:', message);
            if (message.type === 'send') {
                console.log('Message:', message.payload);
                if (message.payload.example === 'rpc-message') received = true;
            }
        });
        await script.load();
        if (session.state === 'paused') await session.resume();
        const value = await script.exports.add(7, 5);
        assert.equal(value, 12);
        assert.equal(await script.exports.echo('hello'), 'hello');
        assert.equal(await script.exports.pid(), session.pid);
        await script.exports.emit();
        const deadline = Date.now() + 5000;
        while (!received && Date.now() < deadline)
            await new Promise(resolve => setTimeout(resolve, 50));
        assert.ok(received, 'RPC message was not received');
        console.log('add(7, 5) =', value);
        await script.unload();
        await script.remove();
        console.log('RPC round-trip complete');
    } finally {
        await session.close();
    }
}

main().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
});

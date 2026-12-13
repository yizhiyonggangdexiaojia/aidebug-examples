'use strict';

const modules = Process.enumerateModules();
send({
    example: 'process',
    pid: Process.id,
    architecture: Process.arch,
    pointerSize: Process.pointerSize,
    modules: modules.slice(0, 5).map(module => ({
        name: module.name,
        base: module.base.toString(),
        size: module.size
    }))
});

rpc.exports = {
    pid() { return Process.id; },
    modules() { return Process.enumerateModules().map(module => module.name); }
};

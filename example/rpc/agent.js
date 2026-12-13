/// <reference path="../../types/runtime.d.ts" />
'use strict';

// 在 Android 目标进程中运行；两个电脑端客户端共用这份导出。
rpc.exports = {
    add(left, right) { return left + right; },
    echo(value) { return value; },
    pid() { return Process.id; },
    emit() { console.log('rpc-message', Process.id); }
};

console.log('rpc-ready', Process.id);

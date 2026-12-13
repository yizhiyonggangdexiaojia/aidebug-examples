/// <reference path="../../types/runtime.d.ts" />
'use strict';

// 此函数在独立的 root 进程中执行。
globalThis.listTmp = function () {
    const result = Root.exec('ls /data/local/tmp');
    if (result.code !== 0) {
        throw new Error('ls /data/local/tmp failed (' + result.code + '): ' + result.output);
    }
    console.log(result.output); // root 端写入服务日志。
    return result.output;
};

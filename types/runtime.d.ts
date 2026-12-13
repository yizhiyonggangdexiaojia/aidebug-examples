/// <reference path="./aidebug.d.ts" />

/** 在目标进程中导出的同步 RPC 函数，由电脑端 Script.exports 调用。 */
declare const rpc: {
    exports: Record<string, (...args: any[]) => any>;
};

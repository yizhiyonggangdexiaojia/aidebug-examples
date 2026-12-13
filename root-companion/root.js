/// <reference path="../types/runtime.d.ts" />
'use strict';

// 此文件在独立的 root 进程中运行；模块和指针也属于该进程。
const getpid = new NativeFunction(
    Module.getExportByName('libc.so', 'getpid'), 'int', []);
const getuid = new NativeFunction(
    Module.getExportByName('libc.so', 'getuid'), 'uint', []);
const strlen = new NativeFunction(
    Module.getExportByName('libc.so', 'strlen'), 'ulong', ['pointer']);
let sequence = 0;

globalThis.rootIdentity = function () {
    const text = Memory.allocUtf8String('root-native');
    try {
        return {
            pid: Root.pid,
            uid: Root.uid,
            nativePid: getpid(),
            nativeUid: getuid(),
            nativeLength: Number(strlen(text)),
            sequence: ++sequence
        };
    } finally {
        Memory.free(text);
    }
};

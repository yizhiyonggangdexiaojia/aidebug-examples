'use strict';

globalThis.rootIdentity = function () {
    const getpid = new NativeFunction(
        Module.getExportByName('libc.so', 'getpid'), 'int', []);
    return { uid: Root.uid, pid: Root.pid, nativePid: getpid() };
};

/// <reference path="../types/runtime.d.ts" />
'use strict';

(function () {
    const androidLogPrint = new NativeFunction(
        Module.getExportByName('liblog.so', '__android_log_print'),
        'int', ['int', 'pointer', 'pointer', 'pointer']);
    const tag = Memory.allocUtf8String('aidebug-root-companion');
    const format = Memory.allocUtf8String('%s');

    function log(value) {
        const text = Memory.allocUtf8String(JSON.stringify(value));
        try {
            androidLogPrint(4, tag, format, text);
        } finally {
            Memory.free(text);
        }
        console.log({ example: 'root-companion', value: value });
    }

    // 每次连接创建独立的 root 进程；root.js 在 execJS 前完成初始化。
    const companion = connectCompanion();
    const rootPid = companion.pid;
    try {
        const first = companion.execJS('rootIdentity()');
        const second = companion.execJS('rootIdentity()');
        const shell = companion.execJS("Root.exec('id -u')");
        if (shell.code !== 0) throw new Error('id -u failed: ' + shell.output);

        const status = companion.execJS(`(() => {
            const file = Root.open('/proc/self/status', 'r');
            try {
                return file.readText(512);
            } finally {
                file.close();
            }
        })()`);
        if (first.uid !== 0 || first.nativeUid !== 0 ||
            first.pid !== rootPid || first.nativePid !== rootPid ||
            second.pid !== rootPid || second.sequence !== first.sequence + 1) {
            throw new Error('Root identity or connection state mismatch');
        }
        log({ targetPid: Process.id, first: first, second: second,
              shell: shell, rootStatus: status });
    } finally {
        // 等待对端退出、服务回收和通信 FD 关闭后才返回。
        companion.close();
        log({ rootPid: rootPid, closed: companion.closed, fd: companion.fd });
    }
})();

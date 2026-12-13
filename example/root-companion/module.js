/// <reference path="../../types/runtime.d.ts" />
'use strict';

(function () {
    // root.js 初始化完成后，listTmp() 在本次独立 root 进程中执行。
    const companion = connectCompanion();
    try {
        console.log(companion.execJS('listTmp()'));
    } finally {
        // 等待对端退出、服务回收和通信 FD 关闭后才返回。
        companion.close();
    }
})();

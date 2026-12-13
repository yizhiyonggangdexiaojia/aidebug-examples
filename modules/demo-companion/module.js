'use strict';

function identity() {
    const companion = connectCompanion();
    try {
        return companion.execJS('rootIdentity()');
    } finally {
        // 调用完成后显式关闭连接，让本次独立 root 进程退出。
        companion.close();
    }
}

const startupRoot = identity();
rpc.exports = { info() { return { root: startupRoot, targetPid: Process.id }; } };
send({ example: 'companion', root: startupRoot, targetPid: Process.id });

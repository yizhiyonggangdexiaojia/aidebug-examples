'use strict';

let add;
Java.performNow(function () {
    // 系统 Activity 已存在；进入 onCreate 时演示类及其 Native 库已初始化。
    Java.use('android.app.Activity').onCreate.overload('android.os.Bundle').attach({
        onEnter() {
            if (add) return;
            const address = Module.getExportByName('libaidebug_demo.so', 'demo_add');
            add = new NativeFunction(address, 'int', ['int', 'int']);
            send({ example: 'native-call', address: address.toString(), result: add(7, 5) });
        }
    });
});

rpc.exports = {
    add(left, right) {
        if (!add) throw new Error('Activity 尚未创建，请使用默认 spawn 方式运行示例');
        return add(left, right);
    }
};

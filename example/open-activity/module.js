/// <reference path="../../types/runtime.d.ts" />
'use strict';

(function () {
    // 沿用 aidebug 的 open-activity-hook：先启用 TextShadow，再安装两个 Hook。
    TextShadow.enable();

    const androidLogPrint = new NativeFunction(
        Module.getExportByName('liblog.so', '__android_log_print'),
        'int', ['int', 'pointer', 'pointer', 'pointer']);
    const tag = Memory.allocUtf8String('aidebug-open-activity');
    const format = Memory.allocUtf8String('%s');

    function log(message) {
        const text = Memory.allocUtf8String(message);
        try {
            androidLogPrint(4, tag, format, text);
        } finally {
            Memory.free(text);
        }
        console.log({ example: 'open-activity', message: message });
    }

    Interceptor.attach(Module.getExportByName('libc.so', 'open'), {
        onEnter: function (args) {
            this.path = args[0].isNull() ? null : args[0].readCString();
            this.flags = args[1].toInt32();
        },
        onLeave: function (retval) {
            log('open("' + this.path + '", ' + this.flags + ') = ' + retval.toInt32());
        }
    });

    // Activity 是系统类，spawn 阶段可直接安装，无需等 App 的 ClassLoader。
    Java.performNow(function () {
        const Activity = Java.use('android.app.Activity');
        Activity.onCreate.overload('android.os.Bundle').attach({
            onEnter: function () {
                const activityClass = this.receiver.getClass();
                try {
                    log('Activity.onCreate: ' + activityClass.getName());
                } finally {
                    activityClass.$dispose();
                }
            }
        });
    });

    log('Hooks installed: libc.so!open, Activity.onCreate(Bundle), textShadow=on');
})();

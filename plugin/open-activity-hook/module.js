/// <reference path="../../types/runtime.d.ts" />
'use strict';

(function () {
    // 必须在创建 Native 和 Java Hook 前启用；失败时直接报告加载错误。
    TextShadow.enable(true);

    const androidLogPrint = new NativeFunction(
        Module.getExportByName('liblog.so', '__android_log_print'),
        'int', ['int', 'pointer', 'pointer', 'pointer']);
    const logTag = Memory.allocUtf8String('testaidebug');
    const logFormat = Memory.allocUtf8String('%s');

    function log(message) {
        const text = Memory.allocUtf8String(message);
        try {
            androidLogPrint(4, logTag, logFormat, text);
        } finally {
            Memory.free(text);
        }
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

    // Activity 是系统类，可立即安装，不等待应用 ClassLoader 初始化。
    Java.performNow(function () {
        const Activity = Java.use('android.app.Activity');
        const Toast = Java.use('android.widget.Toast');
        Activity.onCreate.overload('android.os.Bundle').attach({
            onEnter: function () {
                const activityClass = this.receiver.getClass();
                try {
                    const message = 'Activity.onCreate: ' + activityClass.getName();
                    log(message);
                    const toast = Toast.makeText.overload(
                        'android.content.Context', 'java.lang.CharSequence', 'int'
                    )(this.receiver, message, 0); // Toast.LENGTH_SHORT
                    try {
                        toast.show();
                    } finally {
                        toast.$dispose();
                    }
                } finally {
                    activityClass.$dispose();
                }
            }
        });
    });

    log('Hooks installed: libc.so!open, Activity.onCreate(Bundle), textShadow=on');
})();

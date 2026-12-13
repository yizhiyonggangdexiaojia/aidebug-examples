'use strict';

Java.performNow(function () {
    Java.use('android.app.Activity').onCreate.overload('android.os.Bundle').attach({
        onEnter() {
            send({ example: 'persistent-observer', event: 'Activity.onCreate', pid: Process.id });
        }
    });
});

rpc.exports = { pid() { return Process.id; } };

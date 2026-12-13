'use strict';

let calls = 0;
let hooks = [];
function install() {
    if (hooks.length) return { hooks: hooks.length };
    Java.performNow(function () {
        const Demo = Java.use('dev.aidebug.examples.demo.MainActivity');
        hooks = Demo.javaAdd.overload('int', 'int').attach({
            // Java onEnter 接收展开后的参数；Native onEnter 接收指针数组。
            onEnter(left, right) {
                send({ example: 'java-enter', left, right });
            },
            onLeave(original, args) {
                const replacement = original + 100;
                calls++;
                send({
                    example: 'java-hook',
                    left: args[0],
                    right: args[1],
                    original,
                    replacement
                });
                return replacement;
            }
        });
    });
    if (!hooks.length) throw new Error('Java hook was not installed');
    send({ example: 'java-hook-ready' });
    return { hooks: hooks.length };
}

rpc.exports = { install, calls() { return calls; } };
send({ example: 'java-hook-script-ready', next: 'App 启动后调用 script.exports.install()' });

'use strict';

let calls = 0;
let hook = 0;
function install() {
    if (hook) return { id: hook };
    const address = Module.getExportByName('libaidebug_demo.so', 'demo_add');
    hook = Interceptor.attach(address, {
        onEnter(args) {
            this.left = args[0].toInt32();
            this.right = args[1].toInt32();
        },
        onLeave(retval) {
            const original = retval.toInt32();
            const replacement = original + 100;
            retval.replace(replacement);
            calls++;
            send({
                example: 'native-hook',
                left: this.left,
                right: this.right,
                original,
                replacement
            });
        }
    });
    if (!hook) throw new Error('Native hook was not installed');
    send({ example: 'native-hook-ready', address: address.toString() });
    return { id: hook, address: address.toString() };
}

rpc.exports = { install, calls() { return calls; } };
send({ example: 'native-hook-script-ready', next: 'App 启动后调用 script.exports.install()' });

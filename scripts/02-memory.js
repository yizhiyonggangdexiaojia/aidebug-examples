'use strict';

const text = Memory.allocUtf8String('Hello from aidebug');
const number = Memory.alloc(4);
try {
    number.writeU32(42);
    send({
        example: 'memory',
        text: text.readUtf8String(),
        value: number.readU32(),
        address: number.toString()
    });
} finally {
    // 这些内存由本脚本分配；不释放从目标进程借来的地址。
    Memory.free(number);
    Memory.free(text);
}

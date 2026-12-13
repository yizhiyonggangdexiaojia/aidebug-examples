/// <reference path="../../types/runtime.d.ts" />
'use strict';

// 只在独立 root companion 中进入 App 的既有命名空间，不修改 App 凭据。
globalThis.mountSu = function (pid) {
    if (!Number.isSafeInteger(pid) || pid <= 1) throw new Error('invalid target PID');
    const native = (name, result, args) => new NativeFunction(
        Module.getExportByName('libc.so', name), result, args);
    const open = native('open', 'int', ['pointer', 'int']);
    const close = native('close', 'int', ['int']);
    const unshare = native('unshare', 'int', ['int']);
    const setns = native('setns', 'int', ['int', 'int']);
    const mount = native('mount', 'int', ['pointer', 'pointer', 'pointer', 'ulong', 'pointer']);
    const umount = native('umount2', 'int', ['pointer', 'int']);
    const mkdir = native('mkdir', 'int', ['pointer', 'uint']);
    const errno = native('__errno', 'pointer', []);
    const CLONE_NEWNS = 0x20000, CLONE_FS = 0x200, O_CLOEXEC = 0x80000;
    const MS_RDONLY = 1, MS_NOSUID = 2, MS_NODEV = 4, MS_REC = 16384, MS_PRIVATE = 262144;
    const root = Root.moduleDir + '/mount';
    const quote = value => "'" + String(value).replace(/'/g, "'\\''") + "'";
    function strings(fn, ...values) {
        const pointers = values.map(value => value === null ? ptr(0) : Memory.allocUtf8String(value));
        try { return fn(...pointers); }
        finally { pointers.forEach(p => { if (!p.isNull()) Memory.free(p); }); }
    }
    function check(value, operation) {
        if (value < 0) throw new Error(operation + ': errno=' + errno().readS32());
        return value;
    }
    function mountAt(source, target, type, flags, options) {
        strings((s, t, f, o) => check(mount(s, t, f, BigInt(flags), o), 'mount ' + target),
            source, target, type, options);
    }
    function exec(command) {
        const result = Root.exec(command, 5000);
        if (result.code) throw new Error('mount command (' + result.code + '): ' + result.output.trim());
        return result.output;
    }
    const original = strings(p => check(open(p, O_CLOEXEC), 'open original namespace'), '/proc/self/ns/mnt');
    let target = -1, entered = false, tmpfs = false, overlay = false;
    try {
        // 持有 FD 避免 PID 复用；批量读取 namespace，拒绝修改其他进程共享的视图。
        target = strings(p => check(open(p, O_CLOEXEC), 'open target namespace'), '/proc/' + pid + '/ns/mnt');
        exec(`set -eu
uid=$(awk '/^Uid:/ {print $2}' /proc/${pid}/status)
[ "$uid" -ge 10000 ] || { echo 'target is not an ordinary App UID'; exit 1; }
ns=$(readlink /proc/${Root.pid}/fd/${target})
count=$(readlink /proc/[0-9]*/ns/mnt 2>/dev/null | grep -Fxc "$ns" || true)
[ "$count" = 1 ] || { echo "mount namespace has $count process owners"; exit 1; }
[ -x /data/adb/su ]`);
        check(unshare(CLONE_FS), 'unshare companion filesystem state');
        check(setns(target, CLONE_NEWNS), 'enter target namespace');
        entered = true;
        // 同一 App 重载插件后复用已存在、内容一致的挂载。
        const existing = Root.exec("if grep -q ' /system/bin .* - overlay root-manager ' /proc/self/mountinfo; then cmp /data/adb/su /system/bin/su; else exit 42; fi");
        if (existing.code === 0) return true;
        if (existing.code !== 42) throw new Error('existing su mount differs: ' + existing.output.trim());
        mountAt(null, '/', null, MS_PRIVATE | MS_REC, null);
        // 文件标签与文件系统标签分开设置；Pixel 的策略不允许 system_file 自关联。
        mountAt('root-manager', root, 'tmpfs', MS_NOSUID | MS_NODEV,
            'size=1m,mode=0755,context=u:object_r:system_file:s0,fscontext=u:object_r:tmpfs:s0');
        tmpfs = true;
        strings(p => check(mkdir(p, 0o755), 'mkdir overlay layer'), root + '/bin');
        // 临时层与合并视图都使用 system_file 标签，覆盖 linker 的 RELRO/mprotect 重检。
        // 复制文件，避免 bind 后继承源文件的 ksu_file 标签。
        exec('cp /data/adb/su ' + quote(root + '/bin/su') +
            ' && chmod 0755 ' + quote(root + '/bin') + ' ' + quote(root + '/bin/su'));
        mountAt('root-manager', '/system/bin', 'overlay', MS_RDONLY,
            'lowerdir=' + root + '/bin:/system/bin,context=u:object_r:system_file:s0,fscontext=u:object_r:rootfs:s0');
        overlay = true;
        exec('cmp /data/adb/su /system/bin/su');
        return true;
    } catch (error) {
        // 仅回收本次创建的挂载；目标 App 的 UID 和环境从未改变。
        const failures = [];
        if (overlay && strings(p => umount(p, 2), '/system/bin') < 0) failures.push('overlay errno=' + errno().readS32());
        if (tmpfs && strings(p => umount(p, 2), root) < 0) failures.push('tmpfs errno=' + errno().readS32());
        if (failures.length) throw new Error(String(error) + '; rollback: ' + failures.join(', '));
        throw error;
    } finally {
        const restored = !entered || setns(original, CLONE_NEWNS) === 0;
        if (target >= 0) close(target);
        close(original);
        if (!restored) throw new Error('restore companion namespace failed');
    }
};

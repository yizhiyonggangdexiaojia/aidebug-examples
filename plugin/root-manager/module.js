/// <reference path="../../types/runtime.d.ts" />
'use strict';

(function () {
    let mounted = false, failure = null;
    rpc.exports = { status() { return { mounted, error: failure }; } };
    // spawn 加载在 setArgV0 返回前同步完成，先挂载再让应用启动自己的 shell。
    // 不依赖 Java/Activity；晚 attach 仍由 mountSu 检查命名空间是否独占。
    let companion;
    try {
        companion = connectCompanion();
        companion.execJS('mountSu(' + Process.id + ')', 5000);
        mounted = true;
        console.log('[root-manager] module load: /system/bin/su mounted; App UID unchanged');
    } catch (error) {
        failure = String(error);
        console.error('[root-manager] ' + failure);
    } finally {
        if (companion) companion.close();
    }
})();

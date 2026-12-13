/// <reference path="../../types/runtime.d.ts" />
'use strict';

(function () {
    let mounted = false, failure = null;
    rpc.exports = { status() { return { mounted, error: failure }; } };
    // 只安装普通 Java Hook；不启用 TextShadow，不修改 App 凭据或环境。
    Java.performNow(function () {
        Java.use('android.app.Activity').onCreate.attach({
            onLeave() {
                if (mounted) return;
                let companion;
                try {
                    companion = connectCompanion();
                    companion.execJS('mountSu(' + Process.id + ')', 5000);
                    mounted = true;
                    failure = null;
                    console.log('[root-manager] Activity.onCreate: /system/bin/su mounted; App UID unchanged');
                } catch (error) {
                    failure = String(error);
                    console.error('[root-manager] ' + failure);
                } finally {
                    if (companion) companion.close();
                }
            }
        });
    });
})();

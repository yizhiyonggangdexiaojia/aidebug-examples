/// <reference path="../../types/runtime.d.ts" />
'use strict';
/*
 * Hide My App List — aidebug 模块
 *
 * 在 system_server 内挂接 AppsFilter（Android 13+ 为 AppsFilterImpl），
 * 按调用方 UID 与目标包名强制 shouldFilterApplication() 返回 true，
 * 同时过滤 PackageManager 的安装列表返回值，覆盖 attach 前已编译/内联的调用路径。
 * 单应用 aggressiveFilter 开关另行过滤 applyPostResolutionFilter 的 Intent 解析结果。
 *
 * 配置（aidebug module config hide-my-app-list --set '{...}'）：
 *   {
 *     "rules": {
 *       "com.example.detector": ["com.example.root-tool", "com.example.fake-gps"],
 *       "com.example.reporter": {
 *         "hide": ["com.example.secret"], "all": false, "aggressiveFilter": true
 *       },
 *       "*": { "hide": "*", "all": true }
 *     },
 *     "exempt": ["com.android.webview"],
 *     "verbose": false
 *   }
 *
 *   - 规则键是调用方包名；"*" 表示所有第三方应用。
 *   - 值为数组或 { "hide": [...] } 时按包名精确隐藏。
 *   - "hide": "*" 或 "all": true 时隐藏所有第三方应用（保留 exempt 与系统包）。
 *   - aggressiveFilter 默认 false；开启后从 Intent 解析结果中移除隐藏应用。
 *   - verbose 为 true 时通过 console.log 输出命中记录（默认限流）。
 */

(function () {
    var CONFIG = (typeof __MODULE_CONFIG__ !== 'undefined' && __MODULE_CONFIG__) || {};
    var MODULE_ID = typeof __MODULE_ID__ !== 'undefined' ? __MODULE_ID__ : 'hide-my-app-list';
    var SYSTEM_UID = 1000;
    var FIRST_APPLICATION_UID = 10000;
    var CACHE_TTL = 15000;
    var LOG_LIMIT = 40;

    var rules = Object.create(null);
    var exempt = Object.create(null);
    var verbose = CONFIG.verbose === true;
    var uidCache = new Map();
    var computerLookup = null;
    var packageReaders = Object.create(null);
    var handles = [];
    var logCount = 0;
    var stats = { filtered: 0, calls: 0, listCalls: 0, intentCalls: 0,
                  intentFiltered: 0, intentHooks: 0, errors: 0 };
    var Binder = null;
    var queryFilter = null;
    var directFilter = false;

    function loadQueryFilter() {
        if (typeof __HMA_JAVA_HELPER__ === 'undefined' || verbose) return null;
        var payload = __HMA_JAVA_HELPER__;
        var klass;
        try {
            klass = Java.use(payload.name);
            // Java.use 延迟解析；必须在这里验证类已加载，再决定是否创建 ClassLoader。
            void klass.class;
        }
        catch (_) {
            var bytes = null, buffer = null, parent = null, loader = null;
            try {
                bytes = Java.use('android.util.Base64').decode.overload('java.lang.String', 'int')(payload.dex, 0);
                buffer = Java.use('java.nio.ByteBuffer').wrap.overload('byte[]')(bytes);
                parent = Java.use('java.lang.ClassLoader').getSystemClassLoader();
                loader = Java.use('dalvik.system.InMemoryDexClassLoader').$new(buffer, parent);
                klass = Java.ClassFactory.get(loader).use(payload.name);
            } finally {
                dispose(loader);
                dispose(parent);
                dispose(buffer);
                dispose(bytes);
            }
        }
        return klass.$new(JSON.stringify({ rules: rules, exempt: Object.keys(exempt) }));
    }

    function log(message) {
        console.log('[' + MODULE_ID + '] ' + message);
    }

    function normalizeRules(input) {
        var table = Object.create(null);
        if (!input || typeof input !== 'object') return table;
        Object.keys(input).forEach(function (caller) {
            var value = input[caller];
            var rule = { hide: Object.create(null), all: false, aggressiveFilter: false };
            function add(name) {
                if (typeof name === 'string' && name) rule.hide[name] = true;
            }
            if (Array.isArray(value)) {
                value.forEach(add);
            } else if (typeof value === 'string') {
                if (value === '*') rule.all = true;
                else add(value);
            } else if (value && typeof value === 'object') {
                if (Array.isArray(value.hide)) value.hide.forEach(add);
                else if (value.hide === '*') rule.all = true;
                else add(value.hide);
                if (value.all === true) rule.all = true;
                rule.aggressiveFilter = value.aggressiveFilter === true;
            }
            table[caller] = rule;
        });
        return table;
    }

    rules = normalizeRules(CONFIG.rules || CONFIG.apps);
    (Array.isArray(CONFIG.exempt) ? CONFIG.exempt : []).forEach(function (name) {
        if (typeof name === 'string') exempt[name] = true;
    });

    var loadedRules = Object.keys(rules).length;
    if (!loadedRules) {
        log('没有配置任何 rules；模块保持加载但不拦截。');
        return;
    }
    log('已加载 ' + loadedRules + ' 条规则。');

    /* ---------- Java 辅助 ---------- */

    var ReflectArray = null;
    function reflectArray() {
        if (!ReflectArray) ReflectArray = Java.use('java.lang.reflect.Array');
        return ReflectArray;
    }

    function dispose(value) {
        if (value && typeof value.$dispose === 'function') value.$dispose();
    }

    function fieldValue(object, name) {
        var field = object[name];
        return field && typeof field === 'object' && 'value' in field ? field.value : field;
    }

    function textOf(value) {
        if (value === null || value === undefined) return null;
        try {
            return typeof value === 'string' ? value : value.toString();
        } finally {
            dispose(value);
        }
    }

    /* 从 PackageStateInternal / PackageSetting 读取包名。
     * Android 13+ 使用 mName；更早版本使用 name；再回退到 getter。 */
    function packageNameOf(state) {
        if (!state) return null;
        var type = state.$className;
        var reader = type && packageReaders[type];
        if (reader) {
            var cachedName = reader(state);
            if (cachedName) return cachedName;
        }
        var names = ['mName', 'name'];
        for (var i = 0; i < names.length; i++) {
            try {
                var value = textOf(fieldValue(state, names[i]));
                if (value) {
                    if (type) packageReaders[type] = (function (name) {
                        return function (object) { return textOf(fieldValue(object, name)); };
                    })(names[i]);
                    return value;
                }
            } catch (_) { /* 字段不存在 */ }
        }
        try {
            var text = textOf(state.getPackageName());
            if (text) {
                if (type) packageReaders[type] = function (object) { return textOf(object.getPackageName()); };
                return text;
            }
        } catch (_) { /* 方法不存在 */ }
        var packages = ['mPkg', 'pkg'];
        for (var j = 0; j < packages.length; j++) {
            var pkg = null;
            try {
                pkg = fieldValue(state, packages[j]);
                if (pkg) {
                    var name = textOf(pkg.getPackageName());
                    if (name) return name;
                }
            } catch (_) { /* 字段不存在 */ }
            finally { dispose(pkg); }
        }
        var getter = null;
        try {
            getter = state.getPkg();
            if (getter) {
                var pkgName = textOf(getter.getPackageName());
                if (pkgName) return pkgName;
            }
        } catch (_) { /* 方法不存在 */ }
        finally { dispose(getter); }
        return null;
    }

    function stringsOf(array) {
        var result = [];
        if (!array) return result;
        try {
            var reflect = reflectArray();
            var length = Number(reflect.getLength(array));
            for (var i = 0; i < length; i++) {
                var item = textOf(reflect.get(array, i));
                if (item !== null) result.push(item);
            }
        } catch (_) { /* 不是数组或反射不可用 */ }
        finally { dispose(array); }
        return result;
    }

    function packagesForUid(computer, uid) {
        var cached = uidCache.get(uid);
        var now = Date.now();
        if (cached && now - cached.at < CACHE_TTL) return cached.packages;
        var packages = [];
        if (computer && computerLookup !== false) {
            try {
                packages = stringsOf(computer.getPackagesForUid(uid));
                computerLookup = true;
            } catch (_) {
                /* 该 ROM 的 snapshot 接口没有 getPackagesForUid，后续直接走 AppGlobals。 */
                computerLookup = false;
            }
        }
        if (!packages.length) {
            var manager = null;
            try {
                manager = Java.use('android.app.AppGlobals').getPackageManager();
                packages = stringsOf(manager.getPackagesForUid(uid));
            } catch (_) { /* 受保护接口不可用时放弃 */ }
            finally { dispose(manager); }
        }
        uidCache.set(uid, { at: now, packages: packages });
        return packages;
    }

    /* 系统包与框架组件不参与 "all" 隐藏，避免破坏目标应用的正常依赖。 */
    function isCorePackage(name) {
        return name === 'android' || name.indexOf('com.android.') === 0 ||
            name.indexOf('com.google.') === 0 || name.indexOf('android.') === 0;
    }

    function shouldHide(caller, target, isIntent) {
        if (!caller || !target || caller === target) return false;
        var rule = rules[caller] || rules['*'];
        if (!rule) return false;
        if (isIntent && !rule.aggressiveFilter) return false;
        if (rule.hide[target]) return true;
        if (!rule.all) return false;
        if (exempt[target] || isCorePackage(target)) return false;
        return true;
    }

    function report(caller, target, isIntent) {
        stats.filtered++;
        if (isIntent) stats.intentFiltered++;
        if (!verbose || logCount >= LOG_LIMIT) return;
        logCount++;
        console.log({ type: 'hide', caller: caller, target: target, intent: isIntent === true });
        if (logCount === LOG_LIMIT) log('命中日志达到上限，后续只计数。');
    }

    function onFilterLeave(retval, args, layout) {
        stats.calls++;
        if (retval === true) return undefined;
        try {
            var call = { uid: args[layout.uid] | 0,
                computer: layout.uid ? args[0] : null, target: args[layout.target] };
            if (call.uid === SYSTEM_UID || call.uid < FIRST_APPLICATION_UID) return undefined;
            if (queryFilter) {
                if (!queryFilter.filter(call.computer, call.uid, call.target)) return undefined;
                stats.filtered++;
                return true;
            }
            var callers = packagesForUid(call.computer, call.uid);
            if (!callers.some(function (caller) { return rules[caller] || rules['*']; }))
                return undefined;
            var target = packageNameOf(call.target);
            if (!target) return undefined;
            for (var i = 0; i < callers.length; i++) {
                if (shouldHide(callers[i], target)) {
                    report(callers[i], target);
                    return true;
                }
            }
        } catch (error) {
            stats.errors++;
            if (stats.errors <= 5) log('过滤异常：' + (error && error.message || error));
        }
        return undefined;
    }

    /* attach 时调用方可能已经内联 AppsFilter；在 Binder 返回列表前再次过滤，
     * 不改变 Binder 身份或系统包管理器的持久状态。 */
    function onListLeave(slice) {
        stats.listCalls++;
        if (!slice) return undefined;
        var list = null;
        try {
            if (queryFilter) {
                stats.filtered += Number(queryFilter.filterList(slice));
                return undefined;
            }
            var uid = Number(Binder.getCallingUid());
            if (uid < FIRST_APPLICATION_UID) return undefined;
            var callers = packagesForUid(null, uid);
            if (!callers.some(function (caller) { return rules[caller] || rules['*']; }))
                return undefined;
            list = slice.getList();
            for (var index = Number(list.size()) - 1; index >= 0; index--) {
                var item = list.get(index);
                try {
                    var target = item && item.packageName.value;
                    for (var callerIndex = 0; callerIndex < callers.length; callerIndex++) {
                        if (!shouldHide(callers[callerIndex], target)) continue;
                        var removed = list.remove.overload('int')(index);
                        if (removed) removed.$dispose();
                        report(callers[callerIndex], target);
                        break;
                    }
                } finally {
                    if (item) item.$dispose();
                }
            }
        } catch (error) {
            stats.errors++;
            if (stats.errors <= 5) log('列表过滤异常：' + (error && error.message || error));
        } finally {
            if (list) list.$dispose();
        }
        return undefined;
    }

    /* 与原版 HMA 的顺序一致：Activity、Service、Provider，再读 resolvePackageName。 */
    function resolvePackageName(info) {
        var fields = ['activityInfo', 'serviceInfo', 'providerInfo'];
        for (var i = 0; i < fields.length; i++) {
            var component = fieldValue(info, fields[i]);
            if (!component) continue;
            try {
                return textOf(fieldValue(component, 'packageName'));
            } finally {
                dispose(component);
            }
        }
        return textOf(fieldValue(info, 'resolvePackageName'));
    }

    /* callingUid 来自原方法第四个参数；此时 Binder 身份可能已被系统清除。 */
    function onIntentLeave(list, args) {
        stats.intentCalls++;
        if (!list) return undefined;
        try {
            var uid = Number(args[3]);
            if (uid < FIRST_APPLICATION_UID) return undefined;
            if (queryFilter) {
                var removed = Number(queryFilter.filterIntent(list, uid));
                stats.filtered += removed;
                stats.intentFiltered += removed;
                return undefined;
            }
            var callers = packagesForUid(null, uid);
            if (!callers.some(function (caller) {
                var rule = rules[caller] || rules['*'];
                return rule && rule.aggressiveFilter;
            })) return undefined;
            for (var index = Number(list.size()) - 1; index >= 0; index--) {
                var info = list.get(index);
                try {
                    var target = info && resolvePackageName(info);
                    for (var callerIndex = 0; callerIndex < callers.length; callerIndex++) {
                        if (!shouldHide(callers[callerIndex], target, true)) continue;
                        dispose(list.remove.overload('int')(index));
                        report(callers[callerIndex], target, true);
                        break;
                    }
                } finally {
                    dispose(info);
                }
            }
        } catch (error) {
            stats.errors++;
            if (stats.errors <= 5) log('意图过滤异常：' + (error && error.message || error));
        }
        /* list 与 args 是 Hook 借用的引用；仅释放 get/remove/字段读取产生的引用。 */
        return undefined;
    }

    function paramTypes(signature) {
        var body = signature.slice(1, signature.indexOf(')'));
        var types = [], i = 0;
        while (i < body.length) {
            var start = i;
            while (body[i] === '[') i++;
            if (body[i] === 'L') i = body.indexOf(';', i) + 1;
            else i++;
            types.push(body.slice(start, i));
        }
        return types;
    }

    function typeName(descriptor) {
        if (descriptor.length === 1) {
            return { Z: 'boolean', B: 'byte', C: 'char', S: 'short', I: 'int',
                     J: 'long', F: 'float', D: 'double', V: 'void' }[descriptor] || descriptor;
        }
        if (descriptor[0] === 'L') return descriptor.slice(1, -1).replace(/\//g, '.');
        return descriptor;
    }

    function hookClass(className) {
        var klass;
        try { klass = Java.use(className); } catch (error) {
            installErrors.push(className + ': ' + (error && error.message || error));
            return 0;
        }
        var group;
        try { group = klass.shouldFilterApplication; } catch (_) { return 0; }
        if (!group || !Array.isArray(group.overloads)) return 0;
        var installed = 0;
        group.overloads.forEach(function (overload) {
            if (!overload.signature.endsWith(')Z')) return;
            var types = paramTypes(overload.signature);
            if (types.length < 3) return;
            var layout = { uid: types.indexOf('I'), target: -1 };
            for (var i = types.length - 1; i > layout.uid; i--) {
                if (/PackageSetting;|PackageStateInternal;/.test(types[i])) {
                    layout.target = i;
                    break;
                }
            }
            if (layout.uid < 0 || layout.target < 0) return;
            attempts++;
            var selected;
            try { selected = group.overload.apply(null, types.map(typeName)); }
            catch (error) {
                installErrors.push(className + overload.signature + ': ' +
                    (error && error.message || error));
                log(className + '.' + overload.signature + ' 选择重载失败：' +
                    (error && error.message || error));
                return;
            }
            try {
                var ids;
                if (queryFilter && typeof selected.attachFilter === 'function') {
                    ids = layout.uid === 0 ?
                        selected.attachFilter(queryFilter, 'onFilterLegacy', ['result', layout.uid, layout.target]) :
                        selected.attachFilter(queryFilter, 'onFilter', ['result', 0, layout.uid, layout.target]);
                    directFilter = true;
                } else {
                    ids = selected.attach({ onLeave: function (retval, args) {
                        return onFilterLeave(retval, args, layout);
                    } });
                }
                handles = handles.concat(ids);
                installed++;
            } catch (error) {
                installErrors.push(className + overload.signature + ': ' +
                    (error && error.message || error));
                log(className + '.' + overload.signature + ' 挂接失败：' +
                    (error && error.message || error));
            }
        });
        return installed;
    }

    var installed = 0;
    var attempts = 0;
    var installErrors = [];
    Java.performNow(function () {
        Binder = Java.use('android.os.Binder');
        queryFilter = loadQueryFilter();
        installed += hookClass('com.android.server.pm.AppsFilterImpl');
        if (!installed) installed += hookClass('com.android.server.pm.AppsFilter');
        if (!installed) {
            if (attempts) {
                log('找到 ' + attempts + ' 个 shouldFilterApplication 重载，但全部挂接失败；' +
                    '请查看上方 ART 入口安装错误。');
            } else {
                log('未找到可挂接的 AppsFilter；当前进程可能不是 system_server。');
            }
            throw new Error('Hide My App List 未安装 AppsFilter Hook' +
                (installErrors.length ? '；' + installErrors.join('；') : ''));
        }
        log('已挂接 ' + installed + ' 个 shouldFilterApplication 重载。');
        var sdk = Number(Java.use('android.os.Build$VERSION').SDK_INT.value);
        /* Android 12/12L 的 Binder 列表入口仍在 PMS；Android 13 起拆到内部实现类。 */
        var managerName = sdk >= 33 ?
            'com.android.server.pm.PackageManagerService$IPackageManagerImpl' :
            'com.android.server.pm.PackageManagerService';
        var manager = Java.use(managerName);
        ['getInstalledPackages', 'getInstalledApplications'].forEach(function (method) {
            var ids = directFilter ? manager[method].attachFilter(queryFilter, 'onList', ['result']) :
                manager[method].attach({ onLeave: onListLeave });
            handles = handles.concat(ids);
            installed += ids.length;
        });
        log('已挂接 ' + managerName + ' 安装列表返回入口。');
        if (Object.keys(rules).some(function (caller) { return rules[caller].aggressiveFilter; })) {
            var className = sdk >= 33 ? 'com.android.server.pm.ComputerEngine' :
                sdk >= 31 ? 'com.android.server.pm.PackageManagerService$ComputerEngine' :
                'com.android.server.pm.PackageManagerService';
            var group = Java.use(className).applyPostResolutionFilter;
            group.overloads.forEach(function (overload) {
                var types = paramTypes(overload.signature);
                if (types[3] !== 'I' || !overload.signature.endsWith(')Ljava/util/List;')) return;
                var selected = group.overload.apply(null, types.map(typeName));
                var ids = directFilter ? selected.attachFilter(queryFilter, 'onIntent', ['result', 3]) :
                    selected.attach({ onLeave: onIntentLeave });
                handles = handles.concat(ids);
                stats.intentHooks += ids.length;
                installed += ids.length;
            });
            if (!stats.intentHooks)
                throw new Error('Hide My App List 未安装 applyPostResolutionFilter Hook');
            log('已挂接 ' + stats.intentHooks + ' 个 Intent 解析结果入口。');
        }
    });

    /* 供 jseval 查看状态：aidebug jseval -p system_server -e 'hideMyAppList.stats()' */
    globalThis.hideMyAppList = {
        stats: function () {
            var counters = directFilter ? JSON.parse(queryFilter.stats()) : stats;
            return { module: MODULE_ID, hooks: handles.length, installed: installed,
                     engine: directFilter ? 'java-direct' : queryFilter ? 'java-batch' : 'javascript',
                     rules: loadedRules, verbose: verbose,
                     filtered: counters.filtered, calls: counters.calls,
                     listCalls: counters.listCalls, intentCalls: counters.intentCalls,
                     intentFiltered: counters.intentFiltered, intentHooks: stats.intentHooks,
                     errors: counters.errors };
        },
        rules: function () { return Object.keys(rules); }
    };
})();

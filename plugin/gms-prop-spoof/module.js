/// <reference path="../../types/runtime.d.ts" />
'use strict';

// 算法基准：KOWX712/PlayIntegrityFix inject_s，fe32d5ba4df3eb57f88b9af43aa0036f7888c33d。
// 保留该版本的配置解析与私有映射机制；扩展 Vending 和版本属性的一致性覆盖。
(function () {
    const androidPrintLog = new NativeFunction(
        Module.getExportByName('liblog.so', '__android_log_print'),
        'int', ['int', 'pointer', 'pointer', 'pointer']);
    function withString(text, action) {
        const pointer = Memory.allocUtf8String(text);
        try { return action(pointer); }
        finally { Memory.free(pointer); }
    }
    function log(message, priority = 4) {
        withString('gms-prop-spoof', tag => withString('%s', format => {
            for (const line of String(message).split('\n')) {
                withString(line, text => androidPrintLog(priority, tag, format, text));
            }
        }));
    }
    let stage = 'native-init';
    let processName = '';
    try {
    const LONG_PROPERTY = 1 << 16;
    const VALUE_MAX = 92;
    const bytes = value => unescape(encodeURIComponent(value)).length;
    const trim = value => value.replace(/^[ \t\r\n]+|[ \t\r\n]+$/g, '');

    function parseConfig(content) {
        const values = Object.create(null);
        for (const line of content.split('\n')) {
            const text = trim(line.split('#', 1)[0]);
            const equals = text.indexOf('=');
            if (equals < 0) continue;
            const key = trim(text.slice(0, equals));
            // 上游 unordered_map::emplace 保留第一次出现的键。
            if (!(key in values)) values[key] = trim(text.slice(equals + 1));
        }
        const config = {
            spoofBuild: true, spoofProps: true, spoofProvider: false,
            spoofSignature: false, spoofVendingBuild: false, spoofVendingSdk: false,
            debug: false, deviceInitialSdkInt: '32', sdkInt: null,
            securityPatch: '', buildId: ''
        };
        const options = {
            spoofBuild: 'spoofBuild', spoofProps: 'spoofProps',
            spoofProvider: 'spoofProvider', spoofSignature: 'spoofSignature',
            spoofVendingBuild: 'spoofVendingBuild', spoofVendingSdk: 'spoofVendingSdk',
            DEBUG: 'debug'
        };
        for (const [key, option] of Object.entries(options)) {
            if (!(key in values)) continue;
            config[option] = values[key] === '1' || values[key] === 'true';
            delete values[key];
        }
        if ('DEVICE_INITIAL_SDK_INT' in values) {
            config.deviceInitialSdkInt = values.DEVICE_INITIAL_SDK_INT;
            delete values.DEVICE_INITIAL_SDK_INT;
        }
        if ('SDK_INT' in values) {
            const sdk = Number(values.SDK_INT);
            if (!/^[1-9][0-9]*$/.test(values.SDK_INT) ||
                !Number.isSafeInteger(sdk) || sdk > 0x7fffffff) {
                throw new Error('SDK_INT must be a positive Java int');
            }
            config.sdkInt = sdk;
            delete values.SDK_INT;
        }
        config.securityPatch = values.SECURITY_PATCH || '';
        // 上游先保存显式 ID，再展开 FINGERPRINT；两者可能有不同来源。
        config.buildId = values.ID || '';
        const explicitId = 'ID' in values;
        if ('FINGERPRINT' in values) {
            const parts = values.FINGERPRINT.split(/[/:]/);
            const keys = ['BRAND', 'PRODUCT', 'DEVICE', 'RELEASE', 'ID',
                'INCREMENTAL', 'TYPE', 'TAGS'];
            keys.forEach((key, index) => { values[key] = parts[index] || ''; });
            if (!explicitId) config.buildId = values.ID;
        }
        // pif_config.cpp 最后还会从展开后的 ID 补齐空 buildId。
        if (!config.buildId) config.buildId = values.ID || '';
        config.propMap = values;
        return config;
    }

    function propertyRules(config) {
        const properties = Object.create(null);
        const fields = {
            'ro.build.fingerprint': 'FINGERPRINT', 'ro.product.device': 'DEVICE',
            'ro.product.name': 'PRODUCT', 'ro.product.brand': 'BRAND',
            'ro.product.model': 'MODEL', 'ro.product.manufacturer': 'MANUFACTURER',
            'ro.product.board': 'BOARD', 'ro.hardware': 'HARDWARE',
            'ro.build.version.release': 'RELEASE',
            'ro.build.version.incremental': 'INCREMENTAL',
            'ro.build.type': 'TYPE', 'ro.build.tags': 'TAGS'
        };
        for (const [name, field] of Object.entries(fields)) {
            if (config.propMap[field]) properties[name] = config.propMap[field];
        }
        if (config.buildId) properties['ro.build.id'] = config.buildId;
        if (config.securityPatch) {
            properties['ro.build.version.security_patch'] = config.securityPatch;
        }
        if (config.sdkInt !== null) properties['ro.build.version.sdk'] = String(config.sdkInt);
        properties['init.svc.adbd'] = 'stopped';
        properties['sys.usb.state'] = 'mtp';
        properties['ro.board.first_api_level'] = '32';
        if (config.deviceInitialSdkInt) {
            properties['ro.product.first_api_level'] = config.deviceInitialSdkInt;
        }
        return properties;
    }

    const native = (name, result, args) => new NativeFunction(
        Module.getExportByName('libc.so', name), result, args);
    const open = native('open', 'int', ['pointer', 'int']);
    const close = native('close', 'int', ['int']);
    const read = native('read', 'ssize_t', ['int', 'pointer', 'size_t']);
    const errno = native('__errno', 'pointer', []);

    function nativeError(operation, result, details) {
        const code = errno().readS32();
        return new Error(operation + ' failed result=' + result + ' errno=' + code +
            (details ? ' ' + details : ''));
    }
    function openReadOnly(path) {
        return withString(path, pointer => {
            const fd = open(pointer, 0x80000 | 0x20000); // O_CLOEXEC | O_NOFOLLOW
            if (fd < 0) throw nativeError('open', fd, 'path=' + path);
            return fd;
        });
    }
    function readText(path, stopAtNul = false) {
        const fd = openReadOnly(path);
        let buffer;
        try {
            buffer = Memory.alloc(4096);
            let text = '';
            for (;;) {
                const count = Number(read(fd, buffer, 4096));
                if (count < 0) throw nativeError('read', count, 'path=' + path);
                if (!count) return text;
                if (stopAtNul) {
                    // cmdline 是 NUL 分隔的字节记录，必须在字符串解码前截断。
                    const data = new Uint8Array(buffer.readByteArray(count));
                    const end = data.indexOf(0);
                    if (end >= 0) return text + buffer.readCString(end);
                }
                text += buffer.readCString(count);
            }
        } finally {
            if (buffer) Memory.free(buffer);
            close(fd);
        }
    }

    stage = 'process-name';
    // spawn 注入发生在 fork 之后、argv 写入之前，此时 cmdline 仍是父进程的值。
    // spawn.conf 为每个目标配置独立 module id，这种情况下按 id 判定进程角色。
    const spawnRoles = {
        'gms-prop-spoof-gms': 'com.google.android.gms',
        'gms-prop-spoof-unstable': 'com.google.android.gms.unstable',
        'gms-prop-spoof-vending': 'com.android.vending'
    };
    const moduleId = typeof __MODULE_ID__ === 'string' ? __MODULE_ID__ : '';
    if (spawnRoles[moduleId]) {
        processName = spawnRoles[moduleId];
    } else {
        processName = readText('/proc/self/cmdline', true);
    }
    log('process=' + JSON.stringify(processName) + ' length=' + processName.length +
        ' module=' + JSON.stringify(moduleId));
    // GMS manifest 使用 .unstable；:unstable 是本项目作用域中的同一目标名称。
    const unstable = processName === 'com.google.android.gms.unstable' ||
        processName === 'com.google.android.gms:unstable';
    const vending = processName === 'com.android.vending';
    if (!unstable && !vending) {
        rpc.exports.verify = () => ({
            pid: Process.id, process: processName, skipped: true, reason: 'not a PIF target'
        });
        log('skipped process=' + JSON.stringify(processName) + ' reason=not a PIF target');
        return;
    }

    stage = 'config';
    const moduleConfig = typeof __MODULE_CONFIG__ === 'object' && __MODULE_CONFIG__;
    if (!moduleConfig || typeof moduleConfig.pifProp !== 'string') {
        throw new Error('module config requires pifProp text; save pif.prop in the module WebUI');
    }
    const config = parseConfig(moduleConfig.pifProp);
    // 工作区的允许点限定于 Build / property；不把 DEX Provider/签名开关静默忽略。
    if (unstable && (config.spoofProvider || config.spoofSignature)) {
        throw new Error('workspace permits Build/property only: set spoofProvider=false and spoofSignature=false');
    }

    function installProperties(properties) {
        if (Process.arch !== 'arm64') throw new Error('property adapter requires arm64');
        const mmap = native('mmap', 'pointer',
            ['pointer', 'size_t', 'int', 'int', 'int', 'int64']);
        const munmap = native('munmap', 'int', ['pointer', 'size_t']);
        const mprotect = native('mprotect', 'int', ['pointer', 'size_t', 'int']);
        const fstat = native('fstat', 'int', ['int', 'pointer']);
        const pread = native('pread', 'ssize_t', ['int', 'pointer', 'size_t', 'int64']);
        const find = native('__system_property_find', 'pointer', ['pointer']);
        const get = native('__system_property_get', 'int', ['pointer', 'pointer']);
        const foreach = native('__system_property_foreach', 'int', ['pointer', 'pointer']);
        const readCallback = native('__system_property_read_callback', 'void',
            ['pointer', 'pointer', 'pointer']);
        const syscall = native('syscall', 'long',
            ['long', 'pointer', 'int', 'int', 'pointer', 'pointer', 'int']);
        let atomicCode = null;

        function mappings() {
            return readText('/proc/self/maps').split('\n').flatMap(line => {
                const match = /^([0-9a-f]+)-([0-9a-f]+)\s+([-rwxps]{4})\s+([0-9a-f]+)\s+([0-9a-f]+):([0-9a-f]+)\s+(\d+)\s+(.+)$/.exec(line);
                if (!match || !match[8].startsWith('/dev/__properties__/')) return [];
                const start = ptr('0x' + match[1]), end = ptr('0x' + match[2]);
                return [{
                    start, end, length: Number(end.sub(start).toString()),
                    access: match[3], offset: parseInt(match[4], 16),
                    major: parseInt(match[5], 16), minor: parseInt(match[6], 16),
                    inode: BigInt(match[7]), path: match[8].trim(), fd: -1, replaced: false
                }];
            });
        }
        function validHeader(pointer, length) {
            if (length < 128) return false;
            const used = pointer.readU32();
            return pointer.add(8).readU32() === 0x504f5250 && used >= 128 && used <= length;
        }
        function protection(area) {
            return (area.access[0] === 'r' ? 1 : 0) |
                (area.access[1] === 'w' ? 2 : 0) | (area.access[2] === 'x' ? 4 : 0);
        }
        function preflight(area) {
            area.fd = openReadOnly(area.path);
            // bionic arm64 struct stat：st_dev=0、st_ino=8，结构大小 128。
            const data = Memory.alloc(128);
            try {
                const statResult = fstat(area.fd, data);
                if (statResult !== 0) throw nativeError('fstat', statResult, 'path=' + area.path);
                const device = data.readU64();
                const major = Number(((device >> 8n) & 0xfffn) | ((device >> 32n) & ~0xfffn));
                const minor = Number((device & 0xffn) | ((device >> 12n) & ~0xffn));
                if (major !== area.major || minor !== area.minor ||
                    data.add(8).readU64() !== area.inode) {
                    throw new Error('property file identity mismatch: ' + area.path);
                }
                const readResult = Number(pread(area.fd, data, 128, 0));
                if (readResult < 0) throw nativeError('pread', readResult, 'path=' + area.path);
                if (readResult !== 128 || !validHeader(data, area.length)) {
                    throw new Error('property file header mismatch: ' + area.path);
                }
            } finally { Memory.free(data); }
        }
        function restore(areas) {
            const errors = [];
            for (const area of areas) {
                if (!area.replaced) continue;
                const flags = 0x10 | (area.access[3] === 's' ? 1 : 2);
                const result = mmap(area.start, area.length, protection(area), flags, area.fd, 0);
                if (!result.equals(area.start)) errors.push(area.path);
                else area.replaced = false;
            }
            if (errors.length) throw new Error('property rollback failed: ' + errors.join(', '));
        }

        // 与上游一样，先 foreach 打开所有可读的惰性 property area。
        stage = 'property-warmup';
        const warmup = new NativeCallback(function () {}, 'void', ['pointer', 'pointer']);
        try {
            const result = foreach(warmup, NULL);
            if (result !== 0) throw nativeError('__system_property_foreach', result, 'warmup');
        }
        finally { warmup.dispose(); }
        stage = 'property-maps';
        const areas = mappings().filter(area => area.access[0] === 'r' &&
            area.offset === 0 && validHeader(area.start, area.length));
        if (!areas.length) throw new Error('no valid property areas found');
        log('property-maps validAreas=' + areas.length);

        stage = 'property-enumeration';
        const overrides = [], skipped = [];
        let enumerationError;
        const collect = new NativeCallback(function (_, name, value, serial) {
            try {
                if (name.isNull()) return;
                const key = name.readCString();
                if (!(key in properties)) return;
                const replacement = properties[key];
                if (bytes(replacement) >= VALUE_MAX) {
                    skipped.push({key, reason: 'override exceeds PROP_VALUE_MAX'});
                    return;
                }
                const info = find(name);
                const area = areas.find(item => info.compare(item.start) >= 0 &&
                    info.add(96).compare(item.end) <= 0);
                if (info.isNull() || !area) {
                    skipped.push({key, reason: 'no validated owning property area'});
                    return;
                }
                const entry = {key, value: replacement, info, area, wasLong: false};
                if (serial & LONG_PROPERTY) {
                    log(key + ' is long-encoded; demoting to inline');
                    if (value.compare(info.add(96)) >= 0) {
                        entry.wasLong = true;
                        entry.longAddress = value;
                        entry.longLength = bytes(value.readCString()) + 1;
                    }
                }
                overrides.push(entry);
            } catch (error) { enumerationError = error; }
        }, 'void', ['pointer', 'pointer', 'pointer', 'uint']);
        const enumerate = new NativeCallback(function (info) {
            if (!info.isNull() && !enumerationError) readCallback(info, collect, NULL);
        }, 'void', ['pointer', 'pointer']);
        try {
            if (foreach(enumerate, NULL) !== 0) throw new Error('property enumeration failed');
            if (enumerationError) throw enumerationError;
        } finally { enumerate.dispose(); collect.dispose(); }
        if (!overrides.length) throw new Error('no configured property rules matched');
        const affected = Array.from(new Set(overrides.map(entry => entry.area)));
        log('property-enumeration matched=' + overrides.length + ' affectedAreas=' + affected.length);
        try {
            stage = 'property-preflight';
            for (const area of affected) preflight(area);
            // Memory.writeU32 是内存传输 API。serial 使用原生 relaxed load/store，
            // 发布前使用与上游 __atomic_thread_fence(RELEASE) 相同的 DMB ISH。
            // 指令源见 native/atomics.S；代码页仅在本次同步安装期间存在。
            stage = 'property-atomics';
            atomicCode = mmap(NULL, Process.pageSize, 3, 0x22, -1, 0);
            if (atomicCode.equals(ptr(-1))) {
                const error = nativeError('mmap', atomicCode, 'atomic primitives');
                atomicCode = null;
                throw error;
            }
            atomicCode.writeByteArray(new Uint8Array([
                0xbf, 0x3b, 0x03, 0xd5, 0xc0, 0x03, 0x5f, 0xd6,
                0x01, 0x00, 0x00, 0xb9, 0xc0, 0x03, 0x5f, 0xd6,
                0x00, 0x00, 0x40, 0xb9, 0xc0, 0x03, 0x5f, 0xd6
            ]));
            const sealResult = mprotect(atomicCode, Process.pageSize, 5);
            if (sealResult !== 0) throw nativeError('mprotect', sealResult, 'atomic primitives');
            const fence = new NativeFunction(atomicCode, 'void', []);
            const store = new NativeFunction(atomicCode.add(8), 'void', ['pointer', 'uint']);
            const load = new NativeFunction(atomicCode.add(16), 'uint', ['pointer']);
            stage = 'property-remap';
            for (const area of affected) {
                area.replaced = true;
                const result = mmap(area.start, area.length, 3, 0x12, area.fd, 0);
                if (!result.equals(area.start)) {
                    throw nativeError('mmap', result, 'address=' + area.start +
                        ' length=' + area.length + ' path=' + area.path);
                }
            }
            for (const entry of overrides) {
                stage = 'property-write:' + entry.key;
                if (entry.wasLong) {
                    if (entry.longAddress.compare(entry.info) < 0 ||
                        entry.longLength > entry.area.length ||
                        entry.longAddress.add(entry.longLength).compare(entry.area.end) > 0) {
                        throw new Error('long property storage exceeds owning area: ' + entry.key);
                    }
                    entry.longAddress.writeByteArray(new Uint8Array(entry.longLength));
                }
                const dirty = (load(entry.info) | 1) >>> 0;
                store(entry.info, dirty);
                entry.info.add(4).writeByteArray(new Uint8Array(VALUE_MAX));
                entry.info.add(4).writeUtf8String(entry.value);
                fence();
                const lengthFlags = bytes(entry.value) << 24;
                const counterMask = 0x00ffffff & ~LONG_PROPERTY;
                store(entry.info, (lengthFlags | ((dirty + 1) & counterMask)) >>> 0);
                syscall(98, entry.info, 1, 0x7fffffff, NULL, NULL, 0); // SYS_futex / FUTEX_WAKE
                fence();
                store(entry.info, (lengthFlags | ((dirty & ~1) & counterMask)) >>> 0);
            }
            stage = 'property-protection';
            for (const area of affected) {
                const result = mprotect(area.start, area.length, protection(area));
                if (result !== 0) throw nativeError('mprotect', result, 'path=' + area.path);
            }
            stage = 'property-verify';
            const buffer = Memory.alloc(VALUE_MAX);
            try {
                for (const entry of overrides) {
                    withString(entry.key, name => {
                        const resolved = find(name), length = get(name, buffer);
                        if (!resolved.equals(entry.info) || length < 0 ||
                            buffer.readCString() !== entry.value ||
                            entry.info.add(4).readCString() !== entry.value) {
                            throw new Error('property verification failed: ' + entry.key);
                        }
                    });
                }
            } finally { Memory.free(buffer); }
            stage = 'property-mapping-verify';
            const installed = mappings();
            for (const area of affected) {
                const current = installed.find(item => item.start.equals(area.start));
                if (!current || !current.end.equals(area.end) || current.offset !== 0 ||
                    current.access !== area.access.slice(0, 3) + 'p' ||
                    current.major !== area.major || current.minor !== area.minor ||
                    current.inode !== area.inode || current.path !== area.path) {
                    throw new Error('private mapping identity mismatch: ' + area.path);
                }
            }
        } catch (error) {
            try { restore(affected); }
            catch (rollbackError) { throw new Error(error.message + '; ' + rollbackError.message); }
            throw error;
        } finally {
            if (atomicCode && munmap(atomicCode, Process.pageSize) !== 0) {
                log('cannot release native atomic primitives');
            }
            for (const area of affected) if (area.fd >= 0) close(area.fd);
        }
        const matched = new Set(overrides.map(entry => entry.key));
        for (const key of Object.keys(properties)) {
            if (!matched.has(key) && !skipped.some(entry => entry.key === key)) {
                skipped.push({key, reason: 'property not present; upstream does not create it'});
            }
        }
        skipped.forEach(entry => log('skipped ' + entry.key + ': ' + entry.reason));
        return {overrides, areas: affected.length, skipped, get, find, readCallback};
    }

    stage = 'Java.performNow';
    Java.performNow(function () {
        const Build = Java.use('android.os.Build');
        const Version = Java.use('android.os.Build$VERSION');
        const runtimeSdk = Number(Version.SDK_INT.value);
        if (config.sdkInt !== null && config.sdkInt > runtimeSdk) {
            throw new Error('SDK_INT=' + config.sdkInt + ' exceeds runtime SDK ' +
                runtimeSdk + '; a higher value cannot add framework APIs');
        }
        const fields = [], fieldErrors = [];
        const spoofBuild = (unstable && config.spoofBuild) ||
            (vending && config.spoofVendingBuild);
        const spoofProperties = config.spoofProps && (unstable || (vending && spoofBuild));
        const properties = spoofProperties ? propertyRules(config) : {};
        const auxiliaryProperties = new Set([
            'init.svc.adbd', 'sys.usb.state', 'ro.board.first_api_level'
        ]);
        const requiredProperties = Object.keys(properties).filter(key => !auxiliaryProperties.has(key));
        let privateProperties = null, propertyError = '';
        if (spoofProperties) {
            stage = 'property-install';
            log('begin property-install');
            try { privateProperties = installProperties(properties); }
            catch (error) {
                propertyError = error.message;
                log('failed stage=' + stage + ' ' + (error.stack || error.message), 6);
            }
        }

        stage = 'Build-fields';
        function setField(owner, name, value) {
            try {
                owner[name].value = value;
                fields.push({owner, name, expected: value});
                log("Set '" + name + "' to '" + value + "'");
            } catch (error) {
                fieldErrors.push({name, error: error.message});
                log('cannot set ' + name + ': ' + (error.stack || error.message), 6);
            }
        }
        if (spoofBuild) {
            const allowed = new Set(['MANUFACTURER', 'MODEL', 'BRAND', 'DEVICE', 'PRODUCT',
                'BOARD', 'HARDWARE', 'FINGERPRINT', 'ID', 'TAGS', 'TYPE',
                'INCREMENTAL', 'RELEASE', 'SECURITY_PATCH']);
            for (const [name, value] of Object.entries(config.propMap)) {
                if (!allowed.has(name)) continue;
                const owner = [Build, Version].find(klass => klass.$fields.some(field =>
                    field.name === name && field.static && field.signature === 'Ljava/lang/String;'));
                if (owner) setField(owner, name, value);
                else {
                    fieldErrors.push({name, error: 'configured Build string field not found'});
                    log('cannot set ' + name + ': configured Build string field not found', 6);
                }
            }
            if (config.sdkInt !== null) setField(Version, 'SDK_INT', config.sdkInt);
        }
        if (vending && config.spoofVendingSdk) {
            // PIF 4.10 的 vending 分支与 Build 分支独立：两者同时为 true 时都生效。
            const oldSdk = Number(Version.SDK_INT.value);
            const targetSdk = Math.min(oldSdk, 32);
            if (targetSdk !== oldSdk) setField(Version, 'SDK_INT', targetSdk);
        }

        function verify() {
            return Java.performNow(function () {
                const fieldResults = fields.map(field => ({
                    name: field.name, expected: field.expected, actual: field.owner[field.name].value
                }));
                const propertyResults = [];
                if (privateProperties) {
                    const SP = Java.use('android.os.SystemProperties');
                    const buffer = Memory.alloc(VALUE_MAX);
                    let callbackValue;
                    const callback = new NativeCallback(function (_, name, value) {
                        callbackValue = value.readCString();
                    }, 'void', ['pointer', 'pointer', 'pointer', 'uint']);
                    try {
                        for (const entry of privateProperties.overrides) {
                            withString(entry.key, name => {
                                const info = privateProperties.find(name);
                                const length = privateProperties.get(name, buffer);
                                callbackValue = undefined;
                                privateProperties.readCallback(info, callback, NULL);
                                const result = {
                                    key: entry.key, expected: entry.value,
                                    java: String(SP.get.overload('java.lang.String')(entry.key)),
                                    javaDefault: String(SP.get.overload('java.lang.String',
                                        'java.lang.String')(entry.key, 'missing')),
                                    native: buffer.readCString(), callback: callbackValue,
                                    raw: info.add(4).readCString(), length,
                                    samePointer: info.equals(entry.info),
                                    serial: info.readU32()
                                };
                                result.ok = [result.java, result.javaDefault, result.native,
                                    result.callback, result.raw].every(value => value === entry.value) &&
                                    result.samePointer && length === bytes(entry.value) &&
                                    (result.serial & (LONG_PROPERTY | 1)) === 0;
                                propertyResults.push(result);
                            });
                        }
                    } finally { callback.dispose(); Memory.free(buffer); }
                }
                const installedProperties = new Set(propertyResults.map(property => property.key));
                const uncoveredProperties = requiredProperties.filter(key => !installedProperties.has(key));
                return {
                    pid: Process.id, process: processName,
                    options: {
                        spoofBuild: config.spoofBuild, spoofProps: config.spoofProps,
                        spoofVendingBuild: config.spoofVendingBuild,
                        spoofVendingSdk: config.spoofVendingSdk, sdkInt: config.sdkInt
                    },
                    fields: fieldResults, fieldErrors, properties: propertyResults,
                    privateAreas: privateProperties ? privateProperties.areas : 0,
                    skipped: privateProperties ? privateProperties.skipped : [],
                    uncoveredProperties, propertyError, hooks: 0,
                    ok: !propertyError && !fieldErrors.length &&
                        !uncoveredProperties.length &&
                        fieldResults.every(field => field.actual === field.expected) &&
                        propertyResults.every(property => property.ok)
                };
            });
        }
        rpc.exports.verify = verify;
        stage = 'verify';
        const result = verify();
        for (const field of result.fields) {
            log('verify field=' + field.name + ' expected=' + JSON.stringify(field.expected) +
                ' actual=' + JSON.stringify(field.actual),
            field.actual === field.expected ? 4 : 6);
        }
        for (const property of result.properties) {
            log('verify property=' + JSON.stringify(property), property.ok ? 4 : 6);
        }
        if (result.uncoveredProperties.length) {
            log('uncovered configured properties=' + result.uncoveredProperties.join(', '), 6);
        }
        if (!result.ok) throw new Error('PIF installation verification failed for pid ' + Process.id);
        stage = 'installed';
        log('installed process=' + processName + ' fields=' + fields.length +
            ' properties=' + result.properties.length + ' areas=' + result.privateAreas);
    });
    } catch (error) {
        log('failed stage=' + stage + ' process=' + JSON.stringify(processName) +
            ' ' + (error.stack || error.message), 6);
        throw error;
    }
})();

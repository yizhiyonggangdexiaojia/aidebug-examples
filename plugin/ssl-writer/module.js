/// <reference path="../../types/runtime.d.ts" />
'use strict';
/*
 * SSL Writer：在 TLS 明文边界关联 HTTP/1 与 HTTP/2 的请求、响应。
 * 不修改调用参数或返回值。手机持久化使用应用缓存中的限量日志，写完即关闭 FD。
 * debug 通过 rpc.exports.snapshot 分批拉取较大的报文。
 */
(function () {
    const config = typeof __MODULE_CONFIG__ === 'object' ? __MODULE_CONFIG__ : {};
    function limit(name, value, min, max) {
        const n = config[name] === undefined ? value : Number(config[name]);
        if (!Number.isFinite(n) || n < min || n > max) throw new Error(name + ' out of range');
        return Math.floor(n);
    }
    const maxFlows = limit('maxFlows', 500, 16, 2000);
    const maxBody = limit('maxBody', 65536, 1024, 131072);
    const maxDisk = limit('maxDiskBytes', 16777216, 1048576, 67108864);
    const maxHistory = limit('maxHistorySessions', 10, 1, 32);
    const maxConnections = 256, maxHeaders = 65536;
    const connections = new Map(), flows = new Map(), hooks = new Map(), depth = new Map();
    const stats = { writes: 0, reads: 0, bytes: 0, requests: 0, responses: 0,
        dropped: 0, parseErrors: 0, parseErrorReasons: {}, unsupported: 0, orphanResponses: 0 };
    const startedAt = Date.now();
    const captureId = startedAt + '-' + Process.id + '-' + Math.random().toString(16).slice(2, 10);
    let sequence = 0, revision = 0, connectionSequence = 0, diskBytes = 0;
    let storage = null, storageError = '', diskFull = false, retainedBodyBytes = 0;
    const maxMemoryBody = 16 * 1048576;

    function ascii(bytes) {
        let out = '';
        for (let i = 0; i < bytes.length; i++) out += String.fromCharCode(bytes[i]);
        return out;
    }
    function join(a, b) {
        const out = new Uint8Array(a.length + b.length);
        out.set(a); out.set(b, a.length);
        return out;
    }
    function base64(bytes) {
        const table = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
        let out = '';
        for (let i = 0; i < bytes.length; i += 3) {
            const a = bytes[i], b = bytes[i + 1] || 0, c = bytes[i + 2] || 0;
            out += table[a >> 2] + table[((a & 3) << 4) | (b >> 4)] +
                (i + 1 < bytes.length ? table[((b & 15) << 2) | (c >> 6)] : '=') +
                (i + 2 < bytes.length ? table[c & 63] : '=');
        }
        return out;
    }
    function value(headers, name) {
        const row = headers.find(h => h.name.toLowerCase() === name);
        return row ? row.value : '';
    }
    function allowed(host) {
        const hostname = host.toLowerCase().replace(/:\d+$/, '');
        function matches(list) {
            return (list || []).some(pattern => {
                pattern = pattern.toLowerCase();
                return hostname === pattern || (pattern[0] === '*' && hostname.endsWith(pattern.slice(1)));
            });
        }
        return (!(config.includeHosts || []).length || matches(config.includeHosts)) &&
            !matches(config.excludeHosts);
    }
    function bodyState(headers) {
        return { headers, bodySize: 0, bodyCaptured: 0, bodyTruncated: false,
            bodyBase64: '', complete: false, _body: new Uint8Array(0) };
    }
    function bodyAdd(message, bytes) {
        message.bodySize += bytes.length;
        const take = message._keep === false ? 0 :
            Math.min(bytes.length, maxBody - message._body.length, maxMemoryBody - retainedBodyBytes);
        if (take > 0) { message._body = join(message._body, bytes.subarray(0, take)); retainedBodyBytes += take; }
    }
    function serialMessage(message) {
        if (!message) return null;
        const out = {};
        Object.keys(message).forEach(key => { if (key[0] !== '_') out[key] = message[key]; });
        out.bodyCaptured = message._body.length;
        out.bodyTruncated = message.bodySize > message._body.length;
        out.bodyBase64 = base64(message._body);
        return out;
    }
    function serialFlow(flow) {
        return { id: flow.id, captureId, connectionId: flow.connectionId, streamId: flow.streamId,
            at: flow.at, updatedAt: flow.updatedAt, revision: flow.revision,
            method: flow.method, host: flow.host, path: flow.path, url: flow.url,
            protocol: flow.protocol, state: flow.state, error: flow.error || '',
            duration: flow.duration, request: serialMessage(flow.request), response: serialMessage(flow.response) };
    }

    // 应用的实际数据目录来自运行时，不要求固定包名、地址或单独的常驻收集进程。
    function nativeFunction(name, result, args) {
        return new NativeFunction(Module.getExportByName('libc.so', name), result, args);
    }
    function setupStorage() {
        if (config.saveOnDevice === false) return;
        const fopen = nativeFunction('fopen', 'pointer', ['pointer', 'pointer']);
        const fread = nativeFunction('fread', 'size_t', ['pointer', 'size_t', 'size_t', 'pointer']);
        const fwrite = nativeFunction('fwrite', 'size_t', ['pointer', 'size_t', 'size_t', 'pointer']);
        const fclose = nativeFunction('fclose', 'int', ['pointer']);
        const mkdir = nativeFunction('mkdir', 'int', ['pointer', 'uint']);
        const chmod = nativeFunction('chmod', 'int', ['pointer', 'uint']);
        const opendir = nativeFunction('opendir', 'pointer', ['pointer']);
        const readdir = nativeFunction('readdir', 'pointer', ['pointer']);
        const closedir = nativeFunction('closedir', 'int', ['pointer']);
        const unlink = nativeFunction('unlink', 'int', ['pointer']);
        const rmdir = nativeFunction('rmdir', 'int', ['pointer']);
        const uid = nativeFunction('getuid', 'uint', [])();
        function file(path, mode, callback) {
            const p = Memory.allocUtf8String(path), m = Memory.allocUtf8String(mode);
            let fd = null;
            try {
                fd = fopen(p, m);
                if (fd.isNull()) throw new Error('cannot open ' + path);
                return callback(fd);
            } finally {
                if (fd && !fd.isNull() && fclose(fd) !== 0) {
                    Memory.free(p);Memory.free(m);
                    throw new Error('cannot flush ' + path);
                }
                Memory.free(p); Memory.free(m);
            }
        }
        const process = file('/proc/self/cmdline', 'r', fd => {
            const data = Memory.alloc(256);
            try {
                const n = Number(fread(data, 1, 255, fd));
                return ascii(new Uint8Array(data.readByteArray(n))).split('\0')[0];
            } finally { Memory.free(data); }
        });
        const pkg = process.split(':')[0];
        if (uid % 100000 < 10000 || !/^[A-Za-z0-9_.]+$/.test(pkg))
            throw new Error('device history requires an ordinary application process');
        const root = '/data/user/' + Math.floor(uid / 100000) + '/' + pkg + '/cache/.ssl-writer';
        const dir = root + '/' + captureId;
        for (const path of [root, dir]) {
            const p = Memory.allocUtf8String(path);
            try { mkdir(p, 448); } finally { Memory.free(p); }
        }
        const rp = Memory.allocUtf8String(root);
        let directory = null;
        try {
            directory = opendir(rp);
            if (!directory.isNull()) {
                const names = [];
                for (;;) {
                    const entry = readdir(directory);
                    if (entry.isNull()) break;
                    // Android ARM64 的 dirent.d_name 位于 19 字节偏移。
                    const name = entry.add(19).readCString();
                    if (/^\d+-\d+-[0-9a-f]+$/.test(name) && name !== captureId) names.push(name);
                }
                names.sort((a,b) => Number(b.split('-')[0]) - Number(a.split('-')[0]));
                for (const name of names.slice(maxHistory - 1)) {
                    for (const file of ['flows.jsonl','session.json','status.json']) {
                        const p=Memory.allocUtf8String(root+'/'+name+'/'+file);
                        try { unlink(p); } finally { Memory.free(p); }
                    }
                    const p=Memory.allocUtf8String(root+'/'+name);
                    try { rmdir(p); } finally { Memory.free(p); }
                }
            }
        } finally {
            if(directory&&!directory.isNull())closedir(directory);
            Memory.free(rp);
        }
        function write(name, text, mode) {
            file(dir + '/' + name, mode, fd => {
                const data = Memory.allocUtf8String(text);
                // JSON 日志仅含 ASCII；字段中的非 ASCII 统一转为转义，字节数与长度一致。
                try {
                    if (Number(fwrite(data, 1, text.length, fd)) !== text.length)
                        throw new Error('history write incomplete');
                } finally { Memory.free(data); }
            });
            const p = Memory.allocUtf8String(dir + '/' + name);
            try { chmod(p, 384); } finally { Memory.free(p); }
        }
        function encode(v) {
            return JSON.stringify(v).replace(/[\u007f-\uffff]/g,
                c => '\\u' + ('0000' + c.charCodeAt(0).toString(16)).slice(-4));
        }
        const metadata = { id: captureId, process, pid: Process.id, startedAt, path: dir,
            maxDiskBytes: maxDisk, maxFlows, maxBody, maxHistorySessions:maxHistory, protocols: ['HTTP/1', 'HTTP/2'] };
        write('session.json', encode(metadata), 'w');
        let pending = [], pendingBytes = 0, statusPending = false, writing = false;
        storage = {
            metadata,
            status() {
                statusPending = true;
            },
            append(flow) {
                if (diskFull) return;
                const line = encode(flow) + '\n';
                if (diskBytes + pendingBytes + line.length > maxDisk) { diskFull = true; return; }
                pending.push(line);
                pendingBytes += line.length;
            },
            flush() {
                if (writing || storageError) return;
                writing = true;
                try {
                    // NativeFunction 释放 JS 锁；解析时只入队，写入期间新回调继续入队，
                    // 避免重入同一连接的解析状态或交叉写入同一个 JSON 记录。
                    while (pending.length || statusPending) {
                        while (pending.length) {
                            const line = pending.shift();
                            write('flows.jsonl', line, 'a');
                            pendingBytes -= line.length;
                            diskBytes += line.length;
                        }
                        if (statusPending) {
                            statusPending = false;
                            write('status.json', encode(Object.assign({},stats,{diskBytes,diskFull,storageError,
                                hooks:Array.from(hooks.values()).map(h=>h.name),at:Date.now()})), 'w');
                        }
                    }
                } catch (error) {
                    storageError = error.message;
                    pending = []; pendingBytes = 0; statusPending = false;
                } finally { writing = false; }
            }
        };
    }
    try { setupStorage(); } catch (error) { storageError = error.message; }

    function update(flow) {
        if (!flow || !flow.visible || !flows.has(flow.id)) return;
        flow.updatedAt = Date.now();
        flow.duration = flow.response ? Math.max(0, flow.updatedAt - flow.at) : null;
        flow.revision = ++revision;
        if (storage && !storageError) {
            const state=flow.state+':'+flow.request.complete+':'+!!flow.response?.complete;
            if(state!==flow._savedState||flow.updatedAt-(flow._savedAt||0)>=500){
                flow._savedState=state;flow._savedAt=flow.updatedAt;
                try { storage.append(serialFlow(flow));storage.status(); } catch (error) { storageError = error.message; }
            }
        }
    }
    function createFlow(connection, headers, method, path, protocol, streamId) {
        const host = value(headers, ':authority') || value(headers, 'host');
        const scheme = value(headers, ':scheme') || 'https';
        const flow = { id: ++sequence, connectionId: connection.id, streamId: streamId || null,
            at: Date.now(), method, host, path, protocol, visible: allowed(host),
            url: /^https?:\/\//i.test(path) ? path : scheme + '://' + (host || 'unknown') + path,
            state: 'pending', request: bodyState(headers), response: null, duration: null };
        flow.request._keep = flow.visible;
        if (flow.visible) {
            flows.set(flow.id, flow);
            stats.requests++;
            while (flows.size > maxFlows) {
                const first=flows.keys().next().value, old=flows.get(first);
                discardBody(old); old.visible=false; flows.delete(first);
                stats.dropped++;
            }
        }
        return flow;
    }
    function discardBody(flow) {
        for (const message of [flow.request,flow.response]) if(message){
            retainedBodyBytes-=message._body.length;message._body=new Uint8Array(0);message._keep=false;
        }
    }
    function finish(flow, direction, error) {
        const message = flow[direction === 'write' ? 'request' : 'response'];
        if (message) message.complete = !error;
        if (error) { flow.state = 'error'; flow.error = error; }
        else if (direction === 'read') { flow.state = 'complete'; stats.responses++; }
        update(flow);
    }

    /* HTTP/1 分段状态机：长度、chunk、trailers、无实体响应与 close-delimited 分别处理。 */
    function lineEnd(bytes) {
        for (let i = 0; i + 1 < bytes.length; i++)
            if (bytes[i] === 13 && bytes[i + 1] === 10) return i;
        return -1;
    }
    function headerEnd(bytes) {
        for (let i = 0; i + 3 < bytes.length; i++)
            if (bytes[i] === 13 && bytes[i + 1] === 10 && bytes[i + 2] === 13 && bytes[i + 3] === 10) return i;
        return -1;
    }
    function http1(connection, direction, bytes) {
        const state = connection[direction];
        state.buffer = join(state.buffer, bytes);
        function consume(n) {
            const result = state.buffer.slice(0, n);
            state.buffer = state.buffer.slice(n);
            return result;
        }
        function done() {
            finish(state.flow, direction);
            if (direction === 'read') connection.queue.shift();
            state.phase = 'headers'; state.flow = null; state.message = null;
        }
        while (state.buffer.length || state.phase === 'done') {
            if (state.phase === 'headers') {
                const end = headerEnd(state.buffer);
                if (end < 0) {
                    if (state.buffer.length > maxHeaders) throw new Error('HTTP/1 header limit');
                    return;
                }
                if (end > maxHeaders) throw new Error('HTTP/1 header limit');
                const lines = ascii(consume(end + 4)).slice(0, -4).split('\r\n');
                const headers = lines.slice(1).map(line => {
                    const colon = line.indexOf(':');
                    if (colon <= 0) throw new Error('invalid HTTP/1 header');
                    return { name: line.slice(0, colon), value: line.slice(colon + 1).trim() };
                });
                let flow, noBody = false;
                if (direction === 'write') {
                    const match = /^([A-Z!#$%&'*+.^_`|~0-9-]+) (\S+) (HTTP\/1\.[01])$/.exec(lines[0]);
                    if (!match) throw new Error('unsupported HTTP request line');
                    flow = createFlow(connection, headers, match[1], match[2], match[3]);
                    if (connection.queue.length >= 128) throw new Error('HTTP/1 pending request limit');
                    connection.queue.push(flow);
                } else {
                    const match = /^(HTTP\/1\.[01]) (\d{3})(?: (.*))?$/.exec(lines[0]);
                    if (!match) throw new Error('invalid HTTP response line');
                    flow = connection.queue[0];
                    if (!flow) { stats.orphanResponses++; throw new Error('response has no captured request'); }
                    const status = Number(match[2]);
                    // 100/103 等中间响应不弹出等待中的请求，也不覆盖最终响应。
                    if (status >= 100 && status < 200 && status !== 101) {
                        (flow.informational || (flow.informational = [])).push(status);
                        continue;
                    }
                    flow.response = Object.assign(bodyState(headers), { status, statusText: match[3] || '' });
                    flow.response._keep = flow.visible;
                    noBody = flow.method === 'HEAD' || status === 204 || status === 304 ||
                        status === 101 || (flow.method === 'CONNECT' && status >= 200 && status < 300);
                    if (status === 101 || flow.method === 'CONNECT') connection.upgraded = true;
                    flow.state = 'receiving';
                }
                state.flow = flow;
                state.message = direction === 'write' ? flow.request : flow.response;
                const transfer = value(headers, 'transfer-encoding').toLowerCase();
                const lengths = headers.filter(h => h.name.toLowerCase() === 'content-length').map(h => h.value);
                if (lengths.some(n => !/^\d+$/.test(n) || n !== lengths[0])) throw new Error('invalid Content-Length');
                const length = lengths.length ? Number(lengths[0]) : null;
                if (length !== null && !Number.isSafeInteger(length)) throw new Error('Content-Length overflow');
                state.remaining = length;
                state.phase = noBody ? 'done' : transfer.endsWith('chunked') ? 'chunkSize' :
                    length !== null ? (length ? 'length' : 'done') : direction === 'read' ? 'close' : 'done';
                update(flow);
            } else if (state.phase === 'length' || state.phase === 'close' || state.phase === 'chunkData') {
                const take = state.phase === 'close' ? state.buffer.length :
                    Math.min(state.remaining, state.buffer.length);
                if (!take) return;
                bodyAdd(state.message, consume(take));
                if (state.phase !== 'close') {
                    state.remaining -= take;
                    if (!state.remaining) state.phase = state.phase === 'chunkData' ? 'chunkCRLF' : 'done';
                } else update(state.flow);
            } else if (state.phase === 'chunkSize') {
                const end = lineEnd(state.buffer);
                if (end < 0) {
                    if (state.buffer.length > 1024) throw new Error('chunk size limit');
                    return;
                }
                const size = ascii(consume(end + 2)).split(';')[0].trim();
                if (!/^[0-9a-f]+$/i.test(size)) throw new Error('invalid chunk size');
                state.remaining = parseInt(size, 16);
                if (!Number.isSafeInteger(state.remaining)) throw new Error('chunk size overflow');
                state.phase = state.remaining ? 'chunkData' : 'trailers';
            } else if (state.phase === 'chunkCRLF') {
                if (state.buffer.length < 2) return;
                if (ascii(consume(2)) !== '\r\n') throw new Error('invalid chunk delimiter');
                state.phase = 'chunkSize';
            } else if (state.phase === 'trailers') {
                const end = lineEnd(state.buffer);
                if (end < 0) {
                    if (state.buffer.length > maxHeaders) throw new Error('trailer limit');
                    return;
                }
                const line = ascii(consume(end + 2)).slice(0, -2);
                if (!line) state.phase = 'done';
                else {
                    const colon = line.indexOf(':');
                    if (colon <= 0) throw new Error('invalid trailer');
                    (state.message.trailers || (state.message.trailers = [])).push(
                        { name: line.slice(0, colon), value: line.slice(colon + 1).trim() });
                    state.trailerSize = (state.trailerSize || 0) + line.length;
                    if (state.trailerSize > maxHeaders) throw new Error('trailer limit');
                }
            } else if (state.phase === 'done') {
                done(); state.trailerSize = 0;
                if (connection.upgraded) { connection.protocol = 'upgraded'; state.buffer = new Uint8Array(0); return; }
            } else return;
        }
    }

    /* HPACK 解码器、Huffman 常量由 RFC 7541 Appendix A/B 定义。 */
    const staticHeaders = [
        [':authority',''],[':method','GET'],[':method','POST'],[':path','/'],[':path','/index.html'],
        [':scheme','http'],[':scheme','https'],[':status','200'],[':status','204'],[':status','206'],
        [':status','304'],[':status','400'],[':status','404'],[':status','500'],['accept-charset',''],
        ['accept-encoding','gzip, deflate'],['accept-language',''],['accept-ranges',''],['accept',''],
        ['access-control-allow-origin',''],['age',''],['allow',''],['authorization',''],
        ['cache-control',''],['content-disposition',''],['content-encoding',''],['content-language',''],
        ['content-length',''],['content-location',''],['content-range',''],['content-type',''],['cookie',''],
        ['date',''],['etag',''],['expect',''],['expires',''],['from',''],['host',''],['if-match',''],
        ['if-modified-since',''],['if-none-match',''],['if-range',''],['if-unmodified-since',''],
        ['last-modified',''],['link',''],['location',''],['max-forwards',''],['proxy-authenticate',''],
        ['proxy-authorization',''],['range',''],['referer',''],['refresh',''],['retry-after',''],
        ['server',''],['set-cookie',''],['strict-transport-security',''],['transfer-encoding',''],
        ['user-agent',''],['vary',''],['via',''],['www-authenticate','']
    ];
    const huffmanCodes = [8184,8388568,268435426,268435427,268435428,268435429,268435430,268435431,268435432,16777194,1073741820,268435433,268435434,1073741821,268435435,268435436,268435437,268435438,268435439,268435440,268435441,268435442,1073741822,268435443,268435444,268435445,268435446,268435447,268435448,268435449,268435450,268435451,20,1016,1017,4090,8185,21,248,2042,1018,1019,249,2043,250,22,23,24,0,1,2,25,26,27,28,29,30,31,92,251,32764,32,4091,1020,8186,33,93,94,95,96,97,98,99,100,101,102,103,104,105,106,107,108,109,110,111,112,113,114,252,115,253,8187,524272,8188,16380,34,32765,3,35,4,36,5,37,38,39,6,116,117,40,41,42,7,43,118,44,8,9,45,119,120,121,122,123,32766,2044,16381,8189,268435452,1048550,4194258,1048551,1048552,4194259,4194260,4194261,8388569,4194262,8388570,8388571,8388572,8388573,8388574,16777195,8388575,16777196,16777197,4194263,8388576,16777198,8388577,8388578,8388579,8388580,2097116,4194264,8388581,4194265,8388582,8388583,16777199,4194266,2097117,1048553,4194267,4194268,8388584,8388585,2097118,8388586,4194269,4194270,16777200,2097119,4194271,8388587,8388588,2097120,2097121,4194272,2097122,8388589,4194273,8388590,8388591,1048554,4194274,4194275,4194276,8388592,4194277,4194278,8388593,67108832,67108833,1048555,524273,4194279,8388594,4194280,33554412,67108834,67108835,67108836,134217694,134217695,67108837,16777201,33554413,524274,2097123,67108838,134217696,134217697,67108839,134217698,16777202,2097124,2097125,67108840,67108841,268435453,134217699,134217700,134217701,1048556,16777203,1048557,2097126,4194281,2097127,2097128,8388595,4194282,4194283,33554414,33554415,16777204,16777205,67108842,8388596,67108843,134217702,67108844,67108845,134217703,134217704,134217705,134217706,134217707,268435454,134217708,134217709,134217710,134217711,134217712,67108846,1073741823];
    const huffmanBits = [13,23,28,28,28,28,28,28,28,24,30,28,28,30,28,28,28,28,28,28,28,28,30,28,28,28,28,28,28,28,28,28,6,10,10,12,13,6,8,11,10,10,8,11,8,6,6,6,5,5,5,6,6,6,6,6,6,6,7,8,15,6,12,10,13,6,7,7,7,7,7,7,7,7,7,7,7,7,7,7,7,7,7,7,7,7,7,7,8,7,8,13,19,13,14,6,15,5,6,5,6,5,6,6,6,5,7,7,6,6,6,5,6,7,6,5,5,6,7,7,7,7,7,15,11,14,13,28,20,22,20,20,22,22,22,23,22,23,23,23,23,23,24,23,24,24,22,23,24,23,23,23,23,21,22,23,22,23,23,24,22,21,20,22,22,23,23,21,23,22,22,24,21,22,23,23,21,21,22,21,23,22,23,23,20,22,22,22,23,22,22,23,26,26,20,19,22,23,22,25,26,26,26,27,27,26,24,25,19,21,26,27,27,26,27,24,21,21,26,26,28,27,27,27,20,24,20,21,22,21,21,23,22,22,25,25,24,24,26,23,26,27,26,26,27,27,27,27,27,28,27,27,27,27,27,26,30];
    let huffmanTree;
    function huffman(bytes) {
        if (!huffmanTree) {
            huffmanTree = {};
            huffmanCodes.forEach((code, symbol) => {
                let node = huffmanTree;
                for (let bit = huffmanBits[symbol] - 1; bit >= 0; bit--) {
                    const n = Math.floor(code / Math.pow(2, bit)) % 2;
                    node = node[n] || (node[n] = {});
                }
                node.symbol = symbol;
            });
        }
        let node = huffmanTree, out = '', tail = 0, padding = 0;
        bytes.forEach(byte => {
            for (let i = 7; i >= 0; i--) {
                const bit = (byte >> i) & 1;
                node = node[bit]; tail++; padding = (padding << 1) | bit;
                if (!node) throw new Error('invalid HPACK Huffman code');
                if (node.symbol !== undefined) {
                    if (node.symbol === 256) throw new Error('HPACK EOS in string');
                    out += String.fromCharCode(node.symbol); node = huffmanTree; tail = 0; padding = 0;
                }
            }
        });
        if (node !== huffmanTree && (tail > 7 || padding !== (1 << tail) - 1))
            throw new Error('invalid HPACK padding');
        return out;
    }
    function decoder() {
        const table = [];
        let size = 0, capacity = 4096, allowedCapacity = 4096;
        function evict() { while (size > capacity && table.length) size -= table.pop().size; }
        return {
            setCapacity(n) { allowedCapacity = Math.min(n, maxHeaders); },
            decode(bytes) {
                let offset = 0, headerBytes = 0, began = false;
                const headers = [];
                function integer(prefix) {
                    if (offset >= bytes.length) throw new Error('short HPACK integer');
                    const mask = (1 << prefix) - 1;
                    let n = bytes[offset++] & mask, shift = 0;
                    if (n < mask) return n;
                    for (;;) {
                        if (offset >= bytes.length || shift > 28) throw new Error('HPACK integer overflow');
                        const b = bytes[offset++]; n += (b & 127) * Math.pow(2, shift);
                        if (!(b & 128)) return n;
                        shift += 7;
                    }
                }
                function string() {
                    const coded = bytes[offset] & 128, n = integer(7);
                    if (offset + n > bytes.length) throw new Error('short HPACK string');
                    const data = bytes.subarray(offset, offset + n); offset += n;
                    return coded ? huffman(data) : ascii(data);
                }
                function indexed(n) {
                    const pair = n <= 61 ? staticHeaders[n - 1] : table[n - 62]?.pair;
                    if (!pair) throw new Error('HPACK index unavailable (attach after handshake?)');
                    return pair;
                }
                while (offset < bytes.length) {
                    const b = bytes[offset];
                    let pair;
                    if (b & 128) pair = indexed(integer(7));
                    else if ((b & 224) === 32) {
                        if (began) throw new Error('late HPACK table update');
                        capacity = integer(5);
                        if (capacity > allowedCapacity) throw new Error('HPACK table capacity exceeds limit');
                        evict(); continue;
                    } else {
                        const incremental = !!(b & 64), index = integer(incremental ? 6 : 4);
                        pair = [index ? indexed(index)[0] : string(), string()];
                        if (incremental) {
                            const entry = { pair, size: pair[0].length + pair[1].length + 32 };
                            table.unshift(entry); size += entry.size; evict();
                        }
                    }
                    began = true;
                    headerBytes += pair[0].length + pair[1].length;
                    if (headerBytes > maxHeaders) throw new Error('HTTP/2 header limit');
                    headers.push({ name: pair[0], value: pair[1] });
                }
                return headers;
            }
        };
    }
    function http2(connection, direction, bytes) {
        const state = connection[direction];
        state.buffer = join(state.buffer, bytes);
        while (state.buffer.length >= 9) {
            const b = state.buffer, n = b[0] * 65536 + b[1] * 256 + b[2];
            if (n > 1048576) throw new Error('HTTP/2 frame limit');
            if (b.length < n + 9) return;
            const type = b[3], flags = b[4], id = ((b[5] & 127) * 16777216 + b[6] * 65536 + b[7] * 256 + b[8]);
            let data = b.slice(9, n + 9);
            state.buffer = b.slice(n + 9);
            if (state.continuation && (type !== 9 || id !== state.continuation.id))
                throw new Error('HTTP/2 missing CONTINUATION');
            if (type === 4 && !(flags & 1)) {
                if (data.length % 6) throw new Error('invalid HTTP/2 SETTINGS');
                for (let i = 0; i < data.length; i += 6) {
                    const setting = data[i] * 256 + data[i + 1];
                    const v = data[i + 2] * 16777216 + data[i + 3] * 65536 + data[i + 4] * 256 + data[i + 5];
                    if (setting === 1) connection[direction === 'read' ? 'write' : 'read'].decoder.setCapacity(v);
                }
            } else if (type === 1 || type === 9) {
                if (!id) throw new Error('HTTP/2 HEADERS without stream');
                if (type === 1) {
                    if (flags & 8) {
                        const padding = data[0];
                        if (padding === undefined || padding >= data.length) throw new Error('invalid HTTP/2 padding');
                        data = data.slice(1, data.length - padding);
                    }
                    if (flags & 32) {
                        if (data.length < 5) throw new Error('short HTTP/2 priority');
                        data = data.slice(5);
                    }
                    state.continuation = { id, data, end: !!(flags & 1) };
                } else {
                    if (!state.continuation) throw new Error('unexpected HTTP/2 CONTINUATION');
                    state.continuation.data = join(state.continuation.data, data);
                }
                if (state.continuation.data.length > maxHeaders) throw new Error('HTTP/2 header block limit');
                if (!(flags & 4)) continue;
                const block = state.continuation; state.continuation = null;
                const headers = state.decoder.decode(block.data);
                let flow = connection.streams.get(id);
                if (direction === 'write' && !flow) {
                    flow = createFlow(connection, headers, value(headers, ':method'), value(headers, ':path') || '/',
                        'HTTP/2', id);
                    if (connection.streams.size >= 256) throw new Error('HTTP/2 stream limit');
                    connection.streams.set(id, flow);
                } else if (!flow) { stats.orphanResponses++; continue; }
                else if (direction === 'read') {
                    const status = Number(value(headers, ':status'));
                    if (status >= 100 && status < 200) continue;
                    if (status) {
                        flow.response = Object.assign(bodyState(headers), { status, statusText: '' });
                        flow.response._keep = flow.visible;
                        flow.state = 'receiving';
                    } else if (flow.response) flow.response.trailers = headers;
                } else flow.request.trailers = headers;
                update(flow);
                if (block.end) finish(flow, direction);
                if (flow.request.complete && flow.response?.complete) connection.streams.delete(id);
            } else if (type === 0) {
                const flow = connection.streams.get(id);
                if (!flow) continue;
                if (flags & 8) {
                    const padding = data[0];
                    if (padding === undefined || padding >= data.length) throw new Error('invalid HTTP/2 padding');
                    data = data.slice(1, data.length - padding);
                }
                const message = flow[direction === 'write' ? 'request' : 'response'];
                if (!message) throw new Error('HTTP/2 DATA before HEADERS');
                bodyAdd(message, data);
                if (flags & 1) finish(flow, direction);
                if (flow.request.complete && flow.response?.complete) connection.streams.delete(id);
            } else if (type === 3) {
                const flow = connection.streams.get(id);
                if (flow) { finish(flow, direction, 'HTTP/2 RST_STREAM'); connection.streams.delete(id); }
            } else if (type === 7) {
                // GOAWAY 中未被接受的流保留错误状态；已接受的流仍可读完。
                if (data.length < 8) throw new Error('short HTTP/2 GOAWAY');
                const last = (data[0] & 127) * 16777216 + data[1] * 65536 + data[2] * 256 + data[3];
                connection.streams.forEach((flow, stream) => {
                    if (stream > last) { finish(flow, direction, 'HTTP/2 GOAWAY'); connection.streams.delete(stream); }
                });
            } else if (type === 5) {
                // 跳过 PUSH_PROMISE 会丢失共享 HPACK 表更新，后续头可能被错误解码。
                throw new Error('HTTP/2 server push is not supported');
            }
        }
    }

    function closeConnection(key, reason) {
        const connection = connections.get(String(key));
        if (!connection) return;
        const read = connection.read;
        if (read.phase === 'close' && read.flow) {
            finish(read.flow, 'read', reason); connection.queue.shift();
        }
        connection.queue.concat(Array.from(connection.streams.values())).forEach(flow => {
            if (flow.state !== 'complete' && flow.state !== 'error') finish(flow, 'read', reason || 'TLS connection closed');
        });
        connections.delete(String(key));
    }
    function connectionFor(key) {
        key = String(key);
        if (connections.has(key)) return connections.get(key);
        if (connections.size >= maxConnections) closeConnection(connections.keys().next().value, 'connection cache limit');
        function state() { return { phase: 'headers', buffer: new Uint8Array(0), decoder: decoder() }; }
        const c = { id: ++connectionSequence, key, protocol: null, queue: [], streams: new Map(),
            write: state(), read: state(), probe: { write: new Uint8Array(0), read: new Uint8Array(0) } };
        connections.set(key, c);
        return c;
    }
    function feed(key, direction, bytes) {
        const connection = connectionFor(key);
        try {
            if (!connection.protocol) {
                connection.probe[direction] = join(connection.probe[direction], bytes);
                const write = connection.probe.write, read = connection.probe.read;
                const preface = 'PRI * HTTP/2.0\r\n\r\nSM\r\n\r\n';
                if (write.length && preface.startsWith(ascii(write.subarray(0, Math.min(write.length, 24))))) {
                    if (write.length < 24) return;
                    connection.protocol = 'h2'; connection.probe.write = write.slice(24);
                } else if (write.length >= 4) connection.protocol = 'h1';
                else if (read.length >= 5 && ascii(read.subarray(0, 5)) === 'HTTP/') connection.protocol = 'h1';
                else {
                    if (write.length + read.length > maxHeaders) throw new Error('unrecognized TLS application protocol');
                    return;
                }
                const parser = connection.protocol === 'h2' ? http2 : http1;
                parser(connection, 'write', connection.probe.write);
                parser(connection, 'read', connection.probe.read);
                connection.probe = null;
            } else if (connection.protocol === 'h1') http1(connection, direction, bytes);
            else if (connection.protocol === 'h2') http2(connection, direction, bytes);
        } catch (error) {
            stats.parseErrors++;
            stats.parseErrorReasons[error.message] = (stats.parseErrorReasons[error.message] || 0) + 1;
            connection.queue.concat(Array.from(connection.streams.values())).forEach(flow =>
                finish(flow, direction, error.message));
            connection.protocol = 'unsupported'; connection.write.buffer = connection.read.buffer = new Uint8Array(0);
            connection.probe = null; stats.unsupported++;
        }
    }
    let lastStatus=0;
    function capture(ssl, direction, buffer, amount) {
        if (!amount || amount < 0) return;
        stats[direction === 'write' ? 'writes' : 'reads']++;
        stats.bytes += amount;
        // 每次只拷贝有限片段；大实体不累积完整原始数据。
        for (let offset = 0; offset < amount; offset += 16384) {
            const n = Math.min(16384, amount - offset);
            feed(String(ssl), direction, new Uint8Array(buffer.add(offset).readByteArray(n)));
        }
        if(storage&&!storageError&&Date.now()-lastStatus>1000){
            lastStatus=Date.now();
            try{storage.status();}catch(error){storageError=error.message;}
        }
        storage?.flush();
    }
    function install(module) {
        ['SSL_write', 'SSL_write_ex', 'SSL_write_ex2', 'SSL_read', 'SSL_read_ex'].forEach(name => {
            const address = Module.findExportByName(module, name);
            if (!address || hooks.has(String(address))) return;
            const extended = name.includes('_ex'), direction = name.startsWith('SSL_write') ? 'write' : 'read';
            const hook = Interceptor.attach(address, {
                onEnter(args) {
                    this.ssl = args[0]; this.buffer = args[1];
                    this.amount = extended ? Number(args[2].toString()) : args[2].toInt32();
                    this.count = extended ? args[name === 'SSL_write_ex2' ? 4 : 3] : null;
                    // _ex 的实现可能调用基础入口；同一线程同一方向只记最外层一次。
                    this.key = this.threadId + ':' + direction + ':' + this.ssl;
                    this.outer = !depth.get(this.key);
                    depth.set(this.key, (depth.get(this.key) || 0) + 1);
                },
                onLeave(retval) {
                    const d = (depth.get(this.key) || 1) - 1;
                    if (d) depth.set(this.key, d); else depth.delete(this.key);
                    if (!this.outer || retval.toInt32() <= 0) return;
                    const n = extended ? Number(this.count.readU64()) : retval.toInt32();
                    if (n > 0 && n <= this.amount) capture(this.ssl, direction, this.buffer, n);
                }
            });
            hooks.set(String(address), { name, module, hook });
        });
        const free = Module.findExportByName(module, 'SSL_free');
        if (free && !hooks.has(String(free))) {
            const hook = Interceptor.attach(free, { onEnter(args) {
                closeConnection(String(args[0]));
                storage?.flush();
            } });
            hooks.set(String(free), { name: 'SSL_free', module, hook });
        }
    }
    function scan() {
        Process.enumerateModules().filter(m => /ssl|boringssl|cronet/i.test(m.name)).forEach(m => install(m.path));
    }
    scan();
    for (const name of ['android_dlopen_ext', 'dlopen']) {
        const address = Module.findExportByName('libdl.so', name) || Module.findExportByName('libc.so', name);
        if (address && !hooks.has(String(address))) {
            const hook = Interceptor.attach(address, { onLeave(retval) { if (!retval.isNull()) scan(); } });
            hooks.set(String(address), { name, module: 'libdl.so', hook });
        }
    }
    const api = {
        stats() {
            return Object.assign({}, stats, { captureId, startedAt, hooks: Array.from(hooks.values()).map(h => h.name),
                flows: flows.size, connections: connections.size, revision,
                storagePath: storage?.metadata.path || '', storageError, diskBytes, diskFull });
        },
        snapshot(after, count) {
            after = Number(after) || 0;
            let size = 0, cursor = after;
            const result = [];
            const changed = Array.from(flows.values()).filter(f => f.revision > after).sort((a, b) => a.revision - b.revision);
            for (const flow of changed) {
                const item = serialFlow(flow), n = JSON.stringify(item).length;
                if (result.length && (size + n > 600000 || result.length >= (count || 32))) break;
                size += n; result.push(item); cursor = flow.revision;
            }
            return { captureId, startedAt, revision: cursor, latestRevision: revision, flows: result,
                retainedIds: Array.from(flows.keys()), stats: api.stats() };
        },
        flows() { return Array.from(flows.values()).map(serialFlow); },
        clear() { flows.forEach(f=>{discardBody(f);f.visible=false;});flows.clear(); return true; },
        _feed(key, bytes, direction) {
            if (typeof bytes === 'string') bytes = Uint8Array.from(bytes, c => c.charCodeAt(0) & 255);
            feed(key, direction || 'write', new Uint8Array(bytes));
            storage?.flush();
            return flows.size;
        },
        _close(key) { closeConnection(key); storage?.flush(); return true; }
    };
    globalThis.sslWriter = api;
    if (typeof rpc !== 'undefined') rpc.exports = api;
})();

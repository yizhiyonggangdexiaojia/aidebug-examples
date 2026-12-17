/*
 * aidebug 内嵌 QuickJS 运行时的全局类型声明，仅用于编辑器补全。
 *
 * 在 Hook 脚本顶部加：
 *   /// <reference path="../../types/aidebug.d.ts" />
 * 或用项目根目录的 jsconfig.json 自动包含。
 *
 * 这些声明描述的是当前实现，不是完整的 Frida API；未声明的成员不要假定存在。
 */

type NativePointerValue = NativePointer | number | bigint | string;

/** Owned descriptor. from() duplicates; detach() transfers responsibility to native code. */
declare class FileDescriptor {
    private constructor();
    static from(fd: number): FileDescriptor;
    readonly fd: number;
    readonly peer: { pid: number; uid: number; gid: number };
    read(size?: number, timeoutMs?: number): ArrayBuffer;
    readExact(size: number, timeoutMs?: number): ArrayBuffer;
    readText(size?: number, timeoutMs?: number): string;
    write(value: string | ArrayBuffer | ArrayBufferView, timeoutMs?: number): number;
    seek(offset: number, whence?: 0 | 1 | 2): number;
    sendFd(file: FileDescriptor, timeoutMs?: number): void;
    receiveFd(timeoutMs?: number): FileDescriptor;
    close(): void;
    detach(): number;
}
declare class CompanionConnection {
    private constructor();
    readonly pid: number;
    /** Diagnostic only: the descriptor carries the framework's framed JS protocol. */
    readonly fd: number;
    readonly closed: boolean;
    /** Synchronous completion value; JS errors throw without closing the connection.
     * Transport failure/timeout closes it. Source and response limit: 16 MiB. */
    execJS<T = unknown>(source: string, timeoutMs?: number): T;
    /** Send CLOSE and wait for the service to reap this child; idempotent. */
    close(): void;
}
/** Explicitly create one independent root child. root.js is optional initialization. */
declare function connectCompanion(timeoutMs?: number): CompanionConnection;
declare const Companion: { connect: typeof connectCompanion };
/** Shared by companion and adctl js; Native API addresses belong to this root process. */
declare const Root: {
    readonly uid: number;
    readonly pid: number;
    readonly moduleDir: string;
    open(path: string, mode?: 'r' | 'w' | 'a' | 'r+' | 'w+'): FileDescriptor;
    /** Runs /system/bin/sh; combined stdout/stderr, timeout 1..5000 ms. */
    exec(command: string, timeoutMs?: number): { code: number; output: string };
};
type NativeFunctionArgumentType =
    | 'pointer' | 'bool' | 'float' | 'double'
    | 'char' | 'uchar' | 'short' | 'ushort'
    | 'int' | 'uint' | 'long' | 'ulong'
    | 'int64' | 'uint64' | 'ssize_t' | 'size_t';
type NativeFunctionReturnType = NativeFunctionArgumentType | 'void';
type NativeFunctionValue = NativePointer | number | bigint | boolean | string;

declare class NativePointer {
    readonly $v: bigint;
    constructor(value: NativePointerValue);
    add(other: NativePointerValue): NativePointer;
    sub(other: NativePointerValue): NativePointer;
    and(other: NativePointerValue): NativePointer;
    or(other: NativePointerValue): NativePointer;
    xor(other: NativePointerValue): NativePointer;
    shl(count: number): NativePointer;
    shr(count: number): NativePointer;
    not(): NativePointer;
    isNull(): boolean;
    equals(other: NativePointerValue): boolean;
    compare(other: NativePointerValue): number;
    toInt32(): number;
    toUInt32(): number;
    toString(): string;
    toJSON(): string;
    readU8(): number;
    readS8(): number;
    readU16(): number;
    readS16(): number;
    readU32(): number;
    readS32(): number;
    readU64(): bigint;
    readS64(): bigint;
    readFloat(): number;
    readDouble(): number;
    readPointer(): NativePointer;
    /** Omitted/-1 reads to NUL; 0 reads nothing; bad addresses throw. */
    readCString(length?: number): string | null;
    /** Rejects invalid UTF-8. */
    readUtf8String(length?: number): string | null;
    readByteArray(size: number): ArrayBuffer;
    writeU8(value: number): NativePointer;
    writeU16(value: number): NativePointer;
    writeU32(value: number): NativePointer;
    writeU64(value: NativePointerValue): NativePointer;
    writeS64(value: NativePointerValue): NativePointer;
    writeFloat(value: number): NativePointer;
    writeDouble(value: number): NativePointer;
    writePointer(value: NativePointerValue): NativePointer;
    writeUtf8String(text: string): NativePointer;
    writeCString(text: string): NativePointer;
    writeByteArray(bytes: ArrayBuffer | Uint8Array): NativePointer;
    /** 修改当前 Hook 上下文中的 x0。 */
    replace(value: NativePointerValue): NativePointer;
}

declare const NULL: NativePointer;
declare function ptr(value: NativePointerValue): NativePointer;

interface MemoryApi {
    alloc(size: number): NativePointer;
    allocUtf8String(text: string): NativePointer;
    free(address: NativePointerValue): boolean;
    readByteArray(address: NativePointerValue, size: number): ArrayBuffer;
    writeByteArray(address: NativePointerValue, bytes: ArrayBuffer | Uint8Array): void;
    readUtf8String(address: NativePointerValue, size?: number): string | null;
    writeUtf8String(address: NativePointerValue, text: string): void;
    protect(address: NativePointerValue, size: number, protection: number): boolean;
    scan(address: NativePointerValue, size: number, pattern: number[] | Uint8Array): NativePointer[];
}

declare const Memory: MemoryApi;

interface QRegister {
    lo: NativePointer;
    hi: NativePointer;
}

interface CpuContext {
    x0: NativePointer; x1: NativePointer; x2: NativePointer; x3: NativePointer;
    x4: NativePointer; x5: NativePointer; x6: NativePointer; x7: NativePointer;
    x8: NativePointer; x9: NativePointer; x10: NativePointer; x11: NativePointer;
    x12: NativePointer; x13: NativePointer; x14: NativePointer; x15: NativePointer;
    x16: NativePointer; x17: NativePointer; x18: NativePointer; x19: NativePointer;
    x20: NativePointer; x21: NativePointer; x22: NativePointer; x23: NativePointer;
    x24: NativePointer; x25: NativePointer; x26: NativePointer; x27: NativePointer;
    x28: NativePointer; x29: NativePointer; x30: NativePointer;
    fp: NativePointer;
    lr: NativePointer;
    sp: NativePointer;
    pc: NativePointer;
    nzcv: NativePointer;
    fpcr: NativePointer;
    fpsr: NativePointer;
    q0: QRegister; q1: QRegister; q2: QRegister; q3: QRegister;
    q4: QRegister; q5: QRegister; q6: QRegister; q7: QRegister;
    q8: QRegister; q9: QRegister; q10: QRegister; q11: QRegister;
    q12: QRegister; q13: QRegister; q14: QRegister; q15: QRegister;
    q16: QRegister; q17: QRegister; q18: QRegister; q19: QRegister;
    q20: QRegister; q21: QRegister; q22: QRegister; q23: QRegister;
    q24: QRegister; q25: QRegister; q26: QRegister; q27: QRegister;
    q28: QRegister; q29: QRegister; q30: QRegister; q31: QRegister;
}

interface HookFrame {
    context: CpuContext;
    threadId: number;
    returnAddress: NativePointer;
    depth: number;
    errno: number;
    /** onEnter 与 onLeave 共享；可放任意临时数据。 */
    [key: string]: any;
}

interface AttachCallbacks {
    onEnter?(this: HookFrame, args: NativePointer[]): void;
    onLeave?(this: HookFrame, retval: NativePointer): NativePointer | void;
}

interface ReplacementFrame extends HookFrame {
    callOriginal(...args: NativePointerValue[]): NativePointer;
}

type ReplacementFunction = (this: ReplacementFrame, ...args: NativePointer[]) =>
    NativePointer | number | bigint | void;

interface HookOptions {
    /** The first listener selects the site's register; subsequent listeners share its patch. */
    jumpRegister?: number;
}

interface InterceptorApi {
    /** Independent listener handle; same-kind listeners share a patch. Returns 0 with a warning on an instruction Hook conflict. */
    attach(target: NativePointerValue, callbacks: AttachCallbacks, options?: HookOptions): number;
    /** Full LDR/BR instruction Hook; supports multiple listeners, no onLeave or LR rewrite. Returns 0 with a warning on a function Hook conflict. */
    attach(target: NativePointerValue,
           callback: (this: HookFrame, args: NativePointer[]) => void,
           options?: HookOptions): number;
    /** Returns 0 with a warning if an instruction Hook already owns the address. */
    replace(target: NativePointerValue, replacement: ReplacementFunction | NativeCallback,
            options?: HookOptions): number;
    /** Removes only this listener; the last listener restores the site's instructions. */
    detach(id: number): boolean;
    detachAll(): void;
    flush(): void;
}

declare const Interceptor: InterceptorApi;

interface NativeFunctionConstructor {
    new (address: NativePointerValue, returnType: NativeFunctionReturnType,
         argumentTypes: NativeFunctionArgumentType[], abi?: 'default' | 'sysv'):
        (...args: NativeFunctionValue[]) => any;
}

declare const NativeFunction: NativeFunctionConstructor;

declare class NativeCallback extends NativePointer {
    constructor(callback: (this: { threadId: number; returnAddress: NativePointer },
                           ...args: any[]) => any,
                returnType: NativeFunctionReturnType,
                argumentTypes: NativeFunctionArgumentType[], abi?: 'default' | 'sysv');
    /** 先取消原生注册/替换；卸载所属脚本时自动失效，晚到调用返回零。 */
    dispose(): void;
}

interface NativeModule {
    name: string;
    path: string;
    base: NativePointer;
    /** 模块映射大小，单位为字节。 */
    size: number;
}

interface ModuleExport {
    name: string;
    address: NativePointer;
    size: number;
}

interface ProcessApi {
    id: number;
    /** 初始化时的完整进程名（保留 :子进程 后缀）；无法读取时为 null。 */
    name: string | null;
    arch: string;
    pointerSize: number;
    pageSize: number;
    getCurrentThreadId(): number;
    enumerateModules(): NativeModule[];
    findModuleByName(name: string): NativeModule | null;
    getModuleByName(name: string): NativeModule;
    findModuleByAddress(address: NativePointerValue): NativeModule | null;
    getModuleByAddress(address: NativePointerValue): NativeModule;
    findRangeByAddress(address: NativePointerValue): NativeModule | null;
}

declare const Process: ProcessApi;

interface ModuleApi {
    findExportByName(module: string | null, name: string): NativePointer | null;
    getExportByName(module: string | null, name: string): NativePointer;
    findBaseAddress(name: string): NativePointer | null;
    getBaseAddress(name: string): NativePointer;
    enumerateExports(module: string, pattern?: string): ModuleExport[];
}

declare const Module: ModuleApi;

interface ThreadInfo {
    id: number;
    name: string;
}

interface ThreadApi {
    /** 同步休眠当前线程，接受 0 到 2147483647 的整数毫秒，计入执行超时。 */
    sleep(milliseconds: number): void;
    backtrace(context?: CpuContext, backtracer?: number): NativePointer[];
    enumerateThreadsSync(): ThreadInfo[];
}

declare const Thread: ThreadApi;

interface DebugSymbolInfo {
    address: NativePointer;
    name: string | null;
    moduleName: string | null;
    toString(): string;
}

declare const DebugSymbol: {
    fromAddress(address: NativePointerValue): DebugSymbolInfo;
};

declare const Backtracer: {
    ACCURATE: number;
    FUZZY: number;
};

interface JavaMethodInfo {
    declaringClass: string;
    name: string;
    signature: string;
    static: boolean;
}

interface JavaFieldInfo {
    declaringClass: string;
    name: string;
    signature: string;
    static: boolean;
}

interface JavaMethodGroup {
    /** 在原调用线程直接执行 Java 实例方法；result 映射原返回值，整数映射原参数。 */
    attachFilter(listener: JavaObject, method: string, mapping: Array<number | 'result'>): number[];
    (...args: any[]): any;
    overload(...parameterTypes: string[]): JavaMethodGroup;
    implementation?: (this: any, ...args: any[]) => any;
    /** 观察式 Hook；onLeave 返回非 undefined 时替换原返回值。
     *  onLeave 声明第二个形参时会收到本次调用的参数数组。 */
    attach(callbacks: {
        onEnter?(this: JavaObject | null, ...args: any[]): void | undefined;
        onLeave?(this: { $className: string }, value: any, args?: any[]): any;
    }): number[];
    call(self: any, ...args: any[]): any;
    apply(self: any, args: any[]): any;
    overloads: JavaMethodInfo[];
}

interface JavaFieldGroup {
    value: any;
    get(): any;
    set(value: any): void;
}

interface JavaObject {
    $h: bigint;
    $className: string;
    $class: JavaClass;
    /** Idempotent. Owned globals are released once; borrowed callback refs are not deleted.
     * Using a disposed wrapper or expired borrowed ref throws before entering JNI. */
    $dispose(): void;
    toString(): string;
    hashCode(): number;
    [name: string]: any;
}

interface JavaClass {
    $className: string;
    $loader: number;
    $new(...args: any[]): JavaObject;
    $methods: JavaMethodInfo[];
    $fields: JavaFieldInfo[];
    class: number;
    [name: string]: any;
}

interface JavaClassLoader {
    id: NativePointer;
    object: NativePointer;
    description: string;
}

interface JavaApi {
    /** 应用 loader 未就绪时每 30ms 检查并排队；就绪后直接执行。 */
    perform<T>(fn: () => T): T | void;
    /** 确保当前线程有 JNIEnv，检查应用 loader 后立即执行，不等待 Application。 */
    performNow<T>(fn: () => T): T;
    use(name: string, loader?: number | JavaClassLoader | JavaObject): JavaClass;
    cast(object: JavaObject | NativePointerValue, klass: string | JavaClass): JavaObject;
    enumerateClassLoadersSync(): JavaClassLoader[];
    enumerateClassLoaders(callbacks: {
        onMatch?: (loader: JavaClassLoader) => void;
        onComplete?: () => void;
    }): void;
    ClassFactory: {
        get(loader: number | JavaClassLoader | JavaObject): { use(name: string): JavaClass };
    };
    array(type: string, values: any[]): never;
}

declare const Java: JavaApi;

declare function send(payload: any): void;

/** 回调串行执行；脚本卸载会取消它创建的定时任务。 */
declare function setTimeout(fn: (...args: any[]) => void, delay?: number, ...args: any[]): number;
declare function setInterval(fn: (...args: any[]) => void, delay?: number, ...args: any[]): number;
declare function clearTimeout(id: number): void;
declare function clearInterval(id: number): void;

declare const console: {
    log(...args: any[]): void;
    warn(...args: any[]): void;
    error(...args: any[]): void;
    debug(...args: any[]): void;
};

declare function hexdump(target: NativePointerValue | ArrayBuffer | ArrayBufferView,
                         options?: {
                             offset?: number;
                             length?: number;
                             header?: boolean;
                             ansi?: boolean;
                         }): string;

/** 内部原生桥；接口可能随版本变化，业务脚本优先使用上面的 Frida 风格 API。 */
interface ShadowStatus {
    enabled: boolean;
    supported: boolean;
    system: boolean;
}

interface ShadowApi {
    /** 为新安装的地址选择后端；已有 Hook 沿用原后端直到卸载。 */
    enable(enabled: boolean): boolean;
    status(): ShadowStatus;
}

/** 默认普通补丁。仅在脚本中显式开启时使用 textShadow 内核接口。 */
declare const TextShadow: {
    enable(enabled?: boolean): boolean;
    status(): ShadowStatus;
};

declare const native: {
    shadow: ShadowApi;
    [key: string]: any;
};

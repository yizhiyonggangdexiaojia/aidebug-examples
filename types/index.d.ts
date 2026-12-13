export type SessionMode = 'spawn' | 'attach' | 'reuse';
export interface SessionOptions {
    serial?: string;
    process?: string;
    package?: string;
    port?: number;
    pid?: number;
    mode?: SessionMode;
    secret?: string;
    verbose?: boolean;
}
export interface SessionInfo {
    pid: number;
    state: 'paused' | 'running';
    mode: SessionMode;
    apiVersion: string;
    runtime: {
        textShadowEnabled: boolean;
        inlineHookMode: boolean;
        javaHookReady: boolean;
        nativeCallbacks: number;
        nativeCallbackAddresses: number;
        callbackTimeoutMs: number;
        callbackMaxDepth: number;
        guardReason: number;
    };
    [key: string]: any;
}
export interface ScriptInfo { id: number; name: string; loaded: boolean; hooks?: number; }
export interface Message { type: 'send' | 'log'; scriptId: number; payload?: any; message?: string; level?: string; }
export class RpcError extends Error { code: number | string; data: Record<string, any>; }
export class Script {
    readonly id: number;
    readonly name: string;
    readonly loaded: boolean;
    readonly exports: Record<string, (...args: any[]) => Promise<any>>;
    load(): Promise<ScriptInfo>;
    unload(): Promise<{ id: number; detached: number }>;
    remove(): Promise<{ id: number; detached: number }>;
    call<T = any>(method: string, ...args: any[]): Promise<T>;
    on(event: 'message', callback: (message: Message, data: null) => void): this;
    off(event: 'message', callback: (message: Message, data: null) => void): this;
}
export class Session {
    constructor(options?: SessionOptions);
    readonly state: 'closed' | 'opening' | 'paused' | 'running';
    readonly pid: number | null;
    open(options?: SessionOptions): Promise<SessionInfo>;
    resume(): Promise<SessionInfo>;
    info(): Promise<SessionInfo>;
    createScript(code: string, name?: string): Promise<Script>;
    loadScript(id: number): Promise<ScriptInfo>;
    unloadScript(id: number): Promise<any>;
    removeScript(id: number): Promise<any>;
    listScripts(): Promise<ScriptInfo[]>;
    eval<T = any>(code: string, options?: { timeout?: number }): Promise<T>;
    request<T = any>(method: string, params?: Record<string, any>): Promise<T>;
    pollEvents(limit?: number): Promise<{ events: any[]; dropped: number }>;
    hookList(): Promise<any[]>;
    hookStats(): Promise<any>;
    detach(id: number): Promise<boolean>;
    detachAll(): Promise<void>;
    close(dispose?: boolean): Promise<{ state: 'closed'; agentRetained?: boolean; cleanup?: any }>;
    on(event: 'message', callback: (message: Message, data: null) => void): this;
    on(event: 'messageError', callback: (error: Error) => void): this;
    off(event: string, callback: (...args: any[]) => void): this;
}
export { Session as SessionHost };
export interface ProcessTarget {
    index: number;
    process: string;
    pid: number | null;
    status: 'waiting' | 'connecting' | 'paused' | 'running' | 'exited' | 'failed' | 'closed';
    mode?: SessionMode;
    active: boolean;
    error?: string;
}
export interface ProcessMessage { process: string; pid: number; payload: Message; }
export class SessionGroup {
    constructor(options: Omit<SessionOptions, 'process' | 'pid' | 'port' | 'package'> & {
        processes: string[] | string;
    });
    readonly current: Session;
    readonly active: string | null;
    readonly state: 'closed' | 'opening' | 'running';
    readonly messageError: Error | null;
    open(options?: { source?: string; name?: string; deferResume?: boolean }): Promise<ProcessTarget[]>;
    listProcesses(): ProcessTarget[];
    select(processOrPidOrIndex: string | number): Session;
    resume(): Promise<ProcessTarget[]>;
    eval<T = any>(code: string, options?: { timeout?: number }): Promise<T>;
    loadScript(code: string, name?: string): Promise<Record<string, Script>>;
    scripts(name: string): Record<string, Script>;
    removeScript(name: string): Promise<void>;
    pollEvents(limit?: number): Promise<{ events: ProcessMessage[]; dropped: number }>;
    close(dispose?: boolean): Promise<{ state: 'closed'; processes: ProcessTarget[] }>;
    on(event: 'message', callback: (message: ProcessMessage, data: null) => void): this;
    on(event: 'target', callback: (target: ProcessTarget) => void): this;
    on(event: 'messageError', callback: (error: Error) => void): this;
    off(event: string, callback: (...args: any[]) => void): this;
}
export const version: string;
export const manager: Record<string, any>;
export const TOOLS: any[];
export class AgentClient {
    constructor(options: { port: number; secret: string; connectTimeout?: number });
    connect(): Promise<void>;
    request<T = any>(method: string, params?: Record<string, any>): Promise<T>;
    close(): void;
}

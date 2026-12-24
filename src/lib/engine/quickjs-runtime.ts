import RELEASE_SYNC from '@jitl/quickjs-ng-wasmfile-release-sync';
import {
  newQuickJSWASMModuleFromVariant,
  type QuickJSDeferredPromise,
  type QuickJSHandle,
  type QuickJSWASMModule,
} from 'quickjs-emscripten-core';

export const QUICKJS_DEFAULT_MEMORY_LIMIT_BYTES = 32 * 1024 * 1024; // 32 MB
export const QUICKJS_DEFAULT_MAX_STACK_BYTES = 512 * 1024; // 512 KB

const QUICKJS_MAX_CONCURRENT = Math.max(
  1,
  Number(process.env.PERGUNTA_QUICKJS_MAX_CONCURRENCY) || 8
);
const QUICKJS_MAX_QUEUE = 32;

const globalForQuickJS = globalThis as typeof globalThis & {
  __perguntaQuickJSModulePromise?: Promise<QuickJSWASMModule>;
  __perguntaQuickJSSem?: {
    active: number;
    waiters: Array<{
      grant: () => void;
      cancel: () => void;
    }>;
  };
};

function getQuickJSSemaphore() {
  if (!globalForQuickJS.__perguntaQuickJSSem) {
    globalForQuickJS.__perguntaQuickJSSem = { active: 0, waiters: [] };
  }
  return globalForQuickJS.__perguntaQuickJSSem;
}

async function acquireQuickJSSlot(waitMs: number): Promise<() => void> {
  const sem = getQuickJSSemaphore();
  const makeRelease = () => {
    let released = false;
    return () => {
      if (released) return;
      released = true;
      const next = sem.waiters.shift();
      if (next) {
        next.grant();
      } else {
        sem.active = Math.max(0, sem.active - 1);
      }
    };
  };

  if (sem.active < QUICKJS_MAX_CONCURRENT) {
    sem.active += 1;
    return makeRelease();
  }

  if (sem.waiters.length >= QUICKJS_MAX_QUEUE) {
    throw new Error('Server script runtime is busy; please retry shortly');
  }

  return await new Promise<() => void>((resolve, reject) => {
    let settled = false;
    const waiter = {
      grant: () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(makeRelease());
      },
      cancel: () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(new Error('Server script runtime is busy; please retry shortly'));
      },
    };
    const timer = setTimeout(() => {
      const idx = sem.waiters.indexOf(waiter);
      if (idx !== -1) sem.waiters.splice(idx, 1);
      waiter.cancel();
    }, Math.max(100, Math.min(waitMs, 3000)));
    sem.waiters.push(waiter);
  });
}

export async function getQuickJSModule(): Promise<QuickJSWASMModule> {
  if (!globalForQuickJS.__perguntaQuickJSModulePromise) {
    const promise = newQuickJSWASMModuleFromVariant(RELEASE_SYNC);
    globalForQuickJS.__perguntaQuickJSModulePromise = promise;
    promise.catch(() => {
      if (globalForQuickJS.__perguntaQuickJSModulePromise === promise) {
        globalForQuickJS.__perguntaQuickJSModulePromise = undefined;
      }
    });
  }
  return globalForQuickJS.__perguntaQuickJSModulePromise;
}

export interface QuickJSExecuteOptions {
  code: string;
  filename?: string;
  timeoutMs: number;
  memoryLimitBytes?: number;
  maxStackSizeBytes?: number;
  globals?: Record<string, string>;
  syncFns?: Record<string, (...args: string[]) => string | null | undefined>;
  asyncFns?: Record<string, (...args: string[]) => Promise<string | null | undefined>>;
  onAbort?: () => void;
}

function formatQuickJSError(dump: unknown): string {
  if (typeof dump === 'string') return dump;
  if (dump && typeof dump === 'object') {
    const rec = dump as { name?: unknown; message?: unknown };
    if (typeof rec.message === 'string' && rec.message.length > 0) {
      return rec.message;
    }
    if (typeof rec.name === 'string' && rec.name.length > 0) {
      return rec.name;
    }
    try {
      return JSON.stringify(dump);
    } catch {
      return String(dump);
    }
  }
  return String(dump);
}

/**
 * Executes JavaScript inside a fresh, isolated QuickJS-NG WebAssembly runtime
 * with strict linear memory limits, stack limits, and CPU interrupt timeouts.
 * Only JSON-serialized primitive strings cross the WASM boundary.
 */
export async function executeInQuickJS(
  options: QuickJSExecuteOptions
): Promise<string> {
  const timeoutMs =
    Number.isFinite(options.timeoutMs) && options.timeoutMs > 0
      ? Math.floor(options.timeoutMs)
      : 2000;
  const releaseSlot = await acquireQuickJSSlot(timeoutMs);
  try {
    return await executeInQuickJSInner({ ...options, timeoutMs });
  } finally {
    releaseSlot();
  }
}

async function executeInQuickJSInner(
  options: QuickJSExecuteOptions & { timeoutMs: number }
): Promise<string> {
  const mod = await getQuickJSModule();
  const timeoutMs = options.timeoutMs;
  const memoryLimitBytes =
    typeof options.memoryLimitBytes === 'number' && options.memoryLimitBytes > 0
      ? options.memoryLimitBytes
      : QUICKJS_DEFAULT_MEMORY_LIMIT_BYTES;
  const maxStackSizeBytes =
    typeof options.maxStackSizeBytes === 'number' && options.maxStackSizeBytes > 0
      ? options.maxStackSizeBytes
      : QUICKJS_DEFAULT_MAX_STACK_BYTES;

  const deadlineWall = Date.now() + timeoutMs;
  const runtime = mod.newRuntime();
  runtime.setMemoryLimit(memoryLimitBytes);
  runtime.setMaxStackSize(maxStackSizeBytes);

  let aborted = false;
  let disposed = false;
  const timeoutMessage = `Script execution timed out after ${timeoutMs}ms`;

  runtime.setInterruptHandler(() => aborted || Date.now() >= deadlineWall);

  const vm = runtime.newContext();
  const trackedHandles: QuickJSHandle[] = [];
  const trackedDeferreds: QuickJSDeferredPromise[] = [];

  let resolveRun!: (value: string) => void;
  let rejectRun!: (reason: Error) => void;
  const runOutcome = new Promise<string>((resolve, reject) => {
    resolveRun = resolve;
    rejectRun = reject;
  });

  let runSettled = false;
  const settleResolve = (val: string) => {
    if (runSettled) return;
    runSettled = true;
    resolveRun(val);
  };
  const settleReject = (err: Error) => {
    if (runSettled) return;
    runSettled = true;
    rejectRun(err);
  };

  let timeoutHandle: ReturnType<typeof setTimeout> | undefined;

  const isTimedOut = () => aborted || Date.now() >= deadlineWall;

  const pumpPendingJobs = () => {
    if (disposed || runSettled) return;
    // Pump in small slices so microtask infinite loops yield to our deadline check
    let iterations = 0;
    while (!disposed && !runSettled && runtime.hasPendingJob()) {
      if (isTimedOut()) {
        aborted = true;
        options.onAbort?.();
        settleReject(new Error(timeoutMessage));
        return;
      }
      iterations += 1;
      if (iterations > 2000) {
        aborted = true;
        options.onAbort?.();
        settleReject(new Error(timeoutMessage));
        return;
      }
      const jobRes = runtime.executePendingJobs(16);
      if (jobRes.error) {
        const dumped = vm.dump(jobRes.error);
        jobRes.error.dispose();
        if (isTimedOut()) {
          settleReject(new Error(timeoutMessage));
        } else {
          settleReject(new Error(formatQuickJSError(dumped)));
        }
        return;
      }
    }
  };

  const timeoutPromise = new Promise<never>((_resolve, reject) => {
    timeoutHandle = setTimeout(() => {
      aborted = true;
      options.onAbort?.();
      reject(new Error(timeoutMessage));
    }, Math.max(1, deadlineWall - Date.now()));
  });

  try {
    // 1. Disable dynamic code evaluation globals inside QuickJS as defense-in-depth
    vm.setProp(vm.global, 'eval', vm.undefined);
    vm.setProp(vm.global, 'Function', vm.undefined);

    // 2. Inject serialized string globals (no host objects ever enter WASM)
    if (options.globals) {
      for (const [name, value] of Object.entries(options.globals)) {
        const h = vm.newString(value);
        vm.setProp(vm.global, name, h);
        h.dispose();
      }
    }

    // 2. Attach pure string-in/string-out sync bridge functions
    if (options.syncFns) {
      for (const [name, impl] of Object.entries(options.syncFns)) {
        const fnHandle = vm.newFunction(name, (...argHandles) => {
          const strArgs = argHandles.map((h) => vm.getString(h));
          const ret = impl(...strArgs);
          if (ret === null || ret === undefined) {
            return vm.null;
          }
          return vm.newString(String(ret));
        });
        vm.setProp(vm.global, name, fnHandle);
        trackedHandles.push(fnHandle);
      }
    }

    // 3. Attach pure string-in/Promise<string|null>-out async bridge functions
    if (options.asyncFns) {
      for (const [name, impl] of Object.entries(options.asyncFns)) {
        const fnHandle = vm.newFunction(name, (...argHandles) => {
          const strArgs = argHandles.map((h) => vm.getString(h));
          const deferred = vm.newPromise();
          trackedDeferreds.push(deferred);

          // Returning a promise handle immediately transfers a ref to QuickJS
          Promise.resolve()
            .then(() => {
              if (disposed || runSettled || isTimedOut()) {
                throw new Error(timeoutMessage);
              }
              return impl(...strArgs);
            })
            .then((resultStr) => {
              if (disposed || runSettled) return;
              try {
                if (resultStr === null || resultStr === undefined) {
                  deferred.resolve(vm.null);
                } else {
                  const valHandle = vm.newString(String(resultStr));
                  deferred.resolve(valHandle);
                  valHandle.dispose();
                }
                pumpPendingJobs();
              } catch (allocErr) {
                const msg =
                  allocErr instanceof Error ? allocErr.message : String(allocErr);
                settleReject(new Error(msg || 'QuickJS memory allocation failed'));
              }
            })
            .catch((err) => {
              if (disposed || runSettled) return;
              try {
                const msg = err instanceof Error ? err.message : String(err);
                const errHandle = vm.newError(msg);
                deferred.reject(errHandle);
                errHandle.dispose();
                pumpPendingJobs();
              } catch (allocErr) {
                const msg =
                  allocErr instanceof Error ? allocErr.message : String(allocErr);
                settleReject(new Error(msg || 'QuickJS error propagation failed'));
              }
            });

          return deferred.handle;
        });
        vm.setProp(vm.global, name, fnHandle);
        trackedHandles.push(fnHandle);
      }
    }

    // 4. Register internal host settlement callbacks so QuickJS delivers final JSON string
    const resolveCb = vm.newFunction('__hostDone', (valHandle) => {
      const str = vm.getString(valHandle);
      settleResolve(str);
    });
    vm.setProp(vm.global, '__hostDone', resolveCb);
    trackedHandles.push(resolveCb);

    const rejectCb = vm.newFunction('__hostFail', (errHandle) => {
      const msg = vm.getString(errHandle);
      settleReject(new Error(msg || 'Script execution failed'));
    });
    vm.setProp(vm.global, '__hostFail', rejectCb);
    trackedHandles.push(rejectCb);

    // 5. Evaluate code inside the isolated QuickJS realm
    const evalRes = vm.evalCode(options.code, options.filename ?? 'script.js');
    if (evalRes.error) {
      const dumped = vm.dump(evalRes.error);
      evalRes.error.dispose();
      if (isTimedOut()) {
        throw new Error(timeoutMessage);
      }
      throw new Error(formatQuickJSError(dumped));
    }
    evalRes.value.dispose();

    // 6. Pump initial microtasks
    pumpPendingJobs();

    // 7. Race script settlement against wall-clock deadline
    return await Promise.race([runOutcome, timeoutPromise]);
  } finally {
    disposed = true;
    aborted = true;
    if (timeoutHandle !== undefined) {
      clearTimeout(timeoutHandle);
    }
    // Suppress late rejections if timeout won
    runOutcome.catch(() => {});

    for (const deferred of trackedDeferreds) {
      try {
        if (deferred.alive) {
          deferred.dispose();
        }
      } catch {
        // Ignore already-disposed deferreds
      }
    }
    for (const handle of trackedHandles) {
      try {
        if (handle.alive) {
          handle.dispose();
        }
      } catch {
        // Ignore already-disposed handles
      }
    }
    try {
      vm.dispose();
    } catch {
      // Ignore dispose errors on interrupted context
    }
    try {
      runtime.dispose();
    } catch {
      // Ignore dispose errors on interrupted runtime
    }
  }
}

export interface GeminiThrottleOptions {
  origFetch: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
  minIntervalMs?: number;
  retryDelaysMs?: readonly number[];
  now?: () => number;
  sleep?: (ms: number, signal?: AbortSignal | null) => Promise<void>;
}

export function extractGeminiModelKey(input: RequestInfo | URL): string {
  const urlStr =
    typeof input === 'string'
      ? input
      : input instanceof URL
        ? input.toString()
        : input.url;
  const match = urlStr.match(/\/models\/([^:?/]+)/);
  return match?.[1] || '__default__';
}

export function createAbortError(): Error {
  try {
    return new DOMException('Aborted', 'AbortError');
  } catch {
    const err = new Error('Aborted');
    err.name = 'AbortError';
    return err;
  }
}

export function sleepWithSignal(
  ms: number,
  signal?: AbortSignal | null
): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(createAbortError());
  }
  if (ms <= 0) {
    return Promise.resolve();
  }
  return new Promise((resolve, reject) => {
    let settled = false;
    const onAbort = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(createAbortError());
    };
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export function createGeminiThrottledFetch(options: GeminiThrottleOptions) {
  const {
    origFetch,
    minIntervalMs = 2500,
    retryDelaysMs = [],
    now = () => Date.now(),
    sleep = sleepWithSignal,
  } = options;

  const queuesByModel = new Map<string, Promise<void>>();
  const lastCallAtByModel = new Map<string, number>();

  return (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const signal = init?.signal ?? null;
    if (signal?.aborted) {
      return Promise.reject(createAbortError());
    }

    const modelKey = extractGeminiModelKey(input);
    const prevQueue = queuesByModel.get(modelKey) ?? Promise.resolve();

    const runTask = async (): Promise<Response> => {
      if (signal?.aborted) {
        throw createAbortError();
      }

      const lastCallAt = lastCallAtByModel.get(modelKey) ?? -Infinity;
      const waitMs = Math.max(0, minIntervalMs - (now() - lastCallAt));
      if (waitMs > 0) {
        await sleep(waitMs, signal);
      }

      if (signal?.aborted) {
        throw createAbortError();
      }

      lastCallAtByModel.set(modelKey, now());
      let res = await origFetch(input, init);

      for (const delayMs of retryDelaysMs) {
        if (res.status !== 429) {
          return res;
        }
        if (signal?.aborted) {
          throw createAbortError();
        }
        await sleep(delayMs, signal);
        if (signal?.aborted) {
          throw createAbortError();
        }
        lastCallAtByModel.set(modelKey, now());
        res = await origFetch(input, init);
      }

      return res;
    };

    const queuedPromise = prevQueue.then(runTask, runTask);
    const nextQueue = queuedPromise.then(
      () => undefined,
      () => undefined
    );
    queuesByModel.set(modelKey, nextQueue);

    if (!signal) {
      return queuedPromise;
    }

    return new Promise<Response>((resolve, reject) => {
      let settled = false;
      const onAbort = () => {
        if (settled) return;
        settled = true;
        reject(createAbortError());
      };
      signal.addEventListener('abort', onAbort, { once: true });
      queuedPromise.then(
        (res) => {
          if (settled) return;
          settled = true;
          signal.removeEventListener('abort', onAbort);
          resolve(res);
        },
        (err) => {
          if (settled) return;
          settled = true;
          signal.removeEventListener('abort', onAbort);
          reject(err);
        }
      );
    });
  };
}

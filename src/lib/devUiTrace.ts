import { nextTick } from 'vue';

const traceEnabled = import.meta.env.DEV || import.meta.env.MODE === 'test';

export type TraceData = Record<string, unknown>;

function roundMs(value: number): number {
  return Math.round(value * 100) / 100;
}

function normalizeData(data?: TraceData): TraceData | undefined {
  if (!data || Object.keys(data).length === 0) {
    return undefined;
  }

  return data;
}

function waitForAnimationFrame(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => resolve());
  });
}

function describeEvent(event: MouseEvent | KeyboardEvent): TraceData {
  const target = event.target instanceof HTMLElement ? event.target : null;

  return {
    eventType: event.type,
    pointerType: 'pointerType' in event ? event.pointerType : undefined,
    key: 'key' in event ? event.key : undefined,
    button: 'button' in event ? event.button : undefined,
    detail: 'detail' in event ? event.detail : undefined,
    targetTag: target?.tagName,
    targetClass: target?.className,
    targetText: target?.textContent?.trim().slice(0, 80),
  };
}

class DevUiTraceSession {
  private readonly start = performance.now();
  private lastMark = this.start;
  private readonly entries: Array<{ label: string; data?: TraceData }> = [];
  private flushed = false;

  constructor(
    private readonly name: string,
    private readonly id: number,
    data?: TraceData,
  ) {
    this.entries.push({
      label: 'start',
      data: {
      totalMs: 0,
      deltaMs: 0,
      ...normalizeData(data),
      },
    });
  }

  step(label: string, data?: TraceData): void {
    const now = performance.now();
    const totalMs = roundMs(now - this.start);
    const deltaMs = roundMs(now - this.lastMark);
    this.lastMark = now;

    this.entries.push({
      label,
      data: {
        totalMs,
        deltaMs,
        ...normalizeData(data),
      },
    });
  }

  measure<T>(label: string, action: () => T, data?: TraceData): T {
    const startedAt = performance.now();
    const result = action();
    const durationMs = roundMs(performance.now() - startedAt);
    this.step(label, {
      durationMs,
      ...normalizeData(data),
    });
    return result;
  }

  async flushToPaint(data?: TraceData): Promise<void> {
    await nextTick();
    this.step('after nextTick', data);
    await waitForAnimationFrame();
    this.step('before paint frame');
    await waitForAnimationFrame();
    this.step('after painted frame');
  }

  end(data?: TraceData): void {
    this.step('end', data);
    this.flush();
  }

  fail(error: unknown): void {
    this.step('error', {
      error: error instanceof Error ? error.message : String(error),
    });
    this.flush();
  }

  private flush(): void {
    if (this.flushed) {
      return;
    }

    this.flushed = true;
    console.groupCollapsed(`[ui-trace:${this.id}] ${this.name}`);
    for (const entry of this.entries) {
      console.log(entry.label, entry.data ?? {});
    }
    console.groupEnd();
  }
}

let traceSequence = 0;

export type DevUiTrace = DevUiTraceSession | null;

export function beginDevUiTrace(name: string, data?: TraceData): DevUiTrace {
  if (!traceEnabled) {
    return null;
  }

  traceSequence += 1;
  return new DevUiTraceSession(name, traceSequence, data);
}

export function logDevClick(name: string, event: MouseEvent | KeyboardEvent, data?: TraceData): void {
  if (!traceEnabled) {
    return;
  }

  const trace = beginDevUiTrace(`${name}:click`, {
    ...describeEvent(event),
    ...normalizeData(data),
  });
  trace?.end();
}

export function getDevEventData(event: MouseEvent | KeyboardEvent): TraceData | undefined {
  if (!traceEnabled) {
    return undefined;
  }

  return describeEvent(event);
}

export function measureWithTrace<T>(trace: DevUiTrace, label: string, action: () => T, data?: TraceData): T {
  if (!trace) {
    return action();
  }

  return trace.measure(label, action, data);
}

export async function flushTraceToPaint(trace: DevUiTrace, data?: TraceData): Promise<void> {
  if (!trace) {
    return;
  }

  await trace.flushToPaint(data);
}

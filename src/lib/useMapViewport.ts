import { ref, type Ref } from 'vue';

export interface MapViewport {
  scale: number;
  offsetX: number;
  offsetY: number;
}

export interface MapStage {
  left: number;
  top: number;
  side: number;
}

export interface MapZoomChange {
  scale: number;
  x: number;
  y: number;
  direction: 'in' | 'out';
}

interface UseMapViewportOptions {
  canvasRef: Ref<HTMLCanvasElement | null>;
  onChange: () => void;
  onZoom?: (change: MapZoomChange) => void;
  padding?: number;
  minSide?: number;
  minScale?: number;
  maxScale?: number;
}

interface PanStart {
  pointerId: number;
  x: number;
  y: number;
  offsetX: number;
  offsetY: number;
}

export function useMapViewport(options: UseMapViewportOptions) {
  const viewport = ref<MapViewport>({ scale: 1, offsetX: 0, offsetY: 0 });
  const isPanning = ref(false);
  let panStart: PanStart | undefined;

  function resetViewport(): void {
    viewport.value = { scale: 1, offsetX: 0, offsetY: 0 };
  }

  function handleResize(): void {
    viewport.value = clampViewport(viewport.value);
    options.onChange();
  }

  function handleWheel(event: WheelEvent): void {
    const canvas = options.canvasRef.value;
    if (!canvas) {
      return;
    }

    event.preventDefault();
    const stage = getCanvasStage();
    const pointer = getCanvasPoint(event);
    if (!stage || !pointer) {
      return;
    }

    const oldView = viewport.value;
    const requestedScale = oldView.scale * Math.exp(-event.deltaY * 0.0012);
    if (requestedScale === oldView.scale) {
      return;
    }

    const nextScale = clamp(requestedScale, minScale(), maxScale());
    const direction = requestedScale > oldView.scale ? 'in' : 'out';
    if (nextScale === oldView.scale) {
      options.onZoom?.({
        scale: oldView.scale,
        x: pointer.x,
        y: pointer.y,
        direction,
      });
      return;
    }

    const focusX = clamp(pointer.x, stage.left, stage.left + stage.side);
    const focusY = clamp(pointer.y, stage.top, stage.top + stage.side);
    const mapX = (focusX - stage.left - oldView.offsetX) / oldView.scale;
    const mapY = (focusY - stage.top - oldView.offsetY) / oldView.scale;

    const nextView = clampViewport({
      scale: nextScale,
      offsetX: focusX - stage.left - mapX * nextScale,
      offsetY: focusY - stage.top - mapY * nextScale,
    });
    viewport.value = nextView;
    options.onChange();
    options.onZoom?.({
      scale: nextView.scale,
      x: pointer.x,
      y: pointer.y,
      direction,
    });
  }

  function handlePointerDown(event: PointerEvent): void {
    if (event.button !== 0) {
      return;
    }

    const pointer = getCanvasPoint(event);
    if (!pointer) {
      return;
    }

    event.preventDefault();
    options.canvasRef.value?.setPointerCapture(event.pointerId);
    isPanning.value = true;
    panStart = {
      pointerId: event.pointerId,
      x: pointer.x,
      y: pointer.y,
      offsetX: viewport.value.offsetX,
      offsetY: viewport.value.offsetY,
    };
  }

  function handlePointerMove(event: PointerEvent): void {
    if (!panStart || event.pointerId !== panStart.pointerId) {
      return;
    }

    const pointer = getCanvasPoint(event);
    if (!pointer) {
      return;
    }

    event.preventDefault();
    viewport.value = clampViewport({
      scale: viewport.value.scale,
      offsetX: panStart.offsetX + pointer.x - panStart.x,
      offsetY: panStart.offsetY + pointer.y - panStart.y,
    });
    options.onChange();
  }

  function handlePointerEnd(event: PointerEvent): void {
    if (!panStart || event.pointerId !== panStart.pointerId) {
      return;
    }

    if (options.canvasRef.value?.hasPointerCapture(event.pointerId)) {
      options.canvasRef.value.releasePointerCapture(event.pointerId);
    }

    clearPointerState();
  }

  function clearPointerState(): void {
    isPanning.value = false;
    panStart = undefined;
  }

  function getCanvasStage(): MapStage | undefined {
    const canvas = options.canvasRef.value;
    if (!canvas) {
      return undefined;
    }

    return getMapStage(canvas, { padding: padding(), minSide: minSide() });
  }

  function getCanvasPoint(event: MouseEvent | PointerEvent | WheelEvent): { x: number; y: number } | undefined {
    const canvas = options.canvasRef.value;
    if (!canvas) {
      return undefined;
    }

    const rect = canvas.getBoundingClientRect();
    return {
      x: event.clientX - rect.left,
      y: event.clientY - rect.top,
    };
  }

  function clampViewport(value: MapViewport): MapViewport {
    const stage = getCanvasStage();
    const scale = clamp(value.scale, minScale(), maxScale());
    if (!stage) {
      return { scale, offsetX: 0, offsetY: 0 };
    }

    const scaledSide = stage.side * scale;
    const minOffset = stage.side - scaledSide;

    return {
      scale,
      offsetX: scaledSide <= stage.side ? 0 : clamp(value.offsetX, minOffset, 0),
      offsetY: scaledSide <= stage.side ? 0 : clamp(value.offsetY, minOffset, 0),
    };
  }

  function padding(): number {
    return options.padding ?? 0;
  }

  function minSide(): number {
    return options.minSide ?? 280;
  }

  function minScale(): number {
    return options.minScale ?? 1;
  }

  function maxScale(): number {
    return options.maxScale ?? 32;
  }

  return {
    viewport,
    isPanning,
    resetViewport,
    handleResize,
    handleWheel,
    handlePointerDown,
    handlePointerMove,
    handlePointerEnd,
    clearPointerState,
  };
}

export function getMapStage(canvas: HTMLCanvasElement, options: { padding?: number; minSide?: number } = {}): MapStage {
  const rect = canvas.getBoundingClientRect();
  const width = Math.max(360, Math.floor(rect.width));
  const height = Math.max(360, Math.floor(rect.height));
  const padding = options.padding ?? 0;
  const side = Math.max(options.minSide ?? 280, Math.min(width, height) - padding * 2);

  return {
    left: (width - side) / 2,
    top: (height - side) / 2,
    side,
  };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

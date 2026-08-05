import { computed, ref, type CSSProperties, type Ref } from 'vue';
import { getMapStage, type MapViewport } from './useMapViewport';

interface UseMapCoordinateHudOptions {
  canvasRef: Ref<HTMLCanvasElement | null>;
  viewport: Ref<MapViewport>;
  padding?: number;
  minSide?: number;
}

interface MapCoordinateHudState {
  visible: boolean;
  x: number;
  y: number;
  mapX: number;
  mapY: number;
}

export function useMapCoordinateHud(options: UseMapCoordinateHudOptions) {
  const coordinateHud = ref<MapCoordinateHudState>({
    visible: false,
    x: 0,
    y: 0,
    mapX: 0,
    mapY: 0,
  });

  const coordinateHudStyle = computed<CSSProperties>(() => {
    const canvas = options.canvasRef.value;
    if (!canvas) {
      return {
        left: `${coordinateHud.value.x}px`,
        top: `${coordinateHud.value.y}px`,
      };
    }

    const rect = canvas.getBoundingClientRect();
    return {
      left: `${clamp(coordinateHud.value.x, 16, Math.max(16, rect.width - 110))}px`,
      top: `${clamp(coordinateHud.value.y, 20, Math.max(20, rect.height - 34))}px`,
    };
  });

  const coordinateHudLabel = computed(() => {
    const mapX = Math.round(coordinateHud.value.mapX);
    const mapY = Math.round(coordinateHud.value.mapY);
    return `X ${mapX} · Y ${mapY}`;
  });

  function updateCoordinateHud(event: MouseEvent | PointerEvent | WheelEvent): void {
    const canvas = options.canvasRef.value;
    if (!canvas) {
      hideCoordinateHud();
      return;
    }

    const rect = canvas.getBoundingClientRect();
    const pointer = {
      x: event.clientX - rect.left,
      y: event.clientY - rect.top,
    };
    const stage = getMapStage(canvas, { padding: options.padding, minSide: options.minSide });

    if (
      pointer.x < stage.left ||
      pointer.x > stage.left + stage.side ||
      pointer.y < stage.top ||
      pointer.y > stage.top + stage.side
    ) {
      hideCoordinateHud();
      return;
    }

    const viewport = options.viewport.value;
    const mapX = ((pointer.x - stage.left - viewport.offsetX) / (stage.side * viewport.scale)) * 1024;
    const mapY = ((pointer.y - stage.top - viewport.offsetY) / (stage.side * viewport.scale)) * 1024;

    if (mapX < 0 || mapX > 1024 || mapY < 0 || mapY > 1024) {
      hideCoordinateHud();
      return;
    }

    coordinateHud.value = {
      visible: true,
      x: pointer.x,
      y: pointer.y,
      mapX,
      mapY,
    };
  }

  function hideCoordinateHud(): void {
    if (coordinateHud.value.visible) {
      coordinateHud.value = { ...coordinateHud.value, visible: false };
    }
  }

  return {
    coordinateHud,
    coordinateHudLabel,
    coordinateHudStyle,
    updateCoordinateHud,
    hideCoordinateHud,
  };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

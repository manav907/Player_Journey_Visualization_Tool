import { computed, onBeforeUnmount, ref, type CSSProperties, type Ref } from 'vue';
import type { MapZoomChange } from './useMapViewport';

interface UseMapZoomHudOptions {
  canvasRef: Ref<HTMLCanvasElement | null>;
  hideDelayMs?: number;
}

interface MapZoomHudState {
  visible: boolean;
  x: number;
  y: number;
  label: string;
  key: number;
  direction: MapZoomChange['direction'];
}

export function useMapZoomHud(options: UseMapZoomHudOptions) {
  const zoomHud = ref<MapZoomHudState>({
    visible: false,
    x: 0,
    y: 0,
    label: '100%',
    key: 0,
    direction: 'in',
  });
  let hideTimer = 0;

  const zoomHudStyle = computed<CSSProperties>(() => ({
    left: `${zoomHud.value.x}px`,
    top: `${zoomHud.value.y}px`,
  }));

  function showZoomHud(change: MapZoomChange): void {
    const rect = options.canvasRef.value?.getBoundingClientRect();
    const x = rect ? clamp(change.x, 44, Math.max(44, rect.width - 44)) : change.x;
    const y = rect ? clamp(change.y, 30, Math.max(30, rect.height - 12)) : change.y;

    zoomHud.value = {
      visible: true,
      x,
      y,
      label: `${Math.round(change.scale * 100)}%`,
      key: zoomHud.value.key + 1,
      direction: change.direction,
    };

    window.clearTimeout(hideTimer);
    hideTimer = window.setTimeout(() => {
      zoomHud.value = { ...zoomHud.value, visible: false };
    }, options.hideDelayMs ?? 560);
  }

  onBeforeUnmount(() => {
    window.clearTimeout(hideTimer);
  });

  return {
    zoomHud,
    zoomHudStyle,
    showZoomHud,
  };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

import { Application } from 'pixi.js';
import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';

/** What a Pixi layer draws: it is told the latest input and owns its display objects. */
export interface PixiScene<Input> {
  /** Called with every new input (presenter output and measured positions); never computes game state. */
  update(input: Input): void;
  /** Frees what the scene created, before the layer's Pixi application is destroyed. */
  destroy(): void;
}

/**
 * One transparent PixiJS canvas, `width`×`height` stage pixels, that draws
 * whatever its scene makes of the input it is last given. Put the returned `host`
 * ref on an element styled as `.pixi-layer` (absolute, no pointer events) where
 * the layer belongs in the stage; call `update` with each new input. Each layer
 * has its own Pixi application, created once the element is mounted.
 */
export function usePixiLayer<Input>(
  width: number,
  height: number,
  createScene: (app: Application) => PixiScene<Input>,
  initial: Input,
) {
  const host = useRef<HTMLDivElement>(null);
  const scene = useRef<PixiScene<Input> | null>(null);
  const latest = useRef(initial);
  const create = useRef(createScene);
  // Always the latest: a size change rebuilds the scene with the closure of that render, never a stale one.
  useLayoutEffect(() => {
    create.current = createScene;
  });

  useEffect(() => {
    const element = host.current;
    if (!element) return;
    const app = new Application();
    let ready = false;
    let cancelled = false;
    app
      .init({ width, height, backgroundAlpha: 0, antialias: true, resolution: 1 })
      .then(() => {
        ready = true;
        if (cancelled) {
          app.destroy({ removeView: true }, { children: true });
          return;
        }
        element.appendChild(app.canvas);
        scene.current = create.current(app);
        scene.current.update(latest.current);
      })
      .catch((error: unknown) => console.warn('a Pixi layer failed to start and draws nothing', error));
    return () => {
      cancelled = true;
      scene.current?.destroy();
      scene.current = null;
      if (ready) app.destroy({ removeView: true }, { children: true });
    };
  }, [width, height]);

  const update = useCallback((input: Input) => {
    latest.current = input;
    scene.current?.update(input);
  }, []);

  return { host, update };
}

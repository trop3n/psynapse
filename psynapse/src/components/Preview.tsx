import { useEffect, useRef, useState, useMemo } from 'react';
import { ZoomIn, ZoomOut, Maximize } from 'lucide-react';
import { useAppStore } from '../store/appStore';
import { initWebGPU, setupCanvasContext } from '../utils/webgpu';
import { generateFontAtlas, CHARSETS } from '../utils/fontAtlas';
import { AsciiEffect } from '../effects/asciiEffect';
import type { FontAtlas } from '../utils/fontAtlas';

export function Preview() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const webgpuRef = useRef<{ device: GPUDevice; context: GPUCanvasContext; format: GPUTextureFormat } | null>(null);
  const effectRef = useRef<AsciiEffect | null>(null);
  const fontAtlasRef = useRef<FontAtlas | null>(null);
  const sourceTextureRef = useRef<GPUTexture | null>(null);
  const animationRef = useRef<number>(0);
  const isActiveRef = useRef(true);
  const initStartedRef = useRef(false);
  const [isReady, setIsReady] = useState(false);
  const [initStatus, setInitStatus] = useState<string>('Initializing...');
  const [error, setError] = useState<string | null>(null);
  const [canvasSize, setCanvasSize] = useState({ width: 0, height: 0 });
  
  // Individual selectors to prevent object creation on each render
  const zoom = useAppStore((state) => state.zoom);
  const setZoom = useAppStore((state) => state.setZoom);
  const inputSource = useAppStore((state) => state.inputSource);
  
  // Settings - use individual selectors
  const cellSize = useAppStore((state) => state.character.cellSize);
  const spacing = useAppStore((state) => state.character.spacing);
  const brightnessMapping = useAppStore((state) => state.character.brightnessMapping);
  const invert = useAppStore((state) => state.character.invert);
  const brightness = useAppStore((state) => state.image.brightness);
  const contrast = useAppStore((state) => state.image.contrast);
  const gamma = useAppStore((state) => state.image.gamma);
  const saturation = useAppStore((state) => state.image.saturation);
  const hue = useAppStore((state) => state.image.hue);
  const sharpness = useAppStore((state) => state.image.sharpness);
  const blur = useAppStore((state) => state.image.blur);
  const colorMode = useAppStore((state) => state.color.mode);
  const useOriginalColors = useAppStore((state) => state.color.useOriginalColors);
  const foregroundColor = useAppStore((state) => state.color.foregroundColor);
  const backgroundColor = useAppStore((state) => state.color.backgroundColor);

  // Memoize settings object
  const settings = useMemo(() => ({
    cellSize,
    brightness,
    contrast,
    gamma,
    saturation,
    hue,
    invert,
    useOriginalColors,
    customColor: foregroundColor,
    backgroundColor,
    spacing,
    sharpness,
    blur,
    edgeEnhance: 0,
    brightnessMapping,
    colorMode,
    matchQuality: 'balanced' as const,
  }), [
    cellSize, brightness, contrast, gamma, saturation, hue, invert,
    useOriginalColors, foregroundColor, backgroundColor, spacing,
    sharpness, blur, brightnessMapping, colorMode
  ]);

  // Initialize WebGPU
  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) {
      console.error('Preview: Canvas or container ref is null');
      return;
    }

    if (initStartedRef.current) {
      console.log('Preview: Init already started, skipping');
      return;
    }
    initStartedRef.current = true;

    console.log('Preview: Starting WebGPU initialization...');
    isActiveRef.current = true;
    let resizeHandler: (() => void) | null = null;

    const init = async () => {
      try {
        setInitStatus('Checking WebGPU support...');
        console.log('Preview: Checking WebGPU support...');
        
        const result = await initWebGPU();
        console.log('Preview: WebGPU init result:', result.supported ? 'supported' : 'not supported');
        
        if (!isActiveRef.current) return;
        
        if (!result.supported) {
          setError(result.reason);
          setInitStatus('WebGPU not supported');
          return;
        }

        setInitStatus('Setting up WebGPU context...');
        const { device, format } = result;
        console.log('Preview: WebGPU device acquired, format:', format);
        
        const context = setupCanvasContext(canvas, device, format);
        console.log('Preview: Canvas context created');

        webgpuRef.current = { device, context, format };

        // Set initial canvas size
        const rect = container.getBoundingClientRect();
        const dpr = Math.min(window.devicePixelRatio, 2);
        canvas.width = Math.floor(rect.width * dpr);
        canvas.height = Math.floor(rect.height * dpr);
        setCanvasSize({ width: canvas.width, height: canvas.height });
        console.log('Preview: Canvas sized to', canvas.width, 'x', canvas.height);

        // Generate font atlas
        setInitStatus('Generating font atlas...');
        console.log('Preview: Generating font atlas...');
        
        const fontAtlas = await generateFontAtlas(device, {
          charset: CHARSETS.MEDIUM,
          fontSize: 24,
          fontFamily: 'monospace',
          cols: 8,
        });
        
        console.log('Preview: Font atlas generated:', fontAtlas.width, 'x', fontAtlas.height);
        
        if (!isActiveRef.current) {
          fontAtlas.texture.destroy();
          return;
        }
        
        fontAtlasRef.current = fontAtlas;

        // Create ASCII effect
        setInitStatus('Creating ASCII effect...');
        console.log('Preview: Creating ASCII effect...');
        
        const effect = new AsciiEffect(device, format, fontAtlas);
        effectRef.current = effect;
        console.log('Preview: ASCII effect created');
        
        setIsReady(true);
        setInitStatus('Ready');
        console.log('Preview: Initialization complete');

        resizeHandler = () => {
          if (!canvas || !container) return;
          const rect = container.getBoundingClientRect();
          const dpr = Math.min(window.devicePixelRatio, 2);
          canvas.width = Math.floor(rect.width * dpr);
          canvas.height = Math.floor(rect.height * dpr);
          setCanvasSize({ width: canvas.width, height: canvas.height });
          console.log('Preview: Canvas resized to', canvas.width, 'x', canvas.height);
        };

        window.addEventListener('resize', resizeHandler);
      } catch (err) {
        console.error('Preview: Initialization error:', err);
        if (isActiveRef.current) {
          setError(err instanceof Error ? err.message : 'Failed to initialize');
          setInitStatus('Error');
        }
      }
    };

    init();

    return () => {
      console.log('Preview: Cleaning up...');
      isActiveRef.current = false;
      if (resizeHandler) window.removeEventListener('resize', resizeHandler);
      if (animationRef.current) cancelAnimationFrame(animationRef.current);
      effectRef.current?.destroy();
      sourceTextureRef.current?.destroy();
    };
  }, []);

  // Create/update source texture when input changes
  useEffect(() => {
    const webgpu = webgpuRef.current;
    if (!webgpu || !inputSource) {
      console.log('Preview: No webgpu or input source');
      return;
    }

    console.log('Preview: Creating source texture', inputSource.width, 'x', inputSource.height);

    if (sourceTextureRef.current) {
      sourceTextureRef.current.destroy();
    }

    const texture = webgpu.device.createTexture({
      label: 'Source Texture',
      size: { width: inputSource.width, height: inputSource.height },
      format: 'rgba8unorm',
      usage: 
        GPUTextureUsage.TEXTURE_BINDING |
        GPUTextureUsage.COPY_DST |
        GPUTextureUsage.RENDER_ATTACHMENT,
    });

    webgpu.device.queue.copyExternalImageToTexture(
      { source: inputSource },
      { texture },
      { width: inputSource.width, height: inputSource.height }
    );

    sourceTextureRef.current = texture;
    console.log('Preview: Source texture created');
  }, [inputSource]);

  // Update effect options when settings change
  useEffect(() => {
    const effect = effectRef.current;
    if (!effect) return;
    effect.updateOptions(settings);
  }, [settings]);

  // Render loop
  useEffect(() => {
    const webgpu = webgpuRef.current;
    const effect = effectRef.current;
    const sourceTexture = sourceTextureRef.current;
    const canvas = canvasRef.current;
    
    if (!webgpu || !effect || !sourceTexture || !canvas) {
      console.log('Preview: Render prerequisites not met', { 
        webgpu: !!webgpu, effect: !!effect, sourceTexture: !!sourceTexture, canvas: !!canvas 
      });
      return;
    }

    const { context } = webgpu;
    
    console.log('Preview: Starting render loop');
    isActiveRef.current = true;
    let frameCount = 0;
    
    const render = () => {
      if (!isActiveRef.current) return;
      
      try {
        const outputTexture = context.getCurrentTexture();
        
        effect.render(
          sourceTexture,
          outputTexture.createView(),
          canvas.width,
          canvas.height
        );
        
        frameCount++;
        if (frameCount <= 5 || frameCount % 60 === 0) {
          console.log('Preview: Render frame', frameCount, 'canvas:', canvas.width, 'x', canvas.height);
        }
      } catch (err) {
        console.error('Preview: Render error:', err);
      }

      animationRef.current = requestAnimationFrame(render);
    };

    render();

    return () => {
      console.log('Preview: Stopping render loop');
      isActiveRef.current = false;
      if (animationRef.current) cancelAnimationFrame(animationRef.current);
    };
  }, [inputSource, isReady]);

  return (
    <div className="flex-1 flex flex-col bg-[var(--bg-primary)] min-w-0">
      {/* Toolbar */}
      <div className="h-10 flex items-center justify-between px-3 border-b border-[var(--border)] bg-[var(--bg-secondary)]">
        <span className="text-sm font-medium">Preview</span>
        <div className="flex items-center gap-1">
          <button
            onClick={() => setZoom(zoom - 0.25)}
            disabled={zoom <= 0.25}
            className="p-1.5 hover:bg-[var(--bg-tertiary)] rounded disabled:opacity-50"
          >
            <ZoomOut className="w-4 h-4" />
          </button>
          <span className="text-xs font-mono w-12 text-center">{Math.round(zoom * 100)}%</span>
          <button
            onClick={() => setZoom(zoom + 0.25)}
            disabled={zoom >= 3}
            className="p-1.5 hover:bg-[var(--bg-tertiary)] rounded disabled:opacity-50"
          >
            <ZoomIn className="w-4 h-4" />
          </button>
          <button
            onClick={() => setZoom(1)}
            className="p-1.5 hover:bg-[var(--bg-tertiary)] rounded ml-2"
            title="Reset zoom"
          >
            <Maximize className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Canvas Container */}
      <div ref={containerRef} className="flex-1 relative overflow-hidden flex items-center justify-center">
        {error ? (
          <div className="text-center p-8 text-red-400">
            <h3 className="text-lg font-medium mb-2">WebGPU Error</h3>
            <p className="text-sm">{error}</p>
            <p className="text-xs mt-2 text-[var(--text-secondary)]">
              Canvas: {canvasSize.width}x{canvasSize.height}
            </p>
          </div>
        ) : (
          <>
            <canvas
              ref={canvasRef}
              className="max-w-full max-h-full"
              style={{
                width: '100%',
                height: '100%',
                transform: `scale(${zoom})`,
                transformOrigin: 'center center',
                display: inputSource ? 'block' : 'none',
              }}
            />
            {!inputSource && (
              <div className="text-center p-8">
                <div className="w-16 h-16 mx-auto mb-4 rounded-lg bg-[var(--bg-tertiary)] flex items-center justify-center">
                  <span className="text-3xl">🎨</span>
                </div>
                <h3 className="text-lg font-medium mb-2">No Input</h3>
                <p className="text-sm text-[var(--text-secondary)] max-w-xs">
                  Drop an image or click the Input panel to get started
                </p>
              </div>
            )}
          </>
        )}
      </div>

      {/* Status Bar */}
      <div className="h-8 flex items-center justify-between px-3 border-t border-[var(--border)] bg-[var(--bg-secondary)] text-xs text-[var(--text-secondary)]">
        <div className="flex items-center gap-4">
          {inputSource && (
            <>
              <span>{inputSource.width} × {inputSource.height}</span>
              <span className="w-px h-3 bg-[var(--border)]" />
              <span>{Math.round((inputSource.width * inputSource.height) / 1000000)} MP</span>
              <span className="w-px h-3 bg-[var(--border)]" />
              <span>Canvas: {canvasSize.width}×{canvasSize.height}</span>
            </>
          )}
        </div>
        <div className="flex items-center gap-2">
          <div className={`w-2 h-2 rounded-full ${isReady ? 'bg-[var(--accent)]' : error ? 'bg-red-500' : 'bg-yellow-500'} animate-pulse`} />
          <span>{isReady ? 'Ready' : error ? 'Error' : initStatus}</span>
        </div>
      </div>
    </div>
  );
}

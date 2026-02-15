/**
 * ASCII Effect Implementation
 * Two-pass GPU effect: compute pass for character matching, render pass for display
 */

import type { FontAtlas } from '../utils/fontAtlas';

export interface AsciiEffectOptions {
  cellSize: number;
  brightness: number;
  contrast: number;
  gamma: number;
  saturation: number;
  hue: number;
  invert: boolean;
  useOriginalColors: boolean;
  customColor: [number, number, number];
  backgroundColor: [number, number, number];
  spacing: number;
  sharpness: number;
  blur: number;
  edgeEnhance: number;
  brightnessMapping: number;
  colorMode: 'color' | 'grayscale' | 'monochrome' | 'sepia' | 'original';
  matchQuality: 'fast' | 'balanced' | 'quality';
}

const DEFAULT_OPTIONS: AsciiEffectOptions = {
  cellSize: 12,
  brightness: 0,
  contrast: 0,
  gamma: 1,
  saturation: 0,
  hue: 0,
  invert: false,
  useOriginalColors: true,
  customColor: [0, 1, 0],
  backgroundColor: [0, 0, 0],
  spacing: 0.1,
  sharpness: 0,
  blur: 0,
  edgeEnhance: 0,
  brightnessMapping: 1,
  colorMode: 'color',
  matchQuality: 'balanced',
};

// WGSL Shader code
const ASCII_COMPUTE_SHADER = `
struct MatchUniforms {
  sourceSize: vec2f,
  cellSize: vec2f,
  gridSize: vec2u,
  atlasSize: vec2f,
  atlasCharSize: vec2f,
  atlasCols: u32,
  charsetLength: u32,
  brightnessWeight: f32,
  invert: f32,
  brightnessMapping: f32,
  imageBrightness: f32,
  imageContrast: f32,
  imageGamma: f32,
  samplesPerAxis: u32,
  _pad2: f32,
}

@group(0) @binding(0) var sourceSampler: sampler;
@group(0) @binding(1) var sourceTexture: texture_2d<f32>;
@group(0) @binding(2) var fontAtlas: texture_2d<f32>;
@group(0) @binding(3) var<storage, read_write> matchResult: array<u32>;
@group(0) @binding(4) var<uniform> uniforms: MatchUniforms;

const INV_200: f32 = 0.005;
const INV_100: f32 = 0.01;
const LUMA_R: f32 = 0.299;
const LUMA_G: f32 = 0.587;
const LUMA_B: f32 = 0.114;

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let cellX = id.x;
  let cellY = id.y;

  if (cellX >= uniforms.gridSize.x || cellY >= uniforms.gridSize.y) {
    return;
  }

  let samplesPerAxis = uniforms.samplesPerAxis;
  let totalSamples = samplesPerAxis * samplesPerAxis;
  let invTotalSamples = 1.0 / f32(totalSamples);
  let invSamplesPerAxis = 1.0 / f32(samplesPerAxis);
  let invGamma = 1.0 / uniforms.imageGamma;
  let contrastFactor = (uniforms.imageContrast + 100.0) * INV_100;
  let brightnessOffset = uniforms.imageBrightness * INV_200;
  let invSourceSize = 1.0 / uniforms.sourceSize;
  let doInvert = uniforms.invert > 0.5;

  let cellUVStart = vec2f(f32(cellX), f32(cellY)) * uniforms.cellSize * invSourceSize;
  let cellUVSize = uniforms.cellSize * invSourceSize;

  var sourceBrightness = 0.0;

  for (var sy = 0u; sy < samplesPerAxis; sy++) {
    for (var sx = 0u; sx < samplesPerAxis; sx++) {
      let sampleUV = cellUVStart + cellUVSize * vec2f(
        (f32(sx) + 0.5) * invSamplesPerAxis,
        (f32(sy) + 0.5) * invSamplesPerAxis
      );
      let color = textureSampleLevel(sourceTexture, sourceSampler, sampleUV, 0.0);
      var brightness = color.r * LUMA_R + color.g * LUMA_G + color.b * LUMA_B;
      brightness = pow(brightness, invGamma);
      brightness = brightness + brightnessOffset;
      brightness = (brightness - 0.5) * contrastFactor + 0.5;
      brightness = pow(clamp(brightness, 0.0, 1.0), uniforms.brightnessMapping);
      brightness = select(brightness, 1.0 - brightness, doInvert);
      brightness = clamp(brightness, 0.0, 1.0);
      sourceBrightness += brightness;
    }
  }
  
  sourceBrightness *= invTotalSamples;

  let indexBasedMatch = u32(clamp(sourceBrightness, 0.0, 0.9999) * f32(uniforms.charsetLength));

  let cellIndex = cellY * uniforms.gridSize.x + cellX;
  matchResult[cellIndex] = indexBasedMatch;
}
`;

const ASCII_RENDER_SHADER = `
struct VertexOutput {
  @builtin(position) position: vec4f,
  @location(0) texCoord: vec2f,
}

struct AsciiUniforms {
  sourceSize: vec2f,
  outputSize: vec2f,
  cellSize: vec2f,
  atlasSize: vec2f,
  atlasCharSize: vec2f,
  atlasCols: f32,
  charsetLength: f32,
  brightness: f32,
  contrast: f32,
  invert: f32,
  useOriginalColors: f32,
  customColorR: f32,
  customColorG: f32,
  customColorB: f32,
  spacing: f32,
  saturation: f32,
  hue: f32,
  sharpness: f32,
  gamma: f32,
  imageColorMode: f32,
  gridCols: f32,
  backgroundColorR: f32,
  backgroundColorG: f32,
  backgroundColorB: f32,
  brightnessMapping: f32,
  edgeEnhance: f32,
  blur: f32,
  quantizeColors: f32,
  _pad: f32,
}

@group(0) @binding(0) var sourceSampler: sampler;
@group(0) @binding(1) var sourceTexture: texture_2d<f32>;
@group(0) @binding(2) var fontAtlas: texture_2d<f32>;
@group(0) @binding(3) var<storage, read> matchResult: array<u32>;
@group(0) @binding(4) var<uniform> uniforms: AsciiUniforms;

const INV_200: f32 = 0.005;
const INV_100: f32 = 0.01;
const INV_360: f32 = 0.002777778;
const LUMA_R: f32 = 0.299;
const LUMA_G: f32 = 0.587;
const LUMA_B: f32 = 0.114;

@vertex
fn vertexMain(@builtin(vertex_index) vertexIndex: u32) -> VertexOutput {
  var pos = array<vec2f, 3>(
    vec2f(-1.0, -1.0),
    vec2f(3.0, -1.0),
    vec2f(-1.0, 3.0)
  );
  var uv = array<vec2f, 3>(
    vec2f(0.0, 1.0),
    vec2f(2.0, 1.0),
    vec2f(0.0, -1.0)
  );
  var output: VertexOutput;
  output.position = vec4f(pos[vertexIndex], 0.0, 1.0);
  output.texCoord = uv[vertexIndex];
  return output;
}

fn rgbToHsl(c: vec3f) -> vec3f {
  let maxVal = max(max(c.r, c.g), c.b);
  let minVal = min(min(c.r, c.g), c.b);
  let delta = maxVal - minVal;
  
  var hsl = vec3f(0.0, 0.0, (maxVal + minVal) * 0.5);
  
  if (delta > 0.0) {
    hsl.y = select(0.0, delta / (1.0 - abs(2.0 * hsl.z - 1.0)), hsl.z > 0.0 && hsl.z < 1.0);
    
    if (maxVal == c.r) {
      hsl.x = (c.g - c.b) / delta + select(0.0, 6.0, c.g < c.b);
    } else if (maxVal == c.g) {
      hsl.x = (c.b - c.r) / delta + 2.0;
    } else {
      hsl.x = (c.r - c.g) / delta + 4.0;
    }
    hsl.x = fract(hsl.x * INV_360 * 60.0);
  }
  
  return hsl;
}

fn hueToRgb(p: f32, q: f32, t: f32) -> f32 {
  var t2 = t;
  if (t2 < 0.0) { t2 += 1.0; }
  if (t2 > 1.0) { t2 -= 1.0; }
  if (t2 < 1.0 / 6.0) { return p + (q - p) * 6.0 * t2; }
  if (t2 < 1.0 / 2.0) { return q; }
  if (t2 < 2.0 / 3.0) { return p + (q - p) * (2.0 / 3.0 - t2) * 6.0; }
  return p;
}

fn hslToRgb(hsl: vec3f) -> vec3f {
  if (hsl.y == 0.0) {
    return vec3f(hsl.z);
  }
  
  let q = select(hsl.z * (1.0 + hsl.y), hsl.z + hsl.y - hsl.z * hsl.y, hsl.z < 0.5);
  let p = 2.0 * hsl.z - q;
  
  return vec3f(
    hueToRgb(p, q, hsl.x + 1.0 / 3.0),
    hueToRgb(p, q, hsl.x),
    hueToRgb(p, q, hsl.x - 1.0 / 3.0)
  );
}

fn applyImageProcessing(color: vec3f, invGamma: f32, brightnessOffset: f32, 
  contrastFactor: f32, satFactor: f32, colorMode: i32) -> vec3f {
  
  var result = color;
  
  // Apply gamma
  result = pow(max(result, vec3f(0.001)), vec3f(invGamma));
  
  // Apply brightness
  result = result + vec3f(brightnessOffset);
  
  // Apply contrast
  result = (result - 0.5) * contrastFactor + 0.5;
  
  // Apply saturation
  let luma = dot(result, vec3f(LUMA_R, LUMA_G, LUMA_B));
  result = mix(vec3f(luma), result, satFactor);
  
  // Apply color mode
  switch (colorMode) {
    case 1: { // Grayscale
      let gray = dot(result, vec3f(LUMA_R, LUMA_G, LUMA_B));
      result = vec3f(gray);
    }
    case 2: { // Monochrome (black & white)
      let gray = dot(result, vec3f(LUMA_R, LUMA_G, LUMA_B));
      result = select(vec3f(0.0), vec3f(1.0), gray > 0.5);
    }
    case 3: { // Sepia
      let sepiaR = dot(result, vec3f(0.393, 0.769, 0.189));
      let sepiaG = dot(result, vec3f(0.349, 0.686, 0.168));
      let sepiaB = dot(result, vec3f(0.272, 0.534, 0.131));
      result = vec3f(sepiaR, sepiaG, sepiaB);
    }
    default: {}
  }
  
  return clamp(result, vec3f(0.0), vec3f(1.0));
}

@fragment
fn fragmentMain(@location(0) texCoord: vec2f) -> @location(0) vec4f {
  let invCellSize = 1.0 / uniforms.cellSize;
  let invOutputSize = 1.0 / uniforms.outputSize;
  let invAtlasSize = 1.0 / uniforms.atlasSize;
  let texelSize = 1.0 / uniforms.sourceSize;
  
  let invGamma = 1.0 / uniforms.gamma;
  let brightnessOffset = uniforms.brightness * INV_200;
  let contrastFactor = (uniforms.contrast + 100.0) * INV_100;
  let satFactor = (uniforms.saturation + 100.0) * INV_100;
  let colorMode = i32(uniforms.imageColorMode + 0.5);
  
  let pixelPos = texCoord * uniforms.outputSize;
  let cellPos = floor(pixelPos * invCellSize);
  let cellUV = fract(pixelPos * invCellSize);
  
  let gapRatio = uniforms.spacing * 0.5;
  let charArea = 1.0 - gapRatio;
  let halfGap = gapRatio * 0.5;
  
  let inGapX = cellUV.x < halfGap || cellUV.x > (1.0 - halfGap);
  let inGapY = cellUV.y < halfGap || cellUV.y > (1.0 - halfGap);
  let inGap = inGapX || inGapY;
  
  if (inGap) {
    return vec4f(uniforms.backgroundColorR, uniforms.backgroundColorG, uniforms.backgroundColorB, 1.0);
  }
  
  let invCharArea = 1.0 / charArea;
  let remappedUV = (cellUV - halfGap) * invCharArea;
  let clampedCellUV = saturate(remappedUV);
  
  let numCells = floor(uniforms.outputSize * invCellSize);
  let invNumCells = 1.0 / numCells;
  
  let sourceUV = (cellPos + 0.5) * invNumCells;
  let clampedSourceUV = saturate(sourceUV);
  
  var sourceColor = textureSample(sourceTexture, sourceSampler, clampedSourceUV);
  
  // Get character index from compute pass
  let cellIndex = u32(cellPos.y * uniforms.gridCols + cellPos.x);
  let charIndex = matchResult[cellIndex];
  
  // Calculate atlas UV
  let atlasCol = f32(charIndex % u32(uniforms.atlasCols));
  let atlasRow = f32(charIndex / u32(uniforms.atlasCols));
  let atlasCharStart = vec2f(atlasCol, atlasRow) * uniforms.atlasCharSize;
  
  let atlasUV = (atlasCharStart + uniforms.atlasCharSize * clampedCellUV) * invAtlasSize;
  let charBrightness = textureSample(fontAtlas, sourceSampler, atlasUV).r;
  
  // Apply image processing
  var processedColor = applyImageProcessing(sourceColor.rgb, invGamma, brightnessOffset, 
    contrastFactor, satFactor, colorMode);
  
  // Apply hue rotation
  if (uniforms.hue != 0.0) {
    let hsl = rgbToHsl(processedColor);
    hsl.x = fract(hsl.x + uniforms.hue * INV_360);
    processedColor = hslToRgb(hsl);
  }
  
  // Mix between character color and background
  let fgColor = select(vec3f(uniforms.customColorR, uniforms.customColorG, uniforms.customColorB), 
    processedColor, uniforms.useOriginalColors > 0.5);
  let bgColor = vec3f(uniforms.backgroundColorR, uniforms.backgroundColorG, uniforms.backgroundColorB);
  
  let finalColor = mix(bgColor, fgColor, charBrightness);
  
  return vec4f(finalColor, 1.0);
}
`;

export class AsciiEffect {
  private device: GPUDevice;
  private format: GPUTextureFormat;
  private fontAtlas: FontAtlas;
  private options: AsciiEffectOptions;

  private computePipeline!: GPUComputePipeline;
  private renderPipeline!: GPURenderPipeline;
  private computeBindGroupLayout!: GPUBindGroupLayout;
  private renderBindGroupLayout!: GPUBindGroupLayout;
  private sampler!: GPUSampler;
  
  private matchUniformBuffer!: GPUBuffer;
  private asciiUniformBuffer!: GPUBuffer;
  private matchResultBuffer!: GPUBuffer;
  
  constructor(
    device: GPUDevice,
    format: GPUTextureFormat,
    fontAtlas: FontAtlas,
    options: Partial<AsciiEffectOptions> = {}
  ) {
    this.device = device;
    this.format = format;
    this.fontAtlas = fontAtlas;
    this.options = { ...DEFAULT_OPTIONS, ...options };
    
    this.init();
  }
  
  private init() {
    this.createSampler();
    this.createBindGroupLayouts();
    this.createPipelines();
    this.createBuffers();
  }
  
  private createSampler() {
    this.sampler = this.device.createSampler({
      magFilter: 'linear',
      minFilter: 'linear',
      addressModeU: 'clamp-to-edge',
      addressModeV: 'clamp-to-edge',
    });
  }
  
  private createBindGroupLayouts() {
    this.computeBindGroupLayout = this.device.createBindGroupLayout({
      label: 'ASCII Compute Bind Group Layout',
      entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, sampler: {} },
        { binding: 1, visibility: GPUShaderStage.COMPUTE, texture: {} },
        { binding: 2, visibility: GPUShaderStage.COMPUTE, texture: {} },
        { binding: 3, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 4, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
      ],
    });
    
    this.renderBindGroupLayout = this.device.createBindGroupLayout({
      label: 'ASCII Render Bind Group Layout',
      entries: [
        { binding: 0, visibility: GPUShaderStage.FRAGMENT, sampler: {} },
        { binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: {} },
        { binding: 2, visibility: GPUShaderStage.FRAGMENT, texture: {} },
        { binding: 3, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'read-only-storage' } },
        { binding: 4, visibility: GPUShaderStage.FRAGMENT | GPUShaderStage.VERTEX, buffer: { type: 'uniform' } },
      ],
    });
  }
  
  private createPipelines() {
    const computeShaderModule = this.device.createShaderModule({
      label: 'ASCII Compute Shader',
      code: ASCII_COMPUTE_SHADER,
    });
    
    const computePipelineLayout = this.device.createPipelineLayout({
      bindGroupLayouts: [this.computeBindGroupLayout],
    });
    
    this.computePipeline = this.device.createComputePipeline({
      label: 'ASCII Compute Pipeline',
      layout: computePipelineLayout,
      compute: { module: computeShaderModule, entryPoint: 'main' },
    });
    
    const renderShaderModule = this.device.createShaderModule({
      label: 'ASCII Render Shader',
      code: ASCII_RENDER_SHADER,
    });
    
    const renderPipelineLayout = this.device.createPipelineLayout({
      bindGroupLayouts: [this.renderBindGroupLayout],
    });
    
    this.renderPipeline = this.device.createRenderPipeline({
      label: 'ASCII Render Pipeline',
      layout: renderPipelineLayout,
      vertex: { module: renderShaderModule, entryPoint: 'vertexMain' },
      fragment: { module: renderShaderModule, entryPoint: 'fragmentMain', targets: [{ format: this.format }] },
      primitive: { topology: 'triangle-list' },
    });
  }
  
  private createBuffers() {
    const maxGridCells = 4096 * 4096;
    
    this.matchResultBuffer = this.device.createBuffer({
      label: 'Match Result Buffer',
      size: maxGridCells * 4,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    
    this.matchUniformBuffer = this.device.createBuffer({
      label: 'Match Uniforms',
      size: 256,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    
    this.asciiUniformBuffer = this.device.createBuffer({
      label: 'ASCII Uniforms',
      size: 256,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
  }
  
  render(
    sourceTexture: GPUTexture,
    outputView: GPUTextureView,
    outputWidth: number,
    outputHeight: number
  ): void {
    const sourceWidth = sourceTexture.width;
    const sourceHeight = sourceTexture.height;
    const cellSize = this.options.cellSize;
    const gridCols = Math.floor(outputWidth / cellSize);
    const gridRows = Math.floor(outputHeight / cellSize);
    
    this.updateMatchUniforms(sourceWidth, sourceHeight, gridCols, gridRows);
    this.updateAsciiUniforms(sourceWidth, sourceHeight, outputWidth, outputHeight, gridCols);
    
    const computeBindGroup = this.device.createBindGroup({
      layout: this.computeBindGroupLayout,
      entries: [
        { binding: 0, resource: this.sampler },
        { binding: 1, resource: sourceTexture.createView() },
        { binding: 2, resource: this.fontAtlas.texture.createView() },
        { binding: 3, resource: { buffer: this.matchResultBuffer } },
        { binding: 4, resource: { buffer: this.matchUniformBuffer } },
      ],
    });
    
    const renderBindGroup = this.device.createBindGroup({
      layout: this.renderBindGroupLayout,
      entries: [
        { binding: 0, resource: this.sampler },
        { binding: 1, resource: sourceTexture.createView() },
        { binding: 2, resource: this.fontAtlas.texture.createView() },
        { binding: 3, resource: { buffer: this.matchResultBuffer } },
        { binding: 4, resource: { buffer: this.asciiUniformBuffer } },
      ],
    });
    
    const encoder = this.device.createCommandEncoder();
    
    const computePass = encoder.beginComputePass();
    computePass.setPipeline(this.computePipeline);
    computePass.setBindGroup(0, computeBindGroup);
    computePass.dispatchWorkgroups(Math.ceil(gridCols / 8), Math.ceil(gridRows / 8));
    computePass.end();
    
    const renderPass = encoder.beginRenderPass({
      colorAttachments: [{
        view: outputView,
        clearValue: { r: 0, g: 0, b: 0, a: 1 },
        loadOp: 'clear',
        storeOp: 'store',
      }],
    });
    renderPass.setPipeline(this.renderPipeline);
    renderPass.setBindGroup(0, renderBindGroup);
    renderPass.draw(3);
    renderPass.end();
    
    this.device.queue.submit([encoder.finish()]);
  }
  
  private updateMatchUniforms(sourceWidth: number, sourceHeight: number, gridCols: number, gridRows: number) {
    const samplesPerAxis = this.options.matchQuality === 'fast' ? 2 :
                           this.options.matchQuality === 'quality' ? 4 : 3;
    
    const data = new Float32Array([
      sourceWidth, sourceHeight,
      this.options.cellSize, this.options.cellSize,
      gridCols, gridRows,
      this.fontAtlas.width, this.fontAtlas.height,
      this.fontAtlas.charWidth, this.fontAtlas.charHeight,
      this.fontAtlas.cols,
      this.fontAtlas.charset.length,
      1.0, // brightnessWeight
      this.options.invert ? 1 : 0,
      this.options.brightnessMapping,
      this.options.brightness,
      this.options.contrast,
      this.options.gamma,
      samplesPerAxis,
      0, // padding
    ]);
    
    this.device.queue.writeBuffer(this.matchUniformBuffer, 0, data);
  }
  
  private updateAsciiUniforms(sourceWidth: number, sourceHeight: number, outputWidth: number, outputHeight: number, gridCols: number) {
    const colorModeMap: Record<string, number> = {
      'color': 0, 'grayscale': 1, 'monochrome': 2, 'sepia': 3, 'original': 6,
    };
    
    const data = new Float32Array([
      sourceWidth, sourceHeight,
      outputWidth, outputHeight,
      this.options.cellSize, this.options.cellSize,
      this.fontAtlas.width, this.fontAtlas.height,
      this.fontAtlas.charWidth, this.fontAtlas.charHeight,
      this.fontAtlas.cols,
      this.fontAtlas.charset.length,
      this.options.brightness,
      this.options.contrast,
      this.options.invert ? 1 : 0,
      this.options.useOriginalColors ? 1 : 0,
      this.options.customColor[0],
      this.options.customColor[1],
      this.options.customColor[2],
      this.options.spacing,
      this.options.saturation,
      this.options.hue,
      this.options.sharpness,
      this.options.gamma,
      colorModeMap[this.options.colorMode] ?? 0,
      gridCols,
      this.options.backgroundColor[0],
      this.options.backgroundColor[1],
      this.options.backgroundColor[2],
      this.options.brightnessMapping,
      this.options.edgeEnhance,
      this.options.blur,
      0, // quantizeColors
      0, // padding
    ]);
    
    this.device.queue.writeBuffer(this.asciiUniformBuffer, 0, data);
  }
  
  updateOptions(options: Partial<AsciiEffectOptions>) {
    this.options = { ...this.options, ...options };
  }
  
  destroy() {
    this.matchResultBuffer.destroy();
    this.matchUniformBuffer.destroy();
    this.asciiUniformBuffer.destroy();
  }
}

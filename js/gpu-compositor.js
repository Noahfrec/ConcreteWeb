import { CONFIG } from "./config.js";

/**
 * WebGPU Hardware-Accelerated Framebuffer Compositor & Scaler.
 *
 * Takes the offscreen canvas produced by CheerpX KMS or v86 and presents it
 * edge-to-edge on the visible #gpu-canvas using a custom WGSL full-screen
 * triangle pipeline and copyExternalImageToTexture GPU blitting.
 *
 * Automatically falls back to native Canvas 2D display if WebGPU is unavailable.
 */

const WGSL_SHADER = /* wgsl */ `
struct VSOut {
  @builtin(position) pos : vec4<f32>,
  @location(0) uv : vec2<f32>,
};

@vertex
fn vs_main(@builtin(vertex_index) vid : u32) -> VSOut {
  // Full-screen oversized triangle (zero vertex buffer overhead)
  var positions = array<vec2<f32>, 3>(
    vec2<f32>(-1.0, -3.0),
    vec2<f32>( 3.0,  1.0),
    vec2<f32>(-1.0,  1.0)
  );
  var uvs = array<vec2<f32>, 3>(
    vec2<f32>(0.0,  2.0),
    vec2<f32>(2.0,  0.0),
    vec2<f32>(0.0,  0.0)
  );
  var out : VSOut;
  out.pos = vec4<f32>(positions[vid], 0.0, 1.0);
  out.uv  = uvs[vid];
  return out;
}

@group(0) @binding(0) var frameSampler : sampler;
@group(0) @binding(1) var frameTexture : texture_2d<f32>;

@fragment
fn fs_main(in : VSOut) -> @location(0) vec4<f32> {
  return textureSample(frameTexture, frameSampler, in.uv);
}
`;

export class WebGPUCompositor {
  constructor(outputCanvas, sourceCanvas) {
    this.outputCanvas = outputCanvas;
    this.sourceCanvas = sourceCanvas;
    this.device = null;
    this.context = null;
    this.pipeline = null;
    this.sampler = null;
    this.texture = null;
    this.bindGroup = null;
    this.texWidth = 0;
    this.texHeight = 0;
    this.rafId = 0;
    this.active = false;
    this._onResize = () => this.resizeOutput();
  }

  /**
   * Initializes WebGPU. Returns true if WebGPU is active, false if caller should fall back.
   */
  async init() {
    if (!CONFIG.ENABLE_WEBGPU || !navigator.gpu) {
      return false;
    }

    try {
      const adapter = await navigator.gpu.requestAdapter({ powerPreference: "high-performance" });
      if (!adapter) return false;

      this.device = await adapter.requestDevice();
      this.context = this.outputCanvas.getContext("webgpu");
      if (!this.context) return false;

      const format = navigator.gpu.getPreferredCanvasFormat();
      this.context.configure({
        device: this.device,
        format,
        alphaMode: "opaque",
      });

      const shaderModule = this.device.createShaderModule({ code: WGSL_SHADER });
      this.pipeline = this.device.createRenderPipeline({
        layout: "auto",
        vertex: { module: shaderModule, entryPoint: "vs_main" },
        fragment: {
          module: shaderModule,
          entryPoint: "fs_main",
          targets: [{ format }],
        },
        primitive: { topology: "triangle-list" },
      });

      const filter = CONFIG.GPU_FILTER === "nearest" ? "nearest" : "linear";
      this.sampler = this.device.createSampler({
        magFilter: filter,
        minFilter: filter,
        addressModeU: "clamp-to-edge",
        addressModeV: "clamp-to-edge",
      });

      this.resizeOutput();
      window.addEventListener("resize", this._onResize);

      this.active = true;
      this._renderLoop();
      return true;
    } catch (err) {
      console.warn("[WebGPUCompositor] Falling back to standard canvas:", err);
      return false;
    }
  }

  resizeOutput() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.outputCanvas.width = Math.max(1, Math.floor(window.innerWidth * dpr));
    this.outputCanvas.height = Math.max(1, Math.floor(window.innerHeight * dpr));
  }

  _ensureTexture(w, h) {
    if (this.texture && this.texWidth === w && this.texHeight === h) return;
    if (this.texture) this.texture.destroy();

    this.texWidth = w;
    this.texHeight = h;
    this.texture = this.device.createTexture({
      size: [w, h, 1],
      format: "rgba8unorm",
      usage:
        GPUTextureUsage.TEXTURE_BINDING |
        GPUTextureUsage.COPY_DST |
        GPUTextureUsage.RENDER_ATTACHMENT,
    });

    this.bindGroup = this.device.createBindGroup({
      layout: this.pipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: this.sampler },
        { binding: 1, resource: this.texture.createView() },
      ],
    });
  }

  _renderLoop() {
    if (!this.active) return;

    const sw = this.sourceCanvas.width;
    const sh = this.sourceCanvas.height;

    if (sw > 0 && sh > 0) {
      this._ensureTexture(sw, sh);

      try {
        // GPU-accelerated copy from runtime offscreen framebuffer into WebGPU texture
        this.device.queue.copyExternalImageToTexture(
          { source: this.sourceCanvas },
          { texture: this.texture },
          [sw, sh]
        );

        const encoder = this.device.createCommandEncoder();
        const pass = encoder.beginRenderPass({
          colorAttachments: [
            {
              view: this.context.getCurrentTexture().createView(),
              loadOp: "clear",
              storeOp: "store",
              clearValue: { r: 0, g: 0, b: 0, a: 1 },
            },
          ],
        });

        pass.setPipeline(this.pipeline);
        pass.setBindGroup(0, this.bindGroup);
        pass.draw(3, 1, 0, 0);
        pass.end();

        this.device.queue.submit([encoder.finish()]);
      } catch {
        // Ignore transient frame copy errors while runtime resizes
      }
    }

    this.rafId = requestAnimationFrame(() => this._renderLoop());
  }

  destroy() {
    this.active = false;
    cancelAnimationFrame(this.rafId);
    window.removeEventListener("resize", this._onResize);
    if (this.texture) this.texture.destroy();
    this.texture = null;
  }
}

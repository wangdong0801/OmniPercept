// 内存缓存：按视频 URL 缓存已提取的首帧 JPEG DataURL，避免重复解码
const frameCache = new Map<string, string>();
const inflightMap = new Map<string, Promise<string | null>>();

const MAX_CACHE_ENTRIES = 120;

function rememberFrame(videoUrl: string, dataUrl: string) {
  if (frameCache.size >= MAX_CACHE_ENTRIES) {
    const firstKey = frameCache.keys().next().value;
    if (firstKey) frameCache.delete(firstKey);
  }
  frameCache.set(videoUrl, dataUrl);
}

export function getCachedVideoFirstFrame(videoUrl?: string | null): string | undefined {
  if (!videoUrl) return undefined;
  return frameCache.get(videoUrl);
}

export function setCachedVideoFirstFrame(videoUrl: string, dataUrl: string): void {
  if (!videoUrl || !dataUrl) return;
  rememberFrame(videoUrl, dataUrl);
}

function isSolidBlackFrame(ctx: CanvasRenderingContext2D, width: number, height: number): boolean {
  try {
    const sampleCols = 6;
    const sampleRows = 6;
    const imgData = ctx.getImageData(0, 0, width, height).data;
    let totalLuma = 0;
    let maxChannel = 0;
    let count = 0;

    for (let r = 1; r <= sampleRows; r++) {
      const y = Math.min(height - 1, Math.floor((height * r) / (sampleRows + 1)));
      for (let c = 1; c <= sampleCols; c++) {
        const x = Math.min(width - 1, Math.floor((width * c) / (sampleCols + 1)));
        const idx = (y * width + x) * 4;
        const red = imgData[idx];
        const green = imgData[idx + 1];
        const blue = imgData[idx + 2];
        const maxC = Math.max(red, green, blue);
        if (maxC > maxChannel) maxChannel = maxC;
        totalLuma += 0.299 * red + 0.587 * green + 0.114 * blue;
        count++;
      }
    }

    if (count === 0) return false;
    const avgLuma = totalLuma / count;
    // 仅在整帧几乎为纯黑/TV-YUV黑帧(<=16)时判定为黑帧，避免误伤夜间监控画面
    return maxChannel < 22 && avgLuma < 18;
  } catch {
    return false;
  }
}

function dataUrlToBlobObjectUrl(dataUrl: string): string | null {
  try {
    const parts = dataUrl.split(";base64,");
    if (parts.length !== 2) return null;
    const contentType = parts[0].split(":")[1] || "video/mp4";
    const binaryStr = window.atob(parts[1]);
    const len = binaryStr.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) {
      bytes[i] = binaryStr.charCodeAt(i);
    }
    const blob = new Blob([bytes], { type: contentType });
    return URL.createObjectURL(blob);
  } catch {
    return null;
  }
}

/**
 * 纯前端提取视频首帧画面（JPEG DataURL），内置去重缓存与纯黑帧自动前探兜底。
 */
export async function extractVideoFirstFrame(videoUrl: string, maxSide = 640): Promise<string | null> {
  if (!videoUrl || typeof document === "undefined") return null;

  const cached = frameCache.get(videoUrl);
  if (cached) return cached;

  const existingPromise = inflightMap.get(videoUrl);
  if (existingPromise) return existingPromise;

  const task = new Promise<string | null>((resolve) => {
    let settled = false;
    let objectUrlToRevoke: string | null = null;
    let activeSrc = videoUrl;

    if (videoUrl.startsWith("data:")) {
      const blobUrl = dataUrlToBlobObjectUrl(videoUrl);
      if (blobUrl) {
        activeSrc = blobUrl;
        objectUrlToRevoke = blobUrl;
      }
    }

    const video = document.createElement("video");
    video.muted = true;
    video.playsInline = true;
    video.preload = "auto";
    if (!activeSrc.startsWith("blob:") && !activeSrc.startsWith("data:")) {
      video.crossOrigin = "anonymous";
    }

    let nudgeTimer: number | null = null;
    let seekTimer: number | null = null;
    let globalTimer: number | null = null;

    const cleanup = () => {
      if (nudgeTimer !== null) window.clearTimeout(nudgeTimer);
      if (seekTimer !== null) window.clearTimeout(seekTimer);
      if (globalTimer !== null) window.clearTimeout(globalTimer);
      video.onloadedmetadata = null;
      video.onloadeddata = null;
      video.onseeked = null;
      video.onerror = null;
      try {
        video.pause();
        video.removeAttribute("src");
        video.load();
      } catch {
        // ignore
      }
      if (objectUrlToRevoke) {
        URL.revokeObjectURL(objectUrlToRevoke);
        objectUrlToRevoke = null;
      }
    };

    const finish = (result: string | null) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (result) {
        rememberFrame(videoUrl, result);
      }
      resolve(result);
    };

    const drawCurrentFrame = (): { dataUrl: string; isBlack: boolean } | null => {
      const vw = video.videoWidth;
      const vh = video.videoHeight;
      if (!vw || !vh) return null;
      const scale = Math.min(1, maxSide / Math.max(vw, vh));
      const targetW = Math.max(1, Math.round(vw * scale));
      const targetH = Math.max(1, Math.round(vh * scale));
      const canvas = document.createElement("canvas");
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) return null;
      try {
        ctx.drawImage(video, 0, 0, targetW, targetH);
        const isBlack = isSolidBlackFrame(ctx, targetW, targetH);
        const dataUrl = canvas.toDataURL("image/jpeg", 0.82);
        return { dataUrl, isBlack };
      } catch {
        // 跨域视频无 CORS 头时 canvas 会触发 SecurityError
        return null;
      }
    };

    let attemptedSeekForBlack = false;
    let firstDarkFallback: string | null = null;

    const handleFrameReady = () => {
      if (settled) return;
      const captured = drawCurrentFrame();
      if (!captured) {
        finish(firstDarkFallback);
        return;
      }

      if (!captured.isBlack || attemptedSeekForBlack) {
        finish(captured.dataUrl);
        return;
      }

      // 首帧为纯黑帧时，尝试轻微前探 0.15s 跳过编码器首帧黑屏
      attemptedSeekForBlack = true;
      firstDarkFallback = captured.dataUrl;
      const dur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
      const targetTime = dur > 0 ? Math.min(0.15, Math.max(0.02, dur * 0.1)) : 0.15;

      if (Math.abs(video.currentTime - targetTime) < 0.01) {
        finish(firstDarkFallback);
        return;
      }

      seekTimer = window.setTimeout(() => {
        const retry = drawCurrentFrame();
        finish(retry?.dataUrl || firstDarkFallback);
      }, 900);

      video.onseeked = () => {
        if (seekTimer !== null) {
          window.clearTimeout(seekTimer);
          seekTimer = null;
        }
        const retry = drawCurrentFrame();
        finish(retry?.dataUrl || firstDarkFallback);
      };

      try {
        video.currentTime = targetTime;
      } catch {
        finish(firstDarkFallback);
      }
    };

    video.onloadeddata = () => {
      handleFrameReady();
    };

    video.onloadedmetadata = () => {
      if (video.readyState >= 2) {
        handleFrameReady();
        return;
      }
      // 部分 WebView/Safari 仅加载元数据时不解码首帧，微调 currentTime 触发解码
      nudgeTimer = window.setTimeout(() => {
        if (settled) return;
        if (video.readyState >= 2) {
          handleFrameReady();
          return;
        }
        try {
          video.currentTime = 0.001;
        } catch {
          // ignore
        }
      }, 250);
    };

    video.onerror = () => {
      finish(firstDarkFallback);
    };

    globalTimer = window.setTimeout(() => {
      if (video.readyState >= 2) {
        const captured = drawCurrentFrame();
        finish(captured?.dataUrl || firstDarkFallback);
      } else {
        finish(firstDarkFallback);
      }
    }, 5000);

    try {
      video.src = activeSrc;
      video.load();
    } catch {
      finish(null);
    }
  }).finally(() => {
    inflightMap.delete(videoUrl);
  });

  inflightMap.set(videoUrl, task);
  return task;
}

/**
 * 将本地 blob: URL 转为可持久化的 data: URL（用于 IndexedDB 历史归档，刷新页面后视频依然可播放）
 */
export async function blobUrlToDataUrl(url: string, maxBytes = 20 * 1024 * 1024): Promise<string | null> {
  if (!url || !url.startsWith("blob:")) return null;
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const blob = await res.blob();
    if (!blob || blob.size === 0 || blob.size > maxBytes) return null;
    return await new Promise<string | null>((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(typeof reader.result === "string" ? reader.result : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

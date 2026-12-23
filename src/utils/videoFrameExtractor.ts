export interface ExtractedVideoFrame {
  dataUrl: string;
  timeSec: number;
  timeLabel: string;
  diffScore: number;
  isMotionPeak: boolean;
}

export interface SmartVideoExtractionResult {
  frames: ExtractedVideoFrame[];
  durationSec: number;
  candidateCount: number;
  motionPeakCount: number;
}

export interface SmartVideoExtractionOptions {
  /** 指定目标抽帧数；不传则根据视频时长动态计算 */
  targetFrames?: number;
  /** 动态抽帧数上限（云端视觉模型默认 12，本地 Ollama 默认 8，Omni 拼图默认 9） */
  maxFrames?: number;
  /** 单帧长边最大像素（默认 1080） */
  maxWidth?: number;
  /** JPEG 压缩质量（默认 0.84） */
  quality?: number;
  /** 抽帧模式：multi-image（普通视觉多图）或 grid（Omni 降级拼图） */
  mode?: "multi-image" | "grid";
}

interface CandidateFrame {
  dataUrl: string;
  timeSec: number;
  diffScore: number;
  isBlack: boolean;
}

export function formatVideoTimestamp(seconds: number, includeDecisecond = false): string {
  const safe = Number.isFinite(seconds) && seconds > 0 ? seconds : 0;
  const mins = Math.floor(safe / 60);
  const secsFloat = safe - mins * 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  if (includeDecisecond) {
    const wholeSecs = Math.floor(secsFloat);
    const deci = Math.min(9, Math.floor((secsFloat - wholeSecs) * 10));
    return `${pad(mins)}:${pad(wholeSecs)}.${deci}`;
  }
  return `${pad(mins)}:${pad(Math.round(secsFloat))}`;
}

/**
 * 按视频时长动态计算推荐抽帧数量，兼顾长视频事件覆盖与推理成本
 */
export function resolveDynamicFrameCount(
  durationSec: number,
  mode: "multi-image" | "grid" = "multi-image",
  maxFrames?: number
): number {
  const dur = Number.isFinite(durationSec) && durationSec > 0 ? durationSec : 4;
  let recommended: number;

  if (mode === "grid") {
    if (dur <= 10) recommended = 4;
    else if (dur <= 30) recommended = 6;
    else recommended = 9;
    return Math.min(maxFrames ?? 9, recommended);
  }

  if (dur <= 6) recommended = 4;
  else if (dur <= 15) recommended = 6;
  else if (dur <= 40) recommended = 8;
  else if (dur <= 90) recommended = 10;
  else recommended = 12;

  return Math.max(2, Math.min(maxFrames ?? 12, recommended));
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

function seekVideoWithTimeout(video: HTMLVideoElement, targetTime: number, timeoutMs = 950): Promise<void> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      video.removeEventListener("seeked", onSeeked);
      resolve();
    };

    const onSeeked = () => finish();
    const timer = window.setTimeout(finish, timeoutMs);
    video.addEventListener("seeked", onSeeked);

    try {
      if (Math.abs(video.currentTime - targetTime) < 0.015 && video.readyState >= 2) {
        finish();
        return;
      }
      video.currentTime = targetTime;
    } catch {
      finish();
    }
  });
}

/**
 * 修复 MediaRecorder 录制的 WebM 视频 duration === Infinity 的浏览器元数据问题
 */
async function resolvePlayableDuration(video: HTMLVideoElement): Promise<number> {
  if (Number.isFinite(video.duration) && video.duration > 0) {
    return video.duration;
  }

  // Chromium 针对无头尾时长索引的 WebM：seek 到大时间点可强制解析真实时长
  await new Promise<void>((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      video.removeEventListener("durationchange", onResolved);
      video.removeEventListener("timeupdate", onResolved);
      video.removeEventListener("seeked", onResolved);
      resolve();
    };

    const onResolved = () => {
      if ((Number.isFinite(video.duration) && video.duration > 0) || video.currentTime > 0) {
        finish();
      }
    };

    const timer = window.setTimeout(finish, 900);
    video.addEventListener("durationchange", onResolved);
    video.addEventListener("timeupdate", onResolved);
    video.addEventListener("seeked", onResolved);

    try {
      video.currentTime = 1e6;
    } catch {
      finish();
    }
  });

  let resolved = 1;
  if (Number.isFinite(video.duration) && video.duration > 0) {
    resolved = video.duration;
  } else if (Number.isFinite(video.currentTime) && video.currentTime > 0 && video.currentTime < 1e5) {
    resolved = video.currentTime;
  }

  await seekVideoWithTimeout(video, 0, 600);
  return resolved;
}

/**
 * 抽取 64x36 灰度指纹，用于快速计算帧间像素变化强度（MAD）与纯黑帧检测
 */
function sampleFrameLuma(
  video: HTMLVideoElement,
  diffCanvas: HTMLCanvasElement,
  diffCtx: CanvasRenderingContext2D
): { luma: Uint8Array; isBlack: boolean } | null {
  try {
    const w = diffCanvas.width;
    const h = diffCanvas.height;
    diffCtx.drawImage(video, 0, 0, w, h);
    const data = diffCtx.getImageData(0, 0, w, h).data;
    const luma = new Uint8Array(w * h);
    let sum = 0;
    let maxVal = 0;
    for (let i = 0, p = 0; i < data.length; i += 4, p++) {
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const y = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
      luma[p] = y;
      sum += y;
      const mc = Math.max(r, g, b);
      if (mc > maxVal) maxVal = mc;
    }
    const avg = sum / luma.length;
    return {
      luma,
      isBlack: maxVal < 22 && avg < 18,
    };
  } catch {
    return null;
  }
}

function computeFrameDiff(prev: Uint8Array | null, curr: Uint8Array): number {
  if (!prev || prev.length !== curr.length) return 0;
  let totalAbsDiff = 0;
  let strongChangedPixels = 0;
  for (let i = 0; i < curr.length; i++) {
    const d = Math.abs(curr[i] - prev[i]);
    totalAbsDiff += d;
    if (d >= 24) strongChangedPixels++;
  }
  const mad = totalAbsDiff / curr.length; // 0..255
  const changedRatio = strongChangedPixels / curr.length; // 0..1
  // 综合平均亮度差与显著变化区域比例：对小目标局部运动（如人走进画面）更敏感
  return mad + changedRatio * 45;
}

/**
 * 从候选帧中智能挑选最优关键帧：
 * 1. 优先过滤纯黑无效帧；
 * 2. 固定保留首帧 + 尾帧（确保完整覆盖视频起止）；
 * 3. 按帧间变化强度（diffScore）贪心选取运动/场景变化峰值帧（带最小时间间隔防扎堆）；
 * 4. 剩余名额按时间最大空隙均匀补齐，最终严格按时间顺序输出。
 */
function selectKeyframes(
  candidates: CandidateFrame[],
  targetCount: number,
  durationSec: number
): ExtractedVideoFrame[] {
  const nonBlack = candidates.filter((c) => !c.isBlack);
  const pool = nonBlack.length >= Math.min(2, targetCount) ? nonBlack : candidates;

  if (pool.length === 0) return [];

  const includeDeci = durationSec < 20;

  if (pool.length <= targetCount) {
    const avgDiff = pool.reduce((acc, f) => acc + f.diffScore, 0) / Math.max(1, pool.length);
    return pool.map((c) => ({
      dataUrl: c.dataUrl,
      timeSec: c.timeSec,
      timeLabel: formatVideoTimestamp(c.timeSec, includeDeci),
      diffScore: c.diffScore,
      isMotionPeak: c.diffScore >= Math.max(8, avgDiff * 1.45),
    }));
  }

  const selectedIndices = new Set<number>();
  const motionPeakIndices = new Set<number>();

  // 1. 首尾锚点帧（覆盖开头与结尾）
  selectedIndices.add(0);
  selectedIndices.add(pool.length - 1);

  // 2. 计算平均变化基准，筛选显著画面变化帧
  const nonZeroDiffs = pool.slice(1).map((c) => c.diffScore);
  const avgDiff = nonZeroDiffs.reduce((a, b) => a + b, 0) / Math.max(1, nonZeroDiffs.length);
  const significantThreshold = Math.max(6, avgDiff * 1.25);

  // 为避免所有选中帧扎堆在同一秒，设置最小时间间距
  const minGapSec = Math.max(0.35, durationSec / (targetCount * 1.8));
  const isTooCloseToSelected = (idx: number) => {
    const t = pool[idx].timeSec;
    for (const sIdx of selectedIndices) {
      if (Math.abs(pool[sIdx].timeSec - t) < minGapSec) return true;
    }
    return false;
  };

  // 按变化得分降序挑选变化峰值帧（最多占剩余名额的 65%，保证静态段也有时间均匀覆盖）
  const remainingSlots = Math.max(0, targetCount - selectedIndices.size);
  const maxMotionSlots = Math.max(1, Math.ceil(remainingSlots * 0.65));

  const rankedByMotion = pool
    .map((c, idx) => ({ idx, score: c.diffScore }))
    .filter((x) => x.idx > 0 && x.idx < pool.length - 1 && x.score >= significantThreshold)
    .sort((a, b) => b.score - a.score);

  let pickedMotion = 0;
  for (const item of rankedByMotion) {
    if (pickedMotion >= maxMotionSlots || selectedIndices.size >= targetCount) break;
    if (isTooCloseToSelected(item.idx)) continue;
    selectedIndices.add(item.idx);
    motionPeakIndices.add(item.idx);
    pickedMotion++;
  }

  // 3. 剩余名额按最大时间空隙补齐（Furthest-point sampling），确保全局均匀覆盖
  while (selectedIndices.size < targetCount) {
    let bestIdx = -1;
    let bestMinDist = -1;
    for (let i = 0; i < pool.length; i++) {
      if (selectedIndices.has(i)) continue;
      let minDist = Infinity;
      for (const sIdx of selectedIndices) {
        const dist = Math.abs(pool[i].timeSec - pool[sIdx].timeSec);
        if (dist < minDist) minDist = dist;
      }
      // 距离相近时，优先选画面变化更大的那一帧
      const weightedScore = minDist + Math.min(0.4, pool[i].diffScore * 0.01);
      if (weightedScore > bestMinDist) {
        bestMinDist = weightedScore;
        bestIdx = i;
      }
    }
    if (bestIdx === -1) break;
    selectedIndices.add(bestIdx);
    if (pool[bestIdx].diffScore >= significantThreshold) {
      motionPeakIndices.add(bestIdx);
    }
  }

  return Array.from(selectedIndices)
    .sort((a, b) => pool[a].timeSec - pool[b].timeSec)
    .map((idx) => {
      const c = pool[idx];
      return {
        dataUrl: c.dataUrl,
        timeSec: c.timeSec,
        timeLabel: formatVideoTimestamp(c.timeSec, includeDeci),
        diffScore: c.diffScore,
        isMotionPeak: motionPeakIndices.has(idx),
      };
    });
}

/**
 * 智能视频关键帧提取引擎：
 * - 自动修复 WebM 录制视频时长为 Infinity 的问题
 * - 按时长动态决定目标帧数（4 ~ 12 帧）
 * - 覆盖首尾 + 帧间变化检测（运动/场景突变优先）+ 均匀时间兜底
 * - 输出高清晰度 JPEG 及精确时间戳信息
 */
export async function extractSmartFramesFromVideo(
  videoUrl: string,
  options: SmartVideoExtractionOptions = {}
): Promise<SmartVideoExtractionResult> {
  const mode = options.mode ?? "multi-image";
  const maxWidth = options.maxWidth ?? (mode === "grid" ? 800 : 1080);
  const quality = options.quality ?? 0.84;

  return new Promise((resolve) => {
    if (!videoUrl || typeof document === "undefined") {
      resolve({ frames: [], durationSec: 0, candidateCount: 0, motionPeakCount: 0 });
      return;
    }

    let settled = false;
    let activeSrc = videoUrl;
    let objectUrlToRevoke: string | null = null;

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

    const candidates: CandidateFrame[] = [];
    let resolvedDuration = 1;
    let resolvedTargetCount = options.targetFrames ?? 4;

    const cleanup = () => {
      video.onloadedmetadata = null;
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

    const finish = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(globalTimer);
      cleanup();
      const selected = selectKeyframes(candidates, resolvedTargetCount, resolvedDuration);
      resolve({
        frames: selected,
        durationSec: resolvedDuration,
        candidateCount: candidates.length,
        motionPeakCount: selected.filter((f) => f.isMotionPeak).length,
      });
    };

    // 整体安全超时（最长 16s），超时自动使用已采集到的候选帧继续分析不卡死
    const globalTimer = window.setTimeout(() => {
      console.warn("[extractSmartFramesFromVideo] 视频抽帧超时，使用已收集的候选帧:", candidates.length);
      finish();
    }, 16000);

    video.onloadedmetadata = async () => {
      try {
        resolvedDuration = await resolvePlayableDuration(video);
        resolvedTargetCount =
          options.targetFrames ?? resolveDynamicFrameCount(resolvedDuration, mode, options.maxFrames);

        const vw = video.videoWidth || 1080;
        const vh = video.videoHeight || 608;
        const scale = Math.min(1, maxWidth / Math.max(vw, vh));
        const targetW = Math.max(1, Math.round(vw * scale));
        const targetH = Math.max(1, Math.round(vh * scale));

        const frameCanvas = document.createElement("canvas");
        frameCanvas.width = targetW;
        frameCanvas.height = targetH;
        const frameCtx = frameCanvas.getContext("2d");

        const diffCanvas = document.createElement("canvas");
        diffCanvas.width = 64;
        diffCanvas.height = 36;
        const diffCtx = diffCanvas.getContext("2d", { willReadFrequently: true });

        if (!frameCtx) {
          finish();
          return;
        }

        // 决定粗采样候选时间点：短视频直接等距取样，中长视频过采样做帧间变化检测
        const shouldOversample = resolvedDuration > 6;
        const candidateCount = shouldOversample
          ? Math.min(22, Math.max(resolvedTargetCount * 2, resolvedTargetCount + 6))
          : resolvedTargetCount;

        const edgePad = Math.min(0.15, resolvedDuration * 0.03);
        const startT = Math.min(edgePad, Math.max(0, resolvedDuration - 0.05));
        const endT = Math.max(startT, resolvedDuration - edgePad);

        const timestamps: number[] = [];
        if (candidateCount <= 1 || endT - startT < 0.05) {
          timestamps.push(startT);
        } else {
          for (let i = 0; i < candidateCount; i++) {
            const ratio = i / (candidateCount - 1);
            timestamps.push(startT + (endT - startT) * ratio);
          }
        }

        let prevLuma: Uint8Array | null = null;

        for (const t of timestamps) {
          if (settled) return;
          await seekVideoWithTimeout(video, t, 950);
          if (settled) return;

          try {
            let diffScore = 0;
            let isBlack = false;
            if (diffCtx) {
              const sample = sampleFrameLuma(video, diffCanvas, diffCtx);
              if (sample) {
                diffScore = computeFrameDiff(prevLuma, sample.luma);
                prevLuma = sample.luma;
                isBlack = sample.isBlack;
              }
            }

            frameCtx.drawImage(video, 0, 0, targetW, targetH);
            const dataUrl = frameCanvas.toDataURL("image/jpeg", quality);
            const actualTime =
              Number.isFinite(video.currentTime) && video.currentTime >= 0 ? video.currentTime : t;
            candidates.push({
              dataUrl,
              timeSec: actualTime,
              diffScore,
              isBlack,
            });
          } catch (err) {
            console.warn("[extractSmartFramesFromVideo] 单帧抓取失败:", err);
          }
        }

        finish();
      } catch (err) {
        console.error("[extractSmartFramesFromVideo] 抽帧流程异常:", err);
        finish();
      }
    };

    video.onerror = () => {
      console.warn("[extractSmartFramesFromVideo] 视频加载异常");
      finish();
    };

    try {
      video.src = activeSrc;
      video.load();
    } catch {
      finish();
    }
  });
}

/**
 * 将多张时序关键帧合成为网格拼图（保持原始宽高比防竖屏拉伸，带精确时间戳与变化角标）
 * 专为阿里云 Omni 等降级单图路径设计，兼容 string[] 与 ExtractedVideoFrame[]
 */
export async function createSmartGridImageFromFrames(
  frames: Array<string | ExtractedVideoFrame>
): Promise<string> {
  if (!frames || frames.length === 0) return "";
  const normalized: ExtractedVideoFrame[] = frames.map((item, idx) =>
    typeof item === "string"
      ? {
          dataUrl: item,
          timeSec: idx,
          timeLabel: `T${idx + 1}`,
          diffScore: 0,
          isMotionPeak: false,
        }
      : item
  );

  if (normalized.length === 1) return normalized[0].dataUrl;

  return new Promise((resolve) => {
    try {
      const images: HTMLImageElement[] = [];
      let loadedCount = 0;

      const drawGrid = () => {
        const count = images.length;
        const cols = count <= 2 ? count : count <= 4 ? 2 : count <= 9 ? 3 : 4;
        const rows = Math.ceil(count / cols);

        // 按首张有效帧的原始宽高比计算格子尺寸，避免竖屏或 4:3 视频被强行拉伸成 16:9
        const refImg = images.find((img) => img && img.naturalWidth > 0 && img.naturalHeight > 0);
        const refRatio = refImg ? refImg.naturalWidth / refImg.naturalHeight : 16 / 9;
        const clampedRatio = Math.min(2.0, Math.max(0.55, refRatio));

        const maxCellLongSide = count <= 4 ? 640 : 540;
        let subWidth: number;
        let subHeight: number;
        if (clampedRatio >= 1) {
          subWidth = maxCellLongSide;
          subHeight = Math.round(maxCellLongSide / clampedRatio);
        } else {
          subHeight = maxCellLongSide;
          subWidth = Math.round(maxCellLongSide * clampedRatio);
        }

        const gap = 4;
        const canvas = document.createElement("canvas");
        canvas.width = subWidth * cols + gap * (cols - 1);
        canvas.height = subHeight * rows + gap * (rows - 1);
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve(normalized[0].dataUrl);
          return;
        }

        ctx.fillStyle = "#0f172a";
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        images.forEach((img, i) => {
          const meta = normalized[i];
          const c = i % cols;
          const r = Math.floor(i / cols);
          const x = c * (subWidth + gap);
          const y = r * (subHeight + gap);

          // 单元格底色
          ctx.fillStyle = "#020617";
          ctx.fillRect(x, y, subWidth, subHeight);

          if (img && img.naturalWidth && img.naturalHeight) {
            // 等比 contain 居中绘制，零畸变
            const scale = Math.min(subWidth / img.naturalWidth, subHeight / img.naturalHeight);
            const drawW = Math.round(img.naturalWidth * scale);
            const drawH = Math.round(img.naturalHeight * scale);
            const drawX = x + Math.round((subWidth - drawW) / 2);
            const drawY = y + Math.round((subHeight - drawH) / 2);
            ctx.drawImage(img, drawX, drawY, drawW, drawH);
          }

          // 绘制精确时序 + 变化角标
          const badgeText = meta.isMotionPeak
            ? `T${i + 1}/${count} · ${meta.timeLabel} ★变化`
            : `T${i + 1}/${count} · ${meta.timeLabel}`;
          ctx.font = "bold 14px sans-serif";
          const textWidth = ctx.measureText(badgeText).width;
          const badgeW = Math.min(subWidth - 16, Math.round(textWidth + 18));
          const badgeH = 26;

          ctx.fillStyle = "rgba(2, 6, 23, 0.78)";
          ctx.fillRect(x + 8, y + 8, badgeW, badgeH);
          ctx.strokeStyle = meta.isMotionPeak ? "rgba(251, 191, 36, 0.95)" : "rgba(56, 189, 248, 0.9)";
          ctx.lineWidth = 1.5;
          ctx.strokeRect(x + 8, y + 8, badgeW, badgeH);

          ctx.fillStyle = meta.isMotionPeak ? "#fbbf24" : "#38bdf8";
          ctx.fillText(badgeText, x + 17, y + 26);
        });

        resolve(canvas.toDataURL("image/jpeg", 0.88));
      };

      normalized.forEach((item, idx) => {
        const img = new Image();
        img.crossOrigin = "anonymous";
        img.onload = () => {
          loadedCount++;
          if (loadedCount === normalized.length) drawGrid();
        };
        img.onerror = () => {
          loadedCount++;
          if (loadedCount === normalized.length) drawGrid();
        };
        img.src = item.dataUrl;
        images[idx] = img;
      });
    } catch (e) {
      console.warn("[createSmartGridImageFromFrames] 拼接时序图失败:", e);
      resolve(normalized[0].dataUrl);
    }
  });
}

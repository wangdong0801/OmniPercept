import { RecordingConfig } from "../types";

export const DRAFT_RECORDING_CONFIG_KEY = "recording_config_draft";
export const DEFAULT_SCHEDULE_SPAN_DAYS = 30;

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const TIME_PATTERN = /^\d{2}:\d{2}$/;

/**
 * 格式化本地日期为 YYYY-MM-DD（避免 toISOString() 因 UTC 时差导致的日期偏移）
 */
export function formatLocalDate(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function addLocalDays(baseDate: Date, days: number): string {
  const next = new Date(baseDate.getFullYear(), baseDate.getMonth(), baseDate.getDate() + days);
  return formatLocalDate(next);
}

function parseLocalDate(dateStr: string): Date | null {
  if (!DATE_PATTERN.test(dateStr)) return null;
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) {
    return null;
  }
  return dt;
}

export function createDefaultRecordingConfig(now: Date = new Date()): RecordingConfig {
  return {
    videoEnabled: true,
    duration: 5,
    audioEnabled: false,
    audioBitrate: 128,
    imageCaptureEnabled: false,
    imageQuality: "HD",
    triggerInterval: 30,
    timeRange: {
      startDate: formatLocalDate(now),
      endDate: addLocalDays(now, DEFAULT_SCHEDULE_SPAN_DAYS),
      startTime: "00:00",
      endTime: "23:59",
    },
    storagePath: "",
    storageEnabled: false,
  };
}

/**
 * 规范化自动分析录制配置：
 * 1. 自动补齐缺失字段
 * 2. 若保存的日期范围已过期（endDate < 今天）或倒置（startDate > endDate），自动顺延至今天起的有效周期，
 *    避免旧缓存草稿导致开启自动分析后一直停留在「非生效时段」
 * 3. 若用户明确配置了未来的生效日期（startDate > 今天 且 endDate >= startDate），保留该预约计划
 * 4. 校验录制时长与触发间隔，防止 triggerInterval <= duration 导致录制被提前中断
 */
export function normalizeRecordingConfig(
  raw?: Partial<RecordingConfig> | null,
  now: Date = new Date(),
): { config: RecordingConfig; wasNormalized: boolean } {
  const defaults = createDefaultRecordingConfig(now);
  if (!raw || typeof raw !== "object") {
    return { config: defaults, wasNormalized: true };
  }

  let wasNormalized = false;
  const todayStr = formatLocalDate(now);

  let videoEnabled = typeof raw.videoEnabled === "boolean" ? raw.videoEnabled : defaults.videoEnabled;
  const audioEnabled = typeof raw.audioEnabled === "boolean" ? raw.audioEnabled : defaults.audioEnabled;
  const imageCaptureEnabled =
    typeof raw.imageCaptureEnabled === "boolean" ? raw.imageCaptureEnabled : defaults.imageCaptureEnabled;

  if (!videoEnabled && !audioEnabled && !imageCaptureEnabled) {
    videoEnabled = true;
    wasNormalized = true;
  }

  let duration = typeof raw.duration === "number" && Number.isFinite(raw.duration) ? raw.duration : defaults.duration;
  if ((videoEnabled || audioEnabled) && (duration < 1 || duration > 86400)) {
    duration = defaults.duration;
    wasNormalized = true;
  }

  let triggerInterval =
    typeof raw.triggerInterval === "number" && Number.isFinite(raw.triggerInterval)
      ? raw.triggerInterval
      : defaults.triggerInterval;
  if (triggerInterval < 5 || triggerInterval > 86400) {
    triggerInterval = defaults.triggerInterval;
    wasNormalized = true;
  }
  if ((videoEnabled || audioEnabled) && triggerInterval <= duration) {
    triggerInterval = Math.min(86400, Math.max(30, duration + 5));
    wasNormalized = true;
  }

  const rawRange = raw.timeRange;
  let startDate =
    rawRange?.startDate && DATE_PATTERN.test(rawRange.startDate) ? rawRange.startDate : defaults.timeRange.startDate;
  let endDate =
    rawRange?.endDate && DATE_PATTERN.test(rawRange.endDate) ? rawRange.endDate : defaults.timeRange.endDate;
  const startTime =
    rawRange?.startTime && TIME_PATTERN.test(rawRange.startTime) ? rawRange.startTime : defaults.timeRange.startTime;
  const endTime =
    rawRange?.endTime && TIME_PATTERN.test(rawRange.endTime) ? rawRange.endTime : defaults.timeRange.endTime;

  if (
    !rawRange ||
    startDate !== rawRange.startDate ||
    endDate !== rawRange.endDate ||
    startTime !== rawRange.startTime ||
    endTime !== rawRange.endTime
  ) {
    wasNormalized = true;
  }

  // 日期范围已完全过期或起止倒置时，自动更新为从今天起的有效范围
  if (endDate < todayStr || startDate > endDate) {
    const parsedStart = parseLocalDate(startDate);
    const parsedEnd = parseLocalDate(endDate);
    let spanDays = DEFAULT_SCHEDULE_SPAN_DAYS;
    if (parsedStart && parsedEnd) {
      const diffDays = Math.round((parsedEnd.getTime() - parsedStart.getTime()) / (24 * 60 * 60 * 1000));
      if (diffDays > 0) {
        spanDays = Math.max(diffDays, DEFAULT_SCHEDULE_SPAN_DAYS);
      }
    }
    startDate = todayStr;
    endDate = addLocalDays(now, spanDays);
    wasNormalized = true;
  }

  const audioBitrate: 128 | 256 | 320 =
    raw.audioBitrate === 128 || raw.audioBitrate === 256 || raw.audioBitrate === 320
      ? raw.audioBitrate
      : defaults.audioBitrate;
  const imageQuality: "SD" | "HD" | "Ultra-HD" =
    raw.imageQuality === "SD" || raw.imageQuality === "HD" || raw.imageQuality === "Ultra-HD"
      ? raw.imageQuality
      : defaults.imageQuality;

  return {
    config: {
      videoEnabled,
      duration,
      audioEnabled,
      audioBitrate,
      imageCaptureEnabled,
      imageQuality,
      triggerInterval,
      timeRange: {
        startDate,
        endDate,
        startTime,
        endTime,
      },
      storagePath: typeof raw.storagePath === "string" ? raw.storagePath : defaults.storagePath,
      storageEnabled: typeof raw.storageEnabled === "boolean" ? raw.storageEnabled : defaults.storageEnabled,
    },
    wasNormalized,
  };
}

export function loadRecordingConfigDraft(now: Date = new Date()): RecordingConfig {
  try {
    const draft = localStorage.getItem(DRAFT_RECORDING_CONFIG_KEY);
    if (!draft) {
      return createDefaultRecordingConfig(now);
    }
    const parsed = JSON.parse(draft) as Partial<RecordingConfig>;
    const { config, wasNormalized } = normalizeRecordingConfig(parsed, now);
    if (wasNormalized) {
      try {
        localStorage.setItem(DRAFT_RECORDING_CONFIG_KEY, JSON.stringify(config));
      } catch {}
    }
    return config;
  } catch {
    return createDefaultRecordingConfig(now);
  }
}

export function saveRecordingConfigDraft(config: RecordingConfig, now: Date = new Date()): RecordingConfig {
  const { config: normalized } = normalizeRecordingConfig(config, now);
  try {
    localStorage.setItem(DRAFT_RECORDING_CONFIG_KEY, JSON.stringify(normalized));
  } catch {}
  return normalized;
}

/**
 * 判断当前本地时间是否处于生效时段内（支持跨午夜时段，如 22:00 - 06:00）
 */
export function isWithinRecordingTimeRange(
  timeRange?: Partial<RecordingConfig["timeRange"]> | null,
  nowDate: Date = new Date(),
): boolean {
  if (!timeRange) return true;

  const currentDateStr = formatLocalDate(nowDate);
  if (timeRange.startDate && currentDateStr < timeRange.startDate) {
    return false;
  }
  if (timeRange.endDate && currentDateStr > timeRange.endDate) {
    return false;
  }

  const hours = String(nowDate.getHours()).padStart(2, "0");
  const minutes = String(nowDate.getMinutes()).padStart(2, "0");
  const currentTimeStr = `${hours}:${minutes}`;

  const { startTime, endTime } = timeRange;
  if (startTime && endTime) {
    if (startTime <= endTime) {
      if (currentTimeStr < startTime || currentTimeStr > endTime) {
        return false;
      }
    } else {
      // 跨午夜时段（如 22:00 - 06:00）
      if (currentTimeStr < startTime && currentTimeStr > endTime) {
        return false;
      }
    }
  } else {
    if (startTime && currentTimeStr < startTime) {
      return false;
    }
    if (endTime && currentTimeStr > endTime) {
      return false;
    }
  }

  return true;
}

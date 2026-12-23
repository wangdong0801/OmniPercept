import { AnalysisHistoryItem, ReviewStatus } from "../types";
import { isValidHistoryItem, MAX_ARCHIVE_LENGTH } from "./analysisHistory";
import { resolvePublicAssetUrl } from "../lib/assetUrl";
import {
  blobUrlToDataUrl,
  extractVideoFirstFrame,
  setCachedVideoFirstFrame,
} from "./videoThumbnail";

const DB_NAME = "ultronbot_archive_db";
const DB_VERSION = 1;
const STORE_NAME = "analysis_history";
const LEGACY_STORAGE_KEY = "ai_analysis_history";
const MIGRATION_FLAG_KEY = "ultronbot_archive_migrated_v1";
const DEZHOU_SEED_FLAG_KEY = "ultronbot_dezhou_6s_archive_seed_version";
const DEZHOU_SEED_VERSION = "2026-12-22-v8-84";

export const HISTORY_ARCHIVE_CHANGED_EVENT = "ultronbot-history-archive-changed";

let dbPromise: Promise<IDBDatabase> | null = null;
let migrationPromise: Promise<void> | null = null;

function isIndexedDBAvailable(): boolean {
  return typeof window !== "undefined" && typeof window.indexedDB !== "undefined";
}

function openArchiveDB(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const request = window.indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: "id" });
        store.createIndex("timestamp", "timestamp", { unique: false });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      dbPromise = null;
      reject(request.error || new Error("IndexedDB 打开失败"));
    };
  });
  return dbPromise;
}

function dispatchArchiveChanged() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(HISTORY_ARCHIVE_CHANGED_EVENT));
  }
}

/**
 * 清理不可被 IndexedDB 结构化克隆的 DOMRect 等字段，确保安全入库
 */
function sanitizeHistoryItem(item: AnalysisHistoryItem): AnalysisHistoryItem {
  return {
    ...item,
    captures: (item.captures || []).map((c) => ({
      id: c.id,
      image: c.image,
      rect: null,
    })),
    videos: (item.videos || []).map((v) => ({
      id: v.id,
      url: v.url,
      poster: v.poster,
      rect: null,
    })),
    audios: (item.audios || []).map((a) => ({
      id: a.id,
      url: a.url,
      rect: null,
    })),
    reviewStatus: item.reviewStatus || "pending",
    reviewNote: item.reviewNote ?? "",
  };
}

/**
 * 为首图生成轻量压缩缩略图（用于左侧列表快速渲染）
 */
export async function generateThumbnail(imageSrc: string, maxSide = 320): Promise<string | undefined> {
  if (!imageSrc || typeof document === "undefined") return undefined;
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      try {
        const { naturalWidth: w, naturalHeight: h } = img;
        if (!w || !h) {
          resolve(undefined);
          return;
        }
        const scale = Math.min(1, maxSide / Math.max(w, h));
        const targetW = Math.max(1, Math.round(w * scale));
        const targetH = Math.max(1, Math.round(h * scale));
        const canvas = document.createElement("canvas");
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve(undefined);
          return;
        }
        ctx.drawImage(img, 0, 0, targetW, targetH);
        resolve(canvas.toDataURL("image/jpeg", 0.72));
      } catch {
        resolve(undefined);
      }
    };
    img.onerror = () => resolve(undefined);
    img.src = imageSrc;
  });
}

function readLegacyLocalStorage(): AnalysisHistoryItem[] {
  try {
    const raw = localStorage.getItem(LEGACY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item) => isValidHistoryItem(item))
      .map((item) => sanitizeHistoryItem(item));
  } catch (err) {
    console.warn("[historyArchiveDb] 解析旧 localStorage 失败:", err);
    return [];
  }
}

/**
 * 自动同步德洲五金 6S 全量 84 张现场照片预分析归档数据到 IndexedDB（按版本号幂等执行，保留用户已有归档记录）
 */
async function ensureDezhouArchiveSeeded(): Promise<void> {
  if (!isIndexedDBAvailable()) return;
  try {
    if (localStorage.getItem(DEZHOU_SEED_FLAG_KEY) === DEZHOU_SEED_VERSION) return;
  } catch {
    return;
  }

  try {
    const seedUrl = resolvePublicAssetUrl("dezhou-6s-archive-seed.json");
    const res = await fetch(seedUrl);
    if (!res.ok) return;
    const rawList = await res.json();
    if (!Array.isArray(rawList) || rawList.length === 0) return;

    const validItems: AnalysisHistoryItem[] = rawList
      .map((item: AnalysisHistoryItem) =>
        sanitizeHistoryItem({
          ...item,
          thumbnail: item.thumbnail ? resolvePublicAssetUrl(item.thumbnail) : undefined,
          captures: (item.captures || []).map((c) => ({
            ...c,
            image: resolvePublicAssetUrl(c.image),
          })),
        })
      )
      .filter((item) => isValidHistoryItem(item));

    if (validItems.length === 0) return;

    const db = await openArchiveDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      const store = tx.objectStore(STORE_NAME);
      for (const item of validItems) {
        store.put(item);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });

    try {
      localStorage.setItem(DEZHOU_SEED_FLAG_KEY, DEZHOU_SEED_VERSION);
    } catch {
      // ignore
    }
    dispatchArchiveChanged();
  } catch (err) {
    console.warn("[historyArchiveDb] 加载德洲 6S 批量预分析归档数据失败:", err);
  }
}

/**
 * 首次初始化时自动迁移 localStorage["ai_analysis_history"] 到 IndexedDB
 */
export function ensureArchiveMigrated(): Promise<void> {
  if (migrationPromise) return migrationPromise;
  migrationPromise = (async () => {
    if (!isIndexedDBAvailable()) return;
    if (localStorage.getItem(MIGRATION_FLAG_KEY) !== "done") {
      const legacyItems = readLegacyLocalStorage();
      if (legacyItems.length > 0) {
        const db = await openArchiveDB();
        await new Promise<void>((resolve, reject) => {
          const tx = db.transaction(STORE_NAME, "readwrite");
          const store = tx.objectStore(STORE_NAME);
          for (const item of legacyItems) {
            const checkReq = store.get(item.id);
            checkReq.onsuccess = () => {
              if (!checkReq.result) {
                store.put(item);
              }
            };
          }
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
        });
      }
      try {
        localStorage.setItem(MIGRATION_FLAG_KEY, "done");
      } catch {
        // ignore quota error on flag
      }
    }
    await ensureDezhouArchiveSeeded();
  })().catch((err) => {
    console.error("[historyArchiveDb] 迁移旧历史记录失败:", err);
    migrationPromise = null;
  });
  return migrationPromise;
}

function normalizeItemAssetUrls(item: AnalysisHistoryItem): AnalysisHistoryItem {
  return {
    ...item,
    thumbnail: item.thumbnail ? resolvePublicAssetUrl(item.thumbnail) : item.thumbnail,
    captures: (item.captures || []).map((c) => ({
      ...c,
      image: resolvePublicAssetUrl(c.image),
    })),
    videos: (item.videos || []).map((v) => ({
      ...v,
      poster: v.poster ? resolvePublicAssetUrl(v.poster) : v.poster,
    })),
  };
}

/**
 * 读取全部归档记录（按时间倒序）
 */
export async function getAllHistoryArchive(): Promise<AnalysisHistoryItem[]> {
  if (!isIndexedDBAvailable()) {
    return readLegacyLocalStorage().map(normalizeItemAssetUrls).sort((a, b) => b.timestamp - a.timestamp);
  }
  await ensureArchiveMigrated();
  try {
    const db = await openArchiveDB();
    const records = await new Promise<AnalysisHistoryItem[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => resolve((req.result as AnalysisHistoryItem[]) || []);
      req.onerror = () => reject(req.error);
    });
    return records.map(normalizeItemAssetUrls).sort((a, b) => b.timestamp - a.timestamp);
  } catch (err) {
    console.error("[historyArchiveDb] 读取归档失败，回退 localStorage:", err);
    return readLegacyLocalStorage().map(normalizeItemAssetUrls).sort((a, b) => b.timestamp - a.timestamp);
  }
}

/**
 * 新增并持久化一条分析归档记录（自动生成缩略图、超限时裁剪最老记录）
 */
export async function saveHistoryArchiveItem(item: AnalysisHistoryItem): Promise<AnalysisHistoryItem[]> {
  if (!isValidHistoryItem(item)) {
    console.warn("[historyArchiveDb] 无效历史记录，跳过保存:", (item as Partial<AnalysisHistoryItem>)?.id);
    return getAllHistoryArchive();
  }

  const sanitized = sanitizeHistoryItem(item);

  // 为归档视频补全首帧封面，并将可持久化的本地 blob: 视频转为 data: URL（避免刷新页面后视频失效）
  if (sanitized.videos.length > 0) {
    sanitized.videos = await Promise.all(
      sanitized.videos.map(async (v) => {
        let poster = v.poster;
        if (!poster && v.url) {
          poster = (await extractVideoFirstFrame(v.url, 640)) || undefined;
        }
        let persistedUrl = v.url;
        if (persistedUrl && persistedUrl.startsWith("blob:")) {
          const dataUrl = await blobUrlToDataUrl(persistedUrl, 20 * 1024 * 1024);
          if (dataUrl) {
            persistedUrl = dataUrl;
          }
        }
        if (poster && persistedUrl) {
          setCachedVideoFirstFrame(persistedUrl, poster);
        }
        return {
          ...v,
          url: persistedUrl,
          poster,
        };
      })
    );
  }

  // 将可持久化的本地 blob: 音频转为 data: URL（避免刷新页面后历史音频失效无法播放）
  if (sanitized.audios.length > 0) {
    sanitized.audios = await Promise.all(
      sanitized.audios.map(async (a) => {
        let persistedUrl = a.url;
        if (persistedUrl && persistedUrl.startsWith("blob:")) {
          const dataUrl = await blobUrlToDataUrl(persistedUrl, 15 * 1024 * 1024);
          if (dataUrl) {
            persistedUrl = dataUrl;
          }
        }
        return {
          ...a,
          url: persistedUrl,
        };
      })
    );
  }

  if (!sanitized.thumbnail && sanitized.captures.length > 0 && sanitized.captures[0].image) {
    sanitized.thumbnail = await generateThumbnail(sanitized.captures[0].image);
  } else if (!sanitized.thumbnail && sanitized.videos.length > 0) {
    const firstVideoPoster =
      sanitized.videos[0].poster ||
      (sanitized.videos[0].url ? (await extractVideoFirstFrame(sanitized.videos[0].url, 640)) || undefined : undefined);
    if (firstVideoPoster) {
      sanitized.thumbnail = (await generateThumbnail(firstVideoPoster, 400)) || firstVideoPoster;
    }
  }

  if (!isIndexedDBAvailable()) {
    const existing = readLegacyLocalStorage().filter((r) => r.id !== sanitized.id);
    const next = [sanitized, ...existing].slice(0, 10);
    try {
      localStorage.setItem(LEGACY_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
    dispatchArchiveChanged();
    return next;
  }

  await ensureArchiveMigrated();
  const db = await openArchiveDB();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    const store = tx.objectStore(STORE_NAME);
    store.put(sanitized);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });

  // 超出软上限时清理最早记录
  const all = await getAllHistoryArchive();
  if (all.length > MAX_ARCHIVE_LENGTH) {
    const toRemove = all.slice(MAX_ARCHIVE_LENGTH).map((r) => r.id);
    await deleteHistoryArchiveItems(toRemove, false);
  }

  dispatchArchiveChanged();
  return all.slice(0, MAX_ARCHIVE_LENGTH);
}

/**
 * 更新单条记录的人工复核状态与备注
 */
export async function updateHistoryArchiveReview(
  id: string,
  patch: { reviewStatus: ReviewStatus; reviewNote: string }
): Promise<AnalysisHistoryItem | null> {
  const reviewedAt = Date.now();
  if (!isIndexedDBAvailable()) {
    const existing = readLegacyLocalStorage();
    let updated: AnalysisHistoryItem | null = null;
    const next = existing.map((item) => {
      if (item.id === id) {
        updated = {
          ...item,
          reviewStatus: patch.reviewStatus,
          reviewNote: patch.reviewNote,
          reviewedAt,
        };
        return updated;
      }
      return item;
    });
    try {
      localStorage.setItem(LEGACY_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
    dispatchArchiveChanged();
    return updated;
  }

  await ensureArchiveMigrated();
  const db = await openArchiveDB();
  const updated = await new Promise<AnalysisHistoryItem | null>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    const store = tx.objectStore(STORE_NAME);
    const getReq = store.get(id);
    getReq.onsuccess = () => {
      const current = getReq.result as AnalysisHistoryItem | undefined;
      if (!current) {
        resolve(null);
        return;
      }
      const nextItem: AnalysisHistoryItem = {
        ...current,
        reviewStatus: patch.reviewStatus,
        reviewNote: patch.reviewNote,
        reviewedAt,
      };
      store.put(nextItem);
      tx.oncomplete = () => resolve(nextItem);
    };
    getReq.onerror = () => reject(getReq.error);
    tx.onerror = () => reject(tx.error);
  });

  if (updated) {
    dispatchArchiveChanged();
  }
  return updated;
}

/**
 * 批量删除指定 ID 的归档记录
 */
export async function deleteHistoryArchiveItems(ids: string[], notify = true): Promise<void> {
  if (ids.length === 0) return;
  const idSet = new Set(ids);

  if (!isIndexedDBAvailable()) {
    const next = readLegacyLocalStorage().filter((r) => !idSet.has(r.id));
    try {
      localStorage.setItem(LEGACY_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
    if (notify) dispatchArchiveChanged();
    return;
  }

  await ensureArchiveMigrated();
  const db = await openArchiveDB();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    const store = tx.objectStore(STORE_NAME);
    for (const id of ids) {
      store.delete(id);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });

  if (notify) {
    dispatchArchiveChanged();
  }
}

/**
 * 清空全部历史归档
 */
export async function clearHistoryArchive(): Promise<void> {
  try {
    localStorage.removeItem(LEGACY_STORAGE_KEY);
  } catch {
    // ignore
  }
  if (isIndexedDBAvailable()) {
    await ensureArchiveMigrated();
    const db = await openArchiveDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }
  dispatchArchiveChanged();
}

/**
 * 估算归档记录占用的近似字节数，用于界面展示容量提示
 */
export function estimateArchiveBytes(items: AnalysisHistoryItem[]): number {
  let bytes = 0;
  for (const item of items) {
    try {
      bytes += JSON.stringify(item).length;
    } catch {
      // ignore
    }
  }
  return bytes;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

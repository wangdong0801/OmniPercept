import { AnalysisHistoryItem } from "../types";
import { AppLanguage } from "../lib/i18n";
import { resolvePublicAssetUrl } from "../lib/assetUrl";
import { resolveQwenRequestConfig } from "../lib/qwenConfig";

export interface RecordTranslation {
  headline?: string;
  summary?: string;
  issueRecord?: string;
  recommendations?: string[];
  matchedResources?: string[];
  thinkingLogs?: string[];
  nodeSummaries?: Record<string, string>;
  markdownResult?: string;
  fullTranslated?: boolean;
}

export type RecordEnTranslation = RecordTranslation;

const CACHE_STORAGE_KEYS: Record<AppLanguage, string> = {
  en: "ultronbot_history_en_cache_v1",
  zh: "ultronbot_history_zh_cache_v1",
};

export const EN_TRANSLATION_CACHE_UPDATED_EVENT = "ultronbot-en-translation-cache-updated";

function dispatchTranslationCacheUpdated() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(EN_TRANSLATION_CACHE_UPDATED_EVENT));
  }
}

let seedEnMapPromise: Promise<Record<string, RecordTranslation>> | null = null;
let cachedSeedEnMap: Record<string, RecordTranslation> = {};

// In-memory mirror of localStorage caches so switching languages never blocks on JSON.parse
const memLocalCache: Record<AppLanguage, Record<string, RecordTranslation> | null> = {
  en: null,
  zh: null,
};

// Stable merged snapshots per language (rebuilt ONLY when cache or seed changes)
const mergedSnapshot: Record<AppLanguage, Record<string, RecordTranslation> | null> = {
  en: null,
  zh: null,
};

const inflightCardKeys = new Set<string>();
const inflightFullKeys = new Map<string, Promise<RecordTranslation | null>>();

export function containsChinese(text?: string | null): boolean {
  return typeof text === "string" && /[\u4e00-\u9fff]/.test(text);
}

/**
 * Returns true when text has no Chinese characters and looks like English prose.
 */
export function isEnglishText(text?: string | null): boolean {
  if (typeof text !== "string") return false;
  const trimmed = text.trim();
  if (!trimmed || containsChinese(trimmed)) return false;
  const letters = (trimmed.match(/[A-Za-z]/g) || []).length;
  return letters >= 6 && /[A-Za-z]{3,}/.test(trimmed);
}

export function needsTranslationForLang(text: string | undefined | null, targetLang: AppLanguage): boolean {
  if (targetLang === "en") return containsChinese(text);
  return isEnglishText(text);
}

function ensureLocalCacheLoaded(targetLang: AppLanguage): Record<string, RecordTranslation> {
  if (memLocalCache[targetLang]) {
    return memLocalCache[targetLang]!;
  }
  try {
    const raw = localStorage.getItem(CACHE_STORAGE_KEYS[targetLang]);
    const parsed = raw ? JSON.parse(raw) : {};
    memLocalCache[targetLang] = parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    memLocalCache[targetLang] = {};
  }
  return memLocalCache[targetLang]!;
}

function invalidateSnapshot(targetLang: AppLanguage) {
  mergedSnapshot[targetLang] = null;
}

export function readLocalTranslationCache(targetLang: AppLanguage): Record<string, RecordTranslation> {
  return ensureLocalCacheLoaded(targetLang);
}

export function writeLocalTranslationCache(
  targetLang: AppLanguage,
  updates: Record<string, RecordTranslation>
): Record<string, RecordTranslation> {
  const current = ensureLocalCacheLoaded(targetLang);
  const merged: Record<string, RecordTranslation> = { ...current };
  for (const [id, entry] of Object.entries(updates)) {
    merged[id] = {
      ...(merged[id] || {}),
      ...entry,
      nodeSummaries: {
        ...(merged[id]?.nodeSummaries || {}),
        ...(entry.nodeSummaries || {}),
      },
      fullTranslated: Boolean(merged[id]?.fullTranslated || entry.fullTranslated),
    };
  }

  let finalMap = merged;
  const keys = Object.keys(merged);
  if (keys.length > 300) {
    const trimmed: Record<string, RecordTranslation> = {};
    keys.slice(-300).forEach((k) => {
      trimmed[k] = merged[k];
    });
    finalMap = trimmed;
  }

  memLocalCache[targetLang] = finalMap;
  invalidateSnapshot(targetLang);

  try {
    localStorage.setItem(CACHE_STORAGE_KEYS[targetLang], JSON.stringify(finalMap));
  } catch {
    // ignore storage quota issues
  }
  dispatchTranslationCacheUpdated();
  return finalMap;
}

export async function loadSeedEnTranslations(): Promise<Record<string, RecordTranslation>> {
  if (Object.keys(cachedSeedEnMap).length > 0) return cachedSeedEnMap;
  if (!seedEnMapPromise) {
    seedEnMapPromise = (async () => {
      try {
        const res = await fetch(resolvePublicAssetUrl("dezhou-6s-archive-en.json"));
        if (!res.ok) return {};
        const data = await res.json();
        if (!data || typeof data !== "object") return {};
        const normalized: Record<string, RecordTranslation> = {};
        for (const [id, entry] of Object.entries<any>(data)) {
          if (entry && typeof entry === "object") {
            normalized[id] = {
              headline: entry.headline,
              summary: entry.summary,
              issueRecord: entry.issueRecord,
              recommendations: Array.isArray(entry.recommendations) ? entry.recommendations : undefined,
              matchedResources: Array.isArray(entry.matchedResources) ? entry.matchedResources : undefined,
              thinkingLogs: Array.isArray(entry.thinkingLogs) ? entry.thinkingLogs : undefined,
              nodeSummaries: entry.nodeSummaries && typeof entry.nodeSummaries === "object" ? entry.nodeSummaries : undefined,
              markdownResult: entry.markdownResult,
              fullTranslated: true,
            };
          }
        }
        cachedSeedEnMap = normalized;
        invalidateSnapshot("en");
        dispatchTranslationCacheUpdated();
        return normalized;
      } catch {
        return {};
      }
    })();
  }
  return seedEnMapPromise;
}

/**
 * Quietly preload the 84 static seed English translations & warm memory caches
 * during browser idle time right after app startup so clicking EN is instant.
 */
export function preloadTranslationCaches(): void {
  if (typeof window === "undefined") return;
  const run = () => {
    ensureLocalCacheLoaded("en");
    ensureLocalCacheLoaded("zh");
    loadSeedEnTranslations().catch(() => {});
  };
  const ric = (window as any).requestIdleCallback;
  if (typeof ric === "function") {
    ric(run, { timeout: 1500 });
  } else {
    window.setTimeout(run, 350);
  }
}

export function getMergedTranslationsSync(targetLang: AppLanguage): Record<string, RecordTranslation> {
  if (mergedSnapshot[targetLang]) {
    return mergedSnapshot[targetLang]!;
  }
  const local = ensureLocalCacheLoaded(targetLang);
  const snap =
    targetLang === "en"
      ? {
          ...cachedSeedEnMap,
          ...local,
        }
      : { ...local };
  mergedSnapshot[targetLang] = snap;
  return snap;
}

export async function getAllTranslations(targetLang: AppLanguage): Promise<Record<string, RecordTranslation>> {
  if (targetLang === "en") {
    await loadSeedEnTranslations();
  }
  return getMergedTranslationsSync(targetLang);
}

export const getMergedEnTranslationsSync = () => getMergedTranslationsSync("en");
export const getAllEnTranslations = () => getAllTranslations("en");

export function getCardSummarySource(item: AnalysisHistoryItem): string {
  return (
    item.result?.sixSData?.issueRecord ||
    item.result?.headline ||
    item.result?.summary ||
    ""
  );
}

export function needsCardSummaryTranslationForLang(
  item: AnalysisHistoryItem,
  map: Record<string, RecordTranslation>,
  targetLang: AppLanguage
): boolean {
  const src = getCardSummarySource(item);
  if (!needsTranslationForLang(src, targetLang)) return false;
  const cached = map[item.id];
  if (!cached) return true;
  const translated = cached.issueRecord || cached.headline || cached.summary || "";
  return !translated || needsTranslationForLang(translated, targetLang);
}

export function needsFullRecordTranslationForLang(
  item: AnalysisHistoryItem,
  map: Record<string, RecordTranslation>,
  targetLang: AppLanguage
): boolean {
  const cached = map[item.id];
  if (cached?.fullTranslated) return false;
  return (
    needsTranslationForLang(item.result?.headline, targetLang) ||
    needsTranslationForLang(item.result?.summary, targetLang) ||
    needsTranslationForLang(item.result?.sixSData?.issueRecord, targetLang) ||
    (item.result?.recommendations || []).some((r) => needsTranslationForLang(r, targetLang)) ||
    (item.thinkingLogs || []).some((t) => needsTranslationForLang(t, targetLang)) ||
    (item.trace?.nodes || []).some((n) => needsTranslationForLang(n.summary, targetLang)) ||
    needsTranslationForLang(item.markdownResult, targetLang)
  );
}

export const needsFullRecordTranslation = (
  item: AnalysisHistoryItem,
  map: Record<string, RecordTranslation>
) => needsFullRecordTranslationForLang(item, map, "en");

export function applyRecordTranslation(
  item: AnalysisHistoryItem,
  overlay?: RecordTranslation
): AnalysisHistoryItem {
  if (!overlay) return item;
  const nextResult = item.result
    ? {
        ...item.result,
        headline: overlay.headline || item.result.headline,
        summary: overlay.summary || item.result.summary,
        recommendations:
          overlay.recommendations && overlay.recommendations.length > 0
            ? overlay.recommendations
            : item.result.recommendations,
        matchedResources:
          overlay.matchedResources && overlay.matchedResources.length > 0
            ? overlay.matchedResources
            : item.result.matchedResources,
        sixSData: item.result.sixSData
          ? {
              ...item.result.sixSData,
              issueRecord: overlay.issueRecord || item.result.sixSData.issueRecord,
            }
          : undefined,
      }
    : item.result;

  const nextTrace =
    item.trace && overlay.nodeSummaries && Object.keys(overlay.nodeSummaries).length > 0
      ? {
          ...item.trace,
          nodes: item.trace.nodes.map((node) => ({
            ...node,
            summary: overlay.nodeSummaries?.[node.id] || node.summary,
          })),
        }
      : item.trace;

  return {
    ...item,
    result: nextResult,
    trace: nextTrace,
    thinkingLogs:
      overlay.thinkingLogs && overlay.thinkingLogs.length > 0
        ? overlay.thinkingLogs
        : item.thinkingLogs,
    markdownResult: overlay.markdownResult || item.markdownResult,
  };
}

export const applyRecordEnTranslation = applyRecordTranslation;

async function callTranslationLlm(systemPrompt: string, userJson: unknown): Promise<any> {
  const customQwenKey = localStorage.getItem("qwen_api_key");
  const qwenConfig = resolveQwenRequestConfig(customQwenKey);
  const storedProvider = localStorage.getItem("ai_provider");
  const selectedModel = localStorage.getItem("selected_qwen_model") || "qwen3.8-flash";
  const isOllama = storedProvider === "ollama" && !qwenConfig.apiKey;

  let endpoint = qwenConfig.endpoint;
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };

  if (isOllama) {
    const storedOllamaBase = localStorage.getItem("ai_base_url") || "http://127.0.0.1:11434/v1";
    endpoint = storedOllamaBase.endsWith("/chat/completions")
      ? storedOllamaBase
      : `${storedOllamaBase}/chat/completions`;
    headers["Authorization"] = "Bearer ollama";
  } else {
    if (!qwenConfig.apiKey) {
      throw new Error("No Qwen API key configured for translation");
    }
    headers["Authorization"] = `Bearer ${qwenConfig.apiKey}`;
    if (qwenConfig.workspaceId) {
      headers["X-DashScope-WorkSpace"] = qwenConfig.workspaceId;
    }
  }

  const candidateModels = isOllama
    ? [selectedModel]
    : Array.from(new Set(["qwen3.8-flash", selectedModel, "qwen4-max"]));

  let lastError: Error | null = null;
  for (const candidateModel of candidateModels) {
    // Explicitly disable chain-of-thought thinking (enable_thinking: false) for ~3x-10x faster translation
    const attemptBodies: any[] = isOllama
      ? [
          {
            model: candidateModel,
            temperature: 0.1,
            messages: [
              { role: "system", content: systemPrompt },
              { role: "user", content: JSON.stringify(userJson) },
            ],
          },
        ]
      : [
          {
            model: candidateModel,
            temperature: 0.1,
            enable_thinking: false,
            response_format: { type: "json_object" },
            messages: [
              { role: "system", content: systemPrompt },
              { role: "user", content: JSON.stringify(userJson) },
            ],
          },
          {
            model: candidateModel,
            temperature: 0.1,
            enable_thinking: false,
            messages: [
              { role: "system", content: systemPrompt },
              { role: "user", content: JSON.stringify(userJson) },
            ],
          },
          {
            model: candidateModel,
            temperature: 0.1,
            messages: [
              { role: "system", content: systemPrompt },
              { role: "user", content: JSON.stringify(userJson) },
            ],
          },
        ];

    for (const body of attemptBodies) {
      try {
        const res = await fetch(endpoint, {
          method: "POST",
          headers,
          body: JSON.stringify(body),
        });
        if (!res.ok) {
          lastError = new Error(`Translation API (${candidateModel}) HTTP ${res.status}`);
          continue;
        }
        const data = await res.json();
        const content: string = data?.choices?.[0]?.message?.content || "";
        const cleaned = content
          .replace(/<think>[\s\S]*?<\/think>/gi, "")
          .replace(/^```json\s*/i, "")
          .replace(/^```\s*/i, "")
          .replace(/```\s*$/i, "")
          .trim();
        const start = cleaned.indexOf("{");
        const end = cleaned.lastIndexOf("}");
        if (start === -1 || end === -1 || end < start) {
          lastError = new Error("Translation response did not contain JSON");
          continue;
        }
        return JSON.parse(cleaned.slice(start, end + 1));
      } catch (err: any) {
        lastError = err instanceof Error ? err : new Error(String(err));
      }
    }
  }

  throw lastError || new Error("Translation API failed");
}

/**
 * Fast concurrent batched translation for archive grid card summaries (supports both zh -> en and en -> zh).
 * Prioritizes the first visible cards (small first chunk of 6) and runs remaining chunks with concurrency 3.
 */
export async function translateCardsBatch(
  items: AnalysisHistoryItem[],
  targetLang: AppLanguage,
  onBatchDone?: (mergedMap: Record<string, RecordTranslation>) => void
): Promise<void> {
  const existing = await getAllTranslations(targetLang);
  const targets = items.filter((item) => {
    const key = `${targetLang}:${item.id}`;
    return !inflightCardKeys.has(key) && needsCardSummaryTranslationForLang(item, existing, targetLang);
  });
  if (targets.length === 0) return;

  targets.forEach((t) => inflightCardKeys.add(`${targetLang}:${t.id}`));

  const systemPrompt =
    targetLang === "en"
      ? 'You are an industrial inspection translator. Translate each Chinese `text` into concise, professional English. Return ONLY a JSON object `{ "items": [{ "id": "...", "text": "..." }] }` keeping all IDs exact. Do not leave any Chinese characters.'
      : '你是一名专业的工业 6S 与视觉巡检翻译专家。请将每条英文 `text` 翻译为简洁、地道、专业的简体中文工业现场巡检表述。仅返回 JSON 对象 `{ "items": [{ "id": "...", "text": "..." }] }`，保持所有 id 原样不变。';

  // First chunk is smaller (6) so the top visible cards flip almost immediately, then chunks of 10
  const chunks: AnalysisHistoryItem[][] = [];
  if (targets.length > 0) {
    chunks.push(targets.slice(0, 6));
    for (let i = 6; i < targets.length; i += 10) {
      chunks.push(targets.slice(i, i + 10));
    }
  }

  const processChunk = async (chunk: AnalysisHistoryItem[]) => {
    const payload = chunk.map((item) => ({
      id: item.id,
      text: getCardSummarySource(item),
    }));
    try {
      const parsed = await callTranslationLlm(systemPrompt, { items: payload });
      const translatedList: Array<{ id: string; text: string }> = Array.isArray(parsed?.items)
        ? parsed.items
        : [];
      if (translatedList.length > 0) {
        const updates: Record<string, RecordTranslation> = {};
        const itemMap = new Map(chunk.map((c) => [c.id, c]));
        for (const t of translatedList) {
          const orig = itemMap.get(t.id);
          if (!orig || !t.text) continue;
          if (orig.result?.sixSData?.issueRecord) {
            updates[t.id] = { issueRecord: t.text };
          } else if (orig.result?.headline) {
            updates[t.id] = { headline: t.text };
          } else {
            updates[t.id] = { summary: t.text };
          }
        }
        if (Object.keys(updates).length > 0) {
          writeLocalTranslationCache(targetLang, updates);
          onBatchDone?.(getMergedTranslationsSync(targetLang));
        }
      }
    } catch (err) {
      console.warn(`[historyTranslation] Card batch translation (${targetLang}) failed:`, err);
    }
  };

  try {
    const queue = [...chunks];
    const concurrency = Math.min(3, queue.length);
    await Promise.all(
      Array.from({ length: concurrency }, async () => {
        while (queue.length > 0) {
          const next = queue.shift();
          if (!next) break;
          await processChunk(next);
        }
      })
    );
  } finally {
    targets.forEach((t) => inflightCardKeys.delete(`${targetLang}:${t.id}`));
  }
}

export const translateCardsBatchToEn = (
  items: AnalysisHistoryItem[],
  onBatchDone?: (mergedMap: Record<string, RecordTranslation>) => void
) => translateCardsBatch(items, "en", onBatchDone);

/**
 * Full on-demand translation for a single record (supports both zh -> en and en -> zh).
 */
export async function translateFullRecord(
  item: AnalysisHistoryItem,
  targetLang: AppLanguage
): Promise<RecordTranslation | null> {
  const existing = await getAllTranslations(targetLang);
  if (!needsFullRecordTranslationForLang(item, existing, targetLang)) {
    return existing[item.id] || null;
  }

  const inflightKey = `${targetLang}:${item.id}`;
  const inflight = inflightFullKeys.get(inflightKey);
  if (inflight) return inflight;

  const systemPrompt =
    targetLang === "en"
      ? "You are a professional industrial inspection translator. Translate all Chinese text values in the provided JSON object into concise, accurate, natural English. Return ONLY a JSON object with the exact same keys (`headline`, `summary`, `issueRecord`, `recommendations`, `matchedResources`, `thinking`, `nodeSummaries`, `markdownResult`). Keep empty strings/arrays empty. Preserve nodeSummaries keys exactly. Do not leave any Chinese characters."
      : "你是一名专业的工业 6S 与视觉巡检翻译专家。请将给定 JSON 对象中的所有英文文本字段翻译为简洁、准确、自然的简体中文工业现场巡检表述。仅返回包含完全相同键名（`headline`, `summary`, `issueRecord`, `recommendations`, `matchedResources`, `thinking`, `nodeSummaries`, `markdownResult`）的 JSON 对象。空字符串/空数组保持为空，严格保留 `nodeSummaries` 的所有键名不变。";

  const task = (async () => {
    try {
      const payload = {
        headline: item.result?.headline || "",
        summary: item.result?.summary || "",
        issueRecord: item.result?.sixSData?.issueRecord || "",
        recommendations: item.result?.recommendations || [],
        matchedResources: item.result?.matchedResources || [],
        thinking: (item.thinkingLogs || []).join("\n"),
        nodeSummaries: Object.fromEntries(
          (item.trace?.nodes || []).map((n) => [n.id, n.summary || ""])
        ),
        markdownResult: item.markdownResult || "",
      };

      const parsed = await callTranslationLlm(systemPrompt, payload);

      const entry: RecordTranslation = {
        headline: typeof parsed?.headline === "string" && parsed.headline ? parsed.headline : undefined,
        summary: typeof parsed?.summary === "string" && parsed.summary ? parsed.summary : undefined,
        issueRecord: typeof parsed?.issueRecord === "string" && parsed.issueRecord ? parsed.issueRecord : undefined,
        recommendations: Array.isArray(parsed?.recommendations) && parsed.recommendations.length > 0 ? parsed.recommendations : undefined,
        matchedResources: Array.isArray(parsed?.matchedResources) && parsed.matchedResources.length > 0 ? parsed.matchedResources : undefined,
        thinkingLogs: typeof parsed?.thinking === "string" && parsed.thinking.trim() ? [parsed.thinking.trim()] : undefined,
        nodeSummaries: parsed?.nodeSummaries && typeof parsed.nodeSummaries === "object" ? parsed.nodeSummaries : undefined,
        markdownResult: typeof parsed?.markdownResult === "string" && parsed.markdownResult ? parsed.markdownResult : undefined,
        fullTranslated: true,
      };

      writeLocalTranslationCache(targetLang, { [item.id]: entry });
      return entry;
    } catch (err) {
      console.warn(`[historyTranslation] Full record translation (${targetLang}) failed:`, err);
      return null;
    } finally {
      inflightFullKeys.delete(inflightKey);
    }
  })();

  inflightFullKeys.set(inflightKey, task);
  return task;
}

export const translateFullRecordToEn = (item: AnalysisHistoryItem) => translateFullRecord(item, "en");

/**
 * Silently pre-translates a newly saved record into the opposite language in the background,
 * so when the user later switches languages, it renders instantaneously (0ms).
 */
export function pretranslateRecordOppositeLang(
  item: AnalysisHistoryItem,
  currentLang: AppLanguage
): void {
  const opposite: AppLanguage = currentLang === "zh" ? "en" : "zh";
  window.setTimeout(() => {
    translateFullRecord(item, opposite).catch(() => {});
  }, 200);
}

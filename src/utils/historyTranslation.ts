import { AnalysisHistoryItem } from "../types";
import { resolvePublicAssetUrl } from "../lib/assetUrl";
import { resolveQwenRequestConfig } from "../lib/qwenConfig";

export interface RecordEnTranslation {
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

const CACHE_STORAGE_KEY = "ultronbot_history_en_cache_v1";

let seedEnMapPromise: Promise<Record<string, RecordEnTranslation>> | null = null;
let cachedSeedEnMap: Record<string, RecordEnTranslation> = {};
const inflightCardIds = new Set<string>();
const inflightFullIds = new Map<string, Promise<RecordEnTranslation | null>>();

export function containsChinese(text?: string | null): boolean {
  return typeof text === "string" && /[\u4e00-\u9fff]/.test(text);
}

export function readLocalEnCache(): Record<string, RecordEnTranslation> {
  try {
    const raw = localStorage.getItem(CACHE_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

export function writeLocalEnCache(updates: Record<string, RecordEnTranslation>): Record<string, RecordEnTranslation> {
  const current = readLocalEnCache();
  const merged: Record<string, RecordEnTranslation> = { ...current };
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
  try {
    // Keep cache bounded to latest 300 entries to stay well within localStorage quota
    const keys = Object.keys(merged);
    if (keys.length > 300) {
      const trimmed: Record<string, RecordEnTranslation> = {};
      keys.slice(-300).forEach((k) => {
        trimmed[k] = merged[k];
      });
      localStorage.setItem(CACHE_STORAGE_KEY, JSON.stringify(trimmed));
      return trimmed;
    }
    localStorage.setItem(CACHE_STORAGE_KEY, JSON.stringify(merged));
  } catch {
    // ignore storage quota issues
  }
  return merged;
}

export async function loadSeedEnTranslations(): Promise<Record<string, RecordEnTranslation>> {
  if (Object.keys(cachedSeedEnMap).length > 0) return cachedSeedEnMap;
  if (!seedEnMapPromise) {
    seedEnMapPromise = (async () => {
      try {
        const res = await fetch(resolvePublicAssetUrl("dezhou-6s-archive-en.json"), {
          cache: "no-cache",
        });
        if (!res.ok) return {};
        const data = await res.json();
        if (!data || typeof data !== "object") return {};
        const normalized: Record<string, RecordEnTranslation> = {};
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
        return normalized;
      } catch {
        return {};
      }
    })();
  }
  return seedEnMapPromise;
}

export function getMergedEnTranslationsSync(): Record<string, RecordEnTranslation> {
  return {
    ...cachedSeedEnMap,
    ...readLocalEnCache(),
  };
}

export async function getAllEnTranslations(): Promise<Record<string, RecordEnTranslation>> {
  const seed = await loadSeedEnTranslations();
  return {
    ...seed,
    ...readLocalEnCache(),
  };
}

export function getCardSummarySource(item: AnalysisHistoryItem): string {
  return (
    item.result?.sixSData?.issueRecord ||
    item.result?.headline ||
    item.result?.summary ||
    ""
  );
}

export function needsCardSummaryTranslation(
  item: AnalysisHistoryItem,
  map: Record<string, RecordEnTranslation>
): boolean {
  const src = getCardSummarySource(item);
  if (!containsChinese(src)) return false;
  const cached = map[item.id];
  if (!cached) return true;
  const translated = cached.issueRecord || cached.headline || cached.summary || "";
  return !translated || containsChinese(translated);
}

export function needsFullRecordTranslation(
  item: AnalysisHistoryItem,
  map: Record<string, RecordEnTranslation>
): boolean {
  const cached = map[item.id];
  if (cached?.fullTranslated) return false;
  const hasAnyChinese =
    containsChinese(item.result?.headline) ||
    containsChinese(item.result?.summary) ||
    containsChinese(item.result?.sixSData?.issueRecord) ||
    (item.result?.recommendations || []).some((r) => containsChinese(r)) ||
    (item.thinkingLogs || []).some((t) => containsChinese(t)) ||
    (item.trace?.nodes || []).some((n) => containsChinese(n.summary)) ||
    containsChinese(item.markdownResult);
  return hasAnyChinese;
}

export function applyRecordEnTranslation(
  item: AnalysisHistoryItem,
  overlay?: RecordEnTranslation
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

async function callTranslationLlm(systemPrompt: string, userJson: unknown): Promise<any> {
  const customQwenKey = localStorage.getItem("qwen_api_key");
  const qwenConfig = resolveQwenRequestConfig(customQwenKey);
  const storedProvider = localStorage.getItem("ai_provider");
  const selectedModel = localStorage.getItem("selected_qwen_model") || "qwen3.8-flash";
  const isOllama = storedProvider === "ollama" && !qwenConfig.apiKey;

  let endpoint = qwenConfig.endpoint;
  let model = "qwen3.8-flash";
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };

  if (isOllama) {
    const storedOllamaBase = localStorage.getItem("ai_base_url") || "http://127.0.0.1:11434/v1";
    endpoint = storedOllamaBase.endsWith("/chat/completions")
      ? storedOllamaBase
      : `${storedOllamaBase}/chat/completions`;
    model = selectedModel;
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

  const body: any = {
    model,
    temperature: 0.1,
    messages: [
      { role: "system", content: systemPrompt },
      { role: "user", content: JSON.stringify(userJson) },
    ],
  };

  if (!isOllama) {
    body.response_format = { type: "json_object" };
  }

  const res = await fetch(endpoint, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    throw new Error(`Translation API HTTP ${res.status}`);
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
    throw new Error("Translation response did not contain JSON");
  }
  return JSON.parse(cleaned.slice(start, end + 1));
}

/**
 * Fast batched translation for archive grid card summaries (12 records per request).
 */
export async function translateCardsBatchToEn(
  items: AnalysisHistoryItem[],
  onBatchDone?: (mergedMap: Record<string, RecordEnTranslation>) => void
): Promise<void> {
  const existing = await getAllEnTranslations();
  const targets = items.filter(
    (item) => !inflightCardIds.has(item.id) && needsCardSummaryTranslation(item, existing)
  );
  if (targets.length === 0) return;

  targets.forEach((t) => inflightCardIds.add(t.id));

  const BATCH_SIZE = 12;
  try {
    for (let i = 0; i < targets.length; i += BATCH_SIZE) {
      const chunk = targets.slice(i, i + BATCH_SIZE);
      const payload = chunk.map((item) => ({
        id: item.id,
        text: getCardSummarySource(item),
      }));

      try {
        const parsed = await callTranslationLlm(
          "You are an industrial inspection translator. Translate each Chinese `text` into concise, professional English. Return ONLY a JSON object `{ \"items\": [{ \"id\": \"...\", \"text\": \"...\" }] }` keeping all IDs exact. Do not leave any Chinese characters.",
          { items: payload }
        );
        const translatedList: Array<{ id: string; text: string }> = Array.isArray(parsed?.items)
          ? parsed.items
          : [];
        if (translatedList.length > 0) {
          const updates: Record<string, RecordEnTranslation> = {};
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
            writeLocalEnCache(updates);
            onBatchDone?.(getMergedEnTranslationsSync());
          }
        }
      } catch (err) {
        console.warn("[historyTranslation] Card batch translation failed:", err);
      }
    }
  } finally {
    targets.forEach((t) => inflightCardIds.delete(t.id));
  }
}

/**
 * Full on-demand translation for a single record (Detail Modal or Workspace restore).
 */
export async function translateFullRecordToEn(
  item: AnalysisHistoryItem
): Promise<RecordEnTranslation | null> {
  const existing = await getAllEnTranslations();
  if (!needsFullRecordTranslation(item, existing)) {
    return existing[item.id] || null;
  }

  const inflight = inflightFullIds.get(item.id);
  if (inflight) return inflight;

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

      const parsed = await callTranslationLlm(
        "You are a professional industrial inspection translator. Translate all Chinese text values in the provided JSON object into concise, accurate, natural English. Return ONLY a JSON object with the exact same keys (`headline`, `summary`, `issueRecord`, `recommendations`, `matchedResources`, `thinking`, `nodeSummaries`, `markdownResult`). Keep empty strings/arrays empty. Preserve nodeSummaries keys exactly. Do not leave any Chinese characters.",
        payload
      );

      const entry: RecordEnTranslation = {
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

      writeLocalEnCache({ [item.id]: entry });
      return entry;
    } catch (err) {
      console.warn("[historyTranslation] Full record translation failed:", err);
      return null;
    } finally {
      inflightFullIds.delete(item.id);
    }
  })();

  inflightFullIds.set(item.id, task);
  return task;
}

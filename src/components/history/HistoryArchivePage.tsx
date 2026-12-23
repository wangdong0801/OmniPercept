import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Archive,
  Search,
  Download,
  Trash2,
  RotateCcw,
  CheckSquare,
  Square,
  Clock,
  Brain,
  Image as ImageIcon,
  Film,
  Music,
  Play,
  CheckCircle2,
  AlertTriangle,
  ShieldAlert,
  ShieldCheck,
  X,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ZoomIn,
  ZoomOut,
  FileSpreadsheet,
  Save,
  SlidersHorizontal,
  Loader2,
  ClipboardCheck,
  RefreshCw,
  Bot,
  Cpu,
  Database,
  Mic,
} from "lucide-react";
import { AnalysisHistoryItem, ReviewStatus } from "../../types";
import {
  HISTORY_ARCHIVE_CHANGED_EVENT,
  deleteHistoryArchiveItems,
  estimateArchiveBytes,
  formatBytes,
  getAllHistoryArchive,
  updateHistoryArchiveReview,
} from "../../utils/historyArchiveDb";
import { REVIEW_STATUS_LABELS, exportHistoryToXlsx } from "../../utils/exportHistoryExcel";
import { AnalysisResultDetailView } from "./AnalysisResultDetailView";
import {
  useI18n,
  localizeTemplateName,
  localizeResourceLabel,
  localizeNodeName,
  localizeNodeStatusLabel,
  localizeNodeRole,
  localizeRuleTag,
  localizeNodeSummary,
  getRiskLevelTier,
  AppLanguage,
} from "../../lib/i18n";
import { localizeSixSClauseText } from "../../lib/sixSStandards";
import {
  EN_TRANSLATION_CACHE_UPDATED_EVENT,
  RecordTranslation,
  applyRecordTranslation,
  getAllTranslations,
  getMergedTranslationsSync,
  needsCardSummaryTranslationForLang,
  needsFullRecordTranslationForLang,
  translateCardsBatch,
  translateFullRecord,
} from "../../utils/historyTranslation";
import { resolvePublicAssetUrl } from "../../lib/assetUrl";
import { VideoThumbnail } from "../common/VideoThumbnail";

interface HistoryArchivePageProps {
  isPadMode?: boolean;
  onRestoreToWorkspace: (item: AnalysisHistoryItem) => void;
}

type OutcomeFilter = "all" | "fail" | "pass" | "high" | "medium" | "low";
type TimeRangeFilter = "all" | "today" | "7d" | "30d";

// 与工作台 AgentAnalysisPanel 完全一致的资源类型配色
const RESOURCE_COLOR_MAP: Record<string, string> = {
  agent: "text-violet-300 bg-violet-950/30 border-violet-900/40",
  videoLibrary: "text-blue-300 bg-blue-950/30 border-blue-900/40",
  imageLibrary: "text-emerald-300 bg-emerald-950/30 border-emerald-900/40",
  audioLibrary: "text-cyan-300 bg-cyan-950/30 border-cyan-900/40",
  tool: "text-amber-300 bg-amber-950/30 border-amber-900/40",
};

function cleanThinkingText(text: string): string {
  if (!text) return "";
  return text
    .replace(/<\/?think>/gi, "")
    .replace(/```[a-zA-Z]*/g, "")
    .replace(/```/g, "")
    .replace(/【深度思考】/g, "")
    .trim();
}

const REVIEW_STATUS_STYLES: Record<
  ReviewStatus,
  { label: string; labelEn: string; dot: string; text: string; badge: string; activeBtn: string }
> = {
  pending: {
    label: "待复核",
    labelEn: "Pending",
    dot: "bg-amber-400",
    text: "text-amber-300",
    badge: "bg-amber-950/70 text-amber-300 border-amber-800/60",
    activeBtn: "bg-amber-500/20 text-amber-300 border-amber-400/60 shadow-xs",
  },
  confirmed: {
    label: "已确认",
    labelEn: "Confirmed",
    dot: "bg-blue-400",
    text: "text-blue-300",
    badge: "bg-blue-950/70 text-blue-300 border-blue-800/60",
    activeBtn: "bg-blue-500/20 text-blue-300 border-blue-400/60 shadow-xs",
  },
  false_positive: {
    label: "误报",
    labelEn: "False Positive",
    dot: "bg-slate-400",
    text: "text-slate-300",
    badge: "bg-slate-800/80 text-slate-300 border-slate-700",
    activeBtn: "bg-slate-700/70 text-slate-100 border-slate-500 shadow-xs",
  },
  resolved: {
    label: "已整改",
    labelEn: "Resolved",
    dot: "bg-emerald-400",
    text: "text-emerald-300",
    badge: "bg-emerald-950/70 text-emerald-300 border-emerald-800/60",
    activeBtn: "bg-emerald-500/20 text-emerald-300 border-emerald-400/60 shadow-xs",
  },
};

function isSameDay(ts: number, refDate: Date): boolean {
  const d = new Date(ts);
  return (
    d.getFullYear() === refDate.getFullYear() &&
    d.getMonth() === refDate.getMonth() &&
    d.getDate() === refDate.getDate()
  );
}

function formatCardTime(ts: number, lang: AppLanguage = "zh"): string {
  const d = new Date(ts);
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  const hm = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  if (isSameDay(ts, now)) return lang === "en" ? `Today ${hm}` : `今天 ${hm}`;
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (isSameDay(ts, yesterday)) return lang === "en" ? `Yesterday ${hm}` : `昨天 ${hm}`;
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${hm}`;
}

function formatFullTime(ts: number): string {
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function formatDuration(ms?: number): string {
  if (!ms || ms <= 0) return "";
  if (ms < 1000) return `${ms}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

function getRecordOutcome(item: AnalysisHistoryItem, lang: AppLanguage = "zh"): {
  isAlert: boolean;
  isPass: boolean;
  label: string;
  subLabel?: string;
  tone: "danger" | "warning" | "success" | "neutral";
} {
  const s6 = item.result?.sixSData;
  if (s6) {
    const threshold = item.sixSThreshold ?? s6.threshold ?? 60;
    const isFail = s6.disorderScore >= threshold;
    return {
      isAlert: isFail,
      isPass: !isFail,
      label: isFail ? (lang === "en" ? "Fail" : "不合格") : (lang === "en" ? "Pass" : "合格"),
      subLabel: `${s6.disorderScore}%`,
      tone: isFail ? "danger" : "success",
    };
  }
  const risk = item.result?.riskLevel;
  if (risk) {
    const tier = getRiskLevelTier(risk);
    if (tier === "high") {
      return { isAlert: true, isPass: false, label: lang === "en" ? "High Risk" : "高风险", tone: "danger" };
    }
    if (tier === "medium") {
      return { isAlert: false, isPass: false, label: lang === "en" ? "Med Risk" : "中风险", tone: "warning" };
    }
    return { isAlert: false, isPass: true, label: lang === "en" ? "Low Risk" : "低风险", tone: "success" };
  }
  return { isAlert: false, isPass: true, label: lang === "en" ? "Done" : "已完成", tone: "neutral" };
}

export const HistoryArchivePage: React.FC<HistoryArchivePageProps> = ({
  onRestoreToWorkspace,
}) => {
  const { lang, tr } = useI18n();
  const [records, setRecords] = useState<AnalysisHistoryItem[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [langTranslations, setLangTranslations] = useState<Record<string, RecordTranslation>>(() =>
    getMergedTranslationsSync(lang)
  );
  const [isTranslatingCards, setIsTranslatingCards] = useState<boolean>(false);
  const [isTranslatingDetail, setIsTranslatingDetail] = useState<boolean>(false);

  // 当前弹窗打开的记录 ID（null 表示未打开详情弹窗）
  const [activeDetailId, setActiveDetailId] = useState<string | null>(null);
  // 左侧手风琴严格单选展开（"__thinking__" 或节点 key，null 表示全部收起）
  const [activeAccordionKey, setActiveAccordionKey] = useState<string | null>(null);

  // 筛选状态
  const [searchTerm, setSearchTerm] = useState<string>("");
  const [modeFilter, setModeFilter] = useState<"all" | "offline" | "realtime">("all");
  const [outcomeFilter, setOutcomeFilter] = useState<OutcomeFilter>("all");
  const [reviewFilter, setReviewFilter] = useState<"all" | ReviewStatus>("all");
  const [templateFilter, setTemplateFilter] = useState<string>("all");
  const [timeRange, setTimeRange] = useState<TimeRangeFilter>("all");
  const [showFilterPopover, setShowFilterPopover] = useState<boolean>(false);
  const filterPopoverRef = useRef<HTMLDivElement>(null);

  // 批量模式
  const [batchMode, setBatchMode] = useState<boolean>(false);
  const [checkedIds, setCheckedIds] = useState<Set<string>>(new Set());

  // 人工复核草稿
  const [draftReviewStatus, setDraftReviewStatus] = useState<ReviewStatus>("pending");
  const [draftReviewNote, setDraftReviewNote] = useState<string>("");
  const [isSavingReview, setIsSavingReview] = useState<boolean>(false);

  // 导出状态
  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [exportProgressText, setExportProgressText] = useState<string>("");

  // 全屏素材灯箱（支持图片放大、视频与音频播放）
  const [lightboxState, setLightboxState] = useState<{
    items: { type: "image" | "video" | "audio"; src: string; poster?: string; caption?: string }[];
    index: number;
    zoomed: boolean;
  } | null>(null);

  // 删除确认弹窗
  const [deleteDialog, setDeleteDialog] = useState<{
    ids: string[];
    title: string;
    desc: string;
  } | null>(null);

  // 轻提示 Toast
  const [toast, setToast] = useState<{
    type: "success" | "info" | "error";
    text: string;
  } | null>(null);

  const showToast = useCallback((text: string, type: "success" | "info" | "error" = "success") => {
    setToast({ type, text });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 4000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  // 点击外部关闭高级筛选浮层
  useEffect(() => {
    if (!showFilterPopover) return;
    const handleOutside = (e: MouseEvent) => {
      if (filterPopoverRef.current && !filterPopoverRef.current.contains(e.target as Node)) {
        setShowFilterPopover(false);
      }
    };
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, [showFilterPopover]);

  const loadArchive = useCallback(async () => {
    setIsLoading(true);
    try {
      const list = await getAllHistoryArchive();
      setRecords(list);
    } catch (err) {
      console.error("[HistoryArchivePage] 加载归档失败:", err);
      showToast("读取历史归档失败，请重试", "error");
    } finally {
      setIsLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    loadArchive();
    const handleChanged = () => {
      loadArchive();
    };
    window.addEventListener(HISTORY_ARCHIVE_CHANGED_EVENT, handleChanged);
    return () => window.removeEventListener(HISTORY_ARCHIVE_CHANGED_EVENT, handleChanged);
  }, [loadArchive]);

  // 订阅翻译缓存更新事件，使用引用对比避免无变化时重复整页重渲染
  useEffect(() => {
    const syncCache = () => {
      const next = getMergedTranslationsSync(lang);
      setLangTranslations((prev) => (prev === next ? prev : next));
    };
    syncCache();
    window.addEventListener(EN_TRANSLATION_CACHE_UPDATED_EVENT, syncCache);
    return () => {
      window.removeEventListener(EN_TRANSLATION_CACHE_UPDATED_EVENT, syncCache);
    };
  }, [lang]);

  // 双向语言同步：
  // - 优先直接命中启动时预热的内存缓存（0ms）；仅对确实缺失译文的记录发起并发快译
  useEffect(() => {
    if (records.length === 0) return;
    let cancelled = false;
    (async () => {
      const merged = await getAllTranslations(lang);
      if (cancelled) return;
      setLangTranslations((prev) => (prev === merged ? prev : merged));

      const hasPending = records.some((r) => needsCardSummaryTranslationForLang(r, merged, lang));
      if (!hasPending) return;

      setIsTranslatingCards(true);
      try {
        await translateCardsBatch(records, lang, (updated) => {
          if (!cancelled) {
            setLangTranslations((prev) => (prev === updated ? prev : updated));
          }
        });
      } finally {
        if (!cancelled) setIsTranslatingCards(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [lang, records]);

  // 统计指标
  const kpiStats = useMemo(() => {
    let alertCount = 0;
    let passCount = 0;
    let pendingReviewCount = 0;
    for (const item of records) {
      const outcome = getRecordOutcome(item);
      if (outcome.isAlert) alertCount++;
      else if (outcome.isPass) passCount++;
      if ((item.reviewStatus || "pending") === "pending") pendingReviewCount++;
    }
    return {
      total: records.length,
      alertCount,
      passCount,
      pendingReviewCount,
      storageLabel: formatBytes(estimateArchiveBytes(records)),
    };
  }, [records]);

  const templateOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const r of records) {
      if (!map.has(r.templateId)) {
        map.set(r.templateId, r.templateName || r.templateId);
      }
    }
    return Array.from(map.entries());
  }, [records]);

  const filteredRecords = useMemo(() => {
    const kw = searchTerm.trim().toLowerCase();
    const now = new Date();
    const nowTs = now.getTime();

    return records.filter((item) => {
      if (modeFilter !== "all" && item.mode !== modeFilter) return false;
      if (templateFilter !== "all" && item.templateId !== templateFilter) return false;

      const revStatus: ReviewStatus = item.reviewStatus || "pending";
      if (reviewFilter !== "all" && revStatus !== reviewFilter) return false;

      if (timeRange === "today" && !isSameDay(item.timestamp, now)) return false;
      if (timeRange === "7d" && nowTs - item.timestamp > 7 * 24 * 3600 * 1000) return false;
      if (timeRange === "30d" && nowTs - item.timestamp > 30 * 24 * 3600 * 1000) return false;

      if (outcomeFilter !== "all") {
        const outcome = getRecordOutcome(item);
        const risk = item.result?.riskLevel;
        if (outcomeFilter === "fail" && !outcome.isAlert) return false;
        if (outcomeFilter === "pass" && !outcome.isPass) return false;
        if (outcomeFilter === "high" && risk !== "高") return false;
        if (outcomeFilter === "medium" && risk !== "中") return false;
        if (outcomeFilter === "low" && risk !== "低") return false;
      }

      if (kw) {
        const transOverlay = langTranslations[item.id];
        const haystack = [
          item.templateName,
          localizeTemplateName("en", item.templateId, item.templateName),
          item.modelName,
          item.result?.headline,
          transOverlay?.headline,
          item.result?.summary,
          transOverlay?.summary,
          item.result?.sixSData?.nonCompliantClause,
          item.result?.sixSData?.issueRecord,
          transOverlay?.issueRecord,
          item.reviewNote,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(kw)) return false;
      }

      return true;
    });
  }, [records, searchTerm, modeFilter, outcomeFilter, reviewFilter, templateFilter, timeRange, langTranslations]);

  const rawActiveRecord = useMemo(() => {
    if (!activeDetailId) return null;
    return filteredRecords.find((r) => r.id === activeDetailId) || null;
  }, [filteredRecords, activeDetailId]);

  const activeRecord = useMemo(() => {
    if (!rawActiveRecord) return null;
    return applyRecordTranslation(rawActiveRecord, langTranslations[rawActiveRecord.id]);
  }, [rawActiveRecord, langTranslations]);

  // 打开详情弹窗时，若该条记录详情字段与当前界面语言不一致则立即双向翻译并缓存
  useEffect(() => {
    if (!rawActiveRecord) return;
    if (!needsFullRecordTranslationForLang(rawActiveRecord, langTranslations, lang)) return;
    let cancelled = false;
    setIsTranslatingDetail(true);
    translateFullRecord(rawActiveRecord, lang)
      .then((entry) => {
        if (!cancelled && entry) {
          setLangTranslations(getMergedTranslationsSync(lang));
        }
      })
      .finally(() => {
        if (!cancelled) setIsTranslatingDetail(false);
      });
    return () => {
      cancelled = true;
    };
  }, [lang, rawActiveRecord, langTranslations]);

  // 如果打开详情弹窗后当前记录被删除或过滤掉，自动关闭弹窗
  useEffect(() => {
    if (activeDetailId && !activeRecord) {
      setActiveDetailId(null);
    }
  }, [activeDetailId, activeRecord]);

  const getDefaultAccordionKey = useCallback((item: AnalysisHistoryItem): string | null => {
    const visibleNodes = (item.trace?.nodes || []).filter((n) => n.status !== "waiting");
    const ruleNodeIdx = visibleNodes.findIndex(
      (n) => (n.matchedRuleItems && n.matchedRuleItems.length > 0) || (n.matchedRuleTags && n.matchedRuleTags.length > 0)
    );
    if (ruleNodeIdx >= 0) {
      return visibleNodes[ruleNodeIdx].id || `node-${ruleNodeIdx}`;
    }
    if (item.thinkingLogs && item.thinkingLogs.length > 0) {
      return "__thinking__";
    }
    if (visibleNodes.length > 0) {
      return visibleNodes[0].id || "node-0";
    }
    return null;
  }, []);

  // 同步当前弹窗记录的复核表单与手风琴单选默认展开项
  useEffect(() => {
    if (!activeRecord) return;
    setDraftReviewStatus(activeRecord.reviewStatus || "pending");
    setDraftReviewNote(activeRecord.reviewNote || "");
    setActiveAccordionKey(getDefaultAccordionKey(activeRecord));
  }, [activeRecord?.id, activeRecord?.reviewStatus, activeRecord?.reviewNote, getDefaultAccordionKey]);

  // ESC / 键盘导航（优先关灯箱，其次关详情弹窗）
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (lightboxState) {
        if (e.key === "Escape") setLightboxState(null);
        else if (e.key === "ArrowLeft") {
          setLightboxState((prev) =>
            prev
              ? { ...prev, index: (prev.index - 1 + prev.items.length) % prev.items.length, zoomed: false }
              : null
          );
        } else if (e.key === "ArrowRight") {
          setLightboxState((prev) =>
            prev
              ? { ...prev, index: (prev.index + 1) % prev.items.length, zoomed: false }
              : null
          );
        }
        return;
      }
      if (activeRecord && e.key === "Escape") {
        setActiveDetailId(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [lightboxState, activeRecord]);

  const advancedFilterCount =
    (modeFilter !== "all" ? 1 : 0) +
    (templateFilter !== "all" ? 1 : 0) +
    (timeRange !== "all" ? 1 : 0) +
    (outcomeFilter === "high" || outcomeFilter === "medium" || outcomeFilter === "low" ? 1 : 0) +
    (reviewFilter !== "all" && reviewFilter !== "pending" ? 1 : 0);

  const hasAnyFilter =
    searchTerm.trim() !== "" ||
    modeFilter !== "all" ||
    outcomeFilter !== "all" ||
    reviewFilter !== "all" ||
    templateFilter !== "all" ||
    timeRange !== "all";

  const resetAllFilters = () => {
    setSearchTerm("");
    setModeFilter("all");
    setOutcomeFilter("all");
    setReviewFilter("all");
    setTemplateFilter("all");
    setTimeRange("all");
  };

  const toggleCheckItem = (id: string) => {
    setCheckedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAllFiltered = () => {
    const allSelected =
      filteredRecords.length > 0 && filteredRecords.every((r) => checkedIds.has(r.id));
    if (allSelected) {
      setCheckedIds(new Set());
    } else {
      setCheckedIds(new Set(filteredRecords.map((r) => r.id)));
    }
  };

  const openDetailModal = (item: AnalysisHistoryItem) => {
    setActiveDetailId(item.id);
    setActiveAccordionKey(getDefaultAccordionKey(item));
  };

  const handleSaveReview = async () => {
    if (!activeRecord) return;
    setIsSavingReview(true);
    try {
      const updated = await updateHistoryArchiveReview(activeRecord.id, {
        reviewStatus: draftReviewStatus,
        reviewNote: draftReviewNote.trim(),
      });
      if (updated) {
        setRecords((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
        const statusLabel = lang === "en" ? REVIEW_STATUS_STYLES[draftReviewStatus].labelEn : REVIEW_STATUS_LABELS[draftReviewStatus];
        showToast(tr(`已保存复核状态：${statusLabel}`, `Saved review status: ${statusLabel}`), "success");
      }
    } catch (err) {
      console.error("[HistoryArchivePage] 保存复核失败:", err);
      showToast(tr("保存复核信息失败", "Failed to save review"), "error");
    } finally {
      setIsSavingReview(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteDialog || deleteDialog.ids.length === 0) return;
    const idsToDelete = deleteDialog.ids;
    setDeleteDialog(null);
    try {
      await deleteHistoryArchiveItems(idsToDelete);
      if (activeDetailId && idsToDelete.includes(activeDetailId)) {
        setActiveDetailId(null);
      }
      setCheckedIds((prev) => {
        const next = new Set(prev);
        idsToDelete.forEach((id) => next.delete(id));
        return next;
      });
      setRecords((prev) => prev.filter((r) => !idsToDelete.includes(r.id)));
      showToast(tr(`已删除 ${idsToDelete.length} 条分析记录`, `Deleted ${idsToDelete.length} records`), "info");
    } catch (err) {
      console.error("[HistoryArchivePage] 删除失败:", err);
      showToast(tr("删除记录失败", "Failed to delete records"), "error");
    }
  };

  const handleExportRecords = async (targetRecords: AnalysisHistoryItem[], prefix?: string) => {
    if (targetRecords.length === 0) {
      showToast(tr("当前没有可导出的记录", "No records to export"), "info");
      return;
    }
    setIsExporting(true);
    setExportProgressText(tr(`准备导出 ${targetRecords.length} 条记录...`, `Preparing to export ${targetRecords.length} records...`));
    try {
      const res = await exportHistoryToXlsx(targetRecords, {
        filenamePrefix: prefix || tr("AI分析历史归档", "AI_Analysis_Archive"),
        onProgress: (_cur, _total, msg) => setExportProgressText(msg),
      });
      if (res.platform === "native") {
        showToast(tr(`已导出 ${res.count} 条记录至 ${res.savedPath || res.fileName}`, `Exported ${res.count} records to ${res.savedPath || res.fileName}`), "success");
      } else {
        showToast(tr(`已导出 ${res.fileName}（含现场原图，共 ${res.count} 条）`, `Exported ${res.fileName} (${res.count} records with images)`), "success");
      }
    } catch (err: any) {
      console.error("[HistoryArchivePage] 导出 Excel 失败:", err);
      showToast(err?.message || tr("导出 Excel 失败，请重试", "Excel export failed, please retry"), "error");
    } finally {
      setIsExporting(false);
      setExportProgressText("");
    }
  };

  const openLightbox = (
    items: { type: "image" | "video" | "audio"; src: string; poster?: string; caption?: string }[],
    index = 0
  ) => {
    if (!items.length) return;
    setLightboxState({ items, index, zoomed: false });
  };

  // 当前详情记录的全部有序素材（图片 + 视频 + 音频）
  const activeMediaItems = useMemo(() => {
    if (!activeRecord) {
      return [] as Array<{ id: string; type: "image" | "video" | "audio"; src: string; poster?: string; label: string }>;
    }
    const list: Array<{ id: string; type: "image" | "video" | "audio"; src: string; poster?: string; label: string }> = [];
    (activeRecord.captures || []).forEach((c, i) =>
      list.push({ id: c.id, type: "image", src: resolvePublicAssetUrl(c.image), label: `现场画面 #${i + 1}` })
    );
    (activeRecord.videos || []).forEach((v, i) =>
      list.push({
        id: v.id,
        type: "video",
        src: v.url,
        poster: v.poster
          ? resolvePublicAssetUrl(v.poster)
          : !activeRecord.captures?.length && activeRecord.thumbnail
            ? resolvePublicAssetUrl(activeRecord.thumbnail)
            : undefined,
        label: `视频片段 #${i + 1}`,
      })
    );
    (activeRecord.audios || []).forEach((a, i) =>
      list.push({ id: a.id, type: "audio", src: a.url, label: `音频采集 #${i + 1}` })
    );
    return list;
  }, [activeRecord]);

  const isReviewDirty =
    activeRecord &&
    (draftReviewStatus !== (activeRecord.reviewStatus || "pending") ||
      draftReviewNote !== (activeRecord.reviewNote || ""));

  return (
    <div className="h-full w-full flex flex-col gap-3 overflow-hidden select-none">
      {/* 精简清爽的顶部工具栏（去掉与顶栏重复的标题，全行统一 h-8 高度） */}
      <div className="shrink-0 rounded-2xl border border-slate-800/90 bg-[#111827] px-3 py-2 shadow-lg space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          {/* 左：核心状态分段筛选 + 轻量统计胶囊 */}
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <div className="flex items-center h-8 rounded-lg border border-slate-800 bg-slate-950/70 p-0.5 text-[11px] font-semibold">
              <button
                type="button"
                onClick={() => {
                  setOutcomeFilter("all");
                  setReviewFilter("all");
                }}
                className={`h-full px-2.5 rounded-md flex items-center gap-1.5 transition-all cursor-pointer ${
                  outcomeFilter === "all" && reviewFilter === "all"
                    ? "bg-blue-600 text-white shadow-xs"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                <span>{tr("全部", "All")}</span>
                <span className={`font-mono text-[10px] tabular-nums ${outcomeFilter === "all" && reviewFilter === "all" ? "text-blue-100" : "text-slate-500"}`}>
                  {kpiStats.total}
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setReviewFilter("all");
                  setOutcomeFilter("fail");
                }}
                className={`h-full px-2.5 rounded-md flex items-center gap-1.5 transition-all cursor-pointer ${
                  outcomeFilter === "fail"
                    ? "bg-red-600/85 text-white shadow-xs"
                    : "text-slate-400 hover:text-red-300"
                }`}
              >
                <span>{tr("不合格", "Fail")}</span>
                <span className={`font-mono text-[10px] tabular-nums ${outcomeFilter === "fail" ? "text-red-100" : "text-slate-500"}`}>
                  {kpiStats.alertCount}
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setReviewFilter("all");
                  setOutcomeFilter("pass");
                }}
                className={`h-full px-2.5 rounded-md flex items-center gap-1.5 transition-all cursor-pointer ${
                  outcomeFilter === "pass"
                    ? "bg-emerald-600/85 text-white shadow-xs"
                    : "text-slate-400 hover:text-emerald-300"
                }`}
              >
                <span>{tr("合格", "Pass")}</span>
                <span className={`font-mono text-[10px] tabular-nums ${outcomeFilter === "pass" ? "text-emerald-100" : "text-slate-500"}`}>
                  {kpiStats.passCount}
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setOutcomeFilter("all");
                  setReviewFilter("pending");
                }}
                className={`h-full px-2.5 rounded-md flex items-center gap-1.5 transition-all cursor-pointer ${
                  reviewFilter === "pending" && outcomeFilter === "all"
                    ? "bg-amber-600/85 text-white shadow-xs"
                    : "text-slate-400 hover:text-amber-300"
                }`}
              >
                <span>{tr("待复核", "Pending")}</span>
                <span className={`font-mono text-[10px] tabular-nums ${reviewFilter === "pending" && outcomeFilter === "all" ? "text-amber-100" : "text-slate-500"}`}>
                  {kpiStats.pendingReviewCount}
                </span>
              </button>
            </div>

            {hasAnyFilter && (
              <button
                type="button"
                onClick={resetAllFilters}
                className="h-8 px-2 rounded-lg border border-slate-800 bg-slate-900/70 hover:bg-slate-800 text-[10.5px] font-semibold text-blue-400 hover:text-blue-300 flex items-center gap-1 transition-colors cursor-pointer"
                title={tr("重置所有筛选条件", "Reset all filters")}
              >
                <X className="h-3 w-3" />
                <span>{tr("重置", "Reset")}</span>
              </button>
            )}

            {isTranslatingCards && (
              <span className="inline-flex items-center gap-1 rounded-full border border-blue-500/30 bg-blue-500/10 px-2 py-0.5 text-[10px] font-semibold text-blue-300">
                <Loader2 className="h-2.5 w-2.5 animate-spin" />
                {tr("翻译同步中...", "Translating...")}
              </span>
            )}
          </div>

          {/* 右：搜索 + 筛选浮层 + 批量 + 导出 */}
          <div className="flex flex-wrap items-center gap-2 flex-1 sm:flex-initial justify-end">
            <div className="relative w-full sm:w-56 md:w-64 lg:w-72">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-500" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder={tr("搜索模板、问题记录、备注...", "Search templates, issues, notes...")}
                className="w-full h-8 bg-slate-950/90 border border-slate-800 pl-8 pr-7 text-[11px] text-slate-200 rounded-lg focus:border-blue-500 focus:outline-none placeholder:text-slate-500"
              />
              {searchTerm && (
                <button
                  type="button"
                  onClick={() => setSearchTerm("")}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-200 cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            {/* 收纳式高级筛选浮层 */}
            <div className="relative" ref={filterPopoverRef}>
              <button
                type="button"
                onClick={() => setShowFilterPopover((p) => !p)}
                className={`h-8 px-2.5 rounded-lg border text-[11px] font-semibold flex items-center gap-1.5 transition-all cursor-pointer ${
                  showFilterPopover || advancedFilterCount > 0
                    ? "bg-blue-600/20 border-blue-500/50 text-blue-300"
                    : "bg-slate-900/80 border-slate-800 text-slate-300 hover:bg-slate-800"
                }`}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                <span>{tr("筛选", "Filter")}</span>
                {advancedFilterCount > 0 && (
                  <span className="h-4 min-w-4 px-1 rounded-full bg-blue-500 text-white text-[10px] font-mono flex items-center justify-center">
                    {advancedFilterCount}
                  </span>
                )}
              </button>

              {showFilterPopover && (
                <div className="absolute right-0 top-full mt-2 w-72 rounded-2xl border border-slate-700 bg-[#151e30] p-4 shadow-2xl z-50 space-y-3">
                  <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                    <span className="text-xs font-bold text-slate-200">{tr("高级筛选条件", "Advanced Filters")}</span>
                    {hasAnyFilter && (
                      <button
                        type="button"
                        onClick={resetAllFilters}
                        className="text-[11px] text-blue-400 hover:text-blue-300 cursor-pointer"
                      >
                        {tr("重置全部", "Reset All")}
                      </button>
                    )}
                  </div>

                  <div className="space-y-2.5 text-[11px]">
                    <div className="space-y-1">
                      <label className="text-slate-400 font-semibold block">{tr("分析模式", "Analysis Mode")}</label>
                      <select
                        value={modeFilter}
                        onChange={(e) => setModeFilter(e.target.value as any)}
                        className="w-full h-8 bg-slate-950 border border-slate-800 text-slate-200 px-2.5 rounded-lg focus:outline-none focus:border-blue-500"
                      >
                        <option value="all" className="bg-[#111827]">{tr("全部模式", "All Modes")}</option>
                        <option value="offline" className="bg-[#111827]">{tr("离线分析", "Offline Analysis")}</option>
                        <option value="realtime" className="bg-[#111827]">{tr("实时分析", "Live Analysis")}</option>
                      </select>
                    </div>

                    <div className="space-y-1">
                      <label className="text-slate-400 font-semibold block">{tr("人工复核状态", "Review Status")}</label>
                      <select
                        value={reviewFilter}
                        onChange={(e) => setReviewFilter(e.target.value as any)}
                        className="w-full h-8 bg-slate-950 border border-slate-800 text-slate-200 px-2.5 rounded-lg focus:outline-none focus:border-blue-500"
                      >
                        <option value="all" className="bg-[#111827]">{tr("全部复核状态", "All Statuses")}</option>
                        <option value="pending" className="bg-[#111827]">{tr("待复核", "Pending")}</option>
                        <option value="confirmed" className="bg-[#111827]">{tr("已确认", "Confirmed")}</option>
                        <option value="false_positive" className="bg-[#111827]">{tr("误报", "False Positive")}</option>
                        <option value="resolved" className="bg-[#111827]">{tr("已整改", "Resolved")}</option>
                      </select>
                    </div>

                    <div className="space-y-1">
                      <label className="text-slate-400 font-semibold block">{tr("分析模板", "Template")}</label>
                      <select
                        value={templateFilter}
                        onChange={(e) => setTemplateFilter(e.target.value)}
                        className="w-full h-8 bg-slate-950 border border-slate-800 text-slate-200 px-2.5 rounded-lg focus:outline-none focus:border-blue-500"
                      >
                        <option value="all" className="bg-[#111827]">{tr("全部模板", "All Templates")}</option>
                        {templateOptions.map(([id, name]) => (
                          <option key={id} value={id} className="bg-[#111827]">
                            {localizeTemplateName(lang, id, name)}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="space-y-1">
                      <label className="text-slate-400 font-semibold block">{tr("时间范围", "Time Range")}</label>
                      <select
                        value={timeRange}
                        onChange={(e) => setTimeRange(e.target.value as TimeRangeFilter)}
                        className="w-full h-8 bg-slate-950 border border-slate-800 text-slate-200 px-2.5 rounded-lg focus:outline-none focus:border-blue-500"
                      >
                        <option value="all" className="bg-[#111827]">{tr("全部时间", "All Time")}</option>
                        <option value="today" className="bg-[#111827]">{tr("今天", "Today")}</option>
                        <option value="7d" className="bg-[#111827]">{tr("近 7 天", "Last 7 Days")}</option>
                        <option value="30d" className="bg-[#111827]">{tr("近 30 天", "Last 30 Days")}</option>
                      </select>
                    </div>
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => {
                setBatchMode((prev) => !prev);
                setCheckedIds(new Set());
              }}
              className={`h-8 px-2.5 rounded-lg border text-[11px] font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                batchMode
                  ? "bg-blue-600/20 border-blue-500/50 text-blue-300"
                  : "bg-slate-900/80 border-slate-800 text-slate-300 hover:bg-slate-800"
              }`}
            >
              <CheckSquare className="h-3.5 w-3.5" />
              {batchMode ? tr("完成", "Done") : tr("批量", "Batch")}
            </button>

            <button
              type="button"
              disabled={isExporting || (batchMode ? checkedIds.size === 0 : filteredRecords.length === 0)}
              onClick={() => {
                const target = batchMode
                  ? filteredRecords.filter((r) => checkedIds.has(r.id))
                  : filteredRecords;
                handleExportRecords(target, batchMode ? "AI分析历史归档_批量" : "AI分析历史归档");
              }}
              className={`h-8 px-3 rounded-lg border text-[11px] font-bold flex items-center gap-1.5 transition-all ${
                isExporting || (batchMode ? checkedIds.size === 0 : filteredRecords.length === 0)
                  ? "bg-slate-900/40 border-slate-800 text-slate-600 cursor-not-allowed"
                  : "bg-emerald-600 hover:bg-emerald-500 border-emerald-500/60 text-white shadow-sm cursor-pointer active:scale-95"
              }`}
              title={tr("导出含现场原图的 Excel (.xlsx) 巡检台账", "Export Excel (.xlsx) inspection report with images")}
            >
              {isExporting ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <FileSpreadsheet className="h-3.5 w-3.5" />
              )}
              <span>
                {isExporting
                  ? tr("导出中...", "Exporting...")
                  : batchMode
                    ? tr(`导出 (${checkedIds.size})`, `Export (${checkedIds.size})`)
                    : tr("导出 Excel", "Export Excel")}
              </span>
            </button>

            <button
              type="button"
              onClick={loadArchive}
              className="h-8 w-8 rounded-lg border border-slate-800 bg-slate-900/80 text-slate-400 hover:text-slate-100 hover:bg-slate-800 flex items-center justify-center transition-all cursor-pointer"
              title={tr("刷新归档", "Refresh Archive")}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? "animate-spin" : ""}`} />
            </button>
          </div>
        </div>

        {/* 批量管理上下文条 */}
        {batchMode && (
          <div className="flex items-center justify-between gap-2 rounded-xl border border-blue-900/50 bg-blue-950/25 px-3 py-1.5 text-[11px]">
            <button
              type="button"
              onClick={toggleSelectAllFiltered}
              className="flex items-center gap-1.5 font-semibold text-blue-200 hover:text-white cursor-pointer"
            >
              {filteredRecords.length > 0 && filteredRecords.every((r) => checkedIds.has(r.id)) ? (
                <CheckSquare className="h-3.5 w-3.5 text-blue-400" />
              ) : (
                <Square className="h-3.5 w-3.5 text-slate-400" />
              )}
              {tr(`全选当前结果（已选 ${checkedIds.size} / ${filteredRecords.length} 条）`, `Select All (${checkedIds.size} / ${filteredRecords.length} selected)`)}
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={checkedIds.size === 0}
                onClick={() =>
                  setDeleteDialog({
                    ids: Array.from(checkedIds),
                    title: tr(`批量删除 ${checkedIds.size} 条分析记录？`, `Delete ${checkedIds.size} analysis records?`),
                    desc: tr("删除后将永久从本地归档库移除（包含关联的现场截图），且无法撤销。", "Deleted records and associated media cannot be recovered."),
                  })
                }
                className={`px-2.5 py-1 rounded-lg font-bold flex items-center gap-1 border transition-colors ${
                  checkedIds.size === 0
                    ? "bg-slate-900/40 border-slate-800 text-slate-600 cursor-not-allowed"
                    : "bg-red-950/60 border-red-800/60 text-red-300 hover:bg-red-900/60 cursor-pointer"
                }`}
              >
                <Trash2 className="h-3 w-3" />
                {tr("批量删除", "Batch Delete")}
              </button>
            </div>
          </div>
        )}

        {/* 导出实时进度提示 */}
        {isExporting && exportProgressText && (
          <div className="flex items-center gap-2 rounded-lg border border-emerald-800/50 bg-emerald-950/30 px-3 py-1.5 text-[11px] text-emerald-300">
            <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
            <span className="truncate">{exportProgressText}</span>
          </div>
        )}
      </div>

      {/* 主体：清爽卡片网格视图 */}
      <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar pr-0.5 pb-4">
        {isLoading ? (
          <div className="h-full flex flex-col items-center justify-center text-slate-500 gap-2.5">
            <Loader2 className="h-7 w-7 animate-spin text-blue-400" />
            <span className="text-xs">{tr("正在加载分析历史归档...", "Loading analysis archive...")}</span>
          </div>
        ) : filteredRecords.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center rounded-2xl border border-slate-800/80 bg-[#111827]/70 p-10 text-center space-y-3">
            <div className="h-14 w-14 rounded-2xl bg-slate-900 border border-slate-800 flex items-center justify-center text-slate-500">
              <Archive className="h-7 w-7" />
            </div>
            <div className="space-y-1 max-w-sm">
              <p className="text-sm font-bold text-slate-200">
                {records.length === 0 ? tr("暂无历史归档记录", "No Archived Records") : tr("没有符合当前筛选条件的记录", "No Matching Records")}
              </p>
              <p className="text-xs text-slate-500 leading-relaxed">
                {records.length === 0
                  ? tr("在「AI分析」完成离线或实时分析后，现场原图与完整研判结论将自动归档到这里。", "Completed offline and live analyses will automatically be archived here.")
                  : tr("试试清空搜索关键词或重置筛选条件。", "Try clearing the search query or resetting filters.")}
              </p>
            </div>
            {hasAnyFilter && (
              <button
                type="button"
                onClick={resetAllFilters}
                className="px-4 py-1.5 rounded-lg bg-blue-600/20 border border-blue-500/40 text-xs font-bold text-blue-300 hover:bg-blue-600/30 cursor-pointer"
              >
                {tr("重置所有筛选", "Reset All Filters")}
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-5 gap-2.5">
            {filteredRecords.map((item) => {
              const outcome = getRecordOutcome(item, lang);
              const revStatus: ReviewStatus = item.reviewStatus || "pending";
              const revStyle = REVIEW_STATUS_STYLES[revStatus];
              const isChecked = checkedIds.has(item.id);
              const firstVideo = item.videos?.[0];
              const thumbSrc = resolvePublicAssetUrl(
                item.thumbnail || item.captures?.[0]?.image || firstVideo?.poster
              );
              const imgCount = item.captures?.length || 0;
              const vidCount = item.videos?.length || 0;
              const audCount = item.audios?.length || 0;
              const totalMedia = imgCount + vidCount + audCount;
              const isVideoCover = imgCount === 0 && vidCount > 0;

              const displayItem = applyRecordTranslation(item, langTranslations[item.id]);
              const summaryText =
                displayItem.result?.sixSData?.issueRecord ||
                displayItem.result?.headline ||
                displayItem.result?.summary ||
                tr("已完成智能研判分析", "AI Analysis Completed");

              return (
                <div
                  key={item.id}
                  onClick={() => {
                    if (batchMode) {
                      toggleCheckItem(item.id);
                    } else {
                      openDetailModal(item);
                    }
                  }}
                  className={`group rounded-xl border overflow-hidden flex flex-col transition-all duration-200 cursor-pointer shadow-md ${
                    batchMode && isChecked
                      ? "bg-blue-950/25 border-blue-500/70 ring-1 ring-blue-500/40"
                      : "bg-[#111827] border-slate-800/90 hover:border-blue-500/50 hover:shadow-lg hover:shadow-blue-950/25 hover:-translate-y-0.5"
                  }`}
                >
                  {/* 卡片上部：紧凑现场封面 */}
                  <div className="relative h-28 w-full bg-slate-950 overflow-hidden shrink-0 border-b border-slate-800/80 flex items-center justify-center">
                    {thumbSrc ? (
                      <>
                        <img
                          src={thumbSrc}
                          alt={item.templateName}
                          loading="lazy"
                          decoding="async"
                          className="h-full w-full object-cover group-hover:scale-105 transition-transform duration-500"
                        />
                        {isVideoCover && (
                          <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/15">
                            <div className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-950/65 text-white border border-white/25 backdrop-blur-xs shadow-md">
                              <Play className="h-3.5 w-3.5 fill-current ml-0.5" />
                            </div>
                          </div>
                        )}
                      </>
                    ) : vidCount > 0 && firstVideo?.url ? (
                      <>
                        <VideoThumbnail
                          src={firstVideo.url}
                          poster={firstVideo.poster ? resolvePublicAssetUrl(firstVideo.poster) : undefined}
                          alt={item.templateName}
                          className="h-full w-full object-cover group-hover:scale-105 transition-transform duration-500"
                          fallback={
                            <div className="flex flex-col items-center gap-1 text-indigo-400">
                              <Film className="h-7 w-7" />
                              <span className="text-[10px] text-slate-400">{tr("视频记录", "Video")}</span>
                            </div>
                          }
                        />
                        <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/15">
                          <div className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-950/65 text-white border border-white/25 backdrop-blur-xs shadow-md">
                            <Play className="h-3.5 w-3.5 fill-current ml-0.5" />
                          </div>
                        </div>
                      </>
                    ) : vidCount > 0 ? (
                      <div className="flex flex-col items-center gap-1 text-indigo-400">
                        <Film className="h-7 w-7" />
                        <span className="text-[10px] text-slate-400">{tr("视频记录", "Video")}</span>
                      </div>
                    ) : audCount > 0 ? (
                      <div className="flex flex-col items-center gap-1 text-pink-400">
                        <Music className="h-7 w-7" />
                        <span className="text-[10px] text-slate-400">{tr("音频记录", "Audio")}</span>
                      </div>
                    ) : (
                      <div className="flex flex-col items-center gap-1 text-slate-600">
                        <ImageIcon className="h-6 w-6" />
                        <span className="text-[10px]">{tr("无现场图片", "No Image")}</span>
                      </div>
                    )}

                    {/* 底部微渐变增强角标可读性 */}
                    <div className="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-slate-950/80 via-slate-950/20 to-transparent" />

                    {/* 左上：批量勾选框 + 核心判定结果徽章 */}
                    <div className="absolute top-2 left-2 flex items-center gap-1">
                      {batchMode && (
                        <span className="flex h-5 w-5 items-center justify-center rounded bg-slate-950/85 border border-slate-700 text-blue-400">
                          {isChecked ? (
                            <CheckSquare className="h-3.5 w-3.5 text-blue-400" />
                          ) : (
                            <Square className="h-3.5 w-3.5 text-slate-400" />
                          )}
                        </span>
                      )}
                      <span
                        className={`rounded-md px-1.5 py-0.5 text-[10px] font-extrabold backdrop-blur-md border shadow-sm ${
                          outcome.tone === "danger"
                            ? "bg-red-600/85 text-white border-red-400/50"
                            : outcome.tone === "warning"
                              ? "bg-amber-600/85 text-white border-amber-400/50"
                              : outcome.tone === "success"
                                ? "bg-emerald-600/85 text-white border-emerald-400/50"
                                : "bg-slate-800/85 text-slate-100 border-slate-600/60"
                        }`}
                      >
                        {outcome.label}
                        {outcome.subLabel ? ` · ${outcome.subLabel}` : ""}
                      </span>
                    </div>

                    {/* 右上：离线 / 实时轻标签 */}
                    <span
                      className={`absolute top-2 right-2 rounded px-1.5 py-0.5 text-[9.5px] font-bold backdrop-blur-md border ${
                        item.mode === "realtime"
                          ? "bg-blue-950/80 text-blue-300 border-blue-700/50"
                          : "bg-slate-950/80 text-slate-300 border-slate-700/70"
                      }`}
                    >
                      {item.mode === "realtime" ? tr("实时", "Live") : tr("离线", "Offline")}
                    </span>

                    {/* 右下：多素材数量角标 */}
                    {totalMedia > 1 && (
                      <span className="absolute bottom-1.5 right-2 rounded bg-slate-950/80 border border-slate-700/70 px-1.5 py-0.5 text-[9.5px] font-mono text-slate-200 flex items-center gap-1 backdrop-blur-xs">
                        <ImageIcon className="h-2.5 w-2.5 text-slate-400" />
                        {totalMedia}
                      </span>
                    )}
                  </div>

                  {/* 卡片下部：精简紧凑信息 */}
                  <div className="p-2.5 flex-1 flex flex-col justify-between gap-2">
                    <div className="space-y-1">
                      <h3 className="text-xs font-bold text-slate-100 truncate group-hover:text-blue-400 transition-colors">
                        {localizeTemplateName(lang, item.templateId, item.templateName)}
                      </h3>
                      <p className="text-[11px] text-slate-400 line-clamp-2 leading-snug min-h-[1.95rem]">
                        {summaryText}
                      </p>
                    </div>

                    {/* 底部元信息行 */}
                    <div className="flex items-center justify-between border-t border-slate-800/80 pt-2 text-[10px]">
                      <div className="flex items-center gap-2 text-slate-500 font-mono min-w-0">
                        <span className="flex items-center gap-1 shrink-0">
                          <Clock className="h-2.5 w-2.5" />
                          {formatCardTime(item.timestamp, lang)}
                        </span>
                        <span className={`flex items-center gap-1 font-sans font-semibold shrink-0 ${revStyle.text}`}>
                          <span className={`h-1.5 w-1.5 rounded-full ${revStyle.dot}`} />
                          {lang === "en" ? revStyle.labelEn : revStyle.label}
                        </span>
                      </div>

                      {!batchMode && (
                        <span className="text-[10px] font-semibold text-blue-400 group-hover:text-blue-300 flex items-center gap-0.5 shrink-0">
                          {tr("详情", "Details")}
                          <ChevronRight className="h-3 w-3 group-hover:translate-x-0.5 transition-transform" />
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* 详情弹窗 Modal（通过 Portal 挂载至 document.body，确保始终处于全局最高层级） */}
      {activeRecord &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            className="fixed inset-0 z-[9000] bg-black/78 backdrop-blur-sm flex items-center justify-center p-2.5 md:p-4 animate-fade-in"
            onClick={() => setActiveDetailId(null)}
          >
          <div
            className="w-[92vw] max-w-[960px] h-[86vh] max-h-[640px] rounded-2xl border border-slate-700/80 bg-[#0f172a] shadow-2xl flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* 极简清爽顶栏（无多余子 Tab） */}
            <div className="shrink-0 border-b border-slate-800 bg-slate-950/85 px-3.5 py-2 flex items-center justify-between gap-2.5">
              {/* 左：标题 + 核心徽章 + 时间模型 */}
              <div className="min-w-0 flex-1 flex flex-col gap-0.5">
                <div className="flex items-center gap-1.5 min-w-0">
                  <h3 className="text-[13px] font-extrabold text-slate-100 truncate">
                    {localizeTemplateName(lang, activeRecord.templateId, activeRecord.templateName)}
                  </h3>
                  <span
                    className={`shrink-0 rounded px-1.5 py-0.5 text-[9.5px] font-bold border ${
                      activeRecord.mode === "realtime"
                        ? "bg-blue-950/60 text-blue-300 border-blue-800/50"
                        : "bg-emerald-950/60 text-emerald-300 border-emerald-800/50"
                    }`}
                  >
                    {activeRecord.mode === "realtime" ? tr("实时", "Live") : tr("离线", "Offline")}
                  </span>
                  {(() => {
                    const out = getRecordOutcome(activeRecord, lang);
                    return (
                      <span
                        className={`shrink-0 rounded px-1.5 py-0.5 text-[9.5px] font-extrabold border ${
                          out.tone === "danger"
                            ? "bg-red-500/20 text-red-300 border-red-500/40"
                            : out.tone === "warning"
                              ? "bg-amber-500/20 text-amber-300 border-amber-500/40"
                              : out.tone === "success"
                                ? "bg-emerald-500/20 text-emerald-300 border-emerald-500/40"
                                : "bg-slate-800 text-slate-300 border-slate-700"
                        }`}
                      >
                        {out.label}
                        {out.subLabel ? ` · ${out.subLabel}` : ""}
                      </span>
                    );
                  })()}
                </div>
                <div className="flex items-center gap-2.5 text-[10px] text-slate-400 font-mono">
                  <span className="flex items-center gap-1">
                    <Clock className="h-2.5 w-2.5 text-slate-500" />
                    {formatFullTime(activeRecord.timestamp)}
                  </span>
                  {activeRecord.durationMs ? (
                    <span>{tr("AI分析耗时", "AI Analysis Time")} {formatDuration(activeRecord.durationMs)}</span>
                  ) : null}
                  {isTranslatingDetail && (
                    <span className="inline-flex items-center gap-1 text-blue-300 font-sans">
                      <Loader2 className="h-2.5 w-2.5 animate-spin" />
                      {tr("正在翻译详情...", "Translating details...")}
                    </span>
                  )}
                </div>
              </div>

              {/* 右：工作台 + 导出 + 删除 + 关闭 */}
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    const rec = activeRecord;
                    setActiveDetailId(null);
                    onRestoreToWorkspace(rec);
                  }}
                  className="h-7 px-2.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-[11px] font-bold flex items-center gap-1 transition-all cursor-pointer active:scale-95"
                  title={tr("加载到 AI 分析工作台重新研判", "Load into AI Workspace to re-analyze")}
                >
                  <RotateCcw className="h-3 w-3" />
                  {tr("工作台", "Workspace")}
                </button>

                <button
                  type="button"
                  disabled={isExporting}
                  onClick={() =>
                    handleExportRecords(
                      [activeRecord],
                      `分析报告_${activeRecord.templateName.replace(/[\\/:*?"<>|]/g, "_").slice(0, 18)}`
                    )
                  }
                  className="h-7 px-2.5 rounded-lg border border-emerald-700/60 bg-emerald-950/40 hover:bg-emerald-900/50 text-emerald-300 text-[11px] font-bold flex items-center gap-1 transition-all cursor-pointer active:scale-95 disabled:opacity-50"
                  title={tr("导出本条记录（含原图）为 .xlsx", "Export this record with images as .xlsx")}
                >
                  <Download className="h-3 w-3" />
                  {tr("导出", "Export")}
                </button>

                <button
                  type="button"
                  onClick={() =>
                    setDeleteDialog({
                      ids: [activeRecord.id],
                      title: tr("确定删除这条分析记录？", "Delete this analysis record?"),
                      desc: tr(
                        `将永久删除「${activeRecord.templateName}」(${formatFullTime(activeRecord.timestamp)}) 及其本地归档素材。`,
                        `Permanently delete "${localizeTemplateName(lang, activeRecord.templateId, activeRecord.templateName)}" (${formatFullTime(activeRecord.timestamp)}) and its media.`
                      ),
                    })
                  }
                  className="h-7 w-7 rounded-lg border border-slate-800 bg-slate-900/80 hover:bg-red-950/50 hover:border-red-800/60 text-slate-400 hover:text-red-400 flex items-center justify-center transition-all cursor-pointer"
                  title={tr("删除", "Delete")}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>

                <button
                  type="button"
                  onClick={() => setActiveDetailId(null)}
                  className="h-7 w-7 rounded-lg border border-slate-700 bg-slate-800/80 hover:bg-slate-700 text-slate-300 hover:text-white flex items-center justify-center transition-all cursor-pointer"
                  title={tr("关闭 (ESC)", "Close (ESC)")}
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {/* 弹窗主体：左右双栏（左栏素材与思考链路，右栏全纵向结构化结论） */}
            <div className="flex-1 min-h-0 overflow-hidden p-2.5">
              <div className="h-full grid grid-cols-1 md:grid-cols-12 gap-2.5 min-h-0">
                {/* 左栏（5/12）：单行紧凑采集素材 + 深度思考与分析链路 */}
                <div className="md:col-span-5 h-full min-h-0 flex flex-col gap-2 min-w-0 overflow-hidden">
                  {/* 上：单行紧凑现场素材条 */}
                  <div className="shrink-0 rounded-xl border border-slate-800 bg-slate-950/70 px-2.5 py-1.5 flex items-center gap-2.5">
                    <div className="shrink-0 flex flex-col justify-center">
                      <span className="text-[11px] font-bold text-slate-300 flex items-center gap-1 whitespace-nowrap">
                        {activeRecord.captures && activeRecord.captures.length > 0 ? (
                          <ImageIcon className="h-3.5 w-3.5 text-blue-400" />
                        ) : activeRecord.videos && activeRecord.videos.length > 0 ? (
                          <Film className="h-3.5 w-3.5 text-indigo-400" />
                        ) : activeRecord.audios && activeRecord.audios.length > 0 ? (
                          <Music className="h-3.5 w-3.5 text-cyan-400" />
                        ) : (
                          <ImageIcon className="h-3.5 w-3.5 text-blue-400" />
                        )}
                        {tr("素材", "Assets")} ({activeMediaItems.length})
                      </span>
                      <span className="text-[9.5px] text-slate-500 whitespace-nowrap">
                        {Number((activeRecord.captures?.length || 0) > 0) +
                          Number((activeRecord.videos?.length || 0) > 0) +
                          Number((activeRecord.audios?.length || 0) > 0) >
                        1
                          ? tr("点击预览素材", "Click to preview")
                          : activeRecord.captures && activeRecord.captures.length > 0
                            ? tr("点击放大原图", "Click to zoom")
                            : activeRecord.videos && activeRecord.videos.length > 0
                              ? tr("点击播放视频", "Click to play")
                              : activeRecord.audios && activeRecord.audios.length > 0
                                ? tr("点击播放音频", "Click to listen")
                                : tr("关联附件", "Attachments")}
                      </span>
                    </div>

                    <div className="self-stretch my-1 w-px bg-slate-800/90 shrink-0" />

                    {activeMediaItems.length > 0 ? (
                      <div className="flex-1 min-w-0 grid grid-cols-3 gap-1.5 max-h-[116px] overflow-y-auto overflow-x-hidden custom-scrollbar">
                        {activeMediaItems.map((m) => {
                          const buildAllLightboxItems = () =>
                            activeMediaItems.map((item) => ({
                              id: item.id,
                              type: item.type,
                              src: item.src,
                              poster: item.poster,
                              caption: `${localizeTemplateName(lang, activeRecord.templateId, activeRecord.templateName)} · ${item.label}`,
                            }));

                          if (m.type === "image") {
                            return (
                              <button
                                key={m.id}
                                type="button"
                                onClick={() => {
                                  const allItems = buildAllLightboxItems();
                                  const targetIdx = Math.max(
                                    0,
                                    allItems.findIndex((item) => item.id === m.id)
                                  );
                                  openLightbox(allItems, targetIdx);
                                }}
                                className="group relative h-12 w-full rounded-lg overflow-hidden border border-slate-700/80 bg-black/50 cursor-zoom-in"
                                title={tr("点击放大查看原图", "Click to zoom image")}
                              >
                                <img
                                  src={m.src}
                                  alt={m.label}
                                  className="h-full w-full object-cover group-hover:scale-105 transition-transform duration-300"
                                />
                                <div className="absolute inset-0 bg-black/0 group-hover:bg-black/35 transition-colors flex items-center justify-center">
                                  <ZoomIn className="h-3.5 w-3.5 text-white opacity-0 group-hover:opacity-100 transition-opacity" />
                                </div>
                                <span className="absolute bottom-0.5 left-1 rounded bg-slate-950/80 px-1 text-[8.5px] font-mono text-slate-200">
                                  {m.label.replace("现场画面 ", "")}
                                </span>
                              </button>
                            );
                          }
                          if (m.type === "video") {
                            return (
                              <button
                                key={m.id}
                                type="button"
                                onClick={() => {
                                  const allItems = buildAllLightboxItems();
                                  const targetIdx = Math.max(
                                    0,
                                    allItems.findIndex((item) => item.id === m.id)
                                  );
                                  openLightbox(allItems, targetIdx);
                                }}
                                className="group relative h-12 w-full rounded-lg overflow-hidden border border-slate-700/80 bg-slate-950 cursor-pointer"
                                title={tr("点击播放视频", "Click to play video")}
                              >
                                <VideoThumbnail
                                  src={m.src}
                                  poster={m.poster}
                                  alt={m.label}
                                  className="h-full w-full object-cover group-hover:scale-105 transition-transform duration-300"
                                  fallback={
                                    <div className="flex h-full w-full items-center justify-center bg-slate-950 text-indigo-400">
                                      <Film className="h-4 w-4" />
                                    </div>
                                  }
                                />
                                <div className="pointer-events-none absolute inset-0 bg-black/25 group-hover:bg-black/40 transition-colors flex items-center justify-center">
                                  <div className="flex h-6 w-6 items-center justify-center rounded-full bg-blue-600/85 text-white shadow ring-1 ring-white/25 group-hover:scale-110 transition-transform">
                                    <Play className="h-3 w-3 fill-current ml-0.5" />
                                  </div>
                                </div>
                                <span className="pointer-events-none absolute bottom-0.5 left-1 rounded bg-slate-950/80 px-1 text-[8.5px] font-mono text-slate-200 flex items-center gap-0.5">
                                  <Film className="h-2 w-2 text-indigo-300" />
                                  {m.label.replace("视频片段 ", "")}
                                </span>
                              </button>
                            );
                          }
                          return (
                            <button
                              key={m.id}
                              type="button"
                              onClick={() => {
                                const allItems = buildAllLightboxItems();
                                const targetIdx = Math.max(
                                  0,
                                  allItems.findIndex((item) => item.id === m.id)
                                );
                                openLightbox(allItems, targetIdx);
                              }}
                              className="group relative h-12 w-full rounded-lg overflow-hidden border border-cyan-500/35 bg-gradient-to-br from-slate-950 via-slate-900 to-cyan-950/60 hover:border-cyan-400/70 transition-colors cursor-pointer"
                              title={tr("点击播放音频", "Click to play audio")}
                            >
                              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                                <div className="flex h-6 w-6 items-center justify-center rounded-full bg-cyan-600/85 text-white shadow ring-1 ring-cyan-200/30 group-hover:scale-110 transition-transform">
                                  <Mic className="h-3 w-3" />
                                </div>
                              </div>
                              <span className="pointer-events-none absolute bottom-0.5 left-1 rounded bg-slate-950/80 px-1 text-[8.5px] font-mono text-cyan-200 flex items-center gap-0.5">
                                <Music className="h-2 w-2 text-cyan-300" />
                                {m.label.replace("音频采集 ", "")}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="flex-1 text-[11px] text-slate-500">{tr("本次分析无关联素材", "No media attached")}</div>
                    )}
                  </div>

                  {/* 主体：分析链路与深度思考（复刻工作台同款单选展开手风琴） */}
                  <div className="flex-1 min-h-0 rounded-xl border border-slate-800 bg-slate-950/50 p-2 flex flex-col overflow-hidden">
                    <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar space-y-1.5 pr-0.5">
                      {/* 1. 已完成深度思考（单选展开） */}
                      {activeRecord.thinkingLogs && activeRecord.thinkingLogs.length > 0 && (() => {
                        const isThoughtOpen = activeAccordionKey === "__thinking__";
                        return (
                          <div
                            className={`rounded-xl border overflow-hidden transition-colors ${
                              isThoughtOpen
                                ? "border-blue-500/40 bg-slate-950/85"
                                : "border-slate-800 bg-slate-950/75"
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() =>
                                setActiveAccordionKey((prev) =>
                                  prev === "__thinking__" ? null : "__thinking__"
                                )
                              }
                              className="w-full flex items-center justify-between px-3 py-2 bg-slate-900/40 hover:bg-slate-900/65 transition-colors cursor-pointer"
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <Brain className="h-3.5 w-3.5 text-blue-400 shrink-0" />
                                <span className="text-xs font-bold text-slate-200 truncate">
                                  {tr("已完成深度思考", "Reasoning Completed")}
                                </span>
                              </div>
                              <ChevronDown
                                className={`h-3.5 w-3.5 text-slate-500 shrink-0 transition-transform duration-200 ${
                                  isThoughtOpen ? "rotate-180 text-blue-400" : ""
                                }`}
                              />
                            </button>

                            {isThoughtOpen && (
                              <div className="px-3.5 pb-3 pt-2 border-t border-slate-800/40 max-h-56 overflow-y-auto custom-scrollbar">
                                {(() => {
                                  const logs = activeRecord.thinkingLogs || [];
                                  const isLongReasoning = logs.length === 1 && logs[0].length > 120;
                                  if (isLongReasoning) {
                                    const cleaned = cleanThinkingText(logs[0]);
                                    if (!cleaned) return null;
                                    return (
                                      <div className="relative mt-1">
                                        <div className="absolute left-0 top-0 bottom-0 w-[2px] rounded bg-blue-500/30" />
                                        <div className="pl-3.5 py-0.5 text-blue-400 text-[11px] font-sans tracking-wide leading-relaxed whitespace-pre-wrap select-text">
                                          {cleaned}
                                        </div>
                                      </div>
                                    );
                                  }
                                  return (
                                    <div className="space-y-1.5">
                                      {logs.map((rawLog, idx) => {
                                        const cleaned = cleanThinkingText(rawLog);
                                        if (!cleaned) return null;
                                        return (
                                          <div key={idx} className="flex items-start gap-2 text-[11px] leading-relaxed">
                                            <span className="mt-0.5 shrink-0 font-bold text-emerald-500 font-mono">✓</span>
                                            <span className="text-blue-400 opacity-90 font-mono whitespace-pre-wrap break-words">
                                              {cleaned}
                                            </span>
                                          </div>
                                        );
                                      })}
                                    </div>
                                  );
                                })()}
                              </div>
                            )}
                          </div>
                        );
                      })()}

                      {/* 2. 智能体与规则节点手风琴步骤列表（严格只允许单个展开） */}
                      {activeRecord.trace?.nodes
                        ?.filter((node) => node.status !== "waiting")
                        .map((node, idx) => {
                          const nodeKey = node.id || `node-${idx}`;
                          const isExpanded = activeAccordionKey === nodeKey;
                          return (
                            <div
                              key={nodeKey}
                              className={`rounded-xl border overflow-hidden transition-colors ${
                                isExpanded
                                  ? "border-blue-500/40 bg-slate-900/75"
                                  : "border-slate-800/90 bg-slate-900/50"
                              }`}
                            >
                              <button
                                type="button"
                                onClick={() =>
                                  setActiveAccordionKey((prev) => (prev === nodeKey ? null : nodeKey))
                                }
                                className="w-full flex items-center justify-between gap-2 px-3 py-2 text-left hover:bg-white/[0.03] transition-colors cursor-pointer"
                              >
                                <div className="flex items-center gap-2 min-w-0 flex-1">
                                  <span
                                    className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border ${
                                      node.resourceType === "agent"
                                        ? "bg-purple-500/15 text-purple-400 border-purple-500/30"
                                        : node.resourceType === "tool"
                                          ? "bg-amber-500/15 text-amber-400 border-amber-500/30"
                                          : node.resourceType === "videoLibrary"
                                            ? "bg-indigo-500/15 text-indigo-400 border-indigo-500/30"
                                            : node.resourceType === "audioLibrary"
                                              ? "bg-sky-500/15 text-sky-400 border-sky-500/30"
                                              : "bg-emerald-500/15 text-emerald-400 border-emerald-500/30"
                                    }`}
                                  >
                                    {node.resourceType === "agent" ? (
                                      <Bot className="h-3 w-3" />
                                    ) : node.resourceType === "tool" ? (
                                      <Cpu className="h-3 w-3" />
                                    ) : node.resourceType === "videoLibrary" ? (
                                      <Film className="h-3 w-3" />
                                    ) : node.resourceType === "audioLibrary" ? (
                                      <Mic className="h-3 w-3" />
                                    ) : (
                                      <Database className="h-3 w-3" />
                                    )}
                                  </span>
                                  <span className="text-xs font-bold text-slate-100 truncate">
                                    {localizeNodeName(lang, node.nodeName)}
                                  </span>
                                </div>

                                <div className="flex items-center gap-1.5 shrink-0">
                                  <span
                                    className={`text-[10px] font-semibold ${
                                      node.status === "error"
                                        ? "text-red-400"
                                        : "text-emerald-400/90"
                                    }`}
                                  >
                                    {node.status === "error"
                                      ? tr("异常", "Error")
                                      : localizeNodeStatusLabel(lang, node.statusLabel)}
                                  </span>
                                  <ChevronDown
                                    className={`h-3.5 w-3.5 transition-transform duration-200 ${
                                      isExpanded ? "rotate-180 text-blue-400" : "text-slate-500"
                                    }`}
                                  />
                                </div>
                              </button>

                              {isExpanded && (
                                <div className="px-2.5 pb-2 pt-1.5 border-t border-slate-800/50 space-y-1.5 max-h-56 overflow-y-auto custom-scrollbar">
                                  <div className="flex items-center justify-between gap-1.5">
                                    <div className="flex items-center gap-1 text-[10px] font-medium text-blue-400/80 min-w-0">
                                      <Search className="h-3 w-3 shrink-0" />
                                      <span className="truncate">{tr("角色：", "Role: ")}{localizeNodeRole(lang, node.role)}</span>
                                    </div>
                                    <span
                                      className={`shrink-0 rounded-md border px-1.5 py-0.5 text-[9px] font-bold tracking-wider uppercase truncate max-w-[130px] ${
                                        RESOURCE_COLOR_MAP[node.resourceType] ||
                                        "text-slate-300 bg-slate-900/50 border-slate-700/60"
                                      }`}
                                    >
                                      {localizeResourceLabel(lang, node.resourceName)}
                                    </span>
                                  </div>

                                  <div className="text-[11px] leading-relaxed text-slate-300">
                                    {node.matchedRuleItems && node.matchedRuleItems.length > 0 ? (
                                      <div className="space-y-1.5">
                                        {node.matchedRuleTags && node.matchedRuleTags.length > 0 && (
                                          <div className="flex flex-wrap items-center gap-1">
                                            <span className="text-[10px] text-slate-400">{tr("匹配维度：", "Matched Tags:")}</span>
                                            {node.matchedRuleTags.map((tag, tIdx) => (
                                              <span
                                                key={tIdx}
                                                className="rounded-md border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-medium text-amber-300"
                                              >
                                                {localizeRuleTag(lang, tag)}
                                              </span>
                                            ))}
                                          </div>
                                        )}
                                        <ul className="space-y-1">
                                          {node.matchedRuleItems.map((ruleItem, rIdx) => (
                                            <li
                                              key={rIdx}
                                              className="flex items-start gap-1.5 rounded-lg border border-slate-800/80 bg-slate-900/60 px-2 py-1 text-[10.5px] leading-snug text-slate-200"
                                            >
                                              <span className="mt-0.5 shrink-0 font-mono text-[10px] font-bold text-amber-400">
                                                {rIdx + 1}.
                                              </span>
                                              <span>{localizeSixSClauseText(ruleItem, lang)}</span>
                                            </li>
                                          ))}
                                        </ul>
                                      </div>
                                    ) : (
                                      <p className="text-[11px] leading-snug text-slate-300 whitespace-pre-wrap">
                                        {localizeNodeSummary(lang, node.summary)}
                                      </p>
                                    )}
                                  </div>

                                  {node.evidenceUrl && (() => {
                                    const matchedVid = (activeRecord.videos || []).find(
                                      (v) => v.url === node.evidenceUrl
                                    );
                                    const isVideoEvidence =
                                      Boolean(matchedVid) ||
                                      node.evidenceUrl.startsWith("data:video/") ||
                                      /\.(mp4|webm|mov|m4v)(\?|$)/i.test(node.evidenceUrl);
                                    const videoPoster =
                                      matchedVid?.poster ||
                                      (!activeRecord.captures?.length ? activeRecord.thumbnail : undefined);
                                    return (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          openLightbox(
                                            [
                                              {
                                                type: isVideoEvidence ? "video" : "image",
                                                src: node.evidenceUrl!,
                                                poster: videoPoster ? resolvePublicAssetUrl(videoPoster) : undefined,
                                                caption: `${node.nodeName} · ${isVideoEvidence ? tr("节点证据视频", "Node Evidence Video") : tr("节点证据图", "Node Evidence")}`,
                                              },
                                            ],
                                            0
                                          )
                                        }
                                        className="relative h-14 w-24 rounded-md overflow-hidden border border-slate-700 bg-slate-900 cursor-pointer group"
                                      >
                                        {isVideoEvidence ? (
                                          <>
                                            <VideoThumbnail
                                              src={node.evidenceUrl}
                                              poster={videoPoster ? resolvePublicAssetUrl(videoPoster) : undefined}
                                              alt="节点证据视频"
                                              className="h-full w-full object-cover group-hover:scale-105 transition-transform"
                                            />
                                            <div className="pointer-events-none absolute inset-0 bg-black/25 flex items-center justify-center">
                                              <div className="flex h-6 w-6 items-center justify-center rounded-full bg-blue-600/85 text-white shadow">
                                                <Play className="h-3 w-3 fill-current ml-0.5" />
                                              </div>
                                            </div>
                                          </>
                                        ) : (
                                          <img
                                            src={node.evidenceUrl}
                                            alt="节点证据"
                                            className="h-full w-full object-cover group-hover:scale-105 transition-transform"
                                          />
                                        )}
                                      </button>
                                    );
                                  })()}
                                </div>
                              )}
                            </div>
                          );
                        })}
                    </div>
                  </div>
                </div>

                {/* 右栏（7/12）：结构化研判结论（内部全部纵向排列：依据 -> 量化 -> 结论 -> 建议） */}
                <div className="md:col-span-7 h-full min-h-0 min-w-0 flex flex-col overflow-y-auto custom-scrollbar pr-0.5">
                  <AnalysisResultDetailView
                    templateId={activeRecord.templateId}
                    result={activeRecord.result}
                    markdownResult={activeRecord.markdownResult}
                    initialSixSThreshold={activeRecord.sixSThreshold}
                    compact
                  />
                </div>
              </div>
            </div>

            {/* 弹窗底部通栏单行「人工复核」Footer */}
            <div className="shrink-0 border-t border-slate-800 bg-slate-950/85 px-3.5 py-2 flex flex-wrap sm:flex-nowrap items-center gap-2">
              <span className="text-[11px] font-bold text-slate-200 flex items-center gap-1.5 shrink-0">
                <ClipboardCheck className="h-3.5 w-3.5 text-blue-400" />
                {tr("人工复核", "Manual Review")}
              </span>

              <div className="flex items-center gap-1 shrink-0">
                {(["pending", "confirmed", "false_positive", "resolved"] as ReviewStatus[]).map(
                  (st) => {
                    const active = draftReviewStatus === st;
                    const style = REVIEW_STATUS_STYLES[st];
                    return (
                      <button
                        key={st}
                        type="button"
                        onClick={() => setDraftReviewStatus(st)}
                        className={`h-7 px-2.5 rounded-lg border text-[11px] font-bold transition-all cursor-pointer ${
                          active
                            ? style.activeBtn
                            : "bg-slate-900/70 border-slate-800 text-slate-400 hover:text-slate-200"
                        }`}
                      >
                        {lang === "en" ? style.labelEn : style.label}
                      </button>
                    );
                  }
                )}
              </div>

              <input
                type="text"
                value={draftReviewNote}
                onChange={(e) => setDraftReviewNote(e.target.value)}
                placeholder={tr("填写人工复核意见、误报说明或整改责任人/进展（导出 Excel 同步）...", "Enter review comments, false-positive notes, or remediation status...")}
                className="flex-1 min-w-[160px] h-7 rounded-lg border border-slate-800 bg-slate-900/90 px-2.5 text-[11px] text-slate-200 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
              />

              {activeRecord.reviewedAt && (
                <span className="hidden lg:inline text-[10px] text-slate-500 font-mono shrink-0">
                  {formatCardTime(activeRecord.reviewedAt, lang)}
                </span>
              )}

              <button
                type="button"
                disabled={isSavingReview || !isReviewDirty}
                onClick={handleSaveReview}
                className={`h-7 px-3 rounded-lg text-[11px] font-bold flex items-center gap-1 shrink-0 transition-all ${
                  isSavingReview || !isReviewDirty
                    ? "bg-slate-800/60 text-slate-500 border border-slate-800 cursor-not-allowed"
                    : "bg-blue-600 hover:bg-blue-500 text-white shadow-sm cursor-pointer active:scale-95"
                }`}
              >
                {isSavingReview ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <Save className="h-3 w-3" />
                )}
                {tr("保存复核", "Save Review")}
              </button>
            </div>
          </div>
        </div>,
          document.body
        )}

      {/* 全屏素材预览灯箱 Modal（支持图片缩放与视频播放，挂载至 document.body 最高层级） */}
      {lightboxState &&
        typeof document !== "undefined" &&
        (() => {
          const currentMedia = lightboxState.items[lightboxState.index];
          if (!currentMedia) return null;
          const isVideo = currentMedia.type === "video";
          const isAudio = currentMedia.type === "audio";
          return createPortal(
            <div
              className="fixed inset-0 z-[9300] bg-black/90 backdrop-blur-md flex flex-col items-center justify-center p-4 animate-fade-in"
              onClick={() => setLightboxState(null)}
            >
              <div
                className="w-full max-w-5xl flex items-center justify-between mb-3 text-slate-200"
                onClick={(e) => e.stopPropagation()}
              >
                <span className="text-xs font-semibold truncate">
                  {currentMedia.caption ||
                    (isVideo
                      ? tr("视频回放预览", "Video Playback")
                      : isAudio
                        ? tr("音频采集回放", "Audio Playback")
                        : tr("现场原图预览", "Image Preview"))}
                </span>
                <div className="flex items-center gap-2">
                  {!isVideo && !isAudio && (
                    <button
                      type="button"
                      onClick={() =>
                        setLightboxState((prev) => (prev ? { ...prev, zoomed: !prev.zoomed } : null))
                      }
                      className="h-8 px-2.5 rounded-lg border border-slate-700 bg-slate-900/90 hover:bg-slate-800 text-xs font-semibold flex items-center gap-1 cursor-pointer"
                    >
                      {lightboxState.zoomed ? (
                        <>
                          <ZoomOut className="h-3.5 w-3.5" /> {tr("还原", "Reset")}
                        </>
                      ) : (
                        <>
                          <ZoomIn className="h-3.5 w-3.5" /> {tr("放大", "Zoom")}
                        </>
                      )}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setLightboxState(null)}
                    className="h-8 w-8 rounded-lg border border-slate-700 bg-slate-900/90 hover:bg-slate-800 flex items-center justify-center cursor-pointer"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>

              <div
                className="relative flex-1 w-full max-w-5xl flex items-center justify-center overflow-auto"
                onClick={(e) => e.stopPropagation()}
              >
                {lightboxState.items.length > 1 && (
                  <button
                    type="button"
                    onClick={() =>
                      setLightboxState((prev) =>
                        prev
                          ? {
                              ...prev,
                              index: (prev.index - 1 + prev.items.length) % prev.items.length,
                              zoomed: false,
                            }
                          : null
                      )
                    }
                    className="fixed left-4 top-1/2 -translate-y-1/2 h-10 w-10 rounded-full bg-slate-900/80 border border-slate-700 text-white flex items-center justify-center hover:bg-slate-800 cursor-pointer z-10"
                  >
                    <ChevronLeft className="h-5 w-5" />
                  </button>
                )}

                {isVideo ? (
                  <video
                    key={currentMedia.src}
                    src={currentMedia.src}
                    poster={currentMedia.poster}
                    controls
                    autoPlay
                    playsInline
                    className="max-h-[82vh] max-w-full rounded-xl border border-slate-800 bg-black shadow-2xl"
                  />
                ) : isAudio ? (
                  <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-slate-950 p-7 shadow-2xl">
                    <div className="mb-5 flex flex-col items-center gap-3 text-center">
                      <div className="relative flex h-16 w-16 items-center justify-center rounded-full bg-cyan-500/10 border border-cyan-500/25">
                        <Mic className="h-8 w-8 text-cyan-400" />
                      </div>
                      <div>
                        <h3 className="text-base font-bold text-slate-100">
                          {tr("音频素材回放", "Audio Asset Playback")}
                        </h3>
                        <p className="text-xs text-slate-400 mt-1">
                          {currentMedia.caption || tr("历史归档音频素材", "Archived site audio clip")}
                        </p>
                      </div>
                    </div>
                    <div className="rounded-xl bg-slate-900/80 p-3.5 border border-slate-800">
                      <audio
                        key={currentMedia.src}
                        src={currentMedia.src}
                        controls
                        autoPlay
                        style={{ colorScheme: "dark" }}
                        className="w-full"
                      />
                    </div>
                  </div>
                ) : (
                  <img
                    src={currentMedia.src}
                    alt="现场原图"
                    onClick={() =>
                      setLightboxState((prev) => (prev ? { ...prev, zoomed: !prev.zoomed } : null))
                    }
                    className={`rounded-xl border border-slate-800 shadow-2xl transition-all duration-200 cursor-zoom-in ${
                      lightboxState.zoomed
                        ? "max-w-none w-[160%] cursor-zoom-out"
                        : "max-h-[82vh] max-w-full object-contain"
                    }`}
                  />
                )}

                {lightboxState.items.length > 1 && (
                  <button
                    type="button"
                    onClick={() =>
                      setLightboxState((prev) =>
                        prev
                          ? {
                              ...prev,
                              index: (prev.index + 1) % prev.items.length,
                              zoomed: false,
                            }
                          : null
                      )
                    }
                    className="fixed right-4 top-1/2 -translate-y-1/2 h-10 w-10 rounded-full bg-slate-900/80 border border-slate-700 text-white flex items-center justify-center hover:bg-slate-800 cursor-pointer z-10"
                  >
                    <ChevronRight className="h-5 w-5" />
                  </button>
                )}
              </div>
            </div>,
            document.body
          );
        })()}

      {/* 删除二次确认弹窗（挂载至 document.body） */}
      {deleteDialog &&
        typeof document !== "undefined" &&
        createPortal(
          <div className="fixed inset-0 z-[9200] bg-black/75 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-2xl border border-slate-700 bg-[#111827] p-5 shadow-2xl space-y-4">
            <div className="flex items-start gap-3">
              <div className="h-9 w-9 rounded-xl bg-red-950/60 border border-red-800/60 text-red-400 flex items-center justify-center shrink-0">
                <AlertTriangle className="h-4.5 w-4.5" />
              </div>
              <div className="space-y-1">
                <h4 className="text-sm font-bold text-slate-100">{deleteDialog.title}</h4>
                <p className="text-xs text-slate-400 leading-relaxed">{deleteDialog.desc}</p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setDeleteDialog(null)}
                className="px-4 py-2 rounded-xl border border-slate-700 bg-slate-800 text-xs font-semibold text-slate-300 hover:text-white cursor-pointer"
              >
                {tr("取消", "Cancel")}
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-xs font-bold text-white cursor-pointer"
              >
                {tr("确认删除", "Delete")}
              </button>
            </div>
          </div>
        </div>,
          document.body
        )}

      {/* 底部轻提示 Toast（挂载至 document.body 最高层级） */}
      {toast &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            className={`fixed bottom-5 right-5 z-[9500] max-w-md rounded-xl border px-4 py-2.5 text-xs font-semibold shadow-2xl flex items-center gap-2 backdrop-blur-md ${
            toast.type === "error"
              ? "bg-red-950/90 border-red-700/70 text-red-200"
              : toast.type === "info"
                ? "bg-slate-900/95 border-slate-700 text-slate-200"
                : "bg-emerald-950/90 border-emerald-700/70 text-emerald-200"
          }`}
        >
          {toast.type === "error" ? (
            <ShieldAlert className="h-4 w-4 text-red-400 shrink-0" />
          ) : toast.type === "info" ? (
            <CheckCircle2 className="h-4 w-4 text-blue-400 shrink-0" />
          ) : (
            <ShieldCheck className="h-4 w-4 text-emerald-400 shrink-0" />
          )}
          <span className="leading-snug">{toast.text}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="ml-1 text-slate-400 hover:text-white cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>,
          document.body
        )}
    </div>
  );
};

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Sparkles } from "lucide-react";
import {
  AgentAnalysisResult,
  AgentAnalysisTrace,
  AgentNodeCall,
  AgentTemplate,
  AiWorkspaceTab,
  AnalysisHistoryItem,
  OfflineAssetItem,
  RealtimeStreamConfig,
  RecordingConfig,
  RecordingTask,
} from "../../types";
import { getStoredConfig, inferTemplateCategory, getOrderedTemplateCategories } from "../../lib/configStore";
import { useI18n, localizeTemplateCategory } from "../../lib/i18n";
import { useAdaptiveLayout } from "../../lib/useAdaptiveLayout";
import { OfflineAnalysisPanel } from "./OfflineAnalysisPanel";
import { RealtimeAnalysisPanel, RealtimeAnalysisPanelHandle } from "./RealtimeAnalysisPanel";
import { TemplateSelectorPanel } from "./TemplateSelectorPanel";
import { AgentAnalysisPanel, AgentAnalysisPanelHandle, getThinkingLogsForTemplate } from "./AgentAnalysisPanel";
import { addToHistory, MAX_HISTORY_LENGTH } from "../../utils/analysisHistory";
import {
  HISTORY_ARCHIVE_CHANGED_EVENT,
  getAllHistoryArchive,
  saveHistoryArchiveItem,
} from "../../utils/historyArchiveDb";
import { pretranslateRecordOppositeLang } from "../../utils/historyTranslation";
import { extractVideoFirstFrame } from "../../utils/videoThumbnail";
import {
  isWithinRecordingTimeRange,
  loadRecordingConfigDraft,
  normalizeRecordingConfig,
} from "../../utils/recordingConfig";
import {
  evaluateModelModalityCompatibility,
  getSelectedModelName,
} from "../../utils/modelModality";

type RealtimeStatus = "idle" | "connecting" | "ready" | "error";

const STORAGE_KEY = "ai_analysis_stream_config";
const ACTIVE_TASK_KEY = "active_recording_task";
const AUTO_CYCLE_MIN_TIMEOUT_MS = 120_000;
const DEFERRED_NEXT_CYCLE_DELAY_MS = 2000;

const getPreferredTemplate = (templates: AgentTemplate[], mode: "offline" | "realtime") =>
  templates.find((template) => template.supportedModes.includes(mode)) || templates[0];

export interface AiAnalysisWorkspaceProps {
  aiMode?: "mock" | "local" | "gemini" | "qwen";
  isVisible?: boolean;
  onActiveTaskChange?: (active: boolean) => void;
  onRealtimeStatusChange?: (status: RealtimeStatus) => void;
  onOpenFullArchive?: () => void;
  externalRestoreItem?: { item: AnalysisHistoryItem; nonce: number } | null;
  configVersion?: number;
}

export const AiAnalysisWorkspace: React.FC<AiAnalysisWorkspaceProps> = ({
  aiMode = "qwen",
  isVisible = true,
  onActiveTaskChange,
  onRealtimeStatusChange,
  onOpenFullArchive,
  externalRestoreItem = null,
  configVersion = 0,
}) => {
  const { lang, tr } = useI18n();
  const { isDesktopLayout, isPadLayout, isCompactLayout } = useAdaptiveLayout();
  const [activeTab, setActiveTab] = useState<AiWorkspaceTab>("realtime");

  // Load dynamic templates from configStore
  const configs = useMemo(() => getStoredConfig(), [configVersion]);
  const dynamicTemplates = useMemo<AgentTemplate[]>(() => {
    return configs.templates.map((tmpl) => {
      const agent = configs.agents.find((a) => a.id === tmpl.agentId);
      const sampleLib = configs.samples.find((s) => s.id === tmpl.sampleLibraryId);
      const skills = (tmpl.skillIds || [])
        .map((sid) => configs.skills.find((s) => s.id === sid))
        .filter((s): s is any => !!s);

      const nodeFlow: Omit<AgentNodeCall, "status" | "summary">[] = [];

      if (sampleLib) {
        nodeFlow.push({
          id: `node-lib-${tmpl.id}`,
          nodeName: "标准样本库加载",
          role: tmpl.type === "image" ? "执行图像特征库匹配" : "执行声学指纹比对",
          resourceType: tmpl.type === "image" ? "imageLibrary" : "audioLibrary",
          resourceName: sampleLib.name,
        });
      }

      skills.forEach((s, idx) => {
        nodeFlow.push({
          id: `node-skill-${tmpl.id}-${idx}`,
          nodeName: s.name,
          role: "执行专业认知研判",
          resourceType: "tool",
          resourceName: s.name,
        });
      });

      if (agent) {
        nodeFlow.push({
          id: `node-agent-${tmpl.id}`,
          nodeName: "决策智能体",
          role: "汇总分析并输出结论",
          resourceType: "agent",
          resourceName: agent.name,
        });
      }

      return {
        id: tmpl.id,
        name: tmpl.name,
        description: tmpl.description,
        category: inferTemplateCategory(tmpl),
        agents: agent ? [agent.name] : [],
        videoLibraries: tmpl.type === "audio" ? (sampleLib ? [sampleLib.name] : []) : [],
        imageLibraries: tmpl.type === "image" ? (sampleLib ? [sampleLib.name] : []) : [],
        audioLibraries: [],
        tools: skills.map((s) => s.name),
        supportedModes: ["offline", "realtime"],
        defaultNodeFlow:
          nodeFlow.length > 0
            ? nodeFlow
            : [
                {
                  id: `node-default-${tmpl.id}`,
                  nodeName: "通用研判节点",
                  role: "执行默认分析流程",
                  resourceType: "agent",
                  resourceName: agent?.name || "AI 引擎",
                },
              ],
        defaultSummary: tmpl.description,
      };
    });
  }, [configs]);

  const [offlineAssets, setOfflineAssets] = useState<OfflineAssetItem[]>([]);
  const [streamConfig, setStreamConfig] = useState<RealtimeStreamConfig>(() => {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (!saved) {
      return { streamUrl: "", accessToken: "" };
    }
    try {
      return JSON.parse(saved);
    } catch {
      return { streamUrl: "", accessToken: "" };
    }
  });
  const [realtimeStatus, setRealtimeStatus] = useState<RealtimeStatus>("idle");
  const [realtimeError, setRealtimeError] = useState<string | null>(null);
  const [connectVersion, setConnectVersion] = useState(0);
  const [nextTriggerTime, setNextTriggerTime] = useState<number | null>(null);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [selectedTemplate, setSelectedTemplate] = useState<AgentTemplate>(() => {
    return getPreferredTemplate(dynamicTemplates, "realtime");
  });
  const [selectedTemplateCategory, setSelectedTemplateCategory] = useState<string>("all");

  const templateCategories = useMemo(
    () => getOrderedTemplateCategories(dynamicTemplates),
    [dynamicTemplates],
  );

  const templateCategoryCounts = useMemo(() => {
    const map = new Map<string, number>();
    dynamicTemplates.forEach((t) => {
      const cat = inferTemplateCategory(t);
      map.set(cat, (map.get(cat) || 0) + 1);
    });
    return map;
  }, [dynamicTemplates]);

  const filteredWorkspaceTemplates = useMemo(() => {
    if (selectedTemplateCategory === "all") return dynamicTemplates;
    return dynamicTemplates.filter((t) => inferTemplateCategory(t) === selectedTemplateCategory);
  }, [dynamicTemplates, selectedTemplateCategory]);

  useEffect(() => {
    if (selectedTemplateCategory !== "all" && !templateCategories.includes(selectedTemplateCategory)) {
      setSelectedTemplateCategory("all");
    }
  }, [selectedTemplateCategory, templateCategories]);

  // 当运维台更新或删除模板时，同步刷新当前选中模板
  useEffect(() => {
    const fresh = dynamicTemplates.find((t) => t.id === selectedTemplate.id);
    if (fresh) {
      if (
        fresh.name !== selectedTemplate.name ||
        fresh.description !== selectedTemplate.description ||
        fresh.category !== selectedTemplate.category ||
        fresh.tools.length !== selectedTemplate.tools.length
      ) {
        setSelectedTemplate(fresh);
      }
    } else if (dynamicTemplates.length > 0) {
      setSelectedTemplate(dynamicTemplates[0]);
    }
  }, [dynamicTemplates, selectedTemplate]);

  const [pendingTemplate, setPendingTemplate] = useState<AgentTemplate | null>(null);
  const pendingTemplateRef = useRef<AgentTemplate | null>(null);
  useEffect(() => {
    pendingTemplateRef.current = pendingTemplate;
  }, [pendingTemplate]);

  const [isCapturing, setIsCapturing] = useState(false);
  const isCapturingRef = useRef(false);
  const [history, setHistory] = useState<AnalysisHistoryItem[]>([]);

  useEffect(() => {
    let active = true;
    const syncHistory = async () => {
      try {
        const list = await getAllHistoryArchive();
        if (active) setHistory(list);
      } catch (err) {
        console.error("[AiAnalysisWorkspace] 读取历史归档失败:", err);
      }
    };
    syncHistory();
    window.addEventListener(HISTORY_ARCHIVE_CHANGED_EVENT, syncHistory);
    return () => {
      active = false;
      window.removeEventListener(HISTORY_ARCHIVE_CHANGED_EVENT, syncHistory);
    };
  }, []);

  // 离线与实时独立状态域
  const [offlineState, setOfflineState] = useState({
    isAnalyzing: false,
    trace: null as AgentAnalysisTrace | null,
    result: null as AgentAnalysisResult | null,
  });

  const [realtimeState, setRealtimeState] = useState({
    isAnalyzing: false,
    trace: null as AgentAnalysisTrace | null,
    result: null as AgentAnalysisResult | null,
    captures: [] as { id: string; image: string; rect: DOMRect | null }[],
    videos: [] as { id: string; url: string; poster?: string; rect: DOMRect | null }[],
    audios: [] as { id: string; url: string; rect: DOMRect | null }[],
  });
  const realtimeIsAnalyzingRef = useRef(false);
  const realtimeIsRenderingRef = useRef(false);
  useEffect(() => {
    realtimeIsAnalyzingRef.current = realtimeState.isAnalyzing;
  }, [realtimeState.isAnalyzing]);

  const currentTrace = activeTab === "offline" ? offlineState.trace : realtimeState.trace;
  const currentResult = activeTab === "offline" ? offlineState.result : realtimeState.result;
  const currentIsAnalyzing = activeTab === "offline" ? offlineState.isAnalyzing : realtimeState.isAnalyzing;
  const offlineMappedAssets = useMemo(
    () => ({
      captures: offlineAssets
        .filter((item) => item.mimeType.startsWith("image/") || item.type === "capture")
        .map((item) => ({ id: item.id, image: item.dataUrl, rect: null })),
      videos: offlineAssets
        .filter(
          (item) =>
            item.mimeType.startsWith("video/") ||
            /\.(mp4|webm|mov|mkv|avi|flv|m4v|3gp|ogv)$/i.test(item.name || "")
        )
        .map((item) => ({ id: item.id, url: item.dataUrl, poster: item.poster, rect: null })),
      audios: offlineAssets
        .filter((item) => item.mimeType.startsWith("audio/") || item.type === "audio")
        .map((item) => ({ id: item.id, url: item.dataUrl, rect: null })),
    }),
    [offlineAssets],
  );

  const currentCaptures = activeTab === "offline" ? offlineMappedAssets.captures : realtimeState.captures;
  const currentVideos = activeTab === "offline" ? offlineMappedAssets.videos : realtimeState.videos;
  const currentAudios = activeTab === "offline" ? offlineMappedAssets.audios : realtimeState.audios;

  const assetsRef = useRef({ captures: currentCaptures, videos: currentVideos, audios: currentAudios });
  useEffect(() => {
    assetsRef.current = { captures: currentCaptures, videos: currentVideos, audios: currentAudios };
  }, [currentCaptures, currentVideos, currentAudios]);

  const assetsByModeRef = useRef({
    offline: offlineMappedAssets,
    realtime: { captures: realtimeState.captures, videos: realtimeState.videos, audios: realtimeState.audios },
  });
  useEffect(() => {
    assetsByModeRef.current = {
      offline: offlineMappedAssets,
      realtime: { captures: realtimeState.captures, videos: realtimeState.videos, audios: realtimeState.audios },
    };
  }, [offlineMappedAssets, realtimeState.captures, realtimeState.videos, realtimeState.audios]);

  const realtimePanelRef = useRef<RealtimeAnalysisPanelHandle>(null);
  const agentPanelRef = useRef<AgentAnalysisPanelHandle>(null);
  const timeoutsRef = useRef<number[]>([]);

  // 自动分析仅在当前页面会话内生效：关闭页面/浏览器或刷新后默认关闭，不再从 localStorage 自动恢复运行
  const [activeRecordingTask, setActiveRecordingTask] = useState<RecordingTask | null>(() => {
    try {
      localStorage.removeItem(ACTIVE_TASK_KEY);
    } catch {}
    return null;
  });
  const activeRecordingTaskRef = useRef<RecordingTask | null>(null);
  useEffect(() => {
    activeRecordingTaskRef.current = activeRecordingTask;
  }, [activeRecordingTask]);

  // 页面关闭 / 隐藏卸载时主动清理残留标记并停止录制，确保重新打开默认处于关闭状态
  useEffect(() => {
    const handlePageExit = () => {
      try {
        localStorage.removeItem(ACTIVE_TASK_KEY);
      } catch {}
      try {
        realtimePanelRef.current?.stopRecording();
      } catch {}
    };
    window.addEventListener("beforeunload", handlePageExit);
    window.addEventListener("pagehide", handlePageExit);
    return () => {
      window.removeEventListener("beforeunload", handlePageExit);
      window.removeEventListener("pagehide", handlePageExit);
    };
  }, []);

  const updateCurrentTrace = useCallback(
    (
      newTrace: AgentAnalysisTrace | null | ((prev: AgentAnalysisTrace | null) => AgentAnalysisTrace | null),
      targetTab?: AiWorkspaceTab,
    ) => {
      const mode = targetTab || activeTab;
      if (mode === "offline") {
        setOfflineState((prev) => ({
          ...prev,
          trace: typeof newTrace === "function" ? newTrace(prev.trace) : newTrace,
        }));
      } else {
        setRealtimeState((prev) => ({
          ...prev,
          trace: typeof newTrace === "function" ? newTrace(prev.trace) : newTrace,
        }));
      }
    },
    [activeTab],
  );

  const updateCurrentResult = useCallback(
    (newResult: AgentAnalysisResult | null, targetTab?: AiWorkspaceTab) => {
      const mode = targetTab || activeTab;
      if (mode === "offline") {
        setOfflineState((prev) => ({ ...prev, result: newResult }));
      } else {
        setRealtimeState((prev) => ({ ...prev, result: newResult }));
      }
    },
    [activeTab],
  );

  const updateCurrentIsAnalyzing = useCallback(
    (analyzing: boolean, targetTab?: AiWorkspaceTab) => {
      const mode = targetTab || activeTab;
      if (mode === "offline") {
        setOfflineState((prev) => ({ ...prev, isAnalyzing: analyzing }));
      } else {
        realtimeIsAnalyzingRef.current = analyzing;
        setRealtimeState((prev) => ({ ...prev, isAnalyzing: analyzing }));
      }
    },
    [activeTab],
  );

  const analysisMode = useMemo<"offline" | "realtime">(() => activeTab, [activeTab]);

  const canAnalyze =
    analysisMode === "realtime"
      ? realtimeStatus === "ready"
      : offlineAssets.length > 0 && selectedTemplate.supportedModes.includes("offline");

  const resolveRecordingConfig = useCallback((): RecordingConfig => {
    if (activeRecordingTask?.config) {
      return activeRecordingTask.config;
    }
    return loadRecordingConfigDraft();
  }, [activeRecordingTask]);

  const resetAnalysisState = useCallback(
    (
      targetTab?: AiWorkspaceTab,
      options: { clearAssets?: boolean; clearAnalysis?: boolean } = { clearAssets: true, clearAnalysis: true },
    ) => {
      const tabToReset = targetTab || activeTab;
      const shouldClearAnalysis = options.clearAnalysis !== false;

      if (agentPanelRef.current) {
        agentPanelRef.current.stopSimulation({ keepState: !shouldClearAnalysis });
      }

      timeoutsRef.current.forEach((timeout) => window.clearTimeout(timeout));
      timeoutsRef.current = [];

      if (tabToReset === "offline") {
        if (shouldClearAnalysis) {
          setOfflineState({
            isAnalyzing: false,
            trace: null,
            result: null,
          });
        } else {
          setOfflineState((prev) => ({ ...prev, isAnalyzing: false }));
        }
      } else {
        realtimeIsAnalyzingRef.current = false;
        realtimeIsRenderingRef.current = false;
        setRealtimeState((prev) => ({
          isAnalyzing: false,
          trace: shouldClearAnalysis ? null : prev.trace,
          result: shouldClearAnalysis ? null : prev.result,
          captures: options.clearAssets ? [] : prev.captures,
          videos: options.clearAssets ? [] : prev.videos,
          audios: options.clearAssets ? [] : prev.audios,
        }));
      }
      isCapturingRef.current = false;
      setIsCapturing(false);
    },
    [activeTab],
  );

  const cycleLaunchingRef = useRef(false);
  const cycleStartedAtRef = useRef<number | null>(null);
  const nextScheduledTriggerAtRef = useRef<number | null>(null);
  const deferredTriggerPendingRef = useRef(false);
  const deferredLaunchAtRef = useRef<number | null>(null);

  const handleStopRecordingTask = useCallback(
    (
      options: {
        clearAssets?: boolean;
        clearAnalysis?: boolean;
        keepRunningAnalysis?: boolean;
      } = { clearAssets: true, clearAnalysis: true },
    ) => {
      activeRecordingTaskRef.current = null;
      setActiveRecordingTask(null);
      localStorage.removeItem(ACTIVE_TASK_KEY);

      setNextTriggerTime(null);
      setCountdown(null);
      nextScheduledTriggerAtRef.current = null;
      deferredTriggerPendingRef.current = false;
      deferredLaunchAtRef.current = null;
      cycleStartedAtRef.current = null;

      if (options.keepRunningAnalysis) {
        // 停止后续周期自动触发，保留当前工作区素材并让正在进行的 AI 分析自然处理完毕
        if (isCapturingRef.current || cycleLaunchingRef.current) {
          timeoutsRef.current.forEach((timeout) => window.clearTimeout(timeout));
          timeoutsRef.current = [];
          if (realtimePanelRef.current) {
            realtimePanelRef.current.stopRecording();
          }
          isCapturingRef.current = false;
          cycleLaunchingRef.current = false;
          setIsCapturing(false);
        }
        return;
      }

      cycleLaunchingRef.current = false;
      setPendingTemplate(null);
      resetAnalysisState("realtime", options);

      if (realtimePanelRef.current) {
        realtimePanelRef.current.stopRecording();
      }
    },
    [resetAnalysisState],
  );

  const handleStartRecordingTask = useCallback(() => {
    if (realtimeStatus !== "ready") return;
    const config = loadRecordingConfigDraft();

    const newTask: RecordingTask = {
      id: Math.random().toString(36).substr(2, 9),
      config,
      status: "active",
      startedAt: new Date().toISOString(),
    };

    nextScheduledTriggerAtRef.current = null;
    deferredTriggerPendingRef.current = false;
    deferredLaunchAtRef.current = null;
    setActiveRecordingTask(newTask);

    const interval = config.triggerInterval * 1000;
    const next = new Date(newTask.startedAt).getTime() + interval;
    setNextTriggerTime(next);
  }, [realtimeStatus]);

  useEffect(() => {
    timeoutsRef.current.forEach((timeout) => window.clearTimeout(timeout));
    timeoutsRef.current = [];

    if (activeTab === "offline") {
      if (activeRecordingTask) {
        handleStopRecordingTask({ clearAssets: false, clearAnalysis: false });
      }
      // 切换至离线模式会卸载实时播放器，及时重置状态避免切回时残留虚假「监控已就绪」
      setRealtimeStatus("idle");
      setRealtimeError(null);
      onRealtimeStatusChange?.("idle");
    }

    isCapturingRef.current = false;
    setIsCapturing(false);
  }, [activeTab]);

  const handleCaptureOnly = useCallback(
    async (force = false) => {
      if (!activeRecordingTask && !force) return;

      isCapturingRef.current = true;
      setIsCapturing(true);

      try {
        if (activeTab === "realtime" && realtimePanelRef.current) {
          const recordingConfig = resolveRecordingConfig();
          const rect = realtimePanelRef.current.getContainerRect();

          if (recordingConfig.imageCaptureEnabled) {
            try {
              const image = await realtimePanelRef.current.captureScreenshot();
              if (image && typeof image === "string" && image.length > 0) {
                setRealtimeState((prev) => ({
                  ...prev,
                  captures: [...prev.captures, { id: `cap_${Date.now()}`, image, rect }],
                }));
              }
            } catch (err) {
              console.error("[AiWorkspace] Image capture failed:", err);
            }
          }

          if ((recordingConfig.videoEnabled || recordingConfig.audioEnabled) && recordingConfig.duration > 0) {
            await new Promise<void>((resolve, reject) => {
              const startTimeout = window.setTimeout(async () => {
                try {
                  if (!realtimePanelRef.current || (!activeRecordingTaskRef.current && !force)) {
                    resolve();
                    return;
                  }

                  if (recordingConfig.videoEnabled) {
                    await realtimePanelRef.current.startRecording({
                      video: true,
                      audio: false,
                      duration: recordingConfig.duration,
                    });

                    await new Promise((r) => {
                      const videoStopTimeout = window.setTimeout(async () => {
                        try {
                          if (realtimePanelRef.current && (activeRecordingTaskRef.current || force)) {
                            const videoUrl = await realtimePanelRef.current.stopRecording();
                            if (videoUrl) {
                              const vidId = `vid_${Date.now()}`;
                              setRealtimeState((prev) => ({
                                ...prev,
                                videos: [...prev.videos, { id: vidId, url: videoUrl, rect }],
                              }));
                              extractVideoFirstFrame(videoUrl, 640).then((poster) => {
                                if (!poster) return;
                                setRealtimeState((prev) => ({
                                  ...prev,
                                  videos: prev.videos.map((v) =>
                                    v.id === vidId && !v.poster ? { ...v, poster } : v
                                  ),
                                }));
                              });
                            }
                          }
                        } catch (e) {
                          console.error("[AiWorkspace] Video recording stop failed:", e);
                        }
                        r(null);
                      }, recordingConfig.duration * 1000 + 500);
                      timeoutsRef.current.push(videoStopTimeout);
                    });
                  }

                  if (recordingConfig.audioEnabled && (activeRecordingTaskRef.current || force)) {
                    await realtimePanelRef.current.startRecording({
                      video: false,
                      audio: true,
                      duration: recordingConfig.duration,
                    });

                    const audioStopTimeout = window.setTimeout(async () => {
                      try {
                        if (realtimePanelRef.current && (activeRecordingTaskRef.current || force)) {
                          const audioUrl = await realtimePanelRef.current.stopRecording();
                          if (audioUrl) {
                            setRealtimeState((prev) => ({
                              ...prev,
                              audios: [...prev.audios, { id: `aud_${Date.now()}`, url: audioUrl, rect }],
                            }));
                          }
                        }
                      } catch (e) {
                        console.error("[AiWorkspace] Audio recording stop failed:", e);
                      }
                      resolve();
                    }, recordingConfig.duration * 1000 + 500);
                    timeoutsRef.current.push(audioStopTimeout);
                  } else {
                    resolve();
                  }
                } catch (err) {
                  reject(err);
                }
              }, 300);
              timeoutsRef.current.push(startTimeout);
            });
          }
        }
      } catch (err) {
        console.error("[AiWorkspace] Auto capture cycle failed:", err);
      } finally {
        isCapturingRef.current = false;
        setIsCapturing(false);
      }
    },
    [activeTab, resolveRecordingConfig, activeRecordingTask],
  );

  const getActiveModalityIssue = useCallback(
    (overrideModalities?: { hasImage: boolean; hasVideo: boolean; hasAudio: boolean; hasDocument?: boolean }) => {
      if (overrideModalities) {
        return evaluateModelModalityCompatibility({
          aiMode,
          modelName: getSelectedModelName(),
          hasImage: overrideModalities.hasImage,
          hasVideo: overrideModalities.hasVideo,
          hasAudio: overrideModalities.hasAudio,
          hasDocument: overrideModalities.hasDocument,
          tr,
        });
      }

      if (activeTab === "offline") {
        const hasImage = offlineAssets.some((a) => a.mimeType.startsWith("image/"));
        const hasVideo = offlineAssets.some(
          (a) => a.mimeType.startsWith("video/") || /\.(mp4|webm|mov|mkv|avi|flv|m4v|3gp|ogv)$/i.test(a.name || ""),
        );
        const hasAudio = offlineAssets.some((a) => a.mimeType.startsWith("audio/") || a.type === "audio");
        const hasDocument = offlineAssets.some(
          (a) => !a.mimeType.startsWith("image/") && !a.mimeType.startsWith("video/") && !a.mimeType.startsWith("audio/"),
        );
        return evaluateModelModalityCompatibility({
          aiMode,
          modelName: getSelectedModelName(),
          hasImage,
          hasVideo,
          hasAudio,
          hasDocument,
          tr,
        });
      }

      const { captures, videos, audios } = assetsRef.current;
      return evaluateModelModalityCompatibility({
        aiMode,
        modelName: getSelectedModelName(),
        hasImage: captures.length > 0,
        hasVideo: videos.length > 0,
        hasAudio: audios.length > 0,
        tr,
      });
    },
    [aiMode, activeTab, offlineAssets, tr],
  );

  const handleStartAnalysisOnly = useCallback(
    (force = false) => {
      if (!activeRecordingTaskRef.current && !force) return;

      // 模型与当前素材模态不兼容（需要更换模型）时，立刻停下来，绝不继续执行分析
      const modalityIssue = getActiveModalityIssue();
      if (modalityIssue) {
        console.warn("[AiWorkspace] Halting analysis due to model modality mismatch:", modalityIssue.message);
        if (activeRecordingTaskRef.current) {
          handleStopRecordingTask({ clearAssets: false, clearAnalysis: true });
        } else {
          updateCurrentIsAnalyzing(false);
        }
        return;
      }

      try {
        updateCurrentIsAnalyzing(true);
        updateCurrentResult(null);
        updateCurrentTrace(null);
        if (agentPanelRef.current) {
          agentPanelRef.current.startSimulation(false);
        } else {
          updateCurrentIsAnalyzing(false);
        }
      } catch (err) {
        console.error("[AiWorkspace] AI Analysis trigger failed:", err);
        updateCurrentIsAnalyzing(false);
      }
    },
    [getActiveModalityIssue, handleStopRecordingTask, updateCurrentIsAnalyzing, updateCurrentResult, updateCurrentTrace],
  );

  const handleCaptureAndStart = useCallback(
    async (force = false) => {
      await handleCaptureOnly(force);
      await new Promise((resolve) => setTimeout(resolve, 300));
      handleStartAnalysisOnly(force);
    },
    [handleCaptureOnly, handleStartAnalysisOnly],
  );

  const handleManualStart = useCallback(() => {
    if (getActiveModalityIssue()) {
      updateCurrentIsAnalyzing(false);
      return;
    }

    if (activeTab === "offline") {
      if (!canAnalyze || currentIsAnalyzing) return;

      if (agentPanelRef.current) {
        updateCurrentIsAnalyzing(true);
        updateCurrentResult(null);
        updateCurrentTrace(null);
        agentPanelRef.current.startSimulation(true);
      }
    } else {
      handleStartAnalysisOnly(true);
    }
  }, [
    activeTab,
    canAnalyze,
    currentIsAnalyzing,
    getActiveModalityIssue,
    handleStartAnalysisOnly,
    updateCurrentIsAnalyzing,
    updateCurrentResult,
    updateCurrentTrace,
  ]);

  const handleSaveRecordingTask = useCallback(
    (rawConfig: RecordingConfig) => {
      if (realtimeStatus !== "ready") return;
      const { config } = normalizeRecordingConfig(rawConfig);
      const isNew = !activeRecordingTask;
      const newTask: RecordingTask = {
        id: activeRecordingTask?.id || Math.random().toString(36).substr(2, 9),
        config,
        status: "active",
        startedAt: activeRecordingTask?.startedAt || new Date().toISOString(),
      };

      if (isNew) {
        nextScheduledTriggerAtRef.current = null;
        deferredTriggerPendingRef.current = false;
        deferredLaunchAtRef.current = null;
      }

      setActiveRecordingTask(newTask);

      if (isNew) {
        const interval = config.triggerInterval * 1000;
        const next = new Date(newTask.startedAt).getTime() + interval;
        setNextTriggerTime(next);
      }
    },
    [activeRecordingTask, realtimeStatus],
  );

  // 自动分析触发循环（到点顺延：上一轮未响应完成绝不打断清空，等归档完毕后再进入下一轮 + 单轮超时兜底）
  useEffect(() => {
    if (!activeRecordingTask) {
      setNextTriggerTime(null);
      setCountdown(null);
      nextScheduledTriggerAtRef.current = null;
      deferredTriggerPendingRef.current = false;
      deferredLaunchAtRef.current = null;
      cycleStartedAtRef.current = null;
      return;
    }

    const interval = Math.max(5, activeRecordingTask.config.triggerInterval) * 1000;
    const captureBudgetSec =
      (activeRecordingTask.config.videoEnabled ? activeRecordingTask.config.duration : 0) +
      (activeRecordingTask.config.audioEnabled ? activeRecordingTask.config.duration : 0);
    const roundTimeoutMs = Math.max(AUTO_CYCLE_MIN_TIMEOUT_MS, (captureBudgetSec + 90) * 1000);

    if (nextScheduledTriggerAtRef.current === null) {
      nextScheduledTriggerAtRef.current = Date.now();
    }

    const launchCycle = (now: number) => {
      cycleLaunchingRef.current = true;
      cycleStartedAtRef.current = now;
      deferredTriggerPendingRef.current = false;
      deferredLaunchAtRef.current = null;

      const nextTarget = now + interval;
      nextScheduledTriggerAtRef.current = nextTarget;
      setNextTriggerTime(nextTarget);
      setCountdown(Math.max(0, Math.ceil(interval / 1000)));

      try {
        if (pendingTemplateRef.current) {
          setSelectedTemplate(pendingTemplateRef.current);
          setPendingTemplate(null);
        }

        resetAnalysisState("realtime");

        const runCycle = async () => {
          try {
            if (!activeRecordingTaskRef.current) return;
            await handleCaptureOnly();
            await new Promise((resolve) => setTimeout(resolve, 300));
            if (!activeRecordingTaskRef.current) return;

            const modalityIssue = getActiveModalityIssue();
            if (modalityIssue) {
              console.warn("[AiWorkspace] Stopping auto-analysis due to model modality mismatch:", modalityIssue.message);
              handleStopRecordingTask({ clearAssets: false, clearAnalysis: true });
              return;
            }

            handleStartAnalysisOnly();
          } catch (err) {
            console.error("[AiWorkspace] Auto cycle execution failed:", err);
          } finally {
            cycleLaunchingRef.current = false;
          }
        };

        runCycle();
      } catch (err) {
        cycleLaunchingRef.current = false;
        cycleStartedAtRef.current = null;
        console.error("[AiWorkspace] Reset or Cycle start failed:", err);
      }
    };

    const updateTimer = () => {
      if (!activeRecordingTaskRef.current) return;

      const now = Date.now();
      const config = activeRecordingTask.config;
      const isWithinRange = isWithinRecordingTimeRange(config.timeRange, new Date(now));
      const isBusy =
        cycleLaunchingRef.current ||
        isCapturingRef.current ||
        realtimeIsAnalyzingRef.current ||
        realtimeIsRenderingRef.current;

      if (!isBusy) {
        cycleStartedAtRef.current = null;
      } else if (cycleStartedAtRef.current === null) {
        cycleStartedAtRef.current = now;
      }

      if (!isWithinRange) {
        deferredTriggerPendingRef.current = false;
        deferredLaunchAtRef.current = null;
        setCountdown(-1);
        return;
      }

      // 单轮超时保护：避免网络或接口异常卡死导致整个自动巡检永久阻塞
      if (isBusy && cycleStartedAtRef.current !== null && now - cycleStartedAtRef.current >= roundTimeoutMs) {
        console.warn(
          `[AiWorkspace] Auto-analysis cycle timed out after ${Math.round(roundTimeoutMs / 1000)}s; resetting and starting next cycle.`,
        );
        cycleLaunchingRef.current = false;
        cycleStartedAtRef.current = null;
        deferredTriggerPendingRef.current = false;
        deferredLaunchAtRef.current = null;
        launchCycle(now);
        return;
      }

      // 之前已到点但上一轮未结束：继续等待直至上一轮完成并归档，再短暂缓冲后进入下一轮
      if (deferredTriggerPendingRef.current) {
        if (isBusy) {
          setCountdown(-2);
          return;
        }
        if (deferredLaunchAtRef.current === null) {
          deferredLaunchAtRef.current = now + DEFERRED_NEXT_CYCLE_DELAY_MS;
          setNextTriggerTime(deferredLaunchAtRef.current);
          setCountdown(Math.max(1, Math.ceil(DEFERRED_NEXT_CYCLE_DELAY_MS / 1000)));
          return;
        }
        if (now < deferredLaunchAtRef.current) {
          setCountdown(Math.max(1, Math.ceil((deferredLaunchAtRef.current - now) / 1000)));
          return;
        }
        launchCycle(now);
        return;
      }

      const targetTime = nextScheduledTriggerAtRef.current ?? now;
      setNextTriggerTime(targetTime);

      if (now >= targetTime) {
        if (isBusy) {
          // 到点顺延：保留当前未完成的分析任务直至其完成并写入归档
          deferredTriggerPendingRef.current = true;
          deferredLaunchAtRef.current = null;
          setCountdown(-2);
          return;
        }
        launchCycle(now);
        return;
      }

      const diff = Math.max(0, Math.ceil((targetTime - now) / 1000));
      setCountdown(diff);
    };

    const timer = setInterval(updateTimer, 500);
    updateTimer();

    return () => clearInterval(timer);
  }, [
    activeRecordingTask,
    getActiveModalityIssue,
    handleCaptureOnly,
    handleStartAnalysisOnly,
    handleStopRecordingTask,
    resetAnalysisState,
  ]);

  useEffect(() => {
    if (!currentIsAnalyzing && pendingTemplate && !activeRecordingTask) {
      setSelectedTemplate(pendingTemplate);
      setPendingTemplate(null);
    }
  }, [currentIsAnalyzing, pendingTemplate, activeRecordingTask]);

  useEffect(() => {
    if (onActiveTaskChange) {
      onActiveTaskChange(!!activeRecordingTask);
    }
  }, [activeRecordingTask, onActiveTaskChange]);

  useEffect(() => {
    return () => {
      localStorage.removeItem(ACTIVE_TASK_KEY);
      if (onActiveTaskChange) {
        onActiveTaskChange(false);
      }
      if (realtimePanelRef.current) {
        try {
          realtimePanelRef.current.stopRecording();
        } catch (e) {
          console.error("Failed to stop recording on unmount:", e);
        }
      }
      timeoutsRef.current.forEach((timeout) => window.clearTimeout(timeout));
    };
  }, [onActiveTaskChange]);

  const handleAddAsset = useCallback((asset: OfflineAssetItem) => {
    setOfflineAssets((prev) => [asset, ...prev]);
  }, []);

  const handleRemoveAsset = useCallback((assetId: string) => {
    setOfflineAssets((prev) => prev.filter((asset) => asset.id !== assetId));
  }, []);

  const handleSelectTemplate = useCallback(
    (template: AgentTemplate) => {
      if (activeRecordingTask || currentIsAnalyzing) {
        if (template.id === selectedTemplate.id) {
          setPendingTemplate(null);
        } else {
          setPendingTemplate(template);
        }
      } else {
        setSelectedTemplate(template);
        setPendingTemplate(null);
      }
    },
    [activeRecordingTask, currentIsAnalyzing, selectedTemplate.id],
  );

  const handleSelectTemplateCategory = useCallback(
    (category: string) => {
      if (category === selectedTemplateCategory) return;
      setSelectedTemplateCategory(category);
      const nextList =
        category === "all"
          ? dynamicTemplates
          : dynamicTemplates.filter((t) => inferTemplateCategory(t) === category);
      if (nextList.length > 0) {
        handleSelectTemplate(nextList[0]);
      }
    },
    [selectedTemplateCategory, dynamicTemplates, handleSelectTemplate],
  );

  const handleStatusChange = useCallback(
    (status: RealtimeStatus, error?: string | null) => {
      setRealtimeStatus(status);
      setRealtimeError(error || null);
      onRealtimeStatusChange?.(status);
    },
    [onRealtimeStatusChange],
  );

  const triggerRealtimeConnect = useCallback(() => {
    updateCurrentTrace(null);
    updateCurrentResult(null);
    setConnectVersion((prev) => prev + 1);
  }, [updateCurrentTrace, updateCurrentResult]);

  const handleManualCapture = useCallback((image: string, rect: DOMRect | null) => {
    setRealtimeState((prev) => ({
      ...prev,
      captures: [...prev.captures, { id: `cap_${Date.now()}`, image, rect }],
    }));
  }, []);

  const handleManualVideo = useCallback((url: string, rect: DOMRect | null) => {
    const vidId = `vid_${Date.now()}`;
    setRealtimeState((prev) => ({
      ...prev,
      videos: [...prev.videos, { id: vidId, url, rect }],
    }));
    extractVideoFirstFrame(url, 640).then((poster) => {
      if (!poster) return;
      setRealtimeState((prev) => ({
        ...prev,
        videos: prev.videos.map((v) => (v.id === vidId && !v.poster ? { ...v, poster } : v)),
      }));
    });
  }, []);

  const handleManualAudio = useCallback((url: string, rect: DOMRect | null) => {
    setRealtimeState((prev) => ({
      ...prev,
      audios: [...prev.audios, { id: `aud_${Date.now()}`, url, rect }],
    }));
  }, []);

  const handleRestoreHistory = useCallback(
    (item: AnalysisHistoryItem) => {
      resetAnalysisState();

      setActiveTab(item.mode);
      const template = dynamicTemplates.find((t) => t.id === item.templateId);
      if (template) {
        setSelectedTemplate(template);
        setPendingTemplate(null);
      }

      if (item.mode === "offline") {
        setOfflineState({
          isAnalyzing: false,
          trace: item.trace,
          result: item.result,
        });

        const restoredAssets: OfflineAssetItem[] = [];

        (item.captures || []).forEach((cap) => {
          restoredAssets.push({
            id: cap.id,
            type: "capture",
            name: `图片素材_${cap.id.split("_")[1] || "restore"}.jpg`,
            mimeType: "image/jpeg",
            dataUrl: cap.image,
            createdAt: new Date(item.timestamp).toISOString(),
            sourceLabel: "历史恢复-图片",
          });
        });

        (item.videos || []).forEach((vid) => {
          restoredAssets.push({
            id: vid.id,
            type: "upload",
            name: `视频素材_${vid.id.split("_")[1] || "restore"}.mp4`,
            mimeType: "video/mp4",
            dataUrl: vid.url,
            poster: vid.poster || (!item.captures?.length ? item.thumbnail : undefined),
            createdAt: new Date(item.timestamp).toISOString(),
            sourceLabel: "历史恢复-视频",
          });
        });

        (item.audios || []).forEach((aud) => {
          restoredAssets.push({
            id: aud.id,
            type: "audio",
            name: `音频素材_${aud.id.split("_")[1] || "restore"}.wav`,
            mimeType: "audio/wav",
            dataUrl: aud.url,
            createdAt: new Date(item.timestamp).toISOString(),
            sourceLabel: "历史恢复-音频",
          });
        });

        setOfflineAssets(restoredAssets);
      } else {
        realtimeIsAnalyzingRef.current = false;
        realtimeIsRenderingRef.current = false;
        setRealtimeState({
          isAnalyzing: false,
          trace: item.trace,
          result: item.result,
          captures: item.captures,
          videos: item.videos,
          audios: item.audios,
        });
      }

      if (agentPanelRef.current) {
        agentPanelRef.current.stopSimulation();
      }
    },
    [resetAnalysisState, dynamicTemplates],
  );

  const handleSimulationComplete = useCallback(
    (simResult: AgentAnalysisResult, simTrace: AgentAnalysisTrace, dynamicThinkingLogs?: string[]) => {
      // 严格按本次任务发起时的所属模式（simTrace.mode）回写状态与归档，
      // 避免离线分析运行期间切换到实时分析（或反之）导致结果串台
      const targetMode: AiWorkspaceTab =
        simTrace.mode === "offline" || simTrace.mode === "realtime" ? simTrace.mode : activeTab;

      updateCurrentIsAnalyzing(false, targetMode);
      updateCurrentResult(simResult, targetMode);
      updateCurrentTrace(simTrace, targetMode);

      const now = Date.now();
      const startedTs = simTrace.startedAt ? Date.parse(simTrace.startedAt) : NaN;
      const durationMs =
        !Number.isNaN(startedTs) && now >= startedTs && now - startedTs < 3600_000
          ? now - startedTs
          : undefined;
      const currentModel =
        localStorage.getItem("selected_qwen_model") ||
        localStorage.getItem("ai_model_name") ||
        "qwen4-max";
      const modeAssets = assetsByModeRef.current[targetMode];
      const resolvedTemplateId = simTrace.templateId || selectedTemplate.id;
      const resolvedTemplateName = simTrace.templateName || selectedTemplate.name;

      const newItem: AnalysisHistoryItem = {
        id: simTrace.id,
        timestamp: now,
        templateId: resolvedTemplateId,
        templateName: resolvedTemplateName,
        mode: targetMode,
        captures: [...modeAssets.captures],
        videos: [...modeAssets.videos],
        audios: [...modeAssets.audios],
        trace: simTrace,
        result: simResult,
        thinkingLogs:
          dynamicThinkingLogs && dynamicThinkingLogs.length > 0
            ? dynamicThinkingLogs
            : getThinkingLogsForTemplate(resolvedTemplateId),
        thinkingStep: 4,
        modelName: currentModel,
        durationMs,
        sixSThreshold: simResult.sixSData?.threshold,
        reviewStatus: "pending",
        reviewNote: "",
      };

      setHistory((prev) => addToHistory(prev, newItem));
      saveHistoryArchiveItem(newItem).catch((err) => {
        console.error("[AiAnalysisWorkspace] 保存历史归档失败:", err);
      });
      // 后台静默预生成另一语言译文缓存，后续切换中/英文 0ms 秒显
      pretranslateRecordOppositeLang(newItem, lang);
    },
    [selectedTemplate, activeTab, lang, updateCurrentIsAnalyzing, updateCurrentResult, updateCurrentTrace],
  );

  const handleSimulationError = useCallback(
    (mode: AiWorkspaceTab) => {
      if (mode === "realtime") {
        realtimeIsRenderingRef.current = false;
      }
      updateCurrentIsAnalyzing(false, mode);
    },
    [updateCurrentIsAnalyzing],
  );

  const handleConclusionRenderingChange = useCallback((rendering: boolean, mode: AiWorkspaceTab) => {
    if (mode === "realtime") {
      realtimeIsRenderingRef.current = rendering;
    }
  }, []);

  // 支持从「历史归档」页面一键回填记录到工作台
  useEffect(() => {
    if (!externalRestoreItem?.item) return;
    handleRestoreHistory(externalRestoreItem.item);
  }, [externalRestoreItem?.nonce]);

  const handleRemoveCapture = useCallback(
    (id: string) => {
      if (activeTab === "offline") {
        setOfflineAssets((prev) => prev.filter((item) => item.id !== id));
      } else {
        setRealtimeState((prev) => ({
          ...prev,
          captures: prev.captures.filter((item) => item.id !== id),
        }));
      }
    },
    [activeTab],
  );

  const handleRemoveVideo = useCallback(
    (id: string) => {
      if (activeTab === "offline") {
        setOfflineAssets((prev) => prev.filter((item) => item.id !== id));
      } else {
        setRealtimeState((prev) => ({
          ...prev,
          videos: prev.videos.filter((item) => item.id !== id),
        }));
      }
    },
    [activeTab],
  );

  const handleRemoveAudio = useCallback(
    (id: string) => {
      if (activeTab === "offline") {
        setOfflineAssets((prev) => prev.filter((item) => item.id !== id));
      } else {
        setRealtimeState((prev) => ({
          ...prev,
          audios: prev.audios.filter((item) => item.id !== id),
        }));
      }
    },
    [activeTab],
  );

  const isBusy = !!activeRecordingTask || currentIsAnalyzing;

  const mediaPanelNode =
    activeTab === "offline" ? (
      <OfflineAnalysisPanel
        assets={offlineAssets}
        activeTab={activeTab}
        onTabChange={setActiveTab}
        onAddAsset={handleAddAsset}
        onRemoveAsset={handleRemoveAsset}
      />
    ) : (
      <RealtimeAnalysisPanel
        ref={realtimePanelRef}
        config={streamConfig}
        status={realtimeStatus}
        error={realtimeError}
        connectVersion={connectVersion}
        activeTab={activeTab}
        aiMode={aiMode}
        isVisible={isVisible && activeTab === "realtime"}
        activeRecordingTask={activeRecordingTask}
        nextTriggerTime={nextTriggerTime}
        countdown={countdown}
        onTabChange={setActiveTab}
        onConfigChange={setStreamConfig}
        onStatusChange={handleStatusChange}
        onConnect={triggerRealtimeConnect}
        onSaveRecordingTask={handleSaveRecordingTask}
        onStopRecordingTask={handleStopRecordingTask}
        onManualCapture={handleManualCapture}
        onManualVideo={handleManualVideo}
        onManualAudio={handleManualAudio}
      />
    );

  const agentPanelNode = (
    <AgentAnalysisPanel
      ref={agentPanelRef}
      activeTab={activeTab}
      aiMode={aiMode}
      selectedTemplate={selectedTemplate}
      offlineAssets={offlineAssets}
      realtimeStatus={realtimeStatus}
      isAnalyzing={currentIsAnalyzing}
      isCapturing={isCapturing}
      trace={currentTrace}
      result={currentResult}
      activeRecordingTask={activeRecordingTask}
      onStartRecordingTask={handleStartRecordingTask}
      onStopRecordingTask={handleStopRecordingTask}
      onReset={resetAnalysisState}
      onStartAnalysis={handleManualStart}
      captures={currentCaptures}
      videos={currentVideos}
      audios={currentAudios}
      onRemoveCapture={handleRemoveCapture}
      onRemoveVideo={handleRemoveVideo}
      onRemoveAudio={handleRemoveAudio}
      nextTriggerTime={nextTriggerTime}
      countdown={countdown}
      onSimulationComplete={handleSimulationComplete}
      onSimulationError={handleSimulationError}
      onConclusionRenderingChange={handleConclusionRenderingChange}
      history={history.slice(0, MAX_HISTORY_LENGTH)}
      totalArchiveCount={history.length}
      onRestoreHistory={handleRestoreHistory}
      onOpenFullArchive={onOpenFullArchive}
      // 已有独立「历史归档」页面，暂隐藏快捷历史按钮（保留组件内按钮与抽屉代码，需要时改回 false / isPadLayout 即可恢复）
      hideHistoryButton={true}
    />
  );

  // ===================== 1. 桌面 Web 端：完整保留原版左侧展示方案 =====================
  if (isDesktopLayout) {
    return (
      <div className="flex h-full flex-col gap-6 lg:flex-row lg:items-stretch">
        <div className="flex flex-col gap-5 lg:h-full lg:w-[calc(60%-12px)] overflow-y-auto pr-1 custom-scrollbar">
          {/* 上半部分：实时监控 / 离线素材准备面板 */}
          <div className="flex-grow flex flex-col rounded-2xl border border-slate-800 bg-[#111827] p-4 shadow-lg min-h-[420px]">
            {mediaPanelNode}
          </div>

          {/* 下半部分：分析模版选择大卡片轮播 + 业务分类切换 */}
          <div className="flex flex-col shrink-0 rounded-2xl border border-slate-800 bg-[#111827] p-4 shadow-lg">
            <div className="mb-3.5 shrink-0 flex flex-wrap items-center justify-between gap-2.5">
              <div className="min-w-0">
                <h2 className="text-base font-bold text-slate-100 flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-blue-400" />
                  {tr("分析模版选择", "Analysis Template Selection")}
                </h2>
                <p className="mt-0.5 text-xs text-slate-400">
                  {tr(
                    "根据业务场景选择合适的 AI Agent 模版，模版预设了不同的分析能力和工具链。",
                    "Select an AI Agent template tailored to your scenario with preset tools and workflows.",
                  )}
                </p>
              </div>

              {templateCategories.length > 1 && (
                <div className="flex flex-wrap items-center gap-1 rounded-xl border border-slate-800/90 bg-slate-950/60 p-1">
                  <button
                    type="button"
                    onClick={() => handleSelectTemplateCategory("all")}
                    className={`h-7 px-2.5 rounded-lg text-[11px] font-bold flex items-center gap-1 transition-all cursor-pointer ${
                      selectedTemplateCategory === "all"
                        ? "bg-blue-600 text-white shadow-xs"
                        : "text-slate-400 hover:text-slate-200 hover:bg-slate-800/70"
                    }`}
                  >
                    <span>{tr("全部", "All")}</span>
                    <span className={`font-mono text-[10px] ${selectedTemplateCategory === "all" ? "text-blue-100" : "text-slate-500"}`}>
                      {dynamicTemplates.length}
                    </span>
                  </button>
                  {templateCategories.map((cat) => {
                    const active = selectedTemplateCategory === cat;
                    const count = templateCategoryCounts.get(cat) || 0;
                    return (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => handleSelectTemplateCategory(cat)}
                        className={`h-7 px-2.5 rounded-lg text-[11px] font-bold flex items-center gap-1 transition-all cursor-pointer ${
                          active
                            ? "bg-blue-600 text-white shadow-xs"
                            : "text-slate-400 hover:text-slate-200 hover:bg-slate-800/70"
                        }`}
                      >
                        <span>{localizeTemplateCategory(lang, cat)}</span>
                        <span className={`font-mono text-[10px] ${active ? "text-blue-100" : "text-slate-500"}`}>
                          {count}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <TemplateSelectorPanel
              templates={filteredWorkspaceTemplates}
              selectedTemplateId={selectedTemplate?.id || ""}
              pendingTemplateId={pendingTemplate?.id}
              isBusy={isBusy}
              onSelectTemplate={handleSelectTemplate}
              categoryKey={selectedTemplateCategory}
            />
          </div>
        </div>

        {/* 右侧：Agent 分析面板 */}
        <div className="h-full lg:w-[calc(40%-12px)]">{agentPanelNode}</div>
      </div>
    );
  }

  // ===================== 2. Pad / Compact 端：平板 68%/32% 紧凑分屏与窄屏堆叠 =====================
  return (
    <div
      className={
        isCompactLayout
          ? "flex w-full flex-col gap-3 pb-3"
          : "flex h-full w-full flex-row items-stretch gap-3 overflow-hidden select-none"
      }
    >
      <div
        className={
          isCompactLayout
            ? "flex w-full flex-col gap-3"
            : "flex w-[60%] flex-col gap-3 overflow-hidden"
        }
      >
        <div
          className={`rounded-2xl border border-slate-800/80 bg-[#111827] shadow-lg flex flex-col overflow-hidden p-3 ${
            isCompactLayout ? "min-h-[380px]" : "flex-[68] min-h-0"
          }`}
        >
          {mediaPanelNode}
        </div>

        <div
          className={`rounded-2xl border border-slate-800 bg-[#111827] shadow-lg flex flex-col overflow-hidden ${
            isCompactLayout
              ? "h-[195px] shrink-0 px-3 py-2.5"
              : "flex-[32] min-h-[170px] max-h-[210px] px-3.5 py-2.5"
          }`}
        >
          <TemplateSelectorPanel
            templates={filteredWorkspaceTemplates}
            selectedTemplateId={selectedTemplate?.id || ""}
            pendingTemplateId={pendingTemplate?.id}
            isBusy={isBusy}
            onSelectTemplate={handleSelectTemplate}
            categories={templateCategories}
            selectedCategory={selectedTemplateCategory}
            onSelectCategory={handleSelectTemplateCategory}
            categoryKey={selectedTemplateCategory}
          />
        </div>
      </div>

      <div
        className={
          isCompactLayout
            ? "w-full min-h-[540px] rounded-2xl border border-slate-800 bg-[#111827] shadow-lg overflow-hidden flex flex-col"
            : "w-[40%] h-full overflow-hidden rounded-2xl border border-slate-800 bg-[#111827] shadow-lg"
        }
      >
        {agentPanelNode}
      </div>
    </div>
  );
};

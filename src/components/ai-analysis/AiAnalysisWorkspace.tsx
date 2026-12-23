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
import { getStoredConfig } from "../../lib/configStore";
import { useI18n } from "../../lib/i18n";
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

type RealtimeStatus = "idle" | "connecting" | "ready" | "error";

const STORAGE_KEY = "ai_analysis_stream_config";
const ACTIVE_TASK_KEY = "active_recording_task";
const DRAFT_CONFIG_KEY = "recording_config_draft";

const DEFAULT_RECORDING_CONFIG: RecordingConfig = {
  videoEnabled: true,
  duration: 300,
  audioEnabled: false,
  audioBitrate: 128,
  imageCaptureEnabled: false,
  imageQuality: "HD",
  triggerInterval: 10,
  timeRange: {
    startDate: new Date().toISOString().split("T")[0],
    endDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().split("T")[0],
    startTime: "00:00",
    endTime: "23:59",
  },
  storagePath: "",
  storageEnabled: false,
};

const getPreferredTemplate = (templates: AgentTemplate[], mode: "offline" | "realtime") =>
  templates.find((template) => template.supportedModes.includes(mode)) || templates[0];

export interface AiAnalysisWorkspaceProps {
  aiMode?: "mock" | "local" | "gemini" | "qwen";
  onActiveTaskChange?: (active: boolean) => void;
  onRealtimeStatusChange?: (status: RealtimeStatus) => void;
  historyOpenTrigger?: number;
  onOpenFullArchive?: () => void;
  externalRestoreItem?: { item: AnalysisHistoryItem; nonce: number } | null;
  configVersion?: number;
}

export const AiAnalysisWorkspace: React.FC<AiAnalysisWorkspaceProps> = ({
  aiMode = "qwen",
  onActiveTaskChange,
  onRealtimeStatusChange,
  historyOpenTrigger = 0,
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

  // 当运维台更新或删除模板时，同步刷新当前选中模板
  useEffect(() => {
    const fresh = dynamicTemplates.find((t) => t.id === selectedTemplate.id);
    if (fresh) {
      if (
        fresh.name !== selectedTemplate.name ||
        fresh.description !== selectedTemplate.description ||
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
    videos: [] as { id: string; url: string; rect: DOMRect | null }[],
    audios: [] as { id: string; url: string; rect: DOMRect | null }[],
  });

  const currentTrace = activeTab === "offline" ? offlineState.trace : realtimeState.trace;
  const currentResult = activeTab === "offline" ? offlineState.result : realtimeState.result;
  const currentIsAnalyzing = activeTab === "offline" ? offlineState.isAnalyzing : realtimeState.isAnalyzing;
  const currentCaptures =
    activeTab === "offline"
      ? offlineAssets
          .filter((item) => item.mimeType.startsWith("image/") || item.type === "capture")
          .map((item) => ({ id: item.id, image: item.dataUrl, rect: null }))
      : realtimeState.captures;
  const currentVideos =
    activeTab === "offline"
      ? offlineAssets
          .filter((item) => item.mimeType.startsWith("video/"))
          .map((item) => ({ id: item.id, url: item.dataUrl, rect: null }))
      : realtimeState.videos;
  const currentAudios =
    activeTab === "offline"
      ? offlineAssets
          .filter((item) => item.mimeType.startsWith("audio/") || item.type === "audio")
          .map((item) => ({ id: item.id, url: item.dataUrl, rect: null }))
      : realtimeState.audios;

  const assetsRef = useRef({ captures: currentCaptures, videos: currentVideos, audios: currentAudios });
  useEffect(() => {
    assetsRef.current = { captures: currentCaptures, videos: currentVideos, audios: currentAudios };
  }, [currentCaptures, currentVideos, currentAudios]);

  const realtimePanelRef = useRef<RealtimeAnalysisPanelHandle>(null);
  const agentPanelRef = useRef<AgentAnalysisPanelHandle>(null);
  const timeoutsRef = useRef<number[]>([]);

  const [activeRecordingTask, setActiveRecordingTask] = useState<RecordingTask | null>(() => {
    const saved = localStorage.getItem(ACTIVE_TASK_KEY);
    if (!saved) return null;
    try {
      return JSON.parse(saved);
    } catch {
      return null;
    }
  });

  const updateCurrentTrace = useCallback(
    (newTrace: AgentAnalysisTrace | null | ((prev: AgentAnalysisTrace | null) => AgentAnalysisTrace | null)) => {
      if (activeTab === "offline") {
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
    (newResult: AgentAnalysisResult | null) => {
      if (activeTab === "offline") {
        setOfflineState((prev) => ({ ...prev, result: newResult }));
      } else {
        setRealtimeState((prev) => ({ ...prev, result: newResult }));
      }
    },
    [activeTab],
  );

  const updateCurrentIsAnalyzing = useCallback(
    (analyzing: boolean) => {
      if (activeTab === "offline") {
        setOfflineState((prev) => ({ ...prev, isAnalyzing: analyzing }));
      } else {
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
    const draft = localStorage.getItem(DRAFT_CONFIG_KEY);
    if (draft) {
      try {
        return JSON.parse(draft);
      } catch {
        return DEFAULT_RECORDING_CONFIG;
      }
    }
    return DEFAULT_RECORDING_CONFIG;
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
        setRealtimeState((prev) => ({
          isAnalyzing: false,
          trace: shouldClearAnalysis ? null : prev.trace,
          result: shouldClearAnalysis ? null : prev.result,
          captures: options.clearAssets ? [] : prev.captures,
          videos: options.clearAssets ? [] : prev.videos,
          audios: options.clearAssets ? [] : prev.audios,
        }));
      }
      setIsCapturing(false);
    },
    [activeTab],
  );

  const lastTriggeredTimeRef = useRef<number | null>(null);

  const handleStopRecordingTask = useCallback(
    (options: { clearAssets?: boolean; clearAnalysis?: boolean } = { clearAssets: true, clearAnalysis: true }) => {
      setActiveRecordingTask(null);
      localStorage.removeItem(ACTIVE_TASK_KEY);
      setPendingTemplate(null);

      resetAnalysisState("realtime", options);

      if (realtimePanelRef.current) {
        realtimePanelRef.current.stopRecording();
      }

      setNextTriggerTime(null);
      setCountdown(null);
      lastTriggeredTimeRef.current = null;
    },
    [resetAnalysisState],
  );

  const handleStartRecordingTask = useCallback(() => {
    const draft = localStorage.getItem(DRAFT_CONFIG_KEY);
    let config = DEFAULT_RECORDING_CONFIG;
    if (draft) {
      try {
        config = JSON.parse(draft);
      } catch (e) {
        console.error("Failed to parse draft config:", e);
      }
    }

    const newTask: RecordingTask = {
      id: Math.random().toString(36).substr(2, 9),
      config,
      status: "active",
      startedAt: new Date().toISOString(),
    };

    lastTriggeredTimeRef.current = null;
    setActiveRecordingTask(newTask);
    localStorage.setItem(ACTIVE_TASK_KEY, JSON.stringify(newTask));

    const interval = config.triggerInterval * 1000;
    const next = new Date(newTask.startedAt).getTime() + interval;
    setNextTriggerTime(next);
  }, []);

  useEffect(() => {
    timeoutsRef.current.forEach((timeout) => window.clearTimeout(timeout));
    timeoutsRef.current = [];

    if (activeTab === "offline" && activeRecordingTask) {
      handleStopRecordingTask({ clearAssets: false, clearAnalysis: false });
    }

    setIsCapturing(false);
  }, [activeTab]);

  const handleCaptureOnly = useCallback(
    async (force = false) => {
      if (!activeRecordingTask && !force) return;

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
                  if (!realtimePanelRef.current || !activeRecordingTask) {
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
                          if (realtimePanelRef.current && activeRecordingTask) {
                            const videoUrl = await realtimePanelRef.current.stopRecording();
                            if (videoUrl) {
                              setRealtimeState((prev) => ({
                                ...prev,
                                videos: [...prev.videos, { id: `vid_${Date.now()}`, url: videoUrl, rect }],
                              }));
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

                  if (recordingConfig.audioEnabled && activeRecordingTask) {
                    await realtimePanelRef.current.startRecording({
                      video: false,
                      audio: true,
                      duration: recordingConfig.duration,
                    });

                    const audioStopTimeout = window.setTimeout(async () => {
                      try {
                        if (realtimePanelRef.current && activeRecordingTask) {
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
        setIsCapturing(false);
      }
    },
    [activeTab, resolveRecordingConfig, activeRecordingTask],
  );

  const handleStartAnalysisOnly = useCallback(
    (force = false) => {
      if (!activeRecordingTask && !force) return;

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
    [activeRecordingTask, updateCurrentIsAnalyzing, updateCurrentResult, updateCurrentTrace],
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
    handleStartAnalysisOnly,
    updateCurrentIsAnalyzing,
    updateCurrentResult,
    updateCurrentTrace,
  ]);

  const handleSaveRecordingTask = useCallback(
    (config: RecordingConfig) => {
      const isNew = !activeRecordingTask;
      const newTask: RecordingTask = {
        id: activeRecordingTask?.id || Math.random().toString(36).substr(2, 9),
        config,
        status: "active",
        startedAt: activeRecordingTask?.startedAt || new Date().toISOString(),
      };

      if (isNew) {
        lastTriggeredTimeRef.current = null;
      }

      setActiveRecordingTask(newTask);
      localStorage.setItem(ACTIVE_TASK_KEY, JSON.stringify(newTask));

      if (isNew) {
        const interval = config.triggerInterval * 1000;
        const next = new Date(newTask.startedAt).getTime() + interval;
        setNextTriggerTime(next);
      }
    },
    [activeRecordingTask],
  );

  // 自动分析触发循环
  useEffect(() => {
    if (!activeRecordingTask) {
      setNextTriggerTime(null);
      setCountdown(null);
      lastTriggeredTimeRef.current = null;
      return;
    }

    const interval = activeRecordingTask.config.triggerInterval * 1000;
    const startTime = new Date(activeRecordingTask.startedAt).getTime();

    const updateTimer = async () => {
      if (!activeRecordingTask) return;

      const now = Date.now();
      const elapsed = now - startTime;

      const nextSlot = Math.floor(elapsed / interval) + 1;
      const targetTime = startTime + nextSlot * interval;
      setNextTriggerTime(targetTime);

      const config = activeRecordingTask.config;
      let isWithinRange = true;
      if (config.timeRange) {
        const nowDate = new Date();
        const year = nowDate.getFullYear();
        const month = String(nowDate.getMonth() + 1).padStart(2, "0");
        const day = String(nowDate.getDate()).padStart(2, "0");
        const currentDateStr = `${year}-${month}-${day}`;

        if (config.timeRange.startDate && currentDateStr < config.timeRange.startDate) {
          isWithinRange = false;
        }
        if (config.timeRange.endDate && currentDateStr > config.timeRange.endDate) {
          isWithinRange = false;
        }

        const hours = String(nowDate.getHours()).padStart(2, "0");
        const minutes = String(nowDate.getMinutes()).padStart(2, "0");
        const currentTimeStr = `${hours}:${minutes}`;

        if (config.timeRange.startTime && currentTimeStr < config.timeRange.startTime) {
          isWithinRange = false;
        }
        if (config.timeRange.endTime && currentTimeStr > config.timeRange.endTime) {
          isWithinRange = false;
        }
      }

      const diff = Math.max(0, Math.ceil((targetTime - now) / 1000));
      setCountdown(isWithinRange ? diff : -1);

      const currentSlotTriggerTime = startTime + Math.floor(elapsed / interval) * interval;

      if (currentSlotTriggerTime >= startTime && lastTriggeredTimeRef.current !== currentSlotTriggerTime) {
        lastTriggeredTimeRef.current = currentSlotTriggerTime;

        if (!isWithinRange) {
          console.log("[AiWorkspace] Skipping auto trigger because current time is outside task timeRange");
          return;
        }

        try {
          if (pendingTemplateRef.current) {
            setSelectedTemplate(pendingTemplateRef.current);
            setPendingTemplate(null);
          }

          resetAnalysisState();

          const runCycle = async () => {
            try {
              if (!activeRecordingTask) return;
              await handleCaptureOnly();
              await new Promise((resolve) => setTimeout(resolve, 300));
              if (activeRecordingTask) {
                handleStartAnalysisOnly();
              }
            } catch (err) {
              console.error("[AiWorkspace] Auto cycle execution failed:", err);
            }
          };

          runCycle();
        } catch (err) {
          console.error("[AiWorkspace] Reset or Cycle start failed:", err);
        }
      }
    };

    const timer = setInterval(updateTimer, 500);
    updateTimer();

    return () => clearInterval(timer);
  }, [activeRecordingTask, currentIsAnalyzing, handleCaptureAndStart]);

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
    setRealtimeState((prev) => ({
      ...prev,
      videos: [...prev.videos, { id: `vid_${Date.now()}`, url, rect }],
    }));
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
      updateCurrentIsAnalyzing(false);
      updateCurrentResult(simResult);
      updateCurrentTrace(simTrace);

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

      const newItem: AnalysisHistoryItem = {
        id: simTrace.id,
        timestamp: now,
        templateId: selectedTemplate.id,
        templateName: selectedTemplate.name,
        mode: activeTab,
        captures: [...assetsRef.current.captures],
        videos: [...assetsRef.current.videos],
        audios: [...assetsRef.current.audios],
        trace: simTrace,
        result: simResult,
        thinkingLogs:
          dynamicThinkingLogs && dynamicThinkingLogs.length > 0
            ? dynamicThinkingLogs
            : getThinkingLogsForTemplate(selectedTemplate.id),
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
      history={history.slice(0, MAX_HISTORY_LENGTH)}
      totalArchiveCount={history.length}
      onRestoreHistory={handleRestoreHistory}
      onOpenFullArchive={onOpenFullArchive}
      hideHistoryButton={isPadLayout}
      historyOpenTrigger={historyOpenTrigger}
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

          {/* 下半部分：原版分析模版选择大卡片轮播 */}
          <div className="flex flex-col shrink-0 rounded-2xl border border-slate-800 bg-[#111827] p-4 shadow-lg">
            <div className="mb-4 shrink-0">
              <h2 className="text-base font-bold text-slate-100 flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-blue-400" />
                {tr("分析模版选择", "Analysis Template Selection")}
              </h2>
              <p className="mt-1 text-xs text-slate-400">
                {tr(
                  "根据业务场景选择合适的 AI Agent 模版，模版预设了不同的分析能力和工具链。",
                  "Select an AI Agent template tailored to your scenario with preset tools and workflows.",
                )}
              </p>
            </div>

            <TemplateSelectorPanel
              templates={dynamicTemplates}
              selectedTemplateId={selectedTemplate?.id || ""}
              pendingTemplateId={pendingTemplate?.id}
              isBusy={isBusy}
              onSelectTemplate={handleSelectTemplate}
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
            templates={dynamicTemplates}
            selectedTemplateId={selectedTemplate?.id || ""}
            pendingTemplateId={pendingTemplate?.id}
            isBusy={isBusy}
            onSelectTemplate={handleSelectTemplate}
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

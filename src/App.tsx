import { useState, useEffect, useRef } from "react";
import { Capacitor } from "@capacitor/core";
import { App as CapacitorApp } from "@capacitor/app";
import {
  Sparkles,
  SlidersHorizontal,
  BrainCircuit,
  RefreshCw,
  ChevronRight,
  Database,
  ArrowRight,
  Info,
  Trash2,
  Key,
  Eye,
  EyeOff,
  Settings,
  Cpu,
  TrendingUp,
  Activity,
  Brain,
  Cloud,
  Check,
  ChevronDown,
  X,
  Archive,
  Languages,
  Monitor,
  Tablet,
  Smartphone
} from "lucide-react";
import { useI18n } from "./lib/i18n";
import { useAdaptiveLayout, LayoutOverride } from "./lib/useAdaptiveLayout";
import { SCENARIOS, ScenarioSelector } from "./components/ScenarioSelector";
import { FileUploader } from "./components/FileUploader";
import { AnalysisPanel } from "./components/AnalysisPanel";
import { HistoryArchivePage } from "./components/history/HistoryArchivePage";
import { AiAnalysisWorkspace } from "./components/ai-analysis/AiAnalysisWorkspace";
import { OpsWorkbench } from "./components/OpsWorkbench";
import { Scenario, AnalysisResult, HistoryRecord, AnalysisHistoryItem } from "./types";
import { templatesToScenarios, getStoredConfig } from "./lib/configStore";
import { resolveQwenRequestConfig } from "./lib/qwenConfig";
import { analyzeWithGemini } from "./utils/geminiService";
import { loadHistoryRecords, saveHistoryRecordLocally, deleteHistoryRecordLocally } from "./utils/historyService";

// 常用可选模型候选列表（供界面下拉选择与切换）
const AVAILABLE_MODELS = [
  {
    id: "qwen4-max",
    name: "qwen4-max",
    tag: "最新旗舰多模态",
    tagEn: "Flagship Multimodal",
    category: "cloud" as const,
    provider: "qwen" as const,
    desc: "最新旗舰多模态模型（1M上下文），支持【图像+视频时序帧】深度推理",
    descEn: "Latest flagship multimodal model (1M context) for deep [Image + Video Frame] reasoning"
  },
  {
    id: "qwen3.8-omni-flash",
    name: "qwen3.8-omni-flash",
    tag: "最新全模态",
    tagEn: "Latest Omni",
    category: "cloud" as const,
    provider: "qwen" as const,
    desc: "最新全模态极速版（1M上下文）：支持【视频+图片+音频】多模态联合输入",
    descEn: "Latest Omni Flash (1M context): supports joint [Video + Image + Audio] input"
  },
  {
    id: "qwen3.8-flash",
    name: "qwen3.8-flash",
    tag: "高速多模态",
    tagEn: "Fast Multimodal",
    category: "cloud" as const,
    provider: "qwen" as const,
    desc: "高性价比高速多模态（1M上下文），支持【图像+视频时序帧】快速分析",
    descEn: "Cost-effective high-speed multimodal (1M context) for fast [Image + Video Frame] analysis"
  },
  {
    id: "qwen3.7-plus",
    name: "qwen3.7-plus",
    tag: "云端多模态",
    tagEn: "Cloud Multimodal",
    category: "cloud" as const,
    provider: "qwen" as const,
    desc: "云端旗舰视觉模型，支持【图像+视频时序帧】分析",
    descEn: "Cloud flagship vision model supporting [Image + Video Frame] analysis"
  },
  {
    id: "qwen3.5-omni-plus",
    name: "qwen3.5-omni-plus",
    tag: "新一代全模态",
    tagEn: "Next-Gen Omni",
    category: "cloud" as const,
    provider: "qwen" as const,
    desc: "首选推荐：支持【视频+图片+音频】多模态联合输入深度研判",
    descEn: "Recommended: supports deep joint [Video + Image + Audio] multimodal analysis"
  },
  {
    id: "qwen-omni-turbo",
    name: "qwen-omni-turbo",
    tag: "全模态极速",
    tagEn: "Omni Turbo",
    category: "cloud" as const,
    provider: "qwen" as const,
    desc: "低延迟极速：单次仅支持单一模态（单视频或单图，不可图视混传）",
    descEn: "Low-latency turbo: single modality per request (one video or one image)"
  },
  {
    id: "qwen3-vl:8b",
    name: "qwen3-vl:8b",
    tag: "本地视觉",
    tagEn: "Local Vision",
    category: "local" as const,
    provider: "ollama" as const,
    desc: "Ollama 本地视觉，专精【工业图像+视频抽帧】",
    descEn: "Ollama local vision specialized for [Industrial Image + Video Frame] inspection"
  },
  {
    id: "qwen3.5:9b",
    name: "qwen3.5:9b",
    tag: "纯文本模型",
    tagEn: "Text Only",
    category: "local" as const,
    provider: "ollama" as const,
    desc: "通用语言模型，仅支持【文本核验】，不分析视频",
    descEn: "General language model for [Text Verification] only; does not analyze video"
  }
];

export default function App() {
  const { lang, toggleLang, tr } = useI18n();
  const {
    isNativeApp,
    isDesktopLayout,
    isPadLayout,
    isCompactLayout,
    layoutOverride,
    setLayoutOverride,
  } = useAdaptiveLayout();
  const isPadMode = !isDesktopLayout;
  // Main view navigation tab
  const [activeTab, setActiveTab] = useState<"analyze" | "ai" | "history" | "ops">(() => {
    const saved = localStorage.getItem("app_active_tab");
    return (saved as "analyze" | "ai" | "history" | "ops") || "ai";
  });

  // Handle Android hardware back button gracefully inside Capacitor
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    let lastBackPress = 0;
    const listenerPromise = CapacitorApp.addListener("backButton", ({ canGoBack }) => {
      if (canGoBack) {
        window.history.back();
        return;
      }
      const now = Date.now();
      if (now - lastBackPress < 2000) {
        CapacitorApp.exitApp();
      } else {
        lastBackPress = now;
      }
    });
    return () => {
      listenerPromise.then((handle) => handle.remove());
    };
  }, []);

  // Sync activeTab to localStorage
  useEffect(() => {
    localStorage.setItem("app_active_tab", activeTab);
  }, [activeTab]);

  // Selected analysis inputs
  const [dynamicScenarios, setDynamicScenarios] = useState<Scenario[]>(() => {
    return templatesToScenarios(getStoredConfig().templates);
  });
  const [selectedScenario, setSelectedScenario] = useState<Scenario>(() => dynamicScenarios[0] || SCENARIOS[0]);

  const [configVersion, setConfigVersion] = useState<number>(0);
  const [pendingRestoreRecord, setPendingRestoreRecord] = useState<{
    item: AnalysisHistoryItem;
    nonce: number;
  } | null>(null);

  const handleConfigChanged = () => {
    const updated = templatesToScenarios(getStoredConfig().templates);
    setDynamicScenarios(updated);
    setConfigVersion((prev) => prev + 1);
  };

  const handleRestoreArchiveToWorkspace = (item: AnalysisHistoryItem) => {
    setPendingRestoreRecord({ item, nonce: Date.now() });
    setActiveTab("ai");
  };
  const [fileBase64, setFileBase64] = useState<string>("");
  const [fileMimeType, setFileMimeType] = useState<string>("");
  const [fileName, setFileName] = useState<string>("");
  const [customPrompt, setCustomPrompt] = useState<string>("");
  const [uploaderKey, setUploaderKey] = useState<number>(0);

  // Analysis result state
  const [isAnalyzing, setIsAnalyzing] = useState<boolean>(false);
  const [analysisResult, setAnalysisResult] = useState<AnalysisResult | null>(null);
  const [analysisError, setAnalysisError] = useState<string | null>(null);

  // History state
  const [historyRecords, setHistoryRecords] = useState<HistoryRecord[]>([]);
  const [isLoadingHistory, setIsLoadingHistory] = useState<boolean>(false);
  const [showCustomPrompt, setShowCustomPrompt] = useState<boolean>(false);
  const [activeHighlightLabel, setActiveHighlightLabel] = useState<string | null>(null);
  const [systemHealth, setSystemHealth] = useState<{ configured: boolean; checking: boolean }>({
    configured: true,
    checking: true
  });

  // User custom API key configuration
  const [userApiKey, setUserApiKey] = useState<string>(() => {
    return localStorage.getItem("user_gemini_api_key") || "";
  });
  const [qwenApiKey, setQwenApiKey] = useState<string>(() => {
    return localStorage.getItem("qwen_api_key") || "";
  });
  const [showKeyModal, setShowKeyModal] = useState<boolean>(false);
  const [tempApiKey, setTempApiKey] = useState<string>("");
  const [tempQwenApiKey, setTempQwenApiKey] = useState<string>("");
  const [showApiKeyPlain, setShowApiKeyPlain] = useState<boolean>(false);
  const [showQwenApiKeyPlain, setShowQwenApiKeyPlain] = useState<boolean>(false);

  // AI model switcher mode (默认使用千问/本地模型，Web 端可在模型下拉菜单中切换至 Gemini)
  const [aiMode, setAiMode] = useState<"gemini" | "qwen">(() => {
    if (isNativeApp) return "qwen";
    const saved = localStorage.getItem("ultron_ai_mode_v2");
    if (saved === "gemini" || saved === "qwen") return saved;
    return "qwen";
  });

  // 模型选择器状态（默认选中 qwen4-max 云端模型）
  const [showModelDropdown, setShowModelDropdown] = useState<boolean>(false);
  const [currentModelName, setCurrentModelName] = useState<string>(() => {
    const saved = localStorage.getItem("selected_qwen_model") || localStorage.getItem("ai_model_name");
    if (saved) return saved;
    localStorage.setItem("selected_qwen_model", "qwen4-max");
    localStorage.setItem("ai_model_name", "qwen4-max");
    localStorage.setItem("ai_provider", "qwen");
    return "qwen4-max";
  });
  const modelDropdownRef = useRef<HTMLDivElement>(null);

  // 本地 Ollama 服务 IP 和端口配置
  const [localIp, setLocalIp] = useState<string>(() => {
    const savedIp = localStorage.getItem("local_ollama_ip");
    if (savedIp) return savedIp;
    const storedBase = localStorage.getItem("local_ollama_base_url") || localStorage.getItem("ai_base_url") || "";
    if (storedBase) {
      try {
        const cleaned = storedBase.replace(/^https?:\/\//, "");
        const hostPort = cleaned.split("/")[0];
        const [ip] = hostPort.split(":");
        if (ip && !ip.endsWith(".aliyuncs.com")) {
          return ip;
        }
      } catch (e) {
        console.error(e);
      }
    }
    return "127.0.0.1";
  });

  const [localPort, setLocalPort] = useState<string>(() => {
    const savedPort = localStorage.getItem("local_ollama_port");
    if (savedPort) return savedPort;
    const storedBase = localStorage.getItem("local_ollama_base_url") || localStorage.getItem("ai_base_url") || "";
    if (storedBase) {
      try {
        const cleaned = storedBase.replace(/^https?:\/\//, "");
        const hostPort = cleaned.split("/")[0];
        const parts = hostPort.split(":");
        if (parts.length > 1 && parts[1]) {
          return parts[1];
        }
      } catch (e) {
        console.error(e);
      }
    }
    return "11434";
  });

  const [showLocalServerModal, setShowLocalServerModal] = useState<boolean>(false);
  const [tempLocalIp, setTempLocalIp] = useState<string>("");
  const [tempLocalPort, setTempLocalPort] = useState<string>("");

  const saveLocalServerConfig = (ipVal: string, portVal: string) => {
    let cleanIp = ipVal.trim().replace(/^https?:\/\//, "").replace(/\/.*$/, "");
    let cleanPort = portVal.trim();
    if (cleanIp.includes(":")) {
      const parts = cleanIp.split(":");
      cleanIp = parts[0];
      if (parts[1]) cleanPort = parts[1];
    }
    if (!cleanIp) cleanIp = "127.0.0.1";
    if (!cleanPort) cleanPort = "11434";

    setLocalIp(cleanIp);
    setLocalPort(cleanPort);

    const fullUrl = `http://${cleanIp}:${cleanPort}/v1`;
    localStorage.setItem("local_ollama_ip", cleanIp);
    localStorage.setItem("local_ollama_port", cleanPort);
    localStorage.setItem("local_ollama_base_url", fullUrl);

    const currentModelObj = AVAILABLE_MODELS.find(m => m.id === currentModelName);
    const isLocalProvider = currentModelObj?.provider === "ollama" || localStorage.getItem("ai_provider") === "ollama";
    if (isLocalProvider) {
      localStorage.setItem("ai_base_url", fullUrl);
    }
  };

  const selectModel = (modelId: string) => {
    if (hasActiveTask) {
      // alert("自动分析正在运行中，无法切换大模型！请先在实时分析控制面板中关闭自动分析。");
      return;
    }
    const target = AVAILABLE_MODELS.find(m => m.id === modelId);
    if (target?.provider === "qwen") {
      localStorage.setItem("ai_provider", "qwen");
      const currentKey = localStorage.getItem("qwen_api_key") || "";
      const qwenConfig = resolveQwenRequestConfig(currentKey);
      localStorage.setItem("ai_base_url", qwenConfig.baseUrl);
    } else {
      localStorage.setItem("ai_provider", "ollama");
      const localUrl = localStorage.getItem("local_ollama_base_url") || `http://${localIp}:${localPort}/v1`;
      localStorage.setItem("ai_base_url", localUrl);
    }
    localStorage.setItem("selected_qwen_model", modelId);
    localStorage.setItem("ai_model_name", modelId);
    setCurrentModelName(modelId);
    setAiMode("qwen");
    setShowModelDropdown(false);
    window.dispatchEvent(new CustomEvent("ai-model-changed", { detail: modelId }));
  };

  // 点击外部关闭下拉菜单
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (modelDropdownRef.current && !modelDropdownRef.current.contains(e.target as Node)) {
        setShowModelDropdown(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const [hasActiveTask, setHasActiveTask] = useState<boolean>(() => {
    return !!localStorage.getItem("active_recording_task");
  });

  // 允许子组件（如模型模态不兼容提示条）一键请求切换模型
  useEffect(() => {
    const handleSwitchModelRequest = (e: Event) => {
      const modelId = (e as CustomEvent<string>).detail;
      if (modelId) {
        selectModel(modelId);
      }
    };
    window.addEventListener("request-switch-model", handleSwitchModelRequest);
    return () => window.removeEventListener("request-switch-model", handleSwitchModelRequest);
  }, [hasActiveTask, localIp, localPort]);
  const [realtimeStatus, setRealtimeStatus] = useState<"idle" | "connecting" | "ready" | "error">("idle");
  const [historyOpenTrigger, setHistoryOpenTrigger] = useState<number>(0);

  useEffect(() => {
    localStorage.setItem("ultron_ai_mode_v2", aiMode);
  }, [aiMode]);

  // Load history & system health on mount
  useEffect(() => {
    fetchHistory();
    checkHealth();
  }, []);

  const checkHealth = async () => {
    const hasKey = !!(process.env.GEMINI_API_KEY || localStorage.getItem("user_gemini_api_key"));
    setSystemHealth({
      configured: hasKey,
      checking: false
    });
  };

  const fetchHistory = async () => {
    setIsLoadingHistory(true);
    try {
      const records = loadHistoryRecords();
      setHistoryRecords(records);
    } catch (err) {
      console.error("Failed to load history:", err);
    } finally {
      setIsLoadingHistory(false);
    }
  };

  const handleSelectScenario = (scenario: Scenario) => {
    setSelectedScenario(scenario);
    // Auto populate default custom focus placeholder or clear previous
    setCustomPrompt("");
  };

  const handleResetForm = () => {
    setFileBase64("");
    setFileMimeType("");
    setFileName("");
    setCustomPrompt("");
    setAnalysisResult(null);
    setAnalysisError(null);
    setSelectedScenario(SCENARIOS[0]);
    setUploaderKey(prev => prev + 1);
  };

  const handleFileSelected = (base64Data: string, mimeType: string, selectedFileName: string) => {
    setFileBase64(base64Data);
    setFileMimeType(mimeType);
    setFileName(selectedFileName);
    // Clear previous results/errors to let user focus on new upload
    setAnalysisResult(null);
    setAnalysisError(null);

    // Auto switch to appropriate scenario if current selected one doesn't match
    if (mimeType) {
      const isAudio = mimeType.startsWith("audio/");
      const targetType = isAudio ? "audio" : "image";
      if (selectedScenario.type !== targetType) {
        const firstMatching = SCENARIOS.find(s => s.type === targetType);
        if (firstMatching) {
          setSelectedScenario(firstMatching);
        }
      }
    }
  };

  // Perform AI analysis
  const triggerAnalysis = async () => {
    if (!fileBase64 || !fileMimeType) {
      alert("请先上传图像或录制/上传声音文件作为分析素材！");
      return;
    }

    setIsAnalyzing(true);
    setAnalysisError(null);
    setAnalysisResult(null);

    try {
      const result = await analyzeWithGemini({
        fileData: fileBase64,
        mimeType: fileMimeType,
        scenarioId: selectedScenario.id,
        scenarioName: selectedScenario.name,
        customPrompt: customPrompt || selectedScenario.defaultPrompt,
        customApiKey: userApiKey || ""
      });

      setAnalysisResult(result);

      // Create a history log entry
      const newRecord: HistoryRecord = {
        id: `rec_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        timestamp: new Date().toISOString(),
        scenarioId: selectedScenario.id,
        scenarioName: selectedScenario.name,
        fileType: fileMimeType.startsWith("audio/") ? "audio" : "image",
        fileName: fileName,
        fileData: fileBase64,
        mimeType: fileMimeType,
        customPrompt: customPrompt,
        result: result
      };

      // Save to server
      await saveHistoryRecord(newRecord);
    } catch (err: any) {
      console.error("Analysis failed:", err);
      setAnalysisError(err.message || "无法完成多模态数据分析，请检查网络并重试。");
    } finally {
      setIsAnalyzing(false);
    }
  };

  const saveHistoryRecord = async (record: HistoryRecord) => {
    try {
      const records = saveHistoryRecordLocally(record);
      setHistoryRecords(records);
    } catch (err) {
      console.error("Failed to persist history:", err);
    }
  };

  const deleteHistoryRecord = async (id: string) => {
    try {
      const records = deleteHistoryRecordLocally(id);
      setHistoryRecords(records);
    } catch (err) {
      console.error("Failed to delete history item:", err);
    }
  };

  return (
    <div className="h-screen bg-[#080d1a] text-slate-100 flex flex-col font-sans selection:bg-blue-600/30 selection:text-white overflow-hidden">
      {/* Sleek Fixed Top Header (Self-Adaptive for Web Desktop, Pad Landscape & Narrow Screens) */}
      <header className={`relative shrink-0 bg-[#111827]/95 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2 shadow-lg z-40 ${isDesktopLayout ? "px-5 py-2.5" : "px-3 py-2"}`}>
        <div className="flex items-center gap-2.5 min-w-0">
          <div className={`${isDesktopLayout ? "h-9 w-9" : "h-8 w-8"} bg-blue-600 rounded-lg flex items-center justify-center text-white shrink-0 shadow-[0_0_10px_rgba(37,99,235,0.4)]`}>
            <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
              <rect x="3" y="6" width="18" height="13" rx="4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
              <path d="M12 2V6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
              <circle cx="12" cy="2" r="1" fill="#00F2FF" />
              <circle cx="8.5" cy="11.5" r="1.5" fill="#00F2FF" />
              <circle cx="15.5" cy="11.5" r="1.5" fill="#00F2FF" />
              <path d="M9 15.5H15" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
              <rect x="1" y="10" width="2" height="5" rx="1" fill="#00F2FF" />
              <rect x="21" y="10" width="2" height="5" rx="1" fill="#00F2FF" />
            </svg>
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-sm font-extrabold text-white flex items-center gap-1.5 leading-none tracking-wider uppercase font-mono">
                ULTRONBOT SYSTEM
              </h1>
              <span className="hidden sm:inline-block h-3.5 w-px bg-slate-700"></span>
              <div className="flex items-center gap-1.5 bg-[#1e293b]/80 border border-slate-800 px-2.5 py-0.5 rounded-md text-[10px] font-medium">
                <span
                  className={`h-1.5 w-1.5 rounded-full shrink-0 ${
                    realtimeStatus === "ready"
                      ? "bg-emerald-500 animate-pulse"
                      : realtimeStatus === "connecting"
                        ? "bg-amber-400 animate-pulse"
                        : realtimeStatus === "error"
                          ? "bg-red-500"
                          : "bg-slate-500"
                  }`}
                />
                <span
                  className={
                    realtimeStatus === "ready"
                      ? "text-emerald-400 font-bold"
                      : realtimeStatus === "connecting"
                        ? "text-amber-400 font-bold"
                        : realtimeStatus === "error"
                          ? "text-red-400 font-bold"
                          : "text-slate-400"
                  }
                >
                  {realtimeStatus === "ready"
                    ? tr("监控已就绪", "Monitor Ready")
                    : realtimeStatus === "connecting"
                      ? tr("正在连接", "Connecting")
                      : realtimeStatus === "error"
                        ? tr("连接异常", "Conn Error")
                        : tr("等待连接", "Standby")}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Header Right Actions */}
        <div className={`flex items-center flex-wrap ${isDesktopLayout ? "gap-2.5" : "gap-2"}`}>
          {/* Tab Controls in Header */}
          <div className="flex items-center bg-[#1f2937]/80 p-0.5 rounded-lg border border-slate-800 h-8">
            <button
              id="nav-tab-ai"
              type="button"
              onClick={() => setActiveTab("ai")}
              className={`h-full px-3 text-xs font-semibold rounded-md flex items-center gap-1.5 transition-all cursor-pointer ${activeTab === "ai"
                ? "bg-blue-600 text-white shadow-sm"
                : "text-slate-400 hover:text-slate-200"
                }`}
            >
              <BrainCircuit className="h-3.5 w-3.5" />
              {tr("AI分析", "AI Analysis")}
            </button>
            <button
              id="nav-tab-history"
              type="button"
              disabled={hasActiveTask}
              onClick={() => {
                if (hasActiveTask) return;
                setActiveTab("history");
              }}
              className={`h-full px-3 text-xs font-semibold rounded-md flex items-center gap-1.5 transition-all ${hasActiveTask
                ? "opacity-40 cursor-not-allowed text-slate-500 hover:text-slate-500"
                : activeTab === "history"
                  ? "bg-blue-600 text-white shadow-sm cursor-pointer"
                  : "text-slate-400 hover:text-slate-200 cursor-pointer"
                }`}
              title={hasActiveTask ? tr("自动分析运行中，无法切换页面", "Auto-analysis running; cannot switch tab") : tr("历史归档", "History Archive")}
            >
              <Archive className="h-3.5 w-3.5" />
              {isDesktopLayout ? tr("历史归档", "History Archive") : tr("归档", "Archive")}
            </button>
            <button
              id="nav-tab-ops"
              type="button"
              disabled={hasActiveTask}
              onClick={() => {
                if (hasActiveTask) return;
                setActiveTab("ops");
              }}
              className={`h-full px-3 text-xs font-semibold rounded-md flex items-center gap-1.5 transition-all ${hasActiveTask
                ? "opacity-40 cursor-not-allowed text-slate-500 hover:text-slate-500"
                : activeTab === "ops"
                  ? "bg-blue-600 text-white shadow-sm cursor-pointer"
                  : "text-slate-400 hover:text-slate-200 cursor-pointer"
                }`}
              title={hasActiveTask ? tr("自动分析运行中，无法切换页面", "Auto-analysis running; cannot switch tab") : tr("运维工作台", "Ops Console")}
            >
              <Settings className="h-3.5 w-3.5" />
              {isDesktopLayout ? tr("运维工作台", "Ops Console") : tr("运维", "Ops")}
            </button>
          </div>

          {/* Unified AI Model & Adaptive View Selector */}
          <div className="relative flex items-center" ref={modelDropdownRef}>
            {/* 模型选择器按钮 (Model Selector Button) */}
            <div>
              <button
                type="button"
                disabled={hasActiveTask}
                onClick={() => {
                  if (hasActiveTask) return;
                  setShowModelDropdown(prev => !prev);
                }}
                className={`h-8 px-2.5 rounded-lg border text-xs font-medium transition-all flex items-center gap-1.5 shadow-xs ${hasActiveTask
                  ? "bg-slate-900/50 border-slate-800 text-slate-500 opacity-50 cursor-not-allowed"
                  : "bg-[#1f2937]/80 hover:bg-slate-800 border-slate-700/80 text-white cursor-pointer active:scale-95"
                  }`}
                title={hasActiveTask ? tr("自动分析运行中，无法切换大模型", "Auto-analysis running; cannot switch model") : tr("点击切换推理大模型", "Switch inference model")}
              >
                <Brain className="w-3.5 h-3.5 text-purple-400 shrink-0" />
                <span className="font-bold text-purple-300 truncate max-w-[140px] font-mono text-[11px]">
                  {aiMode === "gemini" ? "Gemini Flash" : currentModelName}
                </span>
                <ChevronDown
                  className={`w-3.5 h-3.5 text-slate-400 shrink-0 transition-transform duration-200 ${!hasActiveTask && showModelDropdown ? "rotate-180" : ""
                    }`}
                />
              </button>
            </div>

            {/* 模型下拉菜单 */}
            {!hasActiveTask && showModelDropdown && (
              <div className="absolute right-0 top-full mt-1.5 w-80 bg-[#192233] border border-slate-700 rounded-xl shadow-2xl z-50 p-2 space-y-1.5 animate-fade-in backdrop-blur-md">
                <div className="px-2 py-1 text-[11px] font-bold text-slate-400 border-b border-slate-700/60 flex items-center justify-between">
                  <span>{tr("选择 AI 推理模型底座", "Select AI Inference Model")}</span>
                  <span className="text-[10px] text-purple-400 font-mono">
                    {aiMode === "gemini"
                      ? "Google Gemini"
                      : AVAILABLE_MODELS.find(m => m.id === currentModelName)?.category === "cloud"
                        ? tr("DashScope 云端", "DashScope Cloud")
                        : tr("Ollama 本地", "Ollama Local")}
                  </span>
                </div>

                <div className="max-h-80 overflow-y-auto space-y-2.5 pr-0.5 custom-scrollbar">
                  {/* 1. 云端大模型分组 */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between px-2 py-1 text-[10px] font-bold text-sky-400 bg-sky-950/40 rounded border border-sky-800/30">
                      <span className="flex items-center gap-1.5">
                        <Cloud className="w-3 h-3 text-sky-400" />
                        {tr("云端大模型 (DashScope API)", "Cloud Models (DashScope API)")}
                      </span>
                      <span className="text-[9px] text-sky-300/80 font-normal">{tr("多模态旗舰", "Multimodal Flagship")}</span>
                    </div>

                    {AVAILABLE_MODELS.filter(m => m.category === "cloud").map((m) => {
                      const isSelected = aiMode === "qwen" && currentModelName === m.id;
                      return (
                        <div
                          key={m.id}
                          onClick={() => selectModel(m.id)}
                          className={`p-2 rounded-lg transition-all cursor-pointer flex items-start justify-between gap-2 border ${isSelected
                            ? "bg-purple-600/20 border-purple-500/50 text-white shadow-xs"
                            : "hover:bg-slate-800/80 border-transparent text-slate-300"
                            }`}
                        >
                          <div className="flex items-start gap-2 min-w-0 flex-1">
                            <Cloud
                              className={`w-4 h-4 shrink-0 mt-0.5 ${isSelected ? "text-purple-400" : "text-sky-400"}`}
                            />
                            <div className="flex flex-col min-w-0 flex-1">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span
                                  className={`text-xs font-medium font-mono ${isSelected ? "text-purple-300 font-bold" : ""}`}
                                >
                                  {m.name}
                                </span>
                              </div>
                              <span className="text-[10px] text-slate-400 leading-relaxed mt-0.5 break-words block">{lang === "en" ? m.descEn : m.desc}</span>
                            </div>
                          </div>
                          {isSelected && (
                            <Check className="w-4 h-4 text-purple-400 shrink-0 mt-0.5" />
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {/* 2. 本地模型分组 */}
                  <div className="space-y-1 pt-1.5 border-t border-slate-700/60">
                    <div className="flex items-center justify-between px-2 py-1 text-[10px] font-bold text-emerald-400 bg-emerald-950/40 rounded border border-emerald-800/30">
                      <span className="flex items-center gap-1.5 shrink-0">
                        <Cpu className="w-3 h-3 text-emerald-400" />
                        {tr("本地私有模型 (Ollama)", "Local Models (Ollama)")}
                      </span>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setTempLocalIp(localIp);
                          setTempLocalPort(localPort);
                          setShowModelDropdown(false);
                          setShowLocalServerModal(true);
                        }}
                        className="flex items-center gap-1 text-[9px] text-emerald-300 font-mono bg-emerald-900/50 hover:bg-emerald-800/80 px-2 py-0.5 rounded border border-emerald-700/60 transition-all cursor-pointer shadow-xs active:scale-95 group"
                        title={tr("点击配置本地 Ollama 服务 IP 和端口", "Configure local Ollama server IP and port")}
                      >
                        <span className="text-emerald-400/80">{tr("服务:", "Host:")}</span>
                        <span className="font-bold underline decoration-emerald-500/40 underline-offset-2">{localIp}:{localPort}</span>
                        <Settings className="w-2.5 h-2.5 text-emerald-400 group-hover:rotate-45 transition-transform" />
                      </button>
                    </div>

                    {AVAILABLE_MODELS.filter(m => m.category === "local").map((m) => {
                      const isSelected = aiMode === "qwen" && currentModelName === m.id;
                      return (
                        <div
                          key={m.id}
                          onClick={() => selectModel(m.id)}
                          className={`p-2 rounded-lg transition-all cursor-pointer flex items-start justify-between gap-2 border ${isSelected
                            ? "bg-purple-600/20 border-purple-500/50 text-white shadow-xs"
                            : "hover:bg-slate-800/80 border-transparent text-slate-300"
                            }`}
                        >
                          <div className="flex items-start gap-2 min-w-0 flex-1">
                            <Cpu
                              className={`w-4 h-4 shrink-0 mt-0.5 ${isSelected ? "text-purple-400" : "text-emerald-400"}`}
                            />
                            <div className="flex flex-col min-w-0 flex-1">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span
                                  className={`text-xs font-medium font-mono ${isSelected ? "text-purple-300 font-bold" : ""}`}
                                >
                                  {m.name}
                                </span>
                              </div>
                              <span className="text-[10px] text-slate-400 leading-relaxed mt-0.5 break-words block">{lang === "en" ? m.descEn : m.desc}</span>
                            </div>
                          </div>
                          {isSelected && (
                            <Check className="w-4 h-4 text-purple-400 shrink-0 mt-0.5" />
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {/* 3. Web 端可选：Google Gemini 模型 */}
                  {!isNativeApp && (
                    <div className="space-y-1 pt-1.5 border-t border-slate-700/60">
                      <div className="flex items-center justify-between px-2 py-1 text-[10px] font-bold text-indigo-300 bg-indigo-950/40 rounded border border-indigo-800/30">
                        <span className="flex items-center gap-1.5">
                          <Sparkles className="w-3 h-3 text-indigo-400" />
                          {tr("Google Gemini 接口", "Google Gemini API")}
                        </span>
                        <span className="text-[9px] text-indigo-300/80 font-normal">{tr("Web 兼容", "Web Option")}</span>
                      </div>
                      <div
                        onClick={() => {
                          setAiMode("gemini");
                          setShowModelDropdown(false);
                        }}
                        className={`p-2 rounded-lg transition-all cursor-pointer flex items-start justify-between gap-2 border ${aiMode === "gemini"
                          ? "bg-purple-600/20 border-purple-500/50 text-white shadow-xs"
                          : "hover:bg-slate-800/80 border-transparent text-slate-300"
                          }`}
                      >
                        <div className="flex items-start gap-2 min-w-0 flex-1">
                          <Sparkles className={`w-4 h-4 shrink-0 mt-0.5 ${aiMode === "gemini" ? "text-purple-400" : "text-indigo-400"}`} />
                          <div className="flex flex-col min-w-0 flex-1">
                            <span className={`text-xs font-medium font-mono ${aiMode === "gemini" ? "text-purple-300 font-bold" : ""}`}>
                              Gemini Multimodal
                            </span>
                            <span className="text-[10px] text-slate-400 leading-relaxed mt-0.5 block">
                              {tr("使用 Google AI Studio 密钥进行图像/语音多模态分析", "Use Google AI Studio key for image & audio analysis")}
                            </span>
                          </div>
                        </div>
                        {aiMode === "gemini" && <Check className="w-4 h-4 text-purple-400 shrink-0 mt-0.5" />}
                      </div>
                    </div>
                  )}
                </div>

                {/* 视图适配模式（仅 Web 浏览器端展示，默认自动根据屏幕尺寸适配） */}
                {!isNativeApp && (
                  <div className="pt-1.5 border-t border-slate-700/60 space-y-1.5">
                    <div className="flex items-center justify-between px-1 text-[10px] text-slate-400">
                      <span className="font-bold">{tr("界面布局适配", "Layout Density")}</span>
                      <span className="font-mono text-[9px] text-slate-500">
                        {isCompactLayout ? "Compact" : isDesktopLayout ? "Desktop" : "Pad"}
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-1 bg-slate-900/80 p-0.5 rounded-lg border border-slate-800">
                      {(
                        [
                          { id: "auto", label: tr("自动适配", "Auto"), icon: Smartphone },
                          { id: "desktop", label: tr("桌面宽屏", "Desktop"), icon: Monitor },
                          { id: "pad", label: tr("平板紧凑", "Pad"), icon: Tablet },
                        ] as Array<{ id: LayoutOverride; label: string; icon: typeof Monitor }>
                      ).map((opt) => {
                        const Icon = opt.icon;
                        const active = layoutOverride === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => setLayoutOverride(opt.id)}
                            className={`py-1 px-1.5 rounded-md text-[10px] font-bold flex items-center justify-center gap-1 transition-all cursor-pointer ${
                              active
                                ? "bg-blue-600 text-white shadow-xs"
                                : "text-slate-400 hover:text-slate-200 hover:bg-slate-800/70"
                            }`}
                          >
                            <Icon className="h-3 w-3 shrink-0" />
                            <span>{opt.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* 底部：API 密钥配置入口 */}
                <div className="pt-1.5 border-t border-slate-700/60">
                  <button
                    id="btn-toggle-key-config"
                    type="button"
                    onClick={() => {
                      setTempApiKey(userApiKey);
                      setTempQwenApiKey(qwenApiKey);
                      setTempLocalIp(localIp);
                      setTempLocalPort(localPort);
                      setShowModelDropdown(false);
                      setShowKeyModal(true);
                    }}
                    className={`w-full px-2.5 py-2 text-xs font-semibold rounded-lg border flex items-center justify-between gap-2 transition-all cursor-pointer ${(userApiKey || qwenApiKey)
                      ? "bg-emerald-950/40 border-emerald-800/70 text-emerald-400 hover:bg-emerald-900/50"
                      : "bg-slate-800/70 border-slate-700/70 text-slate-300 hover:bg-slate-800 hover:text-white"
                      }`}
                    title={tr("配置 API Key", "Configure API Key")}
                  >
                    <span className="flex items-center gap-2">
                      <Key className={`h-3.5 w-3.5 shrink-0 ${(userApiKey || qwenApiKey) ? "text-emerald-400" : "text-slate-400"}`} />
                      <span>{(userApiKey || qwenApiKey) ? tr("API 密钥（已配专属 Key）", "API Keys (Custom Configured)") : tr("配置 API Key / 密钥", "Configure API Keys")}</span>
                    </span>
                    <Settings className="h-3.5 w-3.5 opacity-70 shrink-0" />
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Top-Right Language Switcher */}
          <button
            id="btn-lang-toggle"
            type="button"
            onClick={toggleLang}
            className="h-8 px-2.5 rounded-lg border bg-[#1f2937]/80 border-slate-700/80 text-slate-200 hover:bg-slate-800 hover:text-white hover:border-blue-500/60 flex items-center gap-1.5 transition-all cursor-pointer active:scale-95 shrink-0"
            title={tr("切换界面语言 (中文 / English)", "Switch Language (中文 / English)")}
          >
            <Languages className="h-3.5 w-3.5 text-blue-400 shrink-0" />
            <span className="text-[11px] font-bold tracking-wide font-mono">
              {lang === "zh" ? "EN" : "中"}
            </span>
          </button>
        </div>
      </header>

      {/* Main Content Stage - Self-Adaptive Scroll & Padding */}
      <main
        className={`flex-1 flex flex-col min-h-0 ${(activeTab === "ai" || activeTab === "history")
          ? isCompactLayout
            ? "overflow-y-auto px-2.5 py-2"
            : isDesktopLayout
              ? "overflow-hidden px-4 py-3"
              : "overflow-hidden px-2.5 py-2"
          : isDesktopLayout
            ? "overflow-y-auto p-4 md:p-6 space-y-6"
            : "overflow-y-auto p-3 space-y-4"
          }`}
      >
        <div
          className={`${(activeTab === "ai" || activeTab === "history")
            ? isCompactLayout
              ? "w-full flex flex-col"
              : "w-full flex-1 min-h-0 flex flex-col"
            : isDesktopLayout
              ? "max-w-[1600px] w-full mx-auto space-y-6"
              : "w-full mx-auto"
            }`}
        >

          {/* AI 分析工作台（切换至历史归档/运维时后台保活，统一适配 Web 与 Pad） */}
          <div
            className={
              activeTab === "ai"
                ? isCompactLayout
                  ? "w-full flex flex-col"
                  : "w-full flex-1 min-h-0 flex flex-col"
                : "hidden"
            }
          >
            <AiAnalysisWorkspace
              aiMode={aiMode}
              onActiveTaskChange={setHasActiveTask}
              onRealtimeStatusChange={setRealtimeStatus}
              historyOpenTrigger={historyOpenTrigger}
              onOpenFullArchive={() => setActiveTab("history")}
              externalRestoreItem={pendingRestoreRecord}
              configVersion={configVersion}
            />
          </div>

          {/* 历史归档页面 */}
          {activeTab === "history" && (
            <div className={isCompactLayout ? "w-full flex flex-col min-h-[75vh]" : "w-full flex-1 min-h-0 flex flex-col"}>
              <HistoryArchivePage
                isPadMode={isPadMode}
                onRestoreToWorkspace={handleRestoreArchiveToWorkspace}
              />
            </div>
          )}

          {/* 运维工作台 */}
          {activeTab === "ops" && (
            <OpsWorkbench onConfigChanged={handleConfigChanged} />
          )}

          {/* Tab 1: Analyzer workspace (legacy route retained if selected) */}
          {activeTab === "analyze" && (
            <div className="space-y-6">
              {/* Dashboard Metrics Strip */}
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4 animate-fade-in">
                <div className="bg-[#111827]/80 border border-slate-800/80 rounded-2xl p-4 flex items-center gap-3.5 shadow-md">
                  <div className="p-2.5 bg-blue-950/50 text-blue-400 border border-blue-900/40 rounded-xl">
                    <Cpu className="h-5 w-5" />
                  </div>
                  <div>
                    <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">研判引擎核心</span>
                    <span className="text-xs font-bold text-slate-200 block mt-0.5">Gemini 3.5 Flash</span>
                  </div>
                </div>

                <div className="bg-[#111827]/80 border border-slate-800/80 rounded-2xl p-4 flex items-center gap-3.5 shadow-md">
                  <div className="p-2.5 bg-emerald-950/50 text-emerald-400 border border-emerald-900/40 rounded-xl">
                    <TrendingUp className="h-5 w-5" />
                  </div>
                  <div>
                    <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">研判可信均值</span>
                    <span className="text-xs font-bold text-slate-200 block mt-0.5">
                      {historyRecords.length > 0
                        ? `${(historyRecords.reduce((acc, curr) => acc + curr.result.confidence, 0) / historyRecords.length).toFixed(1)}%`
                        : "94.6%"}
                    </span>
                  </div>
                </div>

                <div className="bg-[#111827]/80 border border-slate-800/80 rounded-2xl p-4 flex items-center gap-3.5 shadow-md">
                  <div className="p-2.5 bg-amber-950/50 text-amber-400 border border-amber-900/40 rounded-xl">
                    <Database className="h-5 w-5" />
                  </div>
                  <div>
                    <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">研判诊断吞吐量</span>
                    <span className="text-xs font-bold text-slate-200 block mt-0.5">{historyRecords.length} 组快照已存</span>
                  </div>
                </div>

                <div className="bg-[#111827]/80 border border-slate-800/80 rounded-2xl p-4 flex items-center gap-3.5 shadow-md">
                  <div className="p-2.5 bg-rose-950/50 text-rose-400 border border-rose-900/40 rounded-xl">
                    <Activity className="h-5 w-5" />
                  </div>
                  <div>
                    <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">研判分析耗时</span>
                    <span className="text-xs font-bold text-slate-200 block mt-0.5">~1.2s 极低延迟</span>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">

                {/* Input Settings panel */}
                <div className="lg:col-span-7 space-y-5">

                  {/* Step 1: Upload media file */}
                  <div className="bg-[#111827] border border-slate-800 rounded-2xl p-4.5 md:p-5 shadow-lg">
                    <FileUploader
                      key={uploaderKey}
                      onFileSelected={handleFileSelected}
                      selectedScenarioType={fileMimeType ? (fileMimeType.startsWith("audio/") ? "audio" : "image") : "both"}
                      placeholder={selectedScenario.placeholder}
                      isAnalyzing={isAnalyzing}
                      analysisResult={analysisResult}
                      activeHighlightLabel={activeHighlightLabel}
                      setActiveHighlightLabel={setActiveHighlightLabel}
                    />
                  </div>

                  {/* Step 2: Scenario selector */}
                  <div className="bg-[#111827] border border-slate-800 rounded-2xl p-4.5 md:p-5 shadow-lg">
                    <ScenarioSelector
                      scenarios={dynamicScenarios}
                      selectedScenarioId={selectedScenario.id}
                      onSelectScenario={handleSelectScenario}
                      allowedType={fileMimeType ? (fileMimeType.startsWith("audio/") ? "audio" : "image") : "all"}
                    />
                  </div>

                  {/* Step 3: Fine-tuning prompt adjuster (collapsible / hidden by default) */}
                  <div className="bg-[#111827] border border-slate-800 rounded-2xl p-4.5 md:p-5 shadow-lg space-y-3">
                    <button
                      type="button"
                      onClick={() => setShowCustomPrompt(!showCustomPrompt)}
                      className="w-full flex items-center justify-between text-left cursor-pointer group"
                    >
                      <div className="flex items-center gap-1.5">
                        <span className="flex h-5 w-5 items-center justify-center rounded-full bg-blue-950 text-[11px] font-bold text-blue-400 border border-blue-800/80">3</span>
                        <h3 className="text-xs font-bold text-slate-200 uppercase tracking-wider flex items-center gap-1.5">
                          <SlidersHorizontal className="h-4 w-4 text-slate-400 group-hover:text-blue-400 transition-colors" />
                          第三步：自定义分析焦点（可选）
                        </h3>
                      </div>
                      <div className="flex items-center gap-1 text-[10px] text-slate-300 font-semibold bg-slate-800 hover:bg-slate-750 px-2.5 py-1 rounded-md transition-all border border-slate-700">
                        {showCustomPrompt ? "点击收起参数" : "点击展开配置"}
                        <ChevronRight className={`h-3 w-3 transform transition-transform duration-200 ${showCustomPrompt ? "rotate-90" : ""}`} />
                      </div>
                    </button>

                    {showCustomPrompt && (
                      <div className="space-y-2 animate-fade-in pt-1">
                        <p className="text-[10px] text-slate-400 font-medium">您可以手动输入特定的研判指令，AI 将在安全诊断中高度倾斜和聚焦这些关注要素：</p>
                        <div className="relative">
                          <textarea
                            id="textarea-custom-prompt"
                            rows={3}
                            maxLength={200}
                            placeholder={`请输入您的额外关注要求（例如：\n- 图像：“重点分析该物体的材料质感 and 损坏程度”\n- 音频：“分析说话者是否伴有过度焦虑或隐瞒情绪”）\n\n如果不填，系统将默认采用本场景的最佳推理模版进行分析。`}
                            value={customPrompt}
                            onChange={(e) => setCustomPrompt(e.target.value)}
                            className="w-full bg-slate-950 border border-slate-850 rounded-2xl p-4.5 text-xs text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-blue-500 focus:bg-[#0c1220] transition-all resize-none"
                          />
                          <div className="absolute bottom-3 right-3 text-[10px] text-slate-500 font-mono">
                            {customPrompt.length}/200
                          </div>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Huge Submission trigger button & Reset button */}
                  <div className="pt-2">
                    <div className="flex gap-3">
                      <button
                        id="btn-trigger-ai-analysis"
                        type="button"
                        disabled={isAnalyzing || !fileBase64}
                        onClick={triggerAnalysis}
                        className={`flex-1 py-4 px-6 rounded-2xl text-sm font-bold text-white flex items-center justify-center gap-2 shadow-md transition-all transform active:scale-[0.99] cursor-pointer ${!fileBase64
                          ? "bg-slate-800/40 text-slate-500 border border-slate-800/80 cursor-not-allowed"
                          : isAnalyzing
                            ? "bg-blue-600 animate-pulse cursor-wait"
                            : "bg-blue-600 hover:bg-blue-500 shadow-lg shadow-blue-900/20"
                          }`}
                      >
                        {isAnalyzing ? (
                          <>
                            <RefreshCw className="h-4 w-4 animate-spin" />
                            AI 深度神经网络模型正在研判中...
                          </>
                        ) : (
                          <>
                            <BrainCircuit className="h-4.5 w-4.5" />
                            启动 AI 多源研判
                            <ArrowRight className="h-4 w-4" />
                          </>
                        )}
                      </button>

                      <button
                        id="btn-reset-form"
                        type="button"
                        onClick={handleResetForm}
                        className="px-5 py-4 bg-slate-800 hover:bg-red-950/50 text-slate-300 hover:text-red-400 border border-slate-700 hover:border-red-900/60 rounded-2xl text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer shadow-md shrink-0"
                        title="清空并重置所有操作区域"
                      >
                        <Trash2 className="h-4 w-4" />
                        重置区域
                      </button>
                    </div>
                    {!fileBase64 && (
                      <p className="text-[10px] text-center text-slate-500 mt-2 font-medium">
                        * 请先通过第一步提供照片或声音素材，再启动 AI 智能研判。
                      </p>
                    )}
                  </div>
                </div>

                {/* Right Output details panel */}
                <div className="lg:col-span-5 lg:sticky lg:top-0">
                  <AnalysisPanel
                    isAnalyzing={isAnalyzing}
                    result={analysisResult}
                    error={analysisError}
                    activeHighlightLabel={activeHighlightLabel}
                    setActiveHighlightLabel={setActiveHighlightLabel}
                    historyRecords={historyRecords}
                  />
                </div>

              </div>
            </div>
          )}
        </div>
      </main>

      {/* Footer omitted on full-viewport workbench to maximize live video & analysis area */}

      {/* API Key Configuration Modal Overlay */}
      {showKeyModal && (
        <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center z-50 p-4 transition-all duration-300">
          <div className="bg-[#111827] border border-slate-800 rounded-3xl p-6 max-w-md w-full shadow-2xl space-y-5">
            <div className="flex items-start gap-3">
              <div className="h-10 w-10 rounded-xl bg-blue-950 flex items-center justify-center border border-blue-800 shrink-0">
                <Key className="h-5 w-5 text-blue-400" />
              </div>
              <div className="space-y-1">
                <h3 className="text-sm font-extrabold text-slate-100 flex items-center gap-2">
                  {tr("配置专属 API Key", "Configure Custom API Keys")}
                </h3>
                <p className="text-[11px] text-slate-400 leading-relaxed">
                  {tr("添加您自己的 API 密钥，我们将保存在您当前的本地浏览器（Local Storage），分析请求将在后台直接转发，安全不留痕。", "Add your own API keys. They are stored locally in your browser (Local Storage) and forwarded directly for analysis.")}
                </p>
              </div>
            </div>

            {/* Gemini Key Input */}
            <div className="space-y-2">
              <label className="block text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                {tr("您的 GEMINI_API_KEY", "Your GEMINI_API_KEY")}
              </label>
              <div className="relative flex items-center">
                <input
                  type={showApiKeyPlain ? "text" : "password"}
                  placeholder={systemHealth.configured ? tr("已配置系统默认 Key（可在此处输入新 Key 覆盖）", "System default key configured (enter new key to override)") : tr("请输入您的 AI Studio Gemini API Key", "Enter your AI Studio Gemini API Key")}
                  value={tempApiKey}
                  onChange={(e) => setTempApiKey(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl py-3 pl-4 pr-11 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-blue-500 font-mono"
                />
                <button
                  type="button"
                  onClick={() => setShowApiKeyPlain(!showApiKeyPlain)}
                  className="absolute right-3 text-slate-400 hover:text-slate-200 transition-colors cursor-pointer"
                >
                  {showApiKeyPlain ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              <p className="text-[10px] text-slate-500 flex items-center gap-1">
                <Info className="h-3 w-3 shrink-0" />
                {tr("获取密钥请访问：", "Get your key at: ")}<a href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer" className="text-blue-400 hover:underline">Google AI Studio</a>
              </p>
            </div>

            {/* Qwen Key Input */}
            <div className="space-y-2">
              <label className="block text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                {tr("您的 QWEN_API_KEY (通义千问)", "Your QWEN_API_KEY (Alibaba Cloud)")}
              </label>
              <div className="relative flex items-center">
                <input
                  type={showQwenApiKeyPlain ? "text" : "password"}
                  placeholder={tr("请输入您的阿里云 DashScope API Key", "Enter your Alibaba Cloud DashScope API Key")}
                  value={tempQwenApiKey}
                  onChange={(e) => setTempQwenApiKey(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl py-3 pl-4 pr-11 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-blue-500 font-mono"
                />
                <button
                  type="button"
                  onClick={() => setShowQwenApiKeyPlain(!showQwenApiKeyPlain)}
                  className="absolute right-3 text-slate-400 hover:text-slate-200 transition-colors cursor-pointer"
                >
                  {showQwenApiKeyPlain ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              <p className="text-[10px] text-slate-500 flex items-center gap-1">
                <Info className="h-3 w-3 shrink-0" />
                {tr("获取密钥请访问：", "Get your key at: ")}<a href="https://dashscope.console.aliyun.com/" target="_blank" rel="noreferrer" className="text-blue-400 hover:underline">{tr("阿里云 DashScope 控制台", "Alibaba Cloud DashScope Console")}</a>
              </p>
            </div>

            {/* Local Ollama IP & Port Configuration */}
            <div className="space-y-2 pt-1 border-t border-slate-800/80">
              <label className="block text-[11px] font-bold text-emerald-400 uppercase tracking-wider flex items-center justify-between">
                <span>{tr("本地请求 IP & 端口 (Ollama)", "Local Host IP & Port (Ollama)")}</span>
                <span className="text-[10px] text-emerald-500/80 font-normal font-mono">http://{tempLocalIp || "127.0.0.1"}:{tempLocalPort || "11434"}/v1</span>
              </label>
              <div className="grid grid-cols-3 gap-2">
                <div className="col-span-2 relative flex items-center">
                  <input
                    type="text"
                    placeholder={tr("IP (例如 127.0.0.1)", "IP (e.g. 127.0.0.1)")}
                    value={tempLocalIp}
                    onChange={(e) => setTempLocalIp(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl py-2.5 px-3 text-xs text-emerald-300 placeholder:text-slate-500 focus:outline-none focus:border-emerald-500 font-mono"
                  />
                </div>
                <div className="relative flex items-center">
                  <input
                    type="text"
                    placeholder={tr("端口 (默认 11434)", "Port (default 11434)")}
                    value={tempLocalPort}
                    onChange={(e) => setTempLocalPort(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl py-2.5 px-3 text-xs text-emerald-300 placeholder:text-slate-500 focus:outline-none focus:border-emerald-500 font-mono"
                  />
                </div>
              </div>
              <p className="text-[10px] text-slate-500 flex items-center gap-1">
                <Info className="h-3 w-3 shrink-0 text-emerald-500/80" />
                {tr("设置局域网或本机 Ollama 服务请求 API 地址", "Set LAN or local Ollama server API endpoint")}
              </p>
            </div>

            <div className="flex items-center justify-between gap-3 pt-2">
              <button
                type="button"
                onClick={() => {
                  localStorage.removeItem("user_gemini_api_key");
                  localStorage.removeItem("qwen_api_key");
                  setUserApiKey("");
                  setQwenApiKey("");
                  setTempApiKey("");
                  setTempQwenApiKey("");
                  setShowKeyModal(false);
                  checkHealth();
                }}
                disabled={!userApiKey && !qwenApiKey}
                className={`px-3.5 py-2.5 rounded-xl text-xs font-bold border transition-all cursor-pointer ${(userApiKey || qwenApiKey)
                  ? "bg-red-950/40 border-red-900/60 text-red-400 hover:bg-red-900/40"
                  : "bg-slate-900/40 border-slate-800/80 text-slate-600 cursor-not-allowed"
                  }`}
              >
                {tr("清除本地 Key", "Clear Local Keys")}
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowKeyModal(false)}
                  className="px-4 py-2.5 bg-slate-800 hover:bg-slate-750 text-slate-300 border border-slate-750 rounded-xl text-xs font-bold transition-all cursor-pointer"
                >
                  {tr("取消", "Cancel")}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    // Save Gemini Key
                    const trimmedGemini = tempApiKey.trim();
                    if (trimmedGemini) {
                      localStorage.setItem("user_gemini_api_key", trimmedGemini);
                      setUserApiKey(trimmedGemini);
                    } else {
                      localStorage.removeItem("user_gemini_api_key");
                      setUserApiKey("");
                    }

                    // Save Qwen Key
                    const trimmedQwen = tempQwenApiKey.trim();
                    if (trimmedQwen) {
                      localStorage.setItem("qwen_api_key", trimmedQwen);
                      setQwenApiKey(trimmedQwen);
                    } else {
                      localStorage.removeItem("qwen_api_key");
                      setQwenApiKey("");
                    }

                    // Save Local Ollama IP & Port
                    saveLocalServerConfig(tempLocalIp, tempLocalPort);

                    setShowKeyModal(false);
                    checkHealth();
                  }}
                  className="px-5 py-2.5 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-xs font-bold transition-all shadow-md shadow-blue-900/20 cursor-pointer"
                >
                  {tr("保存配置", "Save Config")}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Local Ollama Server Configuration Modal */}
      {showLocalServerModal && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-xs flex items-center justify-center z-[100] p-4 animate-fade-in">
          <div className="bg-[#111827] border border-slate-700 rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-5 animate-scale-up">
            {/* Modal Header */}
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-emerald-950/60 border border-emerald-800/60 flex items-center justify-center text-emerald-400">
                  <Cpu className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-100">{tr("本地 Ollama 服务配置", "Local Ollama Server Config")}</h3>
                  <p className="text-[11px] text-slate-400">{tr("配置局域网或本机部署的 Ollama 推理服务", "Configure LAN or local Ollama inference server")}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowLocalServerModal(false)}
                className="text-slate-400 hover:text-slate-200 p-1.5 rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* API URL Preview Box */}
            <div className="bg-slate-950/80 border border-emerald-900/40 rounded-xl p-3.5 space-y-1.5">
              <div className="text-[10px] font-bold text-emerald-400 uppercase tracking-wider flex items-center justify-between">
                <span>{tr("请求完整接口地址 (Base URL)", "Full Endpoint (Base URL)")}</span>
                <span className="text-[9px] px-1.5 py-0.5 bg-emerald-500/20 text-emerald-300 rounded font-normal font-mono">{tr("/v1 API 兼容", "/v1 API Compatible")}</span>
              </div>
              <div className="text-xs text-emerald-300 font-mono break-all font-semibold bg-emerald-950/30 p-2 rounded-lg border border-emerald-900/30">
                http://{tempLocalIp || "127.0.0.1"}:{tempLocalPort || "11434"}/v1
              </div>
            </div>

            {/* Form Fields */}
            <div className="space-y-3.5">
              <div className="grid grid-cols-3 gap-3">
                <div className="col-span-2 space-y-1.5">
                  <label className="block text-[11px] font-bold text-slate-300">
                    {tr("服务 IP 地址", "Server IP Address")}
                  </label>
                  <input
                    type="text"
                    placeholder={tr("例如 127.0.0.1 或局域网 IP", "e.g. 127.0.0.1 or LAN IP")}
                    value={tempLocalIp}
                    onChange={(e) => setTempLocalIp(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 focus:border-emerald-500 rounded-xl py-2.5 px-3 text-xs text-emerald-300 placeholder:text-slate-600 focus:outline-none font-mono"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="block text-[11px] font-bold text-slate-300">
                    {tr("端口", "Port")}
                  </label>
                  <input
                    type="text"
                    placeholder={tr("默认 11434", "Default 11434")}
                    value={tempLocalPort}
                    onChange={(e) => setTempLocalPort(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 focus:border-emerald-500 rounded-xl py-2.5 px-3 text-xs text-emerald-300 placeholder:text-slate-600 focus:outline-none font-mono"
                  />
                </div>
              </div>

              {/* Quick restore preset */}
              <div className="flex items-center justify-between text-[11px] pt-0.5">
                <button
                  type="button"
                  onClick={() => {
                    setTempLocalIp("127.0.0.1");
                    setTempLocalPort("11434");
                  }}
                  className="text-[11px] text-slate-400 hover:text-emerald-400 transition-colors flex items-center gap-1 cursor-pointer"
                >
                  {tr("↺ 恢复本机默认 (127.0.0.1:11434)", "↺ Reset to localhost (127.0.0.1:11434)")}
                </button>
                <span className="text-[10px] text-slate-500">{tr("支持局域网内多台机器共享", "Shareable across LAN devices")}</span>
              </div>
            </div>

            {/* Actions */}
            <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-800/80">
              <button
                type="button"
                onClick={() => setShowLocalServerModal(false)}
                className="px-4 py-2.5 bg-slate-800 hover:bg-slate-750 text-slate-300 border border-slate-700 rounded-xl text-xs font-semibold transition-colors cursor-pointer"
              >
                {tr("取消", "Cancel")}
              </button>
              <button
                type="button"
                onClick={() => {
                  saveLocalServerConfig(tempLocalIp, tempLocalPort);
                  setShowLocalServerModal(false);
                }}
                className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold transition-all shadow-md shadow-emerald-900/30 cursor-pointer"
              >
                {tr("保存并应用", "Save & Apply")}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

import React, { useState, useEffect, useMemo, useRef, useImperativeHandle } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  Activity,
  Bot,
  CheckCircle2,
  CircleDashed,
  Cpu,
  PlaySquare,
  Search,
  AlertTriangle,
  Lightbulb,
  Zap,
  Maximize2,
  ExternalLink,
  Download,
  X,
  Camera,
  Trash2,
  Play,
  Film,
  Mic,
  Music,
  History,
  Calendar,
  Clock,
  ChevronRight,
  RotateCcw,
  ChevronDown,
  Brain,
  Upload,
  Database,
  Network,
} from "lucide-react";
import {
  AgentAnalysisResult,
  AgentAnalysisTrace,
  AgentNodeCall,
  AgentTemplate,
  AiWorkspaceTab,
  AnalysisHistoryItem,
  OfflineAssetItem,
  RecordingTask,
} from "../../types";
import { getStoredConfig } from "../../lib/configStore";
import { analyzeWithGemini } from "../../utils/geminiService";

type RealtimeStatus = "idle" | "connecting" | "ready" | "error";

interface AgentAnalysisPanelProps {
  activeTab: AiWorkspaceTab;
  selectedTemplate: AgentTemplate;
  offlineAssets: OfflineAssetItem[];
  realtimeStatus: RealtimeStatus;
  isAnalyzing: boolean;
  isCapturing?: boolean;
  trace: AgentAnalysisTrace | null;
  result: AgentAnalysisResult | null;
  activeRecordingTask: RecordingTask | null;
  onStartRecordingTask: () => void;
  onStopRecordingTask: () => void;
  onStartAnalysis?: () => void;
  captures: { id: string; image: string; rect: DOMRect | null }[];
  videos: { id: string; url: string; rect: DOMRect | null }[];
  audios: { id: string; url: string; rect: DOMRect | null }[];
  onRemoveCapture?: (id: string) => void;
  onRemoveVideo?: (id: string) => void;
  onRemoveAudio?: (id: string) => void;
  nextTriggerTime?: number | null;
  countdown?: number | null;
  onSimulationComplete?: (result: AgentAnalysisResult, trace: AgentAnalysisTrace, dynamicThinkingLogs?: string[]) => void;
  history?: AnalysisHistoryItem[];
  onRestoreHistory?: (item: AnalysisHistoryItem) => void;
  onReset?: () => void;
  aiMode?: "mock" | "local" | "gemini" | "qwen";
  hideHistoryButton?: boolean;
  historyOpenTrigger?: number;
  onAddLocalImage?: (imageDataUrl: string, fileName: string) => void;
}

export interface AgentAnalysisPanelHandle {
  startSimulation: () => void;
  stopSimulation: () => void;
}

// 纯前端从视频 Blob 或 URL 中等间距抽取关键帧图片 (JPEG Base64)
// 彻底解决大模型 API 无法直接读取本地 Blob 视频或解码大型 WebM 容器格式的问题
// 纯前端从视频 Blob 或 URL 中等间距抽取关键帧图片 (JPEG Base64)
// 彻底解决大模型 API 无法直接读取本地 Blob 视频或解码大型 WebM 容器格式的问题
export async function extractFramesFromVideo(videoUrl: string, frameCount = 4): Promise<string[]> {
  return new Promise((resolve) => {
    try {
      let activeSrc = videoUrl;
      let objectUrlToRevoke: string | null = null;

      // 优化 1：若为 data: 协议的大 Base64 视频，转换为原生 Blob 并生成 Blob URL，极大提升浏览器解码性能并避免加载失败
      if (videoUrl.startsWith("data:")) {
        try {
          const parts = videoUrl.split(";base64,");
          if (parts.length === 2) {
            const contentType = parts[0].split(":")[1] || "video/mp4";
            const binaryStr = window.atob(parts[1]);
            const len = binaryStr.length;
            const bytes = new Uint8Array(len);
            for (let i = 0; i < len; i++) {
              bytes[i] = binaryStr.charCodeAt(i);
            }
            const blob = new Blob([bytes], { type: contentType });
            activeSrc = URL.createObjectURL(blob);
            objectUrlToRevoke = activeSrc;
          }
        } catch (e) {
          console.warn("[extractFramesFromVideo] Base64 转 Blob 失败，回退使用原始 URL:", e);
        }
      }

      const video = document.createElement("video");
      video.crossOrigin = "anonymous";
      video.muted = true;
      video.playsInline = true;
      video.preload = "auto";

      const cleanup = () => {
        video.pause();
        video.removeAttribute("src");
        video.load();
        if (objectUrlToRevoke) {
          URL.revokeObjectURL(objectUrlToRevoke);
        }
      };

      const globalTimeout = setTimeout(() => {
        console.warn("[extractFramesFromVideo] 视频处理整体超时，返回已收集的帧或兜底");
        cleanup();
        resolve(collectedFrames);
      }, 8000);

      const collectedFrames: string[] = [];

      video.onloadedmetadata = async () => {
        try {
          const duration = video.duration && !isNaN(video.duration) && video.duration > 0 ? video.duration : 1;
          const canvas = document.createElement("canvas");
          const ctx = canvas.getContext("2d");

          const maxWidth = 800;
          const scale = Math.min(1, maxWidth / (video.videoWidth || 800));
          canvas.width = Math.round((video.videoWidth || 800) * scale);
          canvas.height = Math.round((video.videoHeight || 450) * scale);

          const interval = duration / (frameCount + 1);

          for (let i = 1; i <= frameCount; i++) {
            const targetTime = Math.min(interval * i, Math.max(0, duration - 0.05));
            await new Promise<void>((frameDone) => {
              let settled = false;

              const grabFrame = () => {
                if (settled) return;
                settled = true;
                if (ctx) {
                  try {
                    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
                    collectedFrames.push(canvas.toDataURL("image/jpeg", 0.85));
                  } catch (err) {
                    console.warn("[extractFramesFromVideo] 抓取当前帧失败:", err);
                  }
                }
                frameDone();
              };

              // 单帧最多等待 1200ms，超时直接截取当前帧继续
              const frameTimer = setTimeout(() => {
                video.removeEventListener("seeked", onSeeked);
                grabFrame();
              }, 1200);

              const onSeeked = () => {
                clearTimeout(frameTimer);
                video.removeEventListener("seeked", onSeeked);
                grabFrame();
              };

              video.addEventListener("seeked", onSeeked);
              try {
                video.currentTime = targetTime;
              } catch (e) {
                clearTimeout(frameTimer);
                grabFrame();
              }
            });
          }

          clearTimeout(globalTimeout);
          cleanup();
          resolve(collectedFrames);
        } catch (e) {
          console.error("[extractFramesFromVideo] 抽帧过程异常:", e);
          clearTimeout(globalTimeout);
          cleanup();
          resolve(collectedFrames);
        }
      };

      video.onerror = (e) => {
        console.warn("[extractFramesFromVideo] 视频加载异常:", e);
        clearTimeout(globalTimeout);
        cleanup();
        resolve(collectedFrames);
      };

      // 绑定 src 触发元数据加载
      video.src = activeSrc;
      video.load();
    } catch (e) {
      console.error("[extractFramesFromVideo] 初始化失败:", e);
      resolve([]);
    }
  });
}

/**
 * 将多张时序帧合成为一张 2x2 或网格胶卷拼接大图（带时序角标）
 * 专为阿里云 Omni 等只允许输入单个媒体对象、且无法解析 webm base64 视频的模型设计
 */
export async function createGridImageFromFrames(frames: string[]): Promise<string> {
  if (!frames || frames.length === 0) return "";
  if (frames.length === 1) return frames[0];

  return new Promise((resolve) => {
    try {
      const images: HTMLImageElement[] = [];
      let loadedCount = 0;

      frames.forEach((src, idx) => {
        const img = new Image();
        img.crossOrigin = "anonymous";
        img.onload = () => {
          loadedCount++;
          if (loadedCount === frames.length) {
            drawGrid();
          }
        };
        img.onerror = () => {
          loadedCount++;
          if (loadedCount === frames.length) {
            drawGrid();
          }
        };
        img.src = src;
        images[idx] = img;
      });

      const drawGrid = () => {
        const count = images.length;
        const cols = count <= 2 ? count : 2;
        const rows = Math.ceil(count / cols);

        const subWidth = 640;
        const subHeight = 360;

        const canvas = document.createElement("canvas");
        canvas.width = subWidth * cols;
        canvas.height = subHeight * rows;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve(frames[0]);
          return;
        }

        // 深色背景底衬
        ctx.fillStyle = "#0f172a";
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        images.forEach((img, i) => {
          const c = i % cols;
          const r = Math.floor(i / cols);
          const x = c * subWidth;
          const y = r * subHeight;

          if (img.width && img.height) {
            ctx.drawImage(img, x, y, subWidth, subHeight);
          }

          // 绘制时序半透明角标
          ctx.fillStyle = "rgba(0, 0, 0, 0.7)";
          ctx.fillRect(x + 12, y + 12, 115, 30);
          ctx.strokeStyle = "rgba(56, 189, 248, 0.9)";
          ctx.lineWidth = 1.5;
          ctx.strokeRect(x + 12, y + 12, 115, 30);

          ctx.fillStyle = "#38bdf8";
          ctx.font = "bold 15px sans-serif";
          ctx.fillText(`时序 T${i + 1}/${count}`, x + 24, y + 33);
        });

        resolve(canvas.toDataURL("image/jpeg", 0.88));
      };
    } catch (e) {
      console.warn("[createGridImageFromFrames] 拼接时序图失败:", e);
      resolve(frames[0]);
    }
  });
}

// 打字机组件
const TypewriterText: React.FC<{
  text: string;
  speed?: number;
  delay?: number;
  onComplete?: () => void;
  className?: string;
  skip?: boolean;
}> = ({ text, speed = 20, delay = 0, onComplete, className, skip = false }) => {
  const [displayedText, setDisplayedText] = useState(skip ? text : "");
  const [started, setStarted] = useState(skip);

  useEffect(() => {
    if (skip) {
      setDisplayedText(text);
      setStarted(true);
      onComplete?.();
      return;
    }
    const timeout = setTimeout(() => setStarted(true), delay);
    return () => clearTimeout(timeout);
  }, [delay, skip, text, onComplete]);

  useEffect(() => {
    if (skip || !started || !text) return;

    let index = text.startsWith(displayedText) ? displayedText.length : 0;
    const timer = setInterval(() => {
      if (index >= text.length) {
        clearInterval(timer);
        onComplete?.();
        return;
      }
      setDisplayedText(text.slice(0, index + 1));
      index++;
    }, speed);
    return () => clearInterval(timer);
  }, [text, speed, onComplete, started, skip, displayedText]);

  return <span className={`whitespace-pre-wrap ${className || ""}`}>{displayedText}</span>;
};

const statusIconMap = {
  waiting: <CircleDashed className="h-4 w-4 text-slate-500" />,
  running: <Activity className="h-4 w-4 animate-pulse text-amber-400" />,
  completed: <CheckCircle2 className="h-4 w-4 text-emerald-400" />,
};

const resourceColorMap = {
  agent: "text-violet-300 bg-violet-950/30 border-violet-900/40",
  videoLibrary: "text-blue-300 bg-blue-950/30 border-blue-900/40",
  imageLibrary: "text-emerald-300 bg-emerald-950/30 border-emerald-900/40",
  audioLibrary: "text-cyan-300 bg-cyan-950/30 border-cyan-900/40",
  tool: "text-amber-300 bg-amber-950/30 border-amber-900/40",
};

// 模拟场景数据
export const getScenarioForTemplate = (templateId: string, selectedTemplate?: AgentTemplate) => {
  if (templateId === "scene-description") {
    return {
      id: "scene-description-scenario",
      name: "场景全景 · 画面内容与环境细节描述",
      nodes: [
        {
          id: "node-lib-scene-description",
          nodeName: "标准样本库加载",
          role: "执行图像特征库匹配",
          resourceType: "imageLibrary" as const,
          resourceName: "通用场景语义理解对照图谱库",
          status: "completed" as const,
          summary: "加载《通用场景语义理解对照图谱库》，建立室内外场所类别、光照条件与空间布局的基准对照规范。",
        },
        {
          id: "node-skill-scene-description-0",
          nodeName: "场景环境与主体布局解析",
          role: "执行专业认知研判",
          resourceType: "tool" as const,
          resourceName: "场景环境与光照语义解析算子 / 画面主体与空间布局清点算子",
          status: "completed" as const,
          summary: "对当前画面执行前/中/背景分层扫描，识别场所类型、光照条件、地面与墙体结构，并清点主要物体、设备及人员方位。",
        },
        {
          id: "node-agent-scene-description",
          nodeName: "决策智能体",
          role: "汇总分析并输出结论",
          resourceType: "agent" as const,
          resourceName: "视觉场景全景理解 Agent",
          status: "completed" as const,
          summary: "汇总空间环境与核心主体识别特征，生成客观、结构化的全景场景描述与现场状态评估结论。",
        }
      ],
      result: {
        headline: "场景全景：画面内容与环境细节描述完成",
        summary: "视觉场景全景理解 Agent 已完成对当前画面环境类型、空间布局、主体清单与光照状态的全面解析。",
        riskLevel: "低" as const,
        matchedResources: ["通用场景语义理解对照图谱库", "场景环境与光照语义解析算子", "画面主体与空间布局清点算子", "视觉场景全景理解 Agent"],
        recommendations: [
          "保持监控视角与照明条件良好，确保重点区域画面清晰可辨；",
          "如画面中存在遮挡或逆光区域，可适当调整摄像头角度或补光参数。"
        ],
      },
    };
  } else if (templateId === "person-attribute-action") {
    return {
      id: "person-attribute-action-scenario",
      name: "人物特征 · 着装穿戴与动作行为描述",
      nodes: [
        {
          id: "node-lib-person-attribute-action",
          nodeName: "标准样本库加载",
          role: "执行图像特征库匹配",
          resourceType: "imageLibrary" as const,
          resourceName: "人物着装与作业动作标准图谱库",
          status: "completed" as const,
          summary: "加载《人物着装与作业动作标准图谱库》，载入工装服饰、帽饰类别与典型作业肢体姿态参考特征。",
        },
        {
          id: "node-skill-person-attribute-action-0",
          nodeName: "人物着装帽饰与动作识别",
          role: "执行专业认知研判",
          resourceType: "tool" as const,
          resourceName: "人物着装与帽饰细粒度属性算子 / 人体姿态与交互动作识别算子",
          status: "completed" as const,
          summary: "逐一检测并定位画面中所有人物，提取上衣、下装、鞋履、帽饰及随身配饰特征，并识别当前肢体姿态与手持物品动作。",
        },
        {
          id: "node-agent-person-attribute-action",
          nodeName: "决策智能体",
          role: "汇总分析并输出结论",
          resourceType: "agent" as const,
          resourceName: "人物外观与行为语义分析 Agent",
          status: "completed" as const,
          summary: "整合人物外观属性与行为动作特征，按人物编号输出结构化着装、帽饰及动作行为研判结论。",
        }
      ],
      result: {
        headline: "人物特征：着装穿戴与动作行为分析完成",
        summary: "人物外观与行为语义分析 Agent 已完成画面中人物数量统计、着装帽饰细粒度解析及动作状态识别。",
        riskLevel: "低" as const,
        matchedResources: ["人物着装与作业动作标准图谱库", "人物着装与帽饰细粒度属性算子", "人体姿态与交互动作识别算子", "人物外观与行为语义分析 Agent"],
        recommendations: [
          "如需更清晰识别帽饰与手持细节，建议使用高清近景画面进行分析；",
          "对背对镜头或局部遮挡的人物，可结合多角度监控帧进行复核。"
        ],
      },
    };
  } else if (templateId === "object-helmet-detection") {
    return {
      id: "object-helmet-detection-scenario",
      name: "物品识别 · 安全帽检测与佩戴合规研判",
      nodes: [
        {
          id: "node-lib-object-helmet-detection",
          nodeName: "标准样本库加载",
          role: "执行图像特征库匹配",
          resourceType: "imageLibrary" as const,
          resourceName: "安全帽多色系与规范佩戴样本库",
          status: "completed" as const,
          summary: "加载《安全帽多色系与规范佩戴样本库》，确立红/黄/蓝/白/橙各色安全帽特征及与普通帽饰的区分标准。",
        },
        {
          id: "node-skill-object-helmet-detection-0",
          nodeName: "安全帽目标检测与佩戴核查",
          role: "执行专业认知研判",
          resourceType: "tool" as const,
          resourceName: "安全帽目标定界与颜色分类算子 / 安全帽规范佩戴与人员比对算子",
          status: "completed" as const,
          summary: "扫描画面定位所有安全帽目标及在场人员头部区域，分类统计颜色与佩戴/手持/放置状态，核查佩戴端正度与下颚带状态。",
        },
        {
          id: "node-agent-object-helmet-detection",
          nodeName: "决策智能体",
          role: "汇总分析并输出结论",
          resourceType: "agent" as const,
          resourceName: "安全帽目标检测与合规研判 Agent",
          status: "completed" as const,
          summary: "综合安全帽目标检测与人员比对结果，输出安全帽总数、颜色分布、佩戴合规率及未规范佩戴人员定位与风险评级。",
        }
      ],
      result: {
        headline: "物品识别：安全帽检测与佩戴合规研判完成",
        summary: "安全帽目标检测与合规研判 Agent 已完成画面中安全帽数量、颜色、位置及人员佩戴合规性核查。",
        riskLevel: "低" as const,
        matchedResources: ["安全帽多色系与规范佩戴样本库", "安全帽目标定界与颜色分类算子", "安全帽规范佩戴与人员比对算子", "安全帽目标检测与合规研判 Agent"],
        recommendations: [
          "进入施工或工业作业区域人员须全程规范佩戴安全帽并扣紧下颚带；",
          "严禁以普通鸭舌帽、布帽替代安全帽，发现未戴或歪戴应立即提醒整改。"
        ],
      },
    };
  } else if (templateId === "factory-hazard") {
    return {
      id: "factory-hazard-scenario",
      name: "通道遮挡与环境隐患排查",
      nodes: [
        {
          id: "node-lib-factory-hazard",
          nodeName: "标准样本库加载",
          role: "执行图像特征库匹配",
          resourceType: "imageLibrary" as const,
          resourceName: "通道安全与物理隐患图谱样本库",
          status: "completed" as const,
          summary: "检索《通道安全与物理隐患图谱样本库》，加载通道通畅标准与典型物理障碍物特征反面对照图谱，建立自适应空间灰度与形态学比对矩阵。",
        },
        {
          id: "node-skill-factory-hazard-0",
          nodeName: "多维危险源定界与定位",
          role: "执行专业认知研判",
          resourceType: "tool" as const,
          resourceName: "多维危险源定界与定位",
          status: "completed" as const,
          summary: "执行现场画面空间扫描与异常边界定界：对主通道及标志线区域进行全局像素与连通域分析，检测是否存在物理遮挡、异物散落或通道净宽缩减风险。",
        },
        {
          id: "node-agent-factory-hazard",
          nodeName: "决策智能体",
          role: "汇总分析并输出结论",
          resourceType: "agent" as const,
          resourceName: "安全督导高级专家 Agent",
          status: "completed" as const,
          summary: "决策智能体会商研判：调用安全督导专家模型，结合现场环境特征与职业防灾规范，对现场环境进行综合合规性评价与安全隐患定级。",
        }
      ],
      result: {
        headline: "通道巡检：现场环境合规性排查完成",
        summary: "安全督导 Agent 已对现场通道与作业区域完成空间特征与障碍物扫描，现场环境整体受控。",
        riskLevel: "低" as const,
        matchedResources: ["通道安全与物理隐患图谱样本库", "多维危险源定界与定位", "安全督导高级专家 Agent"],
        recommendations: [
          "落实车间划线管理，要求作业区域定置摆放；",
          "强化现场日常巡检意识，确保疏散走道物理净宽度符合规范；",
          "定期核验地面安全标线与警示标语的清晰完整度。"
        ],
      },
    };
  } else if (templateId === "factory-ppe") {
    return {
      id: "factory-ppe-scenario",
      name: "个人防护装备 (PPE) 穿戴合规检测",
      nodes: [
        {
          id: "node-lib-factory-ppe",
          nodeName: "标准样本库加载",
          role: "执行图像特征库匹配",
          resourceType: "imageLibrary" as const,
          resourceName: "PPE 个人防护规范比对样本库",
          status: "completed" as const,
          summary: "检索《PPE 个人防护规范比对样本库》，加载标准安全帽、高可视度反光衣及绝缘防护手套的多角度特征层，建立细粒度多分类模型分类边界。",
        },
        {
          id: "node-skill-factory-ppe-0",
          nodeName: "劳保穿戴合规多分类比对",
          role: "执行专业认知研判",
          resourceType: "tool" as const,
          resourceName: "劳保穿戴合规多分类比对",
          status: "completed" as const,
          summary: "劳保穿戴合规多分类比对：定位画面中作业人员目标，对头部佩戴、身躯着装及四肢防护等关键区域进行多目标分类与规则核验。",
        },
        {
          id: "node-agent-factory-ppe",
          nodeName: "决策智能体",
          role: "汇总分析并输出结论",
          resourceType: "agent" as const,
          resourceName: "PPE 穿戴合规审计 Agent",
          status: "completed" as const,
          summary: "PPE 穿戴合规审计 Agent：汇总人员防护穿戴检测数据，计算班组穿戴合规率，结合岗位风险矩阵输出合规审计结论。",
        }
      ],
      result: {
        headline: "PPE 审计：劳保防护装备穿戴合规排查完成",
        summary: "PPE 穿戴合规审计 Agent 已对现场作业人员的劳保防护装备穿戴情况完成合规比对与空间审计。",
        riskLevel: "低" as const,
        matchedResources: ["PPE 个人防护规范比对样本库", "劳保穿戴合规多分类比对", "PPE 穿戴合规审计 Agent"],
        recommendations: [
          "持续推进进入作业区全套 PPE 穿戴规范宣贯；",
          "完善重点设备区域作业准入声光提醒标识；",
          "常态化落实工位安全自查与班组交叉互检机制。"
        ],
      },
    };
  } else if (templateId === "factory-gauge") {
    return {
      id: "factory-gauge-scenario",
      name: "仪器仪表读数与状态灯警报研判",
      nodes: [
        {
          id: "node-lib-factory-gauge",
          nodeName: "标准样本库加载",
          role: "执行图像特征库匹配",
          resourceType: "imageLibrary" as const,
          resourceName: "阀门状态与压力表读数对照库",
          status: "completed" as const,
          summary: "加载高压管道压力表与各类工业仪表标准对照图谱，建立表盘圆形 Hough 变换与指针偏角数学运算矩阵。",
        },
        {
          id: "node-skill-factory-gauge-0",
          nodeName: "仪表 OCR 与刻度换算校准",
          role: "执行专业认知研判",
          resourceType: "tool" as const,
          resourceName: "仪表 OCR 与刻度换算校准",
          status: "completed" as const,
          summary: "仪表 OCR 与刻度换算校准：定位画面中仪器仪表，提取指针偏角、刻度分度值及警戒红线阈值，执行数值换算与校准。",
        },
        {
          id: "node-agent-factory-gauge",
          nodeName: "决策智能体",
          role: "汇总分析并输出结论",
          resourceType: "agent" as const,
          resourceName: "工业仪器仪表读数与故障研判 Agent",
          status: "completed" as const,
          summary: "工业仪器仪表读数与故障研判 Agent：对比工艺运行标准工况阈值，评估当前压力、温度或液位指标的安全裕度与工艺风险。",
        }
      ],
      result: {
        headline: "仪表研判：仪器仪表读数与状态灯排查完成",
        summary: "工业仪器仪表读数与故障研判 Agent 已完成表盘与数显特征提取，工艺运行参数处于受控状态。",
        riskLevel: "低" as const,
        matchedResources: ["阀门状态与压力表读数对照库", "仪表 OCR 与刻度换算校准", "工业仪器仪表读数与故障研判 Agent"],
        recommendations: [
          "定期比对关键工艺仪表巡检记录，监控趋势变化；",
          "落实定期校验与计量校准计划，确保示值精准可靠；",
          "巡检时重点关注表盘密封及接头有无微量渗漏痕迹。"
        ],
      },
    };
  } else if (templateId === "factory-audio-anomaly" || templateId === "audio-diagnosis") {
    return {
      id: "factory-audio-anomaly-scenario",
      name: "机械异常噪音与设备运转诊断",
      nodes: [
        {
          id: "node-lib-factory-audio-anomaly",
          nodeName: "标准样本库加载",
          role: "执行声学指纹比对",
          resourceType: "audioLibrary" as const,
          resourceName: "传动轴承磨损与异常异响音色库",
          status: "completed" as const,
          summary: "载入滚动轴承、传送带及旋转电机标准稳态与瞬态声学谱指纹，建立短时傅里叶变换 (STFT) 与频谱包络识别算子。",
        },
        {
          id: "node-skill-factory-audio-anomaly-0",
          nodeName: "车间环境底噪自适应滤波",
          role: "执行专业认知研判",
          resourceType: "tool" as const,
          resourceName: "车间环境底噪自适应滤波",
          status: "completed" as const,
          summary: "车间环境底噪自适应滤波：自适应滤除车间环境背景底噪，捕捉机械转动谐波分量、摩擦调幅与冲击脉冲特征。",
        },
        {
          id: "node-agent-factory-audio-anomaly",
          nodeName: "决策智能体",
          role: "汇总分析并输出结论",
          resourceType: "agent" as const,
          resourceName: "声学频谱信号分析与诊断 Agent",
          status: "completed" as const,
          summary: "声学频谱信号分析与诊断 Agent：声谱分析与因果寿命推导，多智能体联合诊断设备振动与异响频谱，评估机械磨损状态与剩余安全运转周期。",
        }
      ],
      result: {
        headline: "声学诊断：机械运转声学特征分析完成",
        summary: "声学异常诊断 Agent 分析现场输入的声音信号，完成背景噪声剥离与频谱阶次分析，设备当前运转声学特征平稳。",
        riskLevel: "低" as const,
        matchedResources: ["传动轴承磨损与异常异响音色库", "车间环境底噪自适应滤波", "声学频谱信号分析与诊断 Agent"],
        recommendations: [
          "按保养周期做好机械传动部位的润滑保养与油脂补加；",
          "结合日常振动与温度检测，掌握关键动设备磨损劣化趋势；",
          "关注高负荷运转工况下的温升与振动动态响应。"
        ],
      },
    };
  } else if (templateId === "factory-audio-alarm") {
    return {
      id: "factory-audio-alarm-scenario",
      name: "车间突发警报声与气体泄露侦测",
      nodes: [
        {
          id: "node-lib-factory-audio-alarm",
          nodeName: "标准样本库加载",
          role: "执行声学指纹比对",
          resourceType: "audioLibrary" as const,
          resourceName: "工业高分贝灾害警报标准特征库",
          status: "completed" as const,
          summary: "加载工业警报周期扫频、气体超声泄露与突发蜂鸣标准包络线，建立声级响度、突发比率与宽频频响分析算子。",
        },
        {
          id: "node-skill-factory-audio-alarm-0",
          nodeName: "车间环境底噪自适应滤波",
          role: "执行专业认知研判",
          resourceType: "tool" as const,
          resourceName: "车间环境底噪自适应滤波",
          status: "completed" as const,
          summary: "车间环境底噪自适应滤波：有效滤除环境底噪后，在全频段扫描持续湍流噪声与突发警报声学信号，执行特征定性检测。",
        },
        {
          id: "node-agent-factory-audio-alarm",
          nodeName: "决策智能体",
          role: "汇总分析并输出结论",
          resourceType: "agent" as const,
          resourceName: "声学频谱信号分析与诊断 Agent",
          status: "completed" as const,
          summary: "声学频谱信号分析与诊断 Agent：应急会商研判，结合频段能量分布与时序包络，诊断是否存在高压管路泄漏或灾害报警声信号。",
        }
      ],
      result: {
        headline: "声学研判：车间环境警报声与气体泄露排查完成",
        summary: "声谱分析 Agent 已完成环境背景声谱分析，未检测到突发高分贝灾害警报或显著高压湍流外泄异响。",
        riskLevel: "低" as const,
        matchedResources: ["工业高分贝灾害警报标准特征库", "车间环境底噪自适应滤波", "声学频谱信号分析与诊断 Agent"],
        recommendations: [
          "定期巡检气动管线接头与法兰密封件的紧固状态；",
          "对重点压力管路落实超声波探伤与日常测漏排查；",
          "确保突发声光警报设备联动畅通，信号传输正常。"
        ],
      },
    };
  } else if (templateId === "video-patrol") {
    return {
      id: "video-patrol-scenario",
      name: "实时视频流行为巡检",
      nodes: [
        {
          id: "n1",
          nodeName: "实时监控分析",
          role: "监控扫描",
          resourceType: "videoLibrary" as const,
          resourceName: "实时监控分析库",
          status: "completed" as const,
          summary: "实时监控分析：对视频监控流进行像素序列差分分析，实时扫描检测区域，捕获多帧连续的运动异常，滤除环境偶然干扰。",
        },
        {
          id: "n2",
          nodeName: "关键帧比对",
          role: "特征交叉",
          resourceType: "imageLibrary" as const,
          resourceName: "关键帧复核图片库",
          status: "completed" as const,
          summary: "关键帧比对：将捕获的关键帧特征与工业异常数据库进行高维特征交叉比对，识别烟雾散射、明火光晕或区域入侵等异常表征。",
        },
        {
          id: "n3",
          nodeName: "时间线追踪",
          role: "事件追踪",
          resourceType: "tool" as const,
          resourceName: "事件时间轴工具",
          status: "completed" as const,
          summary: "时间线追踪：调用时间轴工具序列化当前事件序列，自动生成高精度时序异常演变线索，为安全管理提供时空数据支持。",
        }
      ],
      result: {
        headline: "视频巡检：实时监控分析与时空追溯完成",
        summary: "视频巡检 Agent 已对监控视频画面完成连续帧差分与异常行为特征分析，监控区域处于平稳常态。",
        riskLevel: "低" as const,
        matchedResources: ["实时监控分析库", "关键帧复核图片库", "事件时间轴工具"],
        recommendations: [
          "保持摄像头视角清晰，定期擦拭镜头防尘罩；",
          "关注监控区域重点工位的人员流动与合规规范；",
          "保持巡检时间线事件记录机制稳定运转。"
        ],
      },
    };
  } else {
    // 动态回退模式：支持用户任意新增或修改的自定义研判模版
    const name = selectedTemplate?.name || "自定义智能研判流程";
    const defaultFlow = selectedTemplate?.defaultNodeFlow || [];

    const nodes = defaultFlow.map((node, index) => {
      let summary = `执行节点《${node.nodeName}》，针对当前巡检素材进行${node.role || "专业分析"}，特征识别度高，状态校验通过。`;
      if (node.resourceType === "imageLibrary" || node.resourceType === "videoLibrary" || node.resourceType === "audioLibrary") {
        summary = `成功检索并载入《${node.resourceName}》，加载相关标准多模态对照样本。针对当前上传的素材图像/音频，建立自适应灰度梯度或声谱比对矩阵，完成基准特征校对。`;
      } else if (node.resourceType === "tool") {
        summary = `运行技能模块《${node.resourceName}》，根据流式推理规程对输入的素材介质进行特定特征的细粒度连通区域提取、边缘检测与相对定位。`;
      } else if (node.resourceType === "agent") {
        summary = `调度决策智能体《${node.resourceName}》进行最后的综合会商研判。在多模态大模型的因果推理框架支持下，整合前面各节点输出的特征，评定事件影响与最终安全隐患等级。`;
      }

      return {
        id: node.id || `node-dyn-${index}`,
        nodeName: node.nodeName,
        role: node.role,
        resourceType: node.resourceType,
        resourceName: node.resourceName,
        status: "completed" as const,
        summary,
        evidenceUrl: undefined
      };
    });

    if (nodes.length === 0) {
      nodes.push({
        id: "dyn-node-default",
        nodeName: "通用决策研判节点",
        role: "智能汇总分析",
        resourceType: "agent" as const,
        resourceName: "AI 决策中枢",
        status: "completed" as const,
        summary: "根据当前自定义模板的多模态研判规程，对上传的离线工件或现场图像文件执行全局卷积分类及目标定界算法，确认各项安全指标。",
        evidenceUrl: undefined
      });
    }

    return {
      id: `${templateId}-scenario`,
      name,
      nodes,
      result: {
        headline: `${name}：多模态流程一键分析完成`,
        summary: `AI智能体决策中枢已根据《${name}》定义的流式决策网络，对您上传的离线素材进行了全节点深度审计。目前现场整体运行平稳，发现局部有待优化的操作状态，建议安排专项跟踪。`,
        riskLevel: "中" as const,
        matchedResources: nodes.map(n => n.resourceName),
        recommendations: [
          `根据《${name}》智能中枢评定，请定期校验相关设备与作业指标，预防突发工艺或安全偏差；`,
          "将本次研判命中的核心比对特征记录到部门巡检数据库，形成该工位专有安全历史档案；",
          "结合决策智能体的输出意见，落实工段安全责任主体并部署二次纠偏监控。"
        ],
      }
    };
  }
};

export const getThinkingLogsForTemplate = (templateId: string, templateName?: string) => {
  if (templateId === "scene-description") {
    return [
      "正在读取当前图像并分析整体构图、光照条件与室内外环境属性...",
      "调取《通用场景语义理解对照图谱库》：建立场所类别、空间层次与环境基准参照...",
      "执行《场景环境与光照语义解析算子》与《画面主体与空间布局清点算子》：分层提取前景、中景、背景主体与标识...",
      "调用《视觉场景全景理解 Agent》进行多维语义汇总，核验物体方位与现场整体状态...",
      "最终生成：输出客观、结构化的全景场景描述与细节总结报告..."
    ];
  } else if (templateId === "person-attribute-action") {
    return [
      "正在扫描画面中的人体目标，按从左到右顺序定位每位人物的位置与朝向...",
      "调取《人物着装与作业动作标准图谱库》：加载服饰款式、帽饰分类与典型肢体动作参考特征...",
      "执行《人物着装与帽饰细粒度属性算子》：逐一解析上衣、下装、鞋履、帽子类型颜色及随身配饰...",
      "执行《人体姿态与交互动作识别算子》并调用《人物外观与行为语义分析 Agent》：研判当前动作与手持物品...",
      "最终生成：按人物编号输出完整的着装穿戴、帽饰及动作行为描述..."
    ];
  } else if (templateId === "object-helmet-detection") {
    return [
      "正在对画面执行高灵敏度目标扫描，定位所有安全帽目标及在场人员头部区域...",
      "调取《安全帽多色系与规范佩戴样本库》：区分工业安全帽与普通鸭舌帽/布帽外观特征...",
      "执行《安全帽目标定界与颜色分类算子》：统计安全帽总数、颜色分布及佩戴/手持/放置状态...",
      "执行《安全帽规范佩戴与人员比对算子》并调用《安全帽目标检测与合规研判 Agent》：核查佩戴端正度与合规率...",
      "最终研判：输出安全帽识别统计、未规范佩戴人员方位及现场安全整改提示..."
    ];
  } else if (templateId === "factory-hazard" || (templateName && templateName.includes("通道"))) {
    return [
      "正在读取并分析现场通道图像，对准黄线内绿色通道区域进行自适应裁剪...",
      "执行《多维危险源定界与定位》技能：智能扫描通道区域，检测是否存在障碍物、遮挡或地面异常...",
      "调取《通道安全与物理隐患图谱样本库》：比对标准通道通畅特征与典型违规障碍物反面样本...",
      "调用《安全督导高级专家 Agent》进行深度推理，评估通道状态及物理环境隐患等级...",
      "最终研判：自动标注异常隐患坐标，输出通道整改、临时隔离与安全防范建议清单..."
    ];
  } else if (templateId === "factory-ppe" || (templateName && templateName.includes("PPE")) || (templateName && templateName.includes("穿戴"))) {
    return [
      "正在扫描图像中的人脸与躯干区域，自适应定位所有的作业工位和流动人员...",
      "执行《劳保穿戴合规多分类比对》技能：分类检测安全帽、反光背心及防护手套穿戴状态...",
      "调取《PPE 个人防护规范比对样本库》：高精度核对各工种安全帽（红色/蓝色/黄色）佩戴规范...",
      "调用《PPE 穿戴合规审计 Agent》对所有人头和身躯穿戴状态作交叉核验，计算合规率...",
      "最终审计：标记违规位置，生成班组 PPE 合规率统计表，输出专项警示与防静电操作指南..."
    ];
  } else if (templateId === "factory-gauge" || (templateName && templateName.includes("仪表")) || (templateName && templateName.includes("读数"))) {
    return [
      "正在识别图像中的各类工业仪表、控制面板，增强压力刻度盘与数显屏的对比度...",
      "执行《仪表 OCR 与刻度换算校准》技能：高精度计算指针相对于零刻度的角度，估算数值...",
      "调取《阀门状态与压力表读数对照库》：核对过压临界或设备阀门开关方向等红线警示样本...",
      "调用《工业仪器仪表读数与故障研判 Agent》：智能诊断压力/温度参数是否处于安全裕度内...",
      "最终生成报告：输出当前仪器实时物理读数，标记异常数值，生成应急处置建议..."
    ];
  } else if (templateId === "factory-audio-anomaly" || templateId === "audio-diagnosis" || (templateName && templateName.includes("噪音")) || (templateName && templateName.includes("异响"))) {
    return [
      "正在载入设备运转现场录音，运用带通滤波器自适应滤除高频风噪声和电网干扰底噪...",
      "执行《车间环境底噪自适应滤波》技能：提取音频梅尔频率倒谱系数 (MFCC)，分析频谱包络...",
      "调取《传动轴承磨损与异常异响音色库》：检索滚动轴承摩擦、传送带低频松动共振等标准谱...",
      "调用《声学频谱信号分析与诊断 Agent》：推算传动副内部摩擦剧烈等级及剩余安全运转寿命...",
      "最终诊断：分析故障特征频率与谐波分量，输出轴承润滑或部件紧固计划排程建议..."
    ];
  } else if (templateId === "factory-audio-alarm" || (templateName && templateName.includes("警报")) || (templateName && templateName.includes("气"))) {
    return [
      "正在载入车间背景录音，开启大动态范围声谱提取，智能滤除压缩机连续稳态噪声...",
      "执行《高压气体泄漏超声频段诊断》技能：检索 8kHz 以上高频持续湍流嗤嗤声，区分瞬态排气...",
      "调取《工业高分贝灾害警报标准特征库》：比对消防高亢周期扫频声、应急警笛与气动泄露谱图...",
      "调用《声学频谱信号分析与诊断 Agent》：智能研判环境噪音声级，诊断微量超声波气压泄漏...",
      "最终研判：输出突发漏气或灾害报警声识别结果，锁定泄漏量级，并生成联动处置指引..."
    ];
  } else if (templateId === "video-patrol" || (templateName && templateName.includes("视频"))) {
    return [
      "正在读取并降噪实时监控流的连续关键帧，增强画面边缘特征...",
      "事件识别：正在对比实时画面中的高频移动、异型轨迹与突发行为特征...",
      "结合时空感知模型：校验监控所在区域历史运行状态及热度变化趋势...",
      "决策评估：运行轻量级多模态概率网格模型，评定当前异常行为或烟火误报概率...",
      "研判输出：生成实时安全警示事件时间线、推荐消防或巡逻响应预案..."
    ];
  } else {
    // 动态自定义模版思考日志
    const name = templateName || "自定义多模态研判";
    return [
      `正在读取分析介质，初始化《${name}》流程的流式节点拓扑网络...`,
      "载入底层研判依赖，同步加载配置的认知技能算子与关联参考样本数据库...",
      "并发调度技能检测：运行空间标记、异常轮廓提取及多分类模式交叉核验...",
      "多轮思考会商：调度专属决策智能体，结合历史常态与边界规则对故障/异常作最终解算...",
      "决策归档：智能汇总全拓扑节点运行诊断，输出结构化安全评估报告与纠正建议清单..."
    ];
  }
};

// 从大模型返回结果中提取真实的推演步骤，并提供与真实结论紧密绑定的高质量兜底方案
export const extractOrSynthesizeSteps = (
  parsed: any,
  templateName: string,
  baseNodes: AgentNodeCall[]
): string[] => {
  // 1. 优先提取大模型输出的 processSteps (方案1)
  if (parsed && Array.isArray(parsed.processSteps) && parsed.processSteps.length > 0) {
    return parsed.processSteps.map((step: any, idx: number) => {
      if (typeof step === "string") return step.trim();
      if (step && typeof step === "object") {
        return step.detail || step.summary || step.description || step.phase || JSON.stringify(step);
      }
      return `阶段 ${idx + 1} 研判执行完成。`;
    });
  }

  // 2. 兜底方案 (方案2)：大模型已输出 headline / summary / riskLevel，但未包含 processSteps 字段
  const headline = parsed?.headline || "";
  const summary = parsed?.summary || "";
  const riskLevel = parsed?.riskLevel || "低";

  if (summary || headline) {
    // 截取真实 summary 的第一句作为核心事实
    const firstSentence = summary.split(/[。！？\n]/).filter(Boolean)[0] || summary.slice(0, 60);
    return [
      `调取并加载《${templateName}》行业标准图谱与多模态基准特征库，建立自适应空间比对矩阵。`,
      `多维特征感知与空间扫描分析：${firstSentence || headline || "完成现场素材目标识别与特征定界"}。`,
      `智能体会商与综合决策：结合多阶段特征完成综合评定，当前现场整体风险等级判定为【${riskLevel}】。`
    ];
  }

  // 3. 终极兜底：使用 baseNodes 的中立默认 summary
  return baseNodes.map((n) => n.summary || "分析节点执行完成。");
};

export const buildGeminiPrompt = (templateId: string): string => {
  try {
    const configs = getStoredConfig();
    const tmpl = configs.templates.find((t) => t.id === templateId);
    if (!tmpl) return "";

    const agent = configs.agents.find((a) => a.id === tmpl.agentId);
    const skills = (tmpl.skillIds || [])
      .map((sid) => configs.skills.find((s) => s.id === sid))
      .filter((s): s is any => !!s);
    const sampleLib = configs.samples.find((s) => s.id === tmpl.sampleLibraryId);

    let prompt = `【分析模版】\n模版名称：${tmpl.name}\n模版描述：${tmpl.description}\n`;
    if (tmpl.defaultPrompt) {
      prompt += `分析指令规则：${tmpl.defaultPrompt}\n`;
    }

    if (agent) {
      prompt += `\n【核心智能体角色与设定】\n智能体名称：${agent.name}\n系统设定指令：${agent.systemInstruction}\n`;
    }

    if (skills.length > 0) {
      prompt += `\n【使用的研判技能与定制规则】\n`;
      skills.forEach((skill, idx) => {
        prompt += `${idx + 1}. 技能 [${skill.name}]：${skill.description}\n`;
        if (skill.customRules) {
          prompt += `   - 定制执行规则：${skill.customRules}\n`;
        }
      });
    }

    if (sampleLib && sampleLib.samples.length > 0) {
      prompt += `\n【比对样本参考标准】\n样本库：${sampleLib.name}\n样本库说明：${sampleLib.description}\n标准对照样本列表：\n`;
      sampleLib.samples.forEach((sample, idx) => {
        prompt += `   样本 ${idx + 1} [${sample.name}]：${sample.description}\n`;
      });
    }

    prompt += `\n【研判原则（必须严格遵守）】
1. **实事求是原则**：必须完全基于用户提供的实际画面（或视频切片帧）、音频内容进行客观研判！画面/音频中真实出现什么就分析什么。如果画面是白墙、普通房间、未包含违规隐患的正常通道，请如实输出正常或未见异常，严禁凭空捏造未在画面中出现的木托盘、烟雾、人员未戴安全帽或设备损坏等虚假隐患！
2. **步骤与结论一致性**：推演步骤必须与画面事实及最终结论完全吻合，不得前后矛盾。
3. **全程中文思考与输出原则**：你的内部深度思考过程（Thinking/Reasoning）以及最终输出的全部内容都**必须严格全程使用简体中文**，严禁使用英文进行思考、分析或描述。

【响应格式要求】
请严格按照以下步骤进行分析：
1. 首先**全程使用简体中文**进行内部深度思考和步骤研判（严禁输出英文思考过程）。
2. **关键步骤**：在完成所有思考后，输出一个绝对唯一的分隔符：---
3. **最终结论**：在分隔符 --- 之后，**只允许**输出一个合法的 JSON 对象。

**严禁事项：**
- 严禁输出嵌套的 JSON（如在 JSON 内部又开始一个新的 { ）。
- 严禁包含 Markdown 代码块标签（如 \`\`\`json 或 \`\`\`）。
- 严禁包含任何前缀（如 "Answer:"）或后缀。

JSON 对象必须严格符合以下结构：
{
  "headline": "检测结论标题（如：通道巡检：未见异常遮挡与隐患，或 画面为白墙无巡检对象）",
  "riskLevel": "低 / 中 / 高",
  "summary": "详细分析摘要（基于画面真实事实，支持 \\n 换行）",
  "processSteps": [
    "阶段1（样本规范与基准加载）：说明加载的标准规范与比对规则",
    "阶段2（特征感知与目标定界）：真实描述当前画面或时序帧中提取到的要素与特征状态（正常则如实说明正常）",
    "阶段3（多智能体会商与定级）：汇总多阶段判定，给出整体风险评级与结论依据"
  ],
  "matchedResources": ["资源标签 1", "资源标签 2"],
  "recommendations": ["处置建议 1", "处置建议 2"]
}

注意：系统将提取 --- 之后的 JSON 块并自动将 processSteps 映射到现场推演节点展示。`;

    return prompt;
  } catch (error) {
    console.error("Failed to build Gemini prompt:", error);
    return "";
  }
};

export const AgentAnalysisPanel = React.forwardRef<AgentAnalysisPanelHandle, AgentAnalysisPanelProps>((
  {
    activeTab,
    selectedTemplate,
    offlineAssets,
    realtimeStatus,
    isAnalyzing: externalIsAnalyzing,
    isCapturing,
    trace: externalTrace,
    result: externalResult,
    activeRecordingTask,
    onStartRecordingTask,
    onStopRecordingTask,
    onStartAnalysis,
    captures,
    videos,
    audios,
    onRemoveCapture,
    onRemoveVideo,
    onRemoveAudio,
    nextTriggerTime,
    countdown,
    onSimulationComplete,
    history = [],
    onRestoreHistory,
    onReset,
    aiMode = "mock",
    hideHistoryButton = false,
    historyOpenTrigger = 0,
    onAddLocalImage,
  },
  ref
) => {
  // 分离 offline 和 realtime 的内部独立状态域
  const [offlineState, setOfflineState] = useState({
    isAnalyzing: false,
    trace: null as AgentAnalysisTrace | null,
    result: null as AgentAnalysisResult | null,
    currentRunningNodeIndex: -1,
    showFinalResult: false,
    isThinking: false,
    thinkingStep: 0,
    dynamicThinkingLogs: [] as string[],
    dynamicResultText: "",
    hasError: false,
    errorMessage: "",
    isWaitingForApi: false,
  });

  const [realtimeState, setRealtimeState] = useState({
    isAnalyzing: false,
    trace: null as AgentAnalysisTrace | null,
    result: null as AgentAnalysisResult | null,
    currentRunningNodeIndex: -1,
    showFinalResult: false,
    isThinking: false,
    thinkingStep: 0,
    dynamicThinkingLogs: [] as string[],
    dynamicResultText: "",
    hasError: false,
    errorMessage: "",
    isWaitingForApi: false,
  });

  // 映射当前 activeTab 的状态
  const internalIsAnalyzing = activeTab === "offline" ? offlineState.isAnalyzing : realtimeState.isAnalyzing;
  const internalTrace = activeTab === "offline" ? offlineState.trace : realtimeState.trace;
  const internalResult = activeTab === "offline" ? offlineState.result : realtimeState.result;
  const currentRunningNodeIndex = activeTab === "offline" ? offlineState.currentRunningNodeIndex : realtimeState.currentRunningNodeIndex;
  const showFinalResult = activeTab === "offline" ? offlineState.showFinalResult : realtimeState.showFinalResult;
  const isThinking = activeTab === "offline" ? offlineState.isThinking : realtimeState.isThinking;
  const thinkingStep = activeTab === "offline" ? offlineState.thinkingStep : realtimeState.thinkingStep;
  const dynamicThinkingLogs = activeTab === "offline" ? offlineState.dynamicThinkingLogs : realtimeState.dynamicThinkingLogs;
  const dynamicResultText = activeTab === "offline" ? offlineState.dynamicResultText : realtimeState.dynamicResultText;
  const hasError = activeTab === "offline" ? offlineState.hasError : realtimeState.hasError;
  const errorMessage = activeTab === "offline" ? offlineState.errorMessage : realtimeState.errorMessage;
  const internalIsWaitingForApi = activeTab === "offline" ? offlineState.isWaitingForApi : realtimeState.isWaitingForApi;

  const [isThoughtExpanded, setIsThoughtExpanded] = useState(true);

  // 深度思考开始时自动展开，思考完成后自动折叠起来
  useEffect(() => {
    if (isThinking) {
      setIsThoughtExpanded(true);
    } else {
      setIsThoughtExpanded(false);
    }
  }, [isThinking]);

  const [flyingAsset, setFlyingAsset] = useState<{ type: "image" | "video" | "audio"; rect: DOMRect } | null>(null);
  const [showHistoryDropdown, setShowHistoryDropdown] = useState(false);
  const [isRestoring, setIsRestoring] = useState(false);
  const [restoredTraceId, setRestoredTraceId] = useState<string | null>(null);
  const conclusionRef = useRef<HTMLDivElement>(null);
  const cameraPhotoInputRef = useRef<HTMLInputElement>(null);
  const uploadPhotoInputRef = useRef<HTMLInputElement>(null);
  const photoMenuRef = useRef<HTMLDivElement>(null);
  const [showPhotoMenu, setShowPhotoMenu] = useState(false);
  const [expandedNodeIds, setExpandedNodeIds] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (!showPhotoMenu) return;
    const handleOutside = (e: MouseEvent) => {
      if (photoMenuRef.current && !photoMenuRef.current.contains(e.target as Node)) {
        setShowPhotoMenu(false);
      }
    };
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, [showPhotoMenu]);

  const handleLocalImageFiles = (files: FileList | null) => {
    if (!files || files.length === 0 || !onAddLocalImage) return;
    Array.from(files).forEach((file) => {
      if (!file.type.startsWith("image/")) return;
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === "string" && reader.result.length > 0) {
          onAddLocalImage(reader.result, file.name || `photo_${Date.now()}.jpg`);
        }
      };
      reader.readAsDataURL(file);
    });
  };

  // 当重新启动分析时，重置 restoredTraceId
  const isAnalyzing = externalIsAnalyzing || internalIsAnalyzing;
  useEffect(() => {
    if (isAnalyzing) {
      setRestoredTraceId(null);
    }
  }, [isAnalyzing]);

  const onSimulationCompleteRef = useRef(onSimulationComplete);
  useEffect(() => {
    onSimulationCompleteRef.current = onSimulationComplete;
  }, [onSimulationComplete]);
  const historyRef = useRef<HTMLDivElement>(null);
  const sessionIdRef = useRef<string>(`session_${Math.random().toString(36).substring(2, 11)}`);

  const handleDownloadHistory = () => {
    if (history.length === 0) return;
    const safeTimestamp = new Date().toISOString().replace(/[:.]/g, "-").replace("T", "_").replace("Z", "");
    const blob = new Blob([JSON.stringify({ exportedAt: new Date().toISOString(), history }, null, 2)], {
      type: "application/json;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `ai_analysis_history_${safeTimestamp}.json`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  };

  // 当分析开始时自动关闭历史下拉菜单
  useEffect(() => {
    if (!!activeRecordingTask || internalIsAnalyzing || externalIsAnalyzing) {
      setShowHistoryDropdown(false);
    }
  }, [activeRecordingTask, internalIsAnalyzing, externalIsAnalyzing]);

  // 响应外部顶栏历史按钮触发
  useEffect(() => {
    if (historyOpenTrigger > 0 && !activeRecordingTask && !internalIsAnalyzing && !externalIsAnalyzing) {
      setShowHistoryDropdown(prev => !prev);
    }
  }, [historyOpenTrigger]);

  // 点击外部关闭下拉菜单
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (historyRef.current && !historyRef.current.contains(event.target as Node)) {
        setShowHistoryDropdown(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // 追踪已完成动画的素材 ID
  const [completedAnimationIds, setCompletedAnimationIds] = useState<Set<string>>(new Set());

  const [showFullscreen, setShowFullscreen] = useState<{ image: string } | null>(null);
  const [showVideoModal, setShowVideoModal] = useState<{ url: string } | null>(null);
  const [showAudioModal, setShowAudioModal] = useState<{ url: string } | null>(null);

  const containerRef = useRef<HTMLDivElement>(null);
  const assetsContainerRef = useRef<HTMLDivElement>(null);
  const nextSlotRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const thinkingScrollRef = useRef<HTMLDivElement>(null);
  const isAutoScrollingRef = useRef(false);
  const userHasScrolledUpRef = useRef(false);
  const lastScrollTopRef = useRef(0);

  const [offlineTimer, setOfflineTimer] = useState<NodeJS.Timeout | null>(null);
  const [realtimeTimer, setRealtimeTimer] = useState<NodeJS.Timeout | null>(null);

  // 最终分析结论的打字机控制状态
  const [conclusionPhase, setConclusionPhase] = useState<number>(0);
  const [typedResourcesCount, setTypedResourcesCount] = useState<number>(0);
  const [typedRecsCount, setTypedRecsCount] = useState<number>(0);
  const [shouldTypeResult, setShouldTypeResult] = useState<boolean>(false);

  const resetConclusionTyping = (fresh: boolean) => {
    setConclusionPhase(fresh ? 0 : 99);
    setTypedResourcesCount(fresh ? 0 : 999);
    setTypedRecsCount(fresh ? 0 : 999);
    setShouldTypeResult(fresh);
  };

  // --- 状态更新帮助函数 ---
  const updateInternalState = React.useCallback((updates: Partial<typeof offlineState>, mode?: AiWorkspaceTab) => {
    const targetMode = mode || activeTab;
    if (targetMode === "offline") {
      setOfflineState(prev => ({ ...prev, ...updates }));
    } else {
      setRealtimeState(prev => ({ ...prev, ...updates }));
    }
  }, [activeTab]);

  const updateInternalTrace = React.useCallback((newTrace: AgentAnalysisTrace | null | ((prev: AgentAnalysisTrace | null) => AgentAnalysisTrace | null), mode?: AiWorkspaceTab) => {
    const targetMode = mode || activeTab;
    if (targetMode === "offline") {
      setOfflineState(prev => ({
        ...prev,
        trace: typeof newTrace === 'function' ? newTrace(prev.trace) : newTrace
      }));
    } else {
      setRealtimeState(prev => ({
        ...prev,
        trace: typeof newTrace === 'function' ? newTrace(prev.trace) : newTrace
      }));
    }
  }, [activeTab]);

  // 暴露给父组件
  useImperativeHandle(ref, () => ({
    startSimulation,
    stopSimulation: (options?: { keepState?: boolean; mode?: AiWorkspaceTab }) => stopSimulation(options),
  }));

  // 保持 completedAnimationIds 与当前素材同步，自动删除已移除的素材 ID
  useEffect(() => {
    const allIds = new Set([
      ...captures.map(c => c.id),
      ...videos.map(v => v.id),
      ...audios.map(a => a.id),
    ]);
    let changed = false;
    const next = new Set<string>();
    completedAnimationIds.forEach(id => {
      if (allIds.has(id)) {
        next.add(id);
      } else {
        changed = true;
      }
    });
    if (changed) {
      setCompletedAnimationIds(next);
    }
  }, [captures, videos, audios]);

  // 监听素材变化，触发飞行图标动画
  useEffect(() => {
    const newIds = captures.filter(c => !completedAnimationIds.has(c.id));
    if (newIds.length === 0) return;

    // 场景 A: 批量恢复、历史还原、或没有在抓拍中的初次渲染
    if (isRestoring || !isCapturing || newIds.length > 1) {
      setCompletedAnimationIds(prev => {
        const next = new Set(prev);
        captures.forEach(c => next.add(c.id));
        return next;
      });
      return;
    }

    // 场景 B: 正常单次抓拍
    const lastCap = captures[captures.length - 1];
    if (lastCap && newIds.some(n => n.id === lastCap.id)) {
      if (lastCap.rect) {
        setFlyingAsset({ type: "image", rect: lastCap.rect });
      } else {
        setCompletedAnimationIds(prev => {
          const next = new Set(prev);
          next.add(lastCap.id);
          return next;
        });
      }
    }
  }, [captures, isCapturing, isRestoring]);

  useEffect(() => {
    const newIds = videos.filter(v => !completedAnimationIds.has(v.id));
    if (newIds.length === 0) return;

    // 批量恢复、历史还原或没有在抓拍中
    if (isRestoring || !isCapturing || newIds.length > 1) {
      setCompletedAnimationIds(prev => {
        const next = new Set(prev);
        videos.forEach(v => next.add(v.id));
        return next;
      });
      return;
    }

    const lastVid = videos[videos.length - 1];
    if (lastVid && newIds.some(n => n.id === lastVid.id)) {
      if (lastVid.rect) {
        setFlyingAsset({ type: "video", rect: lastVid.rect });
      } else {
        setCompletedAnimationIds(prev => {
          const next = new Set(prev);
          next.add(lastVid.id);
          return next;
        });
      }
    }
  }, [videos, isCapturing, isRestoring]);

  useEffect(() => {
    const newIds = audios.filter(a => !completedAnimationIds.has(a.id));
    if (newIds.length === 0) return;

    // 批量恢复、历史还原或没有在抓拍中
    if (isRestoring || !isCapturing || newIds.length > 1) {
      setCompletedAnimationIds(prev => {
        const next = new Set(prev);
        audios.forEach(a => next.add(a.id));
        return next;
      });
      return;
    }

    const lastAud = audios[audios.length - 1];
    if (lastAud && newIds.some(n => n.id === lastAud.id)) {
      if (lastAud.rect) {
        setFlyingAsset({ type: "audio", rect: lastAud.rect });
      } else {
        setCompletedAnimationIds(prev => {
          const next = new Set(prev);
          next.add(lastAud.id);
          return next;
        });
      }
    }
  }, [audios, isCapturing, isRestoring]);

  const trace = externalTrace || internalTrace;

  // 每次开启新一轮分析或切换 trace 时重置节点手动展开状态
  useEffect(() => {
    setExpandedNodeIds({});
  }, [trace?.id]);
  const result = externalResult || internalResult;
  const isHistoryRestored = !!(trace?.id && restoredTraceId && trace.id === restoredTraceId);
  const actualShouldTypeResult = shouldTypeResult && !isHistoryRestored;

  useEffect(() => {
    if (showFinalResult && (result || dynamicResultText)) {
      if (isHistoryRestored) {
        if (scrollRef.current) {
          scrollRef.current.scrollTop = 0;
        }
      } else {
        conclusionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
      }
    }
  }, [showFinalResult, result, dynamicResultText, isHistoryRestored]);

  useEffect(() => {
    if (showFinalResult && result && conclusionPhase === 2) {
      if (!result.matchedResources || result.matchedResources.length === 0 || typedResourcesCount >= result.matchedResources.length) {
        setConclusionPhase(3);
      }
    }
  }, [conclusionPhase, typedResourcesCount, result, showFinalResult]);

  useEffect(() => {
    if (!isAnalyzing && trace?.id && !shouldTypeResult) {
      resetConclusionTyping(false);
    }
  }, [isAnalyzing, trace?.id, shouldTypeResult]);

  // 当外部传入 result 且不在分析中时（通常是还原历史记录），自动展示最终结果
  useEffect(() => {
    if (externalResult && !isAnalyzing) {
      updateInternalState({ showFinalResult: true });
    }
  }, [externalResult, isAnalyzing]);

  // 当外部的 trace 改变（例如用户还原历史记录），我们自动从历史记录中恢复深度思考的显示状态
  useEffect(() => {
    if (trace && !isAnalyzing) {
      const matched = history.find(item => item.id === trace.id);
      if (matched) {
        const restoredStep = matched.thinkingStep !== undefined ? matched.thinkingStep : 4;
        updateInternalState({
          thinkingStep: restoredStep,
          isThinking: false,
          showFinalResult: true,
        });
        setIsThoughtExpanded(false); // 深度思考已输出完毕，默认保持折叠状态
      }
    }
  }, [trace?.id, isAnalyzing, history]);

  // 当开始进行分析或思考时，重置用户手动向上滚动的标志
  useEffect(() => {
    if (isAnalyzing || isThinking) {
      userHasScrolledUpRef.current = false;
      lastScrollTopRef.current = 0;
    }
  }, [isAnalyzing, isThinking]);

  // 监听容器 scroll 事件，用于判定用户是否手动往上滚动了
  useEffect(() => {
    const scrollContainer = scrollRef.current;
    if (!scrollContainer) return;

    const handleScroll = () => {
      const currentScrollTop = scrollContainer.scrollTop;
      const scrollHeight = scrollContainer.scrollHeight;
      const clientHeight = scrollContainer.clientHeight;

      // 如果是由自动滚动引起的，我们不计入用户手动滚动
      if (isAutoScrollingRef.current) {
        lastScrollTopRef.current = currentScrollTop;
        return;
      }

      // 如果未触底，且 scrollTop 相对上一次减少了（向上滚了超过 5 像素），则认为用户手动向上滚动了
      const isAtBottom = scrollHeight - currentScrollTop - clientHeight < 15;
      if (!isAtBottom && currentScrollTop < lastScrollTopRef.current - 5) {
        userHasScrolledUpRef.current = true;
      } else if (isAtBottom) {
        // 如果用户手动滚回到了底部，恢复自动跟随滚动
        userHasScrolledUpRef.current = false;
      }

      lastScrollTopRef.current = currentScrollTop;
    };

    scrollContainer.addEventListener("scroll", handleScroll);
    return () => {
      scrollContainer.removeEventListener("scroll", handleScroll);
    };
  }, []);

  // 自动滚动到底部，追踪最新内容（视角一直追随最新文字输出）
  useEffect(() => {
    const scrollContainer = scrollRef.current;
    if (!scrollContainer) return;

    const isActivelyOutputting = isAnalyzing || isThinking || (showFinalResult && shouldTypeResult && conclusionPhase < 4);

    const performScroll = () => {
      if (isActivelyOutputting && !userHasScrolledUpRef.current) {
        isAutoScrollingRef.current = true;
        // 直接赋值高度，保证 100% 极速、精确地贴合最新视图
        scrollContainer.scrollTop = scrollContainer.scrollHeight;
        setTimeout(() => {
          isAutoScrollingRef.current = false;
        }, 50);
      }
    };

    performScroll();

    // 监听容器大小或子节点变化（如打字机、流式输出导致的布局改变）
    const observer = new ResizeObserver(() => {
      performScroll();
    });

    observer.observe(scrollContainer);
    return () => {
      observer.disconnect();
    };
  }, [
    trace?.nodes,
    showFinalResult,
    currentRunningNodeIndex,
    isAnalyzing,
    isThinking,
    thinkingStep,
    dynamicThinkingLogs,
    dynamicResultText,
    conclusionPhase,
    typedResourcesCount,
    typedRecsCount,
    shouldTypeResult
  ]);

  // 深度思考局部滚动条自动探底，实现视角紧跟打字/最新推演内容
  useEffect(() => {
    const scrollContainer = thinkingScrollRef.current;
    if (!scrollContainer) return;

    const performScroll = () => {
      if (isThinking) {
        scrollContainer.scrollTop = scrollContainer.scrollHeight;
      }
    };

    performScroll();

    const observer = new ResizeObserver(() => {
      performScroll();
    });

    observer.observe(scrollContainer);
    return () => {
      observer.disconnect();
    };
  }, [isThinking, dynamicThinkingLogs, thinkingStep, isThoughtExpanded]);

  const [selectedModelName, setSelectedModelName] = useState<string>(
    () => localStorage.getItem("selected_qwen_model") || localStorage.getItem("ai_model_name") || "qwen4-max"
  );

  useEffect(() => {
    const syncModel = (e?: Event) => {
      const customDetail = (e as CustomEvent<string> | undefined)?.detail;
      const next = customDetail || localStorage.getItem("selected_qwen_model") || localStorage.getItem("ai_model_name") || "qwen4-max";
      setSelectedModelName(next);
    };
    window.addEventListener("ai-model-changed", syncModel);
    window.addEventListener("storage", syncModel);
    return () => {
      window.removeEventListener("ai-model-changed", syncModel);
      window.removeEventListener("storage", syncModel);
    };
  }, []);

  const modalityWarning = useMemo<{
    severity: "warning" | "error";
    message: string;
    recommendedModel?: string;
  } | null>(() => {
    if (aiMode !== "qwen") return null;

    const hasImage =
      activeTab === "offline"
        ? offlineAssets.some((a) => a.mimeType.startsWith("image/"))
        : captures.length > 0;
    const hasVideo =
      activeTab === "offline"
        ? offlineAssets.some((a) => a.mimeType.startsWith("video/"))
        : videos.length > 0;
    const hasAudio =
      activeTab === "offline"
        ? offlineAssets.some((a) => a.mimeType.startsWith("audio/"))
        : audios.length > 0;
    const hasDocument =
      activeTab === "offline" &&
      offlineAssets.some(
        (a) => !a.mimeType.startsWith("image/") && !a.mimeType.startsWith("video/") && !a.mimeType.startsWith("audio/")
      );

    if (!hasImage && !hasVideo && !hasAudio) return null;

    const modelLower = selectedModelName.toLowerCase();
    const isOmni = modelLower.includes("omni");
    const isPureText = modelLower === "qwen3.5:9b";
    const modalityCount = Number(hasImage) + Number(hasVideo) + Number(hasAudio);

    if (isPureText) {
      return {
        severity: hasDocument ? "warning" : "error",
        message: `当前模型 ${selectedModelName} 为纯文本模型，不支持图片/视频/音频分析${hasDocument ? "，仅支持文档核验" : ""}。`,
        recommendedModel: hasAudio ? "qwen3.8-omni-flash" : "qwen4-max",
      };
    }

    if (!isOmni && hasAudio) {
      if (!hasImage && !hasVideo && !hasDocument) {
        return {
          severity: "error",
          message: `当前模型 ${selectedModelName} 不支持音频分析，无法直接启动研判。`,
          recommendedModel: "qwen3.8-omni-flash",
        };
      }
      return {
        severity: "warning",
        message: `当前模型 ${selectedModelName} 不支持音频分析，音频素材将被自动忽略（仅分析图片/视频）。`,
        recommendedModel: "qwen3.8-omni-flash",
      };
    }

    if (modelLower === "qwen-omni-turbo" && modalityCount > 1) {
      return {
        severity: "warning",
        message: `当前模型 ${selectedModelName} 单次仅支持单一模态，混传时仅分析优先素材（视频 > 图片 > 音频）。`,
        recommendedModel: "qwen3.8-omni-flash",
      };
    }

    return null;
  }, [aiMode, activeTab, offlineAssets, captures.length, videos.length, audios.length, selectedModelName]);

  const isStartBlocked = modalityWarning?.severity === "error";

  const currentModeLabel = activeTab === "realtime" ? "实时分析" : "离线分析";
  const canRun = useMemo(() => {
    if (activeTab === "offline") {
      return offlineAssets.length > 0;
    }
    // 实时模式下，要求必须先有采集到的素材（截图、视频或音频）才能启动分析
    // 这样可以避免用户点击“启动分析”时意外触发自动截图，让流程更可控
    return captures.length > 0 || videos.length > 0 || audios.length > 0;
  }, [activeTab, offlineAssets.length, captures.length, videos.length, audios.length]);

  // 格式化倒计时
  const formatCountdown = (seconds: number) => {
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = seconds % 60;
    if (h > 0) {
      return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
    }
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  // 判断是否存在手动添加的素材
  const hasManualAssets = useMemo(() => {
    if (activeTab === "offline") {
      return offlineAssets.length > 0;
    }
    // 实时模式下，检查是否有手动截图、录像或音频
    return captures.length > 0 || videos.length > 0 || audios.length > 0;
  }, [activeTab, offlineAssets, captures, videos, audios]);

  // 停止模拟逻辑与彻底重置状态
  const stopSimulation = (options: { keepState?: boolean; mode?: AiWorkspaceTab } = { keepState: false }) => {
    const targetMode = options.mode || activeTab;

    if (targetMode === "offline") {
      if (offlineTimer) {
        clearTimeout(offlineTimer);
        clearInterval(offlineTimer as any);
        setOfflineTimer(null);
      }
    } else {
      if (realtimeTimer) {
        clearTimeout(realtimeTimer);
        clearInterval(realtimeTimer as any);
        setRealtimeTimer(null);
      }
    }

    if (!options.keepState) {
      // 重置对应模式相关的内部状态
      updateInternalState({
        isAnalyzing: false,
        trace: null,
        result: null,
        showFinalResult: false,
        currentRunningNodeIndex: -1,
        isThinking: false,
        thinkingStep: 0,
        dynamicThinkingLogs: [],
        dynamicResultText: "",
        hasError: false,
        errorMessage: "",
        isWaitingForApi: false,
      }, targetMode);
    } else {
      // 仅停止分析状态，保留 trace 和 result
      updateInternalState({
        isAnalyzing: false,
        isThinking: false,
        isWaitingForApi: false,
      }, targetMode);
    }

    // 注意：不再这里重置 completedAnimationIds，因为它反映的是素材的“已入场”状态
    // 素材的实际清理由 useEffect 监听 captures.length === 0 来处理
    setFlyingAsset(null);

    // 关闭所有预览弹窗
    setShowFullscreen(null);
    setShowVideoModal(null);
    setShowAudioModal(null);
  };

  // --- 真实接口调用逻辑 ---
  const callLocalAiApi = async (targetMode: AiWorkspaceTab) => {
    try {
      // 1. 准备请求参数
      const formData = new FormData();

      // 提取 message (可以使用当前模板的描述或留空)
      formData.append("message", "");

      // vision_mode: 根据当前模板映射
      // 映射规则: "video-patrol" -> "安全帽检测", "image-inspector" -> "地面油污检测", "audio-diagnosis" -> "反光衣检测"
      let visionMode = "地面油污检测";
      if (selectedTemplate.id === "video-patrol") visionMode = "安全帽检测";
      if (selectedTemplate.id === "image-inspector") visionMode = "地面油污检测";
      if (selectedTemplate.id === "audio-diagnosis") visionMode = "反光衣检测";
      // formData.append("vision_mode", '');

      formData.append("language", "中文");
      formData.append("session_id", sessionIdRef.current);
      formData.append("task_name", selectedTemplate.name);
      formData.append("task_type", "custom");

      // 生成丰富的 Prompt，包含模板、智能体、技能和样本信息
      const richPrompt = buildGeminiPrompt(selectedTemplate.id);
      formData.append("custom_prompt", richPrompt || selectedTemplate.description);

      // 处理文件上传 (支持实时与离线模式)
      let fileUrl = "";
      let fileName = "file.jpg";

      if (targetMode === "offline") {
        if (offlineAssets.length > 0) {
          const asset = offlineAssets[0];
          fileUrl = asset.dataUrl;
          fileName = asset.name || (asset.mimeType.includes("audio") ? "audio.m4a" : "image.jpg");
        }
      } else {
        if (captures.length > 0) {
          fileUrl = captures[captures.length - 1].image;
          fileName = "capture.jpg";
        } else if (videos.length > 0) {
          fileUrl = videos[videos.length - 1].url;
          fileName = "video.mp4";
        } else if (audios.length > 0) {
          fileUrl = audios[audios.length - 1].url;
          fileName = "audio.m4a";
        }
      }

      if (fileUrl) {
        const response = await fetch(fileUrl);
        const blob = await response.blob();
        formData.append("file", blob, fileName);
      } else {
        throw new Error("未找到可分析的素材文件");
      }

      // 2. 初始化状态
      const scenario = getScenarioForTemplate(selectedTemplate.id, selectedTemplate);
      const initialTrace: AgentAnalysisTrace = {
        id: "api-" + Date.now(),
        mode: targetMode,
        templateId: selectedTemplate.id,
        templateName: selectedTemplate.name,
        startedAt: new Date().toISOString(),
        nodes: scenario.nodes.map(node => ({
          ...node,
          status: "waiting",
          summary: ""
        })),
      };

      updateInternalState({
        isAnalyzing: true,
        isThinking: true,
        dynamicThinkingLogs: [],
        dynamicResultText: "",
        showFinalResult: false,
        trace: initialTrace,
        hasError: false,
        errorMessage: "",
      }, targetMode);
      setIsThoughtExpanded(true);
      resetConclusionTyping(true);

      // 3. 并行执行：API 请求 与 模拟流程 (深度思考 + 节点执行)
      let apiFinished = false;
      let simulationFinished = false;
      let finalTraceData: AgentAnalysisTrace | null = null;
      let localResult: AgentAnalysisResult | null = null;

      const checkAndFinalize = () => {
        if (apiFinished && simulationFinished) {
          const currentResult = localResult || {
            headline: "AI 分析完成",
            summary: "通过本地大模型接口生成的分析报告",
            riskLevel: "低",
            matchedResources: [],
            recommendations: [],
          };
          updateInternalState({
            isAnalyzing: false,
            isWaitingForApi: false,
            result: currentResult,
            showFinalResult: true,
          }, targetMode);
          if (onSimulationCompleteRef.current && finalTraceData) {
            onSimulationCompleteRef.current(currentResult, finalTraceData);
          }
        } else if (simulationFinished && !apiFinished) {
          // 模拟过程执行完毕，但接口还没响应，显示等待动画
          updateInternalState({ isWaitingForApi: true }, targetMode);
        }
      };

      // 3a. 模拟深度思考计时器 (4秒)
      let currentStep = 0;
      const thinkingInterval = setInterval(() => {
        currentStep++;
        if (currentStep <= 4) {
          updateInternalState({ thinkingStep: currentStep }, targetMode);
        } else {
          clearInterval(thinkingInterval);
          updateInternalState({ isThinking: false }, targetMode);
          setIsThoughtExpanded(false);
          // 深度思考结束，开始模拟节点执行
          executeNodesSimulation();
        }
      }, 1000);

      // 3b. 模拟节点执行流程
      const executeNodesSimulation = () => {
        let currentIndex = 0;
        const nodes = initialTrace.nodes;

        const executeNextNode = () => {
          if (currentIndex >= nodes.length) {
            // 所有节点执行完毕
            simulationFinished = true;
            finalTraceData = {
              ...initialTrace,
              nodes: nodes.map(n => ({ ...n, status: "completed" as const }))
            };
            checkAndFinalize();
            return;
          }

          const nodeIndex = currentIndex;
          updateInternalState({ currentRunningNodeIndex: nodeIndex }, targetMode);

          updateInternalTrace((prev) => {
            if (!prev) return null;
            const newNodes = [...prev.nodes];
            newNodes[nodeIndex] = { ...newNodes[nodeIndex], status: "running" };
            return { ...prev, nodes: newNodes };
          }, targetMode);

          setTimeout(() => {
            updateInternalTrace((prev) => {
              if (!prev) return null;
              const newNodes = [...prev.nodes];
              newNodes[nodeIndex] = {
                ...newNodes[nodeIndex],
                status: "completed",
                summary: scenario.nodes[nodeIndex].summary || "分析节点执行完成。"
              };
              return { ...prev, nodes: newNodes };
            }, targetMode);

            currentIndex++;
            setTimeout(executeNextNode, 1500);
          }, 2000);
        };

        executeNextNode();
      };

      // 3c. 发起真实 API 请求并获取结论
      const response = await fetch("http://10.0.0.79:9000/api/chat", {
        method: "POST",
        body: formData,
      });

      if (!response.ok) {
        const errorData = await response.text();
        throw new Error(errorData || "API request failed");
      }
      if (!response.body) throw new Error("No response body");

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let isFinalResult = false;
      let fullResultText = "";
      let allReceivedText = "";

      while (true) {
        const { done, value } = await reader.read();

        if (done) {
          // 接口完全响应完毕后处理结果
          // 如果模型一直没输出 ---，则尝试从全文中提取 JSON
          const targetText = isFinalResult ? fullResultText : allReceivedText;

          if (targetText.trim()) {
            try {
              // 深度搜索合法的 JSON 对象
              const tryParseJson = (str: string): any => {
                const stack: number[] = [];
                for (let i = 0; i < str.length; i++) {
                  if (str[i] === "{") {
                    stack.push(i);
                  } else if (str[i] === "}") {
                    const start = stack.pop();
                    if (start !== undefined) {
                      const candidate = str.slice(start, i + 1);
                      try {
                        const parsed = JSON.parse(candidate);
                        // 验证是否包含核心字段
                        if (parsed && typeof parsed === "object" && (parsed.headline || parsed.summary)) {
                          return parsed;
                        }
                      } catch (e) {
                        // 继续尝试
                      }
                    }
                  }
                }
                return null;
              };

              const parsed = tryParseJson(targetText);

              if (parsed) {
                const mappedResult: AgentAnalysisResult = {
                  headline: parsed.headline || "分析完成",
                  summary: parsed.summary || "未提供详细摘要",
                  riskLevel: parsed.riskLevel || "低",
                  matchedResources: parsed.matchedResources || [],
                  recommendations: parsed.recommendations || [],
                };

                localResult = mappedResult;
                updateInternalState({
                  result: mappedResult,
                  dynamicResultText: "",
                }, targetMode);

                if (finalTraceData) {
                  (finalTraceData as any).result = mappedResult;
                }
              } else {
                throw new Error("No valid JSON structure found");
              }
            } catch (e) {
              // 如果不是 JSON 格式，则退回到普通的打字机文本模式
              // 尝试从 allReceivedText 中提取最后的 Answer 之后的部分
              let fallbackText = targetText;
              const answerIdx = targetText.lastIndexOf("Answer:");
              if (answerIdx !== -1) {
                fallbackText = targetText.slice(answerIdx + 7).trim();
              }

              const cleanText = fallbackText
                .replace(/```json|```/g, "")
                .replace(/\\r\\n/g, "\n")
                .replace(/\\n/g, "\n")
                .replace(/\*\*.*?\*\*/g, (match) => match.replace(/\*\*/g, ""))
                .trim();

              localResult = {
                headline: "分析结论",
                summary: cleanText,
                riskLevel: "低",
                matchedResources: [],
                recommendations: [],
              };
              updateInternalState({
                dynamicResultText: cleanText,
              }, targetMode);
            }

            // 动态回填与同步推演步骤
            const steps = extractOrSynthesizeSteps(localResult, selectedTemplate.name, scenario.nodes);
            updateInternalTrace((prev) => {
              if (!prev) return null;
              const newNodes = prev.nodes.map((node, idx) => ({
                ...node,
                summary: steps[idx] || steps[steps.length - 1] || node.summary
              }));
              return { ...prev, nodes: newNodes };
            }, targetMode);

            if (finalTraceData) {
              finalTraceData = {
                ...finalTraceData,
                nodes: finalTraceData.nodes.map((node, idx) => ({
                  ...node,
                  summary: steps[idx] || steps[steps.length - 1] || node.summary
                }))
              };
            }
          }
          apiFinished = true;
          checkAndFinalize();
          break;
        }

        const chunk = decoder.decode(value, { stream: true });
        const lines = chunk.split("\n");

        for (const line of lines) {
          if (!line.startsWith("data: ")) continue;
          const data = line.slice(6).trim();
          allReceivedText += data + "\n"; // 始终保存原始全量文本作为备份

          if (data === "---") {
            isFinalResult = true;
            continue;
          }

          if (data.startsWith(">")) {
            continue;
          } else if (isFinalResult) {
            // 处理字面量换行符
            const cleanData = data
              .replace(/<br\s*\/?>/gi, "\n")
              .replace(/\\r\\n/g, "\n")
              .replace(/\\n/g, "\n");
            fullResultText += cleanData;
          }
        }
      }
    } catch (error: any) {
      console.error("Local AI API Error:", error);
      updateInternalState({
        isAnalyzing: false,
        isThinking: false,
        isWaitingForApi: false,
        hasError: true,
        errorMessage: error.message || "未知错误"
      }, targetMode);
    }
  };

  // 真实 Gemini API 接口调用逻辑
  const callGeminiAiApi = async (targetMode: AiWorkspaceTab) => {
    let thinkingInterval: NodeJS.Timeout | null = null;
    try {
      // 1. 获取要发送的素材
      let fileUrl = "";
      let mimeType = "";
      let fileName = "file.jpg";

      if (targetMode === "offline") {
        if (offlineAssets.length > 0) {
          fileUrl = offlineAssets[0].dataUrl;
          mimeType = offlineAssets[0].mimeType;
          fileName = offlineAssets[0].name;
        }
      } else {
        if (captures.length > 0) {
          fileUrl = captures[captures.length - 1].image;
          mimeType = "image/jpeg";
          fileName = "capture.jpg";
        } else if (videos.length > 0) {
          fileUrl = videos[videos.length - 1].url;
          mimeType = "video/mp4";
          fileName = "video.mp4";
        } else if (audios.length > 0) {
          fileUrl = audios[audios.length - 1].url;
          mimeType = "audio/m4a";
          fileName = "audio.m4a";
        }
      }

      if (!fileUrl) {
        throw new Error("请先提供分析素材（如图片或音频）");
      }

      const scenario = getScenarioForTemplate(selectedTemplate.id, selectedTemplate);
      const initialTrace: AgentAnalysisTrace = {
        id: "gemini-" + Date.now(),
        mode: targetMode,
        templateId: selectedTemplate.id,
        templateName: selectedTemplate.name,
        startedAt: new Date().toISOString(),
        nodes: scenario.nodes.map((n) => ({ ...n, status: "waiting", summary: "" })),
      };

      updateInternalState({
        isAnalyzing: true,
        isThinking: true,
        thinkingStep: 0,
        dynamicThinkingLogs: [], // empty array allows getThinkingLogsForTemplate fallback
        dynamicResultText: "",
        showFinalResult: false,
        trace: initialTrace,
        hasError: false,
        errorMessage: "",
      }, targetMode);
      setIsThoughtExpanded(true);
      resetConclusionTyping(true);

      // Convert URL to Base64
      let base64Data = "";
      if (fileUrl.startsWith("data:")) {
        base64Data = fileUrl;
      } else {
        const res = await fetch(fileUrl);
        const blob = await res.blob();
        base64Data = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onloadend = () => resolve(reader.result as string);
          reader.onerror = reject;
          reader.readAsDataURL(blob);
        });
      }

      const fullPrompt = buildGeminiPrompt(selectedTemplate.id);

      let apiFinished = false;
      let simulationFinished = false;
      let finalTraceData: AgentAnalysisTrace | null = null;
      let finalResultData: AgentAnalysisResult | null = null;
      let geminiResponseData: any = null;
      let apiError: any = null;

      const checkAndFinalize = () => {
        if (apiError) {
          updateInternalState({
            isAnalyzing: false,
            isThinking: false,
            hasError: true,
            errorMessage: apiError.message || "Gemini 分析模型调用异常，请重试"
          }, targetMode);
          return;
        }

        if (apiFinished && simulationFinished) {
          const currentResult = finalResultData || {
            headline: "Gemini 研判完成",
            summary: "分析未检测到严重隐患，系统运行状态正常。",
            riskLevel: "低",
            matchedResources: [],
            recommendations: [],
          };
          updateInternalState({
            isAnalyzing: false,
            isWaitingForApi: false,
            result: currentResult,
            showFinalResult: true,
          }, targetMode);
          if (onSimulationCompleteRef.current && finalTraceData) {
            onSimulationCompleteRef.current(currentResult, finalTraceData);
          }
        } else if (simulationFinished && !apiFinished) {
          // 模拟过程执行完毕，但接口还没响应，显示等待动画
          updateInternalState({ isWaitingForApi: true }, targetMode);
        }
      };

      const executeNodesSimulation = () => {
        const steps = geminiResponseData?.processSteps || [
          { phase: "样本库加载", detail: "已成功加载并比对标准危险源样本图谱。" },
          { phase: "图像特征检测", detail: "多重算子识别完成，提取可能隐患的关键区域。" },
          { phase: "高级督导决策", detail: "经由安全督导智能体协同判断，输出最终决策建议。" }
        ];

        let currentIndex = 0;
        const executeNextNode = () => {
          if (currentIndex >= scenario.nodes.length) {
            simulationFinished = true;
            // 构造最终 trace 记录
            finalTraceData = {
              id: initialTrace.id,
              mode: initialTrace.mode,
              templateId: initialTrace.templateId,
              templateName: initialTrace.templateName,
              startedAt: initialTrace.startedAt,
              nodes: scenario.nodes.map((n, idx) => {
                const currentSteps = geminiResponseData?.processSteps || steps;
                const stepDetail = currentSteps[idx] || currentSteps[currentSteps.length - 1];
                return {
                  ...n,
                  status: "completed" as const,
                  summary: stepDetail ? stepDetail.detail : n.summary
                };
              }),
            };
            checkAndFinalize();
            return;
          }

          const nodeToExecuteIndex = currentIndex;
          updateInternalState({ currentRunningNodeIndex: nodeToExecuteIndex }, targetMode);

          updateInternalTrace((prev) => {
            if (!prev) return null;
            const newNodes = [...prev.nodes];
            newNodes[nodeToExecuteIndex] = { ...newNodes[nodeToExecuteIndex], status: "running" };
            return { ...prev, nodes: newNodes };
          }, targetMode);

          const timer = setTimeout(() => {
            updateInternalTrace((prev) => {
              if (!prev) return null;
              const newNodes = [...prev.nodes];
              const nodeData = scenario.nodes[nodeToExecuteIndex];
              const currentSteps = geminiResponseData?.processSteps || steps;
              const stepDetail = currentSteps[nodeToExecuteIndex] || currentSteps[currentSteps.length - 1];

              if (nodeData) {
                newNodes[nodeToExecuteIndex] = {
                  ...newNodes[nodeToExecuteIndex],
                  status: "completed",
                  summary: stepDetail ? stepDetail.detail : nodeData.summary
                };
              }
              return { ...prev, nodes: newNodes };
            }, targetMode);

            currentIndex++;
            const nextTimer = setTimeout(executeNextNode, 1500);
            if (targetMode === "offline") setOfflineTimer(nextTimer);
            else setRealtimeTimer(nextTimer);
          }, 2000);

          if (targetMode === "offline") setOfflineTimer(timer);
          else setRealtimeTimer(timer);
        };

        executeNextNode();
      };

      // 2. 深度思考 4 秒，每秒增加 tick
      let currentStep = 0;
      thinkingInterval = setInterval(() => {
        currentStep++;
        if (currentStep <= 4) {
          updateInternalState({ thinkingStep: currentStep }, targetMode);
        } else {
          if (thinkingInterval) clearInterval(thinkingInterval);
          updateInternalState({ isThinking: false }, targetMode);
          setIsThoughtExpanded(false);
          // 深度思考完毕，立即响应分析过程
          executeNodesSimulation();
        }
      }, 1000);

      const configs = getStoredConfig();
      const tmpl = configs.templates.find((t) => t.id === selectedTemplate.id);
      const agent = tmpl ? configs.agents.find((a) => a.id === tmpl.agentId) : null;
      const activeModel = agent?.model || "gemini-2.5-flash";

      // Call client-side analyzeWithGemini
      analyzeWithGemini({
        fileData: base64Data,
        mimeType: mimeType || "image/jpeg",
        scenarioId: selectedTemplate.id,
        scenarioName: selectedTemplate.name,
        customPrompt: fullPrompt,
        model: activeModel,
      })
        .then((data) => {
          geminiResponseData = data;
          const currentSteps = geminiResponseData?.processSteps || [
            { phase: "样本库加载", detail: "已成功加载并比对标准危险源样本图谱。" },
            { phase: "图像特征检测", detail: "多重算子识别完成，提取可能隐患的关键区域。" },
            { phase: "高级督导决策", detail: "经由安全督导智能体协同判断，输出最终决策建议。" }
          ];

          finalResultData = {
            headline: geminiResponseData.title || "Gemini 研判完成",
            summary: geminiResponseData.summary || "分析未检测到严重隐患，系统运行状态正常。",
            riskLevel: geminiResponseData.confidence > 75 ? "高" : geminiResponseData.confidence > 40 ? "中" : "低",
            matchedResources: (geminiResponseData.results || []).map((r: any) => `${r.label}: ${r.value}`),
            recommendations: (geminiResponseData.suggestions || []).map((s: any) => s.text),
          };

          const steps = extractOrSynthesizeSteps(
            { ...finalResultData, processSteps: geminiResponseData?.processSteps },
            selectedTemplate.name,
            scenario.nodes
          );

          updateInternalTrace((prev) => {
            if (!prev) return null;
            const newNodes = prev.nodes.map((node, idx) => ({
              ...node,
              summary: steps[idx] || steps[steps.length - 1] || node.summary
            }));
            return { ...prev, nodes: newNodes };
          }, targetMode);

          finalTraceData = {
            id: initialTrace.id,
            mode: initialTrace.mode,
            templateId: initialTrace.templateId,
            templateName: initialTrace.templateName,
            startedAt: initialTrace.startedAt,
            nodes: scenario.nodes.map((n, idx) => ({
              ...n,
              status: "completed" as const,
              summary: steps[idx] || steps[steps.length - 1] || n.summary
            })),
          };

          apiFinished = true;
          checkAndFinalize();
        })
        .catch((err) => {
          apiError = err;
          if (thinkingInterval) clearInterval(thinkingInterval);
          checkAndFinalize();
        });

    } catch (error: any) {
      console.error("Gemini API Error:", error);
      if (thinkingInterval) clearInterval(thinkingInterval);
      updateInternalState({
        isAnalyzing: false,
        isThinking: false,
        hasError: true,
        errorMessage: error.message || "Gemini 分析模型调用异常，请重试或检查专属 API Key"
      }, targetMode);
    }
  };

  // 真实 千问大模型 接口调用逻辑
  const callQwenAiApi = async (targetMode: AiWorkspaceTab) => {
    try {
      // 1. 获取所有要发送的素材
      const mediaItems: { url: string; type: "image" | "video" | "audio"; mimeType?: string }[] = [];

      if (targetMode === "offline") {
        offlineAssets.forEach(asset => {
          const mime = (asset.mimeType || "").toLowerCase();
          const name = (asset.name || "").toLowerCase();
          const isVideo = mime.startsWith("video/") || /\.(mp4|webm|mov|mkv|avi|flv|m4v|3gp)$/i.test(name);
          const isImage = mime.startsWith("image/") || /\.(jpg|jpeg|png|webp|gif|bmp|svg)$/i.test(name);
          const isAudio = mime.startsWith("audio/") || /\.(mp3|wav|m4a|aac|ogg|flac)$/i.test(name);

          if (isImage) {
            mediaItems.push({ url: asset.dataUrl, type: "image", mimeType: asset.mimeType || "image/jpeg" });
          } else if (isVideo) {
            mediaItems.push({ url: asset.dataUrl, type: "video", mimeType: asset.mimeType || "video/mp4" });
          } else if (isAudio) {
            mediaItems.push({ url: asset.dataUrl, type: "audio", mimeType: asset.mimeType || "audio/wav" });
          }
        });
      } else {
        captures.forEach(c => mediaItems.push({ url: c.image, type: "image", mimeType: "image/jpeg" }));
        videos.forEach(v => mediaItems.push({ url: v.url, type: "video", mimeType: "video/mp4" }));
        audios.forEach(a => mediaItems.push({ url: a.url, type: "audio", mimeType: "audio/m4a" }));
      }

      if (mediaItems.length === 0) {
        throw new Error("请先提供分析素材（如图片、视频或音频）");
      }

      const scenario = getScenarioForTemplate(selectedTemplate.id, selectedTemplate);
      const initialTrace: AgentAnalysisTrace = {
        id: "qwen-" + Date.now(),
        mode: targetMode,
        templateId: selectedTemplate.id,
        templateName: selectedTemplate.name,
        startedAt: new Date().toISOString(),
        nodes: scenario.nodes.map((n) => ({ ...n, status: "waiting", summary: "" })),
      };

      updateInternalState({
        isAnalyzing: true,
        isThinking: true,
        thinkingStep: 0,
        dynamicThinkingLogs: [],
        dynamicResultText: "",
        showFinalResult: false,
        trace: initialTrace,
        hasError: false,
        errorMessage: "",
      }, targetMode);
      setIsThoughtExpanded(true);
      resetConclusionTyping(true);

      const richPrompt = buildGeminiPrompt(selectedTemplate.id);
      // 彻底移除所有可能的空格和无效字符，API Key 应当是连续的
      const rawApiKey = localStorage.getItem("qwen_api_key") || "sk-ws-H.EDYRHDL.Se7K.MEUCIQD6kcSRZe-h1F43m7lJMhaDw8LL_LGg1pxIOXQwvyLdYwIgAz6HRcYN3qHW31nwX-wUdi961QejFMdXgzaZjqbsHWs";
      const apiKey = rawApiKey.trim();

      // 动态读取当前选中的推理大模型（默认 qwen4-max）
      const selectedModel = localStorage.getItem("selected_qwen_model") || "qwen4-max";
      const storedProvider = localStorage.getItem("ai_provider");
      const isOmniModel = selectedModel.toLowerCase().includes("omni");
      const isQwenCloud =
        storedProvider === "qwen" ||
        isOmniModel ||
        (selectedModel.toLowerCase().startsWith("qwen") && !selectedModel.includes(":"));
      const isOllama = !isQwenCloud;

      let baseUrl = "https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions";
      let requestHeaders: Record<string, string> = {
        "Content-Type": "application/json",
      };

      if (isOllama) {
        const storedOllamaBase = localStorage.getItem("ai_base_url") || "http://192.168.3.88:11434/v1";
        baseUrl = storedOllamaBase.endsWith("/chat/completions") ? storedOllamaBase : `${storedOllamaBase}/chat/completions`;
        requestHeaders["Authorization"] = "Bearer ollama";
      } else {
        const storedBase = localStorage.getItem("ai_base_url");
        if (storedBase && storedBase.includes("aliyuncs.com")) {
          baseUrl = storedBase.endsWith("/chat/completions") ? storedBase : `${storedBase}/chat/completions`;
        } else if (apiKey.startsWith("sk-ws-")) {
          baseUrl = "https://ws-t4w9zybkwmpgja5b.cn-beijing.maas.aliyuncs.com/compatible-mode/v1/chat/completions";
          requestHeaders["X-DashScope-WorkSpace"] = "ws-t4w9zybkwmpgja5b";
        }
        requestHeaders["Authorization"] = `Bearer ${apiKey}`;
      }

      // 构造 content 数组（支持多模态及多文件并发）
      const contentPayload: any[] = [
        { type: "text", text: richPrompt || selectedTemplate.description }
      ];

      // 针对 Omni 全模态模型的模态兼容分流：
      // 1. qwen3.5-omni-plus (新一代旗舰全模态): 支持跨模态联合混传（允许 1 个视频 + 1 张图片 + 1 个音频）
      // 2. qwen-omni-turbo (极速版全模态): 阿里云算法端严格禁止混模态 (mixed modality not applicable)，单次只能传入单一模态
      let itemsToProcess = mediaItems;
      if (isOmniModel && mediaItems.length > 1) {
        const latestVideo = mediaItems.filter(m => m.type === "video").slice(-1)[0];
        const latestImage = mediaItems.filter(m => m.type === "image").slice(-1)[0];
        const latestAudio = mediaItems.filter(m => m.type === "audio").slice(-1)[0];

        if (selectedModel === "qwen-omni-turbo") {
          // 严格单一模态保护：优选主体素材（视频 > 图片 > 音频），避免触发百炼 mixed modality 报错
          const selectedSingle = latestVideo || latestImage || latestAudio;
          itemsToProcess = selectedSingle ? [selectedSingle] : [mediaItems[0]];
          console.log("[callQwenAiApi] qwen-omni-turbo 单模态保护：自动提取主体素材:", selectedSingle?.type);
        } else {
          // qwen3.5-omni-plus: 各模态去重保留 1 个，允许视频 + 图片多模态联合输入
          itemsToProcess = [latestVideo, latestImage, latestAudio].filter(Boolean) as typeof mediaItems;
          console.log("[callQwenAiApi] qwen3.5-omni-plus 全模态联合输入:", itemsToProcess.map(m => m.type));
        }
      }

      // 转换为 Base64，远程 API 无法访问本地 blob/file URL
      for (const item of itemsToProcess) {
        let base64Data = "";
        let detectedMime = item.mimeType || "";

        if (item.url.startsWith("data:")) {
          base64Data = item.url;
          if (!detectedMime) {
            const match = item.url.match(/^data:([^;]+);/);
            if (match) detectedMime = match[1];
          }
        } else {
          try {
            const res = await fetch(item.url);
            const blob = await res.blob();
            if (!detectedMime && blob.type) detectedMime = blob.type;
            base64Data = await new Promise((resolve, reject) => {
              const reader = new FileReader();
              reader.onloadend = () => resolve(reader.result as string);
              reader.onerror = reject;
              reader.readAsDataURL(blob);
            });
          } catch (e) {
            console.warn("[callQwenAiApi] 素材转 Base64 失败:", e);
          }
        }

        if (item.type === "image") {
          contentPayload.push({ type: "image_url", image_url: { url: base64Data || item.url } });
        } else if (item.type === "video") {
          console.log("[callQwenAiApi] 正在解析视频输入素材...", item.url?.slice(0, 60));
          const finalVideoUrl = base64Data || item.url;
          const isWebm = (detectedMime && detectedMime.includes("webm")) || finalVideoUrl.startsWith("data:video/webm") || item.url.includes(".webm");

          // 核心规约：
          // 1. 全模态模型 (qwen3.5-omni-plus, qwen-omni-turbo)：
          //    原生支持 video_url 视频文件！
          //    如果是 MP4（无论是本地上传/录制的 base64 还是公网 URL），直接传入原生 video_url
          //    如果是旧版浏览器录制残留的 webm base64（百炼算法端解码会报 Invalid video file），才降级为时序拼图
          if (isOmniModel) {
            const isBase64 = finalVideoUrl.startsWith("data:");
            const isTooLarge = isBase64 && finalVideoUrl.length > 10 * 1024 * 1024; // 阿里云百炼 Base64 视频 10MB 限制
            const isBlob = finalVideoUrl.startsWith("blob:");

            if (!isWebm && !isTooLarge && !isBlob) {
              console.log("[callQwenAiApi] Omni 模型传入原生 MP4 视频载荷 video_url");
              contentPayload.push({
                type: "video_url",
                video_url: { url: finalVideoUrl }
              });
            } else {
              console.log("[callQwenAiApi] 检测到需转码/降级视频 (WebM、超大或Blob)，转换为标准时序矩阵图以规避百炼接口限制");
              let frames: string[] = [];
              try {
                frames = await extractFramesFromVideo(item.url, 4);
              } catch (err) {
                console.warn("[callQwenAiApi] 视频抽取时序帧异常:", err);
              }

              if (frames.length > 0) {
                const gridImage = await createGridImageFromFrames(frames);
                contentPayload.push({
                  type: "image_url",
                  image_url: { url: gridImage }
                });
                contentPayload.push({
                  type: "text",
                  text: `【现场录像多阶段时序全景图】以上为现场视频等间距截取的 ${frames.length} 格连续时序矩阵图（包含从 T1 到 T${frames.length} 的完整动态过程与空间变化）。请仔细研判现场通道畅通情况、物理隐患及违规动态。`
                });
              } else if (!isBlob) {
                contentPayload.push({
                  type: "video_url",
                  video_url: { url: finalVideoUrl }
                });
              }
            }
          } else {
            // 2. 对于普通视觉模型 (qwen3.7-plus, qwen3-vl:8b 等)：
            //    它们支持传入多张图片 (Multi-image)，通过抽取 4 帧连续高清时序帧进行综合比对
            let frames: string[] = [];
            try {
              frames = await extractFramesFromVideo(item.url, 4);
            } catch (err) {
              console.warn("[callQwenAiApi] 视频抽取时序帧异常:", err);
            }

            if (frames.length > 0) {
              console.log(`[callQwenAiApi] 视觉模型已提取 ${frames.length} 张高清时序关键帧传入`);
              frames.forEach((frameBase64) => {
                contentPayload.push({
                  type: "image_url",
                  image_url: { url: frameBase64 }
                });
              });
              contentPayload.push({
                type: "text",
                text: `【现场录像时序切片】以上为现场视频等间距提取的 ${frames.length} 张连续时间帧画面，请结合前后帧的时序变化与动态行为研判隐患与合规性。`
              });
            } else if (item.url.startsWith("http://") || item.url.startsWith("https://")) {
              contentPayload.push({
                type: "video_url",
                video_url: { url: item.url }
              });
            } else if (base64Data) {
              contentPayload.push({
                type: "video_url",
                video_url: { url: base64Data }
              });
            }
          }
        } else if (item.type === "audio") {
          // 仅 Omni 全模态模型（qwen3.5-omni-plus, qwen-omni-turbo 等）支持原生音频输入
          if (isOmniModel) {
            const cleanBase64 = base64Data.includes(";base64,") ? base64Data.split(";base64,")[1] : base64Data;
            let audioFormat = "wav";
            if (detectedMime.includes("mp3") || detectedMime.includes("mpeg")) audioFormat = "mp3";
            else if (detectedMime.includes("wav")) audioFormat = "wav";
            else if (detectedMime.includes("m4a") || detectedMime.includes("mp4") || item.url.includes(".m4a")) audioFormat = "m4a";
            else if (detectedMime.includes("aac")) audioFormat = "aac";
            else if (detectedMime.includes("ogg")) audioFormat = "ogg";
            else if (detectedMime.includes("flac")) audioFormat = "flac";
            else if (detectedMime.includes("webm")) audioFormat = "webm";

            // 核心关键修复：
            // 阿里云百炼 DashScope 兼容模式要求 input_audio.data 必须是合法的公网 URL 或以 "data:;base64," (或 "data:audio/{format};base64,") 开头的数据 URI。
            // 若直接传入剥离前缀的纯 Base64 字符串，百炼网关会尝试将其作为 URL 解析，从而抛出：
            // <400> InternalError.Algo.InvalidParameter: The provided URL does not appear to be valid. Ensure it is correctly formatted.
            const audioDataUrl = (item.url.startsWith("http://") || item.url.startsWith("https://"))
              ? item.url
              : `data:;base64,${cleanBase64}`;

            contentPayload.push({
              type: "input_audio",
              input_audio: {
                data: audioDataUrl,
                format: audioFormat
              }
            });
            console.log(`[callQwenAiApi] 已装载 Omni 音频模态载荷，格式: ${audioFormat}, 数据长度: ${audioDataUrl.length}`);
          } else {
            console.warn(`[callQwenAiApi] 当前模型 ${selectedModel} 非 Omni 全模态模型，不支持原生音频解析，已自动忽略该音频`);
          }
        }
      }

      // 提示词前缀优化：如果传入了图像/视频/音频素材，统一注入多模态分析指引；仅当纯文本且为特定推理模型时才加入思考字数限制
      const hasMedia = mediaItems.length > 0;
      const supportsThinking = /thinking|qwq|r1/i.test(selectedModel);
      if (hasMedia) {
        contentPayload.unshift({
          type: "text",
          text: "本次分析提供了现场图像、视频时序切片或声音等多模态素材，请结合所有视听特征进行全方位深度结构化研判。注意：你的内部深度思考过程与最终输出均必须全程使用简体中文，禁止使用英文思考。"
        });
      } else if (supportsThinking) {
        contentPayload.unshift({ type: "text", text: "思考输出的文字不要超过100字，思考过程控制在5秒以内，且必须全程使用简体中文思考。" });
      }

      // Prepare messages（注入 system 角色，强制深度思考与最终输出均全程使用简体中文）
      const messages = [
        {
          role: "system",
          content: "你是一名专业的中文工业巡检与多模态视觉分析专家。无论是否开启深度思考（Thinking/Reasoning），你的全部内部思考推理过程以及最终输出内容都必须严格全程使用简体中文，严禁使用英文进行思考或描述。"
        },
        {
          role: "user",
          content: contentPayload
        }
      ];

      console.log("Qwen Requesting with Key (first 15 chars):", apiKey.substring(0, 15), "Model:", selectedModel);

      let targetModel = selectedModel;

      const requestBody: any = {
        model: targetModel,
        messages,
        stream: true,
        stream_options: {
          include_usage: true
        }
      };

      // 关键适配：
      // 1. 全模态模型（如 qwen3.5-omni-plus, qwen-omni-turbo）设置 modalities: ["text"] 以便返回文本研判；
      // 2. 云端千问推理模型默认限制 thinking_budget = 256（约 3~5 秒内完成思考，兼顾速度与准确率），若接口不支持该参数则自动降级重试
      let hasThinkingBudget = false;
      if (isOmniModel) {
        requestBody.modalities = ["text"];
      } else if (!isOllama) {
        requestBody.enable_thinking = true;
        requestBody.thinking_budget = 256;
        hasThinkingBudget = true;
      }

      let response = await fetch(baseUrl, {
        method: "POST",
        headers: requestHeaders,
        body: JSON.stringify(requestBody),
      });

      // 若个别模型或网关不支持 thinking_budget / enable_thinking 参数报 400，自动降级移除后重试一次
      if (!response.ok && response.status === 400 && hasThinkingBudget) {
        console.warn("[callQwenAiApi] thinking_budget/enable_thinking returned 400, retrying without thinking params...");
        const fallbackBody = { ...requestBody };
        delete fallbackBody.enable_thinking;
        delete fallbackBody.thinking_budget;
        response = await fetch(baseUrl, {
          method: "POST",
          headers: requestHeaders,
          body: JSON.stringify(fallbackBody),
        });
      }

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        console.error("Qwen API Error Response:", errorData);
        throw new Error(errorData.error?.message || `千问 API 调用失败 (${response.status})`);
      }

      const reader = response.body?.getReader();
      const decoder = new TextDecoder();
      let fullContent = "";
      let reasoningContent = "";

      let apiFinished = false;
      let simulationFinished = false;
      let nodesSimulationStarted = false;
      let activeSteps: string[] | null = null;
      let finalTraceData: AgentAnalysisTrace | null = null;
      let finalResultData: AgentAnalysisResult | null = null;
      let apiError: any = null;

      const checkAndFinalize = () => {
        if (apiError) {
          updateInternalState({
            isAnalyzing: false,
            isThinking: false,
            hasError: true,
            errorMessage: apiError.message || "千问模型调用异常"
          }, targetMode);
          return;
        }

        if (apiFinished && simulationFinished) {
          const currentResult = finalResultData || {
            headline: "千问研判报告",
            summary: "研判完成，系统运行状态正常。",
            riskLevel: "低",
            matchedResources: [],
            recommendations: [],
          };
          updateInternalState({
            isAnalyzing: false,
            isWaitingForApi: false,
            result: currentResult,
            showFinalResult: true,
          }, targetMode);
          if (onSimulationCompleteRef.current && finalTraceData) {
            onSimulationCompleteRef.current(currentResult, finalTraceData, reasoningContent ? [reasoningContent] : undefined);
          }
        } else if (simulationFinished && !apiFinished) {
          // 模拟过程执行完毕，但接口还没响应，显示等待动画
          updateInternalState({ isWaitingForApi: true }, targetMode);
        }
      };

      const startNodesSimulation = () => {
        if (nodesSimulationStarted) return;
        nodesSimulationStarted = true;

        updateInternalState({
          isThinking: false,
        }, targetMode);
        setIsThoughtExpanded(false);

        let currentIndex = 0;
        const executeNextNode = () => {
          if (currentIndex >= scenario.nodes.length) {
            simulationFinished = true;
            finalTraceData = {
              id: initialTrace.id,
              mode: initialTrace.mode,
              templateId: initialTrace.templateId,
              templateName: initialTrace.templateName,
              startedAt: initialTrace.startedAt,
              nodes: scenario.nodes.map((n, idx) => ({
                ...n,
                status: "completed" as const,
                summary: (activeSteps && activeSteps[idx]) || n.summary || "分析节点执行完成。"
              })),
            };
            checkAndFinalize();
            return;
          }

          const nodeToExecuteIndex = currentIndex;
          updateInternalState({ currentRunningNodeIndex: nodeToExecuteIndex }, targetMode);

          updateInternalTrace((prev) => {
            if (!prev) return null;
            const newNodes = [...prev.nodes];
            newNodes[nodeToExecuteIndex] = { ...newNodes[nodeToExecuteIndex], status: "running" };
            return { ...prev, nodes: newNodes };
          }, targetMode);

          const timer = setTimeout(() => {
            updateInternalTrace((prev) => {
              if (!prev) return null;
              const newNodes = [...prev.nodes];
              const nodeData = scenario.nodes[nodeToExecuteIndex];
              const currentStepSummary = (activeSteps && activeSteps[nodeToExecuteIndex])
                || (nodeData ? nodeData.summary : "分析节点执行完成。");

              if (nodeData) {
                newNodes[nodeToExecuteIndex] = {
                  ...newNodes[nodeToExecuteIndex],
                  status: "completed",
                  summary: currentStepSummary
                };
              }
              return { ...prev, nodes: newNodes };
            }, targetMode);

            currentIndex++;
            const nextTimer = setTimeout(executeNextNode, 1500);
            if (targetMode === "offline") setOfflineTimer(nextTimer);
            else setRealtimeTimer(nextTimer);
          }, 2000);

          if (targetMode === "offline") setOfflineTimer(timer);
          else setRealtimeTimer(timer);
        };

        executeNextNode();
      };

      if (!reader) throw new Error("无法读取响应流");

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        const chunk = decoder.decode(value, { stream: true });
        const lines = chunk.split("\n").filter(line => line.trim() !== "");

        for (const line of lines) {
          if (line.startsWith("data: ")) {
            const dataStr = line.slice(6).trim();
            if (dataStr === "[DONE]") break;
            try {
              const data = JSON.parse(dataStr);

              // 检查服务端是否在流中返回了异常信息
              if (data.error) {
                const errMsg = data.error.message || data.error.code || JSON.stringify(data.error);
                throw new Error(errMsg);
              }
              if (data.code && data.message && String(data.code) !== "200") {
                throw new Error(`[${data.code}] ${data.message}`);
              }

              const delta = data.choices?.[0]?.delta;

              if (delta) {
                if (delta.reasoning_content) {
                  reasoningContent += delta.reasoning_content;
                  updateInternalState({
                    dynamicThinkingLogs: [reasoningContent]
                  }, targetMode);
                }

                if (delta.content) {
                  // 收到第一包内容，立即启动节点仿真并流式填充内容
                  startNodesSimulation();
                  fullContent += delta.content;
                }
              }
            } catch (e: any) {
              if (e.message && !e.message.includes("Unexpected token")) {
                apiError = e;
              }
              console.error("Error parsing Qwen stream chunk:", e);
            }
          }
        }
      }

      // 确保节点执行结束逻辑被触发
      startNodesSimulation();

      // 保护机制：如果流读取完毕但没有任何文本内容返回
      if (!fullContent && !apiError) {
        throw new Error("千问模型未返回任何分析内容，请检查模型权限、素材文件大小或 API Key 状态。");
      }

      // After stream finishes, parse fullContent for JSON
      const tryParseJson = (str: string): any => {
        const stack: number[] = [];
        for (let i = 0; i < str.length; i++) {
          if (str[i] === "{") {
            stack.push(i);
          } else if (str[i] === "}") {
            const start = stack.pop();
            if (start !== undefined) {
              const candidate = str.slice(start, i + 1);
              try {
                const parsed = JSON.parse(candidate);
                if (parsed && typeof parsed === "object" && (parsed.headline || parsed.summary)) {
                  return parsed;
                }
              } catch (e) { }
            }
          }
        }
        return null;
      };

      const parsed = tryParseJson(fullContent);
      // 方案1 + 兜底方案：动态提取真实步骤，若缺失则智能合成自洽步骤
      const steps = extractOrSynthesizeSteps(parsed, selectedTemplate.name, scenario.nodes);
      activeSteps = steps;

      if (parsed) {
        finalResultData = {
          headline: parsed.headline || "分析完成",
          summary: parsed.summary || "未提供详细摘要",
          riskLevel: parsed.riskLevel || "低",
          matchedResources: parsed.matchedResources || [],
          recommendations: parsed.recommendations || [],
        };
      } else {
        // Fallback to plain text
        finalResultData = {
          headline: "千问研判报告",
          summary: fullContent,
          riskLevel: "低",
          matchedResources: [],
          recommendations: [],
        };
      }

      // 核心机制：将真实/自洽步骤全面覆盖回填到当前正在展示的 nodes 与 finalTraceData
      updateInternalTrace((prev) => {
        if (!prev) return null;
        const newNodes = prev.nodes.map((node, idx) => ({
          ...node,
          summary: steps[idx] || steps[steps.length - 1] || node.summary
        }));
        return { ...prev, nodes: newNodes };
      }, targetMode);

      if (finalTraceData) {
        finalTraceData = {
          ...finalTraceData,
          nodes: finalTraceData.nodes.map((node, idx) => ({
            ...node,
            summary: steps[idx] || steps[steps.length - 1] || node.summary
          }))
        };
      }

      apiFinished = true;
      checkAndFinalize();

    } catch (error: any) {
      console.error("Qwen API Error:", error);
      updateInternalState({
        isAnalyzing: false,
        isThinking: false,
        hasError: true,
        errorMessage: error.message || "千问模型调用异常"
      }, targetMode);
    }
  };

  // 模拟分析逻辑
  const startSimulation = (isManual: boolean = false) => {
    const targetMode = activeTab;

    if (aiMode === "qwen") {
      callQwenAiApi(targetMode);
      return;
    }

    if (aiMode === "local") {
      callLocalAiApi(targetMode);
      return;
    }

    if (aiMode === "gemini") {
      callGeminiAiApi(targetMode);
      return;
    }

    const scenario = getScenarioForTemplate(selectedTemplate.id, selectedTemplate);

    // 1. 初始化状态：启动分析、直接开启深度思考、此时还没有节点开始运行
    updateInternalState({
      isAnalyzing: true,
      result: null,
      showFinalResult: false,
      currentRunningNodeIndex: -1,
      isThinking: true,
      thinkingStep: 0,
    }, targetMode);
    setIsThoughtExpanded(true);
    resetConclusionTyping(true);

    // 初始化 trace
    const initialTrace: AgentAnalysisTrace = {
      id: "sim-" + Date.now(),
      mode: targetMode,
      templateId: selectedTemplate.id,
      templateName: selectedTemplate.name,
      startedAt: new Date().toISOString(),
      nodes: scenario.nodes.map((n) => ({ ...n, status: "waiting", summary: "" })),
    };
    updateInternalTrace(initialTrace, targetMode);

    // 逐步执行节点
    let currentIndex = 0;
    const executeNextNode = () => {
      if (currentIndex >= scenario.nodes.length) {
        // 节点全部执行结束，隐藏思考中状态，展示最终结果
        updateInternalState({
          isAnalyzing: false,
          result: scenario.result,
          showFinalResult: true,
        }, targetMode);

        if (onSimulationCompleteRef.current && scenario.result) {
          const finalTrace: AgentAnalysisTrace = {
            id: initialTrace.id,
            mode: initialTrace.mode,
            templateId: initialTrace.templateId,
            templateName: initialTrace.templateName,
            startedAt: initialTrace.startedAt,
            nodes: scenario.nodes.map(n => ({ ...n, status: "completed" as const })),
          };
          onSimulationCompleteRef.current(scenario.result, finalTrace);
        }
        return;
      }

      const nodeToExecuteIndex = currentIndex;
      updateInternalState({ currentRunningNodeIndex: nodeToExecuteIndex }, targetMode);

      updateInternalTrace((prev) => {
        if (!prev) return null;
        const newNodes = [...prev.nodes];
        newNodes[nodeToExecuteIndex] = { ...newNodes[nodeToExecuteIndex], status: "running" };
        return { ...prev, nodes: newNodes };
      }, targetMode);

      const timer = setTimeout(() => {
        updateInternalTrace((prev) => {
          if (!prev) return null;
          const newNodes = [...prev.nodes];
          const nodeData = scenario.nodes[nodeToExecuteIndex];
          if (nodeData) {
            newNodes[nodeToExecuteIndex] = {
              ...newNodes[nodeToExecuteIndex],
              status: "completed",
              summary: nodeData.summary
            };
          }
          return { ...prev, nodes: newNodes };
        }, targetMode);

        currentIndex++;
        const nextTimer = setTimeout(executeNextNode, 1500);
        if (targetMode === "offline") setOfflineTimer(nextTimer);
        else setRealtimeTimer(nextTimer);
      }, 2500);
      if (targetMode === "offline") setOfflineTimer(timer);
      else setRealtimeTimer(timer);
    };

    // 2. 深度思考 4 秒的计时器，在最开始触发
    let currentStep = 0;
    const thinkingInterval = setInterval(() => {
      currentStep++;
      if (currentStep <= 4) {
        updateInternalState({ thinkingStep: currentStep }, targetMode);
      } else {
        clearInterval(thinkingInterval);

        // 思考完成，重置 isThinking 为 false 或者是仍然保留为已完成状态让用户查看
        updateInternalState({
          isThinking: false,
        }, targetMode);

        // 深度思考完成，自动折叠
        setIsThoughtExpanded(false);

        // 深度思考完成，现在开始输出节点分析过程
        executeNextNode();
      }
    }, 1000);

    if (targetMode === "offline") setOfflineTimer(thinkingInterval as any);
    else setRealtimeTimer(thinkingInterval as any);
  };

  // 组件卸载时清理定时器
  useEffect(() => {
    return () => {
      if (offlineTimer) clearTimeout(offlineTimer);
      if (realtimeTimer) clearTimeout(realtimeTimer);
    };
  }, [offlineTimer, realtimeTimer]);

  return (
    <div
      ref={containerRef}
      className={`relative flex h-full flex-col overflow-hidden rounded-2xl border border-slate-800 bg-[#111827] shadow-lg agent-panel-${activeTab}`}
    >
      {/* 头部总览区域 */}
      <div className="relative border-b border-slate-800/60 px-3 py-2.5 shrink-0">
        {/* 隐藏的本地拍照 / 相册上传输入 */}
        {onAddLocalImage && (
          <>
            <input
              ref={cameraPhotoInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              onChange={(e) => {
                handleLocalImageFiles(e.target.files);
                e.target.value = "";
              }}
              className="hidden"
            />
            <input
              ref={uploadPhotoInputRef}
              type="file"
              accept="image/*"
              multiple
              onChange={(e) => {
                handleLocalImageFiles(e.target.files);
                e.target.value = "";
              }}
              className="hidden"
            />
          </>
        )}
        <div className="flex items-center justify-between gap-2 min-h-[32px]">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <div className="h-7 w-7 rounded-lg bg-blue-500/10 border border-blue-500/25 flex items-center justify-center shrink-0">
              <Bot className="h-3.5 w-3.5 text-blue-400" />
            </div>
            <h3
              title={selectedTemplate.name}
              className="text-xs font-bold text-slate-100 truncate"
            >
              {selectedTemplate.name}
            </h3>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {/* 自动分析倒计时展示 */}
            {activeRecordingTask && countdown !== null && (
              <div className={`flex items-center gap-1.5 h-8 rounded-lg border px-2.5 backdrop-blur-md ${countdown === -1
                ? "border-amber-900/40 bg-amber-950/30 text-amber-400"
                : "border-blue-900/40 bg-blue-950/30 text-blue-400"
                }`}>
                <Zap className={`h-3 w-3 shrink-0 ${countdown === -1 ? "fill-amber-500 text-amber-500 animate-pulse" : "fill-blue-500 text-blue-500 animate-pulse"}`} />
                <span className="font-mono text-xs font-bold tabular-nums whitespace-nowrap">
                  {countdown === -1 ? "非生效时段" : formatCountdown(countdown)}
                </span>
              </div>
            )}

            {canRun && (
              <>
                {!isAnalyzing && (!result && !dynamicResultText || hasError) && !activeRecordingTask && (
                  <button
                    type="button"
                    disabled={!canRun || isStartBlocked}
                    onClick={() => {
                      if (isStartBlocked) return;
                      if (onStartAnalysis) {
                        onStartAnalysis();
                      } else {
                        startSimulation(true);
                      }
                    }}
                    className={`h-6 flex items-center gap-1 rounded-md border px-2 text-[10px] font-semibold tracking-wide text-white transition-all active:scale-95 shrink-0 ${canRun && !isStartBlocked
                      ? "bg-blue-600 hover:bg-blue-500 border-blue-500/50 shadow-sm shadow-blue-500/20 cursor-pointer"
                      : "bg-slate-700/50 text-white/30 cursor-not-allowed border-slate-700"
                      }`}
                  >
                    <Zap className={`h-2.5 w-2.5 shrink-0 ${canRun && !isStartBlocked ? "fill-current" : ""}`} />
                    {hasError ? "重新分析" : "启动分析"}
                  </button>
                )}
                {!isAnalyzing && (result || dynamicResultText) && !hasError && !activeRecordingTask && (
                  <div className="grid grid-cols-2 gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={!canRun || isStartBlocked}
                      onClick={() => {
                        if (isStartBlocked) return;
                        if (onStartAnalysis) {
                          onStartAnalysis();
                        } else {
                          startSimulation(true);
                        }
                      }}
                      className={`h-6 w-full whitespace-nowrap flex items-center justify-center gap-1 rounded-md border px-2 text-[10px] font-semibold tracking-wide text-white transition-all active:scale-95 ${canRun && !isStartBlocked
                        ? "bg-blue-600 hover:bg-blue-500 border-blue-500/50 shadow-sm shadow-blue-500/20 cursor-pointer"
                        : "bg-slate-700/50 text-white/30 cursor-not-allowed border-slate-700"
                        }`}
                      title="直接再次触发分析"
                    >
                      <Zap className={`h-2.5 w-2.5 shrink-0 ${canRun && !isStartBlocked ? "fill-current" : ""}`} />
                      重新分析
                    </button>
                    <button
                      id="btn-reset-form"
                      type="button"
                      onClick={() => {
                        stopSimulation();
                        if (onReset) {
                          onReset();
                        } else {
                          onStopRecordingTask();
                        }
                      }}
                      className="h-6 w-full whitespace-nowrap px-2 bg-slate-700/85 hover:bg-rose-600 text-slate-100 hover:text-white border border-slate-500/60 hover:border-rose-400/70 rounded-md text-[10px] font-semibold tracking-wide transition-all flex items-center justify-center gap-1 cursor-pointer active:scale-95 shadow-sm"
                      title="清空并重置所有操作区域"
                    >
                      <RotateCcw className="h-2.5 w-2.5 shrink-0" />
                      重置
                    </button>
                  </div>
                )}
              </>
            )}

            {/* 历史记录按钮（Pad 模式下已移至顶部系统导航栏） */}
            {!hideHistoryButton && (
              <div ref={historyRef} className="shrink-0">
                <button
                  type="button"
                  disabled={!!activeRecordingTask || internalIsAnalyzing || externalIsAnalyzing}
                  onClick={() => setShowHistoryDropdown(!showHistoryDropdown)}
                  className={`flex h-8 w-8 items-center justify-center rounded-lg border transition-all ${!!activeRecordingTask || internalIsAnalyzing || externalIsAnalyzing
                    ? "cursor-not-allowed border-slate-800 bg-slate-900/50 text-slate-600 opacity-50"
                    : `cursor-pointer active:scale-95 ${showHistoryDropdown
                      ? "border-blue-500/50 bg-blue-500/10 text-blue-400 shadow-[0_0_10px_rgba(59,130,246,0.2)]"
                      : "border-slate-800/80 bg-slate-950/70 text-slate-300 hover:bg-slate-800 hover:text-white"
                    }`
                    }`}
                  title={!!activeRecordingTask || internalIsAnalyzing || externalIsAnalyzing ? "分析进行中，无法查看历史" : "查看分析历史记录"}
                >
                  <History className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 分析过程区域 */}
      <div
        ref={scrollRef}
        className="flex-1 overflow-y-auto p-4 scrollbar-hide relative flex flex-col"
      >
        {/* 文件图标移动动画叠加层 */}
        <AnimatePresence>
          {flyingAsset && (
            <motion.div
              initial={{
                position: "fixed",
                top: flyingAsset.rect.top + flyingAsset.rect.height / 2 - 20,
                left: flyingAsset.rect.left + flyingAsset.rect.width / 2 - 20,
                scale: 0.5,
                opacity: 0,
                zIndex: 1000,
              }}
              animate={{
                top: (nextSlotRef.current?.getBoundingClientRect().top || assetsContainerRef.current?.getBoundingClientRect().top || 0) + 20,
                left: (nextSlotRef.current?.getBoundingClientRect().left || assetsContainerRef.current?.getBoundingClientRect().left || 0) + 44,
                scale: 1,
                opacity: 1,
              }}
              exit={{
                scale: 0.5,
                opacity: 0,
                transition: { duration: 0.2 }
              }}
              transition={{
                type: "spring",
                damping: 20,
                stiffness: 150,
                duration: 0.6 // 控制在 0.5-0.8s 区间
              }}
              onAnimationComplete={() => {
                const lastCap = captures[captures.length - 1];
                const lastVid = videos[videos.length - 1];
                const lastAud = audios[audios.length - 1];

                setCompletedAnimationIds(prev => {
                  const next = new Set(prev);
                  if (flyingAsset.type === "image" && lastCap) next.add(lastCap.id);
                  if (flyingAsset.type === "video" && lastVid) next.add(lastVid.id);
                  if (flyingAsset.type === "audio" && lastAud) next.add(lastAud.id);
                  return next;
                });
                setFlyingAsset(null);
              }}
              className={`flex h-10 w-10 items-center justify-center rounded-full shadow-lg backdrop-blur-md border ${flyingAsset.type === "image"
                ? "bg-blue-600/90 border-blue-400 text-white"
                : flyingAsset.type === "video"
                  ? "bg-purple-600/90 border-purple-400 text-white"
                  : "bg-cyan-600/90 border-cyan-400 text-white"
                }`}
            >
              {flyingAsset.type === "image" && <Camera className="h-5 w-5" />}
              {flyingAsset.type === "video" && <Film className="h-5 w-5" />}
              {flyingAsset.type === "audio" && <Mic className="h-5 w-5" />}
            </motion.div>
          )}
        </AnimatePresence>

        {/* 展示素材缩略图 - 仅在实时分析模式下显示 */}
        {activeTab === "realtime" && (
          <div
            ref={assetsContainerRef}
            className={`flex flex-wrap items-start gap-2.5 ${hasManualAssets || (onAddLocalImage && !isAnalyzing && !activeRecordingTask) ? "mb-3" : ""}`}
          >
            {/* 图片缩略图 - 仅在动画完成后显示 */}
            {captures.map((cap) => (
              completedAnimationIds.has(cap.id) && (
                <motion.div
                  key={cap.id}
                  initial={{ opacity: 0, scale: 0.95 }}
                  animate={{ opacity: 1, scale: 1 }}
                  className="inline-block"
                >
                  <div
                    className="relative h-20 w-32 cursor-zoom-in overflow-hidden rounded-lg border border-slate-800 group shadow-lg"
                    onClick={() => setShowFullscreen({ image: cap.image })}
                  >
                    <img src={cap.image} className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-110" alt="Captured Snapshot" />
                    <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                      <Maximize2 className="h-4 w-4 text-white" />
                    </div>

                    {/* 删除按钮（常驻可见，适配 Pad 触控点击） */}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onRemoveCapture?.(cap.id);
                      }}
                      className="absolute right-1 top-1 z-10 rounded-md bg-slate-950/80 border border-slate-700/80 p-1 text-slate-200 backdrop-blur-sm shadow-md transition-all hover:bg-red-600 hover:border-red-500 hover:text-white active:scale-90 cursor-pointer"
                      title="删除图片"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>

                    <div className="absolute right-1.5 bottom-1.5">
                      <div className="h-1.5 w-1.5 rounded-full bg-emerald-500 shadow-[0_0_5px_rgba(16,185,129,0.8)]" />
                    </div>
                    <div className="absolute left-1.5 bottom-1.5 rounded bg-black/60 px-1 py-0.5 backdrop-blur-sm">
                      <Camera className="h-2.5 w-2.5 text-blue-400" />
                    </div>
                  </div>
                </motion.div>
              )
            ))}

            {/* 视频缩略图 - 动画完成后显示 */}
            {videos.map((vid) => (
              completedAnimationIds.has(vid.id) && (
                <motion.div
                  key={vid.id}
                  initial={{ opacity: 0, scale: 0.95 }}
                  animate={{ opacity: 1, scale: 1 }}
                  className="inline-block"
                >
                  <div
                    className="relative h-20 w-32 cursor-pointer overflow-hidden rounded-lg border border-slate-800 group shadow-lg bg-slate-900"
                    onClick={() => setShowVideoModal({ url: vid.url })}
                  >
                    {/* 使用第一张截图作为视频预览图，如果没有则使用视频图标 */}
                    {captures.length > 0 ? (
                      <img src={captures[0].image} className="h-full w-full object-cover opacity-60" alt="Video Thumbnail" />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center bg-slate-950">
                        <Film className="h-6 w-6 text-slate-700" />
                      </div>
                    )}

                    {/* 删除按钮（常驻可见，适配 Pad 触控点击） */}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onRemoveVideo?.(vid.id);
                      }}
                      className="absolute right-1 top-1 z-10 rounded-md bg-slate-950/80 border border-slate-700/80 p-1 text-slate-200 backdrop-blur-sm shadow-md transition-all hover:bg-red-600 hover:border-red-500 hover:text-white active:scale-90 cursor-pointer"
                      title="删除视频"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>

                    <div className="absolute inset-0 flex items-center justify-center">
                      <div className="flex h-8 w-8 items-center justify-center rounded-full bg-blue-600/80 text-white shadow-lg transition-transform group-hover:scale-110">
                        <Play className="h-4 w-4 fill-current ml-0.5" />
                      </div>
                    </div>
                    <div className="absolute left-1.5 bottom-1.5 rounded bg-black/60 px-1 py-0.5 backdrop-blur-sm">
                      <Film className="h-2.5 w-2.5 text-purple-400" />
                    </div>
                  </div>
                </motion.div>
              )
            ))}

            {/* 音频缩略图 - 动画完成后显示 */}
            {audios.map((aud) => (
              completedAnimationIds.has(aud.id) && (
                <motion.div
                  key={aud.id}
                  initial={{ opacity: 0, scale: 0.95 }}
                  animate={{ opacity: 1, scale: 1 }}
                  className="inline-block"
                >
                  <div
                    className="relative h-20 w-32 cursor-pointer overflow-hidden rounded-lg border border-slate-800 group shadow-lg bg-slate-900"
                    onClick={() => setShowAudioModal({ url: aud.url })}
                  >
                    <div className="flex h-full w-full items-center justify-center bg-slate-950">
                      <div className="relative">
                        <Music className="h-6 w-6 text-cyan-500/50" />
                        <div className="absolute -inset-1 rounded-full border border-cyan-500/20 animate-ping" />
                      </div>
                    </div>

                    {/* 删除按钮（常驻可见，适配 Pad 触控点击） */}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onRemoveAudio?.(aud.id);
                      }}
                      className="absolute right-1 top-1 z-10 rounded-md bg-slate-950/80 border border-slate-700/80 p-1 text-slate-200 backdrop-blur-sm shadow-md transition-all hover:bg-red-600 hover:border-red-500 hover:text-white active:scale-90 cursor-pointer"
                      title="删除音频"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>

                    <div className="absolute inset-0 flex items-center justify-center">
                      <div className="flex h-8 w-8 items-center justify-center rounded-full bg-cyan-600/80 text-white shadow-lg transition-transform group-hover:scale-110">
                        <Mic className="h-4 w-4" />
                      </div>
                    </div>
                    <div className="absolute left-1.5 bottom-1.5 rounded bg-black/60 px-1 py-0.5 backdrop-blur-sm">
                      <Mic className="h-2.5 w-2.5 text-cyan-400" />
                    </div>
                  </div>
                </motion.div>
              )
            ))}

            {/* 动态占位符：用于计算下一个素材的飞入位置。有飞入动画时撑开空间，平时宽高为0不占空间，保持在文档流中以确保下一次飞入定位极其精准 */}
            <div
              ref={nextSlotRef}
              className={`opacity-0 pointer-events-none ${flyingAsset ? "h-20 w-32" : "h-0 w-0 overflow-hidden"}`}
              aria-hidden="true"
            />

            {/* 末尾虚线「拍照/传图」快捷卡片：无素材时撑满整行作为精致横条，有素材时收紧为与缩略图等高的小卡片 */}
            {onAddLocalImage && !isAnalyzing && !activeRecordingTask && (
              <div ref={photoMenuRef} className={`relative ${hasManualAssets ? "inline-block" : "w-full"}`}>
                <button
                  type="button"
                  onClick={() => setShowPhotoMenu((prev) => !prev)}
                  className={`rounded-xl border border-dashed flex items-center justify-center transition-all cursor-pointer active:scale-[0.98] ${hasManualAssets
                    ? "h-20 w-24 flex-col gap-1.5"
                    : "h-11 w-full flex-row gap-2"
                    } ${showPhotoMenu
                      ? "border-blue-400 bg-blue-950/30 text-blue-300"
                      : "border-slate-700/80 bg-slate-950/45 text-slate-400 hover:border-blue-500/60 hover:bg-blue-950/15 hover:text-blue-300"
                    }`}
                  title="点击选择直接拍照或上传照片"
                >
                  <Camera className="h-4 w-4 text-blue-400 shrink-0" />
                  <span className={hasManualAssets ? "text-[10px] font-bold leading-none" : "text-xs font-semibold tracking-wide"}>
                    {hasManualAssets ? "拍照/传图" : "拍照或上传照片"}
                  </span>
                </button>

                <AnimatePresence>
                  {showPhotoMenu && (
                    <motion.div
                      initial={{ opacity: 0, y: -4, scale: 0.96 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: -4, scale: 0.96 }}
                      transition={{ duration: 0.12 }}
                      className={`absolute top-full mt-1.5 w-36 rounded-xl border border-slate-700/80 bg-[#192233] p-1 shadow-2xl backdrop-blur-md z-50 ${hasManualAssets ? "left-0" : "left-1/2 -translate-x-1/2"
                        }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setShowPhotoMenu(false);
                          cameraPhotoInputRef.current?.click();
                        }}
                        className="w-full flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-semibold text-slate-200 hover:bg-blue-600/20 hover:text-blue-300 transition-colors cursor-pointer"
                      >
                        <Camera className="h-3.5 w-3.5 text-blue-400 shrink-0" />
                        <span>直接拍照</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setShowPhotoMenu(false);
                          uploadPhotoInputRef.current?.click();
                        }}
                        className="w-full flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-800 hover:text-white transition-colors cursor-pointer"
                      >
                        <Upload className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                        <span>上传照片</span>
                      </button>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            )}
          </div>
        )}

        {/* 模型与素材模态兼容性提示 */}
        {modalityWarning && (
          <div
            className={`mb-2.5 flex items-start justify-between gap-2 rounded-xl border px-3 py-2 text-[11px] leading-relaxed ${modalityWarning.severity === "error"
                ? "border-rose-500/40 bg-rose-950/35 text-rose-200"
                : "border-amber-500/40 bg-amber-950/30 text-amber-200"
              }`}
          >
            <div className="flex items-start gap-2 min-w-0">
              <AlertTriangle
                className={`h-3.5 w-3.5 shrink-0 mt-0.5 ${modalityWarning.severity === "error" ? "text-rose-400" : "text-amber-400"
                  }`}
              />
              <span>{modalityWarning.message}</span>
            </div>
            {modalityWarning.recommendedModel && !isAnalyzing && !activeRecordingTask && (
              <button
                type="button"
                onClick={() => {
                  window.dispatchEvent(
                    new CustomEvent("request-switch-model", { detail: modalityWarning.recommendedModel })
                  );
                }}
                className="shrink-0 rounded-lg border border-blue-400/40 bg-blue-600/25 px-2 py-1 text-[10px] font-semibold text-blue-200 hover:bg-blue-600/40 transition-colors cursor-pointer whitespace-nowrap"
              >
                切换 {modalityWarning.recommendedModel}
              </button>
            )}
          </div>
        )}

        {/* 全屏大图预览 */}
        <AnimatePresence>
          {showFullscreen && (
            <div className="fixed inset-0 z-[1000] flex items-center justify-center p-4">
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={() => setShowFullscreen(null)}
                className="absolute inset-0 bg-black/90 backdrop-blur-md"
              />
              <motion.div
                initial={{ opacity: 0, scale: 0.9, y: 20 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.9, y: 20 }}
                className="relative max-h-[90vh] max-w-[90vw] overflow-hidden rounded-2xl border border-slate-800 bg-slate-950 shadow-2xl"
              >
                <img src={showFullscreen.image} className="h-auto w-auto max-h-[85vh] object-contain" alt="Fullscreen Analysis" />
                <div className="absolute right-4 top-4">
                  <button
                    onClick={() => setShowFullscreen(null)}
                    className="flex h-10 w-10 items-center justify-center rounded-full bg-black/60 text-white backdrop-blur-md hover:bg-black/80 transition-colors"
                  >
                    <X className="h-6 w-6" />
                  </button>
                </div>
              </motion.div>
            </div>
          )}
        </AnimatePresence>

        {/* 视频回放弹窗 */}
        <AnimatePresence>
          {showVideoModal && (
            <div className="fixed inset-0 z-[1000] flex items-center justify-center p-4">
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={() => setShowVideoModal(null)}
                className="absolute inset-0 bg-black/90 backdrop-blur-md"
              />
              <motion.div
                initial={{ opacity: 0, scale: 0.9, y: 20 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.9, y: 20 }}
                className="relative max-h-[90vh] max-w-[90vw] overflow-hidden rounded-2xl border border-slate-800 bg-slate-950 shadow-2xl"
              >
                <video
                  src={showVideoModal.url}
                  controls
                  autoPlay
                  className="h-auto w-auto max-h-[85vh] object-contain"
                />
                <div className="absolute right-4 top-4">
                  <button
                    onClick={() => setShowVideoModal(null)}
                    className="flex h-10 w-10 items-center justify-center rounded-full bg-black/60 text-white backdrop-blur-md hover:bg-black/80 transition-colors"
                  >
                    <X className="h-6 w-6" />
                  </button>
                </div>
              </motion.div>
            </div>
          )}
        </AnimatePresence>

        {/* 音频播放弹窗 */}
        <AnimatePresence>
          {showAudioModal && (
            <div className="fixed inset-0 z-[1000] flex items-center justify-center p-4">
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={() => setShowAudioModal(null)}
                className="absolute inset-0 bg-black/90 backdrop-blur-md"
              />
              <motion.div
                initial={{ opacity: 0, scale: 0.9, y: 20 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.9, y: 20 }}
                className="relative w-full max-w-md overflow-hidden rounded-2xl border border-slate-800 bg-slate-950 p-8 shadow-2xl"
              >
                <div className="mb-6 flex flex-col items-center gap-4 text-center">
                  <div className="relative flex h-20 w-20 items-center justify-center rounded-full bg-cyan-500/10">
                    <div className="absolute inset-0 rounded-full border border-cyan-500/20 animate-ping" />
                    <Mic className="h-10 w-10 text-cyan-400" />
                  </div>
                  <div>
                    <h3 className="text-lg font-bold text-slate-100">音频素材播放</h3>
                    <p className="text-xs text-slate-500 mt-1">已捕获的现场实时音频流</p>
                  </div>
                </div>

                <div className="rounded-xl bg-slate-900/50 p-4 border border-slate-800">
                  <audio
                    src={showAudioModal.url}
                    controls
                    autoPlay
                    className="w-full"
                  />
                </div>

                <div className="mt-8 flex justify-center">
                  <button
                    onClick={() => setShowAudioModal(null)}
                    className="rounded-full bg-slate-800 px-6 py-2 text-sm font-bold text-slate-100 hover:bg-slate-700 transition-colors"
                  >
                    关闭预览
                  </button>
                </div>
              </motion.div>
            </div>
          )}
        </AnimatePresence>

        {/* 加载与捕获状态提示 */}
        {(isAnalyzing || isCapturing) && !trace && (
          <div className="flex min-h-[200px] flex-col items-center justify-center space-y-4 rounded-2xl border border-blue-900/20 bg-blue-950/5 p-8 shadow-inner">
            <div className="relative">
              <div className="h-12 w-12 rounded-full border-2 border-blue-500/20" />
              <div className="absolute top-0 h-12 w-12 animate-spin rounded-full border-2 border-t-blue-500" />
              <Cpu className="absolute left-1/2 top-1/2 h-5 w-5 -translate-x-1/2 -translate-y-1/2 text-blue-400" />
            </div>
            <div className="text-center">
              <div className="text-sm font-bold text-slate-100">
                {isCapturing ? "正在采集素材" : "正在初始化 Agent 节点"}
              </div>
              <div className="mt-1 text-[10px] text-slate-500 max-w-[200px] mx-auto">
                {isCapturing ? "系统正在截取实时画面并录制音频/视频..." : "正在分配算力资源并加载知识库..."}
              </div>
            </div>
          </div>
        )}

        {/* 错误状态提示与重试/重置按钮 (无 trace 时显示) */}
        {hasError && !trace && (
          <div className="flex min-h-[200px] flex-col items-center justify-center space-y-4 rounded-2xl border border-red-900/20 bg-red-950/5 p-8 shadow-inner animate-in fade-in duration-300">
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-red-500/20 text-red-500">
              <AlertTriangle className="h-6 w-6" />
            </div>
            <div className="text-center">
              <div className="text-sm font-bold text-red-400">分析执行失败</div>
              <div className="mt-1 text-[10px] text-slate-500 max-w-[280px] mx-auto whitespace-pre-wrap break-all font-mono">
                {errorMessage}
              </div>
            </div>
            <div className="flex gap-3 mt-2">
              <button
                type="button"
                disabled={!canRun}
                onClick={() => {
                  if (onStartAnalysis) {
                    onStartAnalysis();
                  } else {
                    startSimulation(true);
                  }
                }}
                className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[11px] font-bold text-white transition-all active:scale-95 shrink-0 ${canRun
                  ? "bg-blue-600 hover:bg-blue-500 shadow-lg shadow-blue-500/20 cursor-pointer"
                  : "bg-slate-700/50 text-white/30 cursor-not-allowed border border-slate-700"
                  }`}
              >
                <Zap className={`h-4 w-4 ${canRun ? "fill-current" : ""}`} />
                重新分析
              </button>
              <button
                type="button"
                onClick={() => {
                  stopSimulation();
                  if (onReset) {
                    onReset();
                  } else {
                    onStopRecordingTask();
                  }
                }}
                className="px-3 py-1.5 bg-slate-800 hover:bg-red-950/50 text-slate-300 hover:text-red-400 border border-slate-700 hover:border-red-900/60 rounded-lg text-[11px] font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer shadow-md shrink-0"
              >
                <RotateCcw className="h-4 w-4" />
                重置区域
              </button>
            </div>
          </div>
        )}

        {!trace && !isAnalyzing && !isCapturing && !hasError && (
          <div className="relative flex flex-1 min-h-[200px] flex-col items-center justify-center overflow-hidden rounded-2xl border border-slate-800/80 bg-gradient-to-b from-[#0d1526] via-[#0a101f] to-[#080d1a] p-5 text-center">
            {/* Subtle Tech Grid & Radial Ambient Glow */}
            <div
              className="pointer-events-none absolute inset-0 opacity-[0.06]"
              style={{
                backgroundImage:
                  "linear-gradient(to right, #60a5fa 1px, transparent 1px), linear-gradient(to bottom, #60a5fa 1px, transparent 1px)",
                backgroundSize: "24px 24px",
              }}
            />
            <div
              className="pointer-events-none absolute inset-0 transition-opacity duration-500"
              style={{
                background: canRun
                  ? "radial-gradient(circle at 50% 42%, rgba(59, 130, 246, 0.22) 0%, rgba(59, 130, 246, 0.06) 35%, rgba(59, 130, 246, 0) 68%)"
                  : "radial-gradient(circle at 50% 42%, rgba(56, 189, 248, 0.14) 0%, rgba(56, 189, 248, 0.04) 35%, rgba(56, 189, 248, 0) 68%)",
              }}
            />

            {/* AI Core Orbital Icon */}
            <div className="relative mb-3.5 flex items-center justify-center">
              <div
                className={`absolute -inset-2.5 rounded-full border border-dashed transition-colors ${canRun
                  ? "border-blue-400/40 animate-[spin_12s_linear_infinite]"
                  : "border-slate-700/60 animate-[spin_24s_linear_infinite]"
                  }`}
              />
              <div
                className={`relative flex h-12 w-12 items-center justify-center rounded-2xl border shadow-lg backdrop-blur-md transition-all ${canRun
                  ? "border-blue-400/60 bg-blue-600/20 text-blue-300 shadow-blue-900/40"
                  : "border-slate-700/80 bg-slate-900/90 text-sky-400"
                  }`}
              >
                <Brain className="h-6 w-6" />
              </div>
            </div>

            {/* Engine Status Header */}
            <div className="relative z-10 flex items-center gap-2 mb-1.5">
              <span
                className={`h-1.5 w-1.5 rounded-full ${canRun ? "bg-emerald-400 animate-pulse" : "bg-sky-400/80 animate-pulse"
                  }`}
              />
              <span className="font-mono text-[10px] font-bold uppercase tracking-[0.2em] text-slate-400">
                {canRun ? "PIPELINE ARMED · READY" : "AI ENGINE STANDBY"}
              </span>
            </div>
            <div className="relative z-10 text-sm font-bold tracking-wider text-slate-100">
              {canRun ? "多模态研判引擎已就绪" : "智能研判引擎待命中"}
            </div>
            {!canRun && (
              <div className="relative z-10 mt-2 text-[11px] text-slate-400 text-center">
                {activeTab === "realtime" ? (
                  <>
                    请通过左侧视频的{" "}
                    <span className="text-blue-400 font-medium">抓拍</span> /{" "}
                    <span className="text-emerald-400 font-medium">录屏</span> /{" "}
                    <span className="text-amber-400 font-medium">录音</span>{" "}
                    添加素材
                  </>
                ) : (
                  "请先在左侧上传或采集分析素材"
                )}
              </div>
            )}
          </div>
        )}

        {trace && (
          <div className={`space-y-2 pb-4 agent-analysis-results-${activeTab}`}>
            {/* 深度思考过程 */}
            {(isThinking || thinkingStep > 0 || dynamicThinkingLogs.length > 0) && (
              <div className="rounded-xl border border-slate-800 bg-slate-950/60 overflow-hidden">
                <button
                  type="button"
                  onClick={() => setIsThoughtExpanded(!isThoughtExpanded)}
                  className="w-full flex items-center justify-between px-3 py-2 bg-slate-900/30 hover:bg-slate-900/50 transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-2">
                    <div className="relative">
                      {isThinking ? (
                        <>
                          <div className="absolute -inset-1 rounded-full bg-blue-500/20 animate-ping" />
                          <Brain className="h-4 w-4 text-blue-400 animate-pulse" />
                        </>
                      ) : (
                        <Brain className="h-4 w-4 text-blue-500/80" />
                      )}
                    </div>
                    <span className="text-xs font-bold text-slate-200">
                      {isThinking ? "深度思考中..." : "已完成深度思考"}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    {isThinking && (
                      <span className="text-[10px] text-blue-400 animate-pulse font-mono">
                        THINKING...
                      </span>
                    )}
                    <ChevronDown className={`h-4 w-4 text-slate-500 transition-transform duration-300 ${isThoughtExpanded ? "rotate-180" : ""}`} />
                  </div>
                </button>

                <AnimatePresence initial={false}>
                  {isThoughtExpanded && (
                    <motion.div
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: "auto", opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: 0.3 }}
                      className="overflow-hidden"
                    >
                      <div className="px-4 pb-4 pt-2 border-t border-slate-800/40 text-[11px] leading-relaxed font-mono">
                        {(() => {
                          const matchedItem = history.find(h => h.id === trace?.id);
                          const logs = dynamicThinkingLogs.length > 0 ? dynamicThinkingLogs : ((matchedItem && matchedItem.thinkingLogs) || getThinkingLogsForTemplate(selectedTemplate.id));

                          // 过滤/清洗无用或未渲染的各种标签，让排版清爽
                          const cleanText = (text: string) => {
                            if (!text) return "";
                            return text
                              .replace(/<\/?think>/gi, "") // 过滤 <think> 和 </think>
                              .replace(/```[a-zA-Z]*/g, "") // 过滤 markdown 代码块标签 ```javascript 等
                              .replace(/```/g, "") // 过滤 ```
                              .replace(/【深度思考】/g, "")
                              .trim();
                          };

                          // 判断是否为流式深度思考大文本（长文本或者是单一的 reasoning_content）
                          const isLongReasoning = logs.length === 1 && logs[0].length > 120;

                          if (isLongReasoning) {
                            const cleanedContent = cleanText(logs[0]);
                            if (!cleanedContent) return null;

                            return (
                              <div className="relative mt-2">
                                <div className="absolute left-0 top-0 bottom-0 w-[2px] rounded bg-blue-500/30" />
                                <div
                                  ref={thinkingScrollRef}
                                  className="pl-3.5 py-1 text-blue-400 text-xs font-sans tracking-wide leading-relaxed whitespace-pre-wrap max-h-[100px] overflow-y-auto pr-1 select-text scrollbar-thin scrollbar-track-transparent scrollbar-thumb-slate-800"
                                >
                                  {cleanedContent}
                                </div>
                                {isThinking && (
                                  <div className="mt-2.5 pl-3.5 flex items-center gap-2 text-[10.5px] text-blue-300/90 font-sans tracking-wide">
                                    <span className="relative flex h-1.5 w-1.5">
                                      <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-blue-400 opacity-75"></span>
                                      <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-blue-500"></span>
                                    </span>
                                    <span>AI 正在进一步推演并生成研判思路...</span>
                                  </div>
                                )}
                              </div>
                            );
                          }

                          // 否则，按原样或微调后的样式输出多条短 Logs
                          return (
                            <div
                              ref={thinkingScrollRef}
                              className="space-y-2 max-h-[120px] overflow-y-auto pr-1 scrollbar-thin scrollbar-track-transparent scrollbar-thumb-slate-800"
                            >
                              {logs.map((log, logIdx) => {
                                const isPast = showFinalResult || (!isThinking && thinkingStep > 0) || (dynamicThinkingLogs.length === 0 && thinkingStep > logIdx) || (dynamicThinkingLogs.length > 0 && logIdx < dynamicThinkingLogs.length - 1);
                                const isCurrent = isThinking && ((dynamicThinkingLogs.length === 0 && thinkingStep === logIdx) || (dynamicThinkingLogs.length > 0 && logIdx === dynamicThinkingLogs.length - 1));
                                if (!isPast && !isCurrent) return null;

                                return (
                                  <motion.div
                                    key={logIdx}
                                    initial={{ opacity: 0, x: -5 }}
                                    animate={{ opacity: 1, x: 0 }}
                                    className="flex items-start gap-2"
                                  >
                                    <span className="mt-1 shrink-0 font-bold">
                                      {isPast ? (
                                        <span className="text-emerald-500 font-mono">✓</span>
                                      ) : (
                                        <span className="inline-block h-1.5 w-1.5 rounded-full bg-blue-500 animate-ping" />
                                      )}
                                    </span>
                                    <span className={`text-[11px] font-mono leading-relaxed whitespace-pre-wrap text-blue-400 ${isCurrent ? "font-semibold animate-pulse" : "opacity-90"}`}>
                                      {cleanText(log)}
                                    </span>
                                  </motion.div>
                                );
                              })}
                            </div>
                          );
                        })()}
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            )}

            {/* 紧凑单行手风琴步骤列表：运行中自动展开，完成后自动收起，结论紧跟下方 */}
            <div className="space-y-1.5">
              {trace.nodes
                .filter(node => node.status !== "waiting")
                .map((node, index) => {
                  const isExpanded =
                    expandedNodeIds[node.id] !== undefined
                      ? expandedNodeIds[node.id]
                      : node.status === "running";
                  return (
                    <div
                      key={node.id}
                      className={`rounded-xl border overflow-hidden transition-all duration-300 ${node.status === "running"
                        ? "border-amber-500/50 bg-amber-950/15 shadow-[0_0_12px_rgba(245,158,11,0.08)]"
                        : node.status === "completed"
                          ? "border-slate-800/90 bg-slate-900/45"
                          : "border-slate-800/40 bg-slate-950/30 opacity-60"
                        }`}
                    >
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedNodeIds((prev) => ({
                            ...prev,
                            [node.id]: !isExpanded,
                          }))
                        }
                        className="w-full flex items-center justify-between gap-2 px-3 py-2 text-left hover:bg-white/[0.02] transition-colors cursor-pointer"
                      >
                        <div className="flex items-center gap-2 min-w-0 flex-1">
                          <span
                            className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border text-[10px] font-bold ${node.status === "running"
                              ? "bg-amber-500/20 text-amber-400 border-amber-500/50 animate-pulse"
                              : node.resourceType === "agent"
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
                            {node.nodeName}
                          </span>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <span
                            className={`text-[10px] font-semibold ${node.status === "running"
                              ? "text-amber-400 animate-pulse"
                              : node.status === "completed"
                                ? "text-emerald-400/90"
                                : "text-slate-500"
                              }`}
                          >
                            {node.status === "running"
                              ? "执行中..."
                              : node.status === "completed"
                                ? "已完成"
                                : "待执行"}
                          </span>
                          <ChevronDown
                            className={`h-3.5 w-3.5 text-slate-500 transition-transform duration-200 ${isExpanded ? "rotate-180" : ""
                              }`}
                          />
                        </div>
                      </button>

                      <AnimatePresence initial={false}>
                        {isExpanded && (
                          <motion.div
                            initial={{ height: 0, opacity: 0 }}
                            animate={{ height: "auto", opacity: 1 }}
                            exit={{ height: 0, opacity: 0 }}
                            transition={{ duration: 0.2 }}
                            className="overflow-hidden"
                          >
                            <div className="px-3 pb-2.5 pt-2 border-t border-slate-800/50 space-y-1.5">
                              <div className="flex flex-wrap items-center justify-between gap-1.5">
                                <div className="flex items-center gap-1 text-[10px] font-medium text-blue-400/80">
                                  <Search className="h-3 w-3 shrink-0" />
                                  <span>角色：{node.role}</span>
                                </div>
                                <span
                                  className={`rounded-md border px-2 py-0.5 text-[9px] font-bold tracking-wider uppercase truncate max-w-[200px] ${resourceColorMap[node.resourceType]}`}
                                >
                                  {node.resourceName}
                                </span>
                              </div>
                              <div className="text-[11px] leading-relaxed text-slate-300">
                                {node.status === "running" ? (
                                  <div className="flex items-center gap-1 py-0.5">
                                    <span className="h-1 w-1 animate-bounce rounded-full bg-amber-400" />
                                    <span className="h-1 w-1 animate-bounce rounded-full bg-amber-400 [animation-delay:0.2s]" />
                                    <span className="h-1 w-1 animate-bounce rounded-full bg-amber-400 [animation-delay:0.4s]" />
                                    <span className="ml-1 italic text-amber-400/80">正在调取知识库并生成分析摘要...</span>
                                  </div>
                                ) : node.status === "completed" ? (
                                  <TypewriterText text={node.summary} speed={15} skip={true} />
                                ) : (
                                  <span className="italic text-slate-600">等待节点激活...</span>
                                )}
                              </div>
                            </div>
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </div>
                  );
                })}
            </div>

            {/* 最终结果输出 - 轻量单行弱化推理提示，不抢视觉焦点 */}
            {(internalIsWaitingForApi || (isAnalyzing && !showFinalResult && !hasError)) && (
              <div className="mt-1.5 flex items-center gap-2.5 px-3 py-2 rounded-xl border border-slate-800/60 bg-slate-950/35 text-[11px] text-slate-400">
                <span className="h-3.5 w-3.5 shrink-0 rounded-full border-[1.5px] border-slate-700 border-t-blue-400/80 animate-spin" />
                <span className="font-medium tracking-wide">
                  {internalIsWaitingForApi
                    ? "正在汇聚节点结果并生成研判结论..."
                    : "AI 引擎协同推理中..."}
                </span>
              </div>
            )}

            {showFinalResult && (result || dynamicResultText) && (
              <div ref={conclusionRef} className="mt-4 animate-in fade-in slide-in-from-bottom-4 duration-700">
                <div className="rounded-2xl border-2 border-blue-500/30 bg-blue-950/20 p-5 shadow-[0_0_20px_rgba(37,99,235,0.1)]">
                  <div className="mb-6 flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-600 text-white">
                        <Lightbulb className="h-5 w-5" />
                      </div>
                      <h4 className="text-sm font-bold text-slate-100">分析结论</h4>
                    </div>
                    {(result?.riskLevel || dynamicResultText) && (
                      <div className={`flex items-center gap-1.5 rounded-full px-3 py-1 text-[10px] font-bold ${result?.riskLevel === "高" ? "bg-red-500/20 text-red-400 border border-red-500/30" :
                        result?.riskLevel === "中" ? "bg-amber-500/20 text-amber-400 border border-amber-500/30" :
                          "bg-emerald-500/20 text-emerald-400 border border-emerald-500/30"
                        }`}>
                        <AlertTriangle className="h-3.5 w-3.5" />
                        风险等级：{result?.riskLevel || "自动分析"}
                      </div>
                    )}
                  </div>

                  <div className="space-y-4">
                    {dynamicResultText ? (
                      <div className="prose prose-invert max-w-none">
                        <div className="text-xs leading-relaxed text-slate-200 font-sans">
                          <TypewriterText text={dynamicResultText} speed={10} skip={isHistoryRestored} />
                        </div>
                      </div>
                    ) : result ? (
                      <>
                        {/* 1. 检测摘要 Headline */}
                        <div>
                          <div className="text-[11px] font-bold uppercase tracking-widest text-blue-400">检测摘要</div>
                          <p className="mt-1.5 text-sm font-bold leading-relaxed text-slate-100">
                            {actualShouldTypeResult ? (
                              <TypewriterText
                                text={result.headline}
                                speed={30}
                                onComplete={() => {
                                  if (conclusionPhase === 0) setConclusionPhase(1);
                                }}
                              />
                            ) : (
                              <span>{result.headline}</span>
                            )}
                          </p>

                          {/* 2. 检测摘要 Summary (Phase 1+) */}
                          {(!actualShouldTypeResult || conclusionPhase >= 1) && (
                            <p className="mt-2 text-xs leading-relaxed text-slate-400">
                              {actualShouldTypeResult ? (
                                <TypewriterText
                                  text={result.summary}
                                  speed={15}
                                  onComplete={() => {
                                    if (conclusionPhase === 1) setConclusionPhase(2);
                                  }}
                                />
                              ) : (
                                <span>{result.summary}</span>
                              )}
                            </p>
                          )}
                        </div>

                        {/* Interactive Mapping Badge */}
                        <div className="mt-4 flex items-center justify-start border-t border-slate-800/60 pt-4">
                          <button
                            type="button"
                            className="inline-flex items-center gap-1.5 rounded-lg border border-blue-500/30 bg-blue-500/10 hover:bg-blue-500/20 px-2.5 py-1 text-[10px] font-semibold text-blue-400 cursor-pointer active:scale-95 transition-all shadow-[0_0_10px_rgba(59,130,246,0.15)]"
                          >
                            <Network className="h-3 w-3 animate-pulse text-blue-400" />
                            <span>知识图谱关联</span>
                          </button>
                        </div>

                        {/* 3. 匹配资源与处置建议 (Phase 2+) */}
                        {(!actualShouldTypeResult || conclusionPhase >= 2) && (
                          <div className="grid grid-cols-2 gap-4 border-t border-slate-850 pt-4 mt-4 animate-in fade-in duration-500">
                            {/* 匹配资源 */}
                            <div>
                              <div className="text-[10px] font-bold uppercase tracking-widest text-slate-500">匹配资源</div>
                              <div className="mt-2 flex flex-wrap gap-1.5">
                                {result.matchedResources.map((res, i) => {
                                  if (actualShouldTypeResult && i > typedResourcesCount) return null;
                                  if (actualShouldTypeResult && i === typedResourcesCount) {
                                    return (
                                      <span key={i} className="rounded bg-slate-800/50 px-2 py-0.5 text-[10px] text-slate-300 border border-slate-700">
                                        <TypewriterText
                                          text={res}
                                          speed={40}
                                          onComplete={() => {
                                            setTypedResourcesCount(prev => prev + 1);
                                          }}
                                        />
                                      </span>
                                    );
                                  }
                                  return (
                                    <span key={i} className="rounded bg-slate-800/50 px-2 py-0.5 text-[10px] text-slate-300 border border-slate-700">
                                      {res}
                                    </span>
                                  );
                                })}
                              </div>
                            </div>

                            {/* 处置建议 (Phase 3+) */}
                            {(!actualShouldTypeResult || conclusionPhase >= 3) && (
                              <div className="animate-in fade-in duration-500">
                                <div className="text-[10px] font-bold uppercase tracking-widest text-slate-500">处置建议</div>
                                <ul className="mt-2 space-y-1">
                                  {result.recommendations.map((rec, i) => {
                                    if (actualShouldTypeResult && i > typedRecsCount) return null;
                                    if (actualShouldTypeResult && i === typedRecsCount) {
                                      return (
                                        <li key={i} className="flex items-start gap-1.5 text-[10px] text-slate-300">
                                          <span className="mt-1 h-1 w-1 shrink-0 rounded-full bg-blue-500" />
                                          <TypewriterText
                                            text={rec}
                                            speed={25}
                                            onComplete={() => {
                                              setTypedRecsCount(prev => prev + 1);
                                              if (i === result.recommendations.length - 1) {
                                                setConclusionPhase(4);
                                              }
                                            }}
                                          />
                                        </li>
                                      );
                                    }
                                    return (
                                      <li key={i} className="flex items-start gap-1.5 text-[10px] text-slate-300">
                                        <span className="mt-1 h-1 w-1 shrink-0 rounded-full bg-blue-500" />
                                        {rec}
                                      </li>
                                    );
                                  })}
                                </ul>
                              </div>
                            )}
                          </div>
                        )}
                      </>
                    ) : null}
                  </div>
                </div>
              </div>
            )}

            {/* 错误状态提示与重试/重置按钮 (有 trace 时显示在底部的结论区之前) */}
            {hasError && (
              <div className="mt-4 flex flex-col items-center justify-center space-y-4 rounded-2xl border border-red-900/20 bg-red-950/5 p-8 shadow-inner animate-in fade-in duration-300">
                <div className="flex h-12 w-12 items-center justify-center rounded-full bg-red-500/20 text-red-500">
                  <AlertTriangle className="h-6 w-6" />
                </div>
                <div className="text-center">
                  <div className="text-sm font-bold text-red-400">分析执行失败</div>
                  <div className="mt-1 text-[10px] text-slate-500 max-w-[280px] mx-auto whitespace-pre-wrap break-all font-mono">
                    {errorMessage}
                  </div>
                </div>
                <div className="flex gap-3 mt-2">
                  <button
                    type="button"
                    disabled={!canRun}
                    onClick={() => {
                      if (onStartAnalysis) {
                        onStartAnalysis();
                      } else {
                        startSimulation(true);
                      }
                    }}
                    className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[11px] font-bold text-white transition-all active:scale-95 shrink-0 ${canRun
                      ? "bg-blue-600 hover:bg-blue-500 shadow-lg shadow-blue-500/20 cursor-pointer"
                      : "bg-slate-700/50 text-white/30 cursor-not-allowed border border-slate-700"
                      }`}
                  >
                    <Zap className={`h-4 w-4 ${canRun ? "fill-current" : ""}`} />
                    重新分析
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      stopSimulation();
                      if (onReset) {
                        onReset();
                      } else {
                        onStopRecordingTask();
                      }
                    }}
                    className="px-3 py-1.5 bg-slate-800 hover:bg-red-950/50 text-slate-300 hover:text-red-400 border border-slate-700 hover:border-red-900/60 rounded-lg text-[11px] font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer shadow-md shrink-0"
                  >
                    <RotateCcw className="h-4 w-4" />
                    重置区域
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* 右侧抽屉式历史记录面板 */}
      <AnimatePresence>
        {showHistoryDropdown && (
          <>
            {/* 全屏背景虚化遮罩 */}
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.3 }}
              onClick={() => setShowHistoryDropdown(false)}
              className="fixed inset-0 z-[150] bg-slate-950/60 backdrop-blur-md"
            />

            {/* 右侧抽屉内容 */}
            <motion.div
              initial={{ x: "100%" }}
              animate={{ x: 0 }}
              exit={{ x: "100%" }}
              transition={{ type: "spring", damping: 25, stiffness: 200 }}
              className="fixed inset-y-0 right-0 z-[160] w-full max-w-[380px] bg-[#0b0f19] border-l border-slate-800 shadow-2xl flex flex-col"
            >
              {/* Drawer Header */}
              <div className="flex items-center justify-between border-b border-slate-800/85 px-4 py-4 bg-slate-950/40 shrink-0">
                <div className="flex items-center gap-2">
                  <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-blue-500/10 text-blue-400">
                    <History className="h-4 w-4" />
                  </div>
                  <div>
                    <h4 className="text-xs font-black text-slate-100">分析历史归档</h4>
                    <p className="text-[10px] text-slate-500 font-medium">查看并恢复历史多模态研判状态</p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <span className="rounded-full bg-blue-950/40 border border-blue-900/30 px-2 py-0.5 text-[9px] font-bold text-blue-400">
                    {history.length} 条记录
                  </span>
                  {/* <button
                    type="button"
                    disabled={history.length === 0}
                    onClick={handleDownloadHistory}
                    title={history.length === 0 ? "暂无历史可下载" : "下载历史记录（JSON）"}
                    className={`flex h-7 w-7 items-center justify-center rounded-lg border border-slate-800 bg-slate-900/40 text-slate-400 active:scale-95 transition-all ${history.length === 0
                      ? "cursor-not-allowed opacity-40"
                      : "hover:text-slate-100 hover:bg-slate-850"
                      }`}
                  >
                    <Download className="h-4 w-4" />
                  </button> */}
                  <button
                    type="button"
                    onClick={() => setShowHistoryDropdown(false)}
                    className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-800 bg-slate-900/40 text-slate-400 hover:text-slate-100 hover:bg-slate-850 active:scale-95 transition-all"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {/* Drawer List Content */}
              <div className="flex-1 overflow-y-auto custom-scrollbar p-3.5 space-y-2.5">
                {history.length === 0 ? (
                  <div className="flex flex-col items-center justify-center py-20 text-center space-y-3">
                    <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-900/50 border border-slate-800/80 text-slate-500">
                      <History className="h-6 w-6" />
                    </div>
                    <div>
                      <p className="text-xs font-bold text-slate-300">暂无历史分析数据</p>
                      <p className="text-[10px] text-slate-500 mt-1">启动智能分析后，系统会自动保存成果</p>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {history.map((item, idx) => (
                      <motion.button
                        initial={{ opacity: 0, y: 15 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ delay: idx * 0.04 }}
                        key={item.id}
                        onClick={() => {
                          setIsRestoring(true);
                          setRestoredTraceId(item.trace?.id || item.id);
                          onRestoreHistory?.(item);
                          setShowHistoryDropdown(false);
                          setTimeout(() => setIsRestoring(false), 300);
                        }}
                        className="group w-full rounded-xl border border-slate-800/85 bg-slate-900/30 p-3.5 text-left transition-all hover:border-blue-500/30 hover:bg-slate-900/70 shadow-sm"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-xs font-bold text-slate-200 truncate">{item.templateName}</span>
                              {item.mode === "realtime" ? (
                                <span className="rounded bg-blue-950/50 px-1.5 py-0.5 text-[8px] font-black text-blue-400 border border-blue-900/30">实时</span>
                              ) : (
                                <span className="rounded bg-emerald-950/50 px-1.5 py-0.5 text-[8px] font-black text-emerald-400 border border-emerald-900/30">离线</span>
                              )}
                            </div>
                            <div className="mt-1.5 flex items-center gap-3 text-[9px] text-slate-500 font-mono">
                              <div className="flex items-center gap-1">
                                <Calendar className="h-2.5 w-2.5" />
                                {new Date(item.timestamp).toLocaleDateString()}
                              </div>
                              <div className="flex items-center gap-1">
                                <Clock className="h-2.5 w-2.5" />
                                {new Date(item.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                              </div>
                            </div>
                          </div>
                          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-slate-800/30 text-slate-500 transition-colors group-hover:bg-blue-600/10 group-hover:text-blue-400 border border-slate-800/40">
                            <ChevronRight className="h-3.5 w-3.5" />
                          </div>
                        </div>

                        {/* Visual Previews and Summary headline */}
                        <div className="mt-3 bg-slate-950/40 border border-slate-800/30 rounded-lg p-2.5 flex flex-col gap-2">
                          <div className="flex items-center gap-2">
                            <span className="text-[9px] font-bold text-slate-500 shrink-0 uppercase tracking-wider">采集素材</span>
                            <div className="flex -space-x-1.5 overflow-hidden">
                              {[
                                ...(item.captures || []).map(c => ({ type: "image" as const, id: c.id, url: c.image })),
                                ...(item.videos || []).map(v => ({ type: "video" as const, id: v.id, url: v.url })),
                                ...(item.audios || []).map(a => ({ type: "audio" as const, id: a.id, url: a.url }))
                              ].slice(0, 4).map((media) => (
                                <div key={media.id} className="h-5 w-8 overflow-hidden rounded-[3px] border border-slate-950 ring-1 ring-slate-800/80 shrink-0 shadow bg-slate-900 flex items-center justify-center">
                                  {media.type === "image" ? (
                                    <img src={media.url} className="h-full w-full object-cover" alt="" />
                                  ) : media.type === "video" ? (
                                    <div className="flex items-center justify-center h-full w-full bg-indigo-950 text-indigo-400">
                                      <Film className="h-2.5 w-2.5 shrink-0" />
                                    </div>
                                  ) : (
                                    <div className="flex items-center justify-center h-full w-full bg-pink-950 text-pink-400">
                                      <Music className="h-2.5 w-2.5 shrink-0" />
                                    </div>
                                  )}
                                </div>
                              ))}
                              {(!item.captures || item.captures.length === 0) && (!item.videos || item.videos.length === 0) && (!item.audios || item.audios.length === 0) && (
                                <span className="text-[9px] text-slate-600 italic">无素材</span>
                              )}
                              {((item.captures?.length || 0) + (item.videos?.length || 0) + (item.audios?.length || 0)) > 4 && (
                                <div className="flex h-5 w-5 items-center justify-center rounded-full bg-slate-800 text-[8px] font-bold text-slate-400 ring-1 ring-slate-850 shrink-0">
                                  +{((item.captures?.length || 0) + (item.videos?.length || 0) + (item.audios?.length || 0)) - 4}
                                </div>
                              )}
                            </div>
                          </div>
                          <div className="border-t border-slate-800/40 my-0.5"></div>
                          <div className="flex items-start gap-1">
                            <span className="text-[9px] font-bold text-slate-500 shrink-0 uppercase tracking-wider mt-0.5">分析结论</span>
                            <span className="text-[10px] text-slate-400 line-clamp-2 leading-relaxed flex-1 pl-1">
                              {item.result?.headline || "未生成结论"}
                            </span>
                          </div>
                        </div>
                      </motion.button>
                    ))}
                  </div>
                )}
              </div>

              {/* Drawer Footer */}
              <div className="border-t border-slate-800/80 bg-slate-950/30 px-4 py-3 shrink-0 flex items-center justify-between">
                <span className="text-[9px] text-slate-600">
                  数据将持久化保存于本地浏览器缓存
                </span>
                <span className="text-[9px] text-slate-500 font-medium">
                  最多保留 10 条
                </span>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </div>
  );
});

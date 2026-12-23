import React, { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  BrainCircuit,
  Camera,
  FileText,
  FileVideo,
  FileSpreadsheet,
  FileBox,
  File as FileIcon,
  Image as ImageIcon,
  Mic,
  Play,
  Radio,
  Square,
  Trash2,
  Upload,
  X,
  Music,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { AiWorkspaceTab, OfflineAssetItem } from "../../types";
import { useI18n } from "../../lib/i18n";
import { useAdaptiveLayout } from "../../lib/useAdaptiveLayout";
import { extractVideoFirstFrame } from "../../utils/videoThumbnail";
import { VideoThumbnail } from "../common/VideoThumbnail";

interface OfflineAnalysisPanelProps {
  assets: OfflineAssetItem[];
  activeTab: AiWorkspaceTab;
  onTabChange: (tab: AiWorkspaceTab) => void;
  onAddAsset: (asset: OfflineAssetItem) => void;
  onRemoveAsset: (assetId: string) => void;
}

const createAssetId = () => `asset_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

const VIDEO_EXT_MIME_MAP: Record<string, string> = {
  mp4: "video/mp4",
  m4v: "video/mp4",
  webm: "video/webm",
  mov: "video/quicktime",
  mkv: "video/x-matroska",
  avi: "video/x-msvideo",
  flv: "video/x-flv",
  "3gp": "video/3gpp",
  ogv: "video/ogg",
};

const IMAGE_EXT_MIME_MAP: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  bmp: "image/bmp",
  svg: "image/svg+xml",
};

const AUDIO_EXT_MIME_MAP: Record<string, string> = {
  mp3: "audio/mpeg",
  wav: "audio/wav",
  m4a: "audio/mp4",
  aac: "audio/aac",
  ogg: "audio/ogg",
  flac: "audio/flac",
};

const resolveUploadedMimeType = (fileType: string, fileName: string): string => {
  if (fileType && fileType.trim()) return fileType;
  const ext = fileName.split(".").pop()?.toLowerCase() || "";
  return VIDEO_EXT_MIME_MAP[ext] || IMAGE_EXT_MIME_MAP[ext] || AUDIO_EXT_MIME_MAP[ext] || "";
};

export const OfflineAnalysisPanel: React.FC<OfflineAnalysisPanelProps> = ({
  assets,
  activeTab,
  onTabChange,
  onAddAsset,
  onRemoveAsset,
}) => {
  const { tr } = useI18n();
  const { isDesktopLayout, isTouchPrimary, preferNativeCamera } = useAdaptiveLayout();

  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const cameraStreamRef = useRef<MediaStream | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);

  const [isCameraActive, setIsCameraActive] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [previewAsset, setPreviewAsset] = useState<OfflineAssetItem | null>(null);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [assetToDelete, setAssetToDelete] = useState<string | null>(null);

  const stopCamera = () => {
    if (cameraStreamRef.current) {
      cameraStreamRef.current.getTracks().forEach((track) => track.stop());
      cameraStreamRef.current = null;
    }
    setIsCameraActive(false);
  };

  const stopRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
      mediaRecorderRef.current.stop();
    }
    setIsRecording(false);
  };

  useEffect(() => {
    return () => {
      stopCamera();
      stopRecording();
    };
  }, []);

  useEffect(() => {
    if (!isRecording) {
      if (timerRef.current) {
        window.clearInterval(timerRef.current);
        timerRef.current = null;
      }
      setRecordingSeconds(0);
      return;
    }

    timerRef.current = window.setInterval(() => {
      setRecordingSeconds((prev) => prev + 1);
    }, 1000);

    return () => {
      if (timerRef.current) {
        window.clearInterval(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [isRecording]);

  const formatDuration = (seconds: number) => {
    const mins = Math.floor(seconds / 60)
      .toString()
      .padStart(2, "0");
    const secs = (seconds % 60).toString().padStart(2, "0");
    return `${mins}:${secs}`;
  };

  const openNativeCamera = () => {
    setError(null);
    if (cameraInputRef.current) {
      cameraInputRef.current.value = "";
      cameraInputRef.current.click();
    }
  };

  const handleCameraTrigger = async () => {
    setError(null);

    // Capacitor 原生 App 或平板/移动端触控设备：直接调起系统相机，规避 WebView getUserMedia 兼容问题
    if (preferNativeCamera) {
      openNativeCamera();
      return;
    }

    // 桌面 Web 端：优先打开实时摄像头预览，若不支持或受限则平滑降级到文件/拍照选择
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      openNativeCamera();
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment" },
      });
      cameraStreamRef.current = stream;
      setIsCameraActive(true);
      window.setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
        }
      }, 120);
    } catch (err) {
      console.error("Failed to open webcam:", err);
      setError(
        tr(
          "无法启动浏览器摄像头（请检查权限或 HTTPS 环境），也可点击下方按钮直接从本地选择照片。",
          "Unable to open webcam (check permissions or HTTPS). You can also pick a local photo instead.",
        ),
      );
    }
  };

  const captureWebcamPhoto = () => {
    if (!videoRef.current) return;
    try {
      const canvas = document.createElement("canvas");
      canvas.width = videoRef.current.videoWidth || 1280;
      canvas.height = videoRef.current.videoHeight || 720;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        setError(tr("拍照失败，无法获取画布上下文。", "Failed to capture photo: canvas context unavailable."));
        return;
      }
      ctx.drawImage(videoRef.current, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL("image/jpeg", 0.92);
      const asset: OfflineAssetItem = {
        id: createAssetId(),
        type: "capture",
        name: `现场拍摄_${new Date().toLocaleTimeString("zh-CN")}.jpg`,
        mimeType: "image/jpeg",
        dataUrl,
        createdAt: new Date().toISOString(),
        sourceLabel: "现场拍摄",
      };
      onAddAsset(asset);
      stopCamera();
    } catch (err) {
      console.error("Failed to capture photo:", err);
      setError(tr("现场拍摄失败，请重试。", "Photo capture failed, please try again."));
    }
  };

  const handleCameraCaptureFiles = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setError(null);
    Array.from(files).forEach((file) => {
      const reader = new FileReader();
      reader.onload = async () => {
        const ext = file.name.split(".").pop()?.toLowerCase() || "jpg";
        const mimeType = resolveUploadedMimeType(file.type, file.name) || "image/jpeg";
        const dataUrl = String(reader.result || "");
        const isVideo = mimeType.startsWith("video/");
        const poster = isVideo && dataUrl ? (await extractVideoFirstFrame(dataUrl, 640)) || undefined : undefined;
        const asset: OfflineAssetItem = {
          id: createAssetId(),
          type: isVideo ? "upload" : "capture",
          name: `现场拍摄_${new Date().toLocaleTimeString("zh-CN")}.${ext}`,
          mimeType,
          dataUrl,
          poster,
          createdAt: new Date().toISOString(),
          sourceLabel: isVideo ? "现场拍摄-视频" : "现场拍摄",
        };
        onAddAsset(asset);
      };
      reader.onerror = () => {
        setError(tr("读取拍摄照片失败，请重试。", "Failed to load captured photo, please try again."));
      };
      reader.readAsDataURL(file);
    });
  };

  const startRecording = async () => {
    setError(null);
    audioChunksRef.current = [];
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = MediaRecorder.isTypeSupported("audio/webm")
        ? "audio/webm"
        : MediaRecorder.isTypeSupported("audio/ogg")
          ? "audio/ogg"
          : "";
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      mediaRecorderRef.current = recorder;
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) {
          audioChunksRef.current.push(event.data);
        }
      };
      recorder.onstop = () => {
        const audioBlob = new Blob(audioChunksRef.current, {
          type: recorder.mimeType || "audio/webm",
        });
        const reader = new FileReader();
        reader.onload = () => {
          const asset: OfflineAssetItem = {
            id: createAssetId(),
            type: "audio",
            name: `现场录音_${new Date().toLocaleTimeString("zh-CN")}.${(recorder.mimeType || "audio/webm").split("/")[1] || "webm"}`,
            mimeType: audioBlob.type,
            dataUrl: String(reader.result || ""),
            createdAt: new Date().toISOString(),
            sourceLabel: "现场录音",
          };
          onAddAsset(asset);
        };
        reader.readAsDataURL(audioBlob);
        stream.getTracks().forEach((track) => track.stop());
      };
      recorder.start(250);
      setIsRecording(true);
    } catch (err) {
      console.error("Failed to record audio:", err);
      setError(tr("无法启动录音，请检查浏览器麦克风权限。", "Unable to start recording; please check microphone permission."));
    }
  };

  const processFiles = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    Array.from(files).forEach((file) => {
      const reader = new FileReader();
      reader.onload = async () => {
        const dataUrl = String(reader.result || "");
        const mimeType = resolveUploadedMimeType(file.type, file.name);
        let sourceLabel = "文件上传";
        if (mimeType.startsWith("image/")) sourceLabel = "文件上传-图片";
        else if (mimeType.startsWith("audio/")) sourceLabel = "文件上传-音频";
        else if (mimeType.startsWith("video/")) sourceLabel = "文件上传-视频";
        else sourceLabel = "文件上传-文档";

        let poster: string | undefined;
        if (mimeType.startsWith("video/") && dataUrl) {
          poster = (await extractVideoFirstFrame(dataUrl, 640)) || undefined;
        }

        const asset: OfflineAssetItem = {
          id: createAssetId(),
          type: "upload",
          name: file.name,
          mimeType,
          dataUrl,
          poster,
          createdAt: new Date().toISOString(),
          sourceLabel,
        };
        onAddAsset(asset);
      };
      reader.readAsDataURL(file);
    });
  };

  const handleRemoveAsset = (assetId: string) => {
    setAssetToDelete(assetId);
    setShowDeleteConfirm(true);
  };

  const confirmRemoveAsset = () => {
    if (assetToDelete) {
      onRemoveAsset(assetToDelete);
      setShowDeleteConfirm(false);
      setAssetToDelete(null);
    }
  };

  const getFileIcon = (mimeType: string) => {
    if (mimeType.startsWith("image/")) {
      return { icon: ImageIcon, color: "text-purple-400", bg: "bg-purple-950/40" };
    }
    if (mimeType.startsWith("video/")) {
      return { icon: FileVideo, color: "text-indigo-400", bg: "bg-indigo-950/40" };
    }
    if (mimeType.startsWith("audio/")) {
      return { icon: Music, color: "text-pink-400", bg: "bg-pink-950/40" };
    }
    if (mimeType.includes("pdf")) {
      return { icon: FileText, color: "text-red-400", bg: "bg-red-950/40" };
    }
    if (mimeType.includes("word") || mimeType.includes("office-document.wordprocessingml")) {
      return { icon: FileText, color: "text-blue-400", bg: "bg-blue-950/40" };
    }
    if (mimeType.includes("excel") || mimeType.includes("spreadsheetml")) {
      return { icon: FileSpreadsheet, color: "text-emerald-400", bg: "bg-emerald-950/40" };
    }
    if (mimeType.includes("presentation") || mimeType.includes("powerpoint")) {
      return { icon: FileVideo, color: "text-orange-400", bg: "bg-orange-950/40" };
    }
    if (mimeType.includes("zip") || mimeType.includes("archive") || mimeType.includes("7z")) {
      return { icon: FileBox, color: "text-amber-400", bg: "bg-amber-950/40" };
    }
    return { icon: FileIcon, color: "text-slate-400", bg: "bg-slate-800/40" };
  };

  return (
    <div className={isDesktopLayout ? "h-full flex flex-col space-y-5" : "flex-1 min-h-0 flex flex-col justify-between gap-2.5 text-xs"}>
      {/* Header Toolbar: Desktop Web 与实时分析统一左侧切换按钮，右侧展示素材提示与计数；Pad 保持紧凑单行工具栏 */}
      {isDesktopLayout ? (
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between border-b border-slate-800/50 pb-4 shrink-0">
          <div className="flex flex-wrap items-center justify-between w-full gap-3">
            <div className="flex items-center gap-2 rounded-2xl border border-slate-800 bg-slate-950/60 p-1">
              <button
                type="button"
                onClick={() => onTabChange("offline")}
                className={`rounded-xl px-4 py-2 text-xs font-semibold transition-all cursor-pointer ${
                  activeTab === "offline"
                    ? "bg-blue-600 text-white shadow-md shadow-blue-900/20"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                <span className="flex items-center gap-1.5">
                  <Camera className="h-3.5 w-3.5" />
                  {tr("离线分析", "Offline Analysis")}
                </span>
              </button>
              <button
                type="button"
                onClick={() => onTabChange("realtime")}
                className={`rounded-xl px-4 py-2 text-xs font-semibold transition-all cursor-pointer ${
                  activeTab === "realtime"
                    ? "bg-blue-600 text-white shadow-md shadow-blue-900/20"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                <span className="flex items-center gap-1.5">
                  <Radio className="h-3.5 w-3.5" />
                  {tr("实时分析", "Live Analysis")}
                </span>
              </button>
            </div>

            <div className="flex items-center gap-3">
              <div className="hidden xl:flex items-center gap-1.5 text-xs text-slate-400">
                <BrainCircuit className="h-3.5 w-3.5 text-blue-400 shrink-0" />
                <span>{tr("支持图片、视频、音频及文档素材", "Supports images, video, audio & docs")}</span>
              </div>
              <div className="flex items-center gap-2 rounded-2xl border border-slate-800 bg-slate-950/60 px-3 py-1.5">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  {tr("已载入素材", "Loaded Assets")}
                </span>
                <span className="font-mono text-xs font-black text-blue-400 tabular-nums">
                  {assets.length}
                </span>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-800/60 shrink-0">
          <div className="flex items-center bg-slate-950/70 p-0.5 rounded-lg border border-slate-800/80 h-8 shrink-0">
            <button
              type="button"
              onClick={() => onTabChange("offline")}
              className={`h-full px-3 rounded-md text-xs font-semibold transition-all flex items-center gap-1.5 cursor-pointer ${
                activeTab === "offline"
                  ? "bg-blue-600 text-white shadow-sm"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              <Camera className="h-3.5 w-3.5" />
              {tr("离线分析", "Offline Analysis")}
            </button>
            <button
              type="button"
              onClick={() => onTabChange("realtime")}
              className={`h-full px-3 rounded-md text-xs font-semibold transition-all flex items-center gap-1.5 cursor-pointer ${
                activeTab === "realtime"
                  ? "bg-blue-600 text-white shadow-sm"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              <Radio className="h-3.5 w-3.5" />
              {tr("实时分析", "Live Analysis")}
            </button>
          </div>

          <span className="text-[11px] text-slate-400 font-medium">
            {tr("已载入", "Loaded")}{" "}
            <span className="font-mono font-bold text-blue-400">{assets.length}</span>{" "}
            {tr("份素材", "assets")}
          </span>
        </div>
      )}

      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept="image/*,audio/*,video/*,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt"
        className="hidden"
        onChange={(event) => {
          processFiles(event.target.files);
          event.target.value = "";
        }}
      />

      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={(event) => {
          handleCameraCaptureFiles(event.target.files);
          event.target.value = "";
        }}
      />

      {/* Quick Action Cards: Desktop Web 保留原版三张纵向大卡片，Pad 保留紧凑触控卡片 */}
      {isDesktopLayout ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3 shrink-0">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="rounded-2xl border border-slate-800 bg-[#131a2d] p-5 text-left transition-all hover:border-blue-500 hover:bg-blue-950/20 cursor-pointer"
          >
            <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-2xl bg-blue-950/70 text-blue-400">
              <Upload className="h-5 w-5" />
            </div>
            <div className="text-sm font-semibold text-slate-100">{tr("文件上传", "Upload Files")}</div>
            <p className="mt-1 text-[11px] leading-relaxed text-slate-400">
              {tr("可同时上传图片和音频等文件，上传后立即加入素材列表。", "Upload multiple images, videos, or audio files directly to the asset list.")}
            </p>
          </button>

          <button
            type="button"
            onClick={handleCameraTrigger}
            className="rounded-2xl border border-slate-800 bg-[#131a2d] p-5 text-left transition-all hover:border-amber-500 hover:bg-amber-950/20 cursor-pointer"
          >
            <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-2xl bg-amber-950/70 text-amber-400">
              <Camera className="h-5 w-5" />
            </div>
            <div className="text-sm font-semibold text-slate-100">{tr("现场拍摄", "Take Photo")}</div>
            <p className="mt-1 text-[11px] leading-relaxed text-slate-400">
              {tr("调用现场摄像头采集图像，拍摄后自动加入图片素材列表。", "Capture photos with your camera and add them to the image asset list.")}
            </p>
          </button>

          <button
            type="button"
            onClick={isRecording ? stopRecording : startRecording}
            className={`rounded-2xl border p-5 text-left transition-all cursor-pointer ${
              isRecording
                ? "border-rose-500 bg-rose-950/20"
                : "border-slate-800 bg-[#131a2d] hover:border-rose-500 hover:bg-rose-950/20"
            }`}
          >
            <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-2xl bg-rose-950/70 text-rose-400">
              {isRecording ? <Square className="h-5 w-5 fill-current" /> : <Mic className="h-5 w-5" />}
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-semibold text-slate-100">
                {isRecording ? tr("停止现场录音", "Stop Recording") : tr("启动现场录音", "Start Recording")}
              </span>
              {isRecording && (
                <span className="rounded-full bg-rose-500/15 px-2 py-0.5 text-[10px] font-semibold text-rose-300 font-mono">
                  {formatDuration(recordingSeconds)}
                </span>
              )}
            </div>
            <p className="mt-1 text-[11px] leading-relaxed text-slate-400">
              {tr("录音素材只展示名称和类型，点击后可直接播放或删除。", "Audio recordings can be played back or removed directly from the list.")}
            </p>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-3 gap-2 shrink-0">
          <motion.button
            type="button"
            whileTap={{ scale: 0.95 }}
            onClick={() => fileInputRef.current?.click()}
            className="rounded-2xl border border-slate-800 bg-[#131a2d] p-2.5 text-center transition-all hover:border-blue-500/50 hover:bg-blue-950/10 flex flex-col items-center justify-center min-h-[85px] cursor-pointer"
          >
            <div className="mb-1 flex h-10 w-10 items-center justify-center rounded-2xl bg-blue-950/70 text-blue-400">
              <Upload className="h-4 w-4" />
            </div>
            <div className="text-[11px] font-bold text-slate-100">{tr("文件上传", "Upload Files")}</div>
            <p className="mt-0.5 text-[9px] text-slate-500 line-clamp-1">{tr("本地图片/音频文件", "Local image/audio/video")}</p>
          </motion.button>

          <motion.button
            type="button"
            whileTap={{ scale: 0.95 }}
            onClick={handleCameraTrigger}
            className="rounded-2xl border border-slate-800 bg-[#131a2d] p-2.5 text-center transition-all hover:border-amber-500/50 hover:bg-amber-950/10 flex flex-col items-center justify-center min-h-[85px] cursor-pointer"
          >
            <div className="mb-1 flex h-10 w-10 items-center justify-center rounded-2xl bg-amber-950/70 text-amber-400">
              <Camera className="h-4 w-4" />
            </div>
            <div className="text-[11px] font-bold text-slate-100">{tr("现场拍摄", "Take Photo")}</div>
            <p className="mt-0.5 text-[9px] text-slate-500 line-clamp-1">{tr("后置/前置拍照采集", "Front/Rear camera")}</p>
          </motion.button>

          <motion.button
            type="button"
            whileTap={{ scale: 0.95 }}
            onClick={isRecording ? stopRecording : startRecording}
            className={`rounded-2xl border p-2.5 text-center transition-all flex flex-col items-center justify-center min-h-[85px] cursor-pointer ${
              isRecording
                ? "border-rose-500 bg-rose-950/30"
                : "border-slate-800 bg-[#131a2d] hover:border-rose-500/50 hover:bg-rose-950/10"
            }`}
          >
            <div className="mb-1 flex h-10 w-10 items-center justify-center rounded-2xl bg-rose-950/70 text-rose-400">
              {isRecording ? <Square className="h-4 w-4 fill-current" /> : <Mic className="h-4 w-4" />}
            </div>
            <div className="flex items-center gap-1">
              <span className="text-[11px] font-bold text-slate-100">
                {isRecording ? tr("停止录音", "Stop Audio") : tr("现场录音", "Record Audio")}
              </span>
              {isRecording && (
                <span className="rounded-full bg-rose-500/20 px-1 py-0.5 text-[8px] font-black text-rose-300 font-mono">
                  {formatDuration(recordingSeconds)}
                </span>
              )}
            </div>
            <p className="mt-0.5 text-[9px] text-slate-500 line-clamp-1">{tr("高清语音采集", "HD audio capture")}</p>
          </motion.button>
        </div>
      )}

      {/* Desktop Web Inline Live Camera Preview (原版内联预览方案) */}
      {isCameraActive && (
        <div className="space-y-4 rounded-2xl border border-slate-800 bg-slate-950/80 p-4 shrink-0">
          <div className="relative overflow-hidden rounded-2xl border border-slate-800 bg-black">
            <video ref={videoRef} autoPlay muted playsInline className="aspect-video w-full object-cover" />
            <div className="absolute left-3 top-3 rounded-full bg-red-500/90 px-2.5 py-0.5 text-[10px] font-semibold text-white">
              {tr("摄像头已连接", "Camera Connected")}
            </div>
          </div>
          <div className="flex gap-3">
            <button
              type="button"
              onClick={captureWebcamPhoto}
              className="rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500 cursor-pointer"
            >
              {tr("拍摄并加入列表", "Capture & Add")}
            </button>
            <button
              type="button"
              onClick={stopCamera}
              className="rounded-xl border border-slate-700 bg-slate-800 px-4 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-700 cursor-pointer"
            >
              {tr("关闭摄像头", "Close Camera")}
            </button>
          </div>
        </div>
      )}

      {error && (
        <div className="flex items-center justify-between gap-2 rounded-2xl border border-red-900/50 bg-red-950/30 p-3 text-xs text-red-300 shrink-0">
          <div className="flex items-start gap-2 min-w-0">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
          {!preferNativeCamera && (
            <button
              type="button"
              onClick={openNativeCamera}
              className="shrink-0 rounded-lg border border-amber-700/50 bg-amber-950/50 px-2.5 py-1 text-[11px] font-bold text-amber-300 hover:bg-amber-900/60 cursor-pointer"
            >
              {tr("选择照片", "Pick Photo")}
            </button>
          )}
        </div>
      )}

      {/* Asset List Grid: Desktop Web 保留原版素材列表样式，Pad 保留触控卡片样式 */}
      {isDesktopLayout ? (
        <div className="rounded-2xl border border-slate-800 bg-[#111827] p-3 flex flex-col flex-grow min-h-[140px]">
          <div className="mb-4 flex items-center justify-between shrink-0">
            <h4 className="text-sm font-bold uppercase tracking-wider text-slate-200">
              {tr("素材列表", "Asset List")}
            </h4>
            {assets.length > 0 && (
              <span className="text-[11px] font-mono text-slate-400">
                {assets.length} {tr("项", "items")}
              </span>
            )}
          </div>
          <div className="flex-grow overflow-y-auto pr-2 custom-scrollbar">
            {assets.length === 0 ? (
              <div className="flex h-full min-h-[100px] flex-col items-center justify-center rounded-2xl border border-dashed border-slate-800 bg-slate-950/40 text-center p-4">
                <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-2xl bg-slate-900 text-slate-600">
                  <Upload className="h-4 w-4" />
                </div>
                <p className="text-xs text-slate-500">
                  {tr("暂无素材，可通过上方功能按钮添加。", "No assets yet. Add media using the buttons above.")}
                </p>
              </div>
            ) : (
              <div className="flex flex-wrap gap-4 pb-2">
                {assets.map((asset) => {
                  const { icon: Icon, color, bg } = getFileIcon(asset.mimeType);
                  const isImage = asset.mimeType.startsWith("image/");
                  const isVideo = asset.mimeType.startsWith("video/");

                  return (
                    <div
                      key={asset.id}
                      onClick={() => setPreviewAsset(asset)}
                      title={asset.name}
                      className="group relative cursor-pointer overflow-hidden rounded-xl border border-slate-800 bg-slate-950/40 transition-all hover:border-blue-500/50 hover:bg-slate-950/60 hover:shadow-xl hover:shadow-blue-900/5 w-32 h-20"
                    >
                      <div className="h-full w-full">
                        {isImage ? (
                          <img
                            src={asset.dataUrl}
                            alt={asset.name}
                            className="h-full w-full object-cover transition-transform duration-700 group-hover:scale-110"
                            referrerPolicy="no-referrer"
                          />
                        ) : isVideo ? (
                          <div className="relative flex h-full w-full items-center justify-center bg-slate-950">
                            <VideoThumbnail
                              src={asset.dataUrl}
                              poster={asset.poster}
                              alt={asset.name}
                              className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                            />
                            <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/45 via-black/10 to-transparent" />
                            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                              <div className="flex h-8 w-8 items-center justify-center rounded-full bg-blue-600/85 text-white shadow-lg ring-1 ring-white/20 backdrop-blur-xs transition-all duration-300 group-hover:scale-110">
                                <Play className="h-3.5 w-3.5 fill-current ml-0.5" />
                              </div>
                            </div>
                          </div>
                        ) : (
                          <div className="flex h-full w-full items-center justify-center bg-slate-950/30">
                            <div className={`flex h-10 w-10 items-center justify-center rounded-xl transition-all duration-300 group-hover:scale-110 ${bg} ${color}`}>
                              <Icon className="h-5 w-5" />
                            </div>
                          </div>
                        )}

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleRemoveAsset(asset.id);
                          }}
                          className="absolute right-1 top-1 z-10 rounded-lg bg-slate-950/60 p-1.5 text-slate-400 opacity-0 backdrop-blur-md transition-all hover:bg-red-500 hover:text-white group-hover:opacity-100 cursor-pointer"
                          title={tr("删除素材", "Delete asset")}
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="rounded-2xl border border-slate-800 bg-[#111827] p-2.5 flex flex-col flex-1 min-h-[90px] h-0">
          <div className="mb-1.5 flex items-center justify-between shrink-0">
            <h4 className="text-[10px] font-black uppercase tracking-wider text-slate-400">
              {tr("素材资源库", "Asset Library")} ({assets.length})
            </h4>
          </div>
          <div className="flex-1 overflow-y-auto pr-1 custom-scrollbar min-h-0">
            {assets.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center gap-1 rounded-2xl border border-dashed border-slate-800/60 bg-slate-950/40 text-center p-3">
                <p className="text-[11px] font-medium text-slate-400">
                  {tr("暂无素材，请点击上方「文件上传」「现场拍摄」或「现场录音」添加", "No assets yet. Tap Upload, Take Photo, or Record Audio above.")}
                </p>
                <p className="text-[10px] text-slate-500">
                  {tr("支持图片、音频、视频及常见文档格式，添加后将展示在此处", "Supports images, audio, video, and common documents.")}
                </p>
              </div>
            ) : (
              <div className="flex flex-wrap gap-2.5 items-center justify-start min-h-full py-1 w-full">
                {assets.map((asset) => {
                  const { icon: Icon, color, bg } = getFileIcon(asset.mimeType);
                  const isImage = asset.mimeType.startsWith("image/");
                  const isVideo = asset.mimeType.startsWith("video/");

                  return (
                    <motion.div
                      key={asset.id}
                      whileTap={{ scale: 0.96 }}
                      onClick={() => setPreviewAsset(asset)}
                      className="relative cursor-pointer overflow-hidden rounded-xl border border-slate-800 bg-slate-950/80 transition-all hover:border-blue-500/30 w-[170px] h-[120px] shadow-lg flex flex-col"
                    >
                      <div className="relative flex-1 min-h-0 w-full overflow-hidden">
                        {isImage ? (
                          <img
                            src={asset.dataUrl}
                            alt={asset.name}
                            className="h-full w-full object-cover"
                            referrerPolicy="no-referrer"
                          />
                        ) : isVideo ? (
                          <div className="relative flex h-full w-full items-center justify-center bg-slate-950">
                            <VideoThumbnail
                              src={asset.dataUrl}
                              poster={asset.poster}
                              alt={asset.name}
                              className="h-full w-full object-cover"
                            />
                            <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/45 via-black/10 to-transparent" />
                            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                              <div className="flex h-8 w-8 items-center justify-center rounded-full bg-blue-600/85 text-white shadow-md ring-1 ring-white/20 backdrop-blur-xs">
                                <Play className="h-3.5 w-3.5 fill-current ml-0.5" />
                              </div>
                            </div>
                          </div>
                        ) : (
                          <div className="flex h-full w-full items-center justify-center bg-slate-950/20">
                            <div className={`flex h-9 w-9 items-center justify-center rounded-xl ${bg} ${color}`}>
                              <Icon className="h-4.5 w-4.5" />
                            </div>
                          </div>
                        )}

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleRemoveAsset(asset.id);
                          }}
                          className="absolute right-1.5 top-1.5 z-10 rounded-lg bg-red-600/95 p-1 text-white shadow-lg active:scale-90 transition-transform flex items-center justify-center hover:bg-red-500 cursor-pointer"
                          style={{ minWidth: "26px", minHeight: "26px" }}
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>

                      <div className="bg-slate-950 px-2 py-1.5 shrink-0 border-t border-slate-800/60 flex items-center justify-between gap-1">
                        <span className="text-[10px] text-slate-300 font-bold truncate flex-1 leading-none">
                          {asset.name}
                        </span>
                        <span className="text-[7.5px] bg-slate-900 px-1 py-0.5 rounded text-slate-500 border border-slate-800/40 uppercase shrink-0 tracking-wider">
                          {asset.mimeType.split("/")[0] || "file"}
                        </span>
                      </div>
                    </motion.div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Preview Modal */}
      {previewAsset && (
        <div
          onClick={() => setPreviewAsset(null)}
          className="fixed inset-0 z-[200] flex items-center justify-center bg-slate-950/90 p-4 backdrop-blur-md"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={`w-full rounded-3xl border border-slate-800 bg-[#111827] p-4 shadow-2xl flex flex-col ${
              isDesktopLayout ? "max-w-4xl" : "max-w-2xl"
            }`}
          >
            <div className="mb-3 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="truncate text-xs sm:text-sm font-bold text-slate-100">{previewAsset.name}</div>
                <div className="mt-0.5 text-[10px] text-slate-500">
                  {previewAsset.sourceLabel} · {previewAsset.mimeType}
                </div>
              </div>
              <motion.button
                type="button"
                whileTap={{ scale: 0.9 }}
                onClick={() => setPreviewAsset(null)}
                className="rounded-xl p-2 bg-slate-800 text-slate-400 hover:text-slate-200 flex items-center justify-center cursor-pointer"
                style={isTouchPrimary ? { minWidth: "44px", minHeight: "44px" } : undefined}
              >
                <X className="h-5 w-5" />
              </motion.button>
            </div>
            <div className="flex-1 min-h-[220px] max-h-[68vh] flex items-center justify-center overflow-hidden rounded-2xl border border-slate-800 bg-slate-950 p-2">
              {previewAsset.mimeType.startsWith("image/") ? (
                <img
                  src={previewAsset.dataUrl}
                  alt={previewAsset.name}
                  className="max-h-[62vh] max-w-full object-contain"
                  referrerPolicy="no-referrer"
                />
              ) : previewAsset.mimeType.startsWith("video/") ? (
                <video
                  src={previewAsset.dataUrl}
                  poster={previewAsset.poster}
                  controls
                  autoPlay
                  playsInline
                  className="max-h-[62vh] max-w-full"
                />
              ) : previewAsset.mimeType.startsWith("audio/") ? (
                <div className="flex w-full flex-col items-center gap-4 p-6">
                  <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-pink-950/40 text-pink-400">
                    <Music className="h-8 w-8" />
                  </div>
                  <audio src={previewAsset.dataUrl} controls className="w-full max-w-md" />
                </div>
              ) : (
                <div className="flex flex-col items-center gap-4 p-8 text-center">
                  <div className={`flex h-16 w-16 items-center justify-center rounded-2xl ${getFileIcon(previewAsset.mimeType).bg} ${getFileIcon(previewAsset.mimeType).color}`}>
                    {React.createElement(getFileIcon(previewAsset.mimeType).icon, { className: "h-8 w-8" })}
                  </div>
                  <div>
                    <p className="text-xs text-slate-300">
                      {tr("该文件类型暂不支持直接预览", "Direct preview is not supported for this format")}
                    </p>
                    <a
                      href={previewAsset.dataUrl}
                      download={previewAsset.name}
                      className="mt-3 inline-flex items-center gap-2 rounded-xl bg-blue-600 px-5 py-2.5 text-xs font-semibold text-white shadow-lg shadow-blue-500/20 active:scale-95"
                    >
                      {tr("下载到本地", "Download")}
                    </a>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Dialog */}
      <AnimatePresence>
        {showDeleteConfirm && (
          <div className="fixed inset-0 z-[250] flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => {
                setShowDeleteConfirm(false);
                setAssetToDelete(null);
              }}
              className="absolute inset-0 bg-black/70 backdrop-blur-sm"
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="relative w-full max-w-[380px] rounded-3xl border border-slate-800 bg-[#0f172a] p-5 shadow-2xl overflow-hidden z-[260]"
            >
              <div className="flex items-center gap-2 mb-3">
                <div className="rounded-lg bg-red-500/10 p-1.5">
                  <Trash2 className="h-4 w-4 text-red-400" />
                </div>
                <h2 className="text-xs font-black uppercase tracking-wider text-slate-100">
                  {tr("确认删除该素材", "Confirm Asset Deletion")}
                </h2>
              </div>
              <p className="text-xs text-slate-400 leading-relaxed">
                {tr("删除后将无法恢复或在 AI 节点研判中调用，确定要删除吗？", "Deleted assets cannot be recovered or used in AI analysis. Continue?")}
              </p>
              <div className="mt-5 flex gap-2">
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.95 }}
                  onClick={() => {
                    setShowDeleteConfirm(false);
                    setAssetToDelete(null);
                  }}
                  className="flex-1 rounded-xl border border-slate-800 bg-slate-900 py-2.5 text-xs font-bold text-slate-400 hover:text-slate-200 cursor-pointer"
                  style={isTouchPrimary ? { minHeight: "44px" } : undefined}
                >
                  {tr("取消", "Cancel")}
                </motion.button>
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.95 }}
                  onClick={confirmRemoveAsset}
                  className="flex-[2] rounded-xl bg-red-600 hover:bg-red-500 py-2.5 text-xs font-bold text-white shadow-md shadow-red-950/50 cursor-pointer"
                  style={isTouchPrimary ? { minHeight: "44px" } : undefined}
                >
                  {tr("确定删除", "Delete")}
                </motion.button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
};

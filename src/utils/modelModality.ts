export interface ModalityCheckInput {
  aiMode?: string;
  modelName?: string;
  hasImage: boolean;
  hasVideo: boolean;
  hasAudio: boolean;
  hasDocument?: boolean;
  tr?: (zh: string, en: string) => string;
}

export interface ModalityCompatibilityIssue {
  severity: "error";
  message: string;
  recommendedModel: string;
}

export function getSelectedModelName(): string {
  try {
    return (
      localStorage.getItem("selected_qwen_model") ||
      localStorage.getItem("ai_model_name") ||
      "qwen4-max"
    );
  } catch {
    return "qwen4-max";
  }
}

/**
 * 校验当前大模型与素材/采集模态是否兼容。
 * 只要需要更换模型才能完整分析，即返回阻断性错误（severity: "error"），
 * 要求停下来提示用户切换模型，而不是忽略部分模态继续执行。
 */
export function evaluateModelModalityCompatibility({
  aiMode = "qwen",
  modelName = getSelectedModelName(),
  hasImage,
  hasVideo,
  hasAudio,
  hasDocument = false,
  tr = (zh) => zh,
}: ModalityCheckInput): ModalityCompatibilityIssue | null {
  if (aiMode !== "qwen") return null;
  if (!hasImage && !hasVideo && !hasAudio) return null;

  const modelLower = modelName.toLowerCase();
  const isOmni = modelLower.includes("omni");
  const isPureText = modelLower === "qwen3.5:9b";
  const modalityCount = Number(hasImage) + Number(hasVideo) + Number(hasAudio);

  if (isPureText) {
    const recommendedModel = hasAudio ? "qwen3.8-omni-flash" : "qwen4-max";
    return {
      severity: "error",
      message: tr(
        `当前模型 ${modelName} 为纯文本模型，不支持图片/视频/音频分析${hasDocument ? "（仅支持文档核验）" : ""}，已暂停执行，请切换至 ${recommendedModel} 后再继续。`,
        `Current model ${modelName} is text-only and does not support image/video/audio${hasDocument ? " (documents only)" : ""}. Execution paused — switch to ${recommendedModel} to continue.`,
      ),
      recommendedModel,
    };
  }

  if (!isOmni && hasAudio) {
    return {
      severity: "error",
      message: tr(
        `当前模型 ${modelName} 不支持音频分析，已暂停执行，请切换至 qwen3.8-omni-flash 后再继续。`,
        `Current model ${modelName} does not support audio analysis. Execution paused — switch to qwen3.8-omni-flash to continue.`,
      ),
      recommendedModel: "qwen3.8-omni-flash",
    };
  }

  if (modelLower === "qwen-omni-turbo" && modalityCount > 1) {
    return {
      severity: "error",
      message: tr(
        `当前模型 ${modelName} 单次仅支持单一模态，不支持多模态混合分析，已暂停执行，请切换至 qwen3.8-omni-flash 后再继续。`,
        `Current model ${modelName} only supports a single modality per request. Execution paused — switch to qwen3.8-omni-flash to continue.`,
      ),
      recommendedModel: "qwen3.8-omni-flash",
    };
  }

  return null;
}

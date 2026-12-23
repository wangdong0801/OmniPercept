import React, { createContext, useContext, useState, useEffect, useCallback, useMemo, startTransition } from "react";

export type AppLanguage = "zh" | "en";

interface I18nContextValue {
  lang: AppLanguage;
  setLang: (lang: AppLanguage) => void;
  toggleLang: () => void;
  /**
   * Inline bilingual helper: returns `zh` when lang === "zh", `en` when lang === "en".
   */
  tr: (zh: string, en: string) => string;
}

const STORAGE_KEY = "app_language";

const I18nContext = createContext<I18nContextValue>({
  lang: "zh",
  setLang: () => {},
  toggleLang: () => {},
  tr: (zh) => zh,
});

export const LanguageProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [lang, setLangState] = useState<AppLanguage>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      return saved === "en" ? "en" : "zh";
    } catch {
      return "zh";
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, lang);
    } catch {
      // ignore storage errors
    }
    if (typeof document !== "undefined") {
      document.documentElement.lang = lang === "en" ? "en" : "zh-CN";
    }
  }, [lang]);

  const setLang = useCallback((next: AppLanguage) => {
    startTransition(() => {
      setLangState(next);
    });
  }, []);

  const toggleLang = useCallback(() => {
    startTransition(() => {
      setLangState((prev) => (prev === "zh" ? "en" : "zh"));
    });
  }, []);

  const tr = useCallback(
    (zh: string, en: string) => (lang === "en" ? en : zh),
    [lang]
  );

  const contextValue = useMemo(
    () => ({ lang, setLang, toggleLang, tr }),
    [lang, setLang, toggleLang, tr]
  );

  return (
    <I18nContext.Provider value={contextValue}>
      {children}
    </I18nContext.Provider>
  );
};

export function useI18n(): I18nContextValue {
  return useContext(I18nContext);
}

const TEMPLATE_EN_MAP: Record<string, { name: string; description: string }> = {
  "dezhou-6s-site-inspection": {
    name: "6S All-in-One Inspection · Plant-Wide Issue Detection",
    description: "Full coverage (factory scale calibration + visual Few-shot reference): outputs 6S standard basis, 5-grade / 0–100% deviation score, and concise 3-line verdict.",
  },
  "dezhou-6s-baseline-diff": {
    name: "6S Baseline Diff Comparison · Standard vs. Live Photo",
    description: "Built-in workshop station qualified baseline images (or upload 2 custom images for 1-to-1 comparison) to catch misplaced pallets and zone boundary issues.",
  },
  "dezhou-6s-seiton-order": {
    name: "6S Focus ① · Set in Order (Crates / Pallets / Packaging)",
    description: "Specialized Seiton check with high-density pallet references: distinguishes neat wall-aligned pallets (Pass) from stray floor crates and messy stacks (Fail).",
  },
  "dezhou-6s-seiso-cleaning": {
    name: "6S Focus ② · Shine & Sustain (Cobwebs / Trash / Personal Items)",
    description: "Specialized Seiso & Shitsuke check: grades minor stray debris (Grade 2 Pass) vs. accumulated trash, cobwebs, or misplaced personal items (Grade 4 Fail).",
  },
  "dezhou-6s-safety-channel": {
    name: "6S Focus ③ · Fire & Evacuation (Blocked Aisles / Exit Lights)",
    description: "Fire & emergency safety redline inspection: detects blocked evacuation aisles, dimmed or fallen exit signs, and fire extinguisher violations.",
  },
  "dezhou-6s-chemical-msds": {
    name: "6S Focus ④ · Hazmat Compliance (Secondary Containment & MSDS)",
    description: "Specialized hazardous materials audit: checks Safety-31 compliance, secondary containment trays, MSDS postings, and 5-grade deviation scoring.",
  },
  "scene-description": {
    name: "Scene Overview · Environment & Spatial Details",
    description: "Key focus: venue type, spatial layout, core equipment/object distribution, lighting conditions, and site status summary.",
  },
  "person-attribute-action": {
    name: "Personnel Analysis · Attire, Gear & Behavior",
    description: "Key focus: person count & positions, clothing/footwear, headgear, body posture, actions, and handheld items.",
  },
  "object-helmet-detection": {
    name: "Object Detection · Hard Hat Compliance Audit",
    description: "Key focus: hard hat count, color classification, worn vs. placed status, proper fit, and non-compliant personnel location.",
  },
  "gas-meter-photo1": {
    name: "Gas Meter · Digital Reading & Pipeline Tightness",
    description: "Key focus: digital gas meter OCR reading, pressure gauge value, and methane concentration correlation.",
  },
  "gas-meter-photo2": {
    name: "Gas Meter · Pressure Recheck & Leak Assessment",
    description: "Key focus: digital gas meter verification, pressure gauge reading, and multi-source leak risk analysis.",
  },
  "motor1-photo1": {
    name: "Motor 1 · Mechanical Appearance & Status Vision Check",
    description: "Key focus: inspect motor housing, operating status, vibration, and overheating signs.",
  },
  "motor1-video": {
    name: "Motor 1 · Dynamic Motion & Acoustic Multimodal Diagnosis",
    description: "Key focus: evaluate motor running motion and acoustic spectrum for abnormal noise.",
  },
  "motor1-photo2": {
    name: "Motor 1 · Floor Oil & Water Leakage Check",
    description: "Key focus: detect oil stains, coolant drips, or water pooling around motor base.",
  },
  "motor2-photo1": {
    name: "Motor 2 · Mechanical Appearance & Status Vision Check",
    description: "Key focus: inspect motor housing, operating status, vibration, and overheating signs.",
  },
  "motor2-photo2": {
    name: "Motor 2 · Floor Oil & Water Leakage Check",
    description: "Key focus: detect oil stains, coolant drips, or water pooling around motor base.",
  },
  "motor3-photo1": {
    name: "Motor 3 · Mechanical Appearance & Status Vision Check",
    description: "Key focus: inspect motor housing, operating status, vibration, and overheating signs.",
  },
  "motor3-photo2": {
    name: "Motor 3 · Floor Oil & Water Leakage Check",
    description: "Key focus: detect oil stains, coolant drips, or water pooling around motor base.",
  },
  "cabinet-photo1": {
    name: "Power Cabinet · Door Closure & Seal Check",
    description: "Key focus: verify electrical cabinet doors are properly closed and latched.",
  },
  "cabinet-photo2": {
    name: "Power Cabinet · Power Indicator & Alarm Light Check",
    description: "Key focus: verify green power LED is on and alarm light is not triggered.",
  },
  "factory-hazard": {
    name: "Aisle Obstruction & Environmental Hazard Scan",
    description: "Detects blocked yellow-line safety aisles, debris piles, oil/water spills, and tripping or slipping hazards.",
  },
  "factory-ppe": {
    name: "PPE Personal Protective Equipment Compliance",
    description: "Verifies workers wear hard hats, anti-static uniforms, masks, safety goggles, and insulated gloves.",
  },
};

const RESOURCE_LABEL_EN_MAP: Record<string, string> = {
  "德洲五金 6S 图文对照基准库（Few-shot）": "6S Visual Few-shot Reference Library",
  "德洲车间点位 6S 合格基准图库（Baseline）": "6S Station Qualified Baseline Library",
  "6S 整顿定置图文对照基准库": "6S Set-in-Order Visual Baseline",
  "6S 清扫素养图文对照基准库": "6S Shine & Sustain Visual Baseline",
  "6S 消防疏散图文对照基准库": "6S Fire & Evacuation Visual Baseline",
  "6S 危化品与 MSDS 图文对照基准库": "6S Hazmat & MSDS Visual Baseline",
  "燃气表与压力表标准对照图谱库": "Gas & Pressure Gauge Reference Library",
  "电机外观与机械状态图谱库": "Motor Mechanical Vision Library",
  "电机声纹与异常振音频谱库": "Motor Acoustic Spectrum Library",
  "地面液体渗漏图谱库": "Floor Leakage Vision Library",
  "配电柜结构安全图谱库": "Power Cabinet Structure Library",
  "控制柜指示灯标定特征库": "Cabinet LED Indicator Library",
  "通道安全与物理隐患图谱样本库": "Aisle Safety & Hazard Library",
  "PPE 个人防护规范比对样本库": "PPE Compliance Reference Library",
  "通用场景语义理解对照图谱库": "General Scene Reference Library",
  "人物着装与作业动作标准图谱库": "Personnel Attire & Action Library",
  "安全帽多色系与规范佩戴样本库": "Hard Hat Compliance Library",
  "6S 规则匹配引擎": "6S Rule Matching Engine",
  "德洲 6S 综合现场检查 Agent（单模版）": "6S Plant-Wide Inspection Agent",
  "AI 引擎": "AI Engine",
};

const NODE_NAME_EN_MAP: Record<string, string> = {
  "标准样本库加载": "Standard Sample Library",
  "6S 规则匹配": "6S Rule Matching",
  "决策智能体": "Decision Agent",
  "通用研判节点": "General Analysis Node",
  "实时流接入节点": "Live Stream Ingestion",
  "视觉异常特征检测": "Visual Anomaly Detection",
  "声学频谱分析": "Acoustic Spectrum Analysis",
  "多模态特征融合": "Multimodal Feature Fusion",
  "安全隐患综合研判": "Safety Hazard Assessment",
  "仪表数显 OCR 识别算子": "Meter Digital OCR Operator",
  "指针偏角量程换算工具": "Pointer Gauge Conversion Tool",
  "甲烷传感器多源关联比对算子": "Methane Sensor Correlation",
  "电机运转多模态视觉算子": "Motor Multimodal Vision Operator",
  "视频动态帧识别算子": "Dynamic Video Frame Operator",
  "短时傅里叶声纹分析工具": "STFT Acoustic Analysis Tool",
  "地面反光与油污识别算子": "Floor Oil & Water Detection",
  "柜门边缘接缝检测算子": "Cabinet Door Seam Inspection",
  "LED 状态灯多光谱识别算子": "LED Status Light Recognition",
  "多维危险源定界与定位": "Multi-Dimensional Hazard Locating",
  "劳保穿戴合规多分类比对": "PPE Compliance Classification",
  "场景环境与光照语义解析算子": "Scene & Lighting Semantic Parser",
  "画面主体与空间布局清点算子": "Object & Spatial Layout Inventory",
  "人物着装与帽饰细粒度属性算子": "Personnel Attire & Headgear Parser",
  "人体姿态与交互动作识别算子": "Posture & Action Recognition",
  "安全帽目标定界与颜色分类算子": "Hard Hat Detection & Color Classifier",
  "安全帽规范佩戴与人员比对算子": "Hard Hat Wearing Compliance Check",
};

const NODE_ROLE_EN_MAP: Record<string, string> = {
  "执行图像特征库匹配": "Match against visual feature baseline library",
  "执行声学指纹比对": "Compare against acoustic fingerprint baseline",
  "执行专业认知研判": "Execute specialized cognitive reasoning",
  "汇总分析并输出结论": "Synthesize findings and output verdict",
  "执行默认分析流程": "Execute default analysis pipeline",
  "加载德洲 6S 图文对照基准库": "Load 6S visual Few-shot reference library",
  "按现场画面自动匹配对应 6S 检查规则与条款": "Auto-match applicable 6S inspection rules from site image",
  "按画面场景自动匹配《6S 现场检查标准清单》对应规则": "Auto-match rules from 6S Site Inspection Checklist",
  "量化评估与输出规范结论": "Quantify deviation score and generate verdict",
};

const RULE_TAG_EN_MAP: Record<string, string> = {
  "整顿定置与物料摆放": "Set in Order & Placement",
  "清扫卫生与素养规范": "Shine & Sustain",
  "通道安全与消防红线": "Aisle & Fire Safety",
  "6S 现场合规复核": "6S Compliance Review",
  "6S 综合规则匹配": "6S Comprehensive Rules",
};

export function localizeTemplateName(lang: AppLanguage, id: string, fallback: string): string {
  if (lang !== "en") return fallback;
  return TEMPLATE_EN_MAP[id]?.name || fallback;
}

export function localizeTemplateDesc(lang: AppLanguage, id: string, fallback: string): string {
  if (lang !== "en") return fallback;
  return TEMPLATE_EN_MAP[id]?.description || fallback;
}

export function localizeResourceLabel(lang: AppLanguage, label: string): string {
  if (lang !== "en") return label;
  const hitMatch = label.match(/^命中\s*(\d+)\s*项规则$/);
  if (hitMatch) {
    const n = Number(hitMatch[1]);
    return `${n} ${n === 1 ? "rule" : "rules"} matched`;
  }
  return RESOURCE_LABEL_EN_MAP[label] || NODE_NAME_EN_MAP[label] || label;
}

export function localizeNodeName(lang: AppLanguage, nodeName: string): string {
  if (lang !== "en") return nodeName;
  return NODE_NAME_EN_MAP[nodeName] || RESOURCE_LABEL_EN_MAP[nodeName] || nodeName;
}

export function localizeNodeStatusLabel(lang: AppLanguage, statusLabel?: string): string {
  if (!statusLabel) return lang === "en" ? "Completed" : "已完成";
  if (lang !== "en") return statusLabel;
  const matched = statusLabel.match(/^已匹配\s*(\d+)\s*项$/);
  if (matched) {
    const n = Number(matched[1]);
    return `Matched ${n} ${n === 1 ? "item" : "items"}`;
  }
  if (statusLabel === "已完成") return "Completed";
  if (statusLabel === "执行中...") return "Running...";
  if (statusLabel === "待执行") return "Pending";
  if (statusLabel === "异常") return "Error";
  return statusLabel;
}

export function localizeNodeRole(lang: AppLanguage, role: string): string {
  if (lang !== "en") return role;
  return NODE_ROLE_EN_MAP[role] || role;
}

export function localizeRuleTag(lang: AppLanguage, tag: string): string {
  if (lang !== "en") return tag;
  return RULE_TAG_EN_MAP[tag] || tag;
}

export function localizeNodeSummary(lang: AppLanguage, summary: string): string {
  if (lang !== "en" || !summary) return summary;
  if (summary === "已加载《6S 现场检查标准清单》及德洲实景对照样本基准。") {
    return "Loaded the 6S Site Inspection Checklist and visual reference baselines.";
  }
  if (summary === "已完成量化评估并输出 6S 规范判定结论。") {
    return "Completed quantitative deviation scoring and generated the 6S inspection verdict.";
  }
  const autoMatch = summary.match(/^已针对当前现场画面自动匹配\s*(\d+)\s*项\s*6S\s*检查规则[（(](.+)[）)]。?$/);
  if (autoMatch) {
    const n = Number(autoMatch[1]);
    const tags = autoMatch[2]
      .split(/[、,，]/)
      .map((t) => localizeRuleTag("en", t.trim()))
      .join(", ");
    return `Auto-matched ${n} 6S inspection ${n === 1 ? "rule" : "rules"} for current site view (${tags}).`;
  }
  const quantMatch = summary.match(/^量化评估现场偏离度\s*(\d+)%[（(](.+?)[）)]，输出规范判定结论[：:]\s*(.+?)[。.]?$/);
  if (quantMatch) {
    const score = Number(quantMatch[1]);
    const verdict = quantMatch[3].includes("不合格") ? "Fail" : "Pass";
    const grade = score <= 20 ? 1 : score <= 40 ? 2 : score <= 60 ? 3 : score <= 80 ? 4 : 5;
    return `Quantified site deviation at ${score}% (${localizeSixSGradeLabel("en", grade, quantMatch[2])}); verdict: ${verdict}.`;
  }
  return summary;
}

export function getRiskLevelTier(riskLevel?: string): "high" | "medium" | "low" {
  const s = String(riskLevel || "").trim();
  if (s.startsWith("高") || /^high/i.test(s) || s.includes("5级")) return "high";
  if (s.startsWith("中") || /^med/i.test(s) || s.includes("4级")) return "medium";
  return "low";
}

export function localizeRiskLevel(lang: AppLanguage, riskLevel: string): string {
  const s = String(riskLevel || "").trim();
  if (lang !== "en") return s;
  if (!s) return "Auto";
  if (s === "高") return "High";
  if (s === "中") return "Medium";
  if (s === "低") return "Low";
  if (s.startsWith("高") || /^high/i.test(s)) {
    if (s.includes("5级") || s.includes("红线")) return "High (Grade 5 Safety Redline)";
    return "High";
  }
  if (s.startsWith("中") || /^med/i.test(s)) {
    if (s.includes("4级") || s.includes("不符合")) return "Medium (Grade 4 Non-Compliant)";
    return "Medium";
  }
  if (s.startsWith("低") || /^low/i.test(s)) {
    if (s.includes("1-3级") || s.includes("合格")) return "Low (Grade 1–3 Compliant)";
    return "Low";
  }
  return s;
}

export function localizeSixSGradeLabel(lang: AppLanguage, grade: number, fallback: string): string {
  if (lang !== "en") return fallback;
  switch (grade) {
    case 1:
      return "Grade 1 · Clean & Compliant";
    case 2:
      return "Grade 2 · Minor Imperfection";
    case 3:
      return "Grade 3 · Mild Boundary";
    case 4:
      return "Grade 4 · Non-Compliant";
    case 5:
      return "Grade 5 · Severe / Safety Redline";
    default:
      return fallback;
  }
}

export function localizeTemplateCategory(lang: AppLanguage, category: string): string {
  const trimmed = (category || "").trim();
  if (lang !== "en") return trimmed;
  switch (trimmed) {
    case "6S 现场巡检":
      return "6S Inspection";
    case "工业设备巡检":
      return "Equipment Patrol";
    case "安全与通用视觉":
      return "Safety & Vision";
    case "其他自定义":
      return "Custom";
    default:
      return trimmed;
  }
}

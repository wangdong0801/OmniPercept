import React, { useState, useRef, useEffect, useMemo } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  Settings,
  Layers,
  Bot,
  Zap,
  Database,
  Plus,
  Trash2,
  Edit3,
  Save,
  Undo,
  Check,
  PlusCircle,
  FolderOpen,
  HelpCircle,
  Eye,
  Sliders,
  Play,
  ArrowRight,
  Info,
  X,
  Activity,
  Camera,
  Mic,
  Volume2,
  Wrench,
  Workflow,
  Upload,
  Download,
  FileJson,
  AlertCircle,
  GripVertical,
  Search,
  Tag
} from "lucide-react";
import {
  AgentConfig,
  SkillConfig,
  SampleLibrary,
  AnalysisTemplate,
  SampleItem,
  WorkflowNode
} from "../types";
import {
  getStoredConfig,
  saveAgents,
  saveSkills,
  saveSampleLibraries,
  saveTemplates,
  DEFAULT_TEMPLATE_CATEGORIES,
  inferTemplateCategory,
  getOrderedTemplateCategories
} from "../lib/configStore";
import { useI18n, localizeTemplateName, localizeTemplateDesc, localizeResourceLabel, localizeTemplateCategory } from "../lib/i18n";
import { resolvePublicAssetUrl } from "../lib/assetUrl";

interface OpsWorkbenchProps {
  onConfigChanged: () => void;
}

export const OpsWorkbench: React.FC<OpsWorkbenchProps> = ({ onConfigChanged }) => {
  const { lang, tr } = useI18n();
  // Load configuration from local store
  const [configs, setConfigs] = useState(getStoredConfig());
  const [activeSubTab, setActiveSubTab] = useState<"templates" | "libraries" | "agents" | "skills">("templates");

  // State for previewing sample
  const [previewSample, setPreviewSample] = useState<SampleItem | null>(null);

  // Notifications
  const [notification, setNotification] = useState<string | null>(null);

  // Custom Delete Confirmation state
  const [deleteConfirm, setDeleteConfirm] = useState<{
    isOpen: boolean;
    type: "template" | "library" | "agent" | "skill" | "sampleItem" | null;
    id: string;
    name: string;
  }>({
    isOpen: false,
    type: null,
    id: "",
    name: "",
  });

  // Upload / Import Template Modal state
  const [showImportModal, setShowImportModal] = useState<boolean>(false);
  const [draggingTemplateId, setDraggingTemplateId] = useState<string | null>(null);
  const [editingOrderTemplateId, setEditingOrderTemplateId] = useState<string | null>(null);
  const [orderInputValue, setOrderInputValue] = useState<string>("");
  const cancelOrderEditRef = useRef<boolean>(false);
  const [selectedTemplateCategory, setSelectedTemplateCategory] = useState<string>("all");
  const [templateSearchTerm, setTemplateSearchTerm] = useState<string>("");
  const [templateTypeFilter, setTemplateTypeFilter] = useState<"all" | "image" | "video" | "multimodal" | "audio">("all");
  const [importCategoryOverride, setImportCategoryOverride] = useState<string>("");
  const [importOrderInput, setImportOrderInput] = useState<string>("");
  const draggingTemplateIdRef = useRef<string | null>(null);
  const dragGhostRef = useRef<HTMLDivElement | null>(null);
  const dragInitialPosRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const dragCleanupRef = useRef<(() => void) | null>(null);
  const templatesOrderRef = useRef<AnalysisTemplate[]>(configs.templates);

  const agentsById = useMemo(
    () => new Map(configs.agents.map((a) => [a.id, a])),
    [configs.agents]
  );
  const samplesById = useMemo(
    () => new Map(configs.samples.map((l) => [l.id, l])),
    [configs.samples]
  );

  const templateCategories = useMemo(
    () => getOrderedTemplateCategories(configs.templates),
    [configs.templates]
  );

  const allCategorySuggestions = useMemo(() => {
    const set = new Set<string>([...DEFAULT_TEMPLATE_CATEGORIES, ...templateCategories]);
    return Array.from(set);
  }, [templateCategories]);

  const templateCategoryCounts = useMemo(() => {
    const counts = new Map<string, number>();
    configs.templates.forEach((t) => {
      const cat = inferTemplateCategory(t);
      counts.set(cat, (counts.get(cat) || 0) + 1);
    });
    return counts;
  }, [configs.templates]);

  const templateGlobalIndexMap = useMemo(() => {
    const map = new Map<string, number>();
    configs.templates.forEach((t, idx) => map.set(t.id, idx));
    return map;
  }, [configs.templates]);

  const filteredTemplates = useMemo(() => {
    const keyword = templateSearchTerm.trim().toLowerCase();
    return configs.templates.filter((tmpl) => {
      const cat = inferTemplateCategory(tmpl);
      if (selectedTemplateCategory !== "all" && cat !== selectedTemplateCategory) {
        return false;
      }
      if (templateTypeFilter !== "all" && tmpl.type !== templateTypeFilter) {
        return false;
      }
      if (!keyword) return true;
      const agentName = agentsById.get(tmpl.agentId)?.name || "";
      const sampleName = tmpl.sampleLibraryId ? samplesById.get(tmpl.sampleLibraryId)?.name || "" : "";
      const localizedName = localizeTemplateName(lang, tmpl.id, tmpl.name);
      const localizedDesc = localizeTemplateDesc(lang, tmpl.id, tmpl.description);
      const localizedCat = localizeTemplateCategory(lang, cat);
      return (
        tmpl.name.toLowerCase().includes(keyword) ||
        tmpl.description.toLowerCase().includes(keyword) ||
        localizedName.toLowerCase().includes(keyword) ||
        localizedDesc.toLowerCase().includes(keyword) ||
        cat.toLowerCase().includes(keyword) ||
        localizedCat.toLowerCase().includes(keyword) ||
        agentName.toLowerCase().includes(keyword) ||
        sampleName.toLowerCase().includes(keyword)
      );
    });
  }, [configs.templates, selectedTemplateCategory, templateTypeFilter, templateSearchTerm, agentsById, samplesById, lang]);

  useEffect(() => {
    if (selectedTemplateCategory !== "all" && !templateCategories.includes(selectedTemplateCategory)) {
      setSelectedTemplateCategory("all");
    }
  }, [selectedTemplateCategory, templateCategories]);

  useEffect(() => {
    templatesOrderRef.current = configs.templates;
  }, [configs.templates]);

  useEffect(() => {
    return () => {
      dragCleanupRef.current?.();
    };
  }, []);

  const commitTemplateOrder = (nextTemplates: AnalysisTemplate[], toastMsg?: string) => {
    localStorage.setItem("ultron_templates_custom_order", "true");
    saveTemplates(nextTemplates);
    setConfigs(prev => ({ ...prev, templates: nextTemplates }));
    onConfigChanged();
    if (toastMsg) triggerNotification(toastMsg);
  };

  const handleStartEditOrder = (templateId: string, currentIndex: number) => {
    cancelOrderEditRef.current = false;
    setEditingOrderTemplateId(templateId);
    setOrderInputValue(String(currentIndex + 1));
  };

  const handleCommitOrderInput = (templateId: string) => {
    if (cancelOrderEditRef.current) {
      cancelOrderEditRef.current = false;
      setEditingOrderTemplateId(null);
      return;
    }
    const raw = orderInputValue.trim();
    setEditingOrderTemplateId(null);
    if (!raw) return;

    const parsed = parseInt(raw, 10);
    const currentList = [...templatesOrderRef.current];
    if (Number.isNaN(parsed) || currentList.length <= 1) return;

    const fromIdx = currentList.findIndex(t => t.id === templateId);
    if (fromIdx === -1) return;

    const clampedPos = Math.max(1, Math.min(currentList.length, parsed));
    const toIdx = clampedPos - 1;
    if (toIdx === fromIdx) return;

    const [moved] = currentList.splice(fromIdx, 1);
    currentList.splice(toIdx, 0, moved);
    templatesOrderRef.current = currentList;
    commitTemplateOrder(currentList);
  };

  // Pointer-based touch & mouse drag-and-drop reordering (GPU transform + rAF, zero React re-renders while moving)
  const handleStartTemplateDrag = (e: React.PointerEvent, templateId: string) => {
    e.preventDefault();
    e.stopPropagation();

    dragCleanupRef.current?.();

    const startX = e.clientX;
    const startY = e.clientY;
    dragInitialPosRef.current = { x: startX, y: startY };
    draggingTemplateIdRef.current = templateId;
    setDraggingTemplateId(templateId);

    // Find nearest vertically scrollable container for smooth edge auto-scrolling
    let scrollParent: HTMLElement | null = e.currentTarget instanceof HTMLElement ? e.currentTarget.parentElement : null;
    while (scrollParent) {
      const style = window.getComputedStyle(scrollParent);
      if (/(auto|scroll)/.test(style.overflowY) && scrollParent.scrollHeight > scrollParent.clientHeight) {
        break;
      }
      scrollParent = scrollParent.parentElement;
    }

    const prevUserSelect = document.body.style.userSelect;
    const prevCursor = document.body.style.cursor;
    document.body.style.userSelect = "none";
    document.body.style.cursor = "grabbing";

    let hasMoved = false;
    let isActive = true;
    let latestX = startX;
    let latestY = startY;
    let lastHitX = startX;
    let lastHitY = startY;
    let lastSwapTime = 0;
    let rafId = 0;
    const SWAP_COOLDOWN_MS = 160;

    const runFrame = () => {
      rafId = 0;
      if (!isActive) return;

      const activeId = draggingTemplateIdRef.current;
      if (!activeId) return;

      // 1. Update ghost card purely on GPU compositor thread (no React re-render, no layout thrash)
      if (dragGhostRef.current) {
        dragGhostRef.current.style.transform = `translate3d(${latestX}px, ${latestY}px, 0) translate(-50%, -50%) rotate(1.5deg) scale(1.03)`;
      }

      // 2. Smooth edge auto-scroll when dragging near top/bottom of scroll container
      let didAutoScroll = false;
      if (scrollParent) {
        const rect = scrollParent.getBoundingClientRect();
        const edgeZone = 68;
        if (latestY < rect.top + edgeZone && scrollParent.scrollTop > 0) {
          const speed = Math.ceil(((rect.top + edgeZone - latestY) / edgeZone) * 14);
          scrollParent.scrollTop -= speed;
          didAutoScroll = true;
        } else if (
          latestY > rect.bottom - edgeZone &&
          scrollParent.scrollTop + scrollParent.clientHeight < scrollParent.scrollHeight
        ) {
          const speed = Math.ceil(((latestY - (rect.bottom - edgeZone)) / edgeZone) * 14);
          scrollParent.scrollTop += speed;
          didAutoScroll = true;
        }
      }

      // 3. Throttled hit-testing with swap cooldown to prevent boundary ping-pong jitter
      const now = performance.now();
      const movedEnough =
        didAutoScroll ||
        Math.abs(latestX - lastHitX) >= 4 ||
        Math.abs(latestY - lastHitY) >= 4;

      if (movedEnough && now - lastSwapTime >= SWAP_COOLDOWN_MS) {
        lastHitX = latestX;
        lastHitY = latestY;

        const elements = document.elementsFromPoint(latestX, latestY);
        const targetCard = elements.find(
          (el) => el instanceof HTMLElement && el.dataset.templateCardId
        ) as HTMLElement | undefined;

        const targetId = targetCard?.dataset.templateCardId;
        if (targetId && targetId !== activeId) {
          const currentList = [...templatesOrderRef.current];
          const fromIdx = currentList.findIndex(t => t.id === activeId);
          const toIdx = currentList.findIndex(t => t.id === targetId);
          if (fromIdx !== -1 && toIdx !== -1 && fromIdx !== toIdx) {
            const [moved] = currentList.splice(fromIdx, 1);
            currentList.splice(toIdx, 0, moved);
            hasMoved = true;
            lastSwapTime = now;
            templatesOrderRef.current = currentList;
            setConfigs(prev => ({ ...prev, templates: currentList }));
          }
        }
      }

      if (didAutoScroll && isActive && !rafId) {
        rafId = window.requestAnimationFrame(runFrame);
      }
    };

    const scheduleFrame = () => {
      if (!rafId && isActive) {
        rafId = window.requestAnimationFrame(runFrame);
      }
    };

    const handlePointerMove = (moveEvent: PointerEvent) => {
      latestX = moveEvent.clientX;
      latestY = moveEvent.clientY;
      scheduleFrame();
    };

    const cleanup = () => {
      if (!isActive) return;
      isActive = false;
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerUp);
      window.removeEventListener("pointercancel", handlePointerUp);
      document.body.style.userSelect = prevUserSelect;
      document.body.style.cursor = prevCursor;
      dragCleanupRef.current = null;
    };

    const handlePointerUp = () => {
      cleanup();

      const finalId = draggingTemplateIdRef.current;
      draggingTemplateIdRef.current = null;
      setDraggingTemplateId(null);

      if (hasMoved && finalId) {
        const finalList = templatesOrderRef.current;
        commitTemplateOrder(finalList);
      }
    };

    dragCleanupRef.current = cleanup;
    window.addEventListener("pointermove", handlePointerMove, { passive: true });
    window.addEventListener("pointerup", handlePointerUp);
    window.addEventListener("pointercancel", handlePointerUp);
  };
  const [importError, setImportError] = useState<string | null>(null);
  const [importFileName, setImportFileName] = useState<string>("");
  const [parsedImportBundle, setParsedImportBundle] = useState<{
    templates: AnalysisTemplate[];
    agents: AgentConfig[];
    skills: SkillConfig[];
    samples: SampleLibrary[];
  } | null>(null);
  const templateFileInputRef = useRef<HTMLInputElement>(null);

  // Strict Upload / Import Modal state for Supporting Assets (libraries / agents / skills)
  const [assetImportType, setAssetImportType] = useState<"libraries" | "agents" | "skills" | null>(null);
  const [assetImportError, setAssetImportError] = useState<string | null>(null);
  const [assetImportFileName, setAssetImportFileName] = useState<string>("");
  const [parsedAssetItems, setParsedAssetItems] = useState<any[] | null>(null);
  const assetFileInputRef = useRef<HTMLInputElement>(null);

  const openAssetImportModal = (type: "libraries" | "agents" | "skills") => {
    setAssetImportType(type);
    setAssetImportError(null);
    setAssetImportFileName("");
    setParsedAssetItems(null);
  };

  const handleDownloadAssetExample = (type: "libraries" | "agents" | "skills") => {
    let payload: any;
    let fileName: string;

    if (type === "libraries") {
      fileName = "sample-library-example.json";
      payload = {
        schemaVersion: "1.0",
        assetType: "sampleLibrary",
        data: {
          id: "lib-custom-example",
          name: "安全帽标准对照样本库",
          description: "包含规范佩戴与未佩戴安全帽的现场视觉基准样本",
          type: "image",
          samples: [
            {
              id: "sample-item-001",
              name: "规范佩戴安全帽基准图",
              type: "image",
              description: "作业人员正确佩戴黄色安全帽并系紧下颌带",
              data: ""
            }
          ]
        }
      };
    } else if (type === "agents") {
      fileName = "agent-example.json";
      payload = {
        schemaVersion: "1.0",
        assetType: "agent",
        data: {
          id: "agent-custom-example",
          name: "现场安全巡检专家 Agent",
          model: "qwen4-max",
          systemInstruction: "你是一个专业的工业现场视觉巡检专家，请客观识别画面中的设备状态、安全防护佩戴合规性与潜在隐患，并给出结构化结论。",
          temperature: 0.1
        }
      };
    } else {
      fileName = "skill-example.json";
      payload = {
        schemaVersion: "1.0",
        assetType: "skill",
        data: {
          id: "skill-custom-example",
          name: "设备表计读数校验算子",
          type: "image",
          description: "精准定位压力表/数显表表盘并校验读数是否处于安全阈值内",
          customRules: "1. 定位表盘区域并提取清晰数值；\n2. 核对指针或数字是否越限；\n3. 模糊遮挡时明确标注无法确认。"
        }
      };
    }

    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  // Strict schema validator for SampleLibrary, AgentConfig, and SkillConfig JSON files
  const handleAssetFileSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !assetImportType) return;
    setAssetImportError(null);
    setAssetImportFileName(file.name);

    const expectedAssetType =
      assetImportType === "libraries"
        ? "sampleLibrary"
        : assetImportType === "agents"
          ? "agent"
          : "skill";

    const reader = new FileReader();
    reader.onload = () => {
      try {
        const raw = JSON.parse(String(reader.result || ""));
        if (!raw || typeof raw !== "object") {
          throw new Error("文件内容必须是有效的 JSON 对象或数组");
        }

        // Strict envelope check if assetType is provided
        let list: any[] = [];
        if (Array.isArray(raw)) {
          list = raw;
        } else {
          if (raw.assetType !== undefined && raw.assetType !== expectedAssetType) {
            throw new Error(`文件类型不匹配：当前页面要求 assetType 为 "${expectedAssetType}"，但文件为 "${raw.assetType}"`);
          }
          if (raw.data !== undefined) {
            list = Array.isArray(raw.data) ? raw.data : [raw.data];
          } else {
            list = [raw];
          }
        }

        if (list.length === 0) {
          throw new Error("文件中未包含任何有效数据项");
        }

        const validated: any[] = [];
        const VALID_MEDIA_TYPES = ["image", "audio", "both"];

        list.forEach((item, idx) => {
          const prefix = `第 ${idx + 1} 项`;
          if (!item || typeof item !== "object" || Array.isArray(item)) {
            throw new Error(`${prefix}必须是 JSON 对象`);
          }
          if (typeof item.name !== "string" || !item.name.trim()) {
            throw new Error(`${prefix}缺少必填字段 "name"（非空字符串）`);
          }

          if (assetImportType === "libraries") {
            if (typeof item.description !== "string" || !item.description.trim()) {
              throw new Error(`${prefix}缺少必填字段 "description"（非空字符串）`);
            }
            if (!VALID_MEDIA_TYPES.includes(item.type)) {
              throw new Error(`${prefix}字段 "type" 必须为 "image"、"audio" 或 "both"`);
            }
            if (!Array.isArray(item.samples)) {
              throw new Error(`${prefix}缺少必填字段 "samples"（必须为数组，可为空数组 []）`);
            }
            const normalizedSamples: SampleItem[] = item.samples.map((s: any, sIdx: number) => {
              if (!s || typeof s !== "object") {
                throw new Error(`${prefix}的 samples[${sIdx}] 必须是对象`);
              }
              if (typeof s.name !== "string" || !s.name.trim()) {
                throw new Error(`${prefix}的 samples[${sIdx}] 缺少必填字段 "name"`);
              }
              if (typeof s.description !== "string" || !s.description.trim()) {
                throw new Error(`${prefix}的 samples[${sIdx}] 缺少必填字段 "description"`);
              }
              if (!VALID_MEDIA_TYPES.includes(s.type)) {
                throw new Error(`${prefix}的 samples[${sIdx}] 字段 "type" 必须为 "image"、"audio" 或 "both"`);
              }
              return {
                id: typeof s.id === "string" && s.id.trim() ? s.id.trim() : `sample-${Date.now()}-${idx}-${sIdx}`,
                name: s.name.trim(),
                type: s.type,
                description: s.description.trim(),
                ...(typeof s.data === "string" ? { data: s.data } : {}),
                ...(typeof s.audioData === "string" ? { audioData: s.audioData } : {}),
              };
            });

            validated.push({
              id: typeof item.id === "string" && item.id.trim() ? item.id.trim() : `lib-import-${Date.now()}-${idx}`,
              name: item.name.trim(),
              description: item.description.trim(),
              type: item.type,
              samples: normalizedSamples,
            } as SampleLibrary);
          } else if (assetImportType === "agents") {
            if (typeof item.model !== "string" || !item.model.trim()) {
              throw new Error(`${prefix}缺少必填字段 "model"（非空字符串，如 "qwen3.7-plus"）`);
            }
            if (typeof item.systemInstruction !== "string" || !item.systemInstruction.trim()) {
              throw new Error(`${prefix}缺少必填字段 "systemInstruction"（非空系统提示词字符串）`);
            }
            if (typeof item.temperature !== "number" || Number.isNaN(item.temperature) || item.temperature < 0 || item.temperature > 2) {
              throw new Error(`${prefix}字段 "temperature" 必须是 0 ~ 2 之间的数字`);
            }
            validated.push({
              id: typeof item.id === "string" && item.id.trim() ? item.id.trim() : `agent-import-${Date.now()}-${idx}`,
              name: item.name.trim(),
              model: item.model.trim(),
              systemInstruction: item.systemInstruction.trim(),
              temperature: item.temperature,
            } as AgentConfig);
          } else {
            if (!VALID_MEDIA_TYPES.includes(item.type)) {
              throw new Error(`${prefix}字段 "type" 必须为 "image"、"audio" 或 "both"`);
            }
            if (typeof item.description !== "string" || !item.description.trim()) {
              throw new Error(`${prefix}缺少必填字段 "description"（非空字符串）`);
            }
            if (typeof item.customRules !== "string" || !item.customRules.trim()) {
              throw new Error(`${prefix}缺少必填字段 "customRules"（非空规则指令字符串）`);
            }
            validated.push({
              id: typeof item.id === "string" && item.id.trim() ? item.id.trim() : `skill-import-${Date.now()}-${idx}`,
              name: item.name.trim(),
              type: item.type,
              description: item.description.trim(),
              customRules: item.customRules.trim(),
            } as SkillConfig);
          }
        });

        setParsedAssetItems(validated);
      } catch (err: any) {
        setParsedAssetItems(null);
        setAssetImportError(err?.message || "JSON 校验失败，请严格按规范格式准备文件");
      }
    };
    reader.onerror = () => {
      setParsedAssetItems(null);
      setAssetImportError("文件读取失败，请重试");
    };
    reader.readAsText(file, "utf-8");
    e.target.value = "";
  };

  const handleConfirmAssetImport = () => {
    if (!assetImportType || !parsedAssetItems || parsedAssetItems.length === 0) return;

    if (assetImportType === "libraries") {
      const merged = [...configs.samples];
      (parsedAssetItems as SampleLibrary[]).forEach((item) => {
        const idx = merged.findIndex(x => x.id === item.id);
        if (idx >= 0) merged[idx] = item;
        else merged.unshift(item);
      });
      saveSampleLibraries(merged);
      setConfigs(prev => ({ ...prev, samples: merged }));
      triggerNotification(`成功导入并生成 ${parsedAssetItems.length} 个参考样本库！`);
    } else if (assetImportType === "agents") {
      const merged = [...configs.agents];
      (parsedAssetItems as AgentConfig[]).forEach((item) => {
        const idx = merged.findIndex(x => x.id === item.id);
        if (idx >= 0) merged[idx] = item;
        else merged.unshift(item);
      });
      saveAgents(merged);
      setConfigs(prev => ({ ...prev, agents: merged }));
      triggerNotification(`成功导入并生成 ${parsedAssetItems.length} 个智能 Agent！`);
    } else {
      const merged = [...configs.skills];
      (parsedAssetItems as SkillConfig[]).forEach((item) => {
        const idx = merged.findIndex(x => x.id === item.id);
        if (idx >= 0) merged[idx] = item;
        else merged.unshift(item);
      });
      saveSkills(merged);
      setConfigs(prev => ({ ...prev, skills: merged }));
      triggerNotification(`成功导入并生成 ${parsedAssetItems.length} 个专业 Skill！`);
    }

    onConfigChanged();
    setAssetImportType(null);
    setParsedAssetItems(null);
    setAssetImportFileName("");
    setAssetImportError(null);
  };

  // Export an existing template (bundled with its linked agent, skills, and sampleLibrary) as JSON
  const handleExportTemplate = (tmpl: AnalysisTemplate) => {
    const linkedAgent = configs.agents.find(a => a.id === tmpl.agentId) || null;
    const linkedSkills = (tmpl.skillIds || [])
      .map(sid => configs.skills.find(s => s.id === sid))
      .filter((s): s is SkillConfig => !!s);
    const linkedSampleLibrary = tmpl.sampleLibraryId
      ? configs.samples.find(l => l.id === tmpl.sampleLibraryId) || null
      : null;

    const exportedTemplate: AnalysisTemplate = {
      ...tmpl,
      category: inferTemplateCategory(tmpl),
    };

    const bundle = {
      schemaVersion: "1.0",
      exportedAt: new Date().toISOString(),
      template: exportedTemplate,
      ...(linkedAgent ? { agent: linkedAgent } : {}),
      ...(linkedSkills.length > 0 ? { skills: linkedSkills } : {}),
      ...(linkedSampleLibrary ? { sampleLibrary: linkedSampleLibrary } : {}),
    };

    const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${tmpl.id || "template"}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    triggerNotification(`已导出模板「${tmpl.name}」为 JSON 文件`);
  };

  // Download a standard example template JSON for users to edit and upload
  const handleDownloadExampleTemplate = () => {
    const exampleBundle = {
      schemaVersion: "1.0",
      template: {
        id: "custom-template-example",
        name: "自定义巡检场景示例",
        description: "分析要点：目标设备状态、异常痕迹与合规性检查",
        category: "工业设备巡检",
        type: "image",
        agentId: configs.agents[0]?.id || "agent-custom-example",
        skillIds: configs.skills[0] ? [configs.skills[0].id] : [],
        sampleLibraryId: configs.samples[0]?.id || "",
        sampleLoadRule: "all",
        icon: "Camera",
        placeholder: "请上传或拍摄现场图像进行智能研判...",
        defaultPrompt: "请对画面进行结构化分析，指出关键目标状态及潜在异常风险。"
      },
      agent: {
        id: "agent-custom-example",
        name: "自定义研判专家 Agent",
        model: "qwen4-max",
        systemInstruction: "你是一个专业的工业现场视觉巡检专家，请客观准确地输出检测结论与处置建议。",
        temperature: 0.1
      },
      skills: [
        {
          id: "skill-custom-example",
          name: "自定义规则算子",
          type: "image",
          description: "按现场标准规范执行逐项核验",
          customRules: "1. 检查目标区域完整性；\n2. 识别异常状态并给出风险等级。"
        }
      ]
    };

    const blob = new Blob([JSON.stringify(exampleBundle, null, 2)], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "analysis-template-example.json";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  // Parse uploaded JSON template file (supports bundle, single AnalysisTemplate, or array of templates)
  const handleTemplateFileSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportError(null);
    setImportFileName(file.name);

    const reader = new FileReader();
    reader.onload = () => {
      try {
        const raw = JSON.parse(String(reader.result || ""));
        const templates: AnalysisTemplate[] = [];
        const agents: AgentConfig[] = [];
        const skills: SkillConfig[] = [];
        const samples: SampleLibrary[] = [];

        const normalizeTemplate = (item: any, index: number): AnalysisTemplate => {
          if (!item || typeof item !== "object" || !item.name || typeof item.name !== "string") {
            throw new Error(`第 ${index + 1} 个模板缺少必填字段 "name"`);
          }
          return {
            id: typeof item.id === "string" && item.id.trim() ? item.id.trim() : `tmpl-import-${Date.now()}-${index}`,
            name: item.name.trim(),
            description: typeof item.description === "string" ? item.description : "",
            ...(typeof item.category === "string" && item.category.trim() ? { category: item.category.trim() } : {}),
            type: (["image", "video", "audio", "multimodal"].includes(item.type) ? item.type : "image") as AnalysisTemplate["type"],
            agentId: typeof item.agentId === "string" ? item.agentId : (configs.agents[0]?.id || ""),
            skillIds: Array.isArray(item.skillIds) ? item.skillIds.filter((s: any) => typeof s === "string") : [],
            sampleLibraryId: typeof item.sampleLibraryId === "string" ? item.sampleLibraryId : "",
            sampleLoadRule: ["all", "top-3", "random-1", "none"].includes(item.sampleLoadRule) ? item.sampleLoadRule : "all",
            icon: typeof item.icon === "string" && item.icon ? item.icon : "Camera",
            placeholder: typeof item.placeholder === "string" ? item.placeholder : "请上传或拍摄现场素材...",
            defaultPrompt: typeof item.defaultPrompt === "string" ? item.defaultPrompt : "",
            connections: Array.isArray(item.connections)
              ? item.connections
              : [
                  { from: "input", to: "skills" },
                  { from: "skills", to: "sample" },
                  { from: "sample", to: "agent" },
                  { from: "agent", to: "output" }
                ],
            ...(Array.isArray(item.nodes) ? { nodes: item.nodes } : {}),
          };
        };

        if (Array.isArray(raw)) {
          raw.forEach((item, idx) => templates.push(normalizeTemplate(item, idx)));
        } else if (raw && typeof raw === "object") {
          if (raw.template) {
            templates.push(normalizeTemplate(raw.template, 0));
          } else if (Array.isArray(raw.templates)) {
            raw.templates.forEach((item: any, idx: number) => templates.push(normalizeTemplate(item, idx)));
          } else if (raw.name) {
            templates.push(normalizeTemplate(raw, 0));
          } else {
            throw new Error('JSON 中未找到 "template"、"templates" 或模板 "name" 字段');
          }

          if (raw.agent && raw.agent.id && raw.agent.name) agents.push(raw.agent);
          if (Array.isArray(raw.agents)) {
            raw.agents.forEach((a: any) => { if (a?.id && a?.name) agents.push(a); });
          }
          if (Array.isArray(raw.skills)) {
            raw.skills.forEach((s: any) => { if (s?.id && s?.name) skills.push(s); });
          }
          if (raw.sampleLibrary && raw.sampleLibrary.id && raw.sampleLibrary.name) {
            samples.push({ ...raw.sampleLibrary, samples: Array.isArray(raw.sampleLibrary.samples) ? raw.sampleLibrary.samples : [] });
          }
          if (Array.isArray(raw.samples)) {
            raw.samples.forEach((l: any) => {
              if (l?.id && l?.name) samples.push({ ...l, samples: Array.isArray(l.samples) ? l.samples : [] });
            });
          }
        } else {
          throw new Error("文件内容不是有效的 JSON 对象或数组");
        }

        if (templates.length === 0) {
          throw new Error("未解析到任何有效模板");
        }

        setParsedImportBundle({ templates, agents, skills, samples });
      } catch (err: any) {
        setParsedImportBundle(null);
        setImportError(err?.message || "JSON 格式解析失败，请检查文件格式");
      }
    };
    reader.onerror = () => {
      setParsedImportBundle(null);
      setImportError("读取文件失败，请重试");
    };
    reader.readAsText(file, "utf-8");
    // Reset input value so re-selecting the same file triggers onChange
    e.target.value = "";
  };

  // Commit imported templates & bundled supporting assets to configStore
  const handleConfirmImportTemplates = () => {
    if (!parsedImportBundle) return;

    const mergedAgents = [...configs.agents];
    parsedImportBundle.agents.forEach((a) => {
      const idx = mergedAgents.findIndex(x => x.id === a.id);
      if (idx >= 0) mergedAgents[idx] = a;
      else mergedAgents.push(a);
    });

    const mergedSkills = [...configs.skills];
    parsedImportBundle.skills.forEach((s) => {
      const idx = mergedSkills.findIndex(x => x.id === s.id);
      if (idx >= 0) mergedSkills[idx] = s;
      else mergedSkills.push(s);
    });

    const mergedSamples = [...configs.samples];
    parsedImportBundle.samples.forEach((l) => {
      const idx = mergedSamples.findIndex(x => x.id === l.id);
      if (idx >= 0) mergedSamples[idx] = l;
      else mergedSamples.push(l);
    });

    const mergedTemplates = [...configs.templates];
    const customImportCat = importCategoryOverride.trim();
    const parsedOrder = importOrderInput.trim() ? parseInt(importOrderInput.trim(), 10) : NaN;
    const normalizedImportedTemplates: AnalysisTemplate[] = parsedImportBundle.templates.map((rawTmpl) => ({
      ...rawTmpl,
      category: customImportCat || (rawTmpl.category?.trim() ? rawTmpl.category.trim() : inferTemplateCategory(rawTmpl)),
    }));

    if (!Number.isNaN(parsedOrder)) {
      // 指定展示序号时：先移除同 ID 旧记录（若有），再按原顺序插入到目标位置，该位置及之后的原有模板依次顺延
      const importedIds = new Set(normalizedImportedTemplates.map((t) => t.id));
      const remaining = mergedTemplates.filter((t) => !importedIds.has(t.id));
      const clampedIdx = Math.max(0, Math.min(remaining.length, parsedOrder - 1));
      remaining.splice(clampedIdx, 0, ...normalizedImportedTemplates);
      mergedTemplates.splice(0, mergedTemplates.length, ...remaining);
      localStorage.setItem("ultron_templates_custom_order", "true");
    } else {
      // 未指定序号：同 ID 原地更新，新模板按顺序插入最前面
      const newTemplates: AnalysisTemplate[] = [];
      normalizedImportedTemplates.forEach((t) => {
        const idx = mergedTemplates.findIndex((x) => x.id === t.id);
        if (idx >= 0) {
          mergedTemplates[idx] = t;
        } else {
          newTemplates.push(t);
        }
      });
      if (newTemplates.length > 0) {
        mergedTemplates.unshift(...newTemplates);
        localStorage.setItem("ultron_templates_custom_order", "true");
      }
    }

    saveAgents(mergedAgents);
    saveSkills(mergedSkills);
    saveSampleLibraries(mergedSamples);
    saveTemplates(mergedTemplates);

    setConfigs({
      agents: mergedAgents,
      skills: mergedSkills,
      samples: mergedSamples,
      templates: mergedTemplates,
    });
    onConfigChanged();

    const importedCount = parsedImportBundle.templates.length;
    setShowImportModal(false);
    setParsedImportBundle(null);
    setImportFileName("");
    setImportError(null);
    setImportCategoryOverride("");
    setImportOrderInput("");
    triggerNotification(`成功导入 ${importedCount} 个分析模板，已可直接选用！`);
  };

  // Trigger brief floating success indicator
  const triggerNotification = (msg: string) => {
    setNotification(msg);
    setTimeout(() => {
      setNotification(null);
    }, 3000);
  };

  // State for active forms
  // 1. Template form state
  const [editingTemplateId, setEditingTemplateId] = useState<string | null>(null);
  const [isAddingTemplate, setIsAddingTemplate] = useState<boolean>(false);
  const [templateOrderInput, setTemplateOrderInput] = useState<string>("");
  const [templateForm, setTemplateForm] = useState<Partial<AnalysisTemplate>>({
    id: "",
    name: "",
    description: "",
    category: "",
    type: "image",
    agentId: "",
    skillIds: [],
    sampleLibraryId: "",
    sampleLoadRule: "all",
    icon: "ShieldAlert",
    placeholder: "",
    defaultPrompt: ""
  });

  // 2. Library form state
  const [editingLibraryId, setEditingLibraryId] = useState<string | null>(null);
  const [isAddingLibrary, setIsAddingLibrary] = useState<boolean>(false);
  const [libraryForm, setLibraryForm] = useState<Partial<SampleLibrary>>({
    id: "",
    name: "",
    description: "",
    type: "image",
    samples: []
  });

  // 3. Agent form state
  const [editingAgentId, setEditingAgentId] = useState<string | null>(null);
  const [isAddingAgent, setIsAddingAgent] = useState<boolean>(false);
  const [agentForm, setAgentForm] = useState<Partial<AgentConfig>>({
    id: "",
    name: "",
    model: "gemini-2.5-flash",
    systemInstruction: "",
    temperature: 0.1
  });

  // 4. Skill form state
  const [editingSkillId, setEditingSkillId] = useState<string | null>(null);
  const [isAddingSkill, setIsAddingSkill] = useState<boolean>(false);
  const [skillForm, setSkillForm] = useState<Partial<SkillConfig>>({
    id: "",
    name: "",
    type: "image",
    description: "",
    customRules: ""
  });

  // 5. Sample Item sub-form (inside Library editing)
  const [isAddingSampleItem, setIsAddingSampleItem] = useState<boolean>(false);
  const [sampleItemForm, setSampleItemForm] = useState<Partial<SampleItem>>({
    id: "",
    name: "",
    type: "image",
    data: "",
    audioData: "",
    description: ""
  });

  // Flowchart node states & dragging state
  const [nodePositions, setNodePositions] = useState<{ [key: string]: { x: number; y: number } }>({
    input: { x: 30, y: 150 },
    skills: { x: 290, y: 50 },
    sample: { x: 590, y: 240 },
    agent: { x: 880, y: 50 },
    output: { x: 1170, y: 150 },
  });
  const [canvasNodes, setCanvasNodes] = useState<WorkflowNode[]>([
    { id: "input", type: "input", name: "1. 物理媒介数据输入", x: 30, y: 150 },
    { id: "skills", type: "skills", name: "2. 专业认知算法挂载", x: 290, y: 50, skillIds: [] },
    { id: "sample", type: "sample", name: "3. 对照参考标准样本库", x: 590, y: 240, sampleLibraryId: "", sampleLoadRule: "all" },
    { id: "agent", type: "agent", name: "4. 诊断决策智能体 (核心)", x: 880, y: 50, agentId: "" },
    { id: "output", type: "output", name: "5. AI 模型研判与生成", x: 1170, y: 150 }
  ]);

  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    visible: boolean;
    type: "canvas" | "node";
    targetId?: string;
  } | null>(null);

  const canvasRef = useRef<HTMLDivElement>(null);
  const [viewportState, setViewportState] = useState({
    scrollLeft: 0,
    scrollTop: 0,
    clientWidth: 800,
    clientHeight: 500,
  });
  const [isDraggingMinimap, setIsDraggingMinimap] = useState(false);

  const handleCanvasScroll = (e: React.UIEvent<HTMLDivElement>) => {
    const target = e.currentTarget;
    setViewportState({
      scrollLeft: target.scrollLeft,
      scrollTop: target.scrollTop,
      clientWidth: target.clientWidth,
      clientHeight: target.clientHeight,
    });
  };

  useEffect(() => {
    if (canvasRef.current) {
      const el = canvasRef.current;
      setViewportState({
        scrollLeft: el.scrollLeft,
        scrollTop: el.scrollTop,
        clientWidth: el.clientWidth,
        clientHeight: el.clientHeight,
      });
    }
  }, [canvasNodes]);

  const getNodeDimensions = (id: string, type: string) => {
    switch (type) {
      case "input": return { w: 230, h: 120, portY: 60 };
      case "skills": return { w: 260, h: 160, portY: 80 };
      case "sample": return { w: 250, h: 155, portY: 75 };
      case "agent": return { w: 260, h: 150, portY: 75 };
      case "output": return { w: 240, h: 140, portY: 70 };
      case "router": return { w: 230, h: 130, portY: 65 };
      case "merge": return { w: 230, h: 130, portY: 65 };
      default: return { w: 240, h: 150, portY: 75 };
    }
  };

  const initializeCanvasNodes = (tmpl: Partial<AnalysisTemplate>) => {
    if (tmpl.nodes && tmpl.nodes.length > 0) {
      setCanvasNodes(tmpl.nodes);
      const positions: { [key: string]: { x: number; y: number } } = {};
      tmpl.nodes.forEach(n => {
        positions[n.id] = { x: n.x, y: n.y };
      });
      setNodePositions(positions);
    } else {
      const defaultNodes: WorkflowNode[] = [
        { id: "input", type: "input", name: "1. 物理媒介数据输入", x: 30, y: 150 },
        { id: "skills", type: "skills", name: "2. 专业认知算法挂载", x: 290, y: 50, skillIds: tmpl.skillIds || [] },
        { id: "sample", type: "sample", name: "3. 对照参考标准样本库", x: 590, y: 240, sampleLibraryId: tmpl.sampleLibraryId || "", sampleLoadRule: tmpl.sampleLoadRule || "all" },
        { id: "agent", type: "agent", name: "4. 诊断决策智能体 (核心)", x: 880, y: 50, agentId: tmpl.agentId || "" },
        { id: "output", type: "output", name: "5. AI 模型研判与生成", x: 1170, y: 150 }
      ];
      setCanvasNodes(defaultNodes);
      setNodePositions({
        input: { x: 30, y: 150 },
        skills: { x: 290, y: 50 },
        sample: { x: 590, y: 240 },
        agent: { x: 880, y: 50 },
        output: { x: 1170, y: 150 },
      });
    }
  };

  const handleAddNode = (type: "skills" | "sample" | "agent" | "router" | "merge", customCoords?: { x: number; y: number }) => {
    const id = `${type}-${Date.now()}`;
    let name = "";
    let extraFields = {};

    switch (type) {
      case "skills":
        name = "自定义算法挂载";
        extraFields = { skillIds: [] };
        break;
      case "sample":
        name = "自定义参考样本库";
        extraFields = { sampleLibraryId: "", sampleLoadRule: "all" };
        break;
      case "agent":
        name = "自定义决策智能体";
        extraFields = { agentId: "" };
        break;
      case "router":
        name = "决策分流判定器";
        extraFields = { routerRule: "依据前置分析特征，条件路由至 A 或 B 分支..." };
        break;
      case "merge":
        name = "多路并联结果汇聚";
        extraFields = { mergeMode: "parallel" };
        break;
    }

    const x = customCoords ? customCoords.x : (400 + (canvasNodes.length % 5) * 45);
    const y = customCoords ? customCoords.y : (150 + (canvasNodes.length % 3) * 45);

    const newNode: WorkflowNode = {
      id,
      type,
      name,
      x,
      y,
      ...extraFields
    };

    setCanvasNodes(prev => [...prev, newNode]);
    setNodePositions(prev => ({
      ...prev,
      [id]: { x, y }
    }));

    triggerNotification(`成功增加新节点: ${name}`);
  };

  const handleDeleteNode = (id: string) => {
    if (id === "input" || id === "output") {
      triggerNotification("基础输入和输出节点为链路终端，无法删除！");
      return;
    }
    setCanvasNodes(prev => prev.filter(n => n.id !== id));

    // Remove connections associated with this node
    const currentConns = templateForm.connections || [];
    const updatedConns = currentConns.filter(c => c.from !== id && c.to !== id);
    setTemplateForm(prev => ({ ...prev, connections: updatedConns }));

    // Clean position dictionary
    const updatedPos = { ...nodePositions };
    delete updatedPos[id];
    setNodePositions(updatedPos);

    triggerNotification("节点及相关链路连接线已成功移除！");
  };

  const [draggingResource, setDraggingResource] = useState<{ type: "agent" | "skill" | "sample"; id: string } | null>(null);

  // Dragging active node in flowchart
  const [draggedNode, setDraggedNode] = useState<string | null>(null);
  const [dragStart, setDragStart] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [nodeStart, setNodeStart] = useState<{ x: number; y: number }>({ x: 0, y: 0 });

  // Connection assembly state
  const [connectingFrom, setConnectingFrom] = useState<string | null>(null);

  const getConnectionCoords = (fromNodeId: string, toNodeId: string) => {
    const fromPos = nodePositions[fromNodeId] || { x: 0, y: 0 };
    const toPos = nodePositions[toNodeId] || { x: 0, y: 0 };

    const fromNodeObj = canvasNodes.find(n => n.id === fromNodeId);
    const toNodeObj = canvasNodes.find(n => n.id === toNodeId);

    const fromType = fromNodeObj?.type || fromNodeId;
    const toType = toNodeObj?.type || toNodeId;

    const fromDims = getNodeDimensions(fromNodeId, fromType);
    const toDims = getNodeDimensions(toNodeId, toType);

    const sx = fromPos.x + fromDims.w;
    const sy = fromPos.y + fromDims.portY;

    const ex = toPos.x;
    const ey = toPos.y + toDims.portY;

    return { sx, sy, ex, ey };
  };

  const handleCreateConnection = (from: string, to: string) => {
    const current = templateForm.connections || [
      { from: "input", to: "skills" },
      { from: "skills", to: "sample" },
      { from: "sample", to: "agent" },
      { from: "agent", to: "output" }
    ];

    // Check if duplicate exists
    if (current.some(c => c.from === from && c.to === to)) {
      triggerNotification("此连接已经存在！");
      setConnectingFrom(null);
      return;
    }

    // Add new connection
    const updated = [...current, { from, to }];
    setTemplateForm(prev => ({ ...prev, connections: updated }));
    setConnectingFrom(null);
    triggerNotification(`连接成功建立: ${from} ➔ ${to}`);
  };

  const handleDeleteConnection = (index: number) => {
    const current = templateForm.connections || [
      { from: "input", to: "skills" },
      { from: "skills", to: "sample" },
      { from: "sample", to: "agent" },
      { from: "agent", to: "output" }
    ];
    const updated = current.filter((_, i) => i !== index);
    setTemplateForm(prev => ({ ...prev, connections: updated }));
    triggerNotification("已成功移除该条流程连接线！");
  };

  const handleClearConnections = () => {
    setTemplateForm(prev => ({ ...prev, connections: [] }));
    triggerNotification("已清空所有链路，请点击端口重新绘制您的研判流程！");
  };

  const handleRestoreStandardFlow = () => {
    setTemplateForm(prev => ({
      ...prev,
      connections: [
        { from: "input", to: "skills" },
        { from: "skills", to: "sample" },
        { from: "sample", to: "agent" },
        { from: "agent", to: "output" }
      ]
    }));
    triggerNotification("已成功恢复标准研判顺序配置！");
  };

  const handleMinimapNavigate = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const clickX = Math.max(0, Math.min(rect.width, e.clientX - rect.left));
    const clickY = Math.max(0, Math.min(rect.height, e.clientY - rect.top));

    const propX = clickX / rect.width;
    const propY = clickY / rect.height;

    const targetScrollLeft = propX * 1500 - viewportState.clientWidth / 2;
    const targetScrollTop = propY * 500 - viewportState.clientHeight / 2;

    if (canvasRef.current) {
      canvasRef.current.scrollLeft = Math.max(0, Math.min(1500 - viewportState.clientWidth, targetScrollLeft));
      canvasRef.current.scrollTop = Math.max(0, Math.min(500 - viewportState.clientHeight, targetScrollTop));
    }
  };

  const handleMinimapMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    setIsDraggingMinimap(true);
    handleMinimapNavigate(e);
  };

  const handleMinimapMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (isDraggingMinimap) {
      handleMinimapNavigate(e);
    }
  };

  const handleMinimapMouseUp = () => {
    setIsDraggingMinimap(false);
  };

  const handleNodeMouseDown = (nodeId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setContextMenu(null);
    setDraggedNode(nodeId);
    setDragStart({ x: e.clientX, y: e.clientY });
    setNodeStart(nodePositions[nodeId] || { x: 0, y: 0 });
  };

  const handleCanvasMouseMove = (e: React.MouseEvent) => {
    if (!draggedNode) return;
    const dx = e.clientX - dragStart.x;
    const dy = e.clientY - dragStart.y;
    const newX = Math.max(10, Math.min(1300, nodeStart.x + dx));
    const newY = Math.max(10, Math.min(380, nodeStart.y + dy));

    setNodePositions(prev => ({
      ...prev,
      [draggedNode]: { x: newX, y: newY }
    }));
    setCanvasNodes(prev => prev.map(n => n.id === draggedNode ? { ...n, x: newX, y: newY } : n));
  };

  const handleCanvasMouseUp = () => {
    setDraggedNode(null);
  };

  const handleCanvasContextMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    const rect = e.currentTarget.getBoundingClientRect();
    const clickX = e.clientX - rect.left + e.currentTarget.scrollLeft;
    const clickY = e.clientY - rect.top + e.currentTarget.scrollTop;

    setContextMenu({
      x: clickX,
      y: clickY,
      visible: true,
      type: "canvas"
    });
  };

  const resetFlowchartLayout = () => {
    const defaultNodes: WorkflowNode[] = [
      { id: "input", type: "input", name: "1. 物理媒介数据输入", x: 30, y: 150 },
      { id: "skills", type: "skills", name: "2. 专业认知算法挂载", x: 290, y: 50, skillIds: templateForm.skillIds || [] },
      { id: "sample", type: "sample", name: "3. 对照参考标准样本库", x: 590, y: 240, sampleLibraryId: templateForm.sampleLibraryId || "", sampleLoadRule: templateForm.sampleLoadRule || "all" },
      { id: "agent", type: "agent", name: "4. 诊断决策智能体 (核心)", x: 880, y: 50, agentId: templateForm.agentId || "" },
      { id: "output", type: "output", name: "5. AI 模型研判与生成", x: 1170, y: 150 }
    ];
    setCanvasNodes(defaultNodes);
    setNodePositions({
      input: { x: 30, y: 150 },
      skills: { x: 290, y: 50 },
      sample: { x: 590, y: 240 },
      agent: { x: 880, y: 50 },
      output: { x: 1170, y: 150 },
    });
    triggerNotification("已成功重置所有工作流节点的视图布局！");
  };

  // Sync state and notify parent App
  const syncAndNotify = (newConfigs: typeof configs) => {
    setConfigs(newConfigs);
    onConfigChanged();
  };

  // ==================== AGENT HANDLERS ====================
  const handleStartEditAgent = (agent: AgentConfig) => {
    setAgentForm(agent);
    setEditingAgentId(agent.id);
    setIsAddingAgent(false);
  };

  const handleStartAddAgent = () => {
    setAgentForm({
      id: `agent-${Date.now()}`,
      name: "新智脑体 Agent",
      model: "gemini-2.5-flash",
      systemInstruction: "你是一个专业的分析助手...",
      temperature: 0.1
    });
    setIsAddingAgent(true);
    setEditingAgentId(null);
  };

  const handleSaveAgent = () => {
    if (!agentForm.name || !agentForm.id || !agentForm.systemInstruction) {
      alert("请完整填写 Agent 的基本参数和核心系统指令！");
      return;
    }

    let updatedList = [...configs.agents];
    if (isAddingAgent) {
      // Check if ID already exists
      if (configs.agents.some(a => a.id === agentForm.id)) {
        alert("ID已存在，请更换！");
        return;
      }
      updatedList.push(agentForm as AgentConfig);
    } else {
      updatedList = updatedList.map(a => a.id === editingAgentId ? (agentForm as AgentConfig) : a);
    }

    saveAgents(updatedList);
    syncAndNotify({ ...configs, agents: updatedList });
    setEditingAgentId(null);
    setIsAddingAgent(false);
    triggerNotification("Agent 智能体配置保存成功！");
  };

  const handleDeleteAgent = (id: string) => {
    const agent = configs.agents.find(a => a.id === id);
    setDeleteConfirm({
      isOpen: true,
      type: "agent",
      id,
      name: agent?.name || "Agent 智能体",
    });
  };

  // ==================== SKILL HANDLERS ====================
  const handleStartEditSkill = (skill: SkillConfig) => {
    setSkillForm(skill);
    setEditingSkillId(skill.id);
    setIsAddingSkill(false);
  };

  const handleStartAddSkill = () => {
    setSkillForm({
      id: `skill-${Date.now()}`,
      name: "新专业认知技能",
      type: "image",
      description: "一句话阐明该专业诊断能力...",
      customRules: "输入具体的Prompt注入规则，要求Gemini模型必须遵循..."
    });
    setIsAddingSkill(true);
    setEditingSkillId(null);
  };

  const handleSaveSkill = () => {
    if (!skillForm.name || !skillForm.id || !skillForm.customRules) {
      alert("请填写完整的技能名称与 Prompt 规则规范！");
      return;
    }

    let updatedList = [...configs.skills];
    if (isAddingSkill) {
      if (configs.skills.some(s => s.id === skillForm.id)) {
        alert("ID已存在，请更换！");
        return;
      }
      updatedList.push(skillForm as SkillConfig);
    } else {
      updatedList = updatedList.map(s => s.id === editingSkillId ? (skillForm as SkillConfig) : s);
    }

    saveSkills(updatedList);
    syncAndNotify({ ...configs, skills: updatedList });
    setEditingSkillId(null);
    setIsAddingSkill(false);
    triggerNotification("智能 Skill 业务技能保存成功！");
  };

  const handleDeleteSkill = (id: string) => {
    const skill = configs.skills.find(s => s.id === id);
    setDeleteConfirm({
      isOpen: true,
      type: "skill",
      id,
      name: skill?.name || "Skill 业务技能",
    });
  };

  // ==================== SAMPLE LIBRARY HANDLERS ====================
  const handleStartEditLibrary = (lib: SampleLibrary) => {
    setLibraryForm(lib);
    setEditingLibraryId(lib.id);
    setIsAddingLibrary(false);
    setIsAddingSampleItem(false);
  };

  const handleStartAddLibrary = () => {
    setLibraryForm({
      id: `lib-${Date.now()}`,
      name: "标准安全与对照样本库",
      description: "针对特定检测场景的样本图谱或音色库...",
      type: "image",
      samples: []
    });
    setIsAddingLibrary(true);
    setEditingLibraryId(null);
    setIsAddingSampleItem(false);
  };

  const handleSaveLibrary = () => {
    if (!libraryForm.name || !libraryForm.id) {
      alert("请填写样本库的名称与唯一标识 ID！");
      return;
    }

    let updatedList = [...configs.samples];
    if (isAddingLibrary) {
      if (configs.samples.some(l => l.id === libraryForm.id)) {
        alert("ID已存在，请更换！");
        return;
      }
      updatedList.push(libraryForm as SampleLibrary);
    } else {
      updatedList = updatedList.map(l => l.id === editingLibraryId ? (libraryForm as SampleLibrary) : l);
    }

    saveSampleLibraries(updatedList);
    syncAndNotify({ ...configs, samples: updatedList });
    setEditingLibraryId(null);
    setIsAddingLibrary(false);
    triggerNotification("样本库配置更新成功！");
  };

  const handleDeleteLibrary = (id: string) => {
    const lib = configs.samples.find(l => l.id === id);
    setDeleteConfirm({
      isOpen: true,
      type: "library",
      id,
      name: lib?.name || "样本库",
    });
  };

  // SUB-HANDLERS FOR INDIVIDUAL SAMPLES INSIDE A LIBRARY
  const handleAddSampleItem = () => {
    if (!sampleItemForm.name || !sampleItemForm.description) {
      alert("请输入标准对比样本的名称及核验细节说明！");
      return;
    }

    let determinedType: "image" | "audio" | "both" = "image";
    const hasImage = !!sampleItemForm.data;
    const hasAudio = !!sampleItemForm.audioData;

    if (hasImage && hasAudio) {
      determinedType = "both";
    } else if (hasAudio) {
      determinedType = "audio";
    } else {
      determinedType = "image";
    }

    const newItem: SampleItem = {
      id: `sample-${Date.now()}`,
      name: sampleItemForm.name,
      type: determinedType,
      data: sampleItemForm.data || "",
      audioData: sampleItemForm.audioData || "",
      description: sampleItemForm.description
    };

    const updatedSamples = [...(libraryForm.samples || []), newItem];
    const updatedForm = { ...libraryForm, samples: updatedSamples };

    setLibraryForm(updatedForm);
    setIsAddingSampleItem(false);
    setSampleItemForm({ id: "", name: "", type: "image", data: "", audioData: "", description: "" });
    triggerNotification("已将单条多模态样本追加至暂存区，请点击保存库以持久化生效");
  };

  const handleDeleteSampleItem = (itemId: string) => {
    const item = (libraryForm.samples || []).find(s => s.id === itemId);
    setDeleteConfirm({
      isOpen: true,
      type: "sampleItem",
      id: itemId,
      name: item?.name || "标准样本",
    });
  };

  // ==================== TEMPLATE / SCENARIO HANDLERS ====================
  const handleStartEditTemplate = (tmpl: AnalysisTemplate) => {
    const initializedTmpl = {
      ...tmpl,
      category: inferTemplateCategory(tmpl),
      connections: tmpl.connections || [
        { from: "input", to: "skills" },
        { from: "skills", to: "sample" },
        { from: "sample", to: "agent" },
        { from: "agent", to: "output" }
      ]
    };
    const currentIdx = configs.templates.findIndex(t => t.id === tmpl.id);
    setTemplateForm(initializedTmpl);
    setTemplateOrderInput(currentIdx >= 0 ? String(currentIdx + 1) : "");
    initializeCanvasNodes(initializedTmpl);
    setEditingTemplateId(tmpl.id);
    setIsAddingTemplate(false);
  };

  const handleStartAddTemplate = () => {
    const newTmpl: AnalysisTemplate = {
      id: `scenario-${Date.now()}`,
      name: "新增生产安全研判场景",
      description: "关于如何运用多源多模态手段，对该场景下的工业安全状况或设备声音进行深度研判...",
      category: "",
      type: "image",
      agentId: configs.agents[0]?.id || "",
      skillIds: [],
      sampleLibraryId: configs.samples[0]?.id || "",
      sampleLoadRule: "all",
      icon: "ShieldAlert",
      placeholder: "第一步：请上传实拍或背景音频...",
      defaultPrompt: "请仔细研判当前多模态素材...",
      connections: [
        { from: "input", to: "skills" },
        { from: "skills", to: "sample" },
        { from: "sample", to: "agent" },
        { from: "agent", to: "output" }
      ]
    };
    setTemplateForm(newTmpl);
    setTemplateOrderInput("");
    initializeCanvasNodes(newTmpl);
    setIsAddingTemplate(true);
    setEditingTemplateId(null);
  };

  const handleSaveTemplate = () => {
    const firstAgentNode = canvasNodes.find(n => n.type === "agent");
    const firstSampleNode = canvasNodes.find(n => n.type === "sample");
    const skillsNodes = canvasNodes.filter(n => n.type === "skills");
    const aggregatedSkillIds: string[] = Array.from(new Set(skillsNodes.flatMap(n => (n.skillIds || []) as string[])));

    const finalTmpl: AnalysisTemplate = {
      ...(templateForm as AnalysisTemplate),
      category: (templateForm.category || "").trim() || inferTemplateCategory(templateForm),
      nodes: canvasNodes,
      agentId: firstAgentNode?.agentId || templateForm.agentId || configs.agents[0]?.id || "",
      skillIds: aggregatedSkillIds,
      sampleLibraryId: firstSampleNode?.sampleLibraryId || templateForm.sampleLibraryId || "",
      sampleLoadRule: firstSampleNode?.sampleLoadRule || templateForm.sampleLoadRule || "all"
    };

    if (!finalTmpl.name || !finalTmpl.id || !finalTmpl.agentId) {
      alert("请填写模板名称、唯一标识 ID 并关联所需的决策智能体 Agent！");
      return;
    }

    const parsedOrder = templateOrderInput.trim() ? parseInt(templateOrderInput.trim(), 10) : NaN;
    let updatedList = [...configs.templates];
    if (isAddingTemplate) {
      if (configs.templates.some(t => t.id === finalTmpl.id)) {
        alert("ID已存在，请更换！");
        return;
      }
      if (!Number.isNaN(parsedOrder)) {
        const clampedIdx = Math.max(0, Math.min(updatedList.length, parsedOrder - 1));
        updatedList.splice(clampedIdx, 0, finalTmpl);
        localStorage.setItem("ultron_templates_custom_order", "true");
      } else {
        updatedList.push(finalTmpl);
      }
    } else {
      updatedList = updatedList.map(t => t.id === editingTemplateId ? finalTmpl : t);
      if (!Number.isNaN(parsedOrder)) {
        const fromIdx = updatedList.findIndex(t => t.id === editingTemplateId);
        const clampedIdx = Math.max(0, Math.min(updatedList.length - 1, parsedOrder - 1));
        if (fromIdx !== -1 && clampedIdx !== fromIdx) {
          const [moved] = updatedList.splice(fromIdx, 1);
          updatedList.splice(clampedIdx, 0, moved);
          localStorage.setItem("ultron_templates_custom_order", "true");
        }
      }
    }

    saveTemplates(updatedList);
    syncAndNotify({ ...configs, templates: updatedList });
    setEditingTemplateId(null);
    setIsAddingTemplate(false);
    setTemplateOrderInput("");
    triggerNotification("业务分析模板已成功封包！已立刻供用户调用");
  };

  const handleDeleteTemplate = (id: string) => {
    const tmpl = configs.templates.find(t => t.id === id);
    setDeleteConfirm({
      isOpen: true,
      type: "template",
      id,
      name: tmpl?.name || "业务分析场景模板",
    });
  };

  const confirmDeleteAction = () => {
    const { type, id } = deleteConfirm;
    if (!type || !id) return;

    if (type === "agent") {
      const updatedList = configs.agents.filter(a => a.id !== id);
      saveAgents(updatedList);
      syncAndNotify({ ...configs, agents: updatedList });
      triggerNotification("Agent 已成功永久删除");
    } else if (type === "skill") {
      const updatedList = configs.skills.filter(s => s.id !== id);
      saveSkills(updatedList);
      syncAndNotify({ ...configs, skills: updatedList });
      triggerNotification("Skill 已成功永久删除");
    } else if (type === "library") {
      const updatedList = configs.samples.filter(l => l.id !== id);
      saveSampleLibraries(updatedList);
      syncAndNotify({ ...configs, samples: updatedList });
      triggerNotification("样本库已删除");
    } else if (type === "template") {
      const updatedList = configs.templates.filter(t => t.id !== id);
      saveTemplates(updatedList);
      syncAndNotify({ ...configs, templates: updatedList });
      triggerNotification("研判场景模板已成功卸载");
    } else if (type === "sampleItem") {
      const updatedSamples = (libraryForm.samples || []).filter(item => item.id !== id);
      setLibraryForm({ ...libraryForm, samples: updatedSamples });
      triggerNotification("已从暂存区移除该样本，需保存库后方可最终生效");
    }

    setDeleteConfirm({ isOpen: false, type: null, id: "", name: "" });
  };

  const handleToggleSkillInTemplate = (skillId: string) => {
    const current = templateForm.skillIds || [];
    let updated: string[];
    if (current.includes(skillId)) {
      updated = current.filter(id => id !== skillId);
    } else {
      updated = [...current, skillId];
    }
    setTemplateForm({ ...templateForm, skillIds: updated });
  };


  return (
    <div className="bg-[#0f172a] bg-gradient-to-br from-[#0f172a] via-[#111827] to-[#0f172a] border border-slate-800/80 rounded-2xl p-3.5 shadow-lg relative overflow-hidden animate-fade-in">
      {/* Dynamic Saving Notification toast */}
      {notification && (
        <div className="fixed top-16 right-6 bg-emerald-500/95 backdrop-blur-md border border-emerald-400/50 text-white font-bold text-xs py-2.5 px-4 rounded-xl shadow-xl z-50 flex items-center gap-2 animate-scale-up">
          <div className="bg-white/20 p-1 rounded-full">
            <Check className="h-3.5 w-3.5" />
          </div>
          {notification}
        </div>
      )}

      {/* Compact Single-Row Pad Toolbar with Clear Hierarchy: Primary Template vs Supporting Assets */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 mb-3.5 pb-3 border-b border-slate-800/80">
        <div className="flex flex-wrap items-center gap-2.5 min-w-0">
          {/* Primary Level: Assembled Analysis Templates */}
          <button
            type="button"
            onClick={() => { setActiveSubTab("templates"); setEditingTemplateId(null); setIsAddingTemplate(false); }}
            className={`px-3.5 py-2 text-xs font-extrabold rounded-xl flex items-center gap-2 transition-all cursor-pointer whitespace-nowrap border ${activeSubTab === "templates"
              ? "bg-gradient-to-r from-blue-600 to-blue-500 text-white border-blue-400/40 shadow-[0_6px_18px_-6px_rgba(37,99,235,0.65)]"
              : "bg-blue-950/25 text-blue-300 border-blue-800/40 hover:bg-blue-950/50 hover:text-white"
              }`}
          >
            <Layers className="h-3.5 w-3.5" />
            <span>{tr("分析模板", "Templates")}</span>
            <span className={`font-mono text-[10px] px-1.5 py-0.2 rounded-md ${activeSubTab === "templates" ? "bg-white/20 text-white" : "bg-blue-900/50 text-blue-300"}`}>
              {configs.templates.length}
            </span>
          </button>

          {/* Visual Hierarchy Connector: Templates compose Supporting Assets */}
          <div className="hidden sm:flex items-center gap-1.5 text-[10px] font-bold text-slate-500 select-none">
            <span className="h-5 w-px bg-slate-800" />
            <span className="pl-1 text-slate-400/90">{tr("底层支撑资产", "Core Assets")}</span>
            <ArrowRight className="h-3 w-3 text-slate-600" />
          </div>

          {/* Secondary Level: Reusable Building-Block Libraries */}
          <div className="flex items-center gap-1 bg-slate-950/70 p-1 rounded-xl border border-slate-800/80 overflow-x-auto">
            <button
              type="button"
              onClick={() => { setActiveSubTab("libraries"); setEditingLibraryId(null); setIsAddingLibrary(false); }}
              className={`px-2.5 py-1.5 text-[11px] font-bold rounded-lg flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${activeSubTab === "libraries"
                ? "bg-slate-800 text-emerald-300 border border-emerald-500/30 shadow-sm"
                : "text-slate-400 hover:text-slate-200 hover:bg-white/5 border border-transparent"
                }`}
            >
              <Database className="h-3 w-3 text-emerald-400/80" />
              <span>{tr("参考样本", "Samples")}</span>
              <span className={`font-mono text-[10px] px-1.5 rounded ${activeSubTab === "libraries" ? "bg-emerald-500/20 text-emerald-300" : "bg-slate-800/90 text-slate-400"}`}>
                {configs.samples.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => { setActiveSubTab("agents"); setEditingAgentId(null); setIsAddingAgent(false); }}
              className={`px-2.5 py-1.5 text-[11px] font-bold rounded-lg flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${activeSubTab === "agents"
                ? "bg-slate-800 text-purple-300 border border-purple-500/30 shadow-sm"
                : "text-slate-400 hover:text-slate-200 hover:bg-white/5 border border-transparent"
                }`}
            >
              <Bot className="h-3 w-3 text-purple-400/80" />
              <span>{tr("智能 Agent", "Agents")}</span>
              <span className={`font-mono text-[10px] px-1.5 rounded ${activeSubTab === "agents" ? "bg-purple-500/20 text-purple-300" : "bg-slate-800/90 text-slate-400"}`}>
                {configs.agents.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => { setActiveSubTab("skills"); setEditingSkillId(null); setIsAddingSkill(false); }}
              className={`px-2.5 py-1.5 text-[11px] font-bold rounded-lg flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${activeSubTab === "skills"
                ? "bg-slate-800 text-amber-300 border border-amber-500/30 shadow-sm"
                : "text-slate-400 hover:text-slate-200 hover:bg-white/5 border border-transparent"
                }`}
            >
              <Zap className="h-3 w-3 text-amber-400/80" />
              <span>{tr("专业 Skill", "Skills")}</span>
              <span className={`font-mono text-[10px] px-1.5 rounded ${activeSubTab === "skills" ? "bg-amber-500/20 text-amber-300" : "bg-slate-800/90 text-slate-400"}`}>
                {configs.skills.length}
              </span>
            </button>
          </div>
        </div>

        {/* Context-Aware Primary Action Button */}
        <div className="flex items-center gap-2 shrink-0">
          {activeSubTab === "templates" && !editingTemplateId && !isAddingTemplate && (
            <>
              <button
                type="button"
                onClick={() => {
                  setImportError(null);
                  setParsedImportBundle(null);
                  setImportFileName("");
                  setImportCategoryOverride("");
                  setImportOrderInput("");
                  setShowImportModal(true);
                }}
                className="bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-bold py-2 px-3 rounded-xl flex items-center gap-1.5 transition-all active:scale-95 cursor-pointer"
                title={tr("上传 JSON 格式模板文件直接导入使用", "Import template from JSON file")}
              >
                <Upload className="h-3.5 w-3.5 text-blue-400" />
                {tr("上传模板", "Import Template")}
              </button>
              <button
                type="button"
                onClick={handleStartAddTemplate}
                className="bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold py-2 px-3.5 rounded-xl flex items-center gap-1.5 transition-all shadow-md active:scale-95 cursor-pointer"
              >
                <PlusCircle className="h-3.5 w-3.5" />
                {tr("新增模板", "New Template")}
              </button>
            </>
          )}
          {activeSubTab === "libraries" && !editingLibraryId && !isAddingLibrary && (
            <>
              <button
                type="button"
                onClick={() => openAssetImportModal("libraries")}
                className="bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-bold py-2 px-3 rounded-xl flex items-center gap-1.5 transition-all active:scale-95 cursor-pointer"
                title={tr("上传标准 JSON 文件生成参考样本库", "Import sample library from JSON")}
              >
                <Upload className="h-3.5 w-3.5 text-emerald-400" />
                {tr("上传样本库", "Import Library")}
              </button>
              <button
                type="button"
                onClick={handleStartAddLibrary}
                className="bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold py-2 px-3.5 rounded-xl flex items-center gap-1.5 transition-all shadow-md active:scale-95 cursor-pointer"
              >
                <PlusCircle className="h-3.5 w-3.5" />
                {tr("新增样本库", "New Library")}
              </button>
            </>
          )}
          {activeSubTab === "agents" && !editingAgentId && !isAddingAgent && (
            <>
              <button
                type="button"
                onClick={() => openAssetImportModal("agents")}
                className="bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-bold py-2 px-3 rounded-xl flex items-center gap-1.5 transition-all active:scale-95 cursor-pointer"
                title={tr("上传标准 JSON 文件生成智能 Agent", "Import Agent from JSON")}
              >
                <Upload className="h-3.5 w-3.5 text-purple-400" />
                {tr("上传 Agent", "Import Agent")}
              </button>
              <button
                type="button"
                onClick={handleStartAddAgent}
                className="bg-purple-600 hover:bg-purple-500 text-white text-xs font-bold py-2 px-3.5 rounded-xl flex items-center gap-1.5 transition-all shadow-md active:scale-95 cursor-pointer"
              >
                <PlusCircle className="h-3.5 w-3.5" />
                {tr("新增 Agent", "New Agent")}
              </button>
            </>
          )}
          {activeSubTab === "skills" && !editingSkillId && !isAddingSkill && (
            <>
              <button
                type="button"
                onClick={() => openAssetImportModal("skills")}
                className="bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-bold py-2 px-3 rounded-xl flex items-center gap-1.5 transition-all active:scale-95 cursor-pointer"
                title={tr("上传标准 JSON 文件生成专业 Skill", "Import Skill from JSON")}
              >
                <Upload className="h-3.5 w-3.5 text-amber-400" />
                {tr("上传 Skill", "Import Skill")}
              </button>
              <button
                type="button"
                onClick={handleStartAddSkill}
                className="bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold py-2 px-3.5 rounded-xl flex items-center gap-1.5 transition-all shadow-md active:scale-95 cursor-pointer"
              >
                <PlusCircle className="h-3.5 w-3.5" />
                {tr("新增 Skill", "New Skill")}
              </button>
            </>
          )}
        </div>
      </div>

      {/* SUB-PANEL 1: ANALYSIS TEMPLATE CONFIGURATION */}
      {activeSubTab === "templates" && (
        <div className="space-y-4 animate-in fade-in duration-300">
          {!editingTemplateId && !isAddingTemplate ? (
            <div className="space-y-3.5">
              {/* Category Pills + Search + Modality Filter Toolbar */}
              <div className="rounded-2xl border border-slate-800/80 bg-slate-950/60 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
                {/* Left: Business Category Pills */}
                <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                  <button
                    type="button"
                    onClick={() => setSelectedTemplateCategory("all")}
                    className={`h-7 px-2.5 rounded-lg text-[11px] font-bold flex items-center gap-1.5 transition-all cursor-pointer border ${
                      selectedTemplateCategory === "all"
                        ? "bg-blue-600 text-white border-blue-500/60 shadow-sm shadow-blue-900/30"
                        : "bg-slate-900/70 text-slate-400 border-slate-800 hover:text-slate-200 hover:border-slate-700"
                    }`}
                  >
                    <span>{tr("全部", "All")}</span>
                    <span className={`font-mono text-[10px] px-1 rounded ${selectedTemplateCategory === "all" ? "bg-blue-500/50 text-white" : "bg-slate-800 text-slate-400"}`}>
                      {configs.templates.length}
                    </span>
                  </button>

                  {templateCategories.map((cat) => {
                    const active = selectedTemplateCategory === cat;
                    const count = templateCategoryCounts.get(cat) || 0;
                    return (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setSelectedTemplateCategory(cat)}
                        className={`h-7 px-2.5 rounded-lg text-[11px] font-bold flex items-center gap-1.5 transition-all cursor-pointer border ${
                          active
                            ? "bg-blue-600 text-white border-blue-500/60 shadow-sm shadow-blue-900/30"
                            : "bg-slate-900/70 text-slate-400 border-slate-800 hover:text-slate-200 hover:border-slate-700"
                        }`}
                      >
                        <span>{localizeTemplateCategory(lang, cat)}</span>
                        <span className={`font-mono text-[10px] px-1 rounded ${active ? "bg-blue-500/50 text-white" : "bg-slate-800 text-slate-400"}`}>
                          {count}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {/* Right: Search + Recognition Type Filter */}
                <div className="flex flex-wrap items-center gap-2 ml-auto">
                  <div className="relative w-44 sm:w-52">
                    <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-500 pointer-events-none" />
                    <input
                      type="text"
                      value={templateSearchTerm}
                      onChange={(e) => setTemplateSearchTerm(e.target.value)}
                      placeholder={tr("搜索模板名称、Agent...", "Search templates, agents...")}
                      className="w-full h-7 rounded-lg border border-slate-800 bg-slate-900/80 pl-8 pr-6 text-[11px] text-slate-200 placeholder:text-slate-500 focus:border-blue-500/60 focus:outline-none"
                    />
                    {templateSearchTerm && (
                      <button
                        type="button"
                        onClick={() => setTemplateSearchTerm("")}
                        className="absolute right-1.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-200 cursor-pointer"
                        title={tr("清空搜索", "Clear search")}
                      >
                        <X className="h-3 w-3" />
                      </button>
                    )}
                  </div>

                  <div className="flex items-center rounded-lg border border-slate-800 bg-slate-900/80 p-0.5 text-[10.5px] font-semibold">
                    {(
                      [
                        { id: "all", label: tr("全部类型", "All Types") },
                        { id: "image", label: tr("图像", "Image") },
                        { id: "video", label: tr("视频", "Video") },
                        { id: "multimodal", label: tr("音视频", "Multi") },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setTemplateTypeFilter(opt.id)}
                        className={`h-6 px-2 rounded-md transition-all cursor-pointer ${
                          templateTypeFilter === opt.id
                            ? "bg-slate-700 text-white shadow-xs"
                            : "text-slate-400 hover:text-slate-200"
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {filteredTemplates.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-slate-800 bg-slate-950/40 py-14 text-center space-y-2.5">
                  <div className="text-xs font-bold text-slate-300">
                    {tr("未找到符合条件的分析模板", "No matching analysis templates found")}
                  </div>
                  <p className="text-[11px] text-slate-500">
                    {tr("可以尝试切换业务分类、识别类型或清空搜索关键词", "Try switching category, type filter, or clearing search")}
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedTemplateCategory("all");
                      setTemplateTypeFilter("all");
                      setTemplateSearchTerm("");
                    }}
                    className="mt-1 inline-flex items-center gap-1.5 rounded-lg border border-blue-500/40 bg-blue-600/20 hover:bg-blue-600/30 px-3 py-1.5 text-[11px] font-bold text-blue-300 cursor-pointer transition-colors"
                  >
                    {tr("重置筛选", "Reset Filters")}
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
                  {filteredTemplates.map((tmpl) => {
                    const tmplIndex = templateGlobalIndexMap.get(tmpl.id) ?? 0;
                    const tmplCategory = inferTemplateCategory(tmpl);
                    const associatedAgent = agentsById.get(tmpl.agentId);
                    const linkedSkillsCount = tmpl.skillIds?.length || 0;
                    const linkedLibrary = tmpl.sampleLibraryId ? samplesById.get(tmpl.sampleLibraryId) : undefined;
                    const isDraggingThis = draggingTemplateId === tmpl.id;

                    return (
                      <motion.div
                        key={tmpl.id}
                        layout="position"
                        transition={{ type: "spring", stiffness: 500, damping: 38, mass: 0.8 }}
                        data-template-card-id={tmpl.id}
                        className={`group bg-slate-900/75 border p-4 rounded-2xl flex flex-col justify-between hover:border-blue-500/40 hover:bg-slate-900/90 transition-colors duration-200 relative overflow-hidden ${
                          isDraggingThis
                            ? "border-dashed border-blue-400/80 bg-blue-950/25 opacity-40 scale-[0.98]"
                            : "border-slate-800/80"
                        }`}
                      >
                        <div className="space-y-3 relative z-10">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span className={`shrink-0 text-[10px] font-bold px-2 py-0.5 rounded-md border ${
                                tmpl.type === "video"
                                  ? "bg-indigo-500/15 text-indigo-300 border-indigo-500/30"
                                  : tmpl.type === "audio"
                                    ? "bg-sky-500/15 text-sky-300 border-sky-500/30"
                                    : tmpl.type === "multimodal"
                                      ? "bg-purple-500/15 text-purple-300 border-purple-500/30"
                                      : "bg-emerald-500/10 text-emerald-400 border-emerald-500/20"
                                }`}>
                                {tmpl.type === "video"
                                  ? tr("视频识别", "Video")
                                  : tmpl.type === "audio"
                                    ? tr("音频识别", "Audio")
                                    : tmpl.type === "multimodal"
                                      ? tr("视频 · 音频识别", "Video · Audio")
                                      : tr("图像识别", "Image")}
                              </span>
                              <span
                                className="truncate text-[10px] font-semibold px-2 py-0.5 rounded-md bg-blue-500/10 text-blue-300/90 border border-blue-500/20"
                                title={localizeTemplateCategory(lang, tmplCategory)}
                              >
                                {localizeTemplateCategory(lang, tmplCategory)}
                              </span>
                            </div>

                          {/* Editable Sequence Number + Touch & Mouse Drag Handle */}
                          <div
                            className={`flex items-center rounded-lg border text-[10px] font-mono font-bold transition-colors overflow-hidden ${
                              isDraggingThis
                                ? "bg-blue-600/30 border-blue-400 text-blue-200"
                                : "bg-slate-950/70 border-slate-800 text-slate-400 hover:border-blue-500/40"
                            }`}
                          >
                            {editingOrderTemplateId === tmpl.id ? (
                              <div className="flex items-center px-1.5 py-0.5 bg-slate-900/90">
                                <span className="text-blue-400 mr-0.5">#</span>
                                <input
                                  type="text"
                                  inputMode="numeric"
                                  autoFocus
                                  value={orderInputValue}
                                  onFocus={(e) => e.currentTarget.select()}
                                  onChange={(e) => setOrderInputValue(e.target.value.replace(/\D/g, ""))}
                                  onBlur={() => handleCommitOrderInput(tmpl.id)}
                                  onKeyDown={(e) => {
                                    if (e.key === "Enter") {
                                      e.currentTarget.blur();
                                    } else if (e.key === "Escape") {
                                      cancelOrderEditRef.current = true;
                                      setEditingOrderTemplateId(null);
                                    }
                                  }}
                                  className="w-8 bg-transparent text-center text-[10px] font-mono font-bold text-white outline-none"
                                  aria-label={tr("输入目标序号", "Enter target position")}
                                />
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleStartEditOrder(tmpl.id, tmplIndex);
                                }}
                                className="px-2 py-1 text-slate-300 hover:text-blue-300 hover:bg-blue-500/15 transition-colors cursor-text"
                                title={tr(`点击输入序号调整位置 (1-${configs.templates.length})`, `Click to type order (1-${configs.templates.length})`)}
                              >
                                #{tmplIndex + 1}
                              </button>
                            )}

                            <span className="h-3.5 w-px bg-slate-800 shrink-0" />

                            <div
                              onPointerDown={(e) => handleStartTemplateDrag(e, tmpl.id)}
                              className="touch-none select-none flex items-center gap-1 px-2 py-1 text-slate-400 hover:text-slate-200 cursor-grab active:cursor-grabbing"
                              title={tr("按住拖动调整顺序", "Drag to reorder")}
                            >
                              <GripVertical className="h-3.5 w-3.5 text-slate-500" />
                              <span className="font-sans text-[10px] font-medium text-slate-500">{tr("拖动", "Drag")}</span>
                            </div>
                          </div>
                        </div>

                        <div className="space-y-1">
                          <h4 className="font-bold text-slate-100 text-sm tracking-tight line-clamp-1 group-hover:text-blue-400 transition-colors" title={localizeTemplateName(lang, tmpl.id, tmpl.name)}>
                            {localizeTemplateName(lang, tmpl.id, tmpl.name)}
                          </h4>
                          <p className="text-[11px] text-slate-400 line-clamp-2 leading-relaxed">{localizeTemplateDesc(lang, tmpl.id, tmpl.description)}</p>
                        </div>

                        {/* Associated Specs Info Box */}
                        <div className="bg-slate-950/60 border border-slate-800/70 p-3 rounded-xl space-y-2">
                          <div className="flex items-center gap-2 text-[11px]">
                            <Bot className="h-3.5 w-3.5 text-purple-400 shrink-0" />
                            <span className="text-slate-500 whitespace-nowrap shrink-0">{tr("智能体:", "Agent:")}</span>
                            <span className="text-slate-200 font-semibold ml-auto truncate min-w-0" title={associatedAgent?.name || tr("未绑定", "Unbound")}>
                              {associatedAgent?.name || tr("未绑定", "Unbound")}
                            </span>
                          </div>
                          <div className="flex items-center gap-2 text-[11px]">
                            <Zap className="h-3.5 w-3.5 text-amber-400 shrink-0" />
                            <span className="text-slate-500 whitespace-nowrap shrink-0">{tr("挂载技能:", "Skills:")}</span>
                            <span className="text-slate-200 font-semibold ml-auto whitespace-nowrap">{linkedSkillsCount} {tr("个", "")}</span>
                          </div>
                          <div className="flex items-center gap-2 text-[11px]">
                            <Database className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                            <span className="text-slate-500 whitespace-nowrap shrink-0">{tr("参考样本:", "Library:")}</span>
                            <span className="text-slate-200 font-semibold ml-auto truncate min-w-0" title={linkedLibrary ? localizeResourceLabel(lang, linkedLibrary.name) : tr("未绑定", "Unbound")}>
                              {linkedLibrary ? localizeResourceLabel(lang, linkedLibrary.name) : tr("未绑定", "Unbound")}
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* Controls footer */}
                      <div className="flex items-center justify-between pt-3 mt-3 border-t border-slate-800/70 relative z-10 gap-2">
                        <button
                          type="button"
                          onClick={() => handleDeleteTemplate(tmpl.id)}
                          className="p-2 bg-slate-950 hover:bg-red-500/15 border border-slate-800 hover:border-red-500/30 text-slate-400 hover:text-red-400 rounded-xl transition-all cursor-pointer active:scale-95"
                          title={tr("删除模板", "Delete template")}
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleExportTemplate(tmpl)}
                          className="p-2 bg-slate-950 hover:bg-blue-500/15 border border-slate-800 hover:border-blue-500/30 text-slate-400 hover:text-blue-400 rounded-xl transition-all cursor-pointer active:scale-95"
                          title={tr("导出为 JSON 模板文件", "Export as JSON")}
                        >
                          <Download className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleStartEditTemplate(tmpl)}
                          className="flex-1 py-2 bg-blue-500/10 hover:bg-blue-600 text-blue-400 hover:text-white border border-blue-500/25 hover:border-blue-500 rounded-xl transition-all cursor-pointer text-xs font-bold flex items-center justify-center gap-1.5 active:scale-[0.98]"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                          {tr("参数装调", "Configure")}
                        </button>
                      </div>
                      </motion.div>
                    );
                  })}
                </div>
              )}
            </div>
          ) : (
            // Visual Drag-and-Drop Flowchart Editor Workspace
            <div className="bg-slate-950/40 backdrop-blur-md border border-white/5 p-8 rounded-[2.5rem] space-y-8 shadow-[0_20px_50px_rgba(0,0,0,0.5)] relative overflow-hidden">
              <div className="absolute top-0 right-0 w-[300px] h-[300px] bg-blue-500/5 blur-[100px] pointer-events-none" />

              {/* Local styled animations for the flowchart */}
              <style dangerouslySetInnerHTML={{
                __html: `
                @keyframes flowDash {
                  to {
                    stroke-dashoffset: -30;
                  }
                }
                .animate-flow-dash {
                  stroke-dasharray: 8 5;
                  animation: flowDash 1.2s linear infinite;
                }
                .custom-scrollbar::-webkit-scrollbar {
                  width: 4px;
                  height: 4px;
                }
                .custom-scrollbar::-webkit-scrollbar-track {
                  background: transparent;
                }
                .custom-scrollbar::-webkit-scrollbar-thumb {
                  background: rgba(255, 255, 255, 0.1);
                  border-radius: 10px;
                }
                .custom-scrollbar::-webkit-scrollbar-thumb:hover {
                  background: rgba(255, 255, 255, 0.2);
                }
                .grid-bg {
                  background-color: #03050c;
                  background-image: radial-gradient(rgba(255, 255, 255, 0.03) 1px, transparent 1px);
                  background-size: 30px 30px;
                }
                .flow-node-shadow {
                  box-shadow: 0 10px 30px -5px rgba(0, 0, 0, 0.8), 0 0 0 1px rgba(255, 255, 255, 0.05);
                }
                .node-active-glow {
                  box-shadow: 0 0 30px rgba(59, 130, 246, 0.2), 0 0 0 2px rgba(59, 130, 246, 0.4);
                }
              `}} />

              {/* Title Header */}
              <div className="flex items-center justify-between border-b border-white/5 pb-6">
                <div className="flex items-center gap-4">
                  <div className="p-2.5 bg-blue-500/10 rounded-2xl border border-blue-500/20 shadow-inner">
                    <Workflow className="h-6 w-6 text-blue-400 animate-pulse" />
                  </div>
                  <div>
                    <h4 className="font-black text-lg text-slate-100 tracking-tight">
                      {isAddingTemplate ? "定制研判分析工作流模板" : `装调分析模板: ${templateForm.name}`}
                    </h4>
                    <p className="text-xs text-slate-500 mt-1 font-medium">采用可视化拖拽流程组装，连接媒介、算法、样本与决策智能体</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => { setEditingTemplateId(null); setIsAddingTemplate(false); }}
                  className="text-xs text-slate-400 hover:text-white font-black flex items-center gap-2 bg-slate-900/80 hover:bg-slate-800 border border-white/5 px-5 py-2.5 rounded-xl transition-all duration-300 hover:shadow-lg active:scale-95 cursor-pointer"
                >
                  <Undo className="h-4 w-4" /> 返回模板列表
                </button>
              </div>

              {/* Step 1: Base Metadata Form */}
              <div className="bg-slate-900/20 backdrop-blur-sm border border-white/5 p-6 rounded-3xl space-y-6 shadow-inner relative group">
                <div className="absolute top-0 left-0 w-1 h-full bg-blue-500/20 rounded-full group-hover:bg-blue-500/40 transition-colors" />
                <div className="text-xs font-black text-slate-200 flex items-center gap-2 uppercase tracking-widest">
                  <div className="h-6 w-6 rounded-lg bg-blue-500/10 border border-blue-500/20 flex items-center justify-center">
                    <Sliders className="h-3.5 w-3.5 text-blue-400" />
                  </div>
                  第一步：配置分析场景基本信息
                </div>
                <div className="grid grid-cols-1 md:grid-cols-12 gap-5">
                  <div className="md:col-span-3 space-y-2">
                    <label className="text-[10px] text-slate-500 font-black uppercase tracking-[0.15em]">唯一标识 ID</label>
                    <input
                      type="text"
                      disabled={!isAddingTemplate}
                      value={templateForm.id || ""}
                      onChange={(e) => setTemplateForm({ ...templateForm, id: e.target.value })}
                      className="w-full bg-slate-950/80 border border-white/5 rounded-xl p-3 text-xs text-slate-100 font-bold focus:outline-none focus:border-blue-500/50 focus:ring-4 focus:ring-blue-500/5 transition-all disabled:opacity-30 placeholder:text-slate-700"
                      placeholder="如: factory-hazard-custom"
                    />
                  </div>
                  <div className="md:col-span-4 space-y-2">
                    <label className="text-[10px] text-slate-500 font-black uppercase tracking-[0.15em]">分析模板名称</label>
                    <input
                      type="text"
                      value={templateForm.name || ""}
                      onChange={(e) => setTemplateForm({ ...templateForm, name: e.target.value })}
                      className="w-full bg-slate-950/80 border border-white/5 rounded-xl p-3 text-xs text-slate-100 font-bold focus:outline-none focus:border-blue-500/50 focus:ring-4 focus:ring-blue-500/5 transition-all placeholder:text-slate-700"
                      placeholder="如: 安全通道阻碍物检测"
                    />
                  </div>
                  <div className="md:col-span-3 space-y-2">
                    <label className="text-[10px] text-slate-500 font-black uppercase tracking-[0.15em] flex items-center gap-1.5">
                      <Tag className="h-3 w-3 text-blue-400" />
                      所属业务分类
                    </label>
                    <input
                      type="text"
                      list="ops-template-category-suggestions"
                      value={templateForm.category || ""}
                      onChange={(e) => setTemplateForm({ ...templateForm, category: e.target.value })}
                      className="w-full bg-slate-950/80 border border-white/5 rounded-xl p-3 text-xs text-slate-100 font-bold focus:outline-none focus:border-blue-500/50 focus:ring-4 focus:ring-blue-500/5 transition-all placeholder:text-slate-600"
                      placeholder="请选择或输入新分类"
                    />
                    <datalist id="ops-template-category-suggestions">
                      {allCategorySuggestions.map((cat) => (
                        <option key={cat} value={cat} />
                      ))}
                    </datalist>
                    <div className="flex flex-wrap items-center gap-1 pt-0.5">
                      {allCategorySuggestions.map((cat) => {
                        const isPicked = (templateForm.category || "").trim() === cat;
                        return (
                          <button
                            key={cat}
                            type="button"
                            onClick={() => setTemplateForm({ ...templateForm, category: isPicked ? "" : cat })}
                            className={`rounded-md px-2 py-0.5 text-[10px] font-semibold border transition-colors cursor-pointer ${
                              isPicked
                                ? "bg-blue-600/25 border-blue-500/50 text-blue-300"
                                : "bg-slate-900/70 border-slate-800 text-slate-400 hover:text-slate-200"
                            }`}
                          >
                            {cat}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <div className="md:col-span-2 space-y-2">
                    <label className="text-[10px] text-slate-500 font-black uppercase tracking-[0.15em]">
                      排序序号
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={templateOrderInput}
                      onChange={(e) => setTemplateOrderInput(e.target.value.replace(/\D/g, ""))}
                      className="w-full bg-slate-950/80 border border-white/5 rounded-xl p-3 text-xs text-slate-100 font-mono font-bold focus:outline-none focus:border-blue-500/50 focus:ring-4 focus:ring-blue-500/5 transition-all placeholder:text-slate-600"
                      placeholder={
                        isAddingTemplate
                          ? `留空排末尾 (1-${configs.templates.length + 1})`
                          : `1-${configs.templates.length}`
                      }
                    />
                    <div className="text-[10px] text-slate-500">
                      {isAddingTemplate
                        ? `可选填 1 ~ ${configs.templates.length + 1}`
                        : `当前范围 1 ~ ${configs.templates.length}`}
                    </div>
                  </div>
                  <div className="md:col-span-12 space-y-2">
                    <label className="text-[10px] text-slate-500 font-black uppercase tracking-[0.15em]">业务诊断场景描述</label>
                    <input
                      type="text"
                      value={templateForm.description || ""}
                      onChange={(e) => setTemplateForm({ ...templateForm, description: e.target.value })}
                      className="w-full bg-slate-950/80 border border-white/5 rounded-xl p-3 text-xs text-slate-100 font-bold focus:outline-none focus:border-blue-500/50 focus:ring-4 focus:ring-blue-500/5 transition-all placeholder:text-slate-700"
                      placeholder="一句话写明此模板给用户解决的具体业务痛点和功能定位"
                    />
                  </div>
                </div>
              </div>

              {/* Step 2: Visual Workflow Designer Container */}
              <div className="space-y-4">
                <div className="flex items-center justify-between px-2">
                  <div className="text-xs font-black text-slate-200 flex items-center gap-2 uppercase tracking-widest">
                    <div className="h-6 w-6 rounded-lg bg-purple-500/10 border border-purple-500/20 flex items-center justify-center">
                      <Layers className="h-3.5 w-3.5 text-purple-400" />
                    </div>
                    第二步：多模态研判流画布组装
                  </div>
                  <div className="flex items-center gap-4">
                    <span className="text-[10px] text-slate-500 font-bold">💡 拖拽左侧要素到画布，连接逻辑触点</span>
                    <button
                      type="button"
                      onClick={resetFlowchartLayout}
                      className="text-slate-400 hover:text-white bg-slate-900 border border-white/5 px-3 py-1.5 rounded-lg text-[10px] font-black transition-all hover:bg-slate-800 active:scale-95 cursor-pointer"
                    >
                      🔄 重置画布布局
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 h-[750px]">
                  {/* Left Sidebar: Components Palette Deck */}
                  <div className="lg:col-span-3 h-full overflow-hidden flex flex-col bg-slate-950/40 backdrop-blur-sm border border-white/5 rounded-[2rem] shadow-inner">
                    <div className="p-6 border-b border-white/5 bg-slate-900/20">
                      <h5 className="text-[11px] font-black text-slate-200 flex items-center gap-2 uppercase tracking-[0.2em]">
                        <Sliders className="h-4 w-4 text-blue-400" />
                        算法要素池
                      </h5>
                    </div>

                    <div className="flex-1 overflow-y-auto custom-scrollbar p-5 space-y-6">
                      {/* 1. Decision Agents */}
                      <div className="space-y-3">
                        <div className="text-[10px] font-black text-slate-500 uppercase tracking-widest flex items-center gap-2">
                          <Bot className="h-4 w-4 text-purple-400" />
                          决策智能体 ({configs.agents.length})
                        </div>
                        <div className="grid grid-cols-1 gap-3">
                          {configs.agents.map(agent => {
                            const isCurrent = templateForm.agentId === agent.id;
                            return (
                              <div
                                key={agent.id}
                                draggable
                                onDragStart={(e) => {
                                  setDraggingResource({ type: 'agent', id: agent.id });
                                  e.dataTransfer.setData("application/json", JSON.stringify({ type: 'agent', id: agent.id }));
                                }}
                                onDragEnd={() => setDraggingResource(null)}
                                className={`p-3.5 rounded-2xl border text-xs transition-all duration-300 cursor-grab active:cursor-grabbing group relative ${isCurrent
                                  ? "bg-purple-500/10 border-purple-500/40 text-purple-200 shadow-[0_8px_20px_-5px_rgba(168,85,247,0.2)]"
                                  : "bg-slate-900/40 border-white/5 hover:border-slate-700 text-slate-400 hover:text-slate-200 hover:bg-slate-900/60"
                                  }`}
                              >
                                <div className="font-black flex items-center justify-between">
                                  <span className="truncate max-w-[120px]">{agent.name}</span>
                                  <span className="text-[8px] bg-slate-950 border border-white/5 px-2 py-0.5 rounded-lg text-slate-500 font-black tracking-tighter">
                                    {agent.model.includes("flash") ? "FLASH" : "PRO"}
                                  </span>
                                </div>
                                <p className="text-[10px] text-slate-500 line-clamp-1 mt-1.5 font-medium leading-relaxed">{agent.systemInstruction}</p>

                                <div className="flex items-center justify-between mt-3 pt-3 border-t border-white/5 opacity-0 group-hover:opacity-100 transition-all duration-300 transform translate-y-1 group-hover:translate-y-0">
                                  <span className="text-[9px] text-slate-600 font-bold uppercase">Ready to bind</span>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setTemplateForm(prev => ({ ...prev, agentId: agent.id }));
                                      triggerNotification(`已绑定决策智能体: ${agent.name}`);
                                    }}
                                    className="bg-purple-600 hover:bg-purple-500 text-white px-2.5 py-1 rounded-lg text-[9px] font-black transition-all shadow-lg active:scale-95 cursor-pointer"
                                  >
                                    {isCurrent ? "已绑定" : "+ 连接"}
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>

                      {/* 2. Analytical Skills */}
                      <div className="space-y-3 pt-4 border-t border-white/5">
                        <div className="text-[10px] font-black text-slate-500 uppercase tracking-widest flex items-center gap-2">
                          <Zap className="h-4 w-4 text-amber-400" />
                          认知分析技能 ({configs.skills.filter(s => templateForm.type === "multimodal" || s.type === "both" || s.type === templateForm.type || (templateForm.type === "video" && s.type === "image")).length})
                        </div>
                        <div className="grid grid-cols-1 gap-3">
                          {configs.skills.filter(s => templateForm.type === "multimodal" || s.type === "both" || s.type === templateForm.type || (templateForm.type === "video" && s.type === "image")).map(skill => {
                            const isMounted = (templateForm.skillIds || []).includes(skill.id);
                            return (
                              <div
                                key={skill.id}
                                draggable
                                onDragStart={(e) => {
                                  setDraggingResource({ type: 'skill', id: skill.id });
                                  e.dataTransfer.setData("application/json", JSON.stringify({ type: 'skill', id: skill.id }));
                                }}
                                onDragEnd={() => setDraggingResource(null)}
                                className={`p-3.5 rounded-2xl border text-xs transition-all duration-300 cursor-grab active:cursor-grabbing group relative ${isMounted
                                  ? "bg-amber-500/10 border-amber-500/40 text-amber-200 shadow-[0_8px_20px_-5px_rgba(245,158,11,0.2)]"
                                  : "bg-slate-900/40 border-white/5 hover:border-slate-700 text-slate-400 hover:text-slate-200 hover:bg-slate-900/60"
                                  }`}
                              >
                                <div className="font-black truncate">{skill.name}</div>
                                <p className="text-[10px] text-slate-500 line-clamp-1 mt-1.5 font-medium leading-relaxed">{skill.description}</p>

                                <div className="flex items-center justify-between mt-3 pt-3 border-t border-white/5 opacity-0 group-hover:opacity-100 transition-all duration-300 transform translate-y-1 group-hover:translate-y-0">
                                  <span className="text-[9px] text-slate-600 font-bold uppercase">Attach skill</span>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      handleToggleSkillInTemplate(skill.id);
                                      triggerNotification(isMounted ? `已卸载专业技能: ${skill.name}` : `已挂载专业技能: ${skill.name}`);
                                    }}
                                    className="bg-amber-600 hover:bg-amber-500 text-white px-2.5 py-1 rounded-lg text-[9px] font-black transition-all shadow-lg active:scale-95 cursor-pointer"
                                  >
                                    {isMounted ? "已挂载" : "+ 挂载"}
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>

                      {/* 3. Sample Libraries */}
                      <div className="space-y-3 pt-4 border-t border-white/5">
                        <div className="text-[10px] font-black text-slate-500 uppercase tracking-widest flex items-center gap-2">
                          <Database className="h-4 w-4 text-emerald-400" />
                          标准样本库 ({configs.samples.filter(s => templateForm.type === "multimodal" || s.type === "both" || s.type === templateForm.type || (templateForm.type === "video" && s.type === "image")).length})
                        </div>
                        <div className="grid grid-cols-1 gap-3">
                          {configs.samples.filter(s => templateForm.type === "multimodal" || s.type === "both" || s.type === templateForm.type || (templateForm.type === "video" && s.type === "image")).map(lib => {
                            const isCurrent = templateForm.sampleLibraryId === lib.id;
                            return (
                              <div
                                key={lib.id}
                                draggable
                                onDragStart={(e) => {
                                  setDraggingResource({ type: 'sample', id: lib.id });
                                  e.dataTransfer.setData("application/json", JSON.stringify({ type: 'sample', id: lib.id }));
                                }}
                                onDragEnd={() => setDraggingResource(null)}
                                className={`p-3.5 rounded-2xl border text-xs transition-all duration-300 cursor-grab active:cursor-grabbing group relative ${isCurrent
                                  ? "bg-emerald-500/10 border-emerald-500/40 text-emerald-200 shadow-[0_8px_20px_-5px_rgba(168,85,247,0.2)]"
                                  : "bg-slate-900/40 border-white/5 hover:border-slate-700 text-slate-400 hover:text-slate-200 hover:bg-slate-900/60"
                                  }`}
                              >
                                <div className="font-black flex items-center justify-between">
                                  <span className="truncate max-w-[120px]">{lib.name}</span>
                                  <span className="text-[8px] bg-slate-950 border border-white/5 px-2 py-0.5 rounded-lg text-slate-500 font-black tracking-tighter">
                                    {lib.samples?.length || 0} ITEMS
                                  </span>
                                </div>
                                <p className="text-[10px] text-slate-500 line-clamp-1 mt-1.5 font-medium leading-relaxed">{lib.description}</p>

                                <div className="flex items-center justify-between mt-3 pt-3 border-t border-white/5 opacity-0 group-hover:opacity-100 transition-all duration-300 transform translate-y-1 group-hover:translate-y-0">
                                  <span className="text-[9px] text-slate-600 font-bold uppercase">Sync data</span>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setTemplateForm(prev => ({ ...prev, sampleLibraryId: lib.id }));
                                      triggerNotification(`已连接对照样本库: ${lib.name}`);
                                    }}
                                    className="bg-emerald-600 hover:bg-emerald-500 text-white px-2.5 py-1 rounded-lg text-[9px] font-black transition-all shadow-lg active:scale-95 cursor-pointer"
                                  >
                                    {isCurrent ? "已连接" : "+ 匹配"}
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Right Flowchart Workspace Canvas */}
                  <div className="lg:col-span-9 h-full flex flex-col relative group/canvas">
                    {/* Interactive Help + Floating Add Node Action Toolbar - FIXED AT TOP */}
                    <div className="sticky top-0 z-40 bg-[#02040a] border-t border-x border-white/5 rounded-t-[2rem] px-4 py-3 flex items-center justify-between gap-4 shadow-sm backdrop-blur-md">
                      {/* Interactive Help instructions */}
                      <div className="flex items-center gap-2 text-[10px] text-slate-300">
                        <span className="inline-flex h-2 w-2 rounded-full bg-cyan-400 animate-ping" />
                        <span>
                          {connectingFrom
                            ? `【组装模式】已选中输出端 [ ${connectingFrom} ]，现在请点击目标节点左侧的【输入圆点】以连接！`
                            : "【拖拽与自定义画布装配】点击节点右侧 [输出圆点] 引出连线，再点击另一节点左侧 [输入圆点] 即可建立自定义工作流！点击线缆即可删除。"}
                        </span>
                        {connectingFrom && (
                          <button
                            type="button"
                            onClick={() => setConnectingFrom(null)}
                            className="bg-slate-800 hover:bg-slate-700 text-white font-mono px-1.5 py-0.5 rounded font-bold transition-all text-[9px]"
                          >
                            取消
                          </button>
                        )}
                      </div>

                      {/* Floating Add Node Action Toolbar */}
                      <div className="flex items-center gap-1.5 shrink-0 bg-slate-900/50 p-1.5 rounded-lg border border-white/5">
                        <span className="text-[9px] text-slate-400 font-bold px-1 uppercase tracking-wider">增加节点:</span>
                        <button
                          type="button"
                          onClick={() => handleAddNode("skills")}
                          className="bg-amber-950/40 border border-amber-900/50 hover:bg-amber-900/40 text-amber-400 text-[10px] font-bold px-2 py-1 rounded-lg flex items-center gap-1 transition-all"
                        >
                          <Zap className="h-3.5 w-3.5" />
                          算法技能
                        </button>
                        <button
                          type="button"
                          onClick={() => handleAddNode("sample")}
                          className="bg-emerald-950/40 border border-emerald-900/50 hover:bg-emerald-900/40 text-emerald-400 text-[10px] font-bold px-2 py-1 rounded-lg flex items-center gap-1 transition-all"
                        >
                          <Database className="h-3.5 w-3.5" />
                          对照样本库
                        </button>
                        <button
                          type="button"
                          onClick={() => handleAddNode("agent")}
                          className="bg-purple-950/40 border border-purple-900/50 hover:bg-purple-900/40 text-purple-400 text-[10px] font-bold px-2 py-1 rounded-lg flex items-center gap-1 transition-all"
                        >
                          <Bot className="h-3.5 w-3.5" />
                          智能体
                        </button>
                        <button
                          type="button"
                          onClick={() => handleAddNode("router")}
                          className="bg-blue-950/40 border border-blue-900/50 hover:bg-blue-900/40 text-blue-400 text-[10px] font-bold px-2 py-1 rounded-lg flex items-center gap-1 transition-all"
                        >
                          <Workflow className="h-3.5 w-3.5" />
                          决策分流
                        </button>
                        <button
                          type="button"
                          onClick={() => handleAddNode("merge")}
                          className="bg-pink-950/40 border border-pink-900/50 hover:bg-pink-900/40 text-pink-400 text-[10px] font-bold px-2 py-1 rounded-lg flex items-center gap-1 transition-all"
                        >
                          <Layers className="h-3.5 w-3.5" />
                          并联汇聚
                        </button>
                      </div>
                    </div>

                    <div
                      ref={canvasRef}
                      onScroll={handleCanvasScroll}
                      className="flow-canvas-container relative w-full flex-1 min-h-0 bg-[#02040a] border-b border-x border-white/5 rounded-b-[2rem] overflow-auto [&::-webkit-scrollbar]:hidden shadow-2xl select-none"
                      onMouseMove={handleCanvasMouseMove}
                      onMouseUp={handleCanvasMouseUp}
                      onMouseLeave={handleCanvasMouseUp}
                      onContextMenu={handleCanvasContextMenu}
                    >
                      {/* Grid overlay */}
                      <div className="absolute inset-0 w-[1450px] h-[480px] grid-bg pointer-events-none z-0" />


                      {/* SVG Cables Wires layer */}
                      <svg className="absolute inset-0 w-[1450px] h-[480px] pointer-events-none z-0">
                        <defs>
                          <linearGradient id="grad-input-skills" x1="0%" y1="0%" x2="100%" y2="0%">
                            <stop offset="0%" stopColor="#06b6d4" />
                            <stop offset="100%" stopColor="#10b981" />
                          </linearGradient>
                          <linearGradient id="grad-skills-sample" x1="0%" y1="0%" x2="100%" y2="0%">
                            <stop offset="0%" stopColor="#10b981" />
                            <stop offset="100%" stopColor="#f59e0b" />
                          </linearGradient>
                          <linearGradient id="grad-sample-agent" x1="0%" y1="0%" x2="100%" y2="0%">
                            <stop offset="0%" stopColor="#f59e0b" />
                            <stop offset="100%" stopColor="#3b82f6" />
                          </linearGradient>
                          <linearGradient id="grad-agent-output" x1="0%" y1="0%" x2="100%" y2="0%">
                            <stop offset="0%" stopColor="#3b82f6" />
                            <stop offset="100%" stopColor="#a855f7" />
                          </linearGradient>
                          <filter id="glow-filter" x="-20%" y="-20%" width="140%" height="140%">
                            <feGaussianBlur stdDeviation="3" result="blur" />
                            <feMerge>
                              <feMergeNode in="blur" />
                              <feMergeNode in="SourceGraphic" />
                            </feMerge>
                          </filter>
                        </defs>

                        {/* Connection Curves */}
                        {(templateForm.connections || [])
                          .filter(conn => canvasNodes.some(n => n.id === conn.from) && canvasNodes.some(n => n.id === conn.to))
                          .map((conn, idx) => {
                            const { sx, sy, ex, ey } = getConnectionCoords(conn.from, conn.to);
                            const dx = Math.abs(ex - sx);
                            const d = `M ${sx} ${sy} C ${sx + dx * 0.45} ${sy}, ${ex - dx * 0.45} ${ey}, ${ex} ${ey}`;

                            // Custom color gradient for different connection targets
                            const targetNode = canvasNodes.find(n => n.id === conn.to);
                            const targetType = targetNode?.type || "output";

                            let strokeColor = "url(#grad-input-skills)";
                            let dotColor = "#10b981";
                            if (targetType === "skills") {
                              strokeColor = "url(#grad-input-skills)";
                              dotColor = "#10b981";
                            } else if (targetType === "sample") {
                              strokeColor = "url(#grad-skills-sample)";
                              dotColor = "#f59e0b";
                            } else if (targetType === "agent") {
                              strokeColor = "url(#grad-sample-agent)";
                              dotColor = "#3b82f6";
                            } else if (targetType === "output") {
                              strokeColor = "url(#grad-agent-output)";
                              dotColor = "#a855f7";
                            } else if (targetType === "router") {
                              strokeColor = "url(#grad-skills-sample)";
                              dotColor = "#3b82f6";
                            } else if (targetType === "merge") {
                              strokeColor = "url(#grad-agent-output)";
                              dotColor = "#ec4899";
                            }

                            const pathId = `dynamic-path-${idx}`;
                            return (
                              <g key={`${conn.from}-${conn.to}-${idx}`}>
                                {/* Selection/Hover helper stroke */}
                                <path
                                  d={d}
                                  stroke="transparent"
                                  strokeWidth="12"
                                  fill="none"
                                  className="cursor-pointer pointer-events-auto"
                                  onClick={() => {
                                    handleDeleteConnection(idx);
                                  }}
                                  title="点击以删除此连接"
                                />
                                {/* Background dark shadow */}
                                <path d={d} stroke="#0f172a" strokeWidth="6" fill="none" />
                                {/* Main animated stroke */}
                                <path
                                  id={pathId}
                                  d={d}
                                  stroke={strokeColor}
                                  strokeWidth="3.5"
                                  fill="none"
                                  className="animate-flow-dash cursor-pointer pointer-events-auto"
                                  filter="url(#glow-filter)"
                                  onClick={() => {
                                    handleDeleteConnection(idx);
                                  }}
                                  title="点击以删除此连接"
                                />
                                {/* Flowing animated dot */}
                                <circle r="4.5" fill={dotColor} className="filter drop-shadow-[0_0_4px_#10b981]">
                                  <animateMotion dur="2.4s" repeatCount="indefinite">
                                    <mpath href={`#${pathId}`} />
                                  </animateMotion>
                                </circle>
                              </g>
                            );
                          })}
                      </svg>

                      {/* --- CONNECTION LINE DELETE BUTTON OVERLAYS --- */}
                      {(templateForm.connections || [])
                        .filter(conn => canvasNodes.some(n => n.id === conn.from) && canvasNodes.some(n => n.id === conn.to))
                        .map((conn, idx) => {
                          const { sx, sy, ex, ey } = getConnectionCoords(conn.from, conn.to);
                          const mx = (sx + ex) / 2;
                          const my = (sy + ey) / 2;
                          return (
                            <button
                              key={`del-conn-btn-${conn.from}-${conn.to}-${idx}`}
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleDeleteConnection(idx);
                              }}
                              className="absolute flex items-center justify-center w-5 h-5 rounded-full bg-slate-950 border border-slate-800 hover:border-red-500 hover:bg-red-950/60 text-slate-400 hover:text-white transition-all duration-150 z-30 cursor-pointer shadow-lg group hover:scale-125"
                              style={{ left: `${mx - 10}px`, top: `${my - 10}px` }}
                              title="点击删除此条流程连接线"
                            >
                              <X className="h-3 w-3 text-slate-400 group-hover:text-white" />
                            </button>
                          );
                        })}

                      {/* --- DYNAMIC CUSTOM INTERACTIVE CANVAS NODES --- */}
                      {canvasNodes.map((node) => {
                        const activeSkills = (node.skillIds || []).map(id => configs.skills.find(s => s.id === id)).filter(Boolean) as SkillConfig[];
                        const currentLib = configs.samples.find(s => s.id === node.sampleLibraryId);
                        const currentAgent = configs.agents.find(a => a.id === node.agentId);
                        const isGlow = (node.type === "skills" && draggingResource?.type === "skill") ||
                          (node.type === "sample" && draggingResource?.type === "sample") ||
                          (node.type === "agent" && draggingResource?.type === "agent");

                        const pos = nodePositions[node.id] || { x: node.x, y: node.y };

                        return (
                          <div
                            key={node.id}
                            className={`flow-node-container absolute bg-slate-900 border rounded-2xl p-3 flex flex-col justify-between flow-node-shadow transition-all z-10 ${isGlow
                              ? "border-amber-500 shadow-[0_0_15px_rgba(245,158,11,0.3)] scale-[1.02] bg-amber-950/10"
                              : "border-slate-800 node-active-glow"
                              }`}
                            style={{
                              left: `${pos.x}px`,
                              top: `${pos.y}px`,
                              width: node.type === "skills" ? "260px" :
                                node.type === "sample" ? "250px" :
                                  node.type === "agent" ? "260px" :
                                    node.type === "output" ? "240px" :
                                      node.type === "input" ? "230px" : "230px",
                              minHeight: node.type === "skills" ? "160px" : "130px"
                            }}
                            onDragOver={(e) => e.preventDefault()}
                            onContextMenu={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              const canvasEl = e.currentTarget.closest(".flow-canvas-container");
                              const rect = canvasEl?.getBoundingClientRect();
                              if (rect) {
                                const clickX = e.clientX - rect.left + (canvasEl?.scrollLeft || 0);
                                const clickY = e.clientY - rect.top + (canvasEl?.scrollTop || 0);
                                setContextMenu({
                                  x: clickX,
                                  y: clickY,
                                  visible: true,
                                  type: "node",
                                  targetId: node.id
                                });
                              }
                            }}
                            onDrop={(e) => {
                              e.preventDefault();
                              try {
                                const data = JSON.parse(e.dataTransfer.getData("application/json"));
                                if (node.type === "skills" && data.type === "skill") {
                                  const current = node.skillIds || [];
                                  if (!current.includes(data.id)) {
                                    setCanvasNodes(prev => prev.map(n => n.id === node.id ? { ...n, skillIds: [...current, data.id] } : n));
                                    triggerNotification("已挂载新诊断技能到该节点！");
                                  } else {
                                    triggerNotification("该专业技能已在此节点挂载。");
                                  }
                                } else if (node.type === "sample" && data.type === "sample") {
                                  setCanvasNodes(prev => prev.map(n => n.id === node.id ? { ...n, sampleLibraryId: data.id } : n));
                                  triggerNotification("该节点已关联样本对比库！");
                                } else if (node.type === "agent" && data.type === "agent") {
                                  setCanvasNodes(prev => prev.map(n => n.id === node.id ? { ...n, agentId: data.id } : n));
                                  triggerNotification("该节点已挂载决策智能体！");
                                } else {
                                  triggerNotification(`节点类型不匹配！当前节点不支持拖入该技能/样本/智能体。`);
                                }
                              } catch (err) {
                                console.error(err);
                              }
                            }}
                          >
                            {/* Drag Handle Header */}
                            <div
                              className="flex items-center justify-between cursor-grab active:cursor-grabbing border-b border-slate-800 pb-1.5"
                              onMouseDown={(e) => handleNodeMouseDown(node.id, e)}
                            >
                              <span className="text-[10px] font-bold text-slate-400 flex items-center gap-1 uppercase tracking-wider truncate max-w-[150px]">
                                <span className="h-1.5 w-1.5 bg-cyan-400 rounded-full animate-pulse" />
                                {node.name}
                              </span>
                              <div className="flex items-center gap-1">
                                <span className={`text-[8px] px-1.5 py-0.5 rounded font-mono uppercase tracking-wider scale-90 ${node.type === "input" ? "bg-cyan-950 text-cyan-400" :
                                  node.type === "skills" ? "bg-amber-950 text-amber-400" :
                                    node.type === "sample" ? "bg-emerald-950 text-emerald-400" :
                                      node.type === "agent" ? "bg-purple-950 text-purple-400" :
                                        node.type === "router" ? "bg-blue-950 text-blue-400" :
                                          node.type === "merge" ? "bg-pink-950 text-pink-400" :
                                            "bg-emerald-950 text-emerald-400"
                                  }`}>
                                  {node.type.toUpperCase()}
                                </span>
                                {node.id !== "input" && node.id !== "output" && (
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteNode(node.id)}
                                    className="text-slate-500 hover:text-red-400 transition-all p-0.5"
                                    title="删除此节点"
                                  >
                                    <X className="h-3 w-3" />
                                  </button>
                                )}
                              </div>
                            </div>

                            {/* Node Content based on type */}
                            <div className="flex-1 py-2 flex flex-col justify-center">
                              {node.type === "input" && (
                                <div className="space-y-1.5">
                                  <span className="text-[10px] text-slate-400">研判媒介类型:</span>
                                  <div className="grid grid-cols-2 gap-1.5">
                                    {([
                                      { id: "image", label: "图像识别" },
                                      { id: "video", label: "视频识别" },
                                      { id: "audio", label: "音频识别" },
                                      { id: "multimodal", label: "视频·音频" },
                                    ] as const).map((opt) => (
                                      <button
                                        key={opt.id}
                                        type="button"
                                        onClick={() => {
                                          setTemplateForm(prev => ({ ...prev, type: opt.id }));
                                          triggerNotification(`媒介已切换为【${opt.label}】`);
                                        }}
                                        className={`py-1 px-1.5 rounded-lg border text-[10px] font-bold flex items-center justify-center transition-all cursor-pointer ${templateForm.type === opt.id
                                          ? "bg-cyan-950/40 border-cyan-700 text-cyan-300"
                                          : "bg-slate-950 border-slate-900 text-slate-500 hover:text-slate-300"
                                          }`}
                                      >
                                        {opt.label}
                                      </button>
                                    ))}
                                  </div>
                                </div>
                              )}

                              {node.type === "skills" && (
                                <div className="space-y-1.5">
                                  {activeSkills.length > 0 ? (
                                    <div className="space-y-1.5 max-h-[120px] overflow-y-auto custom-scrollbar pr-1">
                                      {activeSkills.map(skill => (
                                        <div key={skill.id} className="flex items-center justify-between bg-slate-950 border border-slate-850 px-2 py-1 rounded-lg text-[10px] text-slate-300">
                                          <span className="truncate max-w-[150px] font-bold">{skill.name}</span>
                                          <button
                                            type="button"
                                            onClick={() => {
                                              const updatedIds = (node.skillIds || []).filter(id => id !== skill.id);
                                              setCanvasNodes(prev => prev.map(n => n.id === node.id ? { ...n, skillIds: updatedIds } : n));
                                              triggerNotification(`已卸载技能: ${skill.name}`);
                                            }}
                                            className="text-slate-500 hover:text-red-400 font-bold ml-1.5 transition-all"
                                            title="卸载技能"
                                          >
                                            <X className="h-3 w-3" />
                                          </button>
                                        </div>
                                      ))}
                                    </div>
                                  ) : (
                                    <div className="flex-1 border border-dashed border-slate-850 rounded-xl p-2.5 flex flex-col items-center justify-center text-center bg-slate-950/20">
                                      <Zap className="h-4 w-4 text-slate-600 animate-bounce" />
                                      <span className="text-[9px] text-slate-500 mt-1 font-bold">拖动算法技能到此卡片上</span>
                                    </div>
                                  )}
                                </div>
                              )}

                              {node.type === "sample" && (
                                <div className="space-y-1.5">
                                  {currentLib ? (
                                    <div className="space-y-1.5">
                                      <div className="flex items-center justify-between bg-slate-950 px-2 py-1 rounded-lg border border-slate-850">
                                        <div className="flex flex-col truncate">
                                          <span className="text-[10px] font-bold text-slate-200 truncate">{currentLib.name}</span>
                                          <span className="text-[8px] text-slate-500">{currentLib.samples?.length || 0} 个样本片</span>
                                        </div>
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setCanvasNodes(prev => prev.map(n => n.id === node.id ? { ...n, sampleLibraryId: "" } : n));
                                            triggerNotification("已卸载对照样本库。");
                                          }}
                                          className="text-slate-500 hover:text-red-400 p-0.5"
                                          title="解除绑定"
                                        >
                                          <X className="h-3 w-3" />
                                        </button>
                                      </div>

                                      <div className="flex flex-col gap-0.5">
                                        <span className="text-[8px] text-slate-400 font-bold uppercase tracking-wider">自选检索策略:</span>
                                        <select
                                          value={node.sampleLoadRule || "all"}
                                          onChange={(e) => {
                                            const rule = e.target.value as any;
                                            setCanvasNodes(prev => prev.map(n => n.id === node.id ? { ...n, sampleLoadRule: rule } : n));
                                          }}
                                          className="w-full bg-slate-950 border border-slate-850 rounded-lg py-1 px-1.5 text-[9px] text-emerald-400 font-bold focus:outline-none"
                                        >
                                          <option value="all">全量装载 (All)</option>
                                          <option value="top-3">高相似度 Top-3</option>
                                          <option value="random-1">随机推荐 1 条</option>
                                          <option value="none">暂不关联</option>
                                        </select>
                                      </div>
                                    </div>
                                  ) : (
                                    <div className="flex-1 border border-dashed border-slate-850 rounded-xl p-2.5 flex flex-col items-center justify-center text-center bg-slate-950/20">
                                      <Database className="h-4 w-4 text-slate-600 animate-bounce" />
                                      <span className="text-[9px] text-slate-500 mt-1 font-bold">拖动样本库到此卡片上</span>
                                    </div>
                                  )}
                                </div>
                              )}

                              {node.type === "agent" && (
                                <div className="space-y-1.5">
                                  {currentAgent ? (
                                    <div className="space-y-1">
                                      <div className="flex items-center justify-between bg-slate-950 px-2 py-1 rounded-lg border border-slate-850">
                                        <div className="flex flex-col truncate">
                                          <span className="text-[10px] font-bold text-slate-200 truncate">{currentAgent.name}</span>
                                          <span className="text-[8px] text-slate-400 font-mono">模型: {currentAgent.model}</span>
                                        </div>
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setCanvasNodes(prev => prev.map(n => n.id === node.id ? { ...n, agentId: "" } : n));
                                            triggerNotification("已解绑决策智能体。");
                                          }}
                                          className="text-slate-500 hover:text-red-400 p-0.5"
                                          title="解除绑定"
                                        >
                                          <X className="h-3 w-3" />
                                        </button>
                                      </div>
                                      <p className="text-[8px] text-slate-500 line-clamp-1 bg-slate-950/40 p-1 rounded border border-slate-850/50">
                                        {currentAgent.systemInstruction}
                                      </p>
                                    </div>
                                  ) : (
                                    <div className="flex-1 border border-dashed border-slate-850 rounded-xl p-2 flex flex-col items-center justify-center text-center bg-slate-950/20">
                                      <Bot className="h-4 w-4 text-slate-600 animate-bounce" />
                                      <span className="text-[9px] text-slate-500 mt-1 font-bold">拖动智能体到此卡片上</span>
                                    </div>
                                  )}
                                </div>
                              )}

                              {node.type === "router" && (
                                <div className="space-y-1.5">
                                  <span className="text-[8px] text-slate-400 font-bold uppercase tracking-wider">分流逻辑判定规则 Prompt:</span>
                                  <textarea
                                    value={node.routerRule || ""}
                                    rows={2}
                                    onChange={(e) => {
                                      const val = e.target.value;
                                      setCanvasNodes(prev => prev.map(n => n.id === node.id ? { ...n, routerRule: val } : n));
                                    }}
                                    className="w-full bg-slate-950 border border-slate-850 rounded-lg p-1.5 text-[10px] text-slate-200 focus:outline-none focus:border-blue-500 custom-scrollbar resize-none"
                                    placeholder="输入具体的判断规则..."
                                  />
                                </div>
                              )}

                              {node.type === "merge" && (
                                <div className="space-y-1.5">
                                  <span className="text-[8px] text-slate-400 font-bold uppercase tracking-wider">汇聚整合算法模式:</span>
                                  <select
                                    value={node.mergeMode || "parallel"}
                                    onChange={(e) => {
                                      const mode = e.target.value as any;
                                      setCanvasNodes(prev => prev.map(n => n.id === node.id ? { ...n, mergeMode: mode } : n));
                                    }}
                                    className="w-full bg-slate-950 border border-slate-850 rounded-lg py-1 px-1.5 text-[10px] text-pink-400 font-bold focus:outline-none"
                                  >
                                    <option value="parallel">并发融合同步决策 (Parallel)</option>
                                    <option value="sequence">顺序级联迭代审核 (Sequence)</option>
                                  </select>
                                </div>
                              )}

                              {node.type === "output" && (
                                <div className="space-y-1">
                                  <div className="flex items-center justify-between text-[9px]">
                                    <span className="text-slate-500">拓扑状态:</span>
                                    <span className="text-green-400 font-bold">● 活动就绪</span>
                                  </div>
                                  <p className="text-[8.5px] text-slate-500 leading-tight">
                                    整合多路分支认知成果，输出安全评估报告。
                                  </p>
                                </div>
                              )}
                            </div>

                            {/* Connection Ports */}
                            {node.type !== "input" && (
                              <button
                                type="button"
                                onClick={() => {
                                  if (connectingFrom && connectingFrom !== node.id) {
                                    handleCreateConnection(connectingFrom, node.id);
                                  }
                                }}
                                className={`absolute top-[50%] translate-y-[-50%] left-[-7px] h-3.5 w-3.5 rounded-full border border-slate-950 transition-all z-20 ${!!connectingFrom && connectingFrom !== node.id
                                  ? "bg-amber-400 scale-125 animate-ping"
                                  : "bg-slate-700 hover:bg-slate-400 hover:scale-125"
                                  }`}
                                title={connectingFrom ? "点击建立链路连接" : "输入端口"}
                              />
                            )}
                            {node.type !== "output" && (
                              <button
                                type="button"
                                onClick={() => {
                                  if (connectingFrom === node.id) {
                                    setConnectingFrom(null);
                                  } else {
                                    setConnectingFrom(node.id);
                                    triggerNotification(`已选择输出端【${node.name}】。请点击其它节点的输入端（左侧圆点）建立连接`);
                                  }
                                }}
                                className={`absolute top-[50%] translate-y-[-50%] right-[-7px] h-3.5 w-3.5 rounded-full border border-slate-950 shadow-lg transition-all z-20 ${connectingFrom === node.id
                                  ? "bg-amber-400 scale-125 animate-pulse shadow-[0_0_12px_#fbbf24]"
                                  : "bg-slate-500 hover:bg-slate-400 hover:scale-125"
                                  }`}
                                title="引出连接线"
                              />
                            )}
                          </div>
                        );
                      })}

                      {/* --- CONTEXT MENU FOR ADDING OR DELETING CUSTOM NODES --- */}
                      {contextMenu && contextMenu.visible && (
                        <>
                          <div
                            className="fixed inset-0 z-40 bg-transparent cursor-default"
                            onMouseDown={() => setContextMenu(null)}
                          />
                          <div
                            className="absolute bg-slate-950 border border-slate-850 p-1.5 rounded-2xl shadow-2xl z-50 min-w-[200px] backdrop-blur-md animate-scale-up"
                            style={{
                              left: `${contextMenu.x}px`,
                              top: `${contextMenu.y}px`,
                              boxShadow: "0 10px 30px -10px rgba(0,0,0,0.8), 0 0 0 1px rgba(255,255,255,0.05)"
                            }}
                            onContextMenu={(e) => e.preventDefault()}
                          >
                            {contextMenu.type === "canvas" ? (
                              <div className="space-y-1">
                                <div className="text-[9px] font-bold text-slate-500 uppercase px-2.5 py-1.5 tracking-wider border-b border-slate-900/60 flex items-center gap-1.5">
                                  <Plus className="h-3 w-3 text-blue-400" />
                                  画布快捷菜单
                                </div>
                                <button
                                  type="button"
                                  onClick={() => {
                                    handleAddNode("skills", { x: contextMenu.x, y: contextMenu.y });
                                    setContextMenu(null);
                                  }}
                                  className="w-full text-left px-2.5 py-1.5 rounded-xl hover:bg-amber-950/45 text-xs text-slate-300 hover:text-amber-300 flex items-center gap-2 transition-all cursor-pointer font-medium"
                                >
                                  <Zap className="h-3.5 w-3.5 text-amber-400" />
                                  + 认知分析技能节点 (Skills)
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    handleAddNode("sample", { x: contextMenu.x, y: contextMenu.y });
                                    setContextMenu(null);
                                  }}
                                  className="w-full text-left px-2.5 py-1.5 rounded-xl hover:bg-emerald-950/45 text-xs text-slate-300 hover:text-emerald-300 flex items-center gap-2 transition-all cursor-pointer font-medium"
                                >
                                  <Database className="h-3.5 w-3.5 text-emerald-400" />
                                  + 对照参考样本节点 (Sample)
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    handleAddNode("agent", { x: contextMenu.x, y: contextMenu.y });
                                    setContextMenu(null);
                                  }}
                                  className="w-full text-left px-2.5 py-1.5 rounded-xl hover:bg-purple-950/45 text-xs text-slate-300 hover:text-purple-300 flex items-center gap-2 transition-all cursor-pointer font-medium"
                                >
                                  <Bot className="h-3.5 w-3.5 text-purple-400" />
                                  + 决策诊断智能节点 (Agent)
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    handleAddNode("router", { x: contextMenu.x, y: contextMenu.y });
                                    setContextMenu(null);
                                  }}
                                  className="w-full text-left px-2.5 py-1.5 rounded-xl hover:bg-blue-950/45 text-xs text-slate-300 hover:text-blue-300 flex items-center gap-2 transition-all cursor-pointer font-medium"
                                >
                                  <Workflow className="h-3.5 w-3.5 text-blue-400" />
                                  + 决策分流判定节点 (Router)
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    handleAddNode("merge", { x: contextMenu.x, y: contextMenu.y });
                                    setContextMenu(null);
                                  }}
                                  className="w-full text-left px-2.5 py-1.5 rounded-xl hover:bg-pink-950/45 text-xs text-slate-300 hover:text-pink-300 flex items-center gap-2 transition-all cursor-pointer font-medium"
                                >
                                  <Layers className="h-3.5 w-3.5 text-pink-400" />
                                  + 多路并联汇聚节点 (Merge)
                                </button>
                              </div>
                            ) : (
                              <div className="space-y-1">
                                <div className="text-[9px] font-bold text-slate-500 uppercase px-2.5 py-1.5 tracking-wider border-b border-slate-900/60 flex items-center gap-1.5">
                                  <Wrench className="h-3 w-3 text-purple-400" />
                                  节点快捷操作
                                </div>
                                {contextMenu.targetId === "input" || contextMenu.targetId === "output" ? (
                                  <div className="px-2.5 py-1.5 text-[10px] text-slate-500 italic">
                                    基础终端节点不可删除
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      if (contextMenu.targetId) {
                                        handleDeleteNode(contextMenu.targetId);
                                      }
                                      setContextMenu(null);
                                    }}
                                    className="w-full text-left px-2.5 py-1.5 rounded-xl hover:bg-red-950/40 text-xs text-red-400 hover:text-red-350 flex items-center gap-2 transition-all cursor-pointer font-medium"
                                  >
                                    <Trash2 className="h-3.5 w-3.5 text-red-400 animate-pulse" />
                                    删除此流程节点 (Delete)
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        </>
                      )}
                    </div>

                    {/* --- GLOBAL WORKFLOW OVERVIEW MINIMAP --- */}
                    <div className="mt-4 shrink-0 bg-[#050811]/60 backdrop-blur-xl border border-white/5 p-5 rounded-[2.5rem] shadow-2xl relative z-10 overflow-hidden group/minimap">
                      {/* Decorative elements */}
                      <div className="absolute top-0 right-0 w-32 h-32 bg-cyan-500/5 blur-[60px] pointer-events-none" />
                      <div className="absolute bottom-0 left-0 w-32 h-32 bg-blue-500/5 blur-[60px] pointer-events-none" />

                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-4 relative z-10">
                        <div className="flex items-center gap-3">
                          <div className="p-2.5 rounded-2xl bg-gradient-to-br from-cyan-500/20 to-blue-500/20 border border-cyan-500/30 shadow-[0_0_20px_rgba(34,211,238,0.15)]">
                            <Eye className="h-5 w-5 text-cyan-400 animate-pulse" />
                          </div>
                          <div>
                            <div className="text-sm font-black text-slate-100 flex items-center gap-2 tracking-tight">
                              全局流程资产概览
                              <span className="text-[10px] bg-cyan-500/10 text-cyan-400 px-2 py-0.5 rounded-full font-mono border border-cyan-500/20 uppercase tracking-widest">
                                Radar
                              </span>
                            </div>
                            <p className="text-[10px] text-slate-500 font-medium mt-0.5">
                              实时监控画布节点拓扑。当前已部署: <span className="text-cyan-400 font-bold font-mono">{canvasNodes.length}</span> 节点
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-4">
                          {/* Legend details - Refined */}
                          <div className="hidden lg:flex items-center gap-3 px-4 py-2 bg-slate-950/40 border border-white/5 rounded-2xl">
                            {[
                              { label: '输入', color: 'bg-cyan-500' },
                              { label: '技能', color: 'bg-amber-500' },
                              { label: '样本', color: 'bg-emerald-500' },
                              { label: 'Agent', color: 'bg-purple-500' },
                              { label: '分流', color: 'bg-blue-500' },
                              { label: '汇聚', color: 'bg-pink-500' },
                              { label: '输出', color: 'bg-rose-500' }
                            ].map((item) => (
                              <span key={item.label} className="flex items-center gap-1.5 text-[9px] text-slate-400 font-bold uppercase tracking-tighter">
                                <span className={`w-1.5 h-1.5 rounded-full ${item.color} shadow-[0_0_8px_${item.color.replace('bg-', 'rgba(')},0.4)]`} />
                                {item.label}
                              </span>
                            ))}
                          </div>

                          <button
                            type="button"
                            onClick={() => {
                              if (canvasRef.current) {
                                canvasRef.current.scrollTo({ left: 0, top: 0, behavior: "smooth" });
                                triggerNotification("视口已重置到画布起点！");
                              }
                            }}
                            className="text-[10px] font-black bg-slate-950 hover:bg-cyan-500 text-slate-400 hover:text-white border border-white/5 hover:border-cyan-400 px-4 py-2 rounded-xl transition-all duration-300 flex items-center gap-2 cursor-pointer shadow-lg active:scale-95 group/reset"
                          >
                            <Undo className="h-3.5 w-3.5 group-hover/reset:-rotate-45 transition-transform" />
                            重置视角
                          </button>
                        </div>
                      </div>

                      {/* Minimap Track Canvas Area - Elevated HUD Style */}
                      <div
                        className="relative w-full h-[140px] bg-[#020306] border border-white/5 rounded-[1.5rem] overflow-hidden cursor-crosshair group/track select-none shadow-[inset_0_2px_20px_rgba(0,0,0,0.8)]"
                        onMouseDown={handleMinimapMouseDown}
                        onMouseMove={handleMinimapMouseMove}
                        onMouseUp={handleMinimapMouseUp}
                        onMouseLeave={handleMinimapMouseUp}
                      >
                        {/* Advanced Grid Background */}
                        <div className="absolute inset-0 opacity-[0.1] grid-bg pointer-events-none scale-110" />
                        <div className="absolute inset-0 opacity-[0.03] pointer-events-none bg-[radial-gradient(circle_at_center,_var(--tw-gradient-stops))] from-cyan-500 via-transparent to-transparent" />

                        {/* Scanline Effect */}
                        <div className="absolute inset-0 pointer-events-none bg-[linear-gradient(rgba(18,16,16,0)_50%,rgba(0,0,0,0.25)_50%),linear-gradient(90deg,rgba(255,0,0,0.02),rgba(0,255,0,0.01),rgba(0,0,255,0.02))] z-40 bg-[length:100%_2px,3px_100%]" />

                        {/* Render tiny representation of current connections as elegant paths */}
                        <svg className="absolute inset-0 w-full h-full pointer-events-none z-10">
                          <defs>
                            <linearGradient id="miniLineGradient" x1="0%" y1="0%" x2="100%" y2="0%">
                              <stop offset="0%" stopColor="rgba(34,211,238,0.2)" />
                              <stop offset="50%" stopColor="rgba(34,211,238,0.5)" />
                              <stop offset="100%" stopColor="rgba(34,211,238,0.2)" />
                            </linearGradient>
                          </defs>
                          {(templateForm.connections || [])
                            .filter(conn => canvasNodes.some(n => n.id === conn.from) && canvasNodes.some(n => n.id === conn.to))
                            .map((conn, idx) => {
                              const fromNode = canvasNodes.find(n => n.id === conn.from);
                              const toNode = canvasNodes.find(n => n.id === conn.to);
                              if (!fromNode || !toNode) return null;

                              const fromPos = nodePositions[fromNode.id] || { x: fromNode.x, y: fromNode.y };
                              const toPos = nodePositions[toNode.id] || { x: toNode.x, y: toNode.y };

                              const sx = (fromPos.x / 1500) * 100;
                              const sy = (fromPos.y / 500) * 100;
                              const ex = (toPos.x / 1500) * 100;
                              const ey = (toPos.y / 500) * 100;

                              return (
                                <line
                                  key={`mini-line-${idx}`}
                                  x1={`${sx}%`}
                                  y1={`${sy}%`}
                                  x2={`${ex}%`}
                                  y2={`${ey}%`}
                                  stroke="url(#miniLineGradient)"
                                  strokeWidth="1"
                                  className="opacity-40"
                                />
                              );
                            })}
                        </svg>

                        {/* Render tiny representation of current nodes - Glowy Dots */}
                        {canvasNodes.map((node) => {
                          const pos = nodePositions[node.id] || { x: node.x, y: node.y };
                          const pctX = (pos.x / 1500) * 100;
                          const pctY = (pos.y / 500) * 100;

                          // Color mapping by type - Enhanced
                          let nodeBg = "from-slate-500 to-slate-600";
                          let shadowColor = "rgba(100,116,139,0.5)";

                          if (node.type === "input") { nodeBg = "from-cyan-400 to-cyan-600"; shadowColor = "rgba(34,211,238,0.5)"; }
                          else if (node.type === "output") { nodeBg = "from-rose-400 to-rose-600"; shadowColor = "rgba(244,63,94,0.5)"; }
                          else if (node.type === "skills") { nodeBg = "from-amber-400 to-amber-600"; shadowColor = "rgba(245,158,11,0.5)"; }
                          else if (node.type === "sample") { nodeBg = "from-emerald-400 to-emerald-600"; shadowColor = "rgba(16,185,129,0.5)"; }
                          else if (node.type === "agent") { nodeBg = "from-purple-400 to-purple-600"; shadowColor = "rgba(168,85,247,0.5)"; }
                          else if (node.type === "router") { nodeBg = "from-blue-400 to-blue-600"; shadowColor = "rgba(59,130,246,0.5)"; }
                          else if (node.type === "merge") { nodeBg = "from-pink-400 to-pink-600"; shadowColor = "rgba(236,72,153,0.5)"; }

                          return (
                            <div
                              key={`mini-node-${node.id}`}
                              className={`absolute rounded-sm bg-gradient-to-br ${nodeBg} opacity-90 transition-all z-20 pointer-events-none`}
                              style={{
                                left: `${pctX}%`,
                                top: `${pctY}%`,
                                width: `${(getNodeDimensions(node.id, node.type).w / 1500) * 100}%`,
                                height: `${(getNodeDimensions(node.id, node.type).h / 500) * 100}%`,
                                boxShadow: `0 0 6px ${shadowColor}`,
                              }}
                            />
                          );
                        })}

                        {/* Render the viewport overlay frame - HUD Viewfinder Style */}
                        {(() => {
                          const frameLeft = (viewportState.scrollLeft / 1500) * 100;
                          const frameTop = (viewportState.scrollTop / 500) * 100;
                          const frameWidth = (viewportState.clientWidth / 1500) * 100;
                          const frameHeight = (viewportState.clientHeight / 500) * 100;

                          return (
                            <div
                              className="absolute border border-cyan-400/50 bg-cyan-400/5 rounded-xl pointer-events-none transition-all z-30 shadow-[0_0_25px_rgba(34,211,238,0.1)] group-hover/track:border-cyan-400"
                              style={{
                                left: `${Math.max(0, Math.min(100 - frameWidth, frameLeft))}%`,
                                top: `${Math.max(0, Math.min(100 - frameHeight, frameTop))}%`,
                                width: `${Math.min(100, frameWidth)}%`,
                                height: `${Math.min(100, frameHeight)}%`,
                              }}
                            >
                              {/* Corner accents */}
                              <div className="absolute -top-[1px] -left-[1px] w-3 h-3 border-t-2 border-l-2 border-cyan-400 rounded-tl-lg" />
                              <div className="absolute -top-[1px] -right-[1px] w-3 h-3 border-t-2 border-r-2 border-cyan-400 rounded-tr-lg" />
                              <div className="absolute -bottom-[1px] -left-[1px] w-3 h-3 border-b-2 border-l-2 border-cyan-400 rounded-bl-lg" />
                              <div className="absolute -bottom-[1px] -right-[1px] w-3 h-3 border-b-2 border-r-2 border-cyan-400 rounded-br-lg" />

                              {/* Center crosshair indicator */}
                              <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-4 h-4 opacity-20 flex items-center justify-center">
                                <div className="absolute w-full h-[1px] bg-cyan-400" />
                                <div className="absolute h-full w-[1px] bg-cyan-400" />
                              </div>
                            </div>
                          );
                        })()}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Step 3: Direct fields in expandable layout below flowchart */}
                <div className="bg-slate-900/20 backdrop-blur-sm border border-white/5 p-6 rounded-3xl space-y-6 shadow-inner relative group">
                  <div className="absolute top-0 left-0 w-1 h-full bg-blue-500/20 rounded-full group-hover:bg-blue-500/40 transition-colors" />
                  <div className="text-xs font-black text-slate-200 flex items-center gap-2 uppercase tracking-widest">
                    <div className="h-6 w-6 rounded-lg bg-blue-500/10 border border-blue-500/20 flex items-center justify-center">
                      <Sliders className="h-3.5 w-3.5 text-blue-400" />
                    </div>
                    第三步：装调分析交互提示语参数
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-12 gap-6">
                    <div className="md:col-span-4 space-y-2">
                      <label className="text-[10px] text-slate-500 font-black uppercase tracking-[0.15em]">UI 容器上传指引占位符</label>
                      <input
                        type="text"
                        value={templateForm.placeholder || ""}
                        onChange={(e) => setTemplateForm({ ...templateForm, placeholder: e.target.value })}
                        className="w-full bg-slate-950/80 border border-white/5 rounded-xl p-3 text-xs text-slate-100 font-bold focus:outline-none focus:border-blue-500/50 focus:ring-4 focus:ring-blue-500/5 transition-all placeholder:text-slate-700"
                        placeholder="如: 第一步：请点击或拖拽上传车间黄线通道实拍图像..."
                      />
                    </div>
                    <div className="md:col-span-8 space-y-2">
                      <label className="text-[10px] text-slate-500 font-black uppercase tracking-[0.15em]">基础智能分析指令 Prompt (作为研判底层注入)</label>
                      <textarea
                        value={templateForm.defaultPrompt || ""}
                        rows={3}
                        onChange={(e) => setTemplateForm({ ...templateForm, defaultPrompt: e.target.value })}
                        className="w-full bg-slate-950/80 border border-white/5 rounded-xl p-3 text-xs text-slate-100 font-bold focus:outline-none focus:border-blue-500/50 focus:ring-4 focus:ring-blue-500/5 transition-all placeholder:text-slate-700 custom-scrollbar resize-none"
                        placeholder="写入 AI 的底层默认分析 Prompt 规整指南"
                      />
                    </div>
                  </div>
                </div>

                {/* Action buttons */}
                <div className="flex justify-end gap-4 border-t border-white/5 pt-8">
                  <button
                    type="button"
                    onClick={() => { setEditingTemplateId(null); setIsAddingTemplate(false); }}
                    className="bg-slate-900/80 hover:bg-slate-800 text-slate-400 hover:text-white text-xs font-black py-3 px-8 rounded-xl border border-white/5 transition-all cursor-pointer active:scale-95"
                  >
                    取消装调
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveTemplate}
                    className="bg-gradient-to-r from-blue-600 to-blue-500 hover:from-blue-500 hover:to-blue-400 text-white text-xs font-black py-3 px-10 rounded-xl transition-all shadow-[0_10px_25px_-8px_rgba(37,99,235,0.5)] hover:shadow-[0_15px_30px_-8px_rgba(37,99,235,0.6)] hover:-translate-y-0.5 flex items-center gap-2.5 cursor-pointer active:scale-95"
                  >
                    <Save className="h-4 w-4" />
                    保存并封包研判工作流模板
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* SUB-PANEL 2: SAMPLE LIBRARY MAINTENANCE */}
      {activeSubTab === "libraries" && (
        <div className="space-y-4 animate-in fade-in duration-300">
          {!editingLibraryId && !isAddingLibrary ? (
            <div>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
                {configs.samples.map((lib) => (
                  <div
                    key={lib.id}
                    className="group bg-slate-900/40 backdrop-blur-xl border border-white/5 p-5 rounded-[1.5rem] flex flex-col justify-between hover:border-emerald-500/40 hover:bg-slate-900/70 transition-all duration-500 hover:shadow-[0_20px_40px_-15px_rgba(0,0,0,0.7)] hover:-translate-y-1.5 relative overflow-hidden"
                  >
                    {/* 3D Glass Effects */}
                    <div className="absolute -top-16 -right-16 w-32 h-32 bg-emerald-500/5 rounded-full blur-[40px] group-hover:bg-emerald-500/10 transition-colors" />
                    <div className="absolute top-0 left-0 w-full h-full bg-gradient-to-br from-white/[0.03] to-transparent pointer-events-none" />

                    <div className="space-y-4 relative z-10">
                      <div className="flex items-center justify-between">
                        <span className={`text-[8px] font-black uppercase tracking-[0.15em] px-2.5 py-1 rounded-lg border shadow-sm ${lib.type === "image"
                          ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/20 shadow-emerald-500/10"
                          : lib.type === "audio"
                            ? "bg-blue-500/10 text-blue-400 border-blue-500/20 shadow-blue-500/10"
                            : "bg-purple-500/10 text-purple-400 border-purple-500/20 shadow-purple-500/10"
                          }`}>
                          {lib.type === "image" ? tr("图像资产", "Image") : lib.type === "audio" ? tr("音频指纹", "Audio") : tr("混合", "Mixed")}
                        </span>
                        <div className="px-2 py-0.5 bg-slate-950/60 border border-white/5 rounded-full shadow-inner">
                          <span className="text-[9px] text-slate-500 font-mono font-black tracking-tighter">
                            <span className="text-emerald-400">{lib.samples?.length || 0}</span> DATA
                          </span>
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <h4 className="font-black text-slate-100 text-sm tracking-tight group-hover:text-emerald-400 transition-colors truncate">
                          {localizeResourceLabel(lang, lib.name)}
                        </h4>
                        <p className="text-[10px] text-slate-500 line-clamp-2 leading-relaxed font-medium italic">
                          {lib.description || tr("暂无描述信息...", "No description...")}
                        </p>
                      </div>

                      {/* Mini thumbnails - Elevated Display */}
                      <div className="bg-slate-950/80 border border-white/5 p-3 rounded-2xl flex items-center gap-2.5 overflow-x-auto custom-scrollbar shadow-[inset_0_2px_10px_rgba(0,0,0,0.5)] group/info">
                        {lib.samples && lib.samples.map((item, idx) => (
                          <button
                            type="button"
                            key={item.id || idx}
                            onClick={() => setPreviewSample(item)}
                            className="h-12 w-12 rounded-xl bg-slate-900 border border-white/5 hover:border-emerald-500/60 shrink-0 overflow-hidden flex items-center justify-center text-[10px] text-slate-500 font-mono cursor-pointer transition-all duration-500 relative group/thumb hover:-translate-y-1 hover:shadow-xl active:scale-90"
                            title={`预览: ${item.name}`}
                          >
                            {item.data ? (
                              <>
                                <img src={resolvePublicAssetUrl(item.data)} className="h-full w-full object-cover group-hover/thumb:scale-125 transition-transform duration-700" alt="sample" referrerPolicy="no-referrer" />
                                {item.audioData && (
                                  <div className="absolute bottom-1 right-1 bg-emerald-500 p-0.5 rounded shadow-lg animate-pulse">
                                    <Volume2 className="h-2 w-2 text-white" />
                                  </div>
                                )}
                                <div className="absolute inset-0 bg-emerald-500/40 opacity-0 group-hover/thumb:opacity-100 flex items-center justify-center transition-all duration-500 backdrop-blur-[1px]">
                                  <Eye className="h-4 w-4 text-white drop-shadow-lg" />
                                </div>
                              </>
                            ) : (
                              <div className="flex flex-col items-center gap-1">
                                <Mic className="h-4 w-4 text-emerald-400" />
                                <span className="text-[7px] font-black tracking-widest text-emerald-500/80 uppercase">Wave</span>
                              </div>
                            )}
                          </button>
                        ))}
                        {(!lib.samples || lib.samples.length === 0) && (
                          <div className="text-[9px] text-slate-600 italic py-2 font-bold w-full text-center tracking-widest opacity-50">EMPTY</div>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center justify-between pt-4 mt-5 border-t border-white/5 relative z-10">
                      <button
                        type="button"
                        onClick={() => handleDeleteLibrary(lib.id)}
                        className="p-2.5 bg-slate-950 hover:bg-red-500/10 border border-white/5 hover:border-red-500/30 text-slate-600 hover:text-red-400 rounded-xl transition-all duration-300 cursor-pointer shadow-lg active:scale-90"
                        title={tr("删除样本库", "Delete library")}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleStartEditLibrary(lib)}
                        className="flex-1 ml-3 py-2.5 bg-emerald-500/10 hover:bg-emerald-500 text-emerald-400 hover:text-white border border-emerald-500/30 hover:border-emerald-400 rounded-xl transition-all duration-500 cursor-pointer text-[10px] font-black flex items-center justify-center gap-2 shadow-lg group/btn"
                      >
                        <Edit3 className="h-3.5 w-3.5 group-hover:rotate-12 transition-transform" />
                        {tr("样本维护", "Manage Samples")}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            // Edit Library Form and individual samples manager
            <div className="bg-slate-950/40 backdrop-blur-md border border-white/5 p-8 rounded-[2.5rem] space-y-8 shadow-[0_20px_50px_rgba(0,0,0,0.5)] relative overflow-hidden">
              <div className="absolute top-0 right-0 w-[300px] h-[300px] bg-emerald-500/5 blur-[100px] pointer-events-none" />

              <div className="flex items-center justify-between border-b border-white/5 pb-6">
                <div className="flex items-center gap-4">
                  <div className="p-2.5 bg-emerald-500/10 rounded-2xl border border-emerald-500/20 shadow-inner">
                    <Database className="h-6 w-6 text-emerald-400 animate-pulse" />
                  </div>
                  <div>
                    <h4 className="font-black text-lg text-slate-100 tracking-tight">
                      {isAddingLibrary ? "📂 创建全新参考对比样本库" : `📂 维护样本库: ${libraryForm.name}`}
                    </h4>
                    <p className="text-xs text-slate-500 mt-1 font-medium">维护用于大模型对比推理的专业领域标准对比实证样本或声学特征文件</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => { setEditingLibraryId(null); setIsAddingLibrary(false); }}
                  className="text-xs text-slate-400 hover:text-white font-black flex items-center gap-2 bg-slate-900/80 hover:bg-slate-800 border border-white/5 px-5 py-2.5 rounded-xl transition-all duration-300 hover:shadow-lg active:scale-95 cursor-pointer"
                >
                  <Undo className="h-4 w-4" /> 返回列表
                </button>
              </div>

              {/* Base Metadata Form Fields */}
              <div className="grid grid-cols-1 md:grid-cols-12 gap-6">
                <div className="md:col-span-4 space-y-2">
                  <label className="text-[10px] text-slate-500 font-black uppercase tracking-[0.15em]">唯一识别 ID</label>
                  <input
                    type="text"
                    disabled={!isAddingLibrary}
                    value={libraryForm.id || ""}
                    onChange={(e) => setLibraryForm({ ...libraryForm, id: e.target.value })}
                    className="w-full bg-slate-950/80 border border-white/5 rounded-xl p-3 text-xs text-slate-100 font-bold focus:outline-none focus:border-emerald-500/50 focus:ring-4 focus:ring-emerald-500/5 transition-all disabled:opacity-40 placeholder:text-slate-700"
                    placeholder="例如: lib-hazard-ppe"
                  />
                </div>

                <div className="md:col-span-5 space-y-2">
                  <label className="text-[10px] text-slate-500 font-black uppercase tracking-[0.15em]">标准对照库名称</label>
                  <input
                    type="text"
                    value={libraryForm.name || ""}
                    onChange={(e) => setLibraryForm({ ...libraryForm, name: e.target.value })}
                    className="w-full bg-slate-950/80 border border-white/5 rounded-xl p-3 text-xs text-slate-100 font-bold focus:outline-none focus:border-emerald-500/50 focus:ring-4 focus:ring-emerald-500/5 transition-all placeholder:text-slate-700"
                    placeholder="例如: 压力表异常读数基准样本库"
                  />
                </div>

                <div className="md:col-span-3 space-y-2">
                  <label className="text-[10px] text-slate-500 font-black uppercase tracking-[0.15em]">支持的样本形态</label>
                  <select
                    disabled={!isAddingLibrary}
                    value={libraryForm.type || "image"}
                    onChange={(e) => setLibraryForm({ ...libraryForm, type: e.target.value as any })}
                    className="w-full bg-slate-950/80 border border-white/5 text-slate-100 rounded-xl p-3 text-xs font-bold focus:outline-none focus:border-emerald-500/50 focus:ring-4 focus:ring-emerald-500/5 transition-all disabled:opacity-40 cursor-pointer"
                  >
                    <option value="image">图像文件 (Images)</option>
                    <option value="audio">声音录音 (Audios)</option>
                  </select>
                </div>

                <div className="md:col-span-12 space-y-2">
                  <label className="text-[10px] text-slate-500 font-black uppercase tracking-[0.15em]">样本库描述</label>
                  <textarea
                    rows={2}
                    value={libraryForm.description || ""}
                    onChange={(e) => setLibraryForm({ ...libraryForm, description: e.target.value })}
                    className="w-full bg-slate-950/80 border border-white/5 rounded-xl p-3 text-xs text-slate-100 font-bold focus:outline-none focus:border-emerald-500/50 focus:ring-4 focus:ring-emerald-500/5 transition-all resize-none placeholder:text-slate-700 custom-scrollbar"
                    placeholder="简要说明此库主要存储哪些比对维度的实证样本..."
                  />
                </div>
              </div>

              {/* INDIVIDUAL SAMPLES LIST SECTION */}
              <div className="border-t border-white/5 pt-6 space-y-6">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="text-xs font-black text-slate-200 flex items-center gap-2 uppercase tracking-widest">
                    <div className="h-6 w-6 rounded-lg bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center">
                      <FolderOpen className="h-3.5 w-3.5 text-emerald-400" />
                    </div>
                    已关联对比样本片（共 {libraryForm.samples?.length || 0} 个）
                  </div>
                  {!isAddingSampleItem && (
                    <button
                      type="button"
                      onClick={() => setIsAddingSampleItem(true)}
                      className="bg-gradient-to-r from-emerald-600 to-emerald-500 hover:from-emerald-500 hover:to-emerald-400 text-white text-xs font-black py-2.5 px-5 rounded-xl flex items-center gap-2 transition-all shadow-[0_8px_20px_-6px_rgba(16,185,129,0.5)] hover:shadow-[0_12px_25px_-6px_rgba(16,185,129,0.6)] hover:-translate-y-0.5 active:scale-95 cursor-pointer animate-fade-in"
                    >
                      <Plus className="h-4 w-4" />
                      追加新单例样本
                    </button>
                  )}
                </div>

                {/* Adding new item panel */}
                {isAddingSampleItem && (
                  <div className="bg-slate-950/80 border border-white/5 p-6 rounded-2xl space-y-6 shadow-2xl relative overflow-hidden group/newitem">
                    <div className="absolute top-0 left-0 w-1 h-full bg-emerald-400/40" />
                    <div className="text-xs font-black text-emerald-400 flex items-center gap-2 uppercase tracking-widest border-b border-white/5 pb-4">
                      <PlusCircle className="h-4 w-4" />
                      新增标准对比参考样本 (支持图像或音频素材)
                    </div>

                    <div className="space-y-6">
                      {/* Name input */}
                      <div className="space-y-2">
                        <label className="text-[10px] text-slate-500 font-black uppercase tracking-[0.15em]">样本对比项名称</label>
                        <input
                          type="text"
                          value={sampleItemForm.name || ""}
                          onChange={(e) => setSampleItemForm({ ...sampleItemForm, name: e.target.value })}
                          className="w-full bg-slate-950/80 border border-white/5 rounded-xl p-3 text-xs text-slate-100 font-bold focus:outline-none focus:border-emerald-500/50 focus:ring-4 focus:ring-emerald-500/5 transition-all placeholder:text-slate-700"
                          placeholder="例如: 压力表超量程红色警戒范例 / 电机主轴承滚道磨损高频尖锐啸叫音"
                        />
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                        {/* Image file section */}
                        <div className="bg-slate-900/40 border border-white/5 p-5 rounded-2xl space-y-4">
                          <span className="text-[10px] font-black text-slate-300 flex items-center gap-2 uppercase tracking-wider">
                            <Camera className="h-4 w-4 text-cyan-400" />
                            1. 参考标准对比图片 (可选)
                          </span>

                          <input
                            type="text"
                            value={sampleItemForm.data || ""}
                            onChange={(e) => setSampleItemForm({ ...sampleItemForm, data: e.target.value })}
                            className="w-full bg-slate-950 border border-white/5 rounded-xl p-2.5 text-xs text-slate-300 focus:outline-none focus:border-emerald-500/50 transition-all placeholder:text-slate-700"
                            placeholder="输入 HTTPS 图像地址 或 选择本地上传"
                          />

                          <div className="flex items-center gap-3">
                            <input
                              type="file"
                              accept="image/*"
                              className="hidden"
                              id="new-sample-image-uploader"
                              onChange={(e) => {
                                const file = e.target.files?.[0];
                                if (!file) return;
                                if (!file.type.startsWith("image/")) {
                                  alert("请上传有效的图片格式文件！");
                                  return;
                                }
                                const reader = new FileReader();
                                reader.onload = () => {
                                  setSampleItemForm(prev => ({
                                    ...prev,
                                    data: reader.result as string,
                                    name: prev.name || file.name.split('.')[0]
                                  }));
                                  triggerNotification(`已载入本地图片: ${file.name}`);
                                };
                                reader.readAsDataURL(file);
                              }}
                            />
                            <label
                              htmlFor="new-sample-image-uploader"
                              className="flex items-center gap-2 px-4 py-2 bg-slate-950 hover:bg-slate-900 border border-white/5 hover:border-emerald-500/30 text-slate-200 text-[10px] font-black rounded-xl cursor-pointer transition-all select-none shadow-md hover:-translate-y-0.5"
                            >
                              <Upload className="h-3.5 w-3.5 text-cyan-400 animate-pulse" />
                              选择本地图片
                            </label>

                            {sampleItemForm.data && (
                              <button
                                type="button"
                                onClick={() => setSampleItemForm(prev => ({ ...prev, data: "" }))}
                                className="text-red-400 hover:text-red-300 text-[10px] font-bold bg-red-950/30 hover:bg-red-950/50 border border-red-900/20 px-3 py-1.5 rounded-lg transition-all"
                              >
                                清除图片
                              </button>
                            )}
                          </div>

                          {/* Image preview box */}
                          {sampleItemForm.data && (
                            <div className="border border-white/5 bg-slate-950 p-2 rounded-xl flex items-center justify-center max-h-[140px] overflow-hidden shadow-inner">
                              <img src={resolvePublicAssetUrl(sampleItemForm.data)} className="max-h-[120px] object-contain rounded-lg" alt="Uploaded Thumbnail" referrerPolicy="no-referrer" />
                            </div>
                          )}
                        </div>

                        {/* Audio file section */}
                        <div className="bg-slate-900/40 border border-white/5 p-5 rounded-2xl space-y-4">
                          <span className="text-[10px] font-black text-slate-300 flex items-center gap-2 uppercase tracking-wider">
                            <Mic className="h-4 w-4 text-blue-400" />
                            2. 参考标准对比声音 (可选)
                          </span>

                          <input
                            type="text"
                            value={sampleItemForm.audioData || ""}
                            onChange={(e) => setSampleItemForm({ ...sampleItemForm, audioData: e.target.value })}
                            className="w-full bg-slate-950 border border-white/5 rounded-xl p-2.5 text-xs text-slate-300 focus:outline-none focus:border-emerald-500/50 transition-all placeholder:text-slate-700"
                            placeholder="输入 HTTPS 音频地址 或 选择本地上传"
                          />

                          <div className="flex items-center gap-3">
                            <input
                              type="file"
                              accept="audio/*"
                              className="hidden"
                              id="new-sample-audio-uploader"
                              onChange={(e) => {
                                const file = e.target.files?.[0];
                                if (!file) return;
                                if (!file.type.startsWith("audio/")) {
                                  alert("请上传有效的音频格式文件！");
                                  return;
                                }
                                const reader = new FileReader();
                                reader.onload = () => {
                                  setSampleItemForm(prev => ({
                                    ...prev,
                                    audioData: reader.result as string,
                                    name: prev.name || file.name.split('.')[0]
                                  }));
                                  triggerNotification(`已载入本地音频: ${file.name}`);
                                };
                                reader.readAsDataURL(file);
                              }}
                            />
                            <label
                              htmlFor="new-sample-audio-uploader"
                              className="flex items-center gap-2 px-4 py-2 bg-slate-950 hover:bg-slate-900 border border-white/5 hover:border-emerald-500/30 text-slate-200 text-[10px] font-black rounded-xl cursor-pointer transition-all select-none shadow-md hover:-translate-y-0.5"
                            >
                              <Upload className="h-3.5 w-3.5 text-blue-400 animate-pulse" />
                              选择本地音频
                            </label>

                            {sampleItemForm.audioData && (
                              <button
                                type="button"
                                onClick={() => setSampleItemForm(prev => ({ ...prev, audioData: "" }))}
                                className="text-red-400 hover:text-red-300 text-[10px] font-bold bg-red-950/30 hover:bg-red-950/50 border border-red-900/20 px-3 py-1.5 rounded-lg transition-all"
                              >
                                清除音频
                              </button>
                            )}
                          </div>

                          {/* Audio player box */}
                          {sampleItemForm.audioData && (
                            <div className="border border-white/5 bg-slate-950 p-2 rounded-xl shadow-inner">
                              <audio src={sampleItemForm.audioData} controls className="w-full h-8 rounded" />
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Description input */}
                      <div className="space-y-2">
                        <label className="text-[10px] text-slate-500 font-black uppercase tracking-[0.15em]">样本特征规范与诊断特征描述</label>
                        <textarea
                          rows={3}
                          value={sampleItemForm.description || ""}
                          onChange={(e) => setSampleItemForm({ ...sampleItemForm, description: e.target.value })}
                          className="w-full bg-slate-950/80 border border-white/5 rounded-xl p-3 text-xs text-slate-100 font-bold focus:outline-none focus:border-emerald-500/50 focus:ring-4 focus:ring-emerald-500/5 transition-all resize-none leading-relaxed placeholder:text-slate-700 custom-scrollbar"
                          placeholder="在此详细说明该标准样板的工艺状态或频段声学特征。专家智能体在进行实时分析诊断时，会自动检索对比本描述规范！"
                        />
                      </div>
                    </div>
                    <div className="flex justify-end gap-3 border-t border-white/5 pt-4">
                      <button
                        type="button"
                        onClick={() => setIsAddingSampleItem(false)}
                        className="bg-slate-900 hover:bg-slate-800 text-slate-400 hover:text-white text-[11px] font-black py-2 px-5 rounded-lg border border-white/5 cursor-pointer transition-all active:scale-95"
                      >
                        取消
                      </button>
                      <button
                        type="button"
                        onClick={handleAddSampleItem}
                        className="bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-black py-2 px-6 rounded-lg cursor-pointer transition-all shadow-md active:scale-95"
                      >
                        追加进比对队列
                      </button>
                    </div>
                  </div>
                )}

                {/* Samples stack table list */}
                <div className="space-y-3">
                  {(!libraryForm.samples || libraryForm.samples.length === 0) ? (
                    <div className="text-center p-8 bg-slate-950/60 border border-white/5 rounded-2xl text-slate-500 text-xs italic tracking-wide">
                      此样本库中目前没有任何比对标准案例，请点击右上方“追加新单例样本”开始录入。
                    </div>
                  ) : (
                    libraryForm.samples.map((item, idx) => (
                      <div
                        key={item.id || idx}
                        className="p-4 bg-slate-900/40 backdrop-blur-sm border border-white/5 rounded-2xl flex flex-col sm:flex-row items-start sm:items-center gap-4 justify-between hover:border-emerald-500/35 hover:bg-slate-900/60 transition-all duration-300 shadow-sm relative overflow-hidden group/item"
                      >
                        <div className="flex items-center gap-4 flex-1 overflow-hidden">
                          {/* Left media visualizer with hover indicator */}
                          <button
                            type="button"
                            onClick={() => setPreviewSample(item)}
                            className="h-16 w-16 rounded-xl bg-slate-950 border border-white/5 overflow-hidden shrink-0 flex items-center justify-center text-xl hover:border-emerald-500/60 transition-all cursor-pointer relative group/thumb shadow-md"
                            title="点击放大预览/播放"
                          >
                            {libraryForm.type === "image" && item.data ? (
                              <>
                                <img src={resolvePublicAssetUrl(item.data)} className="h-full w-full object-cover group-hover/thumb:scale-110 transition-transform duration-500" alt="sample preview" referrerPolicy="no-referrer" />
                                <div className="absolute inset-0 bg-black/40 opacity-0 group-hover/thumb:opacity-100 flex items-center justify-center transition-opacity text-white">
                                  <Eye className="h-4 w-4" />
                                </div>
                              </>
                            ) : (
                              <div className="flex flex-col items-center gap-0.5">
                                <span className="text-lg group-hover/thumb:scale-110 transition-transform">🎙️</span>
                                <span className="text-[8px] font-mono text-emerald-500/80 font-bold tracking-widest uppercase">Wave</span>
                              </div>
                            )}
                          </button>

                          <div className="space-y-1 flex-1 overflow-hidden">
                            <span className="text-sm font-black text-slate-100 group-hover/item:text-emerald-400 transition-colors block">{item.name}</span>
                            <p className="text-xs text-slate-400 leading-relaxed font-medium line-clamp-2">{item.description}</p>

                            {/* Inline Audio Player for audio samples */}
                            {libraryForm.type === "audio" && item.data && (
                              <div className="pt-2 max-w-xs sm:max-w-md">
                                <audio
                                  src={item.data}
                                  controls
                                  className="w-full h-8 rounded-lg opacity-85 hover:opacity-100 transition-opacity bg-slate-950 border border-white/5"
                                />
                              </div>
                            )}

                            <span className="text-[9px] text-slate-600 font-mono line-clamp-1 block pt-1 select-all">资源路径: {item.data ? (item.data.startsWith("data:") ? "本地 Base64 数据编码" : item.data) : "未关联物理实体数据"}</span>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 sm:self-center shrink-0 w-full sm:w-auto justify-end border-t sm:border-t-0 border-white/5 pt-3 sm:pt-0 mt-3 sm:mt-0">
                          <button
                            type="button"
                            onClick={() => setPreviewSample(item)}
                            className="p-2.5 bg-slate-950 hover:bg-emerald-500/10 border border-white/5 hover:border-emerald-500/30 text-slate-400 hover:text-emerald-400 rounded-xl transition-all cursor-pointer shadow-md"
                            title="预览/播放样本"
                          >
                            <Eye className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteSampleItem(item.id)}
                            className="p-2.5 bg-slate-950 hover:bg-red-500/10 border border-white/5 hover:border-red-500/30 text-slate-500 hover:text-red-400 rounded-xl transition-all cursor-pointer shadow-md"
                            title="永久移除样本"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>

              {/* Master save footer */}
              <div className="flex justify-end gap-4 border-t border-white/5 pt-8">
                <button
                  type="button"
                  onClick={() => { setEditingLibraryId(null); setIsAddingLibrary(false); }}
                  className="bg-slate-900/80 hover:bg-slate-800 text-slate-400 hover:text-white text-xs font-black py-3 px-8 rounded-xl border border-white/5 transition-all cursor-pointer active:scale-95"
                >
                  放弃修改
                </button>
                <button
                  type="button"
                  onClick={handleSaveLibrary}
                  className="bg-gradient-to-r from-emerald-600 to-emerald-500 hover:from-emerald-500 hover:to-emerald-400 text-white text-xs font-black py-3 px-10 rounded-xl transition-all shadow-[0_10px_25px_-8px_rgba(16,185,129,0.5)] hover:shadow-[0_15px_30px_-8px_rgba(16,185,129,0.6)] hover:-translate-y-0.5 flex items-center gap-2.5 cursor-pointer active:scale-95"
                >
                  <Save className="h-4 w-4" />
                  保存整个样本库配置
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* SUB-PANEL 3: AI AGENT CONFIGURATION */}
      {activeSubTab === "agents" && (
        <div className="space-y-4 animate-in fade-in duration-300">
          {!editingAgentId && !isAddingAgent ? (
            <div>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
                {configs.agents.map((agent) => (
                  <div
                    key={agent.id}
                    className="group bg-slate-900/40 backdrop-blur-xl border border-white/5 p-5 rounded-[1.5rem] flex flex-col justify-between hover:border-purple-500/40 hover:bg-slate-900/70 transition-all duration-500 hover:shadow-[0_20px_40px_-15px_rgba(0,0,0,0.7)] hover:-translate-y-1.5 relative overflow-hidden"
                  >
                    {/* 3D Glass Effects */}
                    <div className="absolute -top-16 -right-16 w-32 h-32 bg-purple-500/5 rounded-full blur-[40px] group-hover:bg-purple-500/10 transition-colors" />
                    <div className="absolute top-0 left-0 w-full h-full bg-gradient-to-br from-white/[0.03] to-transparent pointer-events-none" />

                    <div className="space-y-4 relative z-10">
                      <div className="flex items-center justify-between">
                        <span className="text-[8px] bg-purple-500/10 text-purple-400 border border-purple-500/20 px-2 py-1 rounded-lg font-mono font-black tracking-[0.1em] shadow-sm">
                          {agent.model.split('-').slice(0, 2).join('-').toUpperCase()}
                        </span>
                        <div className="flex items-center gap-2 bg-slate-950/60 border border-white/5 px-2 py-1 rounded-xl shadow-inner">
                          <div className="flex flex-col items-end">
                            <span className="text-[6px] text-slate-500 font-black uppercase tracking-tighter">Temp</span>
                            <span className="text-[9px] text-purple-400 font-mono font-bold leading-none">{agent.temperature}</span>
                          </div>
                        </div>
                      </div>

                      <div className="space-y-2">
                        <h4 className="font-black text-slate-100 text-sm tracking-tight group-hover:text-purple-400 transition-colors flex items-center gap-2 truncate">
                          <div className="h-6 w-6 rounded-lg bg-purple-500/10 border border-purple-500/20 flex items-center justify-center shadow-inner">
                            <Bot className="h-3.5 w-3.5 text-purple-400" />
                          </div>
                          {agent.name}
                        </h4>
                        <div className="bg-slate-950/80 border border-white/5 p-4 rounded-2xl shadow-[inset_0_2px_10px_rgba(0,0,0,0.5)] relative overflow-hidden group/info min-h-[80px] flex flex-col justify-center">
                          <div className="absolute top-0 left-0 w-1 h-full bg-purple-500/40 shadow-[0_0_8px_rgba(168,85,247,0.3)]" />
                          <div className="text-[10px] text-slate-400 font-medium line-clamp-3 leading-relaxed italic relative z-10">
                            "{agent.systemInstruction}"
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center justify-between pt-4 mt-5 border-t border-white/5 relative z-10">
                      <button
                        type="button"
                        onClick={() => handleDeleteAgent(agent.id)}
                        className="p-2.5 bg-slate-950 hover:bg-red-500/10 border border-white/5 hover:border-red-500/30 text-slate-600 hover:text-red-400 rounded-xl transition-all duration-300 cursor-pointer shadow-lg active:scale-90"
                        title={tr("删除智能体", "Delete Agent")}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleStartEditAgent(agent)}
                        className="flex-1 ml-3 py-2.5 bg-purple-500/10 hover:bg-purple-500 text-purple-400 hover:text-white border border-purple-500/30 hover:border-purple-400 rounded-xl transition-all duration-500 cursor-pointer text-[10px] font-black flex items-center justify-center gap-2 shadow-lg group/btn"
                      >
                        <Edit3 className="h-3.5 w-3.5 group-hover:rotate-12 transition-transform" />
                        {tr("微调人设", "Configure Agent")}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            // Edit Agent Form
            <div className="bg-slate-950/40 backdrop-blur-md border border-white/5 p-8 rounded-[2.5rem] space-y-8 shadow-[0_20px_50px_rgba(0,0,0,0.5)] relative overflow-hidden animate-fade-in">
              <div className="absolute top-0 right-0 w-[300px] h-[300px] bg-purple-500/5 blur-[100px] pointer-events-none" />

              <div className="flex items-center justify-between border-b border-white/5 pb-4">
                <div className="flex items-center gap-3">
                  <div className="p-2.5 rounded-xl bg-purple-500/10 border border-purple-500/20">
                    <Bot className="h-4 w-4 text-purple-400 animate-pulse" />
                  </div>
                  <h4 className="font-black text-sm text-slate-200 uppercase tracking-wide">
                    {isAddingAgent ? "创建全新诊断智能体" : `微调 Agent: ${agentForm.name}`}
                  </h4>
                </div>
                <button
                  type="button"
                  onClick={() => { setEditingAgentId(null); setIsAddingAgent(false); }}
                  className="text-[10px] font-black uppercase tracking-wider text-slate-500 hover:text-slate-350 bg-slate-950 hover:bg-slate-900 border border-white/5 hover:border-white/10 px-4 py-2.5 rounded-xl transition-all flex items-center gap-1.5 shadow-md active:scale-95 cursor-pointer"
                >
                  <Undo className="h-3.5 w-3.5" /> 返回列表
                </button>
              </div>

              {/* Form entries */}
              <div className="grid grid-cols-1 md:grid-cols-12 gap-6 relative z-10">
                <div className="md:col-span-4 space-y-2">
                  <label className="text-[10px] text-slate-500 font-black uppercase tracking-[0.15em]">智能体唯一 ID</label>
                  <input
                    type="text"
                    disabled={!isAddingAgent}
                    value={agentForm.id || ""}
                    onChange={(e) => setAgentForm({ ...agentForm, id: e.target.value })}
                    className="w-full bg-slate-950/80 border border-white/5 rounded-xl p-3 text-xs text-slate-100 font-bold focus:outline-none focus:border-purple-500/50 focus:ring-4 focus:ring-purple-500/5 transition-all disabled:opacity-40 placeholder:text-slate-700"
                    placeholder="例如: agent-custom-ppe"
                  />
                </div>

                <div className="md:col-span-5 space-y-2">
                  <label className="text-[10px] text-slate-500 font-black uppercase tracking-[0.15em]">智能体角色命名</label>
                  <input
                    type="text"
                    value={agentForm.name || ""}
                    onChange={(e) => setAgentForm({ ...agentForm, name: e.target.value })}
                    className="w-full bg-slate-950/80 border border-white/5 rounded-xl p-3 text-xs text-slate-100 font-bold focus:outline-none focus:border-purple-500/50 focus:ring-4 focus:ring-purple-500/5 transition-all placeholder:text-slate-700"
                    placeholder="例如: 红外测温热像深度诊断 Agent"
                  />
                </div>

                <div className="md:col-span-3 space-y-2">
                  <label className="text-[10px] text-slate-500 font-black uppercase tracking-[0.15em]">大语言模型基座</label>
                  <select
                    value={agentForm.model || "gemini-2.5-flash"}
                    onChange={(e) => setAgentForm({ ...agentForm, model: e.target.value })}
                    className="w-full bg-slate-950/80 border border-white/5 text-slate-100 rounded-xl p-3 text-xs font-bold focus:outline-none focus:border-purple-500/50 focus:ring-4 focus:ring-purple-500/5 transition-all cursor-pointer"
                  >
                    <option value="gemini-2.5-flash">Gemini 2.5-Flash (推荐，高灵敏低时延)</option>
                    <option value="gemini-3.5-flash">Gemini 3.5-Flash (下一代，体验版)</option>
                    <option value="gemini-3.1-pro-preview">Gemini 3.1-Pro (深度精密分析)</option>
                  </select>
                </div>

                {/* System Instruction (HUGE) */}
                <div className="md:col-span-12 space-y-2">
                  <label className="text-[10px] text-slate-500 font-black uppercase tracking-[0.15em]">
                    系统内置人设与核心推理指令 (System Instruction)
                  </label>
                  <textarea
                    rows={8}
                    value={agentForm.systemInstruction || ""}
                    onChange={(e) => setAgentForm({ ...agentForm, systemInstruction: e.target.value })}
                    className="w-full bg-slate-950/80 border border-white/5 rounded-xl p-4 text-xs text-slate-100 font-mono leading-relaxed resize-y placeholder:text-slate-700 focus:outline-none focus:border-purple-500/50 focus:ring-4 focus:ring-purple-500/5 transition-all custom-scrollbar"
                    placeholder="请输入非常具体的、指导大模型执行多步推理分析的人设指令。"
                  />
                </div>

                {/* Temperature slider */}
                <div className="md:col-span-12 space-y-3 pt-2">
                  <div className="flex justify-between items-center">
                    <label className="text-[10px] text-slate-500 font-black uppercase tracking-[0.15em]">模型采样发散度 (Temperature)</label>
                    <span className="text-xs font-mono font-bold text-purple-400 bg-purple-500/10 border border-purple-500/20 px-2 py-0.5 rounded-md">{agentForm.temperature}</span>
                  </div>
                  <div className="relative w-full h-2 bg-slate-950 rounded-full border border-white/5 flex items-center">
                    <div
                      className="absolute left-0 top-0 bottom-0 bg-gradient-to-r from-purple-600 to-purple-400 rounded-full"
                      style={{ width: `${(agentForm.temperature ?? 0.1) * 100}%` }}
                    />
                    <input
                      type="range"
                      min="0.0"
                      max="1.0"
                      step="0.05"
                      value={agentForm.temperature ?? 0.1}
                      onChange={(e) => setAgentForm({ ...agentForm, temperature: parseFloat(e.target.value) })}
                      className="absolute inset-0 w-full h-full appearance-none bg-transparent cursor-pointer outline-none focus:outline-none [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:h-4 [&::-webkit-slider-thumb]:w-4 [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-purple-400 [&::-webkit-slider-thumb]:border-2 [&::-webkit-slider-thumb]:border-white [&::-webkit-slider-thumb]:shadow-lg [&::-webkit-slider-thumb]:transition-all [&::-webkit-slider-thumb]:hover:scale-125 [&::-moz-range-thumb]:h-4 [&::-moz-range-thumb]:w-4 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:bg-purple-400 [&::-moz-range-thumb]:border-2 [&::-moz-range-thumb]:border-white [&::-moz-range-thumb]:shadow-lg [&::-moz-range-thumb]:transition-all [&::-moz-range-thumb]:hover:scale-125"
                    />
                  </div>
                  <div className="flex justify-between text-[9px] text-slate-600 font-mono font-bold">
                    <span>0.0 (绝对精准/适合读取仪表)</span>
                    <span>0.5 (适度平衡)</span>
                    <span>1.0 (极度发散)</span>
                  </div>
                </div>
              </div>

              {/* Action buttons */}
              <div className="flex justify-end gap-3 border-t border-white/5 pt-6 relative z-10">
                <button
                  type="button"
                  onClick={() => { setEditingAgentId(null); setIsAddingAgent(false); }}
                  className="bg-slate-950 hover:bg-slate-900 border border-white/5 hover:border-white/10 text-slate-400 hover:text-slate-200 text-xs font-bold py-2.5 px-5 rounded-xl transition-all shadow-md active:scale-95 cursor-pointer"
                >
                  取消
                </button>
                <button
                  type="button"
                  onClick={handleSaveAgent}
                  className="bg-purple-600 hover:bg-purple-500 text-white text-xs font-bold py-2.5 px-6 rounded-xl transition-all shadow-[0_10px_20px_-8px_rgba(168,85,247,0.5)] hover:shadow-[0_12px_24px_-6px_rgba(168,85,247,0.6)] hover:-translate-y-0.5 active:translate-y-0 flex items-center gap-1.5 cursor-pointer"
                >
                  <Save className="h-4 w-4" />
                  保存 Agent 设定
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* SUB-PANEL 4: SPECIALIZED SKILLS MAINTENANCE */}
      {activeSubTab === "skills" && (
        <div className="space-y-4 animate-in fade-in duration-300">
          {!editingSkillId && !isAddingSkill ? (
            <div>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
                {configs.skills.map((skill) => (
                  <div
                    key={skill.id}
                    className="group bg-slate-900/40 backdrop-blur-xl border border-white/5 p-5 rounded-[1.5rem] flex flex-col justify-between hover:border-amber-500/40 hover:bg-slate-900/70 transition-all duration-500 hover:shadow-[0_20px_40px_-15px_rgba(0,0,0,0.7)] hover:-translate-y-1.5 relative overflow-hidden"
                  >
                    {/* 3D Glass Effects */}
                    <div className="absolute -top-16 -right-16 w-32 h-32 bg-amber-500/5 rounded-full blur-[40px] group-hover:bg-amber-500/10 transition-colors" />
                    <div className="absolute top-0 left-0 w-full h-full bg-gradient-to-br from-white/[0.03] to-transparent pointer-events-none" />

                    <div className="space-y-4 relative z-10">
                      <div className="flex items-center justify-between">
                        <span className={`text-[8px] font-black uppercase tracking-[0.15em] px-2.5 py-1 rounded-lg border shadow-sm ${skill.type === "image"
                          ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/20 shadow-emerald-500/10"
                          : "bg-blue-500/10 text-blue-400 border-blue-500/20 shadow-blue-500/10"
                          }`}>
                          {skill.type === "image" ? tr("视觉 Skill", "Vision Skill") : tr("声学 Skill", "Audio Skill")}
                        </span>
                        <div className="px-2 py-0.5 bg-slate-950/60 border border-white/5 rounded-full shadow-inner">
                          <span className="text-[9px] text-slate-500 font-mono font-bold tracking-tighter">#{skill.id.slice(-6)}</span>
                        </div>
                      </div>

                      <div className="space-y-2">
                        <h4 className="font-black text-slate-100 text-sm tracking-tight group-hover:text-amber-400 transition-colors flex items-center gap-2 truncate">
                          <div className="h-6 w-6 rounded-lg bg-amber-500/10 border border-amber-500/20 flex items-center justify-center shadow-inner group-hover:rotate-12 transition-transform duration-500">
                            <Zap className="h-3.5 w-3.5 text-amber-500 animate-pulse" />
                          </div>
                          {skill.name}
                        </h4>
                        <p className="text-[10px] text-slate-500 line-clamp-2 leading-relaxed font-medium italic">
                          {skill.description || '暂无描述...'}
                        </p>
                      </div>

                      {/* Display prompt rules inside code block - Elevated Display */}
                      <div className="bg-slate-950/80 border border-white/5 p-4 rounded-2xl shadow-[inset_0_2px_10px_rgba(0,0,0,0.5)] relative overflow-hidden group/info">
                        <div className="absolute top-0 left-0 w-1 h-full bg-amber-500/40 shadow-[0_0_8px_rgba(245,158,11,0.3)]" />
                        <div className="text-[10px] font-mono text-slate-400 leading-relaxed whitespace-pre-wrap max-h-[100px] overflow-y-auto custom-scrollbar relative z-10 scroll-smooth">
                          {skill.customRules}
                        </div>
                        <div className="absolute bottom-0 left-0 w-full h-6 bg-gradient-to-t from-slate-950 to-transparent pointer-events-none z-20" />
                      </div>
                    </div>

                    <div className="flex items-center justify-between pt-4 mt-5 border-t border-white/5 relative z-10">
                      <button
                        type="button"
                        onClick={() => handleDeleteSkill(skill.id)}
                        className="p-2.5 bg-slate-950 hover:bg-red-500/10 border border-white/5 hover:border-red-500/30 text-slate-600 hover:text-red-400 rounded-xl transition-all duration-300 cursor-pointer shadow-lg active:scale-90"
                        title={tr("删除技能", "Delete Skill")}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleStartEditSkill(skill)}
                        className="flex-1 ml-3 py-2.5 bg-amber-500/10 hover:bg-amber-500 text-amber-400 hover:text-white border border-amber-500/30 hover:border-amber-400 rounded-xl transition-all duration-500 cursor-pointer text-[10px] font-black flex items-center justify-center gap-2 shadow-lg group/btn"
                      >
                        <Edit3 className="h-3.5 w-3.5 group-hover:rotate-12 transition-transform" />
                        {tr("编辑指令", "Edit Rules")}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            // Edit Skill Form
            <div className="bg-slate-950/40 backdrop-blur-md border border-white/5 p-8 rounded-[2.5rem] space-y-8 shadow-[0_20px_50px_rgba(0,0,0,0.5)] relative overflow-hidden animate-fade-in">
              <div className="absolute top-0 right-0 w-[300px] h-[300px] bg-amber-500/5 blur-[100px] pointer-events-none" />

              <div className="flex items-center justify-between border-b border-white/5 pb-4">
                <div className="flex items-center gap-3">
                  <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/20">
                    <Zap className="h-4 w-4 text-amber-400 animate-pulse" />
                  </div>
                  <h4 className="font-black text-sm text-slate-200 uppercase tracking-wide">
                    {isAddingSkill ? "定制算法专业新 Skill 技能" : `编写 Skill: ${skillForm.name}`}
                  </h4>
                </div>
                <button
                  type="button"
                  onClick={() => { setEditingSkillId(null); setIsAddingSkill(false); }}
                  className="text-[10px] font-black uppercase tracking-wider text-slate-500 hover:text-slate-350 bg-slate-950 hover:bg-slate-900 border border-white/5 hover:border-white/10 px-4 py-2.5 rounded-xl transition-all flex items-center gap-1.5 shadow-md active:scale-95 cursor-pointer"
                >
                  <Undo className="h-3.5 w-3.5" /> 返回列表
                </button>
              </div>

              {/* Form details */}
              <div className="grid grid-cols-1 md:grid-cols-12 gap-6 relative z-10">
                <div className="md:col-span-4 space-y-2">
                  <label className="text-[10px] text-slate-500 font-black uppercase tracking-[0.15em]">业务技能唯一 ID</label>
                  <input
                    type="text"
                    disabled={!isAddingSkill}
                    value={skillForm.id || ""}
                    onChange={(e) => setSkillForm({ ...skillForm, id: e.target.value })}
                    className="w-full bg-slate-950/80 border border-white/5 rounded-xl p-3 text-xs text-slate-100 font-bold focus:outline-none focus:border-amber-500/50 focus:ring-4 focus:ring-amber-500/5 transition-all disabled:opacity-40 placeholder:text-slate-700"
                    placeholder="例如: skill-custom-ocr"
                  />
                </div>

                <div className="md:col-span-5 space-y-2">
                  <label className="text-[10px] text-slate-500 font-black uppercase tracking-[0.15em]">技能名称</label>
                  <input
                    type="text"
                    value={skillForm.name || ""}
                    onChange={(e) => setSkillForm({ ...skillForm, name: e.target.value })}
                    className="w-full bg-slate-950/80 border border-white/5 rounded-xl p-3 text-xs text-slate-100 font-bold focus:outline-none focus:border-amber-500/50 focus:ring-4 focus:ring-amber-500/5 transition-all placeholder:text-slate-700"
                    placeholder="例如: 表盘反射眩光过滤认知"
                  />
                </div>

                <div className="md:col-span-3 space-y-2">
                  <label className="text-[10px] text-slate-500 font-black uppercase tracking-[0.15em]">技能应用通道类型</label>
                  <select
                    value={skillForm.type || "image"}
                    onChange={(e) => setSkillForm({ ...skillForm, type: e.target.value as any })}
                    className="w-full bg-slate-950/80 border border-white/5 text-slate-100 rounded-xl p-3 text-xs font-bold focus:outline-none focus:border-amber-500/50 focus:ring-4 focus:ring-amber-500/5 transition-all cursor-pointer"
                  >
                    <option value="image">图像诊断 (Image Skills)</option>
                    <option value="audio">声音听力诊断 (Audio Skills)</option>
                  </select>
                </div>

                <div className="md:col-span-12 space-y-2">
                  <label className="text-[10px] text-slate-500 font-black uppercase tracking-[0.15em]">技能主要职能简介</label>
                  <input
                    type="text"
                    value={skillForm.description || ""}
                    onChange={(e) => setSkillForm({ ...skillForm, description: e.target.value })}
                    className="w-full bg-slate-950/80 border border-white/5 rounded-xl p-3 text-xs text-slate-100 font-bold focus:outline-none focus:border-amber-500/50 focus:ring-4 focus:ring-amber-500/5 transition-all placeholder:text-slate-700"
                    placeholder="用一句话描述此专业技能会在模型处理中发挥怎样的约束或格式提取功能"
                  />
                </div>

                {/* Prompt Injection Rules text area */}
                <div className="md:col-span-12 space-y-2">
                  <label className="text-[10px] text-slate-500 font-black uppercase tracking-[0.15em]">
                    业务逻辑与 Prompt 注入规则约束 (Custom Prompt Rules)
                  </label>
                  <textarea
                    rows={6}
                    value={skillForm.customRules || ""}
                    onChange={(e) => setSkillForm({ ...skillForm, customRules: e.target.value })}
                    className="w-full bg-slate-950/80 border border-white/5 rounded-xl p-4 text-xs text-slate-100 font-mono leading-relaxed placeholder:text-slate-700 focus:outline-none focus:border-amber-500/50 focus:ring-4 focus:ring-amber-500/5 transition-all custom-scrollbar resize-y"
                    placeholder="请输入当模型搭载此业务 Skill 时，需要拼装到 Prompt 内的具体业务规则和指导约束。"
                  />
                  <p className="text-[9px] text-slate-500 leading-relaxed italic">
                    * 编写示例：1. 强制在 JSON 结果项中添加特定的校验百分比；2. 设定必须核对的具体危险源清单；3. 限制返回建议时使用符合工厂标准的专用警示标语。
                  </p>
                </div>
              </div>

              {/* Action buttons */}
              <div className="flex justify-end gap-3 border-t border-white/5 pt-6 relative z-10">
                <button
                  type="button"
                  onClick={() => { setEditingSkillId(null); setIsAddingSkill(false); }}
                  className="bg-slate-950 hover:bg-slate-900 border border-white/5 hover:border-white/10 text-slate-400 hover:text-slate-200 text-xs font-bold py-2.5 px-5 rounded-xl transition-all shadow-md active:scale-95 cursor-pointer"
                >
                  取消
                </button>
                <button
                  type="button"
                  onClick={handleSaveSkill}
                  className="bg-amber-500 hover:bg-amber-400 text-white text-xs font-bold py-2.5 px-6 rounded-xl transition-all shadow-[0_10px_20px_-8px_rgba(245,158,11,0.5)] hover:shadow-[0_12px_24px_-6px_rgba(245,158,11,0.6)] hover:-translate-y-0.5 active:translate-y-0 flex items-center gap-1.5 cursor-pointer"
                >
                  <Save className="h-4 w-4" />
                  保存 Skill 规则
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Sample Preview Modal Overlay */}
      {previewSample && (
        <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-md flex items-center justify-center p-4 z-50 animate-fade-in">
          <div className="bg-[#0b0f19] border border-slate-800 rounded-3xl w-full max-w-lg overflow-hidden shadow-2xl animate-scale-up">
            <div className="flex items-center justify-between p-4.5 border-b border-slate-850 bg-slate-950/40">
              <span className="text-xs font-bold text-slate-300 uppercase tracking-wider flex items-center gap-1.5">
                <Database className="h-4 w-4 text-emerald-500 animate-pulse" />
                标准样本详情预览
              </span>
              <button
                type="button"
                onClick={() => setPreviewSample(null)}
                className="text-slate-400 hover:text-white p-1 hover:bg-slate-900 rounded-lg transition-all cursor-pointer"
              >
                <X className="h-4.5 w-4.5" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div className="bg-slate-950 border border-slate-900 rounded-2xl overflow-hidden p-4 flex flex-col gap-4 justify-center items-center min-h-[180px]">
                {previewSample.data && (
                  <img
                    src={resolvePublicAssetUrl(previewSample.data)}
                    alt={previewSample.name}
                    className="max-h-64 object-contain rounded-lg"
                    referrerPolicy="no-referrer"
                  />
                )}

                {previewSample.audioData && (
                  <div className="flex flex-col items-center gap-2 w-full pt-2 border-t border-slate-900/60">
                    <div className="flex items-center gap-1.5 text-[10px] text-blue-400 font-mono">
                      <Volume2 className="h-3.5 w-3.5 animate-pulse" />
                      标准对比音频播放器
                    </div>
                    <audio src={previewSample.audioData} controls className="w-full max-w-sm h-10 shadow-lg bg-slate-900" autoPlay />
                  </div>
                )}

                {!previewSample.data && !previewSample.audioData && (
                  <div className="text-xs text-slate-500 italic">暂无有效多模态媒介数据</div>
                )}
              </div>

              <div className="space-y-1.5 bg-slate-950/40 border border-slate-900 p-4 rounded-xl">
                <div className="text-xs font-bold text-slate-200">{previewSample.name}</div>
                <div className="text-[11px] text-slate-450 leading-relaxed whitespace-pre-line">{previewSample.description}</div>
                <div className="text-[9px] text-slate-600 font-mono pt-1.5 flex flex-col gap-0.5">
                  <div>资源类型: {previewSample.type === "image" ? "图像" : previewSample.type === "audio" ? "声音" : "多模态双资源"}</div>
                  {previewSample.data && <div className="truncate">图片路径: {previewSample.data.startsWith("data:") ? "Base64 编码数据" : previewSample.data}</div>}
                  {previewSample.audioData && <div className="truncate">音频路径: {previewSample.audioData.startsWith("data:") ? "Base64 编码数据" : previewSample.audioData}</div>}
                </div>
              </div>
            </div>

            <div className="bg-slate-950/40 border-t border-slate-850 p-4 flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setPreviewSample(null)}
                className="bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold py-2 px-5 rounded-xl transition-all shadow-md cursor-pointer"
              >
                关闭预览
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal Overlay */}
      <AnimatePresence>
        {deleteConfirm.isOpen && (
          <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-md flex items-center justify-center p-4 z-50">
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 10 }}
              transition={{ type: "spring", damping: 25, stiffness: 350 }}
              className="bg-[#0b0f19] border border-red-500/20 rounded-3xl w-full max-w-md overflow-hidden shadow-[0_20px_50px_rgba(239,68,68,0.15)]"
            >
              <div className="flex items-center justify-between p-5 border-b border-white/5 bg-slate-950/40">
                <span className="text-xs font-black text-red-400 uppercase tracking-widest flex items-center gap-2">
                  <Trash2 className="h-4.5 w-4.5 text-red-500 animate-pulse" />
                  确认删除操作
                </span>
                <button
                  type="button"
                  onClick={() => setDeleteConfirm({ isOpen: false, type: null, id: "", name: "" })}
                  className="text-slate-400 hover:text-white p-1 hover:bg-slate-900 rounded-lg transition-all cursor-pointer"
                >
                  <X className="h-4.5 w-4.5" />
                </button>
              </div>

              <div className="p-6 space-y-4">
                <div className="flex items-start gap-3.5">
                  <div className="p-2.5 bg-red-500/10 border border-red-500/20 rounded-2xl shrink-0">
                    <Trash2 className="h-5 w-5 text-red-400" />
                  </div>
                  <div className="space-y-1.5">
                    <h3 className="text-sm font-bold text-slate-100">
                      确定删除 <span className="text-red-400">"{deleteConfirm.name}"</span> 吗？
                    </h3>
                    <p className="text-xs text-slate-400 leading-relaxed">
                      {deleteConfirm.type === "agent" && "若有分析模板引用此 Agent 智能体，删除后将可能导致研判分析功能出错。"}
                      {deleteConfirm.type === "skill" && "此操作将永久卸载并删除该 Skill 业务技能。挂载它的场景分析模板将失去该技能能力。"}
                      {deleteConfirm.type === "library" && "此操作将永久清空并删除该样本对比库，不可逆恢复。"}
                      {deleteConfirm.type === "template" && "此操作将从系统中卸载并注销该研判场景模板，用户将无法在主交互界面进行选择或分析。"}
                      {deleteConfirm.type === "sampleItem" && "此操作会将样本素材从当前的编辑列表中移除，您需要点击“保存库”操作以确保修改持久化生效。"}
                    </p>
                  </div>
                </div>
              </div>

              <div className="bg-slate-950/40 border-t border-white/5 p-4 flex justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setDeleteConfirm({ isOpen: false, type: null, id: "", name: "" })}
                  className="bg-slate-900 hover:bg-slate-800 text-slate-300 hover:text-white text-xs font-bold py-2.5 px-5 rounded-xl border border-white/5 transition-all cursor-pointer"
                >
                  取消
                </button>
                <button
                  type="button"
                  onClick={confirmDeleteAction}
                  className="bg-gradient-to-r from-red-600 to-red-500 hover:from-red-500 hover:to-red-400 text-white text-xs font-bold py-2.5 px-6 rounded-xl transition-all shadow-lg shadow-red-950/40 cursor-pointer active:scale-95"
                >
                  确认删除
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Upload / Import Template JSON Modal */}
      <AnimatePresence>
        {showImportModal && (
          <div className="fixed inset-0 z-[150] flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setShowImportModal(false)}
              className="absolute inset-0 bg-slate-950/80 backdrop-blur-sm"
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 12 }}
              className="relative w-full max-w-lg rounded-2xl border border-slate-700/80 bg-[#0f172a] shadow-2xl overflow-hidden z-10"
            >
              {/* Header */}
              <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3.5 bg-slate-900/60">
                <div className="flex items-center gap-2.5">
                  <div className="p-1.5 rounded-lg bg-blue-500/15 border border-blue-500/30">
                    <FileJson className="h-4 w-4 text-blue-400" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-slate-100">上传导入分析模板</h3>
                    <p className="text-[10px] text-slate-400">支持标准模板包（含智能体/技能/样本库）或纯模板 JSON</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowImportModal(false)}
                  className="text-slate-400 hover:text-white p-1.5 hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {/* Body */}
              <div className="p-5 space-y-4">
                <input
                  ref={templateFileInputRef}
                  type="file"
                  accept=".json,application/json"
                  onChange={handleTemplateFileSelected}
                  className="hidden"
                />

                {/* File Drop / Select Zone */}
                <button
                  type="button"
                  onClick={() => templateFileInputRef.current?.click()}
                  className="w-full rounded-2xl border-2 border-dashed border-slate-700 hover:border-blue-500/70 bg-slate-950/50 hover:bg-blue-950/15 p-5 transition-all flex flex-col items-center justify-center gap-2 cursor-pointer"
                >
                  <div className="h-10 w-10 rounded-xl bg-blue-500/10 border border-blue-500/20 flex items-center justify-center text-blue-400">
                    <Upload className="h-5 w-5" />
                  </div>
                  <div className="text-xs font-bold text-slate-200">
                    {importFileName ? `已选文件：${importFileName}（点击重新选择）` : "点击选择本地 .json 模板文件"}
                  </div>
                  <p className="text-[10px] text-slate-500">
                    支持单个模板、批量模板数组，或由本系统导出的完整模板包
                  </p>
                </button>

                {/* Error Message */}
                {importError && (
                  <div className="flex items-start gap-2 rounded-xl border border-red-500/30 bg-red-950/30 p-3 text-xs text-red-300">
                    <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-red-400" />
                    <span>{importError}</span>
                  </div>
                )}

                {/* Parsed Preview */}
                {parsedImportBundle && (
                  <div className="rounded-xl border border-emerald-500/30 bg-emerald-950/20 p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-emerald-300 flex items-center gap-1.5">
                        <Check className="h-3.5 w-3.5" />
                        校验通过，待导入内容：
                      </span>
                      <span className="text-[10px] font-mono text-emerald-400/90">
                        模板 {parsedImportBundle.templates.length} · Agent {parsedImportBundle.agents.length} · Skill {parsedImportBundle.skills.length} · 样本库 {parsedImportBundle.samples.length}
                      </span>
                    </div>
                    <div className="max-h-32 overflow-y-auto space-y-1.5 custom-scrollbar">
                      {parsedImportBundle.templates.map((t) => {
                        const effectiveCat = importCategoryOverride.trim() || t.category?.trim() || inferTemplateCategory(t);
                        return (
                          <div
                            key={t.id}
                            className="flex items-center justify-between gap-2 rounded-lg bg-slate-950/60 border border-slate-800/80 px-2.5 py-1.5 text-[11px]"
                          >
                            <span className="font-bold text-slate-100 truncate">{t.name}</span>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800/90 text-slate-300 border border-slate-700/80">
                                {effectiveCat}
                              </span>
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-blue-500/15 text-blue-300 border border-blue-500/20">
                                {t.type === "video"
                                  ? "视频识别"
                                  : t.type === "audio"
                                    ? "音频识别"
                                    : t.type === "multimodal"
                                      ? "视频 · 音频识别"
                                      : "图像识别"}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {/* Optional category & display order assignment for imported templates */}
                    <div className="pt-2 border-t border-emerald-500/20 grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                      <div className="sm:col-span-8 space-y-1.5">
                        <label className="text-[10.5px] font-bold text-emerald-200/90 flex items-center gap-1.5">
                          <Tag className="h-3 w-3 text-emerald-400" />
                          导入后归属分类（可选，留空保留原分类/自动归类）
                        </label>
                        <input
                          type="text"
                          list="ops-import-category-suggestions"
                          value={importCategoryOverride}
                          onChange={(e) => setImportCategoryOverride(e.target.value)}
                          placeholder="选择已有分类或输入新分类名，如：农业病虫害"
                          className="w-full rounded-lg border border-slate-700/80 bg-slate-950/80 px-2.5 py-1.5 text-[11px] text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
                        />
                        <datalist id="ops-import-category-suggestions">
                          {allCategorySuggestions.map((cat) => (
                            <option key={cat} value={cat} />
                          ))}
                        </datalist>
                        <div className="flex flex-wrap gap-1">
                          {allCategorySuggestions.map((cat) => (
                            <button
                              key={cat}
                              type="button"
                              onClick={() => setImportCategoryOverride(cat)}
                              className={`rounded px-2 py-0.5 text-[10px] font-semibold border transition-colors cursor-pointer ${
                                importCategoryOverride.trim() === cat
                                  ? "bg-blue-600/30 border-blue-400/60 text-blue-200"
                                  : "bg-slate-900/80 border-slate-800 text-slate-400 hover:text-slate-200"
                              }`}
                            >
                              {cat}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="sm:col-span-4 space-y-1.5">
                        <label className="text-[10.5px] font-bold text-emerald-200/90 flex items-center gap-1.5">
                          展示序号（可选）
                        </label>
                        <input
                          type="text"
                          inputMode="numeric"
                          value={importOrderInput}
                          onChange={(e) => setImportOrderInput(e.target.value.replace(/\D/g, ""))}
                          placeholder={`留空排最前 (1-${configs.templates.length + parsedImportBundle.templates.length})`}
                          className="w-full rounded-lg border border-slate-700/80 bg-slate-950/80 px-2.5 py-1.5 text-[11px] font-mono font-bold text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
                        />
                        <p className="text-[10px] text-slate-400 leading-snug">
                          填 N 则插入第 N 位，原第 N 位及之后模板自动后移
                        </p>
                      </div>
                    </div>
                  </div>
                )}

                {/* Download Example Format Helper */}
                <div className="flex items-center justify-between rounded-xl bg-slate-900/70 border border-slate-800 px-3.5 py-2.5">
                  <span className="text-[11px] text-slate-400">不确定 JSON 格式？可下载标准示例文件参考</span>
                  <button
                    type="button"
                    onClick={handleDownloadExampleTemplate}
                    className="text-[11px] font-bold text-blue-400 hover:text-blue-300 flex items-center gap-1 cursor-pointer shrink-0"
                  >
                    <Download className="h-3.5 w-3.5" />
                    下载示例 JSON
                  </button>
                </div>
              </div>

              {/* Footer */}
              <div className="bg-slate-950/50 border-t border-slate-800 px-5 py-3 flex justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setShowImportModal(false)}
                  className="bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-bold py-2 px-4 rounded-xl transition-all cursor-pointer"
                >
                  取消
                </button>
                <button
                  type="button"
                  disabled={!parsedImportBundle}
                  onClick={handleConfirmImportTemplates}
                  className="bg-blue-600 hover:bg-blue-500 disabled:opacity-40 disabled:cursor-not-allowed text-white text-xs font-bold py-2 px-5 rounded-xl transition-all shadow-md cursor-pointer active:scale-95"
                >
                  确认导入并生效
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Strict Upload / Import Modal for Supporting Assets (SampleLibrary / Agent / Skill) */}
      <AnimatePresence>
        {assetImportType && (
          <div className="fixed inset-0 z-[150] flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setAssetImportType(null)}
              className="absolute inset-0 bg-slate-950/80 backdrop-blur-sm"
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 12 }}
              className="relative w-full max-w-lg rounded-2xl border border-slate-700/80 bg-[#0f172a] shadow-2xl overflow-hidden z-10"
            >
              {/* Header */}
              <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3.5 bg-slate-900/60">
                <div className="flex items-center gap-2.5">
                  <div className={`p-1.5 rounded-lg border ${
                    assetImportType === "libraries"
                      ? "bg-emerald-500/15 border-emerald-500/30 text-emerald-400"
                      : assetImportType === "agents"
                        ? "bg-purple-500/15 border-purple-500/30 text-purple-400"
                        : "bg-amber-500/15 border-amber-500/30 text-amber-400"
                  }`}>
                    <FileJson className="h-4 w-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-slate-100">
                      {assetImportType === "libraries"
                        ? "上传生成参考样本库"
                        : assetImportType === "agents"
                          ? "上传生成智能 Agent"
                          : "上传生成专业 Skill"}
                    </h3>
                    <p className="text-[10px] text-slate-400">
                      严格校验字段类型与必填项，校验通过后自动写入底层资产库
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setAssetImportType(null)}
                  className="text-slate-400 hover:text-white p-1.5 hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {/* Body */}
              <div className="p-5 space-y-4">
                <input
                  ref={assetFileInputRef}
                  type="file"
                  accept=".json,application/json"
                  onChange={handleAssetFileSelected}
                  className="hidden"
                />

                {/* Strict Schema Requirements Banner */}
                <div className="rounded-xl bg-slate-900/80 border border-slate-800 px-3.5 py-2.5 text-[11px] space-y-1">
                  <div className="font-bold text-slate-300">必填字段规范（严格校验）：</div>
                  <div className="font-mono text-[10px] text-slate-400 leading-relaxed">
                    {assetImportType === "libraries" && (
                      <>assetType: "sampleLibrary" · 必填：name, description, type ("image"|"audio"|"both"), samples (数组，每项含 name, description, type)</>
                    )}
                    {assetImportType === "agents" && (
                      <>assetType: "agent" · 必填：name, model, systemInstruction, temperature (0~2 数字)</>
                    )}
                    {assetImportType === "skills" && (
                      <>assetType: "skill" · 必填：name, type ("image"|"audio"|"both"), description, customRules</>
                    )}
                  </div>
                </div>

                {/* File Select Zone */}
                <button
                  type="button"
                  onClick={() => assetFileInputRef.current?.click()}
                  className="w-full rounded-2xl border-2 border-dashed border-slate-700 hover:border-blue-500/70 bg-slate-950/50 hover:bg-blue-950/15 p-5 transition-all flex flex-col items-center justify-center gap-2 cursor-pointer"
                >
                  <div className="h-10 w-10 rounded-xl bg-slate-800 border border-slate-700 flex items-center justify-center text-slate-200">
                    <Upload className="h-5 w-5" />
                  </div>
                  <div className="text-xs font-bold text-slate-200">
                    {assetImportFileName ? `已选文件：${assetImportFileName}（点击重新选择）` : "点击选择本地 .json 配置文件"}
                  </div>
                  <p className="text-[10px] text-slate-500">支持单对象或数组批量导入</p>
                </button>

                {/* Strict Validation Error */}
                {assetImportError && (
                  <div className="flex items-start gap-2 rounded-xl border border-red-500/30 bg-red-950/30 p-3 text-xs text-red-300">
                    <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-red-400" />
                    <span>{assetImportError}</span>
                  </div>
                )}

                {/* Validated Preview */}
                {parsedAssetItems && (
                  <div className="rounded-xl border border-emerald-500/30 bg-emerald-950/20 p-3.5 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-emerald-300 flex items-center gap-1.5">
                        <Check className="h-3.5 w-3.5" />
                        严格校验通过，共 {parsedAssetItems.length} 项待生成：
                      </span>
                    </div>
                    <div className="max-h-32 overflow-y-auto space-y-1.5 custom-scrollbar">
                      {parsedAssetItems.map((item) => (
                        <div
                          key={item.id}
                          className="flex items-center justify-between gap-2 rounded-lg bg-slate-950/60 border border-slate-800/80 px-2.5 py-1.5 text-[11px]"
                        >
                          <span className="font-bold text-slate-100 truncate">{item.name}</span>
                          <span className="shrink-0 font-mono text-[10px] text-slate-400">
                            {assetImportType === "libraries"
                              ? `${item.type} · ${item.samples.length} 样本`
                              : assetImportType === "agents"
                                ? `${item.model} · T=${item.temperature}`
                                : item.type}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Download Example Helper */}
                <div className="flex items-center justify-between rounded-xl bg-slate-900/70 border border-slate-800 px-3.5 py-2.5">
                  <span className="text-[11px] text-slate-400">按标准格式编写，避免校验不通过</span>
                  <button
                    type="button"
                    onClick={() => handleDownloadAssetExample(assetImportType)}
                    className="text-[11px] font-bold text-blue-400 hover:text-blue-300 flex items-center gap-1 cursor-pointer shrink-0"
                  >
                    <Download className="h-3.5 w-3.5" />
                    下载标准示例 JSON
                  </button>
                </div>
              </div>

              {/* Footer */}
              <div className="bg-slate-950/50 border-t border-slate-800 px-5 py-3 flex justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setAssetImportType(null)}
                  className="bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-bold py-2 px-4 rounded-xl transition-all cursor-pointer"
                >
                  取消
                </button>
                <button
                  type="button"
                  disabled={!parsedAssetItems}
                  onClick={handleConfirmAssetImport}
                  className="bg-blue-600 hover:bg-blue-500 disabled:opacity-40 disabled:cursor-not-allowed text-white text-xs font-bold py-2 px-5 rounded-xl transition-all shadow-md cursor-pointer active:scale-95"
                >
                  确认导入并生成
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Floating Lifted Card Ghost (GPU translate3d updated via ref in rAF; zero React re-renders during drag) */}
      {draggingTemplateId && (() => {
        const draggedTmpl = configs.templates.find(t => t.id === draggingTemplateId);
        if (!draggedTmpl) return null;
        return (
          <div
            ref={dragGhostRef}
            className="fixed left-0 top-0 z-[200] pointer-events-none will-change-transform w-[260px] rounded-2xl bg-[#111827]/95 border border-blue-400/70 p-3.5 shadow-[0_18px_42px_rgba(37,99,235,0.4)]"
            style={{
              transform: `translate3d(${dragInitialPosRef.current.x}px, ${dragInitialPosRef.current.y}px, 0) translate(-50%, -50%) rotate(1.5deg) scale(1.03)`,
            }}
          >
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-blue-500/20 text-blue-300 border border-blue-400/30">
                {draggedTmpl.type === "video"
                  ? tr("视频识别", "Video")
                  : draggedTmpl.type === "audio"
                    ? tr("音频识别", "Audio")
                    : draggedTmpl.type === "multimodal"
                      ? tr("视频 · 音频识别", "Video · Audio")
                      : tr("图像识别", "Image")}
              </span>
              <span className="flex items-center gap-1 text-[10px] font-bold text-blue-300">
                <GripVertical className="h-3.5 w-3.5" />
                {tr("移动中", "Moving")}
              </span>
            </div>
            <div className="text-xs font-bold text-white truncate">{localizeTemplateName(lang, draggedTmpl.id, draggedTmpl.name)}</div>
            <p className="text-[10px] text-slate-400 line-clamp-1 mt-0.5">{localizeTemplateDesc(lang, draggedTmpl.id, draggedTmpl.description)}</p>
          </div>
        );
      })()}

    </div>
  );
};

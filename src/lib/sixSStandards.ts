import { AgentNodeCall, SixSResultData } from "../types";

export interface SixSStandardClause {
  code: string;
  codeEn: string;
  num: number;
  category: string;
  categoryEn: string;
  item: string;
  itemEn: string;
  requirement: string;
  requirementEn: string;
}

// 严格对应《五金厂全厂通用 6S 现场检查标准清单》34 项标准原文（含英文标准译文）
export const SIX_S_STANDARD_CLAUSES: SixSStandardClause[] = [
  { code: "整理-1", codeEn: "Sort-1", num: 1, category: "整理", categoryEn: "Sort", item: "闲置报废物品清理", itemEn: "Idle & Scrap Removal", requirement: "工作台、设备旁、通道无闲置报废的工装、设备、包装物，无用物品当日清理出车间。", requirementEn: "No idle or scrapped fixtures, equipment, or packaging on workbenches, beside machines, or in aisles; remove unneeded items daily." },
  { code: "整理-2", codeEn: "Sort-2", num: 2, category: "整理", categoryEn: "Sort", item: "呆滞物料处置", itemEn: "Stagnant Material Disposal", requirement: "无长期堆放的呆滞毛坯、半成品、报废品；呆滞品标识隔离并及时退仓或处理。", requirementEn: "No long-term accumulation of stagnant blanks, WIP, or scrap; tag, segregate, and return or dispose promptly." },
  { code: "整理-3", codeEn: "Sort-3", num: 3, category: "整理", categoryEn: "Sort", item: "物料限量存放", itemEn: "Material Quantity Limits", requirement: "现场只保留当班/当日所需物料，多余入仓，作业区不超量堆放。", requirementEn: "Keep only current shift/day materials on-site; return surplus to warehouse and avoid over-stacking in work zones." },
  { code: "整理-4", codeEn: "Sort-4", num: 4, category: "整理", categoryEn: "Sort", item: "废弃物分类", itemEn: "Waste Segregation", requirement: "铁屑、废包装、废油、危废等分类投入指定容器，不混堆、不落地。", requirementEn: "Sort metal shavings, waste packaging, waste oil, and hazardous waste into designated containers; no mixing or floor dumping." },
  { code: "整理-5", codeEn: "Sort-5", num: 5, category: "整理", categoryEn: "Sort", item: "设施周边无占用", itemEn: "Clearance Around Facilities", requirement: "消防器材、配电柜、应急出口、急救点周围1米内无杂物、无物料占用。", requirementEn: "Keep at least 1m clearance around fire equipment, electrical cabinets, emergency exits, and first-aid stations." },
  { code: "整顿-6", codeEn: "Set in Order-6", num: 6, category: "整顿", categoryEn: "Set in Order", item: "定置定位摆放", itemEn: "Designated Zone Placement", requirement: "物料、半成品、工装按定置图分区划线、定位摆放，不越线、不混放。", requirementEn: "Place materials, WIP, and tooling within marked zones per the layout map without crossing lines or mixing." },
  { code: "整顿-7", codeEn: "Set in Order-7", num: 7, category: "整顿", categoryEn: "Set in Order", item: "物料状态标识", itemEn: "Material Status Labeling", requirement: "物料/半成品标明名称、规格、检验状态（待检/合格/不合格），先进先出。", requirementEn: "Label materials/WIP with name, spec, and inspection status (Pending/Pass/Fail) following FIFO." },
  { code: "整顿-8", codeEn: "Set in Order-8", num: 8, category: "整顿", categoryEn: "Set in Order", item: "工具形迹管理", itemEn: "Tool Shadow Board Management", requirement: "工具、量具定点存放于工具板/影集板，用后归位，账物相符、取用方便。", requirementEn: "Store tools and gauges on designated shadow boards; return after use with accurate inventory and easy access." },
  { code: "整顿-9", codeEn: "Set in Order-9", num: 9, category: "整顿", categoryEn: "Set in Order", item: "设备管路标识", itemEn: "Equipment & Piping Identification", requirement: "设备、管道、阀门有编号与介质/流向标识，开关方向明确。", requirementEn: "Equipment, pipes, and valves have ID tags, medium/flow direction markings, and clear open/close indicators." },
  { code: "整顿-10", codeEn: "Set in Order-10", num: 10, category: "整顿", categoryEn: "Set in Order", item: "货架料架管理", itemEn: "Rack & Shelving Management", requirement: "货架分层分类摆放，标识与实物一致，不超载、不超高。", requirementEn: "Organize racks by tier and category with matching labels; do not overload or over-stack." },
  { code: "整顿-11", codeEn: "Set in Order-11", num: 11, category: "整顿", categoryEn: "Set in Order", item: "通道划线畅通", itemEn: "Clear & Marked Aisles", requirement: "人行/叉车通道划线清晰、保持畅通，无物料、工装占道。", requirementEn: "Keep pedestrian and forklift aisles clearly marked, unobstructed, and free of materials or tooling." },
  { code: "清扫-12", codeEn: "Shine-12", num: 12, category: "清扫", categoryEn: "Shine", item: "地面清洁", itemEn: "Floor Cleanliness", requirement: "地面无油污、无积水、无铁屑/物料散落，防滑、无绊倒隐患。", requirementEn: "Floors free of oil, standing water, shavings, and scattered debris; anti-slip and free of trip hazards." },
  { code: "清扫-13", codeEn: "Shine-13", num: 13, category: "清扫", categoryEn: "Shine", item: "设备清洁点检", itemEn: "Equipment Cleaning & Check", requirement: "设备表面、导轨、操作面板清洁，无积尘油污堆积，按日常点检表保养。", requirementEn: "Machine surfaces, guide rails, and control panels clean without dust/oil buildup; maintained per daily checklist." },
  { code: "清扫-14", codeEn: "Shine-14", num: 14, category: "清扫", categoryEn: "Shine", item: "除尘排风设备", itemEn: "Dust Extraction & Exhaust", requirement: "集尘器、排风、抽风设备清洁无堵塞，运行正常、抽风有效。", requirementEn: "Dust collectors and exhaust systems clean, unobstructed, and operating effectively." },
  { code: "清扫-15", codeEn: "Shine-15", num: 15, category: "清扫", categoryEn: "Shine", item: "照明门窗环境", itemEn: "Lighting, Doors, Windows & Walls", requirement: "灯具、门窗、墙面清洁无积尘污渍，照明充足、无损坏。", requirementEn: "Lights, doors, windows, and walls clean without dust, cobwebs, or stains; lighting adequate and intact." },
  { code: "清扫-16", codeEn: "Shine-16", num: 16, category: "清扫", categoryEn: "Shine", item: "垃圾日清", itemEn: "Daily Trash Removal", requirement: "垃圾桶/废料箱及时清运，不满溢、不落地、无异味。", requirementEn: "Empty trash and scrap bins promptly; no overflow, floor litter, or foul odors." },
  { code: "清洁-17", codeEn: "Standardize-17", num: 17, category: "清洁", categoryEn: "Standardize", item: "成果保持无反弹", itemEn: "Sustained Standards", requirement: "整理、整顿、清扫成果持续保持，无回潮、无反复脏乱。", requirementEn: "Sort, Set in Order, and Shine results continuously maintained with no backsliding." },
  { code: "清洁-18", codeEn: "Standardize-18", num: 18, category: "清洁", categoryEn: "Standardize", item: "责任区上墙", itemEn: "Responsibility Zone Signage", requirement: "6S责任区划分明确，责任牌/看板标明区域、责任人、检查标准。", requirementEn: "6S zones clearly assigned with boards displaying area, owner, and inspection standards." },
  { code: "清洁-19", codeEn: "Standardize-19", num: 19, category: "清洁", categoryEn: "Standardize", item: "记录表单齐全", itemEn: "Complete Inspection Logs", requirement: "点检表、交接班、设备保养记录齐全，及时真实填写，无漏记补记。", requirementEn: "Checklists, shift handover, and maintenance logs complete, accurate, and updated on time." },
  { code: "清洁-20", codeEn: "Standardize-20", num: 20, category: "清洁", categoryEn: "Standardize", item: "劳保用品存放", itemEn: "PPE Storage", requirement: "工作服、手套、护目镜、防砸鞋等PPE定点清洁存放，完好可用。", requirementEn: "Store PPE (uniforms, gloves, goggles, safety shoes) cleanly in designated spots in usable condition." },
  { code: "清洁-21", codeEn: "Standardize-21", num: 21, category: "清洁", categoryEn: "Standardize", item: "看板标识完好", itemEn: "Intact Boards & Signage", requirement: "定置图、6S看板、管理制度、安全警示标识完好清晰，无破损褪色。", requirementEn: "Layout maps, 6S boards, policies, and safety warning signs intact, clear, and legible." },
  { code: "素养-22", codeEn: "Sustain-22", num: 22, category: "素养", categoryEn: "Sustain", item: "按规程作业", itemEn: "SOP Compliance", requirement: "按SOP/作业指导书操作，无违章、无擅自更改工艺参数。", requirementEn: "Operate strictly per SOP/work instructions; no violations or unauthorized parameter changes." },
  { code: "素养-23", codeEn: "Sustain-23", num: 23, category: "素养", categoryEn: "Sustain", item: "规范穿戴劳保", itemEn: "Proper PPE Wearing", requirement: "按岗位正确穿戴工作服、防砸鞋、护目镜、手套等，不违规赤手作业。", requirementEn: "Wear required PPE (uniform, safety shoes, goggles, gloves) properly for the assigned station." },
  { code: "素养-24", codeEn: "Sustain-24", num: 24, category: "素养", categoryEn: "Sustain", item: "班后日清交接", itemEn: "End-of-Shift Cleanup & Handover", requirement: "交接班清楚，班后清理现场、归位物品、关闭水电气阀门电源。", requirementEn: "Clear shift handover; clean area, return items, and shut off water, power, and gas after shift." },
  { code: "素养-25", codeEn: "Sustain-25", num: 25, category: "素养", categoryEn: "Sustain", item: "在岗行为规范", itemEn: "On-Duty Conduct & Personal Items", requirement: "无串岗、脱岗、玩手机、打闹等与工作无关行为，作业纪律良好（个人物品定点存放）。", requirementEn: "Good workplace discipline; no unauthorized phone use or horseplay, and personal items stored in designated spots." },
  { code: "素养-26", codeEn: "Sustain-26", num: 26, category: "素养", categoryEn: "Sustain", item: "应急知识掌握", itemEn: "Emergency Preparedness", requirement: "员工熟悉本岗位安全操作规程与应急处置，会使用灭火器、急救器材。", requirementEn: "Staff familiar with safety procedures, emergency response, fire extinguishers, and first-aid kits." },
  { code: "安全-27", codeEn: "Safety-27", num: 27, category: "安全", categoryEn: "Safety", item: "消防器材完好", itemEn: "Fire Equipment Readiness", requirement: "灭火器、消防栓、砂箱定点摆放、在有效期内、取用通道畅通。", requirementEn: "Fire extinguishers, hydrants, and sandboxes in designated spots, within validity, and unobstructed." },
  { code: "安全-28", codeEn: "Safety-28", num: 28, category: "安全", categoryEn: "Safety", item: "疏散通道应急", itemEn: "Evacuation Routes & Exit Lights", requirement: "安全出口、疏散通道畅通，应急照明、疏散指示标志完好有效。", requirementEn: "Emergency exits and evacuation aisles clear; emergency lighting and exit signs intact and illuminated." },
  { code: "安全-29", codeEn: "Safety-29", num: 29, category: "安全", categoryEn: "Safety", item: "电气安全", itemEn: "Electrical Safety", requirement: "配电箱/柜关闭上锁，无私拉乱接、无裸露线头，接地良好。", requirementEn: "Electrical panels closed and locked; no unauthorized wiring, exposed wires, or grounding faults." },
  { code: "安全-30", codeEn: "Safety-30", num: 30, category: "安全", categoryEn: "Safety", item: "机械防护与上锁", itemEn: "Machine Guarding & LOTO", requirement: "设备防护罩、急停、安全门齐全有效；检修执行上锁挂牌（LOTO）。", requirementEn: "Machine guards, E-stops, and safety doors functional; enforce Lockout/Tagout (LOTO) during maintenance." },
  { code: "安全-31", codeEn: "Safety-31", num: 31, category: "安全", categoryEn: "Safety", item: "油品危化品管理", itemEn: "Oil & Hazmat Management", requirement: "润滑油、切削液、清洗剂、气瓶等分类存放、远离火源，有防泄漏措施（二次容器及MSDS）。", requirementEn: "Store oils, coolants, chemicals, and cylinders separately away from ignition sources with secondary containment and MSDS." },
  { code: "安全-32", codeEn: "Safety-32", num: 32, category: "安全", categoryEn: "Safety", item: "特种设备与起重", itemEn: "Special & Lifting Equipment", requirement: "行车、叉车、压力容器按规检验，持证操作，限载标识清晰。", requirementEn: "Cranes, forklifts, and pressure vessels inspected on schedule, operated by certified staff, with clear load limits." },
  { code: "安全-33", codeEn: "Safety-33", num: 33, category: "安全", categoryEn: "Safety", item: "应急器材可用", itemEn: "Emergency Kit Availability", requirement: "急救药箱、洗眼器/冲淋（涉酸碱岗位）齐全可用，有定期点检记录。", requirementEn: "First-aid kits and eyewash/shower stations stocked, functional, and regularly inspected." },
  { code: "安全-34", codeEn: "Safety-34", num: 34, category: "安全", categoryEn: "Safety", item: "隐患报告整改", itemEn: "Hazard Reporting & Remediation", requirement: "发现隐患及时报告并整改，设备不带病运行，无违章指挥操作。", requirementEn: "Report and remediate hazards promptly; never operate faulty equipment or violate safety rules." }
];

export const SIX_S_GRADE_LEVELS = [
  { grade: 1, range: "0%–20%", min: 0, max: 20, label: "1级·整洁规范", desc: "现场整洁有序，无可见偏离" },
  { grade: 2, range: "21%–40%", min: 21, max: 40, label: "2级·轻微瑕疵", desc: "极轻微细节瑕疵，不影响整体合规" },
  { grade: 3, range: "41%–60%", min: 41, max: 60, label: "3级·轻度边界", desc: "轻度杂乱或边界状态，视阈值判定" },
  { grade: 4, range: "61%–80%", min: 61, max: 80, label: "4级·明显不符合", desc: "明确 6S 脏乱/混放/卫生不符合项" },
  { grade: 5, range: "81%–100%", min: 81, max: 100, label: "5级·严重/安全红线", desc: "严重混乱或触及消防/应急/危化品红线" }
] as const;

export function scoreToGrade(score: number): { grade: 1 | 2 | 3 | 4 | 5; label: string } {
  const s = Math.max(0, Math.min(100, Math.round(score)));
  if (s <= 20) return { grade: 1, label: "1级·整洁规范" };
  if (s <= 40) return { grade: 2, label: "2级·轻微瑕疵" };
  if (s <= 60) return { grade: 3, label: "3级·轻度边界" };
  if (s <= 80) return { grade: 4, label: "4级·明显不符合" };
  return { grade: 5, label: "5级·严重/安全红线" };
}

export function findSixSClause(rawRef: string): SixSStandardClause | undefined {
  const txt = String(rawRef || "").trim();
  if (!txt) return undefined;
  const lower = txt.toLowerCase();
  for (const c of SIX_S_STANDARD_CLAUSES) {
    if (
      txt.includes(c.code) ||
      txt.includes(c.item) ||
      lower.includes(c.codeEn.toLowerCase()) ||
      lower.includes(c.itemEn.toLowerCase()) ||
      new RegExp(`\\b(sort|seiri|set\\s*in\\s*order|seiton|shine|seiso|standardize|seiketsu|sustain|shitsuke|safety)[\\s\\-_:]*${c.num}\\b`, "i").test(txt)
    ) {
      return c;
    }
  }
  return undefined;
}

export function resolveClauseText(rawRef: string): string {
  const txt = String(rawRef || "").trim();
  if (!txt) return "";
  const clause = findSixSClause(txt);
  if (clause) {
    return `【${clause.code} ${clause.item}】${clause.requirement}`;
  }
  return txt;
}

export function localizeSixSClauseText(rawText: string, lang: "zh" | "en"): string {
  const txt = String(rawText || "").trim();
  if (!txt || lang !== "en") return txt;
  if (txt === "【全厂通用 6S 现场检查标准清单】依据整理、整顿、清扫、清洁、素养、安全 34 项通用标准执行核查。") {
    return "[Plant-Wide 6S Inspection Checklist] Evaluated against all 34 standards across Sort, Set in Order, Shine, Standardize, Sustain, and Safety.";
  }
  if (txt === "已按当前现场画面完成 6S 核心合规规则核查，未见不符合项。") {
    return "Completed core 6S compliance checks on current site view; no non-compliance detected.";
  }
  const clause = findSixSClause(txt);
  if (clause) {
    return `[${clause.codeEn} · ${clause.itemEn}] ${clause.requirementEn}`;
  }
  return txt;
}

export function localizeSixSClauseRef(rawClause: string, lang: "zh" | "en"): string {
  const txt = String(rawClause || "").trim();
  if (!txt || lang !== "en") return txt;
  if (txt === "无不符合项") return "None";
  if (txt === "不符合《6S 现场检查标准清单》对应要求") {
    return "Violates 6S Site Inspection Checklist requirements";
  }
  // Find all matched clauses referenced in the string
  const matchedClauses = SIX_S_STANDARD_CLAUSES.filter(
    (c) =>
      txt.includes(c.code) ||
      txt.includes(c.item) ||
      txt.toLowerCase().includes(c.codeEn.toLowerCase())
  );
  if (matchedClauses.length > 0 && /不符合|要求|清单/.test(txt)) {
    const tags = matchedClauses.map((c) => `[${c.codeEn}: ${c.itemEn}]`).join(", ");
    return `Violates 6S Checklist ${tags}`;
  }
  return txt;
}

export function extractSixSData(parsed: any, templateId: string): SixSResultData | undefined {
  if (!parsed || typeof parsed !== "object") return undefined;
  const isSixSTemplate = templateId.startsWith("dezhou-6s-");
  const hasSixSFields =
    typeof parsed.sixSDisorderScore === "number" ||
    Array.isArray(parsed.sixSBasis) ||
    typeof parsed.sixSVerdict === "string" ||
    typeof parsed.sixSClause === "string";

  if (!isSixSTemplate && !hasSixSFields) return undefined;

  const riskStr = String(parsed.riskLevel || "").trim();
  const isHighRisk = riskStr.startsWith("高") || /^high/i.test(riskStr);
  const isMedRisk = riskStr.startsWith("中") || /^med/i.test(riskStr);

  const rawScore =
    typeof parsed.sixSDisorderScore === "number" && !Number.isNaN(parsed.sixSDisorderScore)
      ? Math.max(0, Math.min(100, Math.round(parsed.sixSDisorderScore)))
      : isHighRisk
        ? 85
        : isMedRisk
          ? 70
          : 18;

  const { grade, label } = scoreToGrade(rawScore);
  const rawBasis: string[] = Array.isArray(parsed.sixSBasis) ? parsed.sixSBasis : [];
  const basisList = rawBasis
    .map((b) => resolveClauseText(b))
    .filter(Boolean);

  const defaultThreshold = 60;
  const rawVerdict = String(parsed.sixSVerdict || "").trim();
  const verdict: "合格" | "不合格" =
    rawVerdict === "合格" || /^pass$/i.test(rawVerdict)
      ? "合格"
      : rawVerdict === "不合格" || /^fail$/i.test(rawVerdict)
        ? "不合格"
        : rawScore >= defaultThreshold
          ? "不合格"
          : "合格";

  const nonCompliantClause =
    typeof parsed.sixSClause === "string" && parsed.sixSClause.trim()
      ? parsed.sixSClause.trim()
      : verdict === "合格"
        ? "无不符合项"
        : basisList.length > 0
          ? `不符合 ${basisList.map((b) => b.split("】")[0] + "】").join("、")} 要求`
          : "不符合《6S 现场检查标准清单》对应要求";

  const issueRecord =
    typeof parsed.sixSIssueRecord === "string" && parsed.sixSIssueRecord.trim()
      ? parsed.sixSIssueRecord.trim()
      : parsed.headline || parsed.summary || "";

  return {
    basisList:
      basisList.length > 0
        ? basisList
        : ["【全厂通用 6S 现场检查标准清单】依据整理、整顿、清扫、清洁、素养、安全 34 项通用标准执行核查。"],
    disorderScore: rawScore,
    gradeLevel: grade,
    gradeLabel: typeof parsed.sixSGradeLabel === "string" && parsed.sixSGradeLabel.trim() ? parsed.sixSGradeLabel.trim() : label,
    threshold: defaultThreshold,
    verdict,
    nonCompliantClause,
    issueRecord
  };
}

// 为「6S 综合检查（单模版）」生成初始精简 3 节点（分析前避免平铺全部规则）
export function buildInitialDynamicSixSNodes(allNodes: AgentNodeCall[]): AgentNodeCall[] {
  const sampleNode = allNodes.find((n) => n.resourceType === "imageLibrary") || {
    id: "node-lib-dezhou-6s-site-inspection",
    nodeName: "标准样本库加载",
    role: "加载德洲 6S 图文对照基准库",
    resourceType: "imageLibrary" as const,
    resourceName: "德洲五金 6S 图文对照基准库（Few-shot）",
    status: "waiting" as const,
    summary: ""
  };
  const agentNode = allNodes.find((n) => n.resourceType === "agent") || {
    id: "node-agent-dezhou-6s-site-inspection",
    nodeName: "决策智能体",
    role: "量化评估与输出规范结论",
    resourceType: "agent" as const,
    resourceName: "德洲 6S 综合现场检查 Agent（单模版）",
    status: "waiting" as const,
    summary: ""
  };
  const routerNode: AgentNodeCall = {
    id: "node-skill-6s-rule-match",
    nodeName: "6S 规则匹配",
    role: "按现场画面自动匹配对应 6S 检查规则与条款",
    resourceType: "tool",
    resourceName: "6S 规则匹配引擎",
    status: "waiting",
    summary: ""
  };
  return [
    { ...sampleNode, status: "waiting", summary: "" },
    routerNode,
    { ...agentNode, status: "waiting", summary: "" }
  ];
}

// 依据大模型实际命中的 6S 条款与场景，收束为唯一的「6S 规则匹配」节点，单击展开后展示本次具体匹配到的规则项
export function buildRoutedSixSNodes(
  sixSData: SixSResultData | undefined,
  steps: string[],
  allNodes: AgentNodeCall[]
): AgentNodeCall[] {
  const sampleNode = allNodes.find((n) => n.resourceType === "imageLibrary");
  const agentNode = allNodes.find((n) => n.resourceType === "agent");
  const basisList = (sixSData?.basisList || []).filter(Boolean);
  const textPool = [
    ...basisList,
    sixSData?.nonCompliantClause || "",
    sixSData?.issueRecord || ""
  ].join(" ");

  const matchedTags: string[] = [];
  const isSeiton = /整理-1|整理-2|整理-3|整理-4|整顿-6|整顿-7|整顿-8|整顿-9|整顿-10|清扫-13|胶框|泡沫盒|包材|麻袋|纸箱|托盘|台面|货架|定置|sort-[1-4]|set in order-(6|7|8|9|10)|pallet|crate|rack|shelf/i.test(textPool);
  const isSeiso = /清扫-12|清扫-14|清扫-15|清扫-16|素养-25|蜘蛛网|垃圾|个人物品|水杯|饮料瓶|污渍|积尘|shine-(12|14|15|16)|sustain-25|cobweb|trash|debris|personal item/i.test(textPool);
  const isSafety = /整理-5|整顿-11|安全-27|安全-28|安全-29|安全-30|安全-31|安全-32|安全-33|安全-34|通道|过道|楼梯|货梯|出口灯|灭火器|消防|化学品|油桶|油漆|MSDS|二次容器|sort-5|set in order-11|safety-(2[7-9]|3[0-4])|aisle|exit|extinguisher|chemical|hazmat/i.test(textPool);

  if (isSeiton) matchedTags.push("整顿定置与物料摆放");
  if (isSeiso) matchedTags.push("清扫卫生与素养规范");
  if (isSafety) matchedTags.push("通道安全与消防红线");
  if (matchedTags.length === 0) {
    matchedTags.push(sixSData?.verdict === "合格" ? "6S 现场合规复核" : "6S 综合规则匹配");
  }

  const matchedItems =
    basisList.length > 0
      ? basisList
      : sixSData?.nonCompliantClause && sixSData.nonCompliantClause !== "无不符合项"
        ? [sixSData.nonCompliantClause]
        : ["已按当前现场画面完成 6S 核心合规规则核查，未见不符合项。"];

  const ruleMatchNode: AgentNodeCall = {
    id: "node-skill-6s-rule-match",
    nodeName: "6S 规则匹配",
    role: "按画面场景自动匹配《6S 现场检查标准清单》对应规则",
    resourceType: "tool",
    resourceName: `命中 ${matchedItems.length} 项规则`,
    status: "completed",
    statusLabel: `已匹配 ${matchedItems.length} 项`,
    matchedRuleTags: matchedTags,
    matchedRuleItems: matchedItems,
    summary:
      steps[1] ||
      `已针对当前现场画面自动匹配 ${matchedItems.length} 项 6S 检查规则（${matchedTags.join("、")}）。`
  };

  const finalNodes: AgentNodeCall[] = [];
  if (sampleNode) {
    finalNodes.push({
      ...sampleNode,
      status: "completed",
      summary: steps[0] || "已加载《6S 现场检查标准清单》及德洲实景对照样本基准。"
    });
  }
  finalNodes.push(ruleMatchNode);
  if (agentNode) {
    finalNodes.push({
      ...agentNode,
      status: "completed",
      summary:
        steps[2] ||
        (sixSData
          ? `量化评估现场偏离度 ${sixSData.disorderScore}%（${sixSData.gradeLabel}），输出规范判定结论：${sixSData.verdict}。`
          : "已完成量化评估并输出 6S 规范判定结论。")
    });
  }
  return finalNodes;
}

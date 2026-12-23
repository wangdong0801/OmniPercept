import { AgentConfig, SkillConfig, SampleLibrary, AnalysisTemplate } from "../types";
import dezhou6sSingleBundle from "../../dezhou-6s-template.json";
import dezhou6sMultiBundle from "../../dezhou-6s-multi-templates.json";

const DEZHOU_6S_SYNC_VERSION = "2026-12-21-v8";

export const DEFAULT_TEMPLATE_CATEGORIES = [
  "6S 现场巡检",
  "工业设备巡检",
  "安全与通用视觉",
] as const;

export const FALLBACK_TEMPLATE_CATEGORY = "其他自定义";

export function inferTemplateCategory(template: { id?: string; name?: string; category?: string }): string {
  const explicit = template.category?.trim();
  if (explicit) return explicit;
  const id = (template.id || "").toLowerCase();
  const name = template.name || "";
  if (id.startsWith("dezhou-6s-") || name.includes("6S")) {
    return "6S 现场巡检";
  }
  if (
    id.startsWith("gas-meter-") ||
    id.startsWith("motor") ||
    id.startsWith("cabinet-") ||
    /燃气表|电机|配电柜/.test(name)
  ) {
    return "工业设备巡检";
  }
  if (
    id === "scene-description" ||
    id === "person-attribute-action" ||
    id === "object-helmet-detection" ||
    id.startsWith("factory-") ||
    /安全帽|PPE|通道遮挡|场景全景|人物特征|物品识别/.test(name)
  ) {
    return "安全与通用视觉";
  }
  return FALLBACK_TEMPLATE_CATEGORY;
}

export function getOrderedTemplateCategories(
  templates: Array<{ id?: string; name?: string; category?: string }>
): string[] {
  const countMap = new Map<string, number>();
  templates.forEach((t) => {
    const cat = inferTemplateCategory(t);
    countMap.set(cat, (countMap.get(cat) || 0) + 1);
  });
  const result: string[] = [];
  DEFAULT_TEMPLATE_CATEGORIES.forEach((cat) => {
    if ((countMap.get(cat) || 0) > 0) result.push(cat);
  });
  for (const cat of countMap.keys()) {
    if (!result.includes(cat) && cat !== FALLBACK_TEMPLATE_CATEGORY) {
      result.push(cat);
    }
  }
  if ((countMap.get(FALLBACK_TEMPLATE_CATEGORY) || 0) > 0) {
    result.push(FALLBACK_TEMPLATE_CATEGORY);
  }
  return result;
}

const DEZHOU_6S_AGENTS: AgentConfig[] = [
  dezhou6sSingleBundle.agent as AgentConfig,
  ...(dezhou6sMultiBundle.agents as AgentConfig[])
];

const DEZHOU_6S_SKILLS: SkillConfig[] = [
  ...(dezhou6sSingleBundle.skills as SkillConfig[]),
  ...(dezhou6sMultiBundle.skills as SkillConfig[])
];

const DEZHOU_6S_SAMPLES: SampleLibrary[] = [
  dezhou6sSingleBundle.sampleLibrary as SampleLibrary,
  ...(dezhou6sMultiBundle.samples as SampleLibrary[])
];

const DEZHOU_6S_TEMPLATES: AnalysisTemplate[] = [
  dezhou6sSingleBundle.template as AnalysisTemplate,
  ...(dezhou6sMultiBundle.templates as AnalysisTemplate[])
];

// Default Agents (包括 11 套现场研判专属智能体)
export const DEFAULT_AGENTS: AgentConfig[] = [
  {
    id: "agent-meter",
    name: "燃气表与压力表读数研判 Agent",
    model: "qwen3-vl:8b",
    systemInstruction: "专精识别燃气表数字显示屏与圆形压力表指针位置，并融合实时甲烷传感器数据进行气密性与泄漏风险多源关联研判。",
    temperature: 0.1
  },
  {
    id: "agent-ch4",
    name: "甲烷气体泄露感知 Agent",
    model: "qwen3-vl:8b",
    systemInstruction: "专精气体泄露与传感器数据熔合，结合表计读数与甲烷浓度分析气密性与爆燃隐患。",
    temperature: 0.1
  },
  {
    id: "agent-motor",
    name: "电机运行状态研判 Agent",
    model: "qwen3-vl:8b",
    systemInstruction: "专精识别电机外观、运行振动发热与异常状态，评估设备运行可靠度。",
    temperature: 0.1
  },
  {
    id: "agent-motor-sound",
    name: "电机声纹与视频诊断 Agent",
    model: "qwen3-vl:8b",
    systemInstruction: "专精分析电机运转多模态视频动态帧与声谱声学特征，判断是否有异常异响或振动噪音。",
    temperature: 0.1
  },
  {
    id: "agent-leakage",
    name: "地面渗漏排查 Agent",
    model: "qwen3-vl:8b",
    systemInstruction: "专精排查设备周围地面的油污与水渍泄漏痕迹，评估地面反光与液体扩散范围。",
    temperature: 0.1
  },
  {
    id: "agent-cabinet-door",
    name: "配电柜闭合检查 Agent",
    model: "qwen3-vl:8b",
    systemInstruction: "专精检查电控柜门闭合密封度及柜门边缘接缝状态，确认有无异常开启或未完全闭合的情况。",
    temperature: 0.1
  },
  {
    id: "agent-cabinet-light",
    name: "配电柜指示灯研判 Agent",
    model: "qwen3-vl:8b",
    systemInstruction: "专精排查电控柜最右侧电源指示灯是否正常亮绿灯，以及电控柜上方报警灯是否异常点亮。",
    temperature: 0.1
  },
  {
    id: "agent-safety-expert",
    name: "安全督导高级专家 Agent",
    model: "gemini-2.5-flash",
    systemInstruction: "你是一个高级多模态安全督导检测大师。你需要根据现场图像，对车间通道畅通情况、物品码放状态以及任何可能发生的绊倒、滑倒、高空坠物等物理危险源进行高灵敏度研判。",
    temperature: 0.1
  },
  {
    id: "agent-ppe-auditor",
    name: "PPE 穿戴合规审计 Agent",
    model: "gemini-2.5-flash",
    systemInstruction: "你是一个专业的工厂个人防护装备 (PPE) 智能穿戴审计专家。你需要精准分析图像中所有的现场作业人员，仔细对照安全帽、防静电反光背心、防尘面罩、护目镜和绝缘防护手套。",
    temperature: 0.15
  },
  {
    id: "agent-instrument-specialist",
    name: "工业仪器仪表读数与故障研判 Agent",
    model: "gemini-2.5-flash",
    systemInstruction: "你是一个高精度工业仪表数显及控制面板诊断专家。识别圆盘指针仪表、数显液晶屏、红绿黄状态故障指示灯，并说明设备运行状态。",
    temperature: 0.05
  },
  {
    id: "agent-sound-analyzer",
    name: "声学频谱信号分析与诊断 Agent",
    model: "gemini-2.5-flash",
    systemInstruction: "你是一个高级工业声谱与环境噪音诊断专家。通过分析音频的声学特征，寻找高频尖锐摩擦、低频沉闷撞击、不规则震颤等轴承或齿轮故障迹象。",
    temperature: 0.2
  },
  {
    id: "agent-scene-describer",
    name: "视觉场景全景理解 Agent",
    model: "gemini-2.5-flash",
    systemInstruction: "你是一个专业的多模态视觉场景理解与环境描述专家。你需要以客观、准确、层次分明的方式描述图像中的整体环境、空间结构、关键物体分布、光照与天气条件，以及现场作业或运行状态，不凭空捏造画面中不存在的内容，对模糊或被遮挡区域明确标注。",
    temperature: 0.2
  },
  {
    id: "agent-person-analyzer",
    name: "人物外观与行为语义分析 Agent",
    model: "gemini-2.5-flash",
    systemInstruction: "你是一个高精度的人物属性与动作行为视觉分析专家。你需要准确统计画面中的人物数量，对每个人物的着装（上衣、下装、反光服、鞋履颜色与款式）、帽饰佩戴（安全帽/鸭舌帽/无帽及颜色）、随身配饰（口罩/手套/背包）、肢体姿态、正在执行的动作以及手持物品进行细粒度结构化描述。若人物被遮挡或背对镜头导致部分属性不可见，需明确注明“不可见/无法确认”。",
    temperature: 0.15
  },
  {
    id: "agent-helmet-detector",
    name: "安全帽目标检测与合规研判 Agent",
    model: "gemini-2.5-flash",
    systemInstruction: "你是一个专注于工业与施工现场安全帽目标识别的视觉检测专家。你需要高精度区分安全帽与其他普通帽子（如鸭舌帽、针织帽、草帽），准确识别画面中所有安全帽（包含佩戴在头上的和放置/手持的）的数量、颜色和位置，并逐一核查现场人员的佩戴状态（已规范佩戴、未佩戴、佩戴不规范/未系帽带），输出清晰的数量统计、合规率与违规人员定位。",
    temperature: 0.1
  },
  ...DEZHOU_6S_AGENTS
];

// Default Skills (包括 11 套现场模版所需算子)
export const DEFAULT_SKILLS: SkillConfig[] = [
  {
    id: "skill-gauge-ocr",
    name: "仪表数显 OCR 识别算子",
    type: "image",
    description: "精准提取燃气表数字液晶显示屏上的读数数值与单位。",
    customRules: "1. 自动定界燃气数显屏幕区域；\n2. 识别七段数码管或液晶数字字符；\n3. 校验读数合理性与累积气量。"
  },
  {
    id: "skill-gauge-pointer",
    name: "指针偏角量程换算工具",
    type: "image",
    description: "识别圆盘压力表指针相对零点刻度的偏转角度并换算为实际压力值 (MPa/bar)。",
    customRules: "1. 拟合圆盘压力表表盘圆心与刻度线分布；\n2. 识别指针针尖朝向角度；\n3. 换算量程读数并判定是否处于绿区正常工况。"
  },
  {
    id: "skill-ch4-correlation",
    name: "甲烷传感器多源关联比对算子",
    type: "image",
    description: "融合现场实测甲烷浓度数据，评估燃气管路密封性与泄漏等级。",
    customRules: "1. 关联同步 Status 模块甲烷传感器实测浓度；\n2. 比对安全阈值（0.5%LEL）；\n3. 输出多源关联气密性定界结论。"
  },
  {
    id: "skill-motor-visual",
    name: "电机运转多模态视觉算子",
    type: "image",
    description: "识别电机外观机壳、接线盒、风扇罩及安装底座的机械状态与过热变色迹象。",
    customRules: "1. 检查电机主体机壳是否有裂纹、锈蚀或油污覆盖；\n2. 观察电机紧固螺栓与地脚接触状态；\n3. 识别外壳表面是否有过热变色或异常振动位移痕迹。"
  },
  {
    id: "skill-video-frame",
    name: "视频动态帧识别算子",
    type: "image",
    description: "对电机运转连续视频帧进行运动矢量分析与异常抖动捕获。",
    customRules: "1. 抽取视频关键运行帧；\n2. 计算轴承端盖与联轴器运动光流；\n3. 检测周期性偏心抖动与异常摆幅。"
  },
  {
    id: "skill-stft-sound",
    name: "短时傅里叶声纹分析工具",
    type: "audio",
    description: "对电机运转伴音进行时频 STFT 变换，提取异常摩擦尖叫与不规则撞击杂音。",
    customRules: "1. 对音频信号执行短时傅里叶变换生成语谱图；\n2. 检索 2kHz~8kHz 频段的异常高频峰值；\n3. 区分稳态电磁蜂鸣与轴承滚道剥落摩擦声。"
  },
  {
    id: "skill-leakage-oil-water",
    name: "地面反光与油污识别算子",
    type: "image",
    description: "利用图像对比度与高光反射分析，检测设备基座地面上的润滑油渍与冷却水渗漏。",
    customRules: "1. 识别地面区域的高光镜面反射与彩虹油膜光斑；\n2. 定界深色暗斑与水渍蔓延边界；\n3. 评估渗漏液体属性（油污/积水）与扩散面积。"
  },
  {
    id: "skill-cabinet-seam",
    name: "柜门边缘接缝检测算子",
    type: "image",
    description: "检测配电柜门边缘缝隙均匀度及门把手/锁扣闭合状态。",
    customRules: "1. 边缘检测柜门左右两侧与上下边缘缝隙宽度；\n2. 识别门把手旋转角度与机械锁扣锁定状态；\n3. 判定柜门是否处于虚掩、微开或完全密闭状态。"
  },
  {
    id: "skill-cabinet-led",
    name: "LED 状态灯多光谱识别算子",
    type: "image",
    description: "精准识别配电柜电源指示灯与顶部声光报警灯的颜色与点亮状态。",
    customRules: "1. 定位配电柜面板右侧电源指示灯，判定是否呈正常绿色常亮；\n2. 定位柜体顶部警示灯罩，检测是否有黄色/红色报警灯异常激活；\n3. 综合输出电气供电及故障报警状态。"
  },
  {
    id: "skill-hazard-locating",
    name: "多维危险源定界与定位",
    type: "image",
    description: "重点检查黄线内通道，识别废料堆积或液体泄漏的空间相对方位。",
    customRules: "1. 重点扫描车间通道黄线标志线内的区域；\n2. 寻找任何绊倒/滑倒隐患；\n3. 描述隐患相对方位。"
  },
  {
    id: "skill-ppe-classification",
    name: "劳保穿戴合规多分类比对",
    type: "image",
    description: "交叉核对作业人员的安全帽与反光服，生成合规率统计表。",
    customRules: "1. 列出图像中检测到的所有人头数；\n2. 检查每一位人员是否穿戴安全帽、反光服；\n3. 给出整体 PPE 合规率。"
  },
  {
    id: "skill-scene-environment",
    name: "场景环境与光照语义解析算子",
    type: "image",
    description: "识别图像所处场所类型、室内外属性、空间层次、地面墙体材质及光照天气条件。",
    customRules: "1. 判定场景类别（车间/机房/室外工地/道路/办公区/走廊等）与室内外属性；\n2. 分析光照条件（自然光/人工照明/昏暗/逆光/夜间补光）与能见度；\n3. 概括画面整体整洁度与作业氛围。"
  },
  {
    id: "skill-scene-objects",
    name: "画面主体与空间布局清点算子",
    type: "image",
    description: "按前/中/背景与左/中/右方位清点画面中的核心设备、设施、车辆、物料及标识标牌。",
    customRules: "1. 划分前景、中景、背景并列出各区域核心主体；\n2. 标注主要物体、设备、人员的大致数量与相对位置；\n3. 提取画面中清晰可见的警示标识、标语或关键文字信息。"
  },
  {
    id: "skill-person-attire",
    name: "人物着装与帽饰细粒度属性算子",
    type: "image",
    description: "精准解析人物上衣、下装、鞋履、反光背心及各类帽饰的颜色、款式与佩戴特征。",
    customRules: "1. 按从左到右为画面中每位人物编号；\n2. 分别提取上衣（款式/长短袖/颜色/是否套穿反光背心）、下装（款式/颜色）及鞋履特征；\n3. 识别头部是否戴帽及帽子类型（安全帽/鸭舌帽/头盔/无帽）与颜色，补充口罩、眼镜、手套等配饰信息。"
  },
  {
    id: "skill-person-action",
    name: "人体姿态与交互动作识别算子",
    type: "image",
    description: "识别人物站立、行走、弯腰、操作设备、搬运、攀爬等肢体动作及手持物品状态。",
    customRules: "1. 判断人物身体朝向（正面/侧面/背面）与基础姿态（站立/蹲姿/弯腰/行走/坐姿）；\n2. 描述人物正在执行的具体行为动作及与周围设备/人员的交互关系；\n3. 识别人物双手是否持有工具、仪器、物料或手机等物品。"
  },
  {
    id: "skill-helmet-detection",
    name: "安全帽目标定界与颜色分类算子",
    type: "image",
    description: "精准定位画面中所有安全帽目标并区分颜色，排除普通帽饰干扰。",
    customRules: "1. 检索画面中所有安全帽（含头部佩戴与手持/放置状态），排除鸭舌帽、针织帽等非安全帽；\n2. 统计安全帽总数并按颜色（红/黄/蓝/白/橙等）分类汇总；\n3. 标注每顶安全帽在画面中的大致方位及状态（佩戴中/手持/闲置放置）。"
  },
  {
    id: "skill-helmet-compliance",
    name: "安全帽规范佩戴与人员比对算子",
    type: "image",
    description: "交叉核对在场人员头部与安全帽位置，评估佩戴规范性并统计合规率。",
    customRules: "1. 统计画面中可见人员总数及已佩戴安全帽人数；\n2. 检查佩戴是否端正（有无歪戴、反戴）及下颚带系紧状态（看不清时明确说明）；\n3. 输出未佩戴或不规范佩戴人员的具体方位、合规率及整改建议。"
  },
  ...DEZHOU_6S_SKILLS
];

// Default Sample Libraries (包括现场图谱库)
export const DEFAULT_SAMPLES: SampleLibrary[] = [
  {
    id: "lib-gas-meter",
    name: "燃气表与压力表标准对照图谱库",
    description: "包含工业膜式燃气表数显屏、指针压力表正常/超压刻度及甲烷浓度安全对照图谱。",
    type: "image",
    samples: [
      {
        id: "sample-gas-1",
        name: "燃气数显表与压力表正常工作图谱",
        type: "image",
        data: "https://images.unsplash.com/photo-1590986424791-2355375a0a55?auto=format&fit=crop&w=400&q=80",
        description: "数显读数清晰无缺画，指针指示在额定工作气压绿区范围内，气密性良好。"
      }
    ]
  },
  {
    id: "lib-motor-status",
    name: "电机外观与机械状态图谱库",
    description: "包含工业三相异步电机正常机壳、轴承端盖、过热变色及地脚松动对比图谱。",
    type: "image",
    samples: [
      {
        id: "sample-motor-1",
        name: "电机正常外观与装配标准",
        type: "image",
        data: "https://images.unsplash.com/photo-1581092160607-ee22621dd758?auto=format&fit=crop&w=400&q=80",
        description: "机壳表面清洁干燥无渗油，接地线牢固，紧固螺栓无松脱松动痕迹。"
      }
    ]
  },
  {
    id: "lib-motor-sound",
    name: "电机声纹与异常振音频谱库",
    description: "包含电机平稳运转蜂鸣、轴承早期点蚀剥落、转子不平衡声纹对比库。",
    type: "audio",
    samples: [
      {
        id: "sample-audio-motor",
        name: "电机平稳平滑运转基准音",
        type: "audio",
        data: "https://www.soundhelix.com/examples/mp3/SoundHelix-Song-1.mp3",
        description: "声谱能量集中在 50Hz 工频及低阶谐波，无高频尖锐啸叫或金属碰擦声。"
      }
    ]
  },
  {
    id: "lib-ground-leakage",
    name: "地面液体渗漏图谱库",
    description: "包含工业环氧地坪及水泥地面干燥状态、局部油污反光与冷却水滴漏图谱。",
    type: "image",
    samples: [
      {
        id: "sample-leak-1",
        name: "地面清洁干燥合格基准",
        type: "image",
        data: "https://images.unsplash.com/photo-1581091226825-a6a2a5aee158?auto=format&fit=crop&w=400&q=80",
        description: "设备基座周围地面干燥无油污堆积，无液体反光与蔓延痕迹。"
      }
    ]
  },
  {
    id: "lib-cabinet-struct",
    name: "配电柜结构安全图谱库",
    description: "包含低压成套配电柜、PLC 控制柜门锁闭合标准与密封胶条完好性图谱。",
    type: "image",
    samples: [
      {
        id: "sample-cab-1",
        name: "配电柜门严密闭合锁止图谱",
        type: "image",
        data: "https://images.unsplash.com/photo-1621905251189-08b45d6a269e?auto=format&fit=crop&w=400&q=80",
        description: "柜门边缘缝隙均匀（<2mm），把手转动锁紧到位，防尘密封条完整。"
      }
    ]
  },
  {
    id: "lib-cabinet-led",
    name: "控制柜指示灯标定特征库",
    description: "包含控制柜运行绿灯常亮、黄色预警灯与红色故障报警灯点亮比对图谱。",
    type: "image",
    samples: [
      {
        id: "sample-led-1",
        name: "电源正常绿灯指示标定图",
        type: "image",
        data: "https://images.unsplash.com/photo-1504307651254-35680f356dfd?auto=format&fit=crop&w=400&q=80",
        description: "主回路电源指示灯呈现高亮鲜绿色，报警指示灯处于熄灭常态。"
      }
    ]
  },
  {
    id: "lib-hazard-samples",
    name: "通道安全与物理隐患图谱样本库",
    description: "工厂车间物理隐患标准对比库，包含废料乱堆、积水油污等反面教材。",
    type: "image",
    samples: [
      {
        id: "hazard-sample-1",
        name: "通道木托盘占用标准隐患",
        type: "image",
        data: "https://images.unsplash.com/photo-1586528116311-ad8dd3c8310d?auto=format&fit=crop&w=400&q=80",
        description: "在主安全走道正中间随意放置了2个闲置木托盘，严重遮挡安全疏散路线。"
      }
    ]
  },
  {
    id: "lib-ppe-samples",
    name: "PPE 个人防护规范比对样本库",
    description: "展示红黄蓝绿安全帽标准佩戴、面罩与反光背心合规穿戴对比样本。",
    type: "image",
    samples: [
      {
        id: "ppe-sample-1",
        name: "规范穿戴：反光衣与黄色安全帽",
        type: "image",
        data: "https://images.unsplash.com/photo-1504307651254-35680f356dfd?auto=format&fit=crop&w=400&q=80",
        description: "标准现场装配人员：规范扣紧下颚带的黄色安全帽、高可视度橙色反光服。"
      }
    ]
  },
  {
    id: "lib-scene-reference",
    name: "通用场景语义理解对照图谱库",
    description: "包含工业车间、室外作业场、走廊通道等典型场景的环境布局与光照对照参考图谱。",
    type: "image",
    samples: [
      {
        id: "scene-sample-1",
        name: "标准工业车间全景环境参考",
        type: "image",
        data: "https://images.unsplash.com/photo-1581091226825-a6a2a5aee158?auto=format&fit=crop&w=400&q=80",
        description: "室内工业厂房场景：照明均匀，通道与设备区划分清晰，地面整洁无杂物遮挡。"
      }
    ]
  },
  {
    id: "lib-person-behavior",
    name: "人物着装与作业动作标准图谱库",
    description: "包含现场作业人员典型着装款式、帽饰类型与常见站立/巡检/操作动作对比图谱。",
    type: "image",
    samples: [
      {
        id: "person-sample-1",
        name: "现场人员着装与操作姿态参考",
        type: "image",
        data: "https://images.unsplash.com/photo-1504307651254-35680f356dfd?auto=format&fit=crop&w=400&q=80",
        description: "作业人员身穿高可视度反光背心与深色长袖工装，头戴黄色安全帽，呈站立巡检姿态。"
      }
    ]
  },
  {
    id: "lib-helmet-samples",
    name: "安全帽多色系与规范佩戴样本库",
    description: "包含红、黄、蓝、白等常见安全帽外观特征、规范佩戴姿态及未规范佩戴对照图谱。",
    type: "image",
    samples: [
      {
        id: "helmet-sample-1",
        name: "安全帽标准佩戴特征对照",
        type: "image",
        data: "https://images.unsplash.com/photo-1504307651254-35680f356dfd?auto=format&fit=crop&w=400&q=80",
        description: "帽壳完整无裂纹，帽檐朝前佩戴端正，下颚带贴合并扣紧，明显区别于普通布帽。"
      }
    ]
  },
  ...DEZHOU_6S_SAMPLES
];

// Default Templates (包含通用视觉场景与现场分析模版)
export const DEFAULT_TEMPLATES: AnalysisTemplate[] = [
  ...DEZHOU_6S_TEMPLATES,
  {
    id: "scene-description",
    name: "场景全景 · 画面内容与环境细节描述",
    description: "分析要点：场所类型、空间布局、核心物体与设备分布、光照天气及现场状态概述",
    type: "image",
    agentId: "agent-scene-describer",
    skillIds: ["skill-scene-environment", "skill-scene-objects"],
    sampleLibraryId: "lib-scene-reference",
    sampleLoadRule: "all",
    icon: "Camera",
    placeholder: "第一步：请上传任意现场实拍或监控抓拍图像，进行全景场景与环境细节描述...",
    defaultPrompt: "请对这张图片进行全面、客观、结构化的场景描述，包括：\n1. 环境与场所判断：判断拍摄场所类型（如工业车间、变电站、室外施工区、走廊通道、办公区等）、室内/室外属性以及光照或天气条件（明亮、昏暗、逆光、夜间补光等）；\n2. 空间布局与背景结构：按前景、中景、背景描述画面结构，包括地面材质、墙体围栏、通道划分及可见标识标牌；\n3. 核心主体与设施清单：列出画面中可见的主要设备、车辆、工具、物料、人员数量及大致相对方位（左/中/右、前/后）；\n4. 现场状态与细节总结：概括当前现场整体状态（作业中/空闲/施工中）、整洁度以及是否存在值得关注的异常或风险细节。",
    connections: [
      { from: "input", to: "skills" },
      { from: "skills", to: "sample" },
      { from: "sample", to: "agent" },
      { from: "agent", to: "output" }
    ]
  },
  {
    id: "person-attribute-action",
    name: "人物特征 · 着装穿戴与动作行为描述",
    description: "分析要点：人物数量与位置、上衣/下装/鞋履穿搭、帽饰佩戴、肢体动作及手持物品",
    type: "image",
    agentId: "agent-person-analyzer",
    skillIds: ["skill-person-attire", "skill-person-action"],
    sampleLibraryId: "lib-person-behavior",
    sampleLoadRule: "all",
    icon: "UserCheck",
    placeholder: "第一步：请上传包含人物的实拍或监控抓拍图像，进行着装、帽饰与动作行为分析...",
    defaultPrompt: "请逐一识别并详细描述图片中出现的所有人物（按从左到右顺序编号），对每位人物输出以下细节：\n1. 位置与朝向：人物在画面中的大致方位、身体朝向（正面/侧面/背面）及基础姿态；\n2. 服装穿着：上衣款式与颜色（如长袖工装、反光背心、夹克、T恤等）、下装款式与颜色（长裤、工装裤、牛仔裤等）以及鞋履特征；\n3. 头部与帽饰：是否戴帽子、帽子的具体类型与颜色（如安全帽、鸭舌帽、头盔等），以及是否佩戴口罩、眼镜、手套等随身配饰；\n4. 动作与手持物：当前正在进行的动作行为（如站立、行走、弯腰检查、操作设备、搬运物料、看手机、攀爬、交谈等）及双手是否持有工具、仪器或其他物品。对被遮挡或看不清的属性请明确注明。",
    connections: [
      { from: "input", to: "skills" },
      { from: "skills", to: "sample" },
      { from: "sample", to: "agent" },
      { from: "agent", to: "output" }
    ]
  },
  {
    id: "object-helmet-detection",
    name: "物品识别 · 安全帽检测与佩戴合规研判",
    description: "分析要点：安全帽目标数量、颜色分类、佩戴/放置状态、佩戴规范度及未戴人员定位",
    type: "image",
    agentId: "agent-helmet-detector",
    skillIds: ["skill-helmet-detection", "skill-helmet-compliance"],
    sampleLibraryId: "lib-helmet-samples",
    sampleLoadRule: "all",
    icon: "ShieldAlert",
    placeholder: "第一步：请上传施工、车间或巡检现场图像，进行安全帽专项物品识别与佩戴核查...",
    defaultPrompt: "请对图片中的“安全帽”进行专项物品识别与佩戴合规研判，并输出以下结构化信息：\n1. 检测数量统计：统计画面中检测到的安全帽总数量、可见人员总数量，以及安全帽颜色分布（红/黄/蓝/白/橙等）；\n2. 目标位置与状态：逐一说明每顶安全帽在画面中的位置，并区分“佩戴在头部”、“手持”或“放置在地面/设备/桌面上”，注意排除鸭舌帽等普通帽饰；\n3. 佩戴规范核查：核对每位人员是否佩戴安全帽、佩戴是否端正（有无歪戴/反戴）以及下颚带是否可见并系紧（若画质不足无法看清下颚带请如实说明）；\n4. 合规率与整改提示：给出安全帽佩戴合规率，明确标出未佩戴或不规范佩戴人员的位置并给出安全提示。",
    connections: [
      { from: "input", to: "skills" },
      { from: "skills", to: "sample" },
      { from: "sample", to: "agent" },
      { from: "agent", to: "output" }
    ]
  },
  {
    id: "gas-meter-photo1",
    name: "燃气表 · 数显读数与管网气密性研判",
    description: "分析要点：燃气数显表数值、压力表数值、甲烷浓度关联研判",
    type: "image",
    agentId: "agent-meter",
    skillIds: ["skill-gauge-ocr", "skill-gauge-pointer", "skill-ch4-correlation"],
    sampleLibraryId: "lib-gas-meter",
    sampleLoadRule: "all",
    icon: "Activity",
    placeholder: "第一步：请上传燃气表照片1进行数显读数与压力表指针研判...",
    defaultPrompt: "请仔细分析这张燃气表的照片，识别并读取燃气数显表上的数字显示数值，同时观察压力表的指针位置并读取压力值。结合现场实测的甲烷气体浓度数据进行多源关联研判，评估气密性与气体泄漏风险。",
    connections: [
      { from: "input", to: "skills" },
      { from: "skills", to: "sample" },
      { from: "sample", to: "agent" },
      { from: "agent", to: "output" }
    ]
  },
  {
    id: "gas-meter-photo2",
    name: "燃气表 · 压力复核与多源泄漏研判",
    description: "分析要点：燃气数显表数值、压力表数值、甲烷浓度关联研判",
    type: "image",
    agentId: "agent-meter",
    skillIds: ["skill-gauge-ocr", "skill-gauge-pointer", "skill-ch4-correlation"],
    sampleLibraryId: "lib-gas-meter",
    sampleLoadRule: "all",
    icon: "Activity",
    placeholder: "第一步：请上传燃气表照片2进行复核读数与气密性研判...",
    defaultPrompt: "请仔细分析这张燃气表的照片，识别并读取燃气数显表上的数字显示数值，同时观察压力表的指针位置并读取压力值。结合现场实测的甲烷气体浓度数据进行多源关联研判，评估气密性与气体泄漏风险。",
    connections: [
      { from: "input", to: "skills" },
      { from: "skills", to: "sample" },
      { from: "sample", to: "agent" },
      { from: "agent", to: "output" }
    ]
  },
  {
    id: "motor1-photo1",
    name: "电机1 · 机械外观与运行状态视觉研判",
    description: "分析要点：电机运行情况是否正常",
    type: "video",
    agentId: "agent-motor",
    skillIds: ["skill-motor-visual"],
    sampleLibraryId: "lib-motor-status",
    sampleLoadRule: "all",
    icon: "Wrench",
    placeholder: "第一步：请上传电机1外观照片1进行外观与振动发热状态研判...",
    defaultPrompt: "请分析这张电机1的照片，观察电机的运行状态，判断电机运行情况是否正常（包括是否有异常振动、异响、过热等迹象）。",
    connections: [
      { from: "input", to: "skills" },
      { from: "skills", to: "sample" },
      { from: "sample", to: "agent" },
      { from: "agent", to: "output" }
    ]
  },
  {
    id: "motor1-video",
    name: "电机1 · 动态运转与声纹异响多模态诊断",
    description: "分析要点：电机运行情况是否正常、声纹是否正常",
    type: "multimodal",
    agentId: "agent-motor-sound",
    skillIds: ["skill-video-frame", "skill-stft-sound"],
    sampleLibraryId: "lib-motor-sound",
    sampleLoadRule: "all",
    icon: "Play",
    placeholder: "第一步：请上传电机1运行视频或录音进行多模态运转诊断...",
    defaultPrompt: "请分析这段电机1的视频，观察电机的运行状态是否正常，同时分析声纹是否正常，判断是否有异常噪音或异响。",
    connections: [
      { from: "input", to: "skills" },
      { from: "skills", to: "sample" },
      { from: "sample", to: "agent" },
      { from: "agent", to: "output" }
    ]
  },
  {
    id: "motor1-photo2",
    name: "电机1 · 基座地面渗漏与油污排查",
    description: "分析要点：地面是否有油污和水渍泄漏",
    type: "image",
    agentId: "agent-leakage",
    skillIds: ["skill-leakage-oil-water"],
    sampleLibraryId: "lib-ground-leakage",
    sampleLoadRule: "all",
    icon: "ShieldAlert",
    placeholder: "第一步：请上传电机1周围地面照片2进行油污与积水排查...",
    defaultPrompt: "请分析这张电机1周围地面的照片，仔细检查地面是否有油污和水渍泄漏的痕迹。",
    connections: [
      { from: "input", to: "skills" },
      { from: "skills", to: "sample" },
      { from: "sample", to: "agent" },
      { from: "agent", to: "output" }
    ]
  },
  {
    id: "motor2-photo1",
    name: "电机2 · 机械外观与运行状态视觉研判",
    description: "分析要点：电机运行情况是否正常",
    type: "video",
    agentId: "agent-motor",
    skillIds: ["skill-motor-visual"],
    sampleLibraryId: "lib-motor-status",
    sampleLoadRule: "all",
    icon: "Wrench",
    placeholder: "第一步：请上传电机2外观照片1进行外观与振动发热状态研判...",
    defaultPrompt: "请分析这张电机2的照片，观察电机的运行状态，判断电机运行情况是否正常（包括是否有异常振动、异响、过热等迹象）。",
    connections: [
      { from: "input", to: "skills" },
      { from: "skills", to: "sample" },
      { from: "sample", to: "agent" },
      { from: "agent", to: "output" }
    ]
  },
  {
    id: "motor2-photo2",
    name: "电机2 · 基座地面渗漏与油污排查",
    description: "分析要点：地面是否有油污和水渍泄漏",
    type: "image",
    agentId: "agent-leakage",
    skillIds: ["skill-leakage-oil-water"],
    sampleLibraryId: "lib-ground-leakage",
    sampleLoadRule: "all",
    icon: "ShieldAlert",
    placeholder: "第一步：请上传电机2周围地面照片2进行油污与水渍排查...",
    defaultPrompt: "请分析这张电机2周围地面的照片，仔细检查地面是否有油污和水渍泄漏的痕迹。",
    connections: [
      { from: "input", to: "skills" },
      { from: "skills", to: "sample" },
      { from: "sample", to: "agent" },
      { from: "agent", to: "output" }
    ]
  },
  {
    id: "motor3-photo1",
    name: "电机3 · 机械外观与运行状态视觉研判",
    description: "分析要点：电机运行情况是否正常",
    type: "video",
    agentId: "agent-motor",
    skillIds: ["skill-motor-visual"],
    sampleLibraryId: "lib-motor-status",
    sampleLoadRule: "all",
    icon: "Wrench",
    placeholder: "第一步：请上传电机3外观照片1进行外观与运行状态研判...",
    defaultPrompt: "请分析这张电机3的照片，观察电机的运行状态，判断电机运行情况是否正常（包括是否有异常振动、异响、过热等迹象）。",
    connections: [
      { from: "input", to: "skills" },
      { from: "skills", to: "sample" },
      { from: "sample", to: "agent" },
      { from: "agent", to: "output" }
    ]
  },
  {
    id: "motor3-photo2",
    name: "电机3 · 基座地面渗漏与油污排查",
    description: "分析要点：地面是否有油污和水渍泄漏",
    type: "image",
    agentId: "agent-leakage",
    skillIds: ["skill-leakage-oil-water"],
    sampleLibraryId: "lib-ground-leakage",
    sampleLoadRule: "all",
    icon: "ShieldAlert",
    placeholder: "第一步：请上传电机3周围地面照片2进行油污与水渍排查...",
    defaultPrompt: "请分析这张电机3周围地面的照片，仔细检查地面是否有油污和水渍泄漏的痕迹。",
    connections: [
      { from: "input", to: "skills" },
      { from: "skills", to: "sample" },
      { from: "sample", to: "agent" },
      { from: "agent", to: "output" }
    ]
  },
  {
    id: "cabinet-photo1",
    name: "配电柜 · 柜门闭合与密闭安全检查",
    description: "分析要点：电控柜门是否正常关闭",
    type: "image",
    agentId: "agent-cabinet-door",
    skillIds: ["skill-cabinet-seam"],
    sampleLibraryId: "lib-cabinet-struct",
    sampleLoadRule: "all",
    icon: "Sliders",
    placeholder: "第一步：请上传配电柜门照片1进行门缝闭合与锁止状态研判...",
    defaultPrompt: "请分析这张配电柜的照片，检查电控柜门是否正常关闭，有无异常开启或未完全闭合的情况。",
    connections: [
      { from: "input", to: "skills" },
      { from: "skills", to: "sample" },
      { from: "sample", to: "agent" },
      { from: "agent", to: "output" }
    ]
  },
  {
    id: "cabinet-photo2",
    name: "配电柜 · 电源指示灯与报警状态研判",
    description: "分析要点：电源亮绿灯与报警灯异常点亮排查",
    type: "image",
    agentId: "agent-cabinet-light",
    skillIds: ["skill-cabinet-led"],
    sampleLibraryId: "lib-cabinet-led",
    sampleLoadRule: "all",
    icon: "Activity",
    placeholder: "第一步：请上传配电柜指示灯照片2进行电源绿灯与报警指示灯排查...",
    defaultPrompt: "请分析这张配电柜的照片，重点检查：1. 电控柜最右侧电源指示灯是否正常亮绿灯；2. 电控柜上方报警灯是否异常点亮。",
    connections: [
      { from: "input", to: "skills" },
      { from: "skills", to: "sample" },
      { from: "sample", to: "agent" },
      { from: "agent", to: "output" }
    ]
  },
  {
    id: "factory-hazard",
    name: "通道遮挡与环境隐患排查",
    description: "智能研判安全通道（黄线内/绿色通道）是否畅通，是否存在废料堆积、油污油水泄漏、线缆杂乱等绊倒/滑倒安全隐患。",
    type: "image",
    agentId: "agent-safety-expert",
    skillIds: ["skill-hazard-locating"],
    sampleLibraryId: "lib-hazard-samples",
    sampleLoadRule: "all",
    icon: "ShieldAlert",
    placeholder: "第一步：请点击或拖拽上传车间通道、加工区 or 仓储区现场实拍图像...",
    defaultPrompt: "请仔细检查此工厂车间图像，判断安全通道（黄线内或划定区域）是否畅通无阻，是否有任何可能导致绊倒、滑倒的杂物堆放、工具乱丢、积水、液体/油污泄露等安全隐患，并输出具体隐患项、隐患位置、推荐整改意见与安全等级评定。",
    connections: [
      { from: "input", to: "skills" },
      { from: "skills", to: "sample" },
      { from: "sample", to: "agent" },
      { from: "agent", to: "output" }
    ]
  },
  {
    id: "factory-ppe",
    name: "个人防护装备 (PPE) 穿戴合规检查",
    description: "检测现场人员是否合规佩戴安全帽、防静电工作服、防尘口罩、护目镜 or 绝缘防护手套。",
    type: "image",
    agentId: "agent-ppe-auditor",
    skillIds: ["skill-ppe-classification"],
    sampleLibraryId: "lib-ppe-samples",
    sampleLoadRule: "all",
    icon: "UserCheck",
    placeholder: "第一步：请点击或拖拽上传包含车间现场作业人员的清晰图像...",
    defaultPrompt: "请分析图像中的车间作业人员，判断其是否规范佩戴了安全帽、工作服、口罩、绝缘手套或防护镜等必需的个人防护装备（PPE），指出未合规佩戴人员的具体位置，并在结果中明确指出缺失装备，给出警示与安全操作规范整改建议。",
    connections: [
      { from: "input", to: "skills" },
      { from: "skills", to: "sample" },
      { from: "sample", to: "agent" },
      { from: "agent", to: "output" }
    ]
  }
];

// Helper to load config from localStorage with intelligent merge
export function getStoredConfig() {
  const agentsStr = localStorage.getItem("ultron_agents");
  const skillsStr = localStorage.getItem("ultron_skills");
  const samplesStr = localStorage.getItem("ultron_samples");
  const templatesStr = localStorage.getItem("ultron_templates");

  let agents: AgentConfig[] = agentsStr ? JSON.parse(agentsStr) : DEFAULT_AGENTS;
  let skills: SkillConfig[] = skillsStr ? JSON.parse(skillsStr) : DEFAULT_SKILLS;
  let samples: SampleLibrary[] = samplesStr ? JSON.parse(samplesStr) : DEFAULT_SAMPLES;
  let templates: AnalysisTemplate[] = templatesStr ? JSON.parse(templatesStr) : DEFAULT_TEMPLATES;

  const needDezhouSync = localStorage.getItem("ultron_dezhou_6s_version") !== DEZHOU_6S_SYNC_VERSION;
  const dezhouAgentIds = new Set(DEZHOU_6S_AGENTS.map(a => a.id));
  const dezhouSkillIds = new Set(DEZHOU_6S_SKILLS.map(s => s.id));
  const dezhouSampleIds = new Set(DEZHOU_6S_SAMPLES.map(s => s.id));
  const dezhouTemplateIds = new Set(DEZHOU_6S_TEMPLATES.map(t => t.id));

  if (needDezhouSync) {
    agents = agents.filter(a => !dezhouAgentIds.has(a.id));
    skills = skills.filter(s => !dezhouSkillIds.has(s.id));
    samples = samples.filter(s => !dezhouSampleIds.has(s.id));
    templates = templates.filter(t => !dezhouTemplateIds.has(t.id));
  }

  // 自动合并缺失的分析模版及对应智能体、技能与图谱库
  DEFAULT_AGENTS.forEach(defA => {
    if (!agents.some(a => a.id === defA.id)) {
      agents.push(defA);
    }
  });

  DEFAULT_SKILLS.forEach(defS => {
    if (!skills.some(s => s.id === defS.id)) {
      skills.push(defS);
    }
  });

  DEFAULT_SAMPLES.forEach(defSamp => {
    if (!samples.some(s => s.id === defSamp.id)) {
      samples.push(defSamp);
    }
  });

  let templatesMigrated = needDezhouSync;
  const LEGACY_TEMPLATE_NAME_PATTERN = /^\d+\.\s*(燃气表|电机\d|配电柜)\s*-\s*/;

  DEFAULT_TEMPLATES.forEach(defTmpl => {
    const existing = templates.find(t => t.id === defTmpl.id);
    if (!existing) {
      templates.push(defTmpl);
      templatesMigrated = true;
    } else {
      if (
        existing.name !== defTmpl.name &&
        (LEGACY_TEMPLATE_NAME_PATTERN.test(existing.name) ||
          (defTmpl.id === "factory-ppe" && existing.name === "个人防护装备 (PPE) 穿戴合规检测"))
      ) {
        existing.name = defTmpl.name;
        templatesMigrated = true;
      }
      // 同步修正历史缓存中识别方式误标为 image 的视频/音视频模版类型
      if (existing.type === "image" && defTmpl.type !== "image") {
        existing.type = defTmpl.type;
        templatesMigrated = true;
      }
    }
  });

  // 确保 5 套德洲 6S 模版（单模版 + 4 套专项组合）置顶排在最前面（保留其余模版原有顺序）
  const DEZHOU_PRIORITY_IDS = DEZHOU_6S_TEMPLATES.map(t => t.id);
  const isDezhouAtFront = DEZHOU_PRIORITY_IDS.every((id, index) => templates[index]?.id === id);
  if (needDezhouSync || !isDezhouAtFront) {
    const dezhouFirst = DEZHOU_PRIORITY_IDS
      .map(id => templates.find(t => t.id === id))
      .filter((t): t is AnalysisTemplate => !!t);
    const others = templates.filter(t => !dezhouTemplateIds.has(t.id));
    templates = [...dezhouFirst, ...others];
    templatesMigrated = true;
  }

  // 仅在用户未手动调整过顺序时，将默认通用视觉模版紧随 6S 模版之后置顶（保留用户自定义排序）
  const hasCustomOrder = localStorage.getItem("ultron_templates_custom_order") === "true";
  const PRIORITY_TEMPLATE_IDS = [
    ...DEZHOU_PRIORITY_IDS,
    "scene-description",
    "person-attribute-action",
    "object-helmet-detection"
  ];
  const isAlreadyAtFront = PRIORITY_TEMPLATE_IDS.every(
    (id, index) => templates[index]?.id === id
  );
  if (!hasCustomOrder && !isAlreadyAtFront) {
    const prioritized = PRIORITY_TEMPLATE_IDS
      .map(id => templates.find(t => t.id === id))
      .filter((t): t is AnalysisTemplate => !!t);
    const remaining = templates.filter(t => !PRIORITY_TEMPLATE_IDS.includes(t.id));
    templates = [...prioritized, ...remaining];
    templatesMigrated = true;
  }

  // 自动补齐缺失的模板业务分类（向后兼容历史缓存与外部导入模板）
  templates = templates.map((t) => {
    if (!t.category || !t.category.trim()) {
      templatesMigrated = true;
      return { ...t, category: inferTemplateCategory(t) };
    }
    return t;
  });

  // Migrate deprecated or high-demand models to stable alternatives
  let migrated = false;
  agents = agents.map((agent: any) => {
    if (agent.model === "gemini-3.5-flash") {
      agent.model = "gemini-2.5-flash";
      migrated = true;
    } else if (agent.model === "gemini-1.5-pro" || agent.model === "gemini-pro") {
      agent.model = "gemini-3.1-pro-preview";
      migrated = true;
    }
    return agent;
  });

  if (needDezhouSync || migrated || !agentsStr || agents.length !== (agentsStr ? JSON.parse(agentsStr).length : 0)) {
    localStorage.setItem("ultron_agents", JSON.stringify(agents));
  }
  if (needDezhouSync || !skillsStr || skills.length !== (skillsStr ? JSON.parse(skillsStr).length : 0)) {
    localStorage.setItem("ultron_skills", JSON.stringify(skills));
  }
  if (needDezhouSync || !samplesStr || samples.length !== (samplesStr ? JSON.parse(samplesStr).length : 0)) {
    localStorage.setItem("ultron_samples", JSON.stringify(samples));
  }
  if (templatesMigrated || !templatesStr || templates.length !== (templatesStr ? JSON.parse(templatesStr).length : 0)) {
    localStorage.setItem("ultron_templates", JSON.stringify(templates));
  }
  if (needDezhouSync) {
    localStorage.setItem("ultron_dezhou_6s_version", DEZHOU_6S_SYNC_VERSION);
  }

  return { agents, skills, samples, templates };
}

// Save helpers
export function saveAgents(agents: AgentConfig[]) {
  localStorage.setItem("ultron_agents", JSON.stringify(agents));
}

export function saveSkills(skills: SkillConfig[]) {
  localStorage.setItem("ultron_skills", JSON.stringify(skills));
}

export function saveSampleLibraries(samples: SampleLibrary[]) {
  localStorage.setItem("ultron_samples", JSON.stringify(samples));
}

export function saveTemplates(templates: AnalysisTemplate[]) {
  localStorage.setItem("ultron_templates", JSON.stringify(templates));
}

import { AgentConfig, SkillConfig, SampleLibrary, AnalysisTemplate, Scenario } from "../types";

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
  }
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
  }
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
  }
];

// Default Templates (严格包含现场 11 套分析模版)
export const DEFAULT_TEMPLATES: AnalysisTemplate[] = [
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
    type: "image",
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
    type: "image",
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
    type: "image",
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
    type: "image",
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

  // 自动合并缺失的 11 套分析模版及对应智能体、技能与图谱库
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

  let templatesMigrated = false;
  const LEGACY_TEMPLATE_NAME_PATTERN = /^\d+\.\s*(燃气表|电机\d|配电柜)\s*-\s*/;

  DEFAULT_TEMPLATES.forEach(defTmpl => {
    const existing = templates.find(t => t.id === defTmpl.id);
    if (!existing) {
      templates.push(defTmpl);
      templatesMigrated = true;
    } else if (
      existing.name !== defTmpl.name &&
      (LEGACY_TEMPLATE_NAME_PATTERN.test(existing.name) ||
        (defTmpl.id === "factory-ppe" && existing.name === "个人防护装备 (PPE) 穿戴合规检测"))
    ) {
      existing.name = defTmpl.name;
      templatesMigrated = true;
    }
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

  if (migrated || !agentsStr || agents.length !== (agentsStr ? JSON.parse(agentsStr).length : 0)) {
    localStorage.setItem("ultron_agents", JSON.stringify(agents));
  }
  if (!skillsStr || skills.length !== (skillsStr ? JSON.parse(skillsStr).length : 0)) {
    localStorage.setItem("ultron_skills", JSON.stringify(skills));
  }
  if (!samplesStr || samples.length !== (samplesStr ? JSON.parse(samplesStr).length : 0)) {
    localStorage.setItem("ultron_samples", JSON.stringify(samples));
  }
  if (templatesMigrated || !templatesStr || templates.length !== (templatesStr ? JSON.parse(templatesStr).length : 0)) {
    localStorage.setItem("ultron_templates", JSON.stringify(templates));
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

// Map templates back to Scenario type for ScenarioSelector consumption
export function templatesToScenarios(templates: AnalysisTemplate[]): Scenario[] {
  return templates.map(t => ({
    id: t.id,
    name: t.name,
    description: t.description,
    icon: t.icon,
    placeholder: t.placeholder,
    type: t.type === "image" ? "image" : t.type === "audio" ? "audio" : "both",
    defaultPrompt: t.defaultPrompt,
    agentId: t.agentId,
    skillIds: t.skillIds,
    sampleLibraryId: t.sampleLibraryId,
    sampleLoadRule: t.sampleLoadRule,
    connections: t.connections,
    nodes: t.nodes
  }));
}

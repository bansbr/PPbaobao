/** 静态业务常量：里程碑、疫苗计划、过敏原、选项字典 */

/** 宝宝主题色白名单：后端校验与前端 /api/meta 共用同一份，避免随意字符串进入 data-theme */
export const BABY_COLORS = ['pink', 'amber', 'mint', 'purple', 'lemon'];

// 月龄窗口为国内儿保常用参考区间（非诊断标准），用于「按月龄对照」的提示。
export const MILESTONES = [
  { key: 'head_up',    label: '抬头',        icon: '🐣', min: 1,  max: 4,  typical: '2–3 月龄', hint: '俯卧时能稳定抬头 45° 以上' },
  { key: 'roll_over',  label: '翻身',        icon: '🔄', min: 3,  max: 7,  typical: '4–6 月龄', hint: '从仰卧翻到俯卧' },
  { key: 'sit_alone',  label: '独坐',        icon: '🧸', min: 5,  max: 9,  typical: '6–8 月龄', hint: '无支撑独坐数秒以上' },
  { key: 'crawl',      label: '爬',          icon: '🐛', min: 6,  max: 11, typical: '8–9 月龄', hint: '手膝支撑向前爬' },
  { key: 'stand_help', label: '扶站',        icon: '🦶', min: 7,  max: 12, typical: '9–10 月龄', hint: '扶家具站立' },
  { key: 'walk_alone', label: '独走',        icon: '🚶', min: 9,  max: 16, typical: '12–15 月龄', hint: '独立走几步' },
  { key: 'first_tooth',label: '第一颗牙',    icon: '🦷', min: 4,  max: 12, typical: '6–10 月龄', hint: '通常为下中切牙' },
  { key: 'first_sound',label: '第一次发声',  icon: '🔊', min: 2,  max: 6,  typical: '3–4 月龄', hint: '咿呀发声、回应性「啊」' },
  { key: 'wave_bye',   label: '挥手再见',    icon: '👋', min: 8,  max: 13, typical: '9–11 月龄', hint: '模仿挥手' },
  { key: 'point',      label: '指物',        icon: '👉', min: 9,  max: 14, typical: '10–12 月龄', hint: '用手指指向想要的东西' },
  { key: 'call_mama',  label: '有意识叫妈妈', icon: '💬', min: 8,  max: 15, typical: '10–12 月龄', hint: '有明确指向地叫「妈妈/爸爸」' },
  { key: 'first_word', label: '第一个词',    icon: '🗣️', min: 9,  max: 16, typical: '12 月龄前后', hint: '第一个有稳定含义的词' },
  { key: 'short_phrase',label: '说短句',     icon: '📣', min: 18, max: 30, typical: '20–24 月龄', hint: '两三个词组合，如「妈妈抱」' }
];

// 参考《国家免疫规划疫苗儿童免疫程序（2021 版）》整理，自费苗单列。
// 实际接种以当地接种门诊为准，此处仅作为台账提醒。
export const VACCINE_SCHEDULE = [
  { key: 'bcg',    name: '卡介苗',            protect: '结核病', optional: false, doses: [{ label: '第 1 剂', age: 0 }] },
  { key: 'hepb',   name: '乙肝疫苗',          protect: '乙型肝炎', optional: false, doses: [{ label: '第 1 剂', age: 0 }, { label: '第 2 剂', age: 1 }, { label: '第 3 剂', age: 6 }] },
  { key: 'ipv',    name: '脊灰灭活疫苗 IPV',  protect: '脊髓灰质炎', optional: false, doses: [{ label: '第 1 剂', age: 2 }, { label: '第 2 剂', age: 3 }] },
  { key: 'bopv',   name: '脊灰减毒活疫苗 bOPV', protect: '脊髓灰质炎', optional: false, doses: [{ label: '第 3 剂', age: 4 }, { label: '第 4 剂（加强）', age: 48 }] },
  { key: 'dtap',   name: '百白破疫苗 DTaP',   protect: '白喉/破伤风/百日咳', optional: false, doses: [{ label: '第 1 剂', age: 3 }, { label: '第 2 剂', age: 4 }, { label: '第 3 剂', age: 5 }, { label: '第 4 剂（加强）', age: 18 }] },
  { key: 'mmr',    name: '麻腮风疫苗 MMR',    protect: '麻疹/腮腺炎/风疹', optional: false, doses: [{ label: '第 1 剂', age: 8 }, { label: '第 2 剂', age: 18 }] },
  { key: 'je',     name: '乙脑减毒活疫苗',    protect: '流行性乙型脑炎', optional: false, doses: [{ label: '第 1 剂', age: 8 }, { label: '第 2 剂', age: 24 }] },
  { key: 'mena',   name: 'A 群流脑多糖疫苗',  protect: '流行性脑脊髓膜炎', optional: false, doses: [{ label: '第 1 剂', age: 6 }, { label: '第 2 剂', age: 9 }] },
  { key: 'menac',  name: 'A 群 C 群流脑疫苗', protect: '流行性脑脊髓膜炎', optional: false, doses: [{ label: '第 1 剂', age: 36 }, { label: '第 2 剂', age: 72 }] },
  { key: 'hepa',   name: '甲肝减毒活疫苗',    protect: '甲型肝炎', optional: false, doses: [{ label: '第 1 剂', age: 18 }] },
  { key: 'dt',     name: '白破疫苗',          protect: '白喉/破伤风', optional: false, doses: [{ label: '第 1 剂', age: 72 }] },
  { key: 'pcv13',  name: '13 价肺炎球菌疫苗',  protect: '肺炎球菌感染', optional: true, doses: [{ label: '第 1 剂', age: 2 }, { label: '第 2 剂', age: 4 }, { label: '第 3 剂', age: 6 }, { label: '加强', age: 12 }] },
  { key: 'rota',   name: '轮状病毒疫苗',      protect: '轮状病毒腹泻', optional: true, doses: [{ label: '第 1 剂', age: 2 }, { label: '第 2 剂', age: 4 }, { label: '第 3 剂', age: 6 }] },
  { key: 'hib',    name: 'Hib 疫苗',          protect: 'b 型流感嗜血杆菌', optional: true, doses: [{ label: '第 1 剂', age: 2 }, { label: '第 2 剂', age: 4 }, { label: '加强', age: 12 }] },
  { key: 'flu',    name: '流感疫苗',          protect: '季节性流感', optional: true, doses: [{ label: '每年 1 剂', age: 6 }] },
  { key: 'varicella', name: '水痘疫苗',       protect: '水痘', optional: true, doses: [{ label: '第 1 剂', age: 12 }, { label: '第 2 剂', age: 48 }] },
  { key: 'ev71',   name: 'EV71 疫苗',         protect: '手足口病（EV71）', optional: true, doses: [{ label: '第 1 剂', age: 6 }, { label: '第 2 剂', age: 7 }] }
];

export const ALLERGENS = ['鸡蛋', '牛奶', '花生', '坚果', '小麦', '大豆', '鱼', '虾蟹贝类', '芝麻', '芒果', '猕猴桃', '菠萝', '山药', '茄子', '其他'];

export const DICTS = {
  feedTypes: [
    { value: 'breast', label: '母乳亲喂' },
    { value: 'breast_bottle', label: '母乳瓶喂' },
    { value: 'formula', label: '配方奶' },
    { value: 'solid', label: '辅食' },
    { value: 'water', label: '喝水' },
    { value: 'other', label: '其他' }
  ],
  breastSides: [{ value: 'left', label: '左侧' }, { value: 'right', label: '右侧' }, { value: 'both', label: '双侧' }],
  sleepKinds: [{ value: 'night', label: '夜间睡眠' }, { value: 'nap', label: '白天小睡' }, { value: 'night_wake', label: '夜醒' }],
  diaperTypes: [{ value: 'pee', label: '小便' }, { value: 'poo', label: '大便' }, { value: 'both', label: '大小便' }],
  urineAmounts: [{ value: '少', label: '少' }, { value: '中', label: '中' }, { value: '多', label: '多' }],
  stoolColors: [{ value: '金黄', label: '金黄' }, { value: '黄褐', label: '黄褐' }, { value: '绿色', label: '绿色' }, { value: '灰白', label: '灰白' }, { value: '带血丝', label: '带血丝' }, { value: '其他', label: '其他' }],
  stoolTextures: [{ value: '糊状', label: '糊状' }, { value: '软条', label: '软条' }, { value: '稀水', label: '稀水' }, { value: '干硬', label: '干硬' }, { value: '有奶瓣', label: '有奶瓣' }],
  reactions: [{ value: 'none', label: '无反应' }, { value: 'mild', label: '轻微' }, { value: 'moderate', label: '明显' }, { value: 'severe', label: '严重（建议就医）' }],
  jaundiceSites: [{ value: '面部', label: '面部' }, { value: '躯干', label: '躯干' }, { value: '四肢', label: '四肢' }, { value: '手足心', label: '手足心' }],
  jaundiceLevels: [{ value: '轻度', label: '轻度' }, { value: '中度', label: '中度' }, { value: '重度', label: '重度' }],
  qualities: [{ value: 1, label: '很差' }, { value: 2, label: '较差' }, { value: 3, label: '一般' }, { value: 4, label: '较好' }, { value: 5, label: '很好' }],
  severities: [{ value: '轻微', label: '轻微' }, { value: '中度', label: '中度' }, { value: '严重', label: '严重' }],
  allergyStatus: [{ value: 'active', label: '仍过敏' }, { value: 'resolved', label: '已耐受' }, { value: 'unknown', label: '待观察' }],
  babyColors: BABY_COLORS,
  babyThemes: [
    { value: 'pink',   label: '蜜桃粉', sw1: '#f9a8d4', sw2: '#f472b6' },
    { value: 'amber',  label: '暖杏黄', sw1: '#fde68a', sw2: '#fcd34d' },
    { value: 'mint',   label: '薄荷绿', sw1: '#bbf7d0', sw2: '#86efac' },
    { value: 'purple', label: '薰衣紫', sw1: '#ddd6fe', sw2: '#c4b5fd' },
    { value: 'lemon',  label: '柠檬黄', sw1: '#fef08a', sw2: '#fde047' }
  ],
  genders: [{ value: 'male', label: '男宝' }, { value: 'female', label: '女宝' }],
  // owner 是「单个宝宝档案」的管理员，与 is_admin 的「系统管理员」是两个层级
  roles: [{ value: 'owner', label: '档案管理员' }, { value: 'editor', label: '可记录' }, { value: 'viewer', label: '只读' }],
  relations: ['妈妈', '爸爸', '爷爷', '奶奶', '外公', '外婆', '月嫂', '其他']
};

export const INDICATORS = {
  weight: { key: 'weight', label: '体重', unit: 'kg', color: '#f472b6', field: 'weight_kg' },
  height: { key: 'height', label: '身长 / 身高', unit: 'cm', color: '#a78bfa', field: 'height_cm' },
  head:   { key: 'head',   label: '头围',     unit: 'cm', color: '#4ade80', field: 'head_cm' }
};

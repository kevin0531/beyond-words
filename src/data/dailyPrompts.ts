export interface DailyPrompt {
  id: string;
  category: string;
  prompt: string;
  hint: string;
  audioRelated?: boolean;
}

export const DAILY_PROMPTS: DailyPrompt[] = [
  {
    id: 'daily-01',
    category: '日常光影',
    prompt: '拍下今天路上或窗邊最吸引你目光的一道光影，說說那一刻你的心情。',
    hint: '可以是夕陽、路燈、咖啡杯倒影，或任何讓你多看兩眼的畫面。',
  },
  {
    id: 'daily-02',
    category: '味覺療癒',
    prompt: '今天吃進嘴裡最療癒的一口食物或飲料是什麼？拍照或寫下它的故事。',
    hint: '哪怕只是超商熱拿鐵或一口剛出爐的麵包也可以。',
  },
  {
    id: 'daily-03',
    category: '隨身小物',
    prompt: '拍一張你此刻書桌、包包或手邊最有安全感的小物件，介紹它陪你多久了。',
    hint: '鑰匙圈、護唇膏、筆電貼紙或筆記本都很棒。',
  },
  {
    id: 'daily-04',
    category: '今日天空',
    prompt: '今天抬頭看到的雲或天空長什麼樣子？如果替這個畫面下一個標題會叫什麼？',
    hint: '拍張天空照，或用一句話記錄你看到的顏色。',
  },
  {
    id: 'daily-05',
    category: '微小成就',
    prompt: '今天完成了一件雖然不大、但讓你想幫自己鼓掌的小事是什麼？',
    hint: '準時起床、把桌面收乾淨、或是勇敢拒絕了一件事。',
  },
  {
    id: 'daily-06',
    category: '城市觀察',
    prompt: '今天經過的街角、看板、植物或小店，有沒有哪個畫面讓你忍不住微笑？',
    hint: '分享那個差點被路人忽略的可愛細節。',
  },
  {
    id: 'daily-07',
    category: '今日電量',
    prompt: '用一張照片或一句話表達你今天的心理電量！今天什麼事最充到電？',
    hint: '也可以記錄一下此刻你最想做什麼來幫自己回血。',
  },
  {
    id: 'daily-08',
    category: '色彩收集',
    prompt: '如果幫今天挑一個代表色，你會選什麼顏色？拍一個身邊同色系的東西吧！',
    hint: '看看今天大家收集到的生活調色盤。',
  },
  {
    id: 'daily-09',
    category: '閱讀與文字',
    prompt: '最近看到的一句話、書頁段落或劇裡台詞，讓你停下來多看了幾秒的是什麼？',
    hint: '可以直接拍下那一頁，或寫出觸動你的原因。',
  },
  {
    id: 'daily-10',
    category: '安靜角落',
    prompt: '拍下今天讓你覺得最放鬆、最能做自己的一個角落。',
    hint: '沙發一角、公園長椅、捷運靠窗位或剛鋪好的床。',
  },
  {
    id: 'daily-11',
    category: '今日步調',
    prompt: '今天過得像快轉、正常速，還是慢動作？哪一個瞬間最值得被記住？',
    hint: '用一段短短的心情筆記留住今天的節奏。',
  },
  {
    id: 'daily-12',
    category: '暖心瞬間',
    prompt: '今天有沒有收到一個善意的眼神、一則關心訊息，或一個讓你心暖的小舉動？',
    hint: '就算是很小的禮貌與體貼，也值得寫下來。',
  },
  {
    id: 'daily-13',
    category: '生活植物',
    prompt: '拍下今天遇見的一株植物、一朵花或一片落葉，給它取個今天限定的名字。',
    hint: '行道樹、盆栽或陽台小花都可以。',
  },
  {
    id: 'daily-14',
    category: '穿搭與物件',
    prompt: '今天身上或隨身帶的哪樣單品，讓你覺得很有自己風格或很舒服？',
    hint: '拍張局部特寫分享它的故事吧。',
  },
  {
    id: 'daily-15',
    category: '此刻視野',
    prompt: '不用刻意擺拍：此刻你正前方看到的畫面長什麼樣子？跟大家說聲嗨！',
    hint: '最真實的日常快照，往往最能拉近彼此距離。',
  },
  {
    id: 'daily-16',
    category: '今日背景音',
    prompt: '今天單曲循環最多次的一首歌，或陪伴你工作讀書的背景聲音是什麼？',
    hint: '分享歌名或當下的氛圍感。',
    audioRelated: true,
  },
  {
    id: 'daily-17',
    category: '下班／放學後',
    prompt: '忙碌告一段落後，你今晚最想送給自己的放鬆儀式是什麼？',
    hint: '熱水澡、追一集劇、散步 15 分鐘或直接躺平。',
  },
  {
    id: 'daily-18',
    category: '小動物雷達',
    prompt: '今天有遇見任何可愛的動物（毛孩、浪貓、鳥或插畫角色）嗎？快曬出來！',
    hint: '如果沒遇見，也可以分享你手機裡珍藏的療癒萌照。',
  },
  {
    id: 'daily-19',
    category: '感謝清單',
    prompt: '睡前如果只能記錄一件今天「還好有發生」的事，你會寫下什麼？',
    hint: '練習幫平凡的一天找出一點亮光。',
  },
  {
    id: 'daily-20',
    category: '好奇心雷達',
    prompt: '今天有沒有學到一個新冷知識、新做法，或突然對某件事產生了好奇？',
    hint: '分享出來讓朋友也一起長知識！',
  },
  {
    id: 'daily-21',
    category: '手寫溫度',
    prompt: '隨手在紙上寫下一個字或畫個小塗鴉代表今天的心情，拍下來跟大家分享！',
    hint: '畫得歪歪扭扭反而最有個人特色。',
  },
  {
    id: 'daily-22',
    category: '空間細節',
    prompt: '拍一張你房間或工作桌今天最整齊（或最混亂）的小角落，誠實自首！',
    hint: '大家一起交換真實的生活感。',
  },
  {
    id: 'daily-23',
    category: '給明天一句話',
    prompt: '如果可以傳一封短訊給明天早上起床的自己，你想提醒或鼓勵自己什麼？',
    hint: '不用太嚴肅，溫柔一點就好。',
  },
  {
    id: 'daily-24',
    category: '環境聲景',
    prompt: '今天周遭哪一種環境聲音（雨聲、咖啡機聲、風聲）讓你特別有感觸？',
    hint: '形容一下那個聲音給你的感覺。',
    audioRelated: true,
  },
  {
    id: 'daily-25',
    category: '記憶觸發',
    prompt: '今天有沒有哪個畫面、氣味或物品，突然讓你想到很久以前的一段回憶？',
    hint: '跟大家聊聊那個時光隧道帶你去了哪裡。',
  },
  {
    id: 'daily-26',
    category: '能量補給',
    prompt: '拍下今天陪你撐過下午的飲料、點心或提神法寶！',
    hint: '順便幫它打個今天專屬的評分（1～5 顆星）。',
  },
  {
    id: 'daily-27',
    category: '小小叛逆',
    prompt: '今天有沒有做了一件平常不太會做、稍微跳脫慣性的小嘗試？',
    hint: '走一條沒走過的巷子、點一道沒點過的菜都可以。',
  },
  {
    id: 'daily-28',
    category: '夜色時分',
    prompt: '拍下今晚夜色裡的一盞燈（路燈、檯燈、店家霓虹或月光），寫下此刻念頭。',
    hint: '夜晚的燈光總是很適合安靜對話。',
  },
  {
    id: 'daily-29',
    category: '想念的人事物',
    prompt: '今天在忙碌的縫隙裡，你曾一閃而過想念哪個地方、食物或人？',
    hint: '不一定要有理由，單純記下那份想念。',
  },
  {
    id: 'daily-30',
    category: '生活美感',
    prompt: '幫今天挑一張「最像明信片」的視角拍下來，或分享相簿裡最近最滿意的一張！',
    hint: '一起看看每個人眼中的世界構圖。',
  },
];

export function formatDateKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getFilteredDailyPrompts(avoidAudio: boolean): DailyPrompt[] {
  return avoidAudio
    ? DAILY_PROMPTS.filter((p) => !p.audioRelated)
    : DAILY_PROMPTS;
}

export function pickDailyPromptForDate(
  dateKey: string,
  avoidAudio: boolean
): DailyPrompt {
  const pool = getFilteredDailyPrompts(avoidAudio);
  let hash = 0;
  for (let i = 0; i < dateKey.length; i++) {
    hash = (hash * 31 + dateKey.charCodeAt(i)) >>> 0;
  }
  return pool[hash % pool.length] ?? DAILY_PROMPTS[0];
}

export function pickRandomDailyPrompt(
  avoidAudio: boolean,
  excludeId?: string
): DailyPrompt {
  const pool = getFilteredDailyPrompts(avoidAudio).filter(
    (p) => p.id !== excludeId
  );
  const safePool = pool.length > 0 ? pool : getFilteredDailyPrompts(avoidAudio);
  return safePool[Math.floor(Math.random() * safePool.length)] ?? DAILY_PROMPTS[0];
}

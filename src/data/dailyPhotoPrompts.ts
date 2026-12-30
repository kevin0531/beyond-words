export interface DailyPhotoPrompt {
  id: string;
  category: string;
  prompt: string;
  hint: string;
}

/**
 * 30 low-friction, arm's-reach daily photo prompts.
 * Every prompt is purely visual/tactile (naturally Deaf-friendly) and requires
 * zero special setup or going outdoors.
 */
export const DAILY_PHOTO_PROMPTS: DailyPhotoPrompt[] = [
  {
    id: 'photo-01',
    category: '手邊飲品',
    prompt: '拍下現在離你最近的一個杯子或水壺，順便說說裡面裝了什麼！',
    hint: '白開水、咖啡、茶或空杯子都可以。',
  },
  {
    id: 'photo-02',
    category: '真實桌面',
    prompt: '不用刻意整理：直接拍一張離你伸手可及的桌面或床頭一小角。',
    hint: '最自然的生活痕跡最有趣，留一句話介紹其中一樣東西。',
  },
  {
    id: 'photo-03',
    category: '今日足跡',
    prompt: '拍一張你現在穿著的鞋子、拖鞋或襪子，說說今天走了多遠（或宅在家）。',
    hint: '低頭拍一下就能完成！',
  },
  {
    id: 'photo-04',
    category: '隨身小物',
    prompt: '拍下伸手就拿得到的一樣小物件（筆、鑰匙、護唇膏、眼鏡或手機殼）。',
    hint: '這件小物平常都乖乖待在這個位置嗎？',
  },
  {
    id: 'photo-05',
    category: '此刻光線',
    prompt: '拍下你身邊現在看得到的一道光（檯燈、窗光、螢幕微光或天花板燈）。',
    hint: '光線偏暖還是偏冷？此刻心情像什麼溫度？',
  },
  {
    id: 'photo-06',
    category: '心情手勢',
    prompt: '對著鏡頭隨手比一個代表你今天狀態的手勢（讚、YA、攤手、握拳）拍張手部照！',
    hint: '不用露臉，用一隻手跟大家打聲招呼。',
  },
  {
    id: 'photo-07',
    category: '圓形尋寶',
    prompt: '轉頭找身邊任何一個「圓形」的東西拍下來（杯口、瓶蓋、時鐘、硬幣都算）。',
    hint: '你花了幾秒鐘就找到它？',
  },
  {
    id: 'photo-08',
    category: '一口補給',
    prompt: '拍下今天吃過、喝過，或手邊正放著的一樣點心、水果或零食包裝。',
    hint: '給它打個今天限定的 1～5 顆星評分吧！',
  },
  {
    id: 'photo-09',
    category: '身邊文字',
    prompt: '拍下身旁任何印有「字或小圖案」的東西（書封、貼紙、衣服、包裝袋）。',
    hint: '看看今天大家身邊出現了什麼有趣的字。',
  },
  {
    id: 'photo-10',
    category: '軟綿綿物件',
    prompt: '找手邊一樣摸起來「軟軟的」東西拍下來（抱枕、外套、衛生紙、毛毯皆可）。',
    hint: '今天有沒有很想直接靠在它上面放空？',
  },
  {
    id: 'photo-11',
    category: '此刻視角',
    prompt: '從你現在坐著或站著的位置往前拍一張，分享你眼前的世界！',
    hint: '一句話說明你現在正在做什麼。',
  },
  {
    id: 'photo-12',
    category: '數字雷達',
    prompt: '拍下身邊任何一個看得到「數字」的地方（鍵盤、時鐘、瓶身、月曆、門牌）。',
    hint: '這個數字剛好跟你今天有什麼關聯嗎？',
  },
  {
    id: 'photo-13',
    category: '小小影子',
    prompt: '找身邊一個影子拍下來（杯子的影子、手的影子或家具影子都算）。',
    hint: '隨手一拍就很有故事感！',
  },
  {
    id: 'photo-14',
    category: '一抹綠色',
    prompt: '在周圍找一樣帶有「綠色」的東西拍下來（盆栽、包裝、筆、衣服、圖案）。',
    hint: '如果身邊真的沒有綠色，拍最接近的顏色也行。',
  },
  {
    id: 'photo-15',
    category: '透明與反光',
    prompt: '拍下身邊一個「透明或會反光」的小東西（水杯、鏡子、眼鏡、手錶或湯匙）。',
    hint: '裡面剛好映出了什麼畫面？',
  },
  {
    id: 'photo-16',
    category: '今日夥伴',
    prompt: '拍下今天陪你最久的一樣工具（滑鼠、筆電、記事本、充電線或遙控器）。',
    hint: '替這位辛苦的夥伴留一句感謝吧！',
  },
  {
    id: 'photo-17',
    category: '材質近拍',
    prompt: '近拍一張身邊某個表面紋理（木頭桌、衣袖布料、紙張、牆面或床單）。',
    hint: '大家一起猜猜看這張特寫是什麼東西！',
  },
  {
    id: 'photo-18',
    category: '窗外一角',
    prompt: '轉向最近的窗戶、陽台或門口拍一張，看看你那邊此刻的天色。',
    hint: '今天你那邊的天氣舒服嗎？',
  },
  {
    id: 'photo-19',
    category: '老朋友物件',
    prompt: '拍下身邊一樣用了很久、有點使用痕跡但你依然很順手的日用品。',
    hint: '大約陪了你幾年呢？',
  },
  {
    id: 'photo-20',
    category: '今日代表色',
    prompt: '挑一個最像你今天心情的顏色，拍身邊同色系的一樣東西！',
    hint: '寫下為什麼今天是這個顏色。',
  },
  {
    id: 'photo-21',
    category: '方形物件',
    prompt: '拍下身邊隨手可見的一個「方形」小物（衛生紙盒、手機、便利貼、書本）。',
    hint: '簡單介紹一下它的日常任務。',
  },
  {
    id: 'photo-22',
    category: '包包一角',
    prompt: '拍一張你今天帶出門（或掛在旁邊）的包包、提袋或外套口袋一角。',
    hint: '今天包包是輕飄飄還是重甸甸的？',
  },
  {
    id: 'photo-23',
    category: '手寫一筆',
    prompt: '在手邊紙張、收據背面或便條紙上隨手畫個表情符號或寫一個字拍下來！',
    hint: '畫越隨性越可愛。',
  },
  {
    id: 'photo-24',
    category: '靠山角落',
    prompt: '拍下你現在坐的椅子、沙發或背後靠著的角落。',
    hint: '這個位子的舒適度滿分 10 分你給幾分？',
  },
  {
    id: 'photo-25',
    category: '身邊線條',
    prompt: '拍下身邊任何整齊或凌亂的線條（充電線、百葉窗、書架、地板縫）。',
    hint: '今天你的思緒是整齊還是稍微打結呢？',
  },
  {
    id: 'photo-26',
    category: '開關與門把',
    prompt: '拍下身邊隨手可碰到的開關、按鈕、鍵盤某一鍵或門把。',
    hint: '如果按下去能切換心情，你想切到哪個模式？',
  },
  {
    id: 'photo-27',
    category: '最近愛用',
    prompt: '拍下身邊一樣「最近特別常拿來用」的小東西。',
    hint: '推薦給大家它的好用之處！',
  },
  {
    id: 'photo-28',
    category: '腳邊風景',
    prompt: '把鏡頭往下拍一張腳邊或地板看到的畫面。',
    hint: '換個低角度看看自己今天的空間。',
  },
  {
    id: 'photo-29',
    category: '小小亮點',
    prompt: '在目前待的空間裡，挑一個你覺得最順眼或最可愛的小角落拍下來！',
    hint: '說說為什麼你喜歡這個角落。',
  },
  {
    id: 'photo-30',
    category: '睡前／收工物',
    prompt: '拍下今天結束前，你一定會用到或摸到的最後一樣東西。',
    hint: '對今天的自己說聲辛苦了！',
  },
];

export function pickDailyPhotoPromptForDate(dateKey: string): DailyPhotoPrompt {
  let hash = 7;
  for (let i = 0; i < dateKey.length; i++) {
    hash = (hash * 37 + dateKey.charCodeAt(i)) >>> 0;
  }
  return (
    DAILY_PHOTO_PROMPTS[hash % DAILY_PHOTO_PROMPTS.length] ??
    DAILY_PHOTO_PROMPTS[0]
  );
}

export function pickRandomDailyPhotoPrompt(
  excludeId?: string
): DailyPhotoPrompt {
  const pool = DAILY_PHOTO_PROMPTS.filter((p) => p.id !== excludeId);
  const safePool = pool.length > 0 ? pool : DAILY_PHOTO_PROMPTS;
  return (
    safePool[Math.floor(Math.random() * safePool.length)] ??
    DAILY_PHOTO_PROMPTS[0]
  );
}

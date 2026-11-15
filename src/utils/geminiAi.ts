import { AISettings, ImageSlot } from '../types/editor';

export function imageToResizedBase64(img: HTMLImageElement, maxDim = 1024): string {
  const offscreen = document.createElement('canvas');
  let w = img.width;
  let h = img.height;

  if (w > maxDim || h > maxDim) {
    if (w > h) {
      h = Math.round((h * maxDim) / w);
      w = maxDim;
    } else {
      w = Math.round((w * maxDim) / h);
      h = maxDim;
    }
  }

  offscreen.width = w;
  offscreen.height = h;
  const octx = offscreen.getContext('2d')!;
  octx.drawImage(img, 0, 0, w, h);

  const dataUrl = offscreen.toDataURL('image/jpeg', 0.85);
  return dataUrl.split(',')[1];
}

function isDeprecatedModel(name: string): boolean {
  if (name.includes('gemini-1.5') || name.includes('gemini-2.0')) return true;
  if (name.includes('gemini-2.5-flash') && !name.includes('lite')) return true;
  return false;
}

function scoreFlashModel(name: string): number {
  let score = 0;
  if (name.includes('gemini-3')) score += 500;
  else if (name.includes('gemini-2.5-flash-lite')) score += 300;
  else score += 100;

  if (!name.includes('lite') && !name.includes('8b')) score += 50;
  if (!name.includes('exp')) score += 10;
  return score;
}

export async function getCandidateFlashModels(apiKey: string): Promise<string[]> {
  const preferredDefaults = [
    'gemini-3-flash-preview',
    'gemini-3.1-flash-lite-preview',
    'gemini-2.5-flash-lite',
  ];

  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}`
    );
    if (res.ok) {
      const data = await res.json();
      const discovered: string[] = (data.models || [])
        .filter(
          (m: any) =>
            Array.isArray(m.supportedGenerationMethods) &&
            m.supportedGenerationMethods.includes('generateContent') &&
            m.name &&
            m.name.includes('gemini') &&
            m.name.includes('flash') &&
            !m.name.includes('embedding') &&
            !m.name.includes('tts') &&
            !m.name.includes('image') &&
            !m.name.includes('audio') &&
            !m.name.includes('thinking') &&
            !m.name.includes('live')
        )
        .map((m: any) => String(m.name).replace('models/', ''))
        .filter((name: string) => !isDeprecatedModel(name));

      if (discovered.length > 0) {
        discovered.sort((a, b) => scoreFlashModel(b) - scoreFlashModel(a));
        return Array.from(new Set([...discovered, ...preferredDefaults]));
      }
    }
  } catch (e) {
    console.warn('Model listesi alınamadı, yedek listeye geçiliyor:', e);
  }

  return preferredDefaults;
}

export interface GeneratedSceneResult {
  slotIndex: number;
  lines: string[];
}

export async function generateRPScenesWithGemini(
  aiSettings: AISettings,
  activeSlots: { slot: ImageSlot; idx: number }[],
  onStatusUpdate?: (msg: string) => void
): Promise<GeneratedSceneResult[]> {
  const apiKey = aiSettings.apiKey.trim();
  const rawNames = (aiSettings.charNames || '')
    .split(',')
    .map((n) => n.trim())
    .filter((n) => n.length > 0);

  const charList = rawNames.length > 0 ? rawNames : ['Karakter'];
  const isMultiChar = charList.length > 1;
  const primaryChar = charList[0].replace(/\s*\([^)]*\)/g, '').trim() || 'Karakter';
  const sceneContext = aiSettings.sceneContext.trim();

  const characterPromptBlock = isMultiChar
    ? `Sahnede yer alan karakterler (${charList.length} kişi):\n` +
      charList.map((c, i) => `  ${i + 1}. ${c}`).join('\n') +
      `\nNot: İsim yanında parantez içinde görünüm ipucu varsa o kişiyi fotoğrafta eşleştirmek için kullan ama RP satırlarında parantezli ipucunu YAZMA, sadece karakter adını kullan.`
    : `Karakter Adı: "${primaryChar}"`;

  const interactionRule = isMultiChar
    ? `- Sahnede ${charList.length} karakter olduğu için her karede 5 ila 7 satır yaz. Karakterler kendi aralarında karşılıklı diyalog kursun, birbirlerinin sözlerine ve hareketlerine tepki versin. Ekranda görünen veya sahnede aktif olan tüm karakterlere dengeli rol dağıt.`
    : `- Her kare için tam olarak 4 veya 5 satır Türkçe roleplay chatlog metni yaz.`;

  const promptText = `Sen deneyimli bir Türkçe GTA:World / SAMP roleplay oyuncususun. Sana sırayla ${activeSlots.length} adet oyun içi ekran görüntüsü veriyorum.
${characterPromptBlock}
${sceneContext ? `Sahne Bağlamı / İpucu: "${sceneContext}"` : ''}

Görevin:
1. Her fotoğraf karesindeki görsel detayları (karakterlerin duruşu, kıyafetleri, yüz ifadeleri, elindeki eşyalar, bulundukları mekan, hava/ışık, etraftaki nesneler) dikkatlice incele.
2. Kareler arasında 1. kareden son kareye doğru mantıklı bir hikaye, diyalog akışı ve eylem devamlılığı kur.
${interactionRule}
3. Format kurallarına birebir uy:
   - Karakter eylemleri (/me) mutlaka "* Karakter Adı ..." şeklinde yıldız ve boşlukla başlasın.
   - Çevre / atmosfer / durum betimlemeleri (/do) mutlaka "* Ortam betimlemesi... (( ${primaryChar} ))" formatında olsun.
   - Karakter konuşmaları (IC) mutlaka "Karakter Adı (ses tonu): ..." veya "Karakter Adı: ..." formatında olsun (tırnak işareti kullanma, doğrudan cümleyi yaz).
   - Renk kodu ({FFFFFF} vb.) yazma, sistem renkleri otomatik uygular.
   - Her satır tek bir cümle veya iki kısa cümlelik akıcı, doğal bir RP satırı olsun.

Yanıtı SADECE aşağıdaki JSON şemasında ver:
{
  "scenes": [
    {
      "slotIndex": 0,
      "lines": [
        "* ${primaryChar} ...",
        "* ... (( ${primaryChar} ))",
        "${primaryChar} (sessizce): ..."
      ]
    }
  ]
}`;

  const parts: any[] = [{ text: promptText }];
  activeSlots.forEach((item, i) => {
    if (item.slot.img) {
      parts.push({ text: `Fotoğraf #${i + 1} (slotIndex: ${item.idx}):` });
      parts.push({
        inline_data: {
          mime_type: 'image/jpeg',
          data: imageToResizedBase64(item.slot.img),
        },
      });
    }
  });

  const candidateModels = await getCandidateFlashModels(apiKey);
  let result: any = null;
  let lastError: Error | null = null;

  for (const modelName of candidateModels) {
    if (onStatusUpdate) {
      onStatusUpdate(`AI yazıyor (${modelName})...`);
    }
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts }],
          generationConfig: {
            temperature: 0.75,
            responseMimeType: 'application/json',
          },
        }),
      }
    );

    if (response.ok) {
      result = await response.json();
      break;
    } else {
      const errData = await response.json().catch(() => ({}));
      lastError = new Error(
        `[${modelName}] ${errData?.error?.message || `API Hatası: ${response.status}`}`
      );
      if (response.status === 401 || response.status === 403) {
        throw lastError;
      }
    }
  }

  if (!result) {
    throw lastError || new Error('Uygun Gemini modeli bulunamadı.');
  }

  const rawJsonText = result?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!rawJsonText) {
    throw new Error('AI boş yanıt döndürdü.');
  }

  const cleanedJsonText = rawJsonText
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  const parsed = JSON.parse(cleanedJsonText);
  return (parsed.scenes || []) as GeneratedSceneResult[];
}

/**
 * Generates contextual offline RP templates using the user's character names & scene note
 * when they want a quick draft without waiting for an API key.
 */
export function buildQuickSmartRPDraft(
  charNamesRaw: string,
  sceneContext: string,
  slotCount: number
): GeneratedSceneResult[] {
  const rawNames = (charNamesRaw || '')
    .split(',')
    .map((n) => n.replace(/\s*\([^)]*\)/g, '').trim())
    .filter((n) => n.length > 0);

  const char1 = rawNames[0] || 'Arina Belov';
  const char2 = rawNames[1] || 'Lyovushka Sergeyev';
  const hasSecond = rawNames.length > 1;
  const topic = sceneContext.trim() || 'gece buluşması ve teslimat planı';

  const templates: string[][] = [
    [
      `* ${char1} sağ elini paltosunun cebine sokarak çevreyi kısaca süzer, bakışlarını karanlık sokağın ucuna sabitler.`,
      `* Sokak lambasının cılız ışığı ıslak zemine vurmakta, etrafta hafif bir rüzgar uğultusu duyulmaktadır. (( ${char1} ))`,
      `${char1} (kısık sesle): Saatlerdir bu anı bekliyorduk, ${topic} konusunda en ufak bir pürüz istemiyorum.`,
      hasSecond
        ? `* ${char2} başını hafifçe sallayarak ${char1}'a doğru bir adım yaklaşır ve ceketinin yakasını düzeltir.`
        : `* ${char1} telefonunun ekranını kontrol ettikten sonra derin bir nefes verir.`,
      hasSecond
        ? `${char2} (sessizce): Merak etme, arka çıkışı ve araçları çoktan kontrol ettim; kimse peşimizde değil.`
        : `${char1}: Her şey hazır görünüyorsa artık içeri geçme vakti geldi.`,
    ],
    [
      `* ${char1} masanın üzerindeki siyah çantayı kendine doğru çeker ve fermuarını yavaşça aralar.`,
      `* Çantanın içerisindeki mühürlü zarflar ve şifreli bellek net bir şekilde seçilmektedir. (( ${char1} ))`,
      hasSecond
        ? `${char2}: Rakamlar konuştuğumuz gibi mi? Eksik bir şey varsa buradan çıkmadan netleştirelim.`
        : `${char1} (düşünceli): Belgelerin tamamı burada, geriye sadece son imzayı atmak kaldı.`,
      `* ${char1} parmak uçlarıyla zarflardan birini çıkarıp masanın karşı tarafına doğru kaydırır, "İstediğin her detay bunun içinde." der.`,
      hasSecond
        ? `* ${char2} zarfı alıp ağırlığını tarttıktan sonra iç cebine yerleştirir ve memnun bir ifadeyle gülümser.`
        : `* Odanın içerisindeki gergin sessizlik yerini sakin bir bekleyişe bırakır. (( ${char1} ))`,
    ],
    [
      `* ${char1} masadan doğrulup eldivenlerini sıkılaştırır, kapıya doğru yönelmeden önce son kez arkasına bakar.`,
      hasSecond
        ? `${char2} (ciddi): Bu geceden sonra bir süre telsizleri kapalı tutalım, ortalık durulana kadar görünmemek en iyisi.`
        : `${char1} (sessizce): Bu geceden sonra bir süre ortalıkta görünmemek en doğrusu olacak.`,
      `* ${char1} kapı kolunu kavrayıp dışarıdaki koridoru kontrol ettikten sonra sessiz adımlarla binadan ayrılır.`,
      `* Koridordaki sensörlü ışık birkaç saniye yanıp söndükten sonra tekrar karanlığa gömülür. (( ${char1} ))`,
    ],
  ];

  return Array.from({ length: Math.max(1, slotCount) }, (_, idx) => ({
    slotIndex: idx,
    lines: templates[idx % templates.length],
  }));
}

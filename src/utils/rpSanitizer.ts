/**
 * RP satırı doğrulayıcı / düzeltici.
 *
 * Yapay zekanın ürettiği satırlarda iki sorun vardı:
 *  1) Uydurma ses tonları:   "Arina Belov (içinden konuşarak): ..."
 *  2) Emote'ta isim kaybı:   "* sağ elini cebine sokar"  (olması gereken: "* Arina Belov sağ elini ...")
 *
 * Bu modül:
 *  - Sadece ALLOWED_TONES içindeki tonlara izin verir (eş anlamlıları çevirir, bilinmeyeni siler).
 *  - /me emote satırlarının başında karakter adının bulunmasını garanti eder.
 *  - /do satırlarının sonunda (( Karakter )) etiketini garanti eder.
 *
 * Tamamen saf TypeScript'tir: DOM veya başka bir bağımlılık yoktur.
 */

/**
 * Rol içinde kullanılmasına izin verilen TEK ses tonları.
 * Bunların dışındaki her şey ("içinden konuşarak", "düşünerek", "fısıldayarak" vb.) otomatik silinir.
 */
export const ALLOWED_TONES = ['sessizce', 'bağırarak'] as const;

export type AllowedTone = (typeof ALLOWED_TONES)[number];

/** AI'nın sık yazdığı eş anlamlılar -> izin verilen ton (yalnızca sessizce / bağırarak'a çevrilebilenler) */
const TONE_SYNONYMS: Record<string, AllowedTone> = {
  'sessiz sesle': 'sessizce',
  'sessizce konuşarak': 'sessizce',
  usulca: 'sessizce',
  'usulca konuşarak': 'sessizce',
  'alçak sesle': 'sessizce',
  'düşük sesle': 'sessizce',
  'kısık sesle': 'sessizce',
  fısıldayarak: 'sessizce',
  fısıltıyla: 'sessizce',
  bağırıp: 'bağırarak',
  'bağırarak konuşarak': 'bağırarak',
  haykırarak: 'bağırarak',
  'avazı çıktığı kadar': 'bağırarak',
  'yüksek sesle': 'bağırarak',
  'yüksek sesle bağırarak': 'bağırarak',
  'sesini yükselterek': 'bağırarak',
  'sessiz bir sesle': 'sessizce',
  'hafif bir sesle': 'sessizce',
  'hafif sesle': 'sessizce',
  'kısık bir sesle': 'sessizce',
  'alçak bir sesle': 'sessizce',
  'sesini alçaltarak': 'sessizce',
  'yüksek bir sesle': 'bağırarak',
  'bağırır gibi': 'bağırarak',
};

/** İç ses / düşünce ifadeleri: bunlar ASLA ton olarak kabul edilmez, tamamen silinir. */
const THOUGHT_WORDS = /(içinden|iç ses|için(?:de)?n? konuş|düşün|aklından|kendi kendine|mırıldan|dalgın|düşünceli)/i;

const TR = 'tr-TR';
const LETTER = "A-Za-zÇĞİIÖŞÜçğıöşüâîûÂÎÛ";

function lower(s: string): string {
  return s.toLocaleLowerCase(TR);
}

function norm(s: string): string {
  return lower(s).replace(/\s+/g, ' ').trim();
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Ton adını normalleştirir. İzin verilmeyen ton için null döner. */
export function normalizeTone(raw: string | null | undefined): AllowedTone | null {
  if (!raw) return null;
  const t = norm(raw).replace(/^[\s(]+|[\s):.,;!?]+$/g, '');
  if (!t) return null;
  const direct = (ALLOWED_TONES as readonly string[]).indexOf(t);
  if (direct >= 0) return ALLOWED_TONES[direct];
  return TONE_SYNONYMS[t] ?? null;
}

/** "Arina Belov (kısa saçlı), Lyovushka Sergeyev" -> ["Arina Belov", "Lyovushka Sergeyev"] */
export function parseCharacterNames(raw: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  (raw || '')
    .split(',')
    .map((n) => n.replace(/\s*\([^)]*\)/g, '').replace(/\s+/g, ' ').trim())
    .filter((n) => n.length > 0)
    .forEach((n) => {
      const k = norm(n);
      if (!seen.has(k)) {
        seen.add(k);
        out.push(n);
      }
    });
  return out;
}

/** AI'nın yazdığı konuşmacı adını bilinen karakterlerden biriyle eşleştirir. */
export function matchCharacter(speaker: string | null | undefined, chars: string[]): string | null {
  if (!speaker) return null;
  const s = norm(speaker.replace(/\s*\([^)]*\)/g, ''));
  if (!s) return null;

  for (const c of chars) if (norm(c) === s) return c;

  const sTokens = s.split(' ');
  for (const c of chars) {
    const cTokens = norm(c).split(' ');
    if (sTokens.every((t) => cTokens.indexOf(t) >= 0)) return c;
  }
  return null;
}

/** Satır başında bilinen bir karakterin tam adı varsa o adı ve kalan metni döner. */
function leadingFullName(text: string, chars: string[]): { name: string; rest: string } | null {
  const sorted = [...chars].sort((a, b) => b.length - a.length);
  for (const c of sorted) {
    const re = new RegExp('^' + escapeRegExp(c).replace(/\\? /g, '\\s+') + "(?![" + LETTER + "])", 'i');
    const m = text.match(re);
    if (m) return { name: c, rest: text.slice(m[0].length) };
  }
  return null;
}

/** Satır başında karakterin sadece ad/soyadı varsa (ör. "Arina sağ elini...") eşleşen karakteri döner. */
function leadingPartialName(text: string, chars: string[]): { name: string; rest: string } | null {
  const m = text.match(new RegExp('^([' + LETTER + ']+)(?=\\s)'));
  if (!m) return null;
  const word = norm(m[1]);
  for (const c of chars) {
    const tokens = norm(c).split(' ');
    if (tokens.length > 1 && tokens.indexOf(word) >= 0) {
      return { name: c, rest: text.slice(m[0].length) };
    }
  }
  return null;
}

function mentionsAnyName(text: string, chars: string[]): boolean {
  const t = norm(text);
  return chars.some((c) => norm(c).split(' ').some((tok) => tok.length > 2 && t.indexOf(tok) >= 0));
}

const DO_TAG_RE = /\(\(\s*([^()]*?)\s*\)\)\s*$/;

function stripWrappingQuotes(s: string): string {
  const t = s.trim();
  const m = t.match(/^["“”„«»']+(.*?)["“”„«»']+$/);
  return m && m[1].trim() ? m[1].trim() : t;
}

function makeMe(name: string, body: string): string {
  const b = body.replace(/^[\s,:;-]+/, '').trim();
  return b ? `* ${name} ${b}` : `* ${name}`;
}

function makeDo(body: string, name: string): string {
  const b = body.replace(DO_TAG_RE, '').replace(/\s+$/, '').trim();
  return `* ${b} (( ${name} ))`;
}

/**
 * Konuşma metninin başına sızmış "(içinden konuşarak)" gibi parantezli/köşeli ton ifadelerini temizler.
 * İzinli bir ton (sessizce / bağırarak) varsa onu döner, diğerlerini siler.
 */
function stripLeadingToneTags(body: string): { tone: AllowedTone | null; body: string } {
  let b = body.trim();
  let tone: AllowedTone | null = null;
  for (let i = 0; i < 4; i++) {
    const m = b.match(/^[(\[]\s*([^)\]]{1,40}?)\s*[)\]]\s*:?\s*(.*)$/s);
    if (!m) break;
    // Sadece kısa "ton benzeri" etiketleri sil (gerçek konuşmayı bozma)
    b = m[2].trim();
    tone = tone || normalizeTone(m[1]);
  }
  return { tone, body: b };
}

function makeSay(name: string, tone: AllowedTone | null, body: string): string {
  const stripped = stripLeadingToneTags(body);
  const finalTone = tone || stripped.tone;
  // Cümle ortasına sızan "(içinden konuşarak)" gibi iç ses etiketlerini de sil.
  const text = stripThoughtTags(stripped.body || body.trim());
  return finalTone ? `${name} (${finalTone}): ${text}` : `${name}: ${text}`;
}

/** Cümle içindeki "(içinden konuşarak)" / "[içinden]" gibi iç ses etiketlerini siler. */
function stripThoughtTags(text: string): string {
  return text
    .replace(/[(\[]([^()\[\]]*)[)\]]/g, (full, inner: string) =>
      THOUGHT_WORDS.test(inner) && inner.trim().split(/\s+/).length <= 4 ? '' : full
    )
    .replace(/\s{2,}/g, ' ')
    .replace(/\s+([.,!?])/g, '$1')
    .trim();
}

/**
 * Konuşma başlığındaki (isimden sonra gelen) ton metninden SADECE izinli bir ton çıkarır.
 * Ör: "(sessizce) (içinden konuşarak)" -> sessizce, "[içinden]" -> null, "— düşünerek" -> null
 */
function extractTone(toneText: string): AllowedTone | null {
  if (!toneText) return null;
  const pieces: string[] = [];
  toneText.replace(/[(\[]([^()\[\]]*)[)\]]/g, (_f, inner: string) => {
    pieces.push(inner);
    return ' ';
  });
  pieces.push(toneText.replace(/[(\[][^()\[\]]*[)\]]/g, ' ').replace(/[—–-]/g, ' '));
  for (const p of pieces) {
    const direct = normalizeTone(p);
    if (direct) return direct;
    for (const q of p.split(/\s*(?:,|;|\/|&|\bve\b)\s*/i)) {
      const t = normalizeTone(q);
      if (t) return t;
    }
  }
  return null;
}

const COLOR_PREFIX_RE = /^((?:\{[0-9A-Fa-f]{6}\}\s*)*)/;

/**
 * Bir konuşma satırını ("İsim (ton): metin" ve bozuk varyasyonları) güvenli biçimde yeniden kurar.
 * Satır konuşma satırı değilse null döner. Çıktıda ton ya yoktur ya da sessizce / bağırarak'tır.
 */
function rebuildSayLine(line: string, chars: string[]): string | null {
  const t = line.trim();
  const idx = t.indexOf(':');
  if (idx <= 0) return null;
  const header = t.slice(0, idx).trim();
  const rest = t.slice(idx + 1).trim();
  if (!rest || header.length > 90 || /[!?"“”]/.test(header)) return null;
  if (!new RegExp('^[' + LETTER + ']').test(header)) return null;

  let speaker: string;
  let toneText: string;

  const full = leadingFullName(header, chars);
  if (full) {
    speaker = full.name;
    toneText = full.rest;
  } else {
    const m = header.match(new RegExp('^([' + LETTER + "][" + LETTER + " .'-]*?)\\s*(?=[(\\[]|\\s[—–-]\\s|$)"));
    if (!m) return null;
    let rawName = m[1].trim();
    toneText = header.slice(m[0].length);
    const known = matchCharacter(rawName, chars);
    if (known) {
      rawName = known;
    } else {
      // Parantezsiz sızıntı: "Memur içinden konuşarak: ..." -> ismi kes
      const th = rawName.match(THOUGHT_WORDS);
      if (th && th.index !== undefined && th.index > 0) {
        toneText = rawName.slice(th.index) + ' ' + toneText;
        rawName = rawName.slice(0, th.index).trim();
      }
    }
    speaker = rawName;
  }
  if (!speaker) return null;
  if (!full && !/[(\[—–-]/.test(header) && !matchCharacter(speaker, chars) && header.split(/\s+/).length > 4) return null;

  return makeSay(speaker, extractTone(toneText), rest);
}

/* -------------------------------------------------------------------------- */
/*  1) Yapılandırılmış çıktı (önerilen yol): AI isim yazmaz, satırı kod kurar  */
/* -------------------------------------------------------------------------- */

export interface StructuredRPLine {
  type?: string; // "me" | "do" | "say"
  speaker?: string;
  tone?: string | null;
  text?: string;
}

function normalizeType(t: string | undefined): 'me' | 'do' | 'say' | null {
  const x = norm(t || '');
  if (['me', 'emote', 'eylem', 'action'].indexOf(x) >= 0) return 'me';
  if (['do', 'ortam', 'çevre', 'cevre', 'environment', 'scene'].indexOf(x) >= 0) return 'do';
  if (['say', 'ic', 'konuşma', 'konusma', 'speech', 'dialogue', 'diyalog', 'chat'].indexOf(x) >= 0) return 'say';
  return null;
}

export function buildLineFromStructured(item: StructuredRPLine, chars: string[], primary: string): string | null {
  const type = normalizeType(item.type);
  let text = String(item.text ?? '').replace(/\s+/g, ' ').trim();
  if (!type || !text) return null;

  const speaker = matchCharacter(item.speaker, chars) || primary;

  if (type === 'say') {
    // AI metnin başına yine "İsim (ton):" yazdıysa temizle.
    const dup = text.match(new RegExp('^([' + LETTER + "][" + LETTER + " .'-]{0,60}?)\\s*(?:\\([^)]*\\))?\\s*:\\s*(.+)$"));
    if (dup && (matchCharacter(dup[1], chars) || norm(dup[1]) === norm(speaker))) text = dup[2];
    text = stripWrappingQuotes(text);
    return makeSay(speaker, extractTone(String(item.tone ?? "")), text);
  }

  text = stripThoughtTags(text.replace(/^\*+\s*/, ''));

  if (type === 'me') {
    text = text.replace(DO_TAG_RE, '').trim();
    // AI metnin başına ismi yine yazdıysa tekrar etmesin.
    const full = leadingFullName(text, chars);
    if (full) text = full.rest;
    else {
      const part = leadingPartialName(text, chars);
      if (part) text = part.rest;
    }
    return makeMe(speaker, text);
  }

  return makeDo(text, speaker);
}

/* -------------------------------------------------------------------------- */
/*  2) Düz metin satırları (yedek yol / eski format / elle düzenleme)         */
/* -------------------------------------------------------------------------- */

interface LineInfo {
  kind: 'me' | 'do' | 'say' | 'other';
  speaker: string | null;
}

function classify(line: string, chars: string[]): LineInfo {
  const t = line.trim();
  if (t.startsWith('**')) return { kind: 'other', speaker: null };
  if (t.startsWith('*')) {
    if (DO_TAG_RE.test(t)) return { kind: 'do', speaker: null };
    return { kind: 'me', speaker: null };
  }
  const rebuilt = rebuildSayLine(t, chars);
  if (rebuilt !== null) {
    const name = rebuilt.slice(0, rebuilt.indexOf(':')).replace(/\s*\([^)]*\)\s*$/, '');
    return { kind: 'say', speaker: matchCharacter(name, chars) };
  }
  return { kind: 'other', speaker: null };
}

/**
 * Bir sahnenin satırlarını düzeltir. Boş kalan satırlar elenir.
 * @param lines   AI'dan gelen ham satırlar
 * @param chars   Bilinen karakter adları (parseCharacterNames çıktısı)
 */
export function sanitizeSceneLines(lines: string[], chars: string[]): string[] {
  const names = chars.length > 0 ? chars : [];
  const primary = names[0] || 'Karakter';
  const cleaned = lines.map((l) => String(l ?? '').trim()).filter((l) => l.length > 0);

  // Renk kodu önekini (varsa) ayır, kuralları gövdeye uygula, sonra geri ekle.
  const split = cleaned.map((l) => {
    const prefix = (l.match(COLOR_PREFIX_RE) || [''])[0];
    return { prefix, text: l.slice(prefix.length).trim() };
  });
  const infos = split.map((s) => classify(s.text, names));

  // Nameless /me için: sıradaki (yoksa önceki) konuşmacıyı tahmin et.
  const guessSpeaker = (i: number): string => {
    if (names.length <= 1) return primary;
    for (let j = i + 1; j < split.length; j++) {
      if (infos[j].kind === 'say' && infos[j].speaker) return infos[j].speaker as string;
    }
    for (let j = i - 1; j >= 0; j--) {
      if (infos[j].kind === 'say' && infos[j].speaker) return infos[j].speaker as string;
    }
    return primary;
  };

  return split.map(({ prefix, text: line }, i) => prefix + fixLine(line, infos[i], i, names, primary, guessSpeaker));
}

function fixLine(
  line: string,
  info: LineInfo,
  i: number,
  names: string[],
  primary: string,
  guessSpeaker: (i: number) => string
): string {
  if (info.kind === 'say') {
    return rebuildSayLine(line, names) ?? line;
  }

  if (info.kind === 'do') {
    const tag = line.match(DO_TAG_RE);
    const tagName = matchCharacter(tag ? tag[1] : '', names) || (tag && tag[1].trim()) || primary;
    return makeDo(stripThoughtTags(line.replace(/^\*+\s*/, '')), tagName);
  }

  if (info.kind === 'me') {
    const body = stripThoughtTags(line.replace(/^\*+\s*/, '').trim());
    if (!body) return line;

    const full = leadingFullName(body, names);
    if (full) return makeMe(full.name, full.rest);

    const part = leadingPartialName(body, names);
    if (part) return makeMe(part.name, part.rest);

    // "Arina'nın ..." gibi iyelik ekli kullanım: isim zaten var, olduğu gibi bırak.
    if (names.some((c) => new RegExp('^' + escapeRegExp(norm(c).split(' ')[0]) + "['’]", 'i').test(norm(body)))) {
      return `* ${body}`;
    }

    const first = body.charAt(0);
    const startsLower = first === lower(first) && first !== first.toLocaleUpperCase(TR);

    // Küçük harfle başlıyorsa: AI karakter adını silmiş -> geri ekle.
    if (startsLower) return makeMe(guessSpeaker(i), body);

    // Büyük harfle başlıyor, isim geçmiyor: büyük ihtimalle (( )) etiketi unutulmuş bir /do.
    if (!mentionsAnyName(body, names)) return makeDo(body, guessSpeaker(i));

    return `* ${body}`;
  }

  return line;
}

/**
 * Elle yazılmış / yapıştırılmış ham metin için HAFİF temizlik: yalnızca ton kuralını uygular.
 * (Satır ekleme/isim ekleme gibi yeniden yazım yapmaz.)
 *  - Konuşma satırlarında sadece "sessizce" ve "bağırarak" tonları kalır.
 *  - /me ve /do satırlarındaki "(içinden konuşarak)" gibi etiketler silinir.
 */
export function enforceToneRulesOnText(rawText: string, chars: string[]): string {
  return rawText
    .split('\n')
    .map((original) => {
      const prefix = (original.match(COLOR_PREFIX_RE) || [''])[0];
      const line = original.slice(prefix.length).trim();
      if (!line) return original;
      if (line.startsWith('**')) return original;
      if (line.startsWith('*')) {
        const cleaned = stripThoughtTags(line);
        return cleaned === line ? original : prefix + cleaned;
      }
      const rebuilt = rebuildSayLine(line, chars);
      return rebuilt === null ? original : prefix + rebuilt;
    })
    .join('\n');
}

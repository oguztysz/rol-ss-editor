import React, { useEffect, useRef, useState, useCallback } from 'react';
import {
  Sparkles,
  Layers,
  Image as ImageIcon,
  MessageSquareText,
  Type,
  Download,
  Copy,
  Eye,
  EyeOff,
  Plus,
  Trash2,
  ArrowUp,
  ArrowDown,
  RotateCcw,
  Wand2,
  Crosshair,
  SlidersHorizontal,
  ZoomIn,
  ZoomOut,
  Maximize2,
  CheckCircle2,
  AlertCircle,
  Info,
  Play,
  Eraser,
  Grid,
} from 'lucide-react';
import {
  AISettings,
  ChatBlock,
  ImageSlot,
  TextStyle,
  ToastMessage,
} from './types/editor';
import {
  cleanChatlogText,
  generateSyntheticSceneImage,
  parseLineColorChunks,
  parseRawTextToLines,
  wrapColoredChunks,
} from './utils/rpParser';
import {
  buildQuickSmartRPDraft,
  generateRPScenesWithGemini,
} from './utils/geminiAi';
import { enforceToneRulesOnText, parseCharacterNames } from './utils/rpSanitizer';

function getSavedItem(key: string, fallback = ''): string {
  try {
    return localStorage.getItem(key) || fallback;
  } catch {
    return fallback;
  }
}

function setSavedItem(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // ignore storage errors
  }
}

function isImageFile(file: File | null | undefined): boolean {
  if (!file) return false;
  if (file.type && file.type.startsWith('image/')) return true;
  return /\.(png|jpe?g|webp|gif|bmp)$/i.test(file.name || '');
}

function loadImagePromise(file: File): Promise<{ file: File; img: HTMLImageElement; src: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (event) => {
      const src = event.target?.result as string;
      const img = new Image();
      img.onload = () => resolve({ file, img, src });
      img.onerror = reject;
      img.src = src;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

const CANVAS_PRESETS = [
  { label: '700×1000', desc: 'Forum Klasik', w: 700, h: 1000 },
  { label: '800×600', desc: '4:3 Standart', w: 800, h: 600 },
  { label: '1080×1350', desc: '4:5 Dikey', w: 1080, h: 1350 },
  { label: '1920×1080', desc: '16:9 Sinematik', w: 1920, h: 1080 },
];

const RP_QUICK_TAGS = [
  { label: '* /me', color: '#c2a2da', prefix: '* ', suffix: '' },
  { label: '* /do', color: '#c2a2da', prefix: '* ', suffix: ' (( Karakter ))' },
  { label: 'Konuşma', color: '#ffffff', prefix: '{FFFFFF}', suffix: '' },
  { label: 'Kısık Ses', color: '#b8b8b8', prefix: '{B8B8B8}', suffix: '' },
  { label: 'Bağırma', color: '#ffff90', prefix: '{FFFF90}', suffix: '!' },
  { label: 'Telsiz', color: '#ffec8b', prefix: '{FFEC8B}** [CH: 911] ', suffix: '' },
  { label: 'Yeşil ($)', color: '#00e676', prefix: '{00E676}', suffix: '' },
];

export function App() {
  // Canvas Settings
  const [canvasWidth, setCanvasWidth] = useState<number>(700);
  const [canvasHeight, setCanvasHeight] = useState<number>(1000);
  const [blendAmount, setBlendAmount] = useState<number>(50);
  const [vignetteAmount, setVignetteAmount] = useState<number>(0);
  const [backgroundColor, setBackgroundColor] = useState<string>('#000000');

  // Image Slots
  const [slots, setSlots] = useState<ImageSlot[]>([
    {
      id: 1,
      file: null,
      img: null,
      imgSrc: '',
      panX: 0,
      panY: 0,
      scale: 1.0,
      brightness: 1.0,
      contrast: 1.0,
      saturation: 1.0,
      showFilters: false,
    },
    {
      id: 2,
      file: null,
      img: null,
      imgSrc: '',
      panX: 0,
      panY: 0,
      scale: 1.0,
      brightness: 1.0,
      contrast: 1.0,
      saturation: 1.0,
      showFilters: false,
    },
  ]);

  // Chatlog Blocks
  const [chatBlocks, setChatBlocks] = useState<ChatBlock[]>([
    {
      id: 1,
      rawText: '',
      lines: [],
      x: 24,
      y: 24,
      slotIndex: 0,
      autoAlign: true,
      showLinesManager: false,
      boundingBox: { x: 24, y: 24, width: 220, height: 26 },
    },
    {
      id: 2,
      rawText: '',
      lines: [],
      x: 24,
      y: 511,
      slotIndex: 1,
      autoAlign: true,
      showLinesManager: false,
      boundingBox: { x: 24, y: 511, width: 220, height: 26 },
    },
  ]);

  // Text Style
  const [textStyle, setTextStyle] = useState<TextStyle>({
    fontFamily: 'Arial',
    fontSize: 16,
    lineSpacing: 6,
    strokeWidth: 1.5,
    strokeColor: '#000000',
    bold: true,
    parseColors: true,
    useShadow: false,
    chatBgBox: false,
    chatBgOpacity: 0.45,
  });

  // AI Settings
  const [aiSettings, setAiSettings] = useState<AISettings>(() => ({
    charNames: getSavedItem('rolss_char_names') || getSavedItem('rolss_char_name'),
    sceneContext: '',
    apiKey: getSavedItem('rolss_gemini_key'),
  }));
  const [showApiKey, setShowApiKey] = useState<boolean>(false);

  // UI & Workspace State
  const [loaderState, setLoaderState] = useState<{ visible: boolean; text: string }>({
    visible: false,
    text: 'Resimler İşleniyor...',
  });
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [previewZoom, setPreviewZoom] = useState<number>(1);
  const [showHelperGuides, setShowHelperGuides] = useState<boolean>(true);
  const [selectedBlockId, setSelectedBlockId] = useState<number | null>(null);
  const [activeNav, setActiveNav] = useState<string>('ai');
  const [multiDragOver, setMultiDragOver] = useState<boolean>(false);
  const [dragOverSlotId, setDragOverSlotId] = useState<number | null>(null);

  // Refs
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const multiInputRef = useRef<HTMLInputElement | null>(null);
  const nextSlotIdRef = useRef<number>(3);
  const nextChatBlockIdRef = useRef<number>(3);
  const offscreenCanvasCacheRef = useRef<Map<number, HTMLCanvasElement>>(new Map());

  // Section Refs for smooth sidebar navigation
  const sectionRefs = {
    ai: useRef<HTMLElement | null>(null),
    canvas: useRef<HTMLElement | null>(null),
    slots: useRef<HTMLElement | null>(null),
    chat: useRef<HTMLElement | null>(null),
    text: useRef<HTMLElement | null>(null),
  };

  // Dragging state ref for smooth 60fps canvas dragging (both text blocks & slot images)
  const dragStateRef = useRef<{
    mode: 'none' | 'text' | 'image';
    blockId: number | null;
    slotId: number | null;
    startMouseX: number;
    startMouseY: number;
    initialX: number;
    initialY: number;
  }>({
    mode: 'none',
    blockId: null,
    slotId: null,
    startMouseX: 0,
    startMouseY: 0,
    initialX: 0,
    initialY: 0,
  });

  // Toast helper
  const addToast = useCallback(
    (message: string, type: ToastMessage['type'] = 'info', title?: string) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      setToasts((prev) => [...prev, { id, type, title, message }]);
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4200);
    },
    []
  );

  // Compute auto-aligned coordinates for blocks
  const computeAlignedBlocks = useCallback(
    (
      blocks: ChatBlock[],
      slotCount: number,
      height: number,
      overlap: number,
      forceAll = false
    ): ChatBlock[] => {
      const N = Math.max(1, slotCount);
      const Hs = Math.round((height + (N - 1) * overlap) / N);

      return blocks.map((block, index) => {
        if (!forceAll && !block.autoAlign) return block;

        const targetSlot = forceAll
          ? Math.min(index, N - 1)
          : Math.min(block.slotIndex ?? index, N - 1);
        const startY = Math.round(targetSlot * (Hs - overlap));

        return {
          ...block,
          autoAlign: true,
          slotIndex: targetSlot,
          x: 24,
          y: targetSlot === 0 ? 24 : startY + Math.round(overlap * 0.45) + 14,
        };
      });
    },
    []
  );

  // Re-align auto-aligned blocks whenever canvas height, blendAmount, or slot count changes
  useEffect(() => {
    setChatBlocks((prev) =>
      computeAlignedBlocks(prev, slots.length, canvasHeight, blendAmount, false)
    );
  }, [canvasHeight, blendAmount, slots.length, computeAlignedBlocks]);

  // Core Canvas Render Function (supports both live preview and clean PNG export)
  const renderToCanvas = useCallback(
    (targetCanvas: HTMLCanvasElement, isExport = false) => {
      const ctx = targetCanvas.getContext('2d');
      if (!ctx) return;

      const W = canvasWidth;
      const H = canvasHeight;
      const O = blendAmount;

      if (targetCanvas.width !== W) targetCanvas.width = W;
      if (targetCanvas.height !== H) targetCanvas.height = H;

      ctx.fillStyle = backgroundColor;
      ctx.fillRect(0, 0, W, H);

      const N = slots.length;
      const Hs = N > 0 ? Math.round((H + (N - 1) * O) / N) : H;

      slots.forEach((slot, index) => {
        const startY = Math.round(index * (Hs - O));

        if (slot.img) {
          let tempCanvas = offscreenCanvasCacheRef.current.get(slot.id);
          if (!tempCanvas) {
            tempCanvas = document.createElement('canvas');
            offscreenCanvasCacheRef.current.set(slot.id, tempCanvas);
          }
          if (tempCanvas.width !== W) tempCanvas.width = W;
          if (tempCanvas.height !== Hs) tempCanvas.height = Hs;

          const tempCtx = tempCanvas.getContext('2d')!;
          tempCtx.clearRect(0, 0, W, Hs);

          const brightnessStr = `brightness(${slot.brightness})`;
          const contrastStr = `contrast(${slot.contrast})`;
          const saturateStr = `saturate(${slot.saturation})`;
          tempCtx.filter = `${brightnessStr} ${contrastStr} ${saturateStr}`;

          const scaleX = W / slot.img.width;
          const scaleY = Hs / slot.img.height;
          const coverRatio = Math.max(scaleX, scaleY);
          const activeRatio = coverRatio * slot.scale;

          const wDrawn = slot.img.width * activeRatio;
          const hDrawn = slot.img.height * activeRatio;

          const xDrawn = (W - wDrawn) / 2 + (slot.panX || 0);
          const yDrawn = (Hs - hDrawn) / 2 + slot.panY;

          tempCtx.drawImage(slot.img, xDrawn, yDrawn, wDrawn, hDrawn);

          if (index > 0 && O > 0) {
            tempCtx.filter = 'none';
            tempCtx.globalCompositeOperation = 'destination-in';

            const grad = tempCtx.createLinearGradient(0, 0, 0, Hs);
            grad.addColorStop(0, 'rgba(0,0,0,0)');

            const blendRatio = Math.min(1, O / Hs);
            grad.addColorStop(blendRatio, 'rgba(0,0,0,1)');
            grad.addColorStop(1, 'rgba(0,0,0,1)');

            tempCtx.fillStyle = grad;
            tempCtx.fillRect(0, 0, W, Hs);

            tempCtx.globalCompositeOperation = 'source-over';
          }

          ctx.drawImage(tempCanvas, 0, startY);
        } else if (!isExport) {
          // Empty slot placeholder only in preview mode
          ctx.fillStyle = '#12131a';
          ctx.fillRect(0, startY, W, Hs);

          if (showHelperGuides) {
            ctx.strokeStyle = '#2c2e3e';
            ctx.lineWidth = 1;
            ctx.strokeRect(10, startY + 10, W - 20, Hs - 20);

            ctx.fillStyle = '#646675';
            ctx.font = '500 15px "Outfit", sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';

            let slotName = `${index + 1}. RESİM YÜKLENMEDİ`;
            if (N === 2) {
              slotName = index === 0 ? '1. ÜST RESİM YÜKLENMEDİ' : '2. ALT RESİM YÜKLENMEDİ';
            } else if (N === 3) {
              if (index === 0) slotName = '1. ÜST RESİM YÜKLENMEDİ';
              else if (index === 1) slotName = '2. ORTA RESİM YÜKLENMEDİ';
              else if (index === 2) slotName = '3. ALT RESİM YÜKLENMEDİ';
            }
            ctx.fillText(slotName, W / 2, startY + Hs / 2 - 10);
            ctx.font = '400 12px "Outfit", sans-serif';
            ctx.fillStyle = '#4a4d5e';
            ctx.fillText(
              'Sol panelden yükleyin, sürükleyin veya Ctrl+V yapın',
              W / 2,
              startY + Hs / 2 + 14
            );
          }
        }
      });

      // Optional Vignette Effect
      if (vignetteAmount > 0) {
        ctx.save();
        const outerRadius = Math.hypot(W / 2, H / 2);
        const innerRadius = outerRadius * 0.35;
        const vGrad = ctx.createRadialGradient(
          W / 2,
          H / 2,
          innerRadius,
          W / 2,
          H / 2,
          outerRadius
        );
        vGrad.addColorStop(0, 'rgba(0,0,0,0)');
        vGrad.addColorStop(1, `rgba(0,0,0,${(vignetteAmount / 100) * 0.85})`);
        ctx.fillStyle = vGrad;
        ctx.fillRect(0, 0, W, H);
        ctx.restore();
      }

      // Draw Chatlog Blocks
      ctx.save();
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.font = `${textStyle.bold ? 'bold ' : ''}${textStyle.fontSize}px ${textStyle.fontFamily}`;

      chatBlocks.forEach((block, index) => {
        const visibleLines = block.lines.filter((line) => line.visible);
        const isEmpty = visibleLines.length === 0;

        // Do NOT draw "[Blok #1 - Boş]" on exported PNG or when helper guides are hidden
        if (isEmpty && (isExport || !showHelperGuides)) {
          block.boundingBox = { x: block.x, y: block.y, width: 0, height: 0 };
          return;
        }

        const linesToDraw = isEmpty
          ? [{ id: 'empty', text: `[Blok #${index + 1} - Chatlog Boş]`, visible: true }]
          : visibleLines;

        let cursorY = block.y;
        let maxLineWidth = 0;
        let renderedLineCount = 0;
        const maxWrapWidth = Math.max(200, W - Math.max(0, block.x) - 24);

        // Pre-calculate wrapped rows so we can draw the optional dark readability box first
        const preparedRows: { chunks: { color: string; text: string }[]; width: number }[] = [];

        linesToDraw.forEach((line) => {
          if (isEmpty) {
            const w = ctx.measureText(line.text).width;
            if (w > maxLineWidth) maxLineWidth = w;
            preparedRows.push({
              chunks: [{ color: 'rgba(130, 134, 155, 0.65)', text: line.text }],
              width: w,
            });
          } else {
            const rawChunks = parseLineColorChunks(line.text, textStyle.parseColors);
            const visualRows = wrapColoredChunks(ctx, rawChunks, maxWrapWidth);
            visualRows.forEach((chunks) => {
              let currentLineWidth = 0;
              chunks.forEach((chunk) => {
                currentLineWidth += ctx.measureText(chunk.text).width;
              });
              if (currentLineWidth > maxLineWidth) {
                maxLineWidth = currentLineWidth;
              }
              preparedRows.push({ chunks, width: currentLineWidth });
            });
          }
        });

        renderedLineCount = preparedRows.length;
        const totalTextHeight =
          renderedLineCount > 0
            ? renderedLineCount * (textStyle.fontSize + textStyle.lineSpacing) -
              textStyle.lineSpacing
            : 20;

        // Optional Chatlog Black Readability Box (F7 background bar style)
        if (!isEmpty && textStyle.chatBgBox && preparedRows.length > 0) {
          ctx.save();
          ctx.fillStyle = `rgba(0, 0, 0, ${textStyle.chatBgOpacity})`;
          const padX = 8;
          const padY = 6;
          ctx.beginPath();
          ctx.roundRect(
            block.x - padX,
            block.y - padY,
            maxLineWidth + padX * 2,
            totalTextHeight + padY * 2,
            4
          );
          ctx.fill();
          ctx.restore();
        }

        // Draw each row of text
        preparedRows.forEach((row) => {
          if (isEmpty) {
            ctx.fillStyle = row.chunks[0].color;
            ctx.fillText(row.chunks[0].text, block.x, cursorY);
          } else {
            let cursorX = block.x;

            if (textStyle.useShadow) {
              let shadowX = block.x;
              ctx.fillStyle = '#000000';
              row.chunks.forEach((chunk) => {
                ctx.fillText(chunk.text, shadowX + 1.5, cursorY + 1.5);
                shadowX += ctx.measureText(chunk.text).width;
              });
            }

            row.chunks.forEach((chunk) => {
              const chunkWidth = ctx.measureText(chunk.text).width;

              if (textStyle.strokeWidth > 0) {
                ctx.strokeStyle = textStyle.strokeColor;
                ctx.lineWidth = textStyle.strokeWidth * 2;
                ctx.lineJoin = 'round';
                ctx.miterLimit = 2;
                ctx.strokeText(chunk.text, cursorX, cursorY);
              }

              ctx.fillStyle = chunk.color;
              ctx.fillText(chunk.text, cursorX, cursorY);

              cursorX += chunkWidth;
            });
          }

          cursorY += textStyle.fontSize + textStyle.lineSpacing;
        });

        block.boundingBox = {
          x: block.x,
          y: block.y,
          width: maxLineWidth,
          height: totalTextHeight,
        };

        // Draw subtle selection highlight around active block in preview mode
        if (!isExport && showHelperGuides && selectedBlockId === block.id) {
          ctx.save();
          ctx.strokeStyle = 'rgba(124, 77, 255, 0.75)';
          ctx.lineWidth = 1;
          ctx.setLineDash([4, 4]);
          ctx.strokeRect(
            block.x - 6,
            block.y - 4,
            Math.max(80, maxLineWidth) + 12,
            totalTextHeight + 8
          );
          ctx.restore();
        }
      });

      ctx.restore();
    },
    [
      canvasWidth,
      canvasHeight,
      blendAmount,
      vignetteAmount,
      backgroundColor,
      slots,
      chatBlocks,
      textStyle,
      showHelperGuides,
      selectedBlockId,
    ]
  );

  // Trigger live canvas render on state updates
  useEffect(() => {
    if (canvasRef.current) {
      renderToCanvas(canvasRef.current, false);
    }
  }, [renderToCanvas]);

  // Clipboard Paste Listener (Ctrl + V)
  useEffect(() => {
    const handlePaste = (e: ClipboardEvent) => {
      const activeTag = document.activeElement ? document.activeElement.tagName : '';
      if (activeTag === 'INPUT' || activeTag === 'TEXTAREA') return;

      const items = e.clipboardData?.items;
      if (!items) return;

      const imageFiles: File[] = [];
      for (let i = 0; i < items.length; i++) {
        if (items[i].type && items[i].type.startsWith('image/')) {
          const file = items[i].getAsFile();
          if (file) imageFiles.push(file);
        }
      }

      if (imageFiles.length > 0) {
        e.preventDefault();
        const emptySlot = slots.find((s) => s.img === null);
        if (emptySlot && imageFiles.length === 1) {
          handleSingleImageFile(emptySlot.id, imageFiles[0]);
        } else {
          handleMultiImageUpload(imageFiles);
        }
      }
    };

    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  });

  // Prevent browser default file drop behavior
  useEffect(() => {
    const preventDefault = (e: DragEvent) => e.preventDefault();
    window.addEventListener('dragover', preventDefault);
    window.addEventListener('drop', preventDefault);
    return () => {
      window.removeEventListener('dragover', preventDefault);
      window.removeEventListener('drop', preventDefault);
    };
  }, []);

  // Handle Single Slot Image Upload
  const handleSingleImageFile = async (slotId: number, file: File) => {
    if (!isImageFile(file)) {
      addToast('Lütfen geçerli bir resim dosyası (PNG, JPG, WEBP) seçin.', 'error');
      return;
    }

    setLoaderState({ visible: true, text: 'Resim İşleniyor...' });
    try {
      const loaded = await loadImagePromise(file);
      setSlots((prev) =>
        prev.map((slot) =>
          slot.id === slotId
            ? {
                ...slot,
                file: loaded.file,
                img: loaded.img,
                imgSrc: loaded.src,
              }
            : slot
        )
      );
      addToast('Ekran görüntüsü slota yerleştirildi.', 'success');
    } catch {
      addToast('Resim yüklenirken bir hata oluştu.', 'error');
    } finally {
      setLoaderState({ visible: false, text: '' });
    }
  };

  // Handle Multi-Image Upload
  const handleMultiImageUpload = async (fileList: FileList | File[]) => {
    const validFiles = Array.from(fileList).filter(isImageFile);
    if (validFiles.length === 0) {
      addToast('Lütfen geçerli bir resim dosyası (PNG, JPG, WEBP) seçin.', 'error');
      return;
    }

    setLoaderState({ visible: true, text: `${validFiles.length} fotoğraf yükleniyor...` });

    try {
      const loadedImages = await Promise.all(validFiles.map(loadImagePromise));

      const newSlots: ImageSlot[] = loadedImages.map((item, idx) => ({
        id: idx + 1,
        file: item.file,
        img: item.img,
        imgSrc: item.src,
        panX: 0,
        panY: 0,
        scale: 1.0,
        brightness: 1.0,
        contrast: 1.0,
        saturation: 1.0,
        showFilters: false,
      }));
      nextSlotIdRef.current = newSlots.length + 1;

      const initialBlocks: ChatBlock[] = loadedImages.map((_, idx) => ({
        id: idx + 1,
        rawText: '',
        lines: [],
        x: 24,
        y: 24,
        slotIndex: idx,
        autoAlign: true,
        showLinesManager: false,
        boundingBox: { x: 24, y: 24, width: 200, height: 24 },
      }));
      nextChatBlockIdRef.current = initialBlocks.length + 1;

      const alignedBlocks = computeAlignedBlocks(
        initialBlocks,
        newSlots.length,
        canvasHeight,
        blendAmount,
        true
      );

      setSlots(newSlots);
      setChatBlocks(alignedBlocks);

      if (aiSettings.apiKey.trim()) {
        await triggerAIGeneration(newSlots);
      } else {
        setLoaderState({ visible: false, text: '' });
        addToast(
          `${validFiles.length} fotoğraf yerleştirildi ve bloklar hizalandı! AI yazımı için Gemini API Key girebilir veya "Hızlı Taslak" butonunu kullanabilirsiniz.`,
          'info'
        );
      }
    } catch (err) {
      console.error(err);
      setLoaderState({ visible: false, text: '' });
      addToast('Fotoğraflar yüklenirken bir hata oluştu.', 'error');
    }
  };

  // Trigger Gemini AI RP Generation
  const triggerAIGeneration = async (overrideSlots?: ImageSlot[]) => {
    const currentSlots = overrideSlots || slots;
    const apiKey = aiSettings.apiKey.trim();

    if (!apiKey) {
      addToast(
        'Önce sol üstteki "Gemini API Key" kutusuna anahtarınızı girmelisiniz. (API anahtarınız yoksa "Hızlı RP Taslağı" butonunu da kullanabilirsiniz.)',
        'warning'
      );
      const keyInput = document.getElementById('ai-api-key');
      keyInput?.focus();
      return;
    }

    const activeSlots = currentSlots
      .map((slot, idx) => ({ slot, idx }))
      .filter((item) => item.slot.img !== null);

    if (activeSlots.length === 0) {
      addToast('AI analizi için en az 1 ekran görüntüsü yüklemelisiniz.', 'warning');
      return;
    }

    setLoaderState({
      visible: true,
      text: 'AI fotoğrafları analiz edip RP satırlarını yazıyor...',
    });

    try {
      const scenes = await generateRPScenesWithGemini(aiSettings, activeSlots, (statusMsg) => {
        setLoaderState({ visible: true, text: statusMsg });
      });

      const newBlocks: ChatBlock[] = activeSlots.map((item, i) => {
        const matchedScene =
          scenes.find((s) => s.slotIndex === item.idx) || scenes[i] || { lines: [] };
        const cleanLines = (matchedScene.lines || [])
          .map((l) => String(l).trim())
          .filter((l) => l.length > 0);
        const rawText = cleanLines.join('\n');

        return {
          id: i + 1,
          rawText,
          lines: parseRawTextToLines(rawText),
          x: 24,
          y: 24,
          slotIndex: item.idx,
          autoAlign: true,
          showLinesManager: false,
          boundingBox: { x: 24, y: 24, width: 300, height: 80 },
        };
      });

      nextChatBlockIdRef.current = newBlocks.length + 1;
      const aligned = computeAlignedBlocks(
        newBlocks,
        currentSlots.length,
        canvasHeight,
        blendAmount,
        true
      );
      setChatBlocks(aligned);
      addToast('AI sahneleri analiz etti ve RP satırlarını oluşturdu!', 'success');
    } catch (err: any) {
      console.error(err);
      addToast(`AI yazımı sırasında hata: ${err?.message || 'Bilinmeyen hata'}`, 'error');
    } finally {
      setLoaderState({ visible: false, text: '' });
    }
  };

  // Quick Smart RP Draft (Works without API Key)
  const handleQuickSmartDraft = () => {
    const count = Math.max(1, slots.length);
    const scenes = buildQuickSmartRPDraft(
      aiSettings.charNames,
      aiSettings.sceneContext,
      count
    );

    const newBlocks: ChatBlock[] = scenes.map((scene, idx) => {
      const rawText = scene.lines.join('\n');
      return {
        id: idx + 1,
        rawText,
        lines: parseRawTextToLines(rawText),
        x: 24,
        y: 24,
        slotIndex: idx,
        autoAlign: true,
        showLinesManager: false,
        boundingBox: { x: 24, y: 24, width: 320, height: 90 },
      };
    });

    nextChatBlockIdRef.current = newBlocks.length + 1;
    setChatBlocks(
      computeAlignedBlocks(newBlocks, slots.length, canvasHeight, blendAmount, true)
    );
    addToast('Karakter isimlerine uygun hızlı RP taslağı oluşturuldu ve hizalandı.', 'success');
  };

  // Load 1-Click Complete Demo Scene
  const handleLoadDemoScene = async () => {
    setLoaderState({ visible: true, text: 'Örnek GTA RP sahnesi hazırlanıyor...' });
    try {
      const [scene1, scene2] = await Promise.all([
        generateSyntheticSceneImage(1),
        generateSyntheticSceneImage(2),
      ]);

      const demoNames = aiSettings.charNames.trim() || 'Arina Belov, Lyovushka Sergeyev';
      if (!aiSettings.charNames.trim()) {
        setAiSettings((prev) => ({ ...prev, charNames: demoNames }));
        setSavedItem('rolss_char_names', demoNames);
      }

      const demoSlots: ImageSlot[] = [
        {
          id: 1,
          file: null,
          img: scene1.img,
          imgSrc: scene1.src,
          panX: 0,
          panY: 0,
          scale: 1.0,
          brightness: 1.05,
          contrast: 1.08,
          saturation: 1.05,
          showFilters: false,
        },
        {
          id: 2,
          file: null,
          img: scene2.img,
          imgSrc: scene2.src,
          panX: 0,
          panY: 0,
          scale: 1.0,
          brightness: 1.05,
          contrast: 1.05,
          saturation: 1.0,
          showFilters: false,
        },
      ];
      nextSlotIdRef.current = 3;

      const draftScenes = buildQuickSmartRPDraft(
        demoNames,
        aiSettings.sceneContext || 'Little Seoul arka sokak teslimatı',
        2
      );

      const demoBlocks: ChatBlock[] = draftScenes.map((sc, i) => {
        const rawText = sc.lines.join('\n');
        return {
          id: i + 1,
          rawText,
          lines: parseRawTextToLines(rawText),
          x: 24,
          y: 24,
          slotIndex: i,
          autoAlign: true,
          showLinesManager: false,
          boundingBox: { x: 24, y: 24, width: 420, height: 110 },
        };
      });
      nextChatBlockIdRef.current = 3;

      setSlots(demoSlots);
      setChatBlocks(
        computeAlignedBlocks(demoBlocks, demoSlots.length, canvasHeight, blendAmount, true)
      );
      addToast(
        'Örnek rol sahnesi yüklendi! Yazıları tuval üzerinde sürükleyebilir veya düzenleyebilirsiniz.',
        'success'
      );
    } catch {
      addToast('Örnek sahne oluşturulurken hata oluştu.', 'error');
    } finally {
      setLoaderState({ visible: false, text: '' });
    }
  };

  // Auto-align button handler
  const handleAutoAlignAll = () => {
    setChatBlocks((prev) =>
      computeAlignedBlocks(prev, slots.length, canvasHeight, blendAmount, true)
    );
    addToast('Tüm chatlog blokları ekran görüntülerine otomatik hizalandı.', 'success');
  };

  // Slot Management
  const addSlot = () => {
    const newId = nextSlotIdRef.current++;
    setSlots((prev) => [
      ...prev,
      {
        id: newId,
        file: null,
        img: null,
        imgSrc: '',
        panX: 0,
        panY: 0,
        scale: 1.0,
        brightness: 1.0,
        contrast: 1.0,
        saturation: 1.0,
        showFilters: false,
      },
    ]);
  };

  const removeImageFromSlot = (slotId: number) => {
    offscreenCanvasCacheRef.current.delete(slotId);
    setSlots((prev) =>
      prev.map((s) =>
        s.id === slotId
          ? {
              ...s,
              file: null,
              img: null,
              imgSrc: '',
              panX: 0,
              panY: 0,
              scale: 1.0,
              brightness: 1.0,
              contrast: 1.0,
              saturation: 1.0,
            }
          : s
      )
    );
  };

  const resetSlotAdjustments = (slotId: number) => {
    setSlots((prev) =>
      prev.map((s) =>
        s.id === slotId
          ? {
              ...s,
              panX: 0,
              panY: 0,
              scale: 1.0,
              brightness: 1.0,
              contrast: 1.0,
              saturation: 1.0,
            }
          : s
      )
    );
    addToast('Resim konum ve filtre ayarları sıfırlandı.', 'info');
  };

  const moveSlot = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= slots.length) return;
    setSlots((prev) => {
      const copy = [...prev];
      const temp = copy[index];
      copy[index] = copy[target];
      copy[target] = temp;
      return copy;
    });
  };

  const deleteSlot = (slotId: number) => {
    offscreenCanvasCacheRef.current.delete(slotId);
    setSlots((prev) => prev.filter((s) => s.id !== slotId));
  };

  // Chatlog Block Management
  const addChatBlock = () => {
    const newId = nextChatBlockIdRef.current++;
    setChatBlocks((prev) => {
      const newIndex = prev.length;
      const updated: ChatBlock[] = [
        ...prev,
        {
          id: newId,
          rawText: '',
          lines: [],
          x: 24,
          y: 24,
          slotIndex: Math.min(newIndex, Math.max(0, slots.length - 1)),
          autoAlign: true,
          showLinesManager: false,
          boundingBox: { x: 24, y: 24, width: 220, height: 26 },
        },
      ];
      return computeAlignedBlocks(updated, slots.length, canvasHeight, blendAmount, false);
    });
  };

  const updateBlockRawText = (blockId: number, newRawText: string) => {
    setChatBlocks((prev) =>
      prev.map((b) =>
        b.id === blockId
          ? {
              ...b,
              rawText: newRawText,
              lines: parseRawTextToLines(newRawText, b.lines),
            }
          : b
      )
    );
  };

  const handleCleanBlockTimestamps = (blockId: number) => {
    setChatBlocks((prev) =>
      prev.map((b) => {
        if (b.id !== blockId) return b;
        const cleaned = cleanChatlogText(b.rawText);
        return {
          ...b,
          rawText: cleaned,
          lines: parseRawTextToLines(cleaned, b.lines),
        };
      })
    );
    addToast('Saat damgaları ([HH:MM:SS]) ve gereksiz boşluklar temizlendi.', 'success');
  };

  const insertRpTagIntoBlock = (blockId: number, prefix: string, suffix = '') => {
    setChatBlocks((prev) =>
      prev.map((b) => {
        if (b.id !== blockId) return b;
        const trimmed = b.rawText.trim();
        const newLine = `${prefix}${suffix}`;
        const updatedRaw = trimmed ? `${b.rawText}\n${newLine}` : newLine;
        return {
          ...b,
          rawText: updatedRaw,
          lines: parseRawTextToLines(updatedRaw, b.lines),
        };
      })
    );
  };

  // Line-level operations inside a ChatBlock
  const toggleLineVisibility = (blockId: number, lineIndex: number, visible: boolean) => {
    setChatBlocks((prev) =>
      prev.map((b) => {
        if (b.id !== blockId) return b;
        const updatedLines = b.lines.map((l, idx) =>
          idx === lineIndex ? { ...l, visible } : l
        );
        return { ...b, lines: updatedLines };
      })
    );
  };

  const updateSingleLineText = (blockId: number, lineIndex: number, newText: string) => {
    setChatBlocks((prev) =>
      prev.map((b) => {
        if (b.id !== blockId) return b;
        const updatedLines = b.lines.map((l, idx) =>
          idx === lineIndex ? { ...l, text: newText } : l
        );
        return {
          ...b,
          lines: updatedLines,
          rawText: updatedLines.map((l) => l.text).join('\n'),
        };
      })
    );
  };

  const moveLineInBlock = (blockId: number, lineIndex: number, direction: -1 | 1) => {
    setChatBlocks((prev) =>
      prev.map((b) => {
        if (b.id !== blockId) return b;
        const target = lineIndex + direction;
        if (target < 0 || target >= b.lines.length) return b;
        const copy = [...b.lines];
        const temp = copy[lineIndex];
        copy[lineIndex] = copy[target];
        copy[target] = temp;
        return {
          ...b,
          lines: copy,
          rawText: copy.map((l) => l.text).join('\n'),
        };
      })
    );
  };

  const deleteLineInBlock = (blockId: number, lineIndex: number) => {
    setChatBlocks((prev) =>
      prev.map((b) => {
        if (b.id !== blockId) return b;
        const copy = b.lines.filter((_, idx) => idx !== lineIndex);
        return {
          ...b,
          lines: copy,
          rawText: copy.map((l) => l.text).join('\n'),
        };
      })
    );
  };

  const addEmptyLineToBlock = (blockId: number) => {
    setChatBlocks((prev) =>
      prev.map((b) => {
        if (b.id !== blockId) return b;
        const newLine = {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          text: '* Yeni RP satırı...',
          visible: true,
        };
        const updatedLines = [...b.lines, newLine];
        return {
          ...b,
          lines: updatedLines,
          rawText: updatedLines.map((l) => l.text).join('\n'),
        };
      })
    );
  };

  // Interactive Canvas Mouse Dragging (Text Blocks + Direct Image Panning)
  const getCanvasMouseCoordinates = (e: React.MouseEvent<HTMLCanvasElement> | MouseEvent) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const x = (e.clientX - rect.left) * (canvas.width / rect.width);
    const y = (e.clientY - rect.top) * (canvas.height / rect.height);
    return { x, y };
  };

  const isMouseOverBlock = (mx: number, my: number, block: ChatBlock) => {
    const box = block.boundingBox;
    if (!box || (box.width === 0 && box.height === 0)) return false;
    const padding = 14;
    return (
      mx >= box.x - padding &&
      mx <= box.x + box.width + padding &&
      my >= box.y - padding &&
      my <= box.y + box.height + padding
    );
  };

  const getSlotAtCanvasY = (my: number): ImageSlot | null => {
    if (slots.length === 0) return null;
    const N = slots.length;
    const Hs = Math.round((canvasHeight + (N - 1) * blendAmount) / N);
    for (let i = N - 1; i >= 0; i--) {
      const startY = Math.round(i * (Hs - blendAmount));
      if (my >= startY && my <= startY + Hs) {
        return slots[i];
      }
    }
    return slots[0];
  };

  const handleCanvasMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const coords = getCanvasMouseCoordinates(e);

    // 1. Check if user clicked on a Chatlog Block
    for (let i = chatBlocks.length - 1; i >= 0; i--) {
      const block = chatBlocks[i];
      if (isMouseOverBlock(coords.x, coords.y, block)) {
        setSelectedBlockId(block.id);
        dragStateRef.current = {
          mode: 'text',
          blockId: block.id,
          slotId: null,
          startMouseX: coords.x,
          startMouseY: coords.y,
          initialX: block.x,
          initialY: block.y,
        };
        if (canvasRef.current) canvasRef.current.style.cursor = 'grabbing';
        return;
      }
    }

    // 2. Otherwise, if user clicked on a slot that has an image, allow direct image panning!
    setSelectedBlockId(null);
    const targetSlot = getSlotAtCanvasY(coords.y);
    if (targetSlot && targetSlot.img) {
      dragStateRef.current = {
        mode: 'image',
        blockId: null,
        slotId: targetSlot.id,
        startMouseX: coords.x,
        startMouseY: coords.y,
        initialX: targetSlot.panX || 0,
        initialY: targetSlot.panY || 0,
      };
      if (canvasRef.current) canvasRef.current.style.cursor = 'grabbing';
    }
  };

  const handleCanvasMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const coords = getCanvasMouseCoordinates(e);
    const drag = dragStateRef.current;

    if (drag.mode === 'text' && drag.blockId !== null) {
      const dx = coords.x - drag.startMouseX;
      const dy = coords.y - drag.startMouseY;
      const nextX = Math.max(-400, Math.min(canvasWidth - 20, Math.round(drag.initialX + dx)));
      const nextY = Math.max(0, Math.min(canvasHeight - 16, Math.round(drag.initialY + dy)));

      setChatBlocks((prev) =>
        prev.map((b) =>
          b.id === drag.blockId ? { ...b, x: nextX, y: nextY, autoAlign: false } : b
        )
      );
      return;
    }

    if (drag.mode === 'image' && drag.slotId !== null) {
      const dx = coords.x - drag.startMouseX;
      const dy = coords.y - drag.startMouseY;
      const nextPanX = Math.max(-1000, Math.min(1000, Math.round(drag.initialX + dx)));
      const nextPanY = Math.max(-1000, Math.min(1000, Math.round(drag.initialY + dy)));

      setSlots((prev) =>
        prev.map((s) =>
          s.id === drag.slotId ? { ...s, panX: nextPanX, panY: nextPanY } : s
        )
      );
      return;
    }

    // Update hover cursor
    if (canvasRef.current) {
      let hoveringText = false;
      for (const block of chatBlocks) {
        if (isMouseOverBlock(coords.x, coords.y, block)) {
          hoveringText = true;
          break;
        }
      }
      if (hoveringText) {
        canvasRef.current.style.cursor = 'move';
      } else {
        const slotUnder = getSlotAtCanvasY(coords.y);
        canvasRef.current.style.cursor = slotUnder?.img ? 'grab' : 'default';
      }
    }
  };

  // Alt + Wheel to zoom image slot under cursor
  const handleCanvasWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    if (!e.altKey) return;
    e.preventDefault();
    const coords = getCanvasMouseCoordinates(e);
    const targetSlot = getSlotAtCanvasY(coords.y);
    if (!targetSlot || !targetSlot.img) return;

    const delta = e.deltaY < 0 ? 0.06 : -0.06;
    setSlots((prev) =>
      prev.map((s) =>
        s.id === targetSlot.id
          ? {
              ...s,
              scale: Number(Math.max(0.5, Math.min(3.0, s.scale + delta)).toFixed(2)),
            }
          : s
      )
    );
  };

  useEffect(() => {
    const handleWindowMouseUp = () => {
      if (dragStateRef.current.mode !== 'none') {
        dragStateRef.current.mode = 'none';
        dragStateRef.current.blockId = null;
        dragStateRef.current.slotId = null;
        if (canvasRef.current) canvasRef.current.style.cursor = 'default';
      }
    };
    window.addEventListener('mouseup', handleWindowMouseUp);
    return () => window.removeEventListener('mouseup', handleWindowMouseUp);
  }, []);

  // Export Clean PNG (excludes empty block placeholders & selection outlines)
  const handleDownloadPNG = () => {
    setLoaderState({ visible: true, text: 'PNG hazırlanıyor...' });

    setTimeout(() => {
      try {
        const exportCanvas = document.createElement('canvas');
        renderToCanvas(exportCanvas, true);

        const dataUrl = exportCanvas.toDataURL('image/png');
        const link = document.createElement('a');

        const date = new Date();
        const timestamp = `${date.getFullYear()}${(date.getMonth() + 1)
          .toString()
          .padStart(2, '0')}${date.getDate().toString().padStart(2, '0')}_${date
          .getHours()
          .toString()
          .padStart(2, '0')}${date.getMinutes().toString().padStart(2, '0')}`;

        link.download = `rol_ss_${timestamp}.png`;
        link.href = dataUrl;
        link.click();

        addToast(`rol_ss_${timestamp}.png başarıyla indirildi!`, 'success');
      } catch (err) {
        console.error(err);
        addToast('Resim indirilirken bir hata oluştu.', 'error');
      } finally {
        setLoaderState({ visible: false, text: '' });
      }
    }, 180);
  };

  // Copy Clean PNG to Clipboard
  const handleCopyPNGToClipboard = async () => {
    try {
      const exportCanvas = document.createElement('canvas');
      renderToCanvas(exportCanvas, true);

      exportCanvas.toBlob(async (blob) => {
        if (!blob) {
          addToast('Görsel oluşturulamadı.', 'error');
          return;
        }
        try {
          await navigator.clipboard.write([
            new ClipboardItem({
              'image/png': blob,
            }),
          ]);
          addToast('Görsel panoya kopyalandı! Discord veya foruma Ctrl+V ile yapıştırabilirsiniz.', 'success');
        } catch {
          addToast('Tarayıcı panoya kopyalama izni vermedi, lütfen PNG olarak indirin.', 'warning');
        }
      }, 'image/png');
    } catch {
      addToast('Panoya kopyalama sırasında hata oluştu.', 'error');
    }
  };

  const scrollToSection = (key: keyof typeof sectionRefs) => {
    setActiveNav(key);
    sectionRefs[key].current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const getSlotDisplayTitle = (index: number, total: number) => {
    if (total === 2) return index === 0 ? 'Üst Resim' : 'Alt Resim';
    if (total === 3) {
      if (index === 0) return 'Üst Resim';
      if (index === 1) return 'Orta Resim';
      return 'Alt Resim';
    }
    return `Resim #${index + 1}`;
  };

  return (
    <div className="app-container">
      {/* TOAST NOTIFICATIONS */}
      <div className="toast-stack">
        {toasts.map((t) => (
          <div key={t.id} className={`toast-item ${t.type}`}>
            {t.type === 'success' && <CheckCircle2 className="w-4 h-4 text-[#00e676] shrink-0 mt-0.5" />}
            {t.type === 'error' && <AlertCircle className="w-4 h-4 text-[#ff1744] shrink-0 mt-0.5" />}
            {t.type === 'warning' && <AlertCircle className="w-4 h-4 text-[#ffab00] shrink-0 mt-0.5" />}
            {t.type === 'info' && <Info className="w-4 h-4 text-[#7c4dff] shrink-0 mt-0.5" />}
            <div className="flex-1">
              {t.title && <div className="font-semibold text-xs mb-0.5">{t.title}</div>}
              <div>{t.message}</div>
            </div>
          </div>
        ))}
      </div>

      {/* LEFT SIDEBAR */}
      <aside className="sidebar">
        <header className="logo-area">
          <div className="logo-glow"></div>
          <div>
            <h1>
              ROL SS <span>EDITOR</span>
            </h1>
            <p>Premium GTA Roleplay Screenshot Tool</p>
          </div>
          <button
            type="button"
            onClick={handleLoadDemoScene}
            className="btn btn-ghost btn-sm"
            title="Tek tıkla örnek GTA RP sahnesi ve chatlog yükle"
          >
            <Play className="w-3.5 h-3.5 text-[#00e676]" />
            Örnek Sahne
          </button>
        </header>

        {/* QUICK JUMP NAVIGATION */}
        <nav className="sidebar-nav">
          <button
            type="button"
            className={`sidebar-nav-btn ${activeNav === 'ai' ? 'active' : ''}`}
            onClick={() => scrollToSection('ai')}
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>AI Oto</span>
          </button>
          <button
            type="button"
            className={`sidebar-nav-btn ${activeNav === 'canvas' ? 'active' : ''}`}
            onClick={() => scrollToSection('canvas')}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>Tuval</span>
          </button>
          <button
            type="button"
            className={`sidebar-nav-btn ${activeNav === 'slots' ? 'active' : ''}`}
            onClick={() => scrollToSection('slots')}
          >
            <ImageIcon className="w-3.5 h-3.5" />
            <span>Resimler ({slots.length})</span>
          </button>
          <button
            type="button"
            className={`sidebar-nav-btn ${activeNav === 'chat' ? 'active' : ''}`}
            onClick={() => scrollToSection('chat')}
          >
            <MessageSquareText className="w-3.5 h-3.5" />
            <span>Chatlog ({chatBlocks.length})</span>
          </button>
          <button
            type="button"
            className={`sidebar-nav-btn ${activeNav === 'text' ? 'active' : ''}`}
            onClick={() => scrollToSection('text')}
          >
            <Type className="w-3.5 h-3.5" />
            <span>Yazı Stili</span>
          </button>
        </nav>

        <div className="scroll-content">
          {/* 1. AI OTOMATIK ROL SS */}
          <section ref={sectionRefs.ai} className="control-section ai-section">
            <div className="section-header-row">
              <div className="section-header-title">
                <Sparkles className="icon" />
                <h2>AI Otomatik Rol SS</h2>
              </div>
              <span className="badge-ai">AUTO</span>
            </div>

            <div className="section-body">
              <div className="input-group">
                <label htmlFor="ai-char-name">
                  Karakter İsimleri{' '}
                  <span style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>
                    (Virgülle ayır: 1-4 kişi)
                  </span>
                </label>
                <input
                  type="text"
                  id="ai-char-name"
                  value={aiSettings.charNames}
                  onChange={(e) => {
                    const val = e.target.value;
                    setAiSettings((prev) => ({ ...prev, charNames: val }));
                    setSavedItem('rolss_char_names', val);
                  }}
                  placeholder="Örn: Arina Belov, Lyovushka Sergeyev"
                />
              </div>

              <div className="input-group">
                <label htmlFor="ai-scene-context">Sahne Notu (Opsiyonel)</label>
                <input
                  type="text"
                  id="ai-scene-context"
                  value={aiSettings.sceneContext}
                  onChange={(e) =>
                    setAiSettings((prev) => ({ ...prev, sceneContext: e.target.value }))
                  }
                  placeholder="Boş bırakırsan AI fotoğraflardan kurgular..."
                />
              </div>

              <div className="input-group">
                <label htmlFor="ai-api-key">
                  Gemini API Key{' '}
                  <a
                    href="https://aistudio.google.com/apikey"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="api-help-link"
                  >
                    (Ücretsiz Al)
                  </a>
                </label>
                <div className="api-key-row">
                  <input
                    type={showApiKey ? 'text' : 'password'}
                    id="ai-api-key"
                    value={aiSettings.apiKey}
                    onChange={(e) => {
                      const val = e.target.value.trim();
                      setAiSettings((prev) => ({ ...prev, apiKey: val }));
                      setSavedItem('rolss_gemini_key', val);
                    }}
                    placeholder="AIzaSy..."
                  />
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    id="btn-toggle-key"
                    title="Göster/Gizle"
                    onClick={() => setShowApiKey((prev) => !prev)}
                  >
                    {showApiKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <input
                ref={multiInputRef}
                type="file"
                id="ai-multi-input"
                accept="image/*"
                multiple
                className="hidden"
                onChange={(e) => {
                  if (e.target.files && e.target.files.length > 0) {
                    handleMultiImageUpload(e.target.files);
                  }
                }}
              />
              <div
                className={`multi-upload-zone ${multiDragOver ? 'dragover' : ''}`}
                id="ai-multi-dropzone"
                onClick={() => {
                  if (multiInputRef.current) {
                    multiInputRef.current.value = '';
                    multiInputRef.current.click();
                  }
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setMultiDragOver(true);
                }}
                onDragLeave={() => setMultiDragOver(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setMultiDragOver(false);
                  if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
                    handleMultiImageUpload(e.dataTransfer.files);
                  }
                }}
              >
                <div className="upload-prompt">
                  <svg viewBox="0 0 24 24">
                    <path d="M19.35 10.04C18.67 6.59 15.64 4 12 4 9.11 4 6.6 5.64 5.35 8.04 2.34 8.36 0 10.91 0 14c0 3.31 2.69 6 6 6h13c2.76 0 5-2.24 5-5 0-2.64-2.05-4.78-4.65-4.96zM14 13v4h-4v-4H7l5-5 5 5h-3z" />
                  </svg>
                  <span>
                    <b>Fotoğrafları Buraya At veya Tıkla (Çoklu)</b>
                    <br />
                    Otomatik yerleştirir, hizalar ve RP yazar
                  </span>
                </div>
              </div>

              <div className="ai-actions-grid">
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  id="btn-ai-generate"
                  onClick={() => triggerAIGeneration()}
                >
                  <Wand2 className="w-3.5 h-3.5" />
                  AI ile Yaz & Hizala
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  id="btn-auto-align"
                  onClick={handleAutoAlignAll}
                >
                  <Crosshair className="w-3.5 h-3.5" />
                  Otomatik Hizala
                </button>
              </div>

              <button
                type="button"
                className="btn btn-ghost btn-xs w-full"
                onClick={handleQuickSmartDraft}
                title="API Anahtarı olmadan karakter isimlerinize ve sahne notunuza göre hazır Türkçe RP taslağı yazar"
              >
                ⚡ Hızlı RP Taslağı Oluştur (API Anahtarsız)
              </button>
            </div>
          </section>

          {/* 2. TUVAL AYARLARI */}
          <section ref={sectionRefs.canvas} className="control-section">
            <div className="section-header">
              <Layers className="icon" />
              <h2>Tuval Ayarları</h2>
            </div>

            <div className="section-body">
              <div className="input-group">
                <label>Hızlı Boyut Şablonları</label>
                <div className="preset-pills">
                  {CANVAS_PRESETS.map((preset) => {
                    const isActive =
                      canvasWidth === preset.w && canvasHeight === preset.h;
                    return (
                      <button
                        key={preset.label}
                        type="button"
                        className={`preset-pill ${isActive ? 'active' : ''}`}
                        onClick={() => {
                          setCanvasWidth(preset.w);
                          setCanvasHeight(preset.h);
                        }}
                        title={preset.desc}
                      >
                        <div>{preset.label}</div>
                        <div className="text-[9px] opacity-70">{preset.desc}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid-2">
                <div className="input-group">
                  <label htmlFor="canvas-width">Genişlik (px)</label>
                  <input
                    type="number"
                    id="canvas-width"
                    value={canvasWidth}
                    min={400}
                    max={1920}
                    onChange={(e) =>
                      setCanvasWidth(Math.max(300, Math.min(2560, parseInt(e.target.value) || 700)))
                    }
                  />
                </div>
                <div className="input-group">
                  <label htmlFor="canvas-height">Yükseklik (px)</label>
                  <input
                    type="number"
                    id="canvas-height"
                    value={canvasHeight}
                    min={400}
                    max={2400}
                    onChange={(e) =>
                      setCanvasHeight(
                        Math.max(300, Math.min(3600, parseInt(e.target.value) || 1000))
                      )
                    }
                  />
                </div>
              </div>

              <div className="input-group">
                <label htmlFor="blend-amount">
                  <span>Geçiş Alanı (Gradient Örtüşmesi)</span>
                  <span id="blend-val" className="font-mono text-xs text-[#a855f7]">
                    {blendAmount}px
                  </span>
                </label>
                <input
                  type="range"
                  id="blend-amount"
                  min={0}
                  max={150}
                  step={5}
                  value={blendAmount}
                  onChange={(e) => setBlendAmount(parseInt(e.target.value) || 0)}
                />
              </div>

              <div className="input-group">
                <label htmlFor="vignette-amount">
                  <span>Sinematik Kenar Karartma (Vignette)</span>
                  <span className="font-mono text-xs text-zinc-400">{vignetteAmount}%</span>
                </label>
                <input
                  type="range"
                  id="vignette-amount"
                  min={0}
                  max={100}
                  step={5}
                  value={vignetteAmount}
                  onChange={(e) => setVignetteAmount(parseInt(e.target.value) || 0)}
                />
              </div>

              <div className="input-group">
                <label htmlFor="canvas-bg">Arkaplan Rengi</label>
                <input
                  type="color"
                  id="canvas-bg"
                  value={backgroundColor}
                  onChange={(e) => setBackgroundColor(e.target.value)}
                />
              </div>
            </div>
          </section>

          {/* 3. EKRAN GÖRÜNTÜLERİ (SLOTS) */}
          <section ref={sectionRefs.slots} className="control-section">
            <div className="section-header-row">
              <div className="section-header-title">
                <ImageIcon className="icon" />
                <h2>Ekran Görüntüleri</h2>
              </div>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                id="btn-add-slot"
                onClick={addSlot}
              >
                <Plus className="w-3.5 h-3.5" />
                Yeni Resim
              </button>
            </div>

            <div id="image-slots-container">
              {slots.length === 0 ? (
                <p
                  className="empty-msg"
                  style={{
                    textAlign: 'center',
                    padding: '20px',
                    color: 'var(--text-muted)',
                    fontSize: '0.8rem',
                  }}
                >
                  Henüz resim slotu yok. Sağ üstteki Yeni Resim ekleme tuşunu kullanın.
                </p>
              ) : (
                slots.map((slot, index) => {
                  const hasImg = slot.img !== null;
                  const slotName = getSlotDisplayTitle(index, slots.length);

                  return (
                    <div
                      key={slot.id}
                      className="image-slot-control"
                      data-slot={slot.id}
                    >
                      <div className="slot-header">
                        <span className="slot-num">{index + 1}</span>
                        <h3>{slotName}</h3>
                        <div className="slot-header-actions">
                          <button
                            type="button"
                            className="btn-line-action btn-slot-up"
                            title="Yukarı Taşı"
                            onClick={() => moveSlot(index, -1)}
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            className="btn-line-action btn-slot-down"
                            title="Aşağı Taşı"
                            onClick={() => moveSlot(index, 1)}
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            className="btn-reset btn-slot-reset"
                            title="Ayarları Sıfırla"
                            onClick={() => resetSlotAdjustments(slot.id)}
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            className="btn-line-action delete btn-slot-delete"
                            title="Resim Slotunu Sil"
                            onClick={() => deleteSlot(slot.id)}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      <input
                        type="file"
                        id={`file-input-${slot.id}`}
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => {
                          if (e.target.files && e.target.files.length > 0) {
                            handleSingleImageFile(slot.id, e.target.files[0]);
                          }
                        }}
                      />

                      <div
                        className={`upload-zone ${dragOverSlotId === slot.id ? 'dragover' : ''}`}
                        id={`upload-zone-${slot.id}`}
                        onClick={() => {
                          const input = document.getElementById(
                            `file-input-${slot.id}`
                          ) as HTMLInputElement | null;
                          if (input) {
                            input.value = '';
                            input.click();
                          }
                        }}
                        onDragOver={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          setDragOverSlotId(slot.id);
                        }}
                        onDragLeave={() => setDragOverSlotId(null)}
                        onDrop={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          setDragOverSlotId(null);
                          if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
                            handleSingleImageFile(slot.id, e.dataTransfer.files[0]);
                          }
                        }}
                      >
                        <div className={`upload-prompt ${hasImg ? 'hidden' : ''}`}>
                          <svg viewBox="0 0 24 24">
                            <path d="M19.35 10.04C18.67 6.59 15.64 4 12 4 9.11 4 6.6 5.64 5.35 8.04 2.34 8.36 0 10.91 0 14c0 3.31 2.69 6 6 6h13c2.76 0 5-2.24 5-5 0-2.64-2.05-4.78-4.65-4.96zM14 13v4h-4v-4H7l5-5 5 5h-3z" />
                          </svg>
                          <span>Resim Seç veya Sürükle</span>
                        </div>

                        <div className={`upload-preview ${hasImg ? '' : 'hidden'}`}>
                          {hasImg && <img src={slot.imgSrc} alt="Preview" />}
                          {hasImg && slot.img && (
                            <span className="upload-preview-meta">
                              {slot.img.width}×{slot.img.height}
                            </span>
                          )}
                          <button
                            type="button"
                            className="btn-remove-img"
                            title="Resmi Kaldır"
                            onClick={(e) => {
                              e.stopPropagation();
                              removeImageFromSlot(slot.id);
                            }}
                          >
                            &times;
                          </button>
                        </div>
                      </div>

                      <div
                        className={`slot-adjustments ${hasImg ? '' : 'disabled'}`}
                        id={`adj-${slot.id}`}
                      >
                        <div className="control-row">
                          <label>Kaydırma X</label>
                          <input
                            type="range"
                            className="img-pan-x"
                            min={-1000}
                            max={1000}
                            value={slot.panX}
                            onChange={(e) => {
                              const val = parseInt(e.target.value) || 0;
                              setSlots((prev) =>
                                prev.map((s) => (s.id === slot.id ? { ...s, panX: val } : s))
                              );
                            }}
                          />
                          <span className="val-badge">{slot.panX}</span>
                        </div>

                        <div className="control-row">
                          <label>Kaydırma Y</label>
                          <input
                            type="range"
                            className="img-pan-y"
                            min={-1000}
                            max={1000}
                            value={slot.panY}
                            onChange={(e) => {
                              const val = parseInt(e.target.value) || 0;
                              setSlots((prev) =>
                                prev.map((s) => (s.id === slot.id ? { ...s, panY: val } : s))
                              );
                            }}
                          />
                          <span className="val-badge">{slot.panY}</span>
                        </div>

                        <div className="control-row">
                          <label>Ölçek</label>
                          <input
                            type="range"
                            className="img-scale"
                            min={0.5}
                            max={3.0}
                            step={0.05}
                            value={slot.scale}
                            onChange={(e) => {
                              const val = parseFloat(e.target.value) || 1.0;
                              setSlots((prev) =>
                                prev.map((s) => (s.id === slot.id ? { ...s, scale: val } : s))
                              );
                            }}
                          />
                          <span className="val-badge">{slot.scale.toFixed(2)}x</span>
                        </div>

                        <div
                          className={`filter-controls-toggle ${slot.showFilters ? 'active' : ''}`}
                          onClick={() =>
                            setSlots((prev) =>
                              prev.map((s) =>
                                s.id === slot.id ? { ...s, showFilters: !s.showFilters } : s
                              )
                            )
                          }
                        >
                          <SlidersHorizontal className="w-3 h-3" />
                          <span>
                            {slot.showFilters ? 'Filtreleri Gizle' : 'Filtreleri Göster'}
                          </span>
                        </div>

                        {slot.showFilters && (
                          <div className="filter-controls">
                            <div className="control-row">
                              <label>Parlaklık</label>
                              <input
                                type="range"
                                className="filter-brightness"
                                min={0}
                                max={2}
                                step={0.05}
                                value={slot.brightness}
                                onChange={(e) => {
                                  const val = parseFloat(e.target.value);
                                  setSlots((prev) =>
                                    prev.map((s) =>
                                      s.id === slot.id ? { ...s, brightness: val } : s
                                    )
                                  );
                                }}
                              />
                              <span className="val-badge">
                                {Math.round(slot.brightness * 100)}%
                              </span>
                            </div>

                            <div className="control-row">
                              <label>Kontrast</label>
                              <input
                                type="range"
                                className="filter-contrast"
                                min={0}
                                max={2}
                                step={0.05}
                                value={slot.contrast}
                                onChange={(e) => {
                                  const val = parseFloat(e.target.value);
                                  setSlots((prev) =>
                                    prev.map((s) =>
                                      s.id === slot.id ? { ...s, contrast: val } : s
                                    )
                                  );
                                }}
                              />
                              <span className="val-badge">
                                {Math.round(slot.contrast * 100)}%
                              </span>
                            </div>

                            <div className="control-row">
                              <label>Doygunluk</label>
                              <input
                                type="range"
                                className="filter-saturation"
                                min={0}
                                max={2}
                                step={0.05}
                                value={slot.saturation}
                                onChange={(e) => {
                                  const val = parseFloat(e.target.value);
                                  setSlots((prev) =>
                                    prev.map((s) =>
                                      s.id === slot.id ? { ...s, saturation: val } : s
                                    )
                                  );
                                }}
                              />
                              <span className="val-badge">
                                {Math.round(slot.saturation * 100)}%
                              </span>
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </section>

          {/* 4. CHATLOG BLOKLARI */}
          <section ref={sectionRefs.chat} className="control-section">
            <div className="section-header-row">
              <div className="section-header-title">
                <MessageSquareText className="icon" />
                <h2>Chatlog Blokları</h2>
              </div>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                id="btn-add-chat-block"
                onClick={addChatBlock}
              >
                <Plus className="w-3.5 h-3.5" />
                Yeni Blok
              </button>
            </div>

            <div id="chat-blocks-container">
              {chatBlocks.length === 0 ? (
                <p
                  className="empty-msg"
                  style={{
                    textAlign: 'center',
                    padding: '20px',
                    color: 'var(--text-muted)',
                    fontSize: '0.8rem',
                  }}
                >
                  Henüz chatlog bloğu yok. Sağ üstteki Yeni Blok ekleme tuşunu kullanın.
                </p>
              ) : (
                chatBlocks.map((block, index) => (
                  <div
                    key={block.id}
                    className={`chat-block-card ${
                      selectedBlockId === block.id ? 'selected-block' : ''
                    }`}
                    data-block={block.id}
                    onClick={() => setSelectedBlockId(block.id)}
                  >
                    <div className="chat-block-header">
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <span className="block-num">Blok #{index + 1}</span>
                        {block.autoAlign && (
                          <span
                            className="block-auto-badge"
                            title="Fotoğrafa otomatik sabitli"
                          >
                            OTO
                          </span>
                        )}
                      </div>

                      <div className="block-coords">
                        <div className="coord-field" title="Konum X">
                          <span>X</span>
                          <input
                            type="number"
                            className="block-x"
                            value={block.x}
                            onChange={(e) => {
                              const val = parseInt(e.target.value) || 0;
                              setChatBlocks((prev) =>
                                prev.map((b) =>
                                  b.id === block.id
                                    ? { ...b, x: val, autoAlign: false }
                                    : b
                                )
                              );
                            }}
                          />
                        </div>
                        <div className="coord-field" title="Konum Y">
                          <span>Y</span>
                          <input
                            type="number"
                            className="block-y"
                            value={block.y}
                            onChange={(e) => {
                              const val = parseInt(e.target.value) || 0;
                              setChatBlocks((prev) =>
                                prev.map((b) =>
                                  b.id === block.id
                                    ? { ...b, y: val, autoAlign: false }
                                    : b
                                )
                              );
                            }}
                          />
                        </div>
                      </div>

                      <button
                        type="button"
                        className="btn-line-action delete btn-delete-block"
                        title="Bloğu Sil"
                        onClick={(e) => {
                          e.stopPropagation();
                          setChatBlocks((prev) => prev.filter((b) => b.id !== block.id));
                        }}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    {/* SAMP / GTA:W QUICK COLOR & RP TAG BAR */}
                    <div className="rp-quick-bar">
                      {RP_QUICK_TAGS.map((tag) => (
                        <button
                          key={tag.label}
                          type="button"
                          className="rp-chip"
                          title={`${tag.label} satırı ekle`}
                          onClick={() =>
                            insertRpTagIntoBlock(block.id, tag.prefix, tag.suffix)
                          }
                        >
                          <span
                            className="rp-dot"
                            style={{ backgroundColor: tag.color }}
                          />
                          {tag.label}
                        </button>
                      ))}
                    </div>

                    <div className="chat-block-body">
                      <textarea
                        className="block-raw-textarea"
                        placeholder="SAMP / GTA Chatlog metni yapıştırın veya AI ile otomatik yazdırın..."
                        value={block.rawText}
                        onChange={(e) => updateBlockRawText(block.id, e.target.value)}
                        onBlur={(e) => {
                          // Yazı alanından çıkınca: izin verilmeyen tonları ("içinden konuşarak" vb.) temizle.
                          const original = e.target.value;
                          const fixed = enforceToneRulesOnText(
                            original,
                            parseCharacterNames(aiSettings.charNames)
                          );
                          if (fixed !== original) {
                            updateBlockRawText(block.id, fixed);
                            addToast(
                              'İzin verilmeyen ses tonları temizlendi. Sadece "sessizce" ve "bağırarak" kullanılabilir.',
                              'info'
                            );
                          }
                        }}
                      />

                      <div className="chat-block-actions-row">
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            className="btn btn-primary btn-xs btn-update-block"
                            onClick={() => updateBlockRawText(block.id, block.rawText)}
                          >
                            Güncelle
                          </button>
                          <button
                            type="button"
                            className="btn btn-ghost btn-xs"
                            title="[14:22:05] gibi saat kodlarını ve [ID] etiketlerini otomatik temizler"
                            onClick={() => handleCleanBlockTimestamps(block.id)}
                          >
                            <Eraser className="w-3 h-3" />
                            Saat Temizle
                          </button>
                        </div>

                        <button
                          type="button"
                          className="btn-toggle-lines-list"
                          onClick={() =>
                            setChatBlocks((prev) =>
                              prev.map((b) =>
                                b.id === block.id
                                  ? { ...b, showLinesManager: !b.showLinesManager }
                                  : b
                              )
                            )
                          }
                        >
                          {block.showLinesManager
                            ? `Satırları Gizle (${block.lines.length})`
                            : `Satırları Yönet (${block.lines.length})`}
                        </button>
                      </div>

                      {block.showLinesManager && (
                        <div className="block-lines-editor">
                          {block.lines.length === 0 ? (
                            <p
                              style={{
                                textAlign: 'center',
                                color: 'var(--text-muted)',
                                fontSize: '0.72rem',
                                padding: '8px 0',
                              }}
                            >
                              Bu blokta henüz satır yok.
                            </p>
                          ) : (
                            block.lines.map((line, lIdx) => (
                              <div key={line.id || lIdx} className="chat-line-row">
                                <input
                                  type="checkbox"
                                  className="line-check"
                                  checked={line.visible}
                                  title="Gizle/Göster"
                                  onChange={(e) =>
                                    toggleLineVisibility(
                                      block.id,
                                      lIdx,
                                      e.target.checked
                                    )
                                  }
                                />
                                <input
                                  type="text"
                                  className="line-input"
                                  value={line.text}
                                  onChange={(e) =>
                                    updateSingleLineText(block.id, lIdx, e.target.value)
                                  }
                                />
                                <div className="chat-line-actions">
                                  <button
                                    type="button"
                                    className="btn-line-action btn-up"
                                    title="Yukarı Taşı"
                                    onClick={() => moveLineInBlock(block.id, lIdx, -1)}
                                  >
                                    <ArrowUp className="w-3 h-3" />
                                  </button>
                                  <button
                                    type="button"
                                    className="btn-line-action btn-down"
                                    title="Aşağı Taşı"
                                    onClick={() => moveLineInBlock(block.id, lIdx, 1)}
                                  >
                                    <ArrowDown className="w-3 h-3" />
                                  </button>
                                  <button
                                    type="button"
                                    className="btn-line-action delete btn-delete-line"
                                    title="Satırı Sil"
                                    onClick={() => deleteLineInBlock(block.id, lIdx)}
                                  >
                                    <Trash2 className="w-3 h-3" />
                                  </button>
                                </div>
                              </div>
                            ))
                          )}
                          <button
                            type="button"
                            className="btn btn-ghost btn-xs w-full mt-1"
                            onClick={() => addEmptyLineToBlock(block.id)}
                          >
                            <Plus className="w-3 h-3" /> Yeni Satır Ekle
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </section>

          {/* 5. YAZI AYARLARI */}
          <section ref={sectionRefs.text} className="control-section">
            <div className="section-header">
              <Type className="icon" />
              <h2>Yazı Ayarları</h2>
            </div>

            <div className="section-body">
              <div className="input-group">
                <label htmlFor="font-family">Yazı Tipi</label>
                <select
                  id="font-family"
                  value={textStyle.fontFamily}
                  onChange={(e) =>
                    setTextStyle((prev) => ({ ...prev, fontFamily: e.target.value }))
                  }
                >
                  <option value="Arial">Arial (SAMP / GTA:W Default)</option>
                  <option value="Tahoma">Tahoma</option>
                  <option value="Microsoft Sans Serif">Microsoft Sans Serif</option>
                  <option value="'Trebuchet MS'">Trebuchet MS</option>
                  <option value="Courier New">Courier New</option>
                  <option value="Lucida Console">Lucida Console</option>
                  <option value="'Outfit'">Outfit (Premium Style)</option>
                  <option value="'JetBrains Mono'">JetBrains Mono</option>
                </select>
              </div>

              <div className="grid-2">
                <div className="input-group">
                  <label htmlFor="font-size">Boyut (px)</label>
                  <input
                    type="number"
                    id="font-size"
                    value={textStyle.fontSize}
                    min={8}
                    max={40}
                    onChange={(e) =>
                      setTextStyle((prev) => ({
                        ...prev,
                        fontSize: Math.max(8, Math.min(48, parseInt(e.target.value) || 16)),
                      }))
                    }
                  />
                </div>
                <div className="input-group">
                  <label htmlFor="line-spacing">Satır Arası</label>
                  <input
                    type="number"
                    id="line-spacing"
                    value={textStyle.lineSpacing}
                    min={0}
                    max={30}
                    onChange={(e) =>
                      setTextStyle((prev) => ({
                        ...prev,
                        lineSpacing: Math.max(0, Math.min(40, parseInt(e.target.value) || 0)),
                      }))
                    }
                  />
                </div>
              </div>

              <div className="grid-2">
                <div className="input-group">
                  <label htmlFor="stroke-width">Kontur (Dış Çizgi)</label>
                  <input
                    type="number"
                    id="stroke-width"
                    value={textStyle.strokeWidth}
                    min={0}
                    max={5}
                    step={0.25}
                    onChange={(e) =>
                      setTextStyle((prev) => ({
                        ...prev,
                        strokeWidth: Math.max(0, parseFloat(e.target.value) || 0),
                      }))
                    }
                  />
                </div>
                <div className="input-group">
                  <label htmlFor="stroke-color">Kontur Rengi</label>
                  <input
                    type="color"
                    id="stroke-color"
                    value={textStyle.strokeColor}
                    onChange={(e) =>
                      setTextStyle((prev) => ({ ...prev, strokeColor: e.target.value }))
                    }
                  />
                </div>
              </div>

              <div className="checkbox-group">
                <input
                  type="checkbox"
                  id="font-bold"
                  checked={textStyle.bold}
                  onChange={(e) =>
                    setTextStyle((prev) => ({ ...prev, bold: e.target.checked }))
                  }
                />
                <label htmlFor="font-bold">Kalın Yazı (Bold)</label>
              </div>

              <div className="checkbox-group">
                <input
                  type="checkbox"
                  id="parse-colors"
                  checked={textStyle.parseColors}
                  onChange={(e) =>
                    setTextStyle((prev) => ({ ...prev, parseColors: e.target.checked }))
                  }
                />
                <label htmlFor="parse-colors">
                  Renk Kodlarını Çöz ({'{FFFFFF}'} ve Otomatik /me Moru)
                </label>
              </div>

              <div className="checkbox-group">
                <input
                  type="checkbox"
                  id="use-shadow"
                  checked={textStyle.useShadow}
                  onChange={(e) =>
                    setTextStyle((prev) => ({ ...prev, useShadow: e.target.checked }))
                  }
                />
                <label htmlFor="use-shadow">Gölgelendirme (Drop Shadow)</label>
              </div>

              <div className="checkbox-group">
                <input
                  type="checkbox"
                  id="chat-bg-box"
                  checked={textStyle.chatBgBox}
                  onChange={(e) =>
                    setTextStyle((prev) => ({ ...prev, chatBgBox: e.target.checked }))
                  }
                />
                <label htmlFor="chat-bg-box">
                  Chatlog Siyah Okuma Kutusu (F7 Arkaplan)
                </label>
              </div>

              {textStyle.chatBgBox && (
                <div className="input-group pl-5">
                  <label>
                    <span>Kutu Saydamlığı</span>
                    <span className="font-mono text-xs">
                      {Math.round(textStyle.chatBgOpacity * 100)}%
                    </span>
                  </label>
                  <input
                    type="range"
                    min={0.15}
                    max={0.9}
                    step={0.05}
                    value={textStyle.chatBgOpacity}
                    onChange={(e) =>
                      setTextStyle((prev) => ({
                        ...prev,
                        chatBgOpacity: parseFloat(e.target.value),
                      }))
                    }
                  />
                </div>
              )}
            </div>
          </section>
        </div>

        {/* SIDEBAR FOOTER */}
        <footer className="sidebar-footer">
          <button
            type="button"
            className="btn-action"
            id="btn-download-png"
            onClick={handleDownloadPNG}
          >
            <Download className="w-4 h-4" />
            FOTOĞRAFI İNDİR (PNG)
          </button>
          <button
            type="button"
            className="btn-copy-action"
            title="PNG olarak panoya kopyala (Discord'a doğrudan Ctrl+V)"
            onClick={handleCopyPNGToClipboard}
          >
            <Copy className="w-4 h-4" />
            Kopyala
          </button>
        </footer>
      </aside>

      {/* RIGHT PREVIEW WORKSPACE */}
      <main className="preview-area">
        {loaderState.visible && (
          <div className="canvas-loading" id="canvas-loader">
            <div className="spinner"></div>
            <p id="loader-text" className="text-sm font-medium text-zinc-200">
              {loaderState.text}
            </p>
          </div>
        )}

        {/* FLOATING TOP WORKSPACE HUD */}
        <div className="workspace-topbar">
          <div className="hud-pill">
            <span className="inline-block w-2 h-2 rounded-full bg-[#00e676]" />
            <span className="font-mono font-semibold text-zinc-200">
              {canvasWidth} × {canvasHeight} px
            </span>
            <span className="text-zinc-600">•</span>
            <span>{slots.filter((s) => s.img !== null).length}/{slots.length} Resim</span>
          </div>

          <div className="hud-pill">
            <button
              type="button"
              className={`hud-btn ${showHelperGuides ? 'active' : ''}`}
              onClick={() => setShowHelperGuides((prev) => !prev)}
              title="Boş slot/blok rehberlerini önizlemede göster/gizle (İndirilen PNG'de asla görünmez)"
            >
              <Grid className="w-3.5 h-3.5" />
              Rehberler
            </button>
            <span className="text-zinc-700">|</span>
            <button
              type="button"
              className="hud-btn"
              onClick={() =>
                setPreviewZoom((z) => Number(Math.max(0.5, z - 0.1).toFixed(2)))
              }
              title="Küçült"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <span className="font-mono text-xs min-w-[42px] text-center text-zinc-200">
              {Math.round(previewZoom * 100)}%
            </span>
            <button
              type="button"
              className="hud-btn"
              onClick={() =>
                setPreviewZoom((z) => Number(Math.min(1.6, z + 0.1).toFixed(2)))
              }
              title="Büyüt"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              className="hud-btn"
              onClick={() => setPreviewZoom(1)}
              title="Ekrana Sığdır (100%)"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* CENTER CANVAS STAGE */}
        <div className="canvas-stage">
          <div
            className="canvas-container"
            id="canvas-container"
            style={{
              transform: `scale(${previewZoom})`,
              transformOrigin: 'center center',
            }}
          >
            <canvas
              ref={canvasRef}
              id="preview-canvas"
              width={canvasWidth}
              height={canvasHeight}
              onMouseDown={handleCanvasMouseDown}
              onMouseMove={handleCanvasMouseMove}
              onWheel={handleCanvasWheel}
            />
          </div>
        </div>

        {/* BOTTOM INSTRUCTIONS */}
        <div className="canvas-instructions">
          <p className="text-xs text-zinc-400">
            💡 <b>İpucu:</b> Yazı bloklarını veya yüklediğiniz fotoğrafları{' '}
            <b className="text-zinc-200">doğrudan tuval üzerinde sürükleyerek</b>{' '}
            konumlandırabilir, <b className="text-zinc-200">Alt + Fare Tekerleği</b> ile
            fotoğrafı yakınlaştırabilir ve <b className="text-zinc-200">Ctrl + V</b> ile
            resim yapıştırabilirsiniz.
          </p>
        </div>
      </main>
    </div>
  );
}
export default App;

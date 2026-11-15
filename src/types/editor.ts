export interface ImageSlot {
  id: number;
  file: File | null;
  img: HTMLImageElement | null;
  imgSrc: string;
  panX: number;
  panY: number;
  scale: number;
  brightness: number;
  contrast: number;
  saturation: number;
  showFilters?: boolean;
}

export interface ChatLine {
  id: string;
  text: string;
  visible: boolean;
}

export interface BoundingBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ChatBlock {
  id: number;
  rawText: string;
  lines: ChatLine[];
  x: number;
  y: number;
  slotIndex: number;
  autoAlign: boolean;
  showLinesManager?: boolean;
  boundingBox: BoundingBox;
}

export interface TextStyle {
  fontFamily: string;
  fontSize: number;
  lineSpacing: number;
  strokeWidth: number;
  strokeColor: string;
  bold: boolean;
  parseColors: boolean;
  useShadow: boolean;
  chatBgBox: boolean;
  chatBgOpacity: number;
}

export interface AISettings {
  charNames: string;
  sceneContext: string;
  apiKey: string;
}

export interface ToastMessage {
  id: string;
  type: 'success' | 'error' | 'info' | 'warning';
  title?: string;
  message: string;
}

export interface ColoredChunk {
  color: string;
  text: string;
}

/**
 * Voice input via the browser's Web Speech API. No LLM is involved.
 *
 * PRIVACY NOTE: Chrome's implementation sends audio to Google's speech
 * service — this is why the privacy notice says it explicitly and offers a
 * switch to turn voice input off.
 */

interface SpeechResultItem {
  isFinal: boolean;
  0: { transcript: string };
}

interface SpeechResultEvent {
  resultIndex: number;
  results: ArrayLike<SpeechResultItem> & { length: number };
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: SpeechResultEvent) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getCtor(): SpeechRecognitionCtor | null {
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function isSpeechSupported(): boolean {
  return getCtor() !== null;
}

export interface SpeechCallbacks {
  onText: (transcript: string) => void;
  onEnd: () => void;
  onError: (message: string) => void;
}

const ERROR_TEXT: Record<string, string> = {
  'not-allowed': '麦克风权限被拒绝，请在浏览器地址栏允许麦克风访问',
  'service-not-allowed': '浏览器不允许使用语音识别服务',
  'no-speech': '没有检测到语音',
  network: '语音识别服务不可用（浏览器内置识别需要联网）',
  'audio-capture': '未检测到可用的麦克风',
  aborted: '语音输入已取消',
};

export class SpeechInput {
  active = false;
  private rec: SpeechRecognitionLike | null = null;

  start(lang: string, cb: SpeechCallbacks): boolean {
    const Ctor = getCtor();
    if (!Ctor) return false;
    if (this.active) return true;
    let rec: SpeechRecognitionLike;
    try {
      rec = new Ctor();
    } catch {
      return false;
    }
    this.rec = rec;
    this.active = true;
    rec.lang = lang || 'zh-CN';
    rec.continuous = true;
    rec.interimResults = true;

    rec.onresult = (event) => {
      let finalText = '';
      let interim = '';
      for (let i = 0; i < event.results.length; i++) {
        const item = event.results[i];
        const text = item[0]?.transcript ?? '';
        if (item.isFinal) finalText += text;
        else interim += text;
      }
      cb.onText(`${finalText}${interim}`);
    };
    rec.onerror = (event) => {
      this.active = false;
      cb.onError(ERROR_TEXT[event.error] ?? `语音识别失败：${event.error}`);
    };
    rec.onend = () => {
      this.active = false;
      cb.onEnd();
    };
    try {
      rec.start();
    } catch {
      this.active = false;
      return false;
    }
    return true;
  }

  stop(): void {
    if (!this.rec) return;
    try {
      this.rec.stop();
    } catch {
      /* already stopped */
    }
    this.rec = null;
    this.active = false;
  }
}

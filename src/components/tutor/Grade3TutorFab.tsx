'use client';

import React, { useState, useRef, useEffect } from 'react';
import { AudioManager, defaultAudioManager } from '@/lib/audio-manager';

export interface ChatMessageItem {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  image?: string;
  video?: string;
  isLiveTutor?: boolean;
  timestamp: number;
}

const DEFAULT_SUGGESTIONS = [
  '📐 Công thức tính diện tích hình chữ nhật',
  '📖 Viết đoạn văn ngắn kể về người thân của em',
  '🌍 Cách giới thiệu bản thân bằng Tiếng Anh lớp 3',
  '🌱 Cơ quan tuần hoàn và hô hấp hoạt động thế nào?',
  '💡 Cách giải bài toán rút về đơn vị',
];

const INITIAL_GREETING =
  'Chào bé! Mình là Gia Sư của Moon đây ✨. Mình sẽ cùng bé chinh phục tất cả các môn Lớp 3 (Toán, Tiếng Việt, Tiếng Anh, Tự nhiên & Xã hội...) bằng cách gợi mở từng bước để bé tự tìm ra cách làm nhé! Em hãy gõ câu hỏi, bấm micro 🎙️ hoặc chụp ảnh 📷 đề bài gửi Gia Sư nào!';

const formatInline = (text: string): React.ReactNode => {
  const parts = text.split(/(\*\*.*?\*\*|`.*?`)/g);
  return parts.map((part, i) => {
    if (part.startsWith('**') && part.endsWith('**')) {
      return (
        <strong key={i} className="font-extrabold text-amber-950">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('`') && part.endsWith('`')) {
      return (
        <code
          key={i}
          className="px-1.5 py-0.5 rounded bg-amber-200/60 font-mono text-xs text-amber-950"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return part;
  });
};

const renderFormattedContent = (content: string) => {
  const lines = content.split('\n');
  return lines.map((line, idx) => {
    const trimmed = line.trim();

    if (trimmed.startsWith('### ')) {
      return (
        <h4 key={idx} className="font-black text-amber-950 mt-2 mb-1 text-sm sm:text-base">
          {trimmed.replace(/^###\s+/, '')}
        </h4>
      );
    }
    if (trimmed.startsWith('## ')) {
      return (
        <h3 key={idx} className="font-black text-amber-950 mt-2.5 mb-1 text-base">
          {trimmed.replace(/^##\s+/, '')}
        </h3>
      );
    }

    if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
      const bulletText = trimmed.replace(/^[-*]\s+/, '');
      return (
        <li key={idx} className="ml-4 list-disc text-slate-800">
          {formatInline(bulletText)}
        </li>
      );
    }

    if (trimmed.startsWith('> ')) {
      return (
        <blockquote
          key={idx}
          className="my-1.5 pl-3 border-l-4 border-amber-400 bg-amber-50/80 py-1 text-xs sm:text-sm font-medium text-amber-900 rounded-r-lg"
        >
          {formatInline(trimmed.replace(/^>\s+/, ''))}
        </blockquote>
      );
    }

    if (!trimmed) {
      return <div key={idx} className="h-1.5" />;
    }

    return (
      <p key={idx} className="my-0.5">
        {formatInline(line)}
      </p>
    );
  });
};

interface Grade3TutorFabProps {
  audioManager?: AudioManager;
}

export const Grade3TutorFab: React.FC<Grade3TutorFabProps> = ({
  audioManager = defaultAudioManager,
}) => {
  const [isOpen, setIsOpen] = useState<boolean>(false);
  const [isExpanded, setIsExpanded] = useState<boolean>(false);
  const [messages, setMessages] = useState<ChatMessageItem[]>([
    {
      id: 'greeting',
      role: 'assistant',
      content: INITIAL_GREETING,
      timestamp: Date.now(),
    },
  ]);
  const [inputValue, setInputValue] = useState<string>('');
  const [selectedImage, setSelectedImage] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [isListening, setIsListening] = useState<boolean>(false);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const recognitionRef = useRef<any>(null);
  const sessionStartRef = useRef<number>(Date.now() - 10000);
  const seenTelegramIdsRef = useRef<Set<string>>(new Set());

  const scrollToBottom = () => {
    if (typeof messagesEndRef.current?.scrollIntoView === 'function') {
      messagesEndRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  };

  useEffect(() => {
    if (isOpen) {
      scrollToBottom();
      setTimeout(() => inputRef.current?.focus(), 150);
    }
  }, [isOpen, isExpanded, messages, isLoading, selectedImage]);

  // Lock background scroll & support ESC when expanded to full-screen page
  useEffect(() => {
    if (!isOpen || !isExpanded || typeof document === 'undefined') return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsExpanded(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, isExpanded]);

  // Poll incoming live replies (text, photo, video) from Telegram tutor
  useEffect(() => {
    if (!isOpen || typeof fetch === 'undefined') return;
    let isCancelled = false;

    const pollTelegramReplies = async () => {
      try {
        const res = await fetch(`/api/tutor?since=${sessionStartRef.current}`, {
          method: 'GET',
        });
        if (!res || !res.ok || isCancelled) return;
        const data = await res.json().catch(() => null);
        if (!data || !Array.isArray(data.messages) || isCancelled) return;

        const incoming: ChatMessageItem[] = [];
        for (const item of data.messages) {
          if (item && typeof item.id === 'string' && !seenTelegramIdsRef.current.has(item.id)) {
            seenTelegramIdsRef.current.add(item.id);
            incoming.push({
              id: item.id,
              role: 'assistant',
              content: item.content || '',
              image: item.image,
              video: item.video,
              isLiveTutor: true,
              timestamp: item.timestamp || Date.now(),
            });
          }
        }

        if (incoming.length > 0 && !isCancelled) {
          audioManager.playSfx('correct');
          setMessages((prev) => [...prev, ...incoming]);
        }
      } catch {
        // Ignore polling errors gracefully
      }
    };

    pollTelegramReplies();
    const intervalId = setInterval(pollTelegramReplies, 3500);

    return () => {
      isCancelled = true;
      clearInterval(intervalId);
    };
  }, [isOpen, audioManager]);

  // Clean up speech recognition when unmounting
  useEffect(() => {
    return () => {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.stop();
        } catch {}
      }
    };
  }, []);

  const handleToggleVoiceInput = () => {
    if (isListening) {
      recognitionRef.current?.stop();
      setIsListening(false);
      audioManager.playSfx('click');
      return;
    }

    const SpeechRec =
      typeof window !== 'undefined'
        ? (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition
        : null;

    if (!SpeechRec) {
      audioManager.playSfx('wrong');
      alert('Trình duyệt chưa hỗ trợ micro nhận diện giọng nói. Bé hãy gõ đề bài hoặc chụp ảnh nhé!');
      return;
    }

    try {
      audioManager.playSfx('pop');
      const rec = new SpeechRec();
      rec.lang = 'vi-VN';
      rec.continuous = false;
      rec.interimResults = true;

      rec.onstart = () => {
        setIsListening(true);
      };

      rec.onresult = (event: any) => {
        const transcript = Array.from(event.results)
          .map((res: any) => res[0]?.transcript)
          .join('');
        if (transcript) {
          setInputValue(transcript);
        }
      };

      rec.onerror = (e: any) => {
        console.warn('Speech recognition error:', e);
        setIsListening(false);
      };

      rec.onend = () => {
        setIsListening(false);
      };

      recognitionRef.current = rec;
      rec.start();
    } catch (err) {
      console.error('Cannot start SpeechRecognition:', err);
      setIsListening(false);
    }
  };

  const compressAndOptimizeImage = (file: File): Promise<string> => {
    return new Promise((resolve) => {
      if (typeof window === 'undefined' || typeof FileReader === 'undefined') {
        resolve('');
        return;
      }

      const reader = new FileReader();
      reader.onerror = () => resolve('');
      reader.onload = () => {
        const resultStr = (reader.result as string) || '';

        const isJsdom =
          typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent || '');

        if (typeof Image === 'undefined' || typeof document === 'undefined' || isJsdom) {
          resolve(resultStr);
          return;
        }

        const img = new Image();
        let isDone = false;

        const cleanupAndFinish = (dataUrl: string) => {
          if (isDone) return;
          isDone = true;
          resolve(dataUrl);
        };

        // Generous 5s timeout for real browsers decoding high-res camera photos
        const timer = setTimeout(() => {
          cleanupAndFinish(resultStr);
        }, 5000);

        img.onerror = () => {
          clearTimeout(timer);
          cleanupAndFinish(resultStr);
        };

        img.onload = () => {
          clearTimeout(timer);
          try {
            const maxDim = 1200;
            let width = img.naturalWidth || img.width || 800;
            let height = img.naturalHeight || img.height || 600;

            if (width > maxDim || height > maxDim) {
              if (width > height) {
                height = Math.round((height * maxDim) / width);
                width = maxDim;
              } else {
                width = Math.round((width * maxDim) / height);
                height = maxDim;
              }
            }

            const canvas = document.createElement('canvas');
            canvas.width = width;
            canvas.height = height;
            const ctx = canvas.getContext('2d');
            if (!ctx) {
              cleanupAndFinish(resultStr);
              return;
            }

            ctx.fillStyle = '#FFFFFF';
            ctx.fillRect(0, 0, width, height);
            ctx.drawImage(img, 0, 0, width, height);

            const optimizedDataUrl = canvas.toDataURL('image/jpeg', 0.82);
            if (
              optimizedDataUrl &&
              optimizedDataUrl.startsWith('data:image/') &&
              optimizedDataUrl.length > 100
            ) {
              cleanupAndFinish(optimizedDataUrl);
            } else {
              cleanupAndFinish(resultStr);
            }
          } catch {
            cleanupAndFinish(resultStr);
          }
        };

        img.src = resultStr;
        if (img.complete && img.naturalWidth > 0) {
          img.onload(new Event('load') as any);
        }
      };
      reader.readAsDataURL(file);
    });
  };

  const handleImageSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const isImage =
      (file.type && file.type.startsWith('image/')) ||
      /\.(jpe?g|png|webp|heic|heif|bmp|gif)$/i.test(file.name);

    if (!isImage) {
      alert('Vui lòng chọn file hình ảnh (JPEG, PNG, v.v.).');
      return;
    }

    audioManager.playSfx('pop');
    try {
      const optimized = await compressAndOptimizeImage(file);
      setSelectedImage(optimized);
    } catch {
      const reader = new FileReader();
      reader.onload = () => {
        setSelectedImage(reader.result as string);
      };
      reader.readAsDataURL(file);
    }
  };

  const handleRemoveImage = () => {
    audioManager.playSfx('click');
    setSelectedImage(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleSendMessage = async (textToSend?: string) => {
    const text = (textToSend || inputValue).trim();
    const imageToSend = selectedImage;

    if ((!text && !imageToSend) || isLoading) return;

    audioManager.playSfx('pop');

    const userMsg: ChatMessageItem = {
      id: `user-${Date.now()}`,
      role: 'user',
      content: text || (imageToSend ? 'Đề bài trong ảnh đính kèm 📷' : ''),
      image: imageToSend || undefined,
      timestamp: Date.now(),
    };

    setMessages((prev) => [...prev, userMsg]);
    setInputValue('');
    setSelectedImage(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
    setIsLoading(true);

    try {
      const historyPayload = [...messages, userMsg].map((m) => ({
        role: m.role,
        content: m.content,
      }));

      const res = await fetch('/api/tutor', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: historyPayload,
          message: text,
          image: imageToSend,
        }),
      });

      if (!res.ok) {
        const errorData = await res.json().catch(() => ({}));
        throw new Error(errorData.error || 'Server error');
      }

      const data = await res.json();
      const replyText =
        data.reply ||
        'Gia Sư của Moon chưa nghe rõ, bé gửi lại câu hỏi cho Gia Sư nhé!';

      audioManager.playSfx('correct');

      const botMsg: ChatMessageItem = {
        id: `bot-${Date.now()}`,
        role: 'assistant',
        content: replyText,
        timestamp: Date.now(),
      };
      setMessages((prev) => [...prev, botMsg]);
    } catch (err: any) {
      audioManager.playSfx('wrong');
      const errorMsgText =
        typeof err?.message === 'string' && err.message !== 'Server error'
          ? err.message
          : 'Ôi, Gia Sư của Moon đang mở sách giải toán một lát ✨. Bé hãy kiểm tra lại kết nối và hỏi lại nhé!';
      const errorMsg: ChatMessageItem = {
        id: `err-${Date.now()}`,
        role: 'assistant',
        content: errorMsgText,
        timestamp: Date.now(),
      };
      setMessages((prev) => [...prev, errorMsg]);
    } finally {
      setIsLoading(false);
    }
  };

  const handleResetChat = () => {
    audioManager.playSfx('click');
    setMessages([
      {
        id: `greeting-${Date.now()}`,
        role: 'assistant',
        content: INITIAL_GREETING,
        timestamp: Date.now(),
      },
    ]);
    setSelectedImage(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  return (
    <>
      {/* Floating Action Button (FAB) */}
      <div className="fixed bottom-6 right-6 z-50 flex items-center gap-2">
        {!isOpen && (
          <button
            type="button"
            data-testid="grade3-tutor-fab-btn"
            onClick={() => {
              audioManager.playSfx('click');
              setIsOpen(true);
            }}
            aria-label="Mở Gia Sư của Moon"
            className="group relative flex items-center justify-center min-w-[56px] min-h-[56px] w-14 h-14 sm:w-16 sm:h-16 rounded-full bg-gradient-to-tr from-amber-400 via-rose-300 to-amber-300 text-white shadow-2xl border-4 border-white hover:scale-110 active:scale-95 transition-all duration-200 overflow-hidden"
          >
            <img
              src="/images/tutor/moon-avatar.png"
              alt="Gia Sư của Moon"
              className="w-full h-full object-cover rounded-full"
            />

            {/* Glowing Pulse Badge */}
            <span className="absolute -top-1 -right-1 flex h-4 w-4">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
              <span className="relative inline-flex rounded-full h-4 w-4 bg-emerald-500 border-2 border-white" />
            </span>

            {/* Tooltip on hover */}
            <span className="absolute right-full mr-3 px-3 py-1.5 rounded-xl bg-slate-900/90 text-white text-xs font-black whitespace-nowrap shadow-md opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none">
              Gia Sư của Moon 🌙
            </span>
          </button>
        )}
      </div>

      {/* Floating Chat Modal / Full-Screen Page */}
      {isOpen && (
        <div
          data-testid="grade3-tutor-window"
          data-expanded={isExpanded ? 'true' : 'false'}
          className={
            isExpanded
              ? 'fixed inset-0 z-[60] w-screen h-[100dvh] bg-white flex flex-col overflow-hidden transition-all duration-200'
              : 'fixed bottom-4 sm:bottom-6 right-4 sm:right-6 z-50 w-[94vw] sm:w-[440px] max-h-[85vh] h-[600px] bg-white rounded-[2rem] shadow-2xl border-4 border-amber-300 border-b-[8px] border-b-amber-500 flex flex-col overflow-hidden animate-scale-in transition-all duration-200'
          }
        >
          {/* Header */}
          <div className="px-4 py-3 bg-gradient-to-r from-amber-400 via-amber-300 to-yellow-300 border-b-2 border-amber-400 shadow-sm shrink-0">
            <div
              className={`w-full flex items-center justify-between gap-2 ${
                isExpanded ? 'max-w-4xl mx-auto' : ''
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <div
                  className={`${
                    isExpanded ? 'w-12 h-12' : 'w-11 h-11'
                  } rounded-2xl bg-white/90 border-2 border-amber-400 overflow-hidden flex items-center justify-center shadow-inner shrink-0`}
                >
                  <img
                    src="/images/tutor/moon-avatar.png"
                    alt="Gia Sư của Moon"
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="min-w-0">
                  <h3
                    className={`${
                      isExpanded ? 'text-lg sm:text-xl' : 'text-base'
                    } font-black text-amber-950 leading-tight truncate`}
                  >
                    Gia Sư của Moon 🌙
                  </h3>
                  <p className="text-xs sm:text-sm font-bold text-amber-800 truncate">
                    Tất cả các môn Lớp 3 (Toán, Tiếng Việt, Tiếng Anh, TN&amp;XH...)
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  data-testid="tutor-expand-btn"
                  onClick={() => {
                    audioManager.playSfx('click');
                    setIsExpanded((prev) => !prev);
                  }}
                  title={isExpanded ? 'Thu nhỏ cửa sổ gia sư' : 'Mở rộng toàn màn hình'}
                  aria-label={isExpanded ? 'Thu nhỏ cửa sổ gia sư' : 'Mở rộng toàn màn hình'}
                  className="min-w-[40px] min-h-[40px] px-2.5 h-10 rounded-xl bg-white/90 hover:bg-white text-amber-950 flex items-center justify-center gap-1.5 text-xs sm:text-sm font-extrabold shadow-sm transition-transform active:scale-90"
                >
                  {isExpanded ? (
                    <>
                      <svg
                        xmlns="http://www.w3.org/2000/svg"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        className="w-4 h-4 shrink-0"
                        aria-hidden="true"
                      >
                        <polyline points="4 14 10 14 10 20" />
                        <polyline points="20 10 14 10 14 4" />
                        <line x1="14" y1="10" x2="21" y2="3" />
                        <line x1="3" y1="21" x2="10" y2="14" />
                      </svg>
                      <span className="hidden sm:inline">Thu nhỏ</span>
                    </>
                  ) : (
                    <>
                      <svg
                        xmlns="http://www.w3.org/2000/svg"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        className="w-4 h-4 shrink-0"
                        aria-hidden="true"
                      >
                        <polyline points="15 3 21 3 21 9" />
                        <polyline points="9 21 3 21 3 15" />
                        <line x1="21" y1="3" x2="14" y2="10" />
                        <line x1="3" y1="21" x2="10" y2="14" />
                      </svg>
                      <span className="hidden sm:inline">Phóng to</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={handleResetChat}
                  title="Bắt đầu hội thoại mới"
                  aria-label="Xóa làm lại hội thoại"
                  className="min-w-[40px] min-h-[40px] w-10 h-10 rounded-xl bg-white/80 hover:bg-white text-amber-950 flex items-center justify-center text-sm font-bold shadow-sm transition-transform active:scale-90"
                >
                  🔄
                </button>
                <button
                  type="button"
                  data-testid="tutor-close-btn"
                  onClick={() => {
                    audioManager.playSfx('click');
                    setIsExpanded(false);
                    setIsOpen(false);
                  }}
                  aria-label="Đóng cửa sổ gia sư"
                  className="min-w-[40px] min-h-[40px] w-10 h-10 rounded-xl bg-rose-500 hover:bg-rose-600 text-white flex items-center justify-center text-lg font-black shadow-sm transition-transform active:scale-90"
                >
                  ✕
                </button>
              </div>
            </div>
          </div>

          {/* Chat Messages Body */}
          <div className="flex-1 overflow-y-auto p-4 sm:p-5 bg-gradient-to-b from-amber-50/50 via-white to-sky-50/30">
            <div
              className={`flex flex-col ${
                isExpanded ? 'max-w-4xl mx-auto w-full gap-4' : 'gap-3'
              }`}
            >
              {messages.map((msg) => {
                const isBot = msg.role === 'assistant';
                return (
                  <div
                    key={msg.id}
                    className={`flex items-start gap-2.5 ${
                      isExpanded ? 'max-w-[82%]' : 'max-w-[88%]'
                    } ${isBot ? 'self-start' : 'self-end flex-row-reverse'}`}
                  >
                    {isBot && (
                      <div
                        className={`${
                          isExpanded ? 'w-10 h-10' : 'w-8 h-8'
                        } rounded-full border-2 border-amber-300 overflow-hidden shrink-0 mt-0.5 shadow-sm`}
                      >
                        <img
                          src="/images/tutor/moon-avatar.png"
                          alt="Gia Sư của Moon"
                          className="w-full h-full object-cover"
                        />
                      </div>
                    )}
                    <div
                      className={`rounded-2xl shadow-sm leading-relaxed ${
                        isExpanded
                          ? 'p-4 sm:p-5 text-base sm:text-lg'
                          : 'p-3 sm:p-3.5 text-sm sm:text-base'
                      } ${
                        isBot
                          ? 'bg-amber-100/90 text-slate-800 border-2 border-amber-200'
                          : 'bg-sky-500 text-white font-medium shadow-md'
                      }`}
                    >
                      {msg.isLiveTutor && (
                        <div className="mb-1.5">
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-900 border border-emerald-300 text-[11px] font-black">
                            👨‍🏫 Tin nhắn trực tiếp từ Gia Sư
                          </span>
                        </div>
                      )}
                      {msg.image && (
                        <div
                          className={`mb-2 overflow-hidden rounded-xl border-2 border-white/80 shadow-sm ${
                            isExpanded ? 'max-w-[380px]' : 'max-w-[240px]'
                          }`}
                        >
                          <a href={msg.image} target="_blank" rel="noopener noreferrer">
                            <img
                              src={msg.image}
                              alt="Ảnh đề bài hoặc hướng dẫn"
                              className={`w-full h-auto object-cover ${
                                isExpanded ? 'max-h-80' : 'max-h-52'
                              }`}
                            />
                          </a>
                        </div>
                      )}
                      {msg.video && (
                        <div
                          className={`mb-2 overflow-hidden rounded-xl border-2 border-amber-300 shadow-sm bg-slate-950 ${
                            isExpanded ? 'max-w-[440px]' : 'max-w-[260px]'
                          }`}
                        >
                          <video
                            data-testid="tutor-message-video"
                            src={msg.video}
                            controls
                            playsInline
                            className={`w-full h-auto ${isExpanded ? 'max-h-80' : 'max-h-56'}`}
                          />
                        </div>
                      )}
                      <div className="space-y-1">
                        {renderFormattedContent(msg.content)}
                      </div>
                    </div>
                  </div>
                );
              })}

              {isLoading && (
                <div
                  className={`flex items-center gap-2 self-start bg-amber-100 text-amber-900 px-3.5 py-2.5 rounded-2xl border-2 border-amber-200 shadow-sm font-bold animate-pulse ${
                    isExpanded ? 'text-base' : 'text-sm'
                  }`}
                >
                  <div className="w-6 h-6 rounded-full overflow-hidden shrink-0 border border-amber-400">
                    <img
                      src="/images/tutor/moon-avatar.png"
                      alt="Gia Sư của Moon"
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <span>Gia Sư của Moon đang đọc đề và chuẩn bị câu hỏi gợi ý...</span>
                  <span className="inline-flex gap-0.5">
                    <span className="animate-bounce">.</span>
                    <span className="animate-bounce delay-100">.</span>
                    <span className="animate-bounce delay-200">.</span>
                  </span>
                </div>
              )}

              <div ref={messagesEndRef} />
            </div>
          </div>

          {/* Quick Suggestions Chips */}
          <div className="px-3 py-2 bg-amber-50/70 border-t border-amber-200 shrink-0">
            <div
              className={`flex items-center gap-2 overflow-x-auto no-scrollbar ${
                isExpanded ? 'max-w-4xl mx-auto w-full' : ''
              }`}
            >
              <span className="text-xs font-black text-amber-900 shrink-0">Gợi ý:</span>
              {DEFAULT_SUGGESTIONS.map((sug, i) => (
                <button
                  key={`sug-${i}`}
                  type="button"
                  disabled={isLoading}
                  onClick={() => handleSendMessage(sug)}
                  className={`shrink-0 px-3 py-1.5 rounded-xl bg-white hover:bg-amber-100 text-amber-950 font-bold border border-amber-300 shadow-2xs transition-colors ${
                    isExpanded ? 'text-sm' : 'text-xs'
                  }`}
                >
                  {sug}
                </button>
              ))}
            </div>
          </div>

          {/* Image Preview Bar if an image is selected */}
          {selectedImage && (
            <div
              data-testid="tutor-image-preview"
              className="px-3 py-2 bg-amber-100/90 border-t-2 border-amber-300 animate-fade-in shrink-0"
            >
              <div
                className={`flex items-center justify-between gap-3 ${
                  isExpanded ? 'max-w-4xl mx-auto w-full' : ''
                }`}
              >
                <div className="flex items-center gap-2 overflow-hidden">
                  <img
                    src={selectedImage}
                    alt="Ảnh đề bài toán"
                    className="w-10 h-10 object-cover rounded-xl border border-amber-300 shadow-sm shrink-0"
                  />
                  <span className="text-xs sm:text-sm font-bold text-amber-950 truncate">
                    Đã đính kèm ảnh đề bài 📸
                  </span>
                </div>
                <button
                  type="button"
                  data-testid="remove-image-preview-btn"
                  onClick={handleRemoveImage}
                  aria-label="Xóa ảnh đã chọn"
                  className="min-w-[32px] min-h-[32px] w-8 h-8 rounded-full bg-rose-500 hover:bg-rose-600 text-white flex items-center justify-center text-xs font-bold shadow-sm"
                >
                  ✕
                </button>
              </div>
            </div>
          )}

          {/* Listening Indicator Bar */}
          {isListening && (
            <div className="px-3 py-1.5 bg-rose-100 border-t border-rose-300 text-rose-900 text-xs font-bold animate-pulse shrink-0">
              <div
                className={`flex items-center justify-between ${
                  isExpanded ? 'max-w-4xl mx-auto w-full' : ''
                }`}
              >
                <span className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-rose-600 animate-ping inline-block" />
                  Đang lắng nghe bé nói đề bài...
                </span>
                <button
                  type="button"
                  onClick={handleToggleVoiceInput}
                  className="text-xs text-rose-700 underline font-extrabold hover:text-rose-900"
                >
                  Dừng lại
                </button>
              </div>
            </div>
          )}

          {/* Input & Action Bar */}
          <div className="p-2.5 sm:p-3 bg-white border-t-2 border-amber-200 shrink-0">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleSendMessage();
              }}
              className={`flex items-center gap-1.5 sm:gap-2 ${
                isExpanded ? 'max-w-4xl mx-auto w-full py-1' : ''
              }`}
            >
              {/* Hidden File Input for Camera / Photo selection */}
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                data-testid="tutor-file-input"
                className="hidden"
                onChange={handleImageSelect}
              />

              {/* Camera / Photo Button */}
              <button
                type="button"
                data-testid="tutor-camera-btn"
                onClick={() => fileInputRef.current?.click()}
                title="Chụp ảnh đề bài"
                aria-label="Chụp ảnh hoặc gửi ảnh đề bài"
                disabled={isLoading}
                className="min-w-[40px] min-h-[40px] sm:min-w-[44px] sm:min-h-[44px] w-10 h-10 sm:w-11 sm:h-11 rounded-2xl bg-amber-100 hover:bg-amber-200 text-amber-950 flex items-center justify-center text-lg sm:text-xl shadow-sm transition-transform active:scale-95 disabled:opacity-50 shrink-0"
              >
                📷
              </button>

              {/* Microphone Button */}
              <button
                type="button"
                data-testid="tutor-mic-btn"
                onClick={handleToggleVoiceInput}
                title={isListening ? 'Dừng thu âm' : 'Đọc đề bài bằng giọng nói'}
                aria-label={isListening ? 'Dừng thu âm' : 'Đọc đề bài bằng giọng nói'}
                disabled={isLoading}
                className={`min-w-[40px] min-h-[40px] sm:min-w-[44px] sm:min-h-[44px] w-10 h-10 sm:w-11 sm:h-11 rounded-2xl flex items-center justify-center text-lg sm:text-xl shadow-sm transition-all active:scale-95 disabled:opacity-50 shrink-0 ${
                  isListening
                    ? 'bg-rose-500 text-white animate-pulse ring-4 ring-rose-300'
                    : 'bg-yellow-100 hover:bg-yellow-200 text-amber-950'
                }`}
              >
                🎙️
              </button>

              {/* Text Input */}
              <input
                ref={inputRef}
                type="text"
                value={inputValue}
                onChange={(e) => setInputValue(e.target.value)}
                placeholder={isListening ? 'Đang nghe bé nói...' : 'Nhập đề bài toán lớp 3 hoặc đọc mic, gửi ảnh...'}
                disabled={isLoading}
                className={`flex-1 px-3 sm:px-4 rounded-2xl bg-slate-50 border-2 border-amber-200 focus:border-amber-400 focus:bg-white focus:outline-none text-slate-800 font-medium shadow-inner placeholder:text-slate-400 ${
                  isExpanded ? 'py-3 text-base sm:text-lg' : 'py-2 sm:py-2.5 text-sm sm:text-base'
                }`}
              />

              {/* Send Button */}
              <button
                type="submit"
                data-testid="tutor-send-btn"
                disabled={isLoading || (!inputValue.trim() && !selectedImage)}
                aria-label="Gửi câu hỏi"
                className="min-w-[44px] min-h-[44px] sm:min-w-[48px] sm:min-h-[48px] px-3 sm:px-4 py-2 sm:py-2.5 rounded-2xl bg-amber-500 hover:bg-amber-600 disabled:opacity-50 text-white font-black text-lg shadow-md transition-all active:scale-95 flex items-center justify-center shrink-0"
              >
                🚀
              </button>
            </form>
          </div>
        </div>
      )}
    </>
  );
};

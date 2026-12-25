import { useState, useCallback, useRef, useEffect } from 'react';
import { generateSuperSparkVoice, SPARK_EXECUTIVE_VOICE_PROFILE } from '../services/geminiService';
import { resolveProviderKey } from '../services/runtime/AIProviderOrchestrator';
import type { AIProviderId } from '../domain/types';
import { createSpeakAbortGate } from '../services/chat/speakGate';

export interface VoiceMessage {
  role: 'user' | 'model';
  text: string;
  isFinal: boolean;
}

export function useXaiRealtime() {
  const [isRecording, setIsRecording] = useState(false);
  const [status, setStatus] = useState<'idle' | 'connecting' | 'connected' | 'recording' | 'error'>('idle');
  const [transcript, setTranscript] = useState<VoiceMessage[]>([]);
  const [currentText, setCurrentText] = useState('');
  
  const recognitionRef = useRef<any>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const voicesRef = useRef<SpeechSynthesisVoice[]>([]);
  // Gate for in-flight speakText synthesis: stopSpeaking (mute, close,
  // Stop, leaving the conversation, unmount) invalidates its token and
  // aborts the provider chain, so silenced synthesis neither plays nor
  // keeps spending provider work behind the next reply. A newer
  // speakText likewise aborts the older one still synthesising.
  const speakGateRef = useRef(createSpeakAbortGate());

  // Pre-fetch and cache available Web Speech voices
  useEffect(() => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      const loadVoices = () => {
        const v = window.speechSynthesis.getVoices();
        if (v && v.length > 0) {
          voicesRef.current = v;
        }
      };
      loadVoices();
      if (window.speechSynthesis.onvoiceschanged !== undefined) {
        window.speechSynthesis.onvoiceschanged = loadVoices;
      }
    }
  }, []);

  /**
   * Stop any ongoing speech or audio immediately
   */
  const stopSpeaking = useCallback(() => {
    speakGateRef.current.stop();
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
      audioRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  }, []);

  // Initialize SpeechRecognition if available
  useEffect(() => {
    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (SpeechRecognition) {
      try {
        const recognition = new SpeechRecognition();
        recognition.continuous = true;
        recognition.interimResults = true;
        recognition.lang = 'en-US';

        recognition.onstart = () => {
          setIsRecording(true);
          setStatus('recording');
        };

        recognition.onresult = (event: any) => {
          let interimTranscript = '';
          let finalTranscript = '';

          for (let i = event.resultIndex; i < event.results.length; ++i) {
            if (event.results[i].isFinal) {
              finalTranscript += event.results[i][0].transcript;
            } else {
              interimTranscript += event.results[i][0].transcript;
            }
          }

          const combinedText = finalTranscript || interimTranscript;
          setCurrentText(combinedText);

          if (combinedText.trim()) {
            setTranscript([
              {
                role: 'user',
                text: combinedText.trim(),
                isFinal: !!finalTranscript,
              },
            ]);
          }
        };

        recognition.onerror = (err: any) => {
          console.warn('[VoiceNote] Speech recognition event note:', err?.error);
          if (err?.error !== 'no-speech') {
            setStatus('error');
          }
        };

        recognition.onend = () => {
          setIsRecording(false);
          setStatus('idle');
        };

        recognitionRef.current = recognition;
      } catch (e) {
        console.warn('[VoiceNote] SpeechRecognition init failed:', e);
      }
    }
  }, []);

  // Unmount is a silence intent too: sign-out, a user/workspace key
  // remount or navigating away must not leave recognition running,
  // audio playing, or pending synthesis able to start afterwards.
  useEffect(() => {
    return () => {
      stopSpeaking();
      if (recognitionRef.current) {
        try {
          recognitionRef.current.onstart = null;
          recognitionRef.current.onresult = null;
          recognitionRef.current.onerror = null;
          recognitionRef.current.onend = null;
          recognitionRef.current.stop();
        } catch (e) {
          // ignore
        }
        recognitionRef.current = null;
      }
    };
  }, [stopSpeaking]);

  const connect = useCallback(async () => {
    setStatus('connecting');
    setCurrentText('');
    setTranscript([]);

    if (recognitionRef.current) {
      try {
        recognitionRef.current.start();
      } catch (e) {
        // Handle if already started
        setIsRecording(true);
        setStatus('recording');
      }
    } else {
      // Fallback recording state if SpeechRecognition not present in environment
      setIsRecording(true);
      setStatus('recording');
    }
  }, []);

  const disconnect = useCallback(() => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch (e) {
        // ignore
      }
    }
    setIsRecording(false);
    setStatus('idle');
  }, []);

  /**
   * Speak response using Executive Provider-Native TTS (OpenAI "coral" / Gemini "Aoede")
   * Autoplay-safe for iOS and desktop browsers. NEVER falls back to browser speechSynthesis.
   */
  const speakText = useCallback(async (text: string, isMuted: boolean = false, providerId?: AIProviderId) => {
    // If muted or empty text, stop any active audio and exit
    if (isMuted || !text) {
      stopSpeaking();
      return;
    }

    // Stop any currently playing audio before starting new speech. This
    // also aborts any older pending synthesis; begin() then captures a
    // fresh token and abort signal for this call, so a later stop (or
    // newer call) wins and cuts this synthesis off at the provider.
    stopSpeaking();
    const { token: speakToken, signal: speakSignal } = speakGateRef.current.begin();

    // Clean text for speech synthesis (strip markdown headers, bold symbols, bullet dashes)
    const spokenText = text
      .replace(/^#+\s*/gm, '')
      .replace(/\*\*/g, '')
      .replace(/^[-*•]\s+/gm, '')
      .replace(/```[\s\S]*?```/g, '')
      .trim();

    if (!spokenText) return;

    // Provider-Native Premium TTS Execution (OpenAI 'coral' / Gemini 'Aoede')
    try {
      const audioUri = await generateSuperSparkVoice(spokenText, providerId, { superSparkChat: true, signal: speakSignal });
      if (audioUri && speakGateRef.current.isCurrent(speakToken)) {
        const audio = new Audio(audioUri);
        audioRef.current = audio;
        await audio.play().catch((playErr) => {
          // Autoplay blocked by browser policy without user gesture (e.g. iOS)
          console.log('[SuperSparkVoice] Autoplay deferred until user gesture / speaker tap:', playErr?.message || playErr);
        });
        return;
      }
    } catch (e) {
      console.warn('[SuperSparkVoice] Provider-native audio notice:', e);
    }
  }, [stopSpeaking]);

  return {
    isRecording,
    status,
    transcript,
    currentText,
    connect,
    disconnect,
    speakText,
    stopSpeaking,
  };
}

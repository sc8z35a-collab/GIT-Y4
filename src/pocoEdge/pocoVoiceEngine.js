/**
 * POCO F7 — Real-Time Japanese Voice Command Recognition (STT) + Multi-Character Full-Voice TTS
 *
 * Lets the player literally SPEAK to their smart NPCs ("アイラ、ここにきて！みんな一緒について来い！")
 * using POCO F7's onboard mic & speech recognizer, and plays back CPU #5 (Qwen2.5-14B/32B) replies
 * with distinct Japanese vocal profiles (Partner アイラ vs Citizen Leaders vs Tactical Alerts).
 */

const VOICE_PROFILES = {
  partner: { pitch: 1.16, rate: 1.08, volume: 0.96 },
  citizen: { pitch: 0.92, rate: 1.02, volume: 0.88 },
  alert:   { pitch: 1.00, rate: 1.15, volume: 1.00 },
};

export function createPocoVoiceEngine(callbacks = {}) {
  const SpeechRec = typeof window !== 'undefined'
    ? (window.SpeechRecognition || window.webkitSpeechRecognition || null)
    : null;
  const hasTts = typeof window !== 'undefined' && 'speechSynthesis' in window;

  let recognition = null;
  let listening = false;
  let ttsEnabled = true;
  let lastSpokenLine = '';
  let lastSpokenAt = 0;
  let jpVoice = null;

  function pickJapaneseVoice() {
    if (!hasTts) return null;
    const voices = window.speechSynthesis.getVoices() || [];
    const jp = voices.filter((v) => /ja[-_]?JP/i.test(v.lang || ''));
    if (jp.length === 0) return null;
    // Prefer natural Google / neural female voice on Android/Chrome
    return jp.find((v) => /google|natural|haruka|nanami|kyoko/i.test(v.name || '')) || jp[0];
  }

  if (hasTts) {
    jpVoice = pickJapaneseVoice();
    if (typeof window.speechSynthesis.onvoiceschanged !== 'undefined') {
      window.speechSynthesis.onvoiceschanged = () => { jpVoice = pickJapaneseVoice(); };
    }
  }

  function speak(textJp, speaker = 'partner') {
    const clean = String(textJp || '')
      .replace(/[⚡🌧️🌙🔥🚨💥🐻🐺🐾🦌🏹🥕🚐💃😱😴👀🚄🛸🏠🌾🏪🚑💧🔭🗺️🌊🎁🤝✨🛡️⚔️🔄✈️🔔🚧🏨🍻📸⭐🔧🆘🚙🗣️🔍📓🎯🧠📡💨🌲🪨🏔️🎵💪🌟🧭⛺🏃🛑🚶]/g, '')
      .trim();
    if (!clean || !ttsEnabled || !hasTts || listening) return false;
    const now = performance.now();
    if (clean === lastSpokenLine && (now - lastSpokenAt) < 6000) return false;
    lastSpokenLine = clean;
    lastSpokenAt = now;

    try {
      window.speechSynthesis.cancel();
      const utt = new SpeechSynthesisUtterance(clean.slice(0, 140));
      utt.lang = 'ja-JP';
      if (!jpVoice) jpVoice = pickJapaneseVoice();
      if (jpVoice) utt.voice = jpVoice;
      const prof = VOICE_PROFILES[speaker] || VOICE_PROFILES.partner;
      utt.pitch = prof.pitch;
      utt.rate = prof.rate;
      utt.volume = prof.volume;
      window.speechSynthesis.speak(utt);
      return true;
    } catch {
      return false;
    }
  }

  function stopSpeaking() {
    if (hasTts) {
      try { window.speechSynthesis.cancel(); } catch { /* ignore */ }
    }
  }

  function startListening() {
    if (!SpeechRec) {
      if (typeof callbacks.onError === 'function') callbacks.onError('このブラウザは音声認識(Web Speech API)に未対応です（Chrome推奨）');
      return false;
    }
    if (listening) return true;
    stopSpeaking();

    try {
      recognition = new SpeechRec();
      recognition.lang = 'ja-JP';
      recognition.interimResults = true;
      recognition.continuous = false;
      recognition.maxAlternatives = 1;

      recognition.onstart = () => {
        listening = true;
        if (typeof callbacks.onListeningChange === 'function') callbacks.onListeningChange(true);
      };
      recognition.onresult = (ev) => {
        let interim = '';
        let finalText = '';
        for (let i = ev.resultIndex; i < ev.results.length; i++) {
          const r = ev.results[i];
          if (r.isFinal) finalText += r[0].transcript;
          else interim += r[0].transcript;
        }
        if (interim && typeof callbacks.onInterim === 'function') callbacks.onInterim(interim.trim());
        if (finalText.trim() && typeof callbacks.onFinalCommand === 'function') {
          callbacks.onFinalCommand(finalText.trim());
        }
      };
      recognition.onerror = (ev) => {
        listening = false;
        if (typeof callbacks.onListeningChange === 'function') callbacks.onListeningChange(false);
        if (ev.error !== 'no-speech' && ev.error !== 'aborted' && typeof callbacks.onError === 'function') {
          callbacks.onError(`音声認識エラー: ${ev.error}`);
        }
      };
      recognition.onend = () => {
        listening = false;
        if (typeof callbacks.onListeningChange === 'function') callbacks.onListeningChange(false);
      };
      recognition.start();
      return true;
    } catch (err) {
      listening = false;
      if (typeof callbacks.onError === 'function') callbacks.onError(String(err?.message || err));
      return false;
    }
  }

  function stopListening() {
    if (recognition && listening) {
      try { recognition.stop(); } catch { /* ignore */ }
    }
    listening = false;
    if (typeof callbacks.onListeningChange === 'function') callbacks.onListeningChange(false);
  }

  function toggleListening() {
    if (listening) { stopListening(); return false; }
    return startListening();
  }

  function setTtsEnabled(on) {
    ttsEnabled = Boolean(on);
    if (!ttsEnabled) stopSpeaking();
    return ttsEnabled;
  }

  function getStats() {
    return {
      sttSupported: Boolean(SpeechRec),
      ttsSupported: Boolean(hasTts),
      listening,
      ttsEnabled,
      voiceName: jpVoice ? jpVoice.name : 'ja-JP',
    };
  }

  function dispose() {
    stopListening();
    stopSpeaking();
  }

  return {
    startListening,
    stopListening,
    toggleListening,
    speak,
    stopSpeaking,
    setTtsEnabled,
    getStats,
    dispose,
  };
}

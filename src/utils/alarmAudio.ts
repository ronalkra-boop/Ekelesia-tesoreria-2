import { AlarmToneId } from '../types/treasury';

export const ALARM_TONES: { id: AlarmToneId; label: string; description: string }[] = [
  {
    id: 'campana',
    label: 'Campana de Alerta',
    description: 'Acorde armónico tipo campana claro y distinguible',
  },
  {
    id: 'alarma_clasica',
    label: 'Alarma Clásica',
    description: 'Tono rítmico de alarma de despertador de alta atención',
  },
  {
    id: 'pulso_suave',
    label: 'Pulso Suave',
    description: 'Recordatorio melódico suave y repetitivo',
  },
];

let sharedAudioCtx: AudioContext | null = null;
let alarmLoopInterval: number | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  if (!sharedAudioCtx) {
    sharedAudioCtx = new AudioCtx();
  }
  return sharedAudioCtx;
}

/**
 * Unlocks Web Audio API on first user gesture so scheduled alarms can ring reliably on desktop & mobile.
 */
export function unlockAudioContext(): void {
  try {
    const ctx = getAudioContext();
    if (ctx && ctx.state === 'suspended') {
      void ctx.resume();
    }
  } catch {
    // Ignore audio context errors on restricted devices
  }
}

/**
 * Plays a single synthesized alarm cycle. Returns true if audio context is actively running.
 */
export async function playAlarmBurst(tone: AlarmToneId = 'campana'): Promise<boolean> {
  try {
    const ctx = getAudioContext();
    if (!ctx) return false;
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
    if (ctx.state !== 'running') return false;

    const now = ctx.currentTime;

    const scheduleNote = (
      freq: number,
      startOffset: number,
      duration: number,
      type: OscillatorType,
      peakGain: number
    ) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now + startOffset);

      gain.gain.setValueAtTime(0.0001, now + startOffset);
      gain.gain.exponentialRampToValueAtTime(peakGain, now + startOffset + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + startOffset + duration);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(now + startOffset);
      osc.stop(now + startOffset + duration + 0.03);
    };

    if (tone === 'alarma_clasica') {
      // Classic 4-beep alarm cadence (like a phone alarm)
      scheduleNote(880, 0.0, 0.14, 'square', 0.18);
      scheduleNote(880, 0.19, 0.14, 'square', 0.18);
      scheduleNote(880, 0.38, 0.14, 'square', 0.18);
      scheduleNote(1046.5, 0.58, 0.24, 'square', 0.2);
    } else if (tone === 'pulso_suave') {
      // Soft two-step rising chime
      scheduleNote(523.25, 0.0, 0.32, 'sine', 0.22);
      scheduleNote(659.25, 0.26, 0.35, 'sine', 0.22);
      scheduleNote(783.99, 0.54, 0.45, 'sine', 0.2);
    } else {
      // 'campana' — bright harmonic bell chime
      scheduleNote(587.33, 0.0, 0.55, 'triangle', 0.28);
      scheduleNote(1174.66, 0.0, 0.4, 'sine', 0.14);
      scheduleNote(880, 0.28, 0.65, 'triangle', 0.28);
      scheduleNote(1760, 0.28, 0.45, 'sine', 0.12);
    }

    // Trigger subtle haptic vibration on mobile Android devices when supported and user has interacted
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      const userActivation = (navigator as Navigator & { userActivation?: { hasBeenActive?: boolean } })
        .userActivation;
      if (!userActivation || userActivation.hasBeenActive) {
        try {
          navigator.vibrate([260, 120, 260]);
        } catch {
          // Ignore vibrate failure
        }
      }
    }

    return true;
  } catch {
    return false;
  }
}

/**
 * Starts a repeating alarm loop (every 2.4 seconds) until stopAlarmLoop() is called.
 * Returns true if the first audio burst successfully played (false if blocked by browser autoplay policy).
 */
export async function startAlarmLoop(tone: AlarmToneId = 'campana'): Promise<boolean> {
  stopAlarmLoop();
  const played = await playAlarmBurst(tone);
  alarmLoopInterval = window.setInterval(() => {
    void playAlarmBurst(tone);
  }, 2400);
  return played;
}

/**
 * Stops any active repeating alarm loop and vibration.
 */
export function stopAlarmLoop(): void {
  const wasRunning = alarmLoopInterval !== null;
  if (alarmLoopInterval !== null) {
    window.clearInterval(alarmLoopInterval);
    alarmLoopInterval = null;
  }
  if (wasRunning && typeof navigator !== 'undefined' && 'vibrate' in navigator) {
    const userActivation = (navigator as Navigator & { userActivation?: { hasBeenActive?: boolean } })
      .userActivation;
    if (!userActivation || userActivation.hasBeenActive) {
      try {
        navigator.vibrate(0);
      } catch {
        // Ignore
      }
    }
  }
}

export type BrowserNotificationState = 'unsupported' | 'default' | 'granted' | 'denied';

export function getBrowserNotificationState(): BrowserNotificationState {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return Notification.permission as BrowserNotificationState;
}

export async function requestBrowserNotificationPermission(): Promise<BrowserNotificationState> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  try {
    const result = await Notification.requestPermission();
    return result as BrowserNotificationState;
  } catch {
    return Notification.permission as BrowserNotificationState;
  }
}

/**
 * Sends a system notification via Service Worker (for mobile PWA support) with fallback to Notification constructor.
 */
export async function sendSystemNotification(title: string, body: string, tag?: string): Promise<boolean> {
  if (typeof window === 'undefined' || !('Notification' in window)) return false;
  if (Notification.permission !== 'granted') return false;

  const options: NotificationOptions = {
    body,
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    tag: tag || 'ekklesia-obligation-alarm',
    requireInteraction: true,
  };

  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg && 'showNotification' in reg) {
        await reg.showNotification(title, options);
        return true;
      }
    }
    new Notification(title, options);
    return true;
  } catch {
    return false;
  }
}

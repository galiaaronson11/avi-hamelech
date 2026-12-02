class StudioSoundEngine {
  private ctx: AudioContext | null = null;
  private enabled = false;

  setEnabled(value: boolean) {
    this.enabled = value;
    if (value && !this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (value && this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  /** Soft organic skin-contact bounce pop */
  playHopBounce(energy = 1) {
    if (!this.enabled || !this.ctx) return;
    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';

    const baseFreq = 125 + energy * 45;
    osc.frequency.setValueAtTime(baseFreq * 1.4, now);
    osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.65, now + 0.09);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.14 * Math.min(1, energy), now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);

    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.12);
  }

  /** Subtle warm ink-settle sound when the lamp sticks back onto the skin */
  playStickSettle() {
    if (!this.enabled || !this.ctx) return;
    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(160, now);
    osc.frequency.exponentialRampToValueAtTime(88, now + 0.14);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.16, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);

    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.16);
  }

  /** Crisp mechanical lamp switch click + warm filament bloom */
  playLampSwitchOn() {
    if (!this.enabled || !this.ctx) return;
    const now = this.ctx.currentTime;

    // 1. Short crisp mechanical click burst
    const bufferSize = Math.floor(this.ctx.sampleRate * 0.035);
    const noiseBuffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufferSize * 0.18));
    }

    const noise = this.ctx.createBufferSource();
    noise.buffer = noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(2400, now);
    filter.Q.setValueAtTime(1.8, now);

    const clickGain = this.ctx.createGain();
    clickGain.gain.setValueAtTime(0.28, now);
    clickGain.gain.exponentialRampToValueAtTime(0.001, now + 0.035);

    noise.connect(filter);
    filter.connect(clickGain);
    clickGain.connect(this.ctx.destination);
    noise.start(now);

    // 2. Gentle warm filament glow chord
    const warmOsc = this.ctx.createOscillator();
    const warmGain = this.ctx.createGain();
    warmOsc.type = 'sine';
    warmOsc.frequency.setValueAtTime(440, now + 0.02);
    warmOsc.frequency.exponentialRampToValueAtTime(587.33, now + 0.32);

    warmGain.gain.setValueAtTime(0.001, now + 0.02);
    warmGain.gain.linearRampToValueAtTime(0.055, now + 0.12);
    warmGain.gain.exponentialRampToValueAtTime(0.001, now + 0.75);

    warmOsc.connect(warmGain);
    warmGain.connect(this.ctx.destination);
    warmOsc.start(now + 0.02);
    warmOsc.stop(now + 0.78);
  }
}

export const soundEngine = new StudioSoundEngine();

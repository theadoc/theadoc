// Short synthesized cues, so the view needs no audio files.

/** @type {AudioContext | undefined} */
let context;

/** @param {Array<[number, number, number]>} notes frequency in Hz, start and length in seconds @param {OscillatorType} [type] @param {number} [volume] */
function play(notes, type = 'triangle', volume = 0.18) {
  try {
    context ??= new AudioContext();
    if (context.state === 'suspended') void context.resume();
  } catch {
    return;
  }
  const now = context.currentTime;
  for (const [frequency, start, length] of notes) {
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = type;
    oscillator.frequency.value = frequency;
    gain.gain.setValueAtTime(0, now + start);
    gain.gain.linearRampToValueAtTime(volume, now + start + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.001, now + start + length);
    oscillator.connect(gain).connect(context.destination);
    oscillator.start(now + start);
    oscillator.stop(now + start + length + 0.02);
  }
}

/** @param {number[]} frequencies @param {number} step */
const arpeggio = (frequencies, step) => frequencies.map((/** @type {number} */ f, i) => /** @type {[number, number, number]} */ ([f, i * step, step * 2.5]));

export const sounds = {
  field: () => play([[880, 0, 0.12], [1320, 0.06, 0.16]]),
  matrix: () => play(arpeggio([523, 659, 784, 1047], 0.07)),
  wrong: () => play([[196, 0, 0.18], [185, 0.09, 0.22]], 'sawtooth', 0.08),
  /** @param {number} level 0 to 3, one per milestone */
  milestone: level => play(arpeggio([523, 659, 784, 1047, 1319, 1568, 2093].slice(0, 4 + level), 0.08)),
};

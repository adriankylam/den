// Howl's own sounds (made for Howl by tools/sounds.py, not copied from anywhere). The iPhone
// plays the copy bundled in the Dogear app (ios/Dogear/Sounds/<name>.wav); the web page plays
// public/sounds/<name>.wav as a preview. "vibrate" is a silent file: iOS vibrates but plays
// nothing. "none" sends no sound at all.
export const SOUNDS = {
  howl: 'Howl',
  bark: 'Bark',
  yip: 'Yip',
  chime: 'Chime',
  ping: 'Ping',
  pop: 'Pop',
  tick: 'Tick',
  bell: 'Bell',
  rise: 'Rise',
  fall: 'Fall',
  knock: 'Knock',
  ripple: 'Ripple',
  whistle: 'Whistle',
  echo: 'Echo',
  siren: 'Siren (long)',
  alarm: 'Alarm (long)',
  patrol: 'Patrol (long)',
  vibrate: 'Vibrate only',
  none: 'None (silent)',
};

export const isSound = (name) => Object.prototype.hasOwnProperty.call(SOUNDS, name);

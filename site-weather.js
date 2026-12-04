export const KINDS = [
  { id: 'clear', icon: '☀️', label: 'Quang', chance: 55, rain: 0, wind: 0, dim: 0, fall: 8, streak: .2, bolt: 0 },
  { id: 'overcast', icon: '☁️', label: 'Âm u', chance: 15, rain: 0, wind: .1, dim: .38, fall: 8, streak: .2, bolt: 0 },
  { id: 'drizzle', icon: '🌦️', label: 'Mưa phùn', chance: 10, rain: .16, wind: .08, dim: .36, fall: 4.5, streak: .14, bolt: 0 },
  { id: 'rain', icon: '🌧️', label: 'Mưa vừa', chance: 9, rain: .42, wind: .2, dim: .5, fall: 8, streak: .3, bolt: 0 },
  { id: 'heavy', icon: '⛈️', label: 'Mưa to', chance: 6, rain: .76, wind: .36, dim: .66, fall: 10.5, streak: .46, bolt: 0 },
  { id: 'thunder', icon: '🌩️', label: 'Giông', chance: 4, rain: .82, wind: .5, dim: .76, fall: 11, streak: .5, bolt: 1 },
  { id: 'storm', icon: '🌀', label: 'Bão', chance: 1, rain: 1, wind: 1, dim: .84, fall: 12, streak: .6, bolt: 1 },
];
export const kindOf = id => KINDS.find(k => k.id === id);

export const SPELL = 5 * 60e3;
const TOTAL = KINDS.reduce((sum, k) => sum + k.chance, 0);

function hash(n) {
  let h = Math.imul(n ^ 0x5bd1e995, 2246822507);
  h = Math.imul(h ^ h >>> 13, 3266489909);
  h = Math.imul(h ^ h >>> 16, 668265263);
  return ((h ^ h >>> 15) >>> 0) / 4294967296;
}
export function rollSpell(spell) {
  let roll = hash(spell) * TOTAL;
  return KINDS.find(k => (roll -= k.chance) < 0) || KINDS[0];
}
export const weatherAt = now => rollSpell(Math.floor(now / SPELL));

const EASED = ['rain', 'wind', 'dim', 'fall', 'streak'];
export function easeWeather(current, target, k) {
  for (const key of EASED) current[key] += (target[key] - current[key]) * k;
  current.bolt = target.bolt;
  return current;
}

const SOAK = 25, DRY = 150;
export function stepWet(wet, rain, dt) {
  const full = Math.min(1, rain * 2);
  return full > wet ? Math.min(full, wet + rain * dt / SOAK) : Math.max(full, wet - dt / DRY);
}
export function wetAt(now) {
  const step = 5;
  let wet = 0;
  for (let t = (Math.floor(now / SPELL) - 2) * SPELL; t < now; t += step * 1000) wet = stepWet(wet, weatherAt(t).rain, step);
  return wet;
}

export const strikeGap = (kind, rnd = Math.random) => 6 + rnd() * (kind.wind > .8 ? 8 : 14);

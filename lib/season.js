// The Christmas look: a holly garland, a star and a light snowfall pattern on the
// home page, Christmas greetings, and a card for the season's services. The
// national admin chooses it in Global Settings: automatic (1 December to
// 6 January, Epiphany), on, or off.

const CHOICES = ['auto', 'christmas', 'off'];

// Ghana keeps UTC, so the calendar date in UTC is the date people are living.
function inChristmasSeason(now = new Date()) {
  const month = now.getUTCMonth();
  const day = now.getUTCDate();
  return (month === 11) || (month === 0 && day <= 6);
}

const cleanChoice = (value) => (CHOICES.includes(value) ? value : 'auto');

// What the app shows right now: 'christmas', or '' for the everyday look.
function activeSeason(choice, now = new Date()) {
  const c = cleanChoice(choice);
  if (c === 'off') return '';
  if (c === 'christmas') return 'christmas';
  return inChristmasSeason(now) ? 'christmas' : '';
}

module.exports = { CHOICES, cleanChoice, activeSeason, inChristmasSeason };

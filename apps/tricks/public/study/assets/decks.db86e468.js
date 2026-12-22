/* Built-in decks. Their cards never change id, so progress survives updates. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.StudyDecks = factory();
})(this, function () {
  'use strict';

  function pairs(id, list) {
    return list.map(function (p, i) {
      var c = { id: id + i, front: p[0], back: p[1] };
      if (p[2]) c.hint = p[2];
      return c;
    });
  }

  var capitals = [
    ['Argentina', 'Buenos Aires'], ['Australia', 'Canberra'], ['Austria', 'Vienna'], ['Bangladesh', 'Dhaka'],
    ['Belgium', 'Brussels'], ['Brazil', 'Brasília'], ['Canada', 'Ottawa'], ['Chile', 'Santiago'],
    ['China', 'Beijing'], ['Colombia', 'Bogotá'], ['Croatia', 'Zagreb'], ['Cuba', 'Havana'],
    ['Czechia', 'Prague'], ['Denmark', 'Copenhagen'], ['Egypt', 'Cairo'], ['Ethiopia', 'Addis Ababa'],
    ['Fiji', 'Suva'], ['Finland', 'Helsinki'], ['France', 'Paris'], ['Germany', 'Berlin'],
    ['Ghana', 'Accra'], ['Greece', 'Athens'], ['Hungary', 'Budapest'], ['Iceland', 'Reykjavík'],
    ['India', 'New Delhi'], ['Indonesia', 'Jakarta'], ['Iran', 'Tehran'], ['Iraq', 'Baghdad'],
    ['Ireland', 'Dublin'], ['Italy', 'Rome'], ['Japan', 'Tokyo'], ['Kazakhstan', 'Astana'],
    ['Kenya', 'Nairobi'], ['Malaysia', 'Kuala Lumpur'], ['Mexico', 'Mexico City'], ['Mongolia', 'Ulaanbaatar'],
    ['Morocco', 'Rabat'], ['Myanmar', 'Naypyidaw'], ['Nepal', 'Kathmandu'], ['Netherlands', 'Amsterdam'],
    ['New Zealand', 'Wellington'], ['Nigeria', 'Abuja'], ['Norway', 'Oslo'], ['Pakistan', 'Islamabad'],
    ['Papua New Guinea', 'Port Moresby'], ['Peru', 'Lima'], ['Philippines', 'Manila'], ['Poland', 'Warsaw'],
    ['Portugal', 'Lisbon'], ['Russia', 'Moscow'], ['Saudi Arabia', 'Riyadh'], ['Singapore', 'Singapore'],
    ['South Africa', 'Pretoria; Cape Town; Bloemfontein', 'Three capitals: executive, legislative, judicial'],
    ['South Korea', 'Seoul'], ['Spain', 'Madrid'], ['Sweden', 'Stockholm'], ['Switzerland', 'Bern'],
    ['Thailand', 'Bangkok'], ['Turkey', 'Ankara'], ['Ukraine', 'Kyiv'], ['United Kingdom', 'London'],
    ['United States', 'Washington, D.C.'], ['Vietnam', 'Hanoi']
  ];

  var elements = [
    ['H', 'Hydrogen', '1'], ['He', 'Helium', '2'], ['Li', 'Lithium', '3'], ['Be', 'Beryllium', '4'],
    ['B', 'Boron', '5'], ['C', 'Carbon', '6'], ['N', 'Nitrogen', '7'], ['O', 'Oxygen', '8'],
    ['F', 'Fluorine', '9'], ['Ne', 'Neon', '10'], ['Na', 'Sodium', '11'], ['Mg', 'Magnesium', '12'],
    ['Al', 'Aluminium / Aluminum', '13'], ['Si', 'Silicon', '14'], ['P', 'Phosphorus', '15'], ['S', 'Sulfur / Sulphur', '16'],
    ['Cl', 'Chlorine', '17'], ['Ar', 'Argon', '18'], ['K', 'Potassium', '19'], ['Ca', 'Calcium', '20'],
    ['Sc', 'Scandium', '21'], ['Ti', 'Titanium', '22'], ['V', 'Vanadium', '23'], ['Cr', 'Chromium', '24'],
    ['Mn', 'Manganese', '25'], ['Fe', 'Iron', '26'], ['Co', 'Cobalt', '27'], ['Ni', 'Nickel', '28'],
    ['Cu', 'Copper', '29'], ['Zn', 'Zinc', '30'], ['Ga', 'Gallium', '31'], ['Ge', 'Germanium', '32'],
    ['As', 'Arsenic', '33'], ['Se', 'Selenium', '34'], ['Br', 'Bromine', '35'], ['Kr', 'Krypton', '36'],
    ['Ag', 'Silver', '47'], ['Sn', 'Tin', '50'], ['I', 'Iodine', '53'], ['Xe', 'Xenon', '54'],
    ['W', 'Tungsten', '74'], ['Pt', 'Platinum', '78'], ['Au', 'Gold', '79'], ['Hg', 'Mercury', '80'],
    ['Pb', 'Lead', '82'], ['Rn', 'Radon', '86'], ['Ra', 'Radium', '88'], ['U', 'Uranium', '92']
  ];

  var times = [];
  for (var a = 2; a <= 12; a++) for (var b = a; b <= 12; b++) times.push([a + ' × ' + b, String(a * b)]);

  var spanish = [
    ['hola', 'hello'], ['adiós', 'goodbye'], ['por favor', 'please'], ['gracias', 'thank you / thanks'],
    ['sí', 'yes'], ['perdón', 'sorry / excuse me'], ['buenos días', 'good morning'], ['buenas noches', 'good night / good evening'],
    ['agua', 'water'], ['pan', 'bread'], ['leche', 'milk'], ['café', 'coffee'],
    ['casa', 'house / home'], ['perro', 'dog'], ['gato', 'cat'], ['libro', 'book'],
    ['amigo', 'friend'], ['familia', 'family'], ['ciudad', 'city'], ['calle', 'street'],
    ['tiempo', 'time / weather'], ['día', 'day'], ['noche', 'night'], ['semana', 'week'],
    ['año', 'year'], ['hoy', 'today'], ['mañana', 'tomorrow / morning'], ['ayer', 'yesterday'],
    ['ahora', 'now'], ['siempre', 'always'], ['nunca', 'never'], ['grande', 'big / large'],
    ['pequeño', 'small / little'], ['bueno', 'good'], ['malo', 'bad'], ['nuevo', 'new'],
    ['viejo', 'old'], ['rojo', 'red'], ['azul', 'blue'], ['verde', 'green'],
    ['blanco', 'white'], ['negro', 'black'], ['comer', 'to eat'], ['beber', 'to drink'],
    ['hablar', 'to speak / to talk'], ['vivir', 'to live'], ['ir', 'to go'],
    ['ser', 'to be', 'Permanent traits: soy alto'], ['estar', 'to be', 'States and places: estoy cansado']
  ];

  var shortcuts = [
    ['Copy', 'Ctrl+C'], ['Paste', 'Ctrl+V'], ['Cut', 'Ctrl+X'], ['Undo', 'Ctrl+Z'],
    ['Redo', 'Ctrl+Y / Ctrl+Shift+Z'], ['Select all', 'Ctrl+A'], ['Save', 'Ctrl+S'], ['Find on the page', 'Ctrl+F'],
    ['Print', 'Ctrl+P'], ['Bold', 'Ctrl+B'], ['Italic', 'Ctrl+I'], ['Underline', 'Ctrl+U'],
    ['New browser tab', 'Ctrl+T'], ['Close the tab', 'Ctrl+W'], ['Reopen the last closed tab', 'Ctrl+Shift+T'],
    ['Next tab', 'Ctrl+Tab'], ['Jump to the address bar', 'Ctrl+L'], ['Reload the page', 'Ctrl+R / F5'],
    ['New private window (Chrome)', 'Ctrl+Shift+N'], ['Delete the previous word', 'Ctrl+Backspace'],
    ['Switch between apps', 'Alt+Tab'], ['Lock the screen (Windows)', 'Win+L'], ['Show the desktop (Windows)', 'Win+D'],
    ['Snip part of the screen (Windows)', 'Win+Shift+S'], ['Task Manager (Windows)', 'Ctrl+Shift+Esc'],
    ['Rename a file (Windows)', 'F2'], ['Spotlight search (Mac)', 'Cmd+Space'], ['Screenshot an area (Mac)', 'Cmd+Shift+4'],
    ['Quit the app (Mac)', 'Cmd+Q']
  ];

  var morse = [
    ['A', '.-'], ['B', '-...'], ['C', '-.-.'], ['D', '-..'], ['E', '.'], ['F', '..-.'], ['G', '--.'],
    ['H', '....'], ['I', '..'], ['J', '.---'], ['K', '-.-'], ['L', '.-..'], ['M', '--'], ['N', '-.'],
    ['O', '---'], ['P', '.--.'], ['Q', '--.-'], ['R', '.-.'], ['S', '...'], ['T', '-'], ['U', '..-'],
    ['V', '...-'], ['W', '.--'], ['X', '-..-'], ['Y', '-.--'], ['Z', '--..'],
    ['0', '-----'], ['1', '.----'], ['2', '..---'], ['3', '...--'], ['4', '....-'],
    ['5', '.....'], ['6', '-....'], ['7', '--...'], ['8', '---..'], ['9', '----.']
  ];

  return [
    { id: 'b-capitals', builtin: true, name: 'World capitals', color: 'blue', icon: 'globe',
      desc: 'Capital cities of 63 countries.', ask: ['What is the capital of', 'Which country has this capital?'], cards: pairs('cap', capitals) },
    { id: 'b-elements', builtin: true, name: 'Chemical elements', color: 'teal', icon: 'flask',
      desc: 'Symbols for the first 36 elements plus well-known heavier ones.', ask: ['Which element is', 'What is the symbol for'], cards: pairs('el', elements) },
    { id: 'b-times', builtin: true, name: 'Times tables', color: 'amber', icon: 'grid',
      desc: 'Every product from 2 × 2 to 12 × 12.', ask: ['', ''], cards: pairs('tt', times) },
    { id: 'b-spanish', builtin: true, name: 'Spanish basics', color: 'coral', icon: 'chat',
      desc: '49 everyday words and phrases.', ask: ['What does this mean?', 'How do you say it in Spanish?'], cards: pairs('es', spanish) },
    { id: 'b-shortcuts', builtin: true, name: 'Keyboard shortcuts', color: 'violet', icon: 'key',
      desc: 'Windows and Linux keys. On a Mac, Cmd usually stands in for Ctrl.', ask: ['Which keys?', 'What does this do?'], cards: pairs('kb', shortcuts) },
    { id: 'b-morse', builtin: true, name: 'Morse code', color: 'slate', icon: 'wave', mono: true,
      desc: 'Letters A to Z and digits 0 to 9.', ask: ['Morse for', 'Which character is this?'], cards: pairs('mo', morse) }
  ];
});

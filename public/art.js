// Simple drawings for items without a photo. The shape comes from the name, the colour from the item.
const COLORS = { navy: '#3b4f74', blue: '#5b82a6', green: '#5d8c6b', amber: '#c98a2b', red: '#a9483f', tan: '#b08660', brown: '#8a6244', gray: '#8b9092', grey: '#8b9092', white: '#b9c7c6', cream: '#d9c78f', gold: '#c6a042', brass: '#c6a042', silver: '#aab4bc', oak: '#b58a55', walnut: '#7b543a', black: '#3c4043', pink: '#c98a93', yellow: '#d9b542', purple: '#7d668f', orange: '#c5763a' };
const SHAPES = [
  [/dress|gown|skirt/, '<path d="M26 10l6 6 6-6 7 5-5 10-2-1 10 30H16l10-30-2 1-5-10z"/><path class="l" d="M26 28h12"/>'],
  [/jacket|coat|shirt|sweater|cardigan|blouse|vest/, '<path d="M23 11l9 8 9-8 12 7-2 34-7-1-1-22v23H21V29l-1 22-7 1-2-34z"/><path class="l" d="M32 19v33"/>'],
  [/cap|hat|bonnet/, '<path d="M13 39c0-14 9-22 20-22s18 8 18 19l5 6c-6 3-14 2-22-1-7-2-14-2-21-2z"/><path class="l" d="M32 17v22"/>'],
  [/goblet|wine|cup|glasses/, '<path d="M13 16h16c0 10-2 17-7 18v13h7v4H13v-4h7V34c-5-1-7-8-7-18zM36 22h15c0 9-2 14-6 15v10h6v4H36v-4h6V37c-4-1-6-6-6-15z"/>'],
  [/pitcher|jug|teapot|creamer/, '<path d="M19 13h22l6-3-4 9c4 6 7 12 7 19 0 9-5 15-10 16H24c-5-1-10-7-10-16 0-10 8-14 8-19z"/><path class="l" d="M47 26c10-1 10 17 0 17M20 36h26"/>'],
  [/vase|bottle|jar|decanter/, '<path d="M25 10h14l-3 12c7 4 11 10 11 18 0 6-3 11-7 14H24c-4-3-7-8-7-14 0-8 4-14 11-18z"/><path class="l" d="M19 36h26M20 44h24"/>'],
  [/mushroom lamp/, '<path d="M9 32c0-13 10-21 23-21s23 8 23 21zM28 32h8l3 18h-14zM20 50h24v4H20z"/>'],
  [/lamp|lantern|sconce/, '<path d="M20 11h24l8 21H12z"/><path d="M30 32h4v6c8 1 11 6 9 11-1 3-4 5-6 5H27c-2 0-5-2-6-5-2-5 1-10 9-11z"/>'],
  [/scarf|handkerchief|quilt|linen|tablecloth|blanket/, '<path d="M14 14h36v36H14z"/><path class="l" d="M20 20h24v24H20zM14 14l36 36"/>'],
  [/necklace|beads|pearls|chain|bracelet/, '<circle class="d" cx="14" cy="16" r="4"/><circle class="d" cx="16" cy="27" r="4"/><circle class="d" cx="21" cy="37" r="4"/><circle class="d" cx="30" cy="43" r="5"/><circle class="d" cx="41" cy="39" r="4"/><circle class="d" cx="47" cy="29" r="4"/><circle class="d" cx="50" cy="17" r="4"/>'],
  [/brooch|pin|earring|ring|jewel/, '<circle cx="32" cy="32" r="9"/><circle cx="32" cy="15" r="6"/><circle cx="32" cy="49" r="6"/><circle cx="15" cy="32" r="6"/><circle cx="49" cy="32" r="6"/><circle cx="20" cy="20" r="5"/><circle cx="44" cy="20" r="5"/><circle cx="20" cy="44" r="5"/><circle cx="44" cy="44" r="5"/><circle class="l" cx="32" cy="32" r="4"/>'],
  [/chair|stool|bench/, '<path d="M20 8h24v27h4v6h-3v15h-5V41H24v15h-5V41h-3v-6h4zM25 14v21h4V14zm10 0v21h4V14z"/>'],
  [/table|desk|dresser|cabinet|trunk|shelf/, '<path d="M9 18h46v7H9zM14 25h36v14H14zM15 39h5l-2 17h-4zM44 39h5l1 17h-4z"/><path class="l" d="M28 32h8"/>'],
  [/box|tin|canister|case|basket/, '<path d="M10 25c0-8 8-11 22-11s22 3 22 11v2H10zM12 29h40v23H12z"/><path class="l" d="M26 36h12"/>'],
];
const TAG = '<path d="M11 13h23l21 21-21 21-23-23z"/><circle class="l" cx="21" cy="23" r="4"/>';

export function art(item) {
  const name = item.name.toLowerCase();
  const words = `${item.color} ${item.material}`.toLowerCase();
  const fill = Object.entries(COLORS).find(([w]) => words.includes(w))?.[1] || '#7f9a9c';
  const shape = SHAPES.find(([re]) => re.test(name))?.[1] || TAG;
  return `<svg class="art" viewBox="0 0 64 64" aria-hidden="true" fill="${fill}">${shape}</svg>`;
}

// The made-up starting inventory. Also used for the printed sample labels.
// [name, description, size, color, material, era, source, cost, price, location, status, channel, days ago added, days ago listed/sold]
const ROWS = [
  ['Floral rayon day dress', 'Button front, tie belt, small repair inside left seam.', 'M', 'Navy floral', 'Rayon', '1940s', 'Estate sale', 9, 58, 'Rack A', 'Listed', 'Etsy', 21, 14],
  ['Suede fringe jacket', 'Soft brown suede with full fringe across the back.', 'L', 'Tan', 'Suede', '1970s', 'Thrift store', 18, 85, 'Rack A', 'In storage', '', 9, 0],
  ['Silk scarf, horse print', 'Hand-rolled edges, no pulls or stains.', '34 x 34 in', 'Red', 'Silk', '1960s', 'Yard sale', 2, 24, 'Drawer 2', 'Sold', 'eBay', 30, 6],
  ['Wool newsboy cap', 'Herringbone tweed, lining intact.', '7 1/4', 'Gray', 'Wool', '1950s', 'Flea market', 4, 22, 'Bin 3', 'In storage', '', 5, 0],
  ['Green pressed glass goblets (set of 4)', 'No chips or cracks.', '6 in tall', 'Green', 'Pressed glass', '1960s', 'Estate sale', 8, 36, 'Shelf B2', 'Listed', 'Shop booth', 18, 11],
  ['Amber glass pitcher', 'Thumbprint pattern, applied handle.', '9 in', 'Amber', 'Glass', '1970s', 'Thrift store', 5, 28, 'Shelf B2', 'In storage', '', 12, 0],
  ['Milk glass vase', 'Hobnail pattern.', '8 in', 'White', 'Milk glass', '1950s', 'Yard sale', 1.5, 18, 'Shelf B1', 'Sold', 'Shop booth', 40, 2],
  ['Brass mushroom lamp', 'Rewired, works on all settings.', '14 in', 'Gold', 'Brass', '1970s', 'Auction', 22, 95, 'Garage shelf', 'Listed', 'Instagram', 16, 4],
  ['Ceramic table lamp with linen shade', 'Speckled glaze. Shade has a faint mark at the back.', '22 in', 'Blue', 'Ceramic', '1960s', 'Estate sale', 15, 68, 'Garage shelf', 'In storage', '', 3, 0],
  ['Rhinestone brooch', 'All stones present, safety clasp.', '2 in', 'Silver', 'Rhinestone', '1950s', 'Flea market', 3, 26, 'Jewelry box', 'Listed', 'Etsy', 25, 19],
  ['Amber bead necklace', 'Graduated beads, restrung.', '22 in', 'Amber', 'Glass bead', '1930s', 'Estate sale', 6, 32, 'Jewelry box', 'In storage', '', 8, 0],
  ['Oak side chair', 'Sturdy joints, seat recaned.', '34 in high', 'Oak', 'Oak and cane', '1920s', 'Auction', 20, 75, 'Garage', 'In storage', '', 27, 0],
  ['Small walnut side table', 'One drawer, light surface wear.', '18 x 18 x 24 in', 'Walnut', 'Walnut', '1960s', 'Curbside find', 0, 60, 'Garage', 'Sold', 'Instagram', 33, 9],
  ['Enamel bread box', 'Hinged lid, a few chips at the corners.', '16 in wide', 'Cream', 'Enameled steel', '1940s', 'Yard sale', 7, 42, 'Shelf B1', 'In storage', '', 1, 0],
];

const DAY = 86_400_000;
export const day = (ms) => new Date(ms).toISOString().slice(0, 10);

export function sampleItems(now) {
  return ROWS.map(([name, description, size, color, material, era, source, cost, price, location, status, channel, added, moved], i) => {
    const addedAt = now - added * DAY - (14 - i) * 600_000;
    const history = [{ at: addedAt, text: 'Added' }];
    const movedAt = now - moved * DAY - (14 - i) * 420_000;
    if (status !== 'In storage') history.push({ at: movedAt, text: `${status === 'Sold' ? 'Sold on' : 'Listed on'} ${channel}`.replace('on Shop booth', 'at the shop booth') });
    return { n: i + 1, name, description, size, color, material, era, source, cost, price, location, status, channel, date: status === 'In storage' ? '' : day(movedAt), history, photo: 0 };
  });
}

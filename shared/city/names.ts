// Names for the city: shops, streets and places. All original; written like the locals would say them.

export const SHOP_NAMES = [
  "Bob's Discount Lawyers", "Donut Disturb", "Pizza Pizzazz", "Llama Laundromat", "Bank of Mattress", "Taco 'Bout It",
  "Wok This Way", "Nacho Average Store", "Brew-ha-ha Coffee", "Socks & Regret", "Waffle Shuffle",
  "Tax Advice (Probably)", "Gym & Tonic", "Mattress Mountain", "Insurance Maybe", "Hot Dog Hotline",
  "Bubble Tea Trouble", "Copy Shop Copy Shop", "Loans Loans Loans", "Big Hat Emporium", "Moustache Museum",
  "Juice Is Loose", "Nail It Salon", "Fried Everything", "Rent-a-Goat", "Open 24/7 Sometimes", "Psychic (Closed)",
  "Discount Dentist", "Cheap Wigs", "Clown College", "Lamps & Lamps", "Second Hand First Rate", "Knit Wits",
  "The Velvet Painting Gallery", "Pet Rocks Unlimited", "Spoons R Us", "Vacuum Sales (Sucks)", "Tattoos & Apologies",
];
export const STRIP_NAMES = ["Golden Goose Inn", "Cash Cactus", "Neon Noodle Hotel", "The Lucky Sock", "Slot Canyon", "Buffet Royale", "Dice Dice Baby", "Club Maybe", "The Jackpotted Plant", "Motel Snooze-a-Lot"];
export const TOWER_NAMES = ["MEGACORP-ISH", "SYNERGY PLAZA", "VERY TALL BLDG", "BIGBANK TOWER", "INSURANCE INC", "SHINY THINGS LTD", "PAPERCLIP HQ", "MEETINGS 4 EVER", "CIRCLE BACK CO", "LEVERAGE LLC"];
export const WAREHOUSE_NAMES = ["Crate Expectations", "Boxes & More Boxes", "Rust Bros Scrap", "Forklift Paradise", "Industrial Feelings Co", "Pallet Town Storage", "Wet Rope Shipping", "Barnacle Freight"];
export const BEACH_NAMES = ["Crabby Shack", "Surf & Smirk", "Sandy Snacks", "Ice Cream Dream", "Shell Shocked", "Kiss Me Squid"];

/** Street name pools per district: [first words, endings]. Names are made by walking both lists. */
export const STREETS: Record<string, [string[], string[]]> = {
  downtown: [["Ledger", "Margin", "Dividend", "Escrow", "Payroll", "Invoice", "Memo", "Overtime", "Quarterly", "Synergy", "Stapler", "Cubicle", "Spreadsheet", "Expense", "Deadline", "Bonus"], ["St", "Ave", "Pl"]],
  oldtown: [["Crooked", "Cobble", "Tinker", "Chimney", "Lantern", "Thimble", "Gaslight", "Barrel", "Bellrope", "Mildew", "Clocktower", "Ha'penny", "Old Mint", "Wonky", "Ragbone", "Candlewick", "Tallow", "Cooper", "Saddler", "Wheelwright", "Soot", "Puddle", "Pickpocket", "Gin"], ["Alley", "St", "Row", "Ln"]],
  suburb: [["Maple", "Birch", "Elm", "Willow", "Juniper", "Hickory", "Aspen", "Cedar", "Magnolia", "Dogwood", "Laurel", "Poplar", "Sycamore", "Chestnut", "Hazel", "Linden", "Rowan", "Alder", "Cypress", "Spruce", "Daisy", "Tulip", "Clover", "Primrose", "Lawnmower", "Sprinkler", "Picket", "Barbecue"], ["Ct", "Dr", "Ln", "Way", "Cres"]],
  hills: [["Vista", "Summit", "Overlook", "Butler", "Gatehouse", "Snooty", "Monocle", "Caviar", "Yacht", "Highview", "Topiary", "Champagne", "Old Money", "Trust Fund"], ["Dr", "Rd", "Heights", "Ct"]],
  outskirts: [["Dust", "Coyote", "Rattlesnake", "Scrub", "Cactus", "Rusty", "Gravel", "Buzzard", "Lonesome", "Mirage"], ["Rd", "Trail", "Track"]],
  industrial: [["Forklift", "Crate", "Pallet", "Rivet", "Gasket", "Bollard", "Anchor", "Barnacle", "Winch", "Ballast"], ["St", "Rd", "Way"]],
};

/** Place names per kind, used in order. */
export const PLACE_NAMES: Record<string, string[]> = {
  convenience: ["Quick Stop & Stare", "Open Most Hours", "The Corner Corner", "Grab N Dash", "Milk & Regret", "Lotto & Lettuce", "Pop Inn", "Snack Attack Mart"],
  gun: ["Bang For Your Buck", "Lock, Stock & Bargains", "Trigger Happy Hour"],
  clothes: ["Threads of Fortune", "Dressed to Kill Time", "Wear It Again, Sam"],
  shoes: ["Shoe-nami", "Heel Thyself"],
  diner: ["The Greasy Spoonful", "Eggs-istential Diner", "Hash Brown Town"],
  bar: ["The Last Chip", "Bust Bar", "Dead Man's Hand Tavern"],
  jeweller: ["Bling Thing Jewellers"],
  barber: ["Hairway to Heaven", "Mullet Over"],
  bank: ["Bank of Lucky (Old Town)", "Bank of Lucky (Seaside)"],
  spray: ["Spray It Ain't So", "Respray Away", "Coat of Many Colours"],
  chop: ["Totally Normal Garage"],
  realestate: ["Home Sweet Loan Realty"],
  sharkOffice: ["Sal's Friendly Loans"],
};

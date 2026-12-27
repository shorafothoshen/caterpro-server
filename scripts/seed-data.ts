import type {
  CategoryDoc,
  MenuItem,
  PackageDoc,
} from "../src/types/databaseCollectionsTypes.js";

// Seed data mirrors the client demo data so the live site looks the
// same as the design preview. Package ids are readable slugs, which
// also lets the CaterPro Assistant cards match client package ids.

const img = (id: string, w = 1200) =>
  `https://images.unsplash.com/${id}?q=80&w=${w}&auto=format&fit=crop`;

const BANQUET = img("photo-1511795409834-ef04bbd61622", 1400);
const DESSERT = img("photo-1551024506-0bccd828d307", 800);
const TABLE = img("photo-1414235077428-338989a2e8c0");

export const seedCategories: Omit<CategoryDoc, "createdAt" | "updatedAt">[] = [
  { _id: "wedding", name: "Wedding", slug: "wedding", description: "Grand celebrations with royal menus and full service.", image: img("photo-1519225421980-715cb0215aed") },
  { _id: "corporate", name: "Corporate", slug: "corporate", description: "Meetings, conferences and office lunches, on time.", image: img("photo-1540575467063-178a50c2df87") },
  { _id: "birthday", name: "Birthday", slug: "birthday", description: "Joyful tables, cakes and crowd-pleasing menus.", image: img("photo-1530103862676-de8c9debad1d") },
  { _id: "outdoor", name: "Outdoor", slug: "outdoor", description: "Garden parties, picnics and live grill counters.", image: img("photo-1464366400600-7168b8af9bc3") },
  { _id: "family", name: "Family", slug: "family", description: "Homely Bengali favourites served family-style.", image: img("photo-1606787366850-de6330128bfc") },
];

function menuItems(): MenuItem[] {
  return [
    { name: "Jali Kebab", description: "Charcoal-grilled minced beef kebab with net pattern", foodCategory: "Appetizer" },
    { name: "Chicken Shashlik", description: "Smoky chicken, capsicum and onion skewers", foodCategory: "Appetizer" },
    { name: "Chicken Biryani", description: "Fragrant basmati layered with tender chicken, saffron and fried onion", foodCategory: "Main Course" },
    { name: "Beef Rezala", description: "Slow-cooked beef in creamy white gravy with mace and yoghurt", foodCategory: "Main Course" },
    { name: "Mutton Kacchi", description: "Traditional Dhaka-style kacchi with aloo bukhara and aromatic rice", foodCategory: "Main Course" },
    { name: "Mixed Vegetables", description: "Seasonal vegetables cooked home-style", foodCategory: "Main Course" },
    { name: "Firni", description: "Chilled rice pudding in earthen bowl with pistachio", foodCategory: "Dessert" },
    { name: "Sweet Yoghurt", description: "Traditional mishti doi", foodCategory: "Dessert" },
    { name: "Borhani", description: "Spiced yoghurt drink with mint and black pepper", foodCategory: "Beverage" },
    { name: "Welcome Drink", description: "Seasonal fruit welcome drink", foodCategory: "Beverage" },
  ];
}

const descriptions: Record<string, string> = {
  Wedding: "Fragrant biryani, slow-cooked rezala, live kebab counter and royal desserts, served by a professional team.",
  Corporate: "Balanced, on-time lunch service with grilled items, fresh salads and soft drinks for busy teams.",
  Birthday: "Chicken biryani, kebab, cake, firni and a welcome drink - a complete celebration table.",
  Outdoor: "Live grill counters and generous platters, set up beautifully under the open sky.",
  Family: "Homely Bengali favourites with generous portions, served warm and family-style.",
};

type SeedRow = [string, string, string, number, number, string, string, string, number, number, boolean];

// id, name, category, pricePerPerson, minGuests, photo, managerName,
// businessName, rating, totalReviews, isFeatured
const rows: SeedRow[] = [
  ["royal-wedding-feast", "Royal Wedding Feast", "Wedding", 650, 100, "photo-1589302168068-964664d93dc0", "Rafiqul Islam", "Dhaka Royal Catering", 4.9, 128, true],
  ["grand-wedding-buffet", "Grand Wedding Buffet", "Wedding", 850, 200, "photo-1511795409834-ef04bbd61622", "Sharmin Sultana", "Grand Banquet House", 4.8, 96, true],
  ["classic-walima-menu", "Classic Walima Menu", "Wedding", 550, 100, "photo-1631515243349-e0cb75fb8d3a", "Nasrin Akter", "Bengal Heritage Catering", 4.7, 74, false],
  ["premium-reception-dinner", "Premium Reception Dinner", "Wedding", 1100, 150, "photo-1414235077428-338989a2e8c0", "Tanvir Ahmed", "Sultan's Table", 5.0, 61, false],
  ["corporate-lunch-classic", "Corporate Lunch Classic", "Corporate", 550, 50, "photo-1555939594-58d7cb561ad1", "Tanvir Ahmed", "Sultan's Table", 4.8, 86, true],
  ["office-lunch-express", "Office Lunch Express", "Corporate", 380, 30, "photo-1540189549336-e6e99c629fe0", "Nasrin Akter", "Bengal Heritage Catering", 4.6, 112, false],
  ["conference-banquet", "Conference Banquet", "Corporate", 750, 100, "photo-1540575467063-178a50c2df87", "Rafiqul Islam", "Dhaka Royal Catering", 4.9, 58, false],
  ["sweet-celebration-menu", "Sweet Celebration Menu", "Birthday", 450, 50, "photo-1464349095431-e9a21285b5f3", "Nasrin Akter", "Bengal Heritage Catering", 4.9, 74, true],
  ["birthday-celebration-table", "Birthday Celebration Table", "Birthday", 500, 50, "photo-1530103862676-de8c9debad1d", "Sharmin Sultana", "Grand Banquet House", 4.8, 69, false],
  ["kids-party-platter", "Kids Party Platter", "Birthday", 350, 30, "photo-1565299624946-b28f40a0ae38", "Sharmin Sultana", "Grand Banquet House", 4.7, 83, false],
  ["outdoor-bbq-grill", "Outdoor BBQ & Grill", "Outdoor", 700, 80, "photo-1555939594-58d7cb561ad1", "Tanvir Ahmed", "Sultan's Table", 4.8, 57, true],
  ["garden-party-feast", "Garden Party Feast", "Outdoor", 600, 60, "photo-1464366400600-7168b8af9bc3", "Rafiqul Islam", "Dhaka Royal Catering", 4.7, 44, false],
  ["picnic-basket-menu", "Picnic Basket Menu", "Outdoor", 420, 40, "photo-1476224203421-9ac39bcb3327", "Nasrin Akter", "Bengal Heritage Catering", 4.6, 39, false],
  ["family-feast-classic", "Family Feast Classic", "Family", 500, 30, "photo-1606491956689-2ea866880c84", "Nasrin Akter", "Bengal Heritage Catering", 4.9, 91, true],
  ["bengali-heritage-thali", "Bengali Heritage Thali", "Family", 400, 20, "photo-1585937421612-70a008356fbe", "Sharmin Sultana", "Grand Banquet House", 4.8, 67, false],
  ["eid-gathering-menu", "Eid Gathering Menu", "Family", 580, 50, "photo-1563379091339-03b21ab4a4f8", "Rafiqul Islam", "Dhaka Royal Catering", 4.9, 78, false],
  ["sultans-kacchi-kebab", "Sultan's Kacchi & Kebab", "Wedding", 720, 100, "photo-1567188040759-fb8a883dc6d8", "Tanvir Ahmed", "Sultan's Table", 4.9, 104, false],
  ["premium-pulao-set", "Premium Pulao Set", "Family", 480, 40, "photo-1596797038530-2c107229654b", "Rafiqul Islam", "Dhaka Royal Catering", 4.7, 52, false],
];

const locations = ["Dhanmondi, Dhaka", "Gulshan, Dhaka", "Uttara, Dhaka", "Mirpur, Dhaka"];

// Seeded packages belong to the placeholder manager "seed-manager"
// unless SEED_MANAGER_ID is set in the server .env to a real manager
// user id (see seed.ts and the README). A real manager account will
// not see bookings for placeholder-owned packages.
export const SEED_MANAGER_ID = "seed-manager";

export function buildSeedPackages(now: Date, managerId: string = SEED_MANAGER_ID): PackageDoc[] {
  return rows.map(
    ([id, name, category, price, minGuests, photo, managerName, businessName, rating, totalReviews, isFeatured], i) => ({
      _id: id,
      name,
      description: descriptions[category],
      category,
      image: img(photo),
      images: [img(photo), BANQUET, DESSERT, TABLE],
      pricePerPerson: price,
      minGuests,
      menuItems: menuItems(),
      managerId,
      managerName,
      businessName,
      location: locations[i % locations.length],
      rating,
      totalReviews,
      totalBookings: 40 + i * 13,
      isFeatured,
      isAvailable: true,
      isVisible: true,
      additionalInfo:
        "Includes serving staff, buffet setup, crockery and on-time delivery within Dhaka city.",
      createdAt: now,
      updatedAt: now,
    })
  );
}

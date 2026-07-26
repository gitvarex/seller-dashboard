import 'dotenv/config';
import path from 'node:path';
import { PrismaBetterSqlite3 } from '@prisma/adapter-better-sqlite3';
import { PrismaClient } from '../src/generated/prisma/client';
import { estimateFees } from '../src/lib/money';
import type { Marketplace } from '../src/lib/enums';

/**
 * Demo data so the dashboard has something to draw on a fresh clone.
 * Run with `npm run db:seed`. Safe to re-run: it clears the tables it owns.
 */

const raw = process.env.DATABASE_URL ?? 'file:./prisma/dev.db';
const url = raw.startsWith('file:') && !path.isAbsolute(raw.slice(5))
  ? `file:${path.join(process.cwd(), raw.slice(5))}`
  : raw;

const prisma = new PrismaClient({ adapter: new PrismaBetterSqlite3({ url }) });

const DAY = 24 * 60 * 60 * 1000;
const daysAgo = (n: number) => new Date(Date.now() - n * DAY);

interface SeedItem {
  sku: string;
  title: string;
  brand: string;
  category: string;
  condition: string;
  costBasis: number;
  listPrice: number;
  sourceName: string;
  boughtDaysAgo: number;
  weightOz: number;
  keywords: string[];
  itemSpecifics: Record<string, string>;
  description: string;
  comps: { median: number; low: number; high: number; sold: number; active: number };
  /** Present when the item has sold. */
  sale?: {
    marketplace: Marketplace;
    price: number;
    shippingCharged: number;
    shippingCost: number;
    daysAgo: number;
  };
  listings: { marketplace: Marketplace; status: string }[];
}

const ITEMS: SeedItem[] = [
  {
    sku: 'SD-1001',
    title: 'Nike Air Max 90 Essential White/Grey Mens Size 10.5 Running Shoes',
    brand: 'Nike',
    category: 'Athletic Shoes',
    condition: 'USED_EXCELLENT',
    costBasis: 18,
    listPrice: 74.99,
    sourceName: 'Goodwill on 5th',
    boughtDaysAgo: 62,
    weightOz: 38,
    keywords: ['air max', 'nike', 'running shoes', 'mens 10.5', 'white grey'],
    itemSpecifics: { Brand: 'Nike', 'US Shoe Size': '10.5', Color: 'White/Grey', Style: 'Air Max 90' },
    description:
      'Nike Air Max 90 Essential in white and grey. Light creasing on the toe box, outsoles show minimal wear, all Air units intact. No box.',
    comps: { median: 72, low: 45, high: 110, sold: 34, active: 61 },
    sale: { marketplace: 'EBAY', price: 74.99, shippingCharged: 0, shippingCost: 9.85, daysAgo: 41 },
    listings: [{ marketplace: 'EBAY', status: 'SOLD' }],
  },
  {
    sku: 'SD-1002',
    title: 'Vintage Pyrex Spring Blossom Green Cinderella Mixing Bowl 441 1.5qt',
    brand: 'Pyrex',
    category: 'Kitchen Glassware',
    condition: 'USED_GOOD',
    costBasis: 4,
    listPrice: 38,
    sourceName: 'Estate sale — Maple Ave',
    boughtDaysAgo: 55,
    weightOz: 26,
    keywords: ['pyrex', 'spring blossom', 'crazy daisy', 'cinderella bowl', 'vintage kitchen'],
    itemSpecifics: { Brand: 'Pyrex', Pattern: 'Spring Blossom Green', Model: '441', Capacity: '1.5 qt' },
    description:
      'Vintage Pyrex 441 Cinderella bowl in the Spring Blossom Green (Crazy Daisy) pattern. Pattern is bright with no fading. Light utensil marks inside, no chips or cracks.',
    comps: { median: 34, low: 18, high: 55, sold: 22, active: 40 },
    sale: { marketplace: 'MERCARI', price: 36, shippingCharged: 0, shippingCost: 11.2, daysAgo: 28 },
    listings: [{ marketplace: 'MERCARI', status: 'SOLD' }, { marketplace: 'EBAY', status: 'ENDED' }],
  },
  {
    sku: 'SD-1003',
    title: "Patagonia Better Sweater 1/4 Zip Fleece Pullover Mens Large Navy",
    brand: 'Patagonia',
    category: "Men's Sweaters",
    condition: 'USED_EXCELLENT',
    costBasis: 12,
    listPrice: 68,
    sourceName: 'Savers',
    boughtDaysAgo: 34,
    weightOz: 22,
    keywords: ['patagonia', 'better sweater', 'quarter zip', 'fleece', 'navy', 'mens large'],
    itemSpecifics: { Brand: 'Patagonia', Size: 'L', Color: 'Navy', Material: 'Polyester Fleece' },
    description:
      'Patagonia Better Sweater 1/4 zip in navy, size Large. No pilling, no stains, zipper runs smooth. Interior tag fully legible.',
    comps: { median: 65, low: 42, high: 89, sold: 48, active: 52 },
    sale: { marketplace: 'EBAY', price: 68, shippingCharged: 6.5, shippingCost: 8.4, daysAgo: 12 },
    listings: [{ marketplace: 'EBAY', status: 'SOLD' }],
  },
  {
    sku: 'SD-1004',
    title: 'Sony WH-1000XM4 Wireless Noise Cancelling Headphones Black w/ Case',
    brand: 'Sony',
    category: 'Headphones',
    condition: 'USED_GOOD',
    costBasis: 85,
    listPrice: 168,
    sourceName: 'Facebook Marketplace lot',
    boughtDaysAgo: 21,
    weightOz: 34,
    keywords: ['sony', 'wh-1000xm4', 'noise cancelling', 'bluetooth headphones', 'anc'],
    itemSpecifics: { Brand: 'Sony', Model: 'WH-1000XM4', Color: 'Black', Connectivity: 'Bluetooth' },
    description:
      'Sony WH-1000XM4 over-ear ANC headphones in black. Includes original hard case and USB-C cable. Earpads show light wear; ANC and Bluetooth pairing both tested working.',
    comps: { median: 172, low: 130, high: 215, sold: 91, active: 120 },
    listings: [
      { marketplace: 'EBAY', status: 'ACTIVE' },
      { marketplace: 'MERCARI', status: 'ACTIVE' },
      { marketplace: 'FACEBOOK', status: 'DRAFT' },
    ],
  },
  {
    sku: 'SD-1005',
    title: 'Le Creuset Signature Enameled Cast Iron 5.5qt Round Dutch Oven Flame Orange',
    brand: 'Le Creuset',
    category: 'Cookware',
    condition: 'USED_GOOD',
    costBasis: 40,
    listPrice: 219,
    sourceName: 'Estate sale — Maple Ave',
    boughtDaysAgo: 18,
    weightOz: 187,
    keywords: ['le creuset', 'dutch oven', 'cast iron', 'flame orange', '5.5 qt'],
    itemSpecifics: { Brand: 'Le Creuset', Capacity: '5.5 qt', Color: 'Flame', Material: 'Enameled Cast Iron' },
    description:
      'Le Creuset 5.5qt round Dutch oven in Flame. Enamel interior has normal cooking discoloration, no chips or cracks. Lid seats flush. Heavy — ships in a double-walled box.',
    comps: { median: 205, low: 150, high: 280, sold: 27, active: 33 },
    listings: [
      { marketplace: 'EBAY', status: 'ACTIVE' },
      { marketplace: 'FACEBOOK', status: 'ACTIVE' },
    ],
  },
  {
    sku: 'SD-1006',
    title: 'Nintendo Game Boy Color Atomic Purple Handheld Console CGB-001 Tested',
    brand: 'Nintendo',
    category: 'Retro Consoles',
    condition: 'USED_GOOD',
    costBasis: 22,
    listPrice: 96,
    sourceName: 'Flea market — Sunday lot',
    boughtDaysAgo: 14,
    weightOz: 12,
    keywords: ['game boy color', 'atomic purple', 'nintendo', 'cgb-001', 'retro gaming'],
    itemSpecifics: { Brand: 'Nintendo', Platform: 'Game Boy Color', Color: 'Atomic Purple', Model: 'CGB-001' },
    description:
      'Game Boy Color in Atomic Purple. Screen is bright with no dead pixels, all buttons responsive, battery contacts clean. Tested with a cartridge — boots and plays.',
    comps: { median: 92, low: 60, high: 135, sold: 55, active: 78 },
    listings: [{ marketplace: 'EBAY', status: 'ACTIVE' }],
  },
  {
    sku: 'SD-1007',
    title: 'Carhartt Detroit Jacket Blanket Lined Duck Canvas Mens XL Brown J001',
    brand: 'Carhartt',
    category: "Men's Coats & Jackets",
    condition: 'USED_GOOD',
    costBasis: 15,
    listPrice: 89,
    sourceName: 'Goodwill on 5th',
    boughtDaysAgo: 9,
    weightOz: 64,
    keywords: ['carhartt', 'detroit jacket', 'blanket lined', 'duck canvas', 'workwear'],
    itemSpecifics: { Brand: 'Carhartt', Size: 'XL', Color: 'Brown', Style: 'J001 Detroit' },
    description:
      'Carhartt J001 Detroit jacket in brown duck, blanket lined. Broken-in fade at the cuffs and elbows, corduroy collar intact, all snaps functional. No rips or repairs.',
    comps: { median: 84, low: 55, high: 145, sold: 39, active: 47 },
    listings: [
      { marketplace: 'EBAY', status: 'ACTIVE' },
      { marketplace: 'MERCARI', status: 'ACTIVE' },
    ],
  },
  {
    sku: 'SD-1008',
    title: 'Fujifilm Instax Mini 9 Instant Camera Ice Blue with Strap — Untested',
    brand: 'Fujifilm',
    category: 'Instant Cameras',
    condition: 'USED_FAIR',
    costBasis: 6,
    listPrice: 32,
    sourceName: 'Savers',
    boughtDaysAgo: 5,
    weightOz: 16,
    keywords: ['instax mini 9', 'fujifilm', 'instant camera', 'ice blue', 'polaroid'],
    itemSpecifics: { Brand: 'Fujifilm', Model: 'Instax Mini 9', Color: 'Ice Blue', Type: 'Instant Camera' },
    description:
      'Fujifilm Instax Mini 9 in Ice Blue with wrist strap. Sold as-is and untested — no batteries or film on hand to verify. Body has light scuffs, lens is clear.',
    comps: { median: 30, low: 15, high: 48, sold: 18, active: 44 },
    listings: [],
  },
  {
    sku: 'SD-1009',
    title: 'Levi\'s 501 Original Fit Straight Leg Jeans Mens 34x32 Medium Stonewash',
    brand: "Levi's",
    category: "Men's Jeans",
    condition: 'USED_GOOD',
    costBasis: 8,
    listPrice: 44,
    sourceName: 'Goodwill on 5th',
    boughtDaysAgo: 47,
    weightOz: 28,
    keywords: ['levis 501', 'straight leg', 'button fly', 'stonewash', '34x32'],
    itemSpecifics: { Brand: "Levi's", Size: '34x32', Style: '501', Wash: 'Medium Stonewash' },
    description:
      "Levi's 501 button-fly jeans, 34x32, medium stonewash. Hems are clean, no blowouts at the crotch or knees. Measured flat: 17\" waist, 32\" inseam.",
    comps: { median: 41, low: 24, high: 68, sold: 63, active: 96 },
    sale: { marketplace: 'MERCARI', price: 42, shippingCharged: 0, shippingCost: 8.9, daysAgo: 33 },
    listings: [{ marketplace: 'MERCARI', status: 'SOLD' }],
  },
  {
    sku: 'SD-1010',
    title: 'KitchenAid Artisan 5qt Tilt-Head Stand Mixer Empire Red KSM150PS',
    brand: 'KitchenAid',
    category: 'Small Kitchen Appliances',
    condition: 'USED_GOOD',
    costBasis: 55,
    listPrice: 189,
    sourceName: 'Facebook Marketplace lot',
    boughtDaysAgo: 26,
    weightOz: 352,
    keywords: ['kitchenaid', 'artisan', 'stand mixer', 'empire red', 'ksm150ps'],
    itemSpecifics: { Brand: 'KitchenAid', Capacity: '5 qt', Color: 'Empire Red', Model: 'KSM150PS' },
    description:
      'KitchenAid Artisan tilt-head stand mixer in Empire Red. Includes flat beater, dough hook, and wire whip. All 10 speeds tested. Some paint chipping on the head near the hinge.',
    comps: { median: 196, low: 140, high: 260, sold: 44, active: 58 },
    sale: { marketplace: 'FACEBOOK', price: 185, shippingCharged: 0, shippingCost: 0, daysAgo: 6 },
    listings: [{ marketplace: 'FACEBOOK', status: 'SOLD' }],
  },
  {
    sku: 'SD-1011',
    title: 'Coach Willis Top Handle Bag Vintage British Tan Glovetanned Leather 9927',
    brand: 'Coach',
    category: "Women's Handbags",
    condition: 'USED_GOOD',
    costBasis: 25,
    listPrice: 145,
    sourceName: 'Estate sale — Maple Ave',
    boughtDaysAgo: 30,
    weightOz: 30,
    keywords: ['coach willis', 'vintage coach', 'british tan', 'glovetanned', 'crossbody'],
    itemSpecifics: { Brand: 'Coach', Style: 'Willis 9927', Color: 'British Tan', Material: 'Glovetanned Leather' },
    description:
      'Vintage Coach Willis 9927 in British Tan. Creed patch is legible with serial. Leather has a warm patina, turnlock is tight, strap is original and unworn at the holes.',
    comps: { median: 138, low: 85, high: 210, sold: 19, active: 26 },
    listings: [
      { marketplace: 'EBAY', status: 'ACTIVE' },
      { marketplace: 'MERCARI', status: 'ERROR' },
    ],
  },
  {
    sku: 'SD-1012',
    title: 'Dyson V8 Animal Cordless Stick Vacuum with Wall Dock and 3 Attachments',
    brand: 'Dyson',
    category: 'Vacuum Cleaners',
    condition: 'USED_GOOD',
    costBasis: 70,
    listPrice: 179,
    sourceName: 'Facebook Marketplace lot',
    boughtDaysAgo: 3,
    weightOz: 96,
    keywords: ['dyson v8', 'animal', 'cordless vacuum', 'stick vacuum', 'sv10'],
    itemSpecifics: { Brand: 'Dyson', Model: 'V8 Animal', Type: 'Cordless Stick', Color: 'Purple/Grey' },
    description:
      'Dyson V8 Animal cordless vacuum with wall dock, charger, and three attachments. Holds a charge for roughly 25 minutes on low. Filter washed, bin cleaned.',
    comps: { median: 168, low: 110, high: 230, sold: 72, active: 88 },
    listings: [],
  },
];

async function main() {
  console.log('Clearing existing data…');
  await prisma.transaction.deleteMany();
  await prisma.sale.deleteMany();
  await prisma.comp.deleteMany();
  await prisma.listing.deleteMany();
  await prisma.photo.deleteMany();
  await prisma.item.deleteMany();

  console.log(`Seeding ${ITEMS.length} items…`);

  for (const spec of ITEMS) {
    const sold = Boolean(spec.sale);
    const item = await prisma.item.create({
      data: {
        sku: spec.sku,
        title: spec.title,
        description: spec.description,
        brand: spec.brand,
        category: spec.category,
        condition: spec.condition,
        costBasis: spec.costBasis,
        purchaseDate: daysAgo(spec.boughtDaysAgo),
        sourceName: spec.sourceName,
        quantity: 1,
        quantitySold: sold ? 1 : 0,
        listPrice: spec.listPrice,
        weightOz: spec.weightOz,
        status: sold ? 'SOLD' : spec.listings.length > 0 ? 'ACTIVE' : 'DRAFT',
        keywords: spec.keywords,
        itemSpecifics: spec.itemSpecifics,
        aiModel: 'gemini-2.5-flash',
        aiGeneratedAt: daysAgo(spec.boughtDaysAgo),
        compsQuery: `${spec.brand} ${spec.category}`,
        compsMedianPrice: spec.comps.median,
        compsLowPrice: spec.comps.low,
        compsHighPrice: spec.comps.high,
        compsSoldCount: spec.comps.sold,
        compsActiveCount: spec.comps.active,
        compsSellThrough: spec.comps.sold / (spec.comps.sold + spec.comps.active),
        compsUpdatedAt: daysAgo(spec.boughtDaysAgo),
      },
    });

    // Inventory purchase always hits the ledger.
    await prisma.transaction.create({
      data: {
        date: daysAgo(spec.boughtDaysAgo),
        type: 'PURCHASE',
        amount: -spec.costBasis,
        description: `Bought ${spec.title.slice(0, 48)}…`,
        category: 'Inventory',
        itemId: item.id,
        origin: 'AUTO',
      },
    });

    // A handful of comps per item, scattered around the median.
    const compRows = Array.from({ length: 6 }, (_, i) => {
      const spread = (i - 2.5) / 2.5;
      const price = Math.max(
        1,
        Math.round((spec.comps.median + spread * (spec.comps.high - spec.comps.low) * 0.3) * 100) / 100,
      );
      const isSold = i % 2 === 0;
      return {
        itemId: item.id,
        marketplace: 'EBAY',
        title: `${spec.brand} ${spec.category} — comparable listing ${i + 1}`,
        price,
        shipping: isSold ? 0 : 7.95,
        condition: spec.condition,
        isSold,
        soldAt: isSold ? daysAgo(spec.boughtDaysAgo + i * 3) : null,
        url: 'https://www.ebay.com/sch/i.html',
        query: `${spec.brand} ${spec.category}`,
        fetchedAt: daysAgo(spec.boughtDaysAgo),
      };
    });
    await prisma.comp.createMany({ data: compRows });

    const listingIdByMarketplace = new Map<string, string>();
    for (const l of spec.listings) {
      const created = await prisma.listing.create({
        data: {
          itemId: item.id,
          marketplace: l.marketplace,
          status: l.status,
          price: spec.listPrice,
          quantity: 1,
          externalId: l.status === 'DRAFT' ? null : `${l.marketplace.toLowerCase()}-${spec.sku}`,
          externalUrl: l.status === 'DRAFT' ? null : 'https://example.com/listing',
          publishedAt: l.status === 'DRAFT' ? null : daysAgo(spec.boughtDaysAgo - 1),
          lastError:
            l.status === 'ERROR'
              ? 'Photo 3 rejected: image must be at least 500px on the longest side.'
              : null,
        },
      });
      listingIdByMarketplace.set(l.marketplace, created.id);
    }

    if (spec.sale) {
      const s = spec.sale;
      const gross = s.price + s.shippingCharged;
      const { marketplaceFees, paymentFees } = estimateFees(s.marketplace, gross);
      const soldAt = daysAgo(s.daysAgo);

      const sale = await prisma.sale.create({
        data: {
          itemId: item.id,
          listingId: listingIdByMarketplace.get(s.marketplace) ?? null,
          marketplace: s.marketplace,
          orderNumber: `${s.marketplace.slice(0, 3)}-${Math.floor(100000 + Math.random() * 899999)}`,
          quantity: 1,
          salePrice: s.price,
          shippingCharged: s.shippingCharged,
          taxCollected: Math.round(s.price * 0.07 * 100) / 100,
          marketplaceFees,
          paymentFees,
          shippingCost: s.shippingCost,
          costBasis: spec.costBasis,
          soldAt,
        },
      });

      // Ledger entries derived from the sale.
      const entries: { type: string; amount: number; description: string; category: string }[] = [
        { type: 'SALE', amount: s.price, description: `Sold ${spec.title.slice(0, 40)}…`, category: 'Revenue' },
      ];
      if (s.shippingCharged > 0) {
        entries.push({
          type: 'SHIPPING_INCOME',
          amount: s.shippingCharged,
          description: 'Shipping collected from buyer',
          category: 'Revenue',
        });
      }
      entries.push({
        type: 'FEE',
        amount: -(marketplaceFees + paymentFees),
        description: `${s.marketplace} selling & processing fees`,
        category: 'Fees',
      });
      if (s.shippingCost > 0) {
        entries.push({
          type: 'SHIPPING_COST',
          amount: -s.shippingCost,
          description: 'Postage & packaging',
          category: 'Shipping',
        });
      }

      await prisma.transaction.createMany({
        data: entries.map((e) => ({
          date: soldAt,
          type: e.type,
          amount: Math.round(e.amount * 100) / 100,
          description: e.description,
          category: e.category,
          marketplace: s.marketplace,
          itemId: item.id,
          saleId: sale.id,
          origin: 'AUTO',
        })),
      });
    }
  }

  // A few standalone business expenses so the ledger isn't purely item-driven.
  await prisma.transaction.createMany({
    data: [
      {
        date: daysAgo(30),
        type: 'EXPENSE',
        amount: -42.99,
        description: 'Shipping supplies — boxes, poly mailers, tape',
        category: 'Supplies',
        origin: 'MANUAL',
      },
      {
        date: daysAgo(30),
        type: 'EXPENSE',
        amount: -27.5,
        description: 'eBay Store subscription — Starter',
        category: 'Subscriptions',
        origin: 'MANUAL',
      },
      {
        date: daysAgo(15),
        type: 'EXPENSE',
        amount: -18,
        description: 'Thermal label roll (500ct)',
        category: 'Supplies',
        origin: 'MANUAL',
      },
      {
        date: daysAgo(2),
        type: 'EXPENSE',
        amount: -27.5,
        description: 'eBay Store subscription — Starter',
        category: 'Subscriptions',
        origin: 'MANUAL',
      },
    ],
  });

  const [items, listings, sales, txns] = await Promise.all([
    prisma.item.count(),
    prisma.listing.count(),
    prisma.sale.count(),
    prisma.transaction.count(),
  ]);
  console.log(`Done: ${items} items, ${listings} listings, ${sales} sales, ${txns} transactions.`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());

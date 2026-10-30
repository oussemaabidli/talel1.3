import { PrismaClient } from '@prisma/client';
import { assertDevelopmentSeedTarget } from '../src/config/database-target.js';

try {
  assertDevelopmentSeedTarget(process.env.DATABASE_URL, process.env.NODE_ENV);
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Seed target was rejected.');
  process.exit(2);
}

const governorates = [
  ['Tunis', 'Tunis'], ['Ariana', 'Ariana'], ['Ben Arous', 'Ben Arous'], ['Manouba', 'Manouba'],
  ['Nabeul', 'Nabeul'], ['Zaghouan', 'Zaghouan'], ['Bizerte', 'Bizerte'], ['Béja', 'Beja'],
  ['Jendouba', 'Jendouba'], ['Le Kef', 'Le Kef'], ['Siliana', 'Siliana'], ['Sousse', 'Sousse'],
  ['Monastir', 'Monastir'], ['Mahdia', 'Mahdia'], ['Sfax', 'Sfax'], ['Kairouan', 'Kairouan'],
  ['Kasserine', 'Kasserine'], ['Sidi Bouzid', 'Sidi Bouzid'], ['Gabès', 'Gabes'], ['Médenine', 'Medenine'],
  ['Tataouine', 'Tataouine'], ['Gafsa', 'Gafsa'], ['Tozeur', 'Tozeur'], ['Kébili', 'Kebili'],
] as const;

const categories = [
  { name: 'Brake System', icon: 'disc', description: 'Brake pads, rotors, calipers, and lines' },
  { name: 'Engine Parts', icon: 'cog', description: 'Engine components and accessories' },
  { name: 'Filters', icon: 'filter', description: 'Air, oil, fuel, and cabin filters' },
  { name: 'Suspension', icon: 'arrow-up-down', description: 'Shocks, struts, springs, and bushings' },
  { name: 'Electrical', icon: 'zap', description: 'Batteries, alternators, starters, sensors' },
  { name: 'Body Parts', icon: 'car', description: 'Bumpers, fenders, doors, mirrors' },
  { name: 'Lighting', icon: 'lightbulb', description: 'Headlights, taillights, signal lights' },
  { name: 'Cooling System', icon: 'thermometer', description: 'Radiators, water pumps, thermostats' },
  { name: 'Transmission', icon: 'settings', description: 'Clutches, gears, transmission parts' },
  { name: 'Exhaust System', icon: 'wind', description: 'Mufflers, catalytic converters, pipes' },
  { name: 'Interior Parts', icon: 'layout', description: 'Seats, trim, dashboard components' },
  { name: 'Steering', icon: 'circle', description: 'Power steering, rack, tie rods' },
] as const;

const prisma = new PrismaClient();
try {
  for (const [name, nameLatin] of governorates) {
    await prisma.governorate.upsert({ where: { name }, update: { nameLatin, isActive: true }, create: { name, nameLatin } });
  }
  for (const category of categories) {
    const normalizedName = category.name.normalize('NFKC').toLowerCase();
    await prisma.category.upsert({
      where: { normalizedName },
      update: { ...category, isActive: true },
      create: { ...category, normalizedName },
    });
  }
  console.log(`Seeded ${governorates.length} Tunisian governorates and ${categories.length} marketplace categories.`);
} catch (error) {
  console.error(`Reference-data seed failed: ${error instanceof Error ? error.name : 'UnknownError'}`);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}

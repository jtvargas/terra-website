export const base = import.meta.env.BASE_URL;
export const source = 'https://github.com/jtvargas/terra-website';
export const description = 'Terra is a relaxing island restoration strategy game for iPhone and iPad. Revive rivers, grow forests and bring wildlife back across five distinct biomes.';

export const faq = [
  ['What kind of game is Terra?', 'Terra is a nature strategy game. Spend leaves to place tools, restore soil and build habitats. There’s no timer, and you can undo a move until you finish the island.'],
  ['Which devices is Terra designed for?', 'Terra is in development for iPhone and iPad running iOS 26 or iPadOS 26 and later. It’s not yet available for public download.'],
  ['How does the Journey work?', 'Restore 74 landscapes across River Valley, Meandering Reach, Tidal Green, Cloud Forest and Frozen Bay. New monthly Journeys mix up the route. You can also restore a random island in free play.'],
  ['Can I play offline?', 'You can restore islands offline. A connection is needed for player registration, daily challenges, leaderboards and friends.'],
  ['What happens when I finish an island?', 'Revisit it in My Islands or choose it for your title screen. It keeps the season and time of day you finished it in. Complete a biome in one Journey to earn its regional stamp.'],
] as const;

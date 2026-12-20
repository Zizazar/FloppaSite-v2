export type Stack = { id: string; count: number; variant?: string };
type Slot = Stack | null;
type Input = string | string[];
export type Recipe = Stack & { name: string; width: number; inputs: Input[] };
export type Data = {
  items: Record<string, {
    title: string; index: number; max: number; durable?: boolean;
    rarity?: "uncommon" | "rare" | "epic"; attributes?: string[];
  }>;
  recipes: Recipe[];
  tags: Record<string, string[]>;
  special: string[];
};
export type Game = {
  slots: Slot[]; // 0–8 верстак, 9–35 инвентарь, 36–44 панель быстрого доступа
  hand: Slot;
  target: string;
  solved: boolean;
};

export const output = 45;
const range = (from: number, end: number) => Array.from({ length: end - from }, (_, i) => i + from);
const inventory = range(9, output);
const same = (a: Slot, b: Slot) => a?.id === b?.id && a?.variant === b?.variant;
const options = (data: Data, input: Input) =>
  Array.isArray(input) ? input : data.tags[input] ?? [input];

// Для неоднозначных тегов подбираем взаимно однозначное соответствие.
function unordered(data: Data, inputs: Input[], ids: string[]): boolean {
  if (!inputs.length) return !ids.length;
  return options(data, inputs[0]).some(id => {
    const i = ids.indexOf(id);
    return i >= 0 && unordered(data, inputs.slice(1), [...ids.slice(0, i), ...ids.slice(i + 1)]);
  });
}

function special(data: Data, grid: Slot[], used: Stack[]): Stack | null {
  const ids = used.map(s => s.id);
  const count = (id: string) => ids.filter(v => v === id).length;
  const dyes = ids.filter(id => id.endsWith("_dye"));
  const n = ids.length;
  const make = (id: string, count = 1) => ({ id, count, variant: JSON.stringify(used.map(s => [s.id, s.variant])) });
  if (n === 4 && [1, 3, 5, 7].every(i => data.tags["#decorated_pot_ingredients"].includes(grid[i]?.id ?? "")))
    return make("decorated_pot");
  if (count("lingering_potion") && grid[4]?.id === "lingering_potion" && count("arrow") === 8)
    return make("tipped_arrow", 8);
  if (grid[4]?.id === "filled_map" && count("paper") === 8) return make("filled_map");
  if (count("filled_map") === 1 && count("map") === n - 1 && n > 1)
    return { ...used.find(s => s.id === "filled_map")!, count: n };
  const book = used.find(s => s.id === "written_book");
  if (book && Number(book.variant ?? 0) < 2 && count("writable_book") === n - 1 && n > 1)
    return { id: book.id, count: n - 1, variant: String(Number(book.variant ?? 0) + 1) };
  const banner = used.find(s => data.tags["#banners"].includes(s.id));
  if (banner && n === 2 && used.some(s => s.id === "shield" && !s.variant)) return make("shield");
  if (banner && n === 2 && count(banner.id) === 2 && !!used[0].variant !== !!used[1].variant)
    return { ...used.find(s => s.variant)!, count: 1 };
  const armor = ids.find(id => data.tags["#dyeable"].includes(id));
  if (armor && dyes.length && dyes.length === n - 1) return make(armor);
  const powder = count("gunpowder");
  if (powder && powder <= 3 && count("paper") === 1 && powder + count("firework_star") + 1 === n)
    return make("firework_rocket", 3);
  if (dyes.length && count("firework_star") === 1 && n === dyes.length + 1) return make("firework_star");
  const shapes = ids.filter(id => /^(fire_charge|feather|gold_nugget)$|_head$|_skull$/.test(id));
  if (powder === 1 && dyes.length && shapes.length <= 1 && count("diamond") <= 1 && count("glowstone_dust") <= 1 &&
    n === 1 + dyes.length + shapes.length + count("diamond") + count("glowstone_dust")) return make("firework_star");
  if (n === 2 && ids[0] === ids[1] && data.items[ids[0]].durable)
    return { id: ids[0], count: 1 };
  return null;
}

export function result(data: Data, game: Game): Slot {
  const grid = game.slots.slice(0, 9);
  const used = grid.filter((s): s is Stack => !!s);
  if (!used.length) return null;
  const indices = grid.flatMap((s, i) => s ? [i] : []);
  const columns = indices.map(i => i % 3);
  const left = Math.min(...columns);
  const width = Math.max(...columns) - left + 1;
  const top = Math.floor(indices[0] / 3);
  const height = Math.floor(indices[indices.length - 1] / 3) - top + 1;
  for (const r of data.recipes) {
    if (r.width) {
      if (r.width !== width || r.inputs.length !== width * height) continue;
      if (![false, true].some(flip => r.inputs.every((input, i) => {
        const x = flip ? width - 1 - i % width : i % width;
        return options(data, input).includes(grid[(top + Math.floor(i / width)) * 3 + left + x]?.id ?? "");
      }))) continue;
    } else if (used.length !== r.inputs.length || !unordered(data, r.inputs, used.map(s => s.id))) continue;
    if (r.inputs[0] === "#bundles" || r.inputs[0] === "#shulker_boxes") {
      if (used.some(s => s.id === r.id)) continue;
      return { id: r.id, count: 1, variant: used.find(s => !s.id.endsWith("_dye"))?.variant };
    }
    return { id: r.id, count: r.count, variant: r.id === "suspicious_stew" ? r.name : undefined };
  }
  return special(data, grid, used);
}

// Базовые материалы не разбираем обратно на блоки, самородки и т. п.
const raw = /^(diamond|emerald|coal|charcoal|redstone|lapis_lazuli|quartz|amethyst_shard|wheat|bone|slime_ball|dried_kelp|bamboo|melon_slice|snowball|clay_ball|flint|honeycomb|leather|sandstone|glowstone_dust|resin_clump|nether_wart|white_wool|copper_ingot|iron_ingot|gold_ingot|iron_nugget|gold_nugget)$/;

export function challenge(data: Data, recipe: Recipe): Game {
  const stock = new Map<string, number>();
  const resources = new Map<string, number>();
  function need(input: Input, path: string[]) {
    const choices = options(data, input);
    const id = choices.find(v => !path.includes(v)) ?? choices[0];
    if (!id) return;
    const left = stock.get(id) ?? 0;
    if (left) {
      stock.set(id, left - 1);
      return;
    }
    const preferred = id === "sugar" ? "sugar_from_sugar_cane" : id;
    const sub = !raw.test(id) && path.length < 5 && !path.includes(id)
      && data.recipes.find(r => r.id === id && r.name === preferred &&
        r.inputs.every(x => !x || options(data, x).some(v => !path.includes(v) && v !== id)));
    if (!sub) {
      resources.set(id, (resources.get(id) ?? 0) + 1);
      return;
    }
    sub.inputs.forEach(x => need(x, [...path, id]));
    stock.set(id, sub.count - 1);
  }
  recipe.inputs.forEach(input => need(input, [recipe.id]));
  const slots: Slot[] = Array(output).fill(null);
  let next = 9;
  for (const [id, amount] of resources) {
    for (let n = amount; n > 0; n -= data.items[id].max)
      slots[next++] = { id, count: Math.min(n, data.items[id].max) };
  }
  return { slots, target: recipe.id, hand: null, solved: false };
}

export function randomGame(data: Data, previous?: string) {
  const pool = data.recipes.filter(r => r.id !== previous);
  // Чаще предлагаем многоэтапные крафты, но сохраняем и простые задания.
  const preferChain = Math.random() < .7;
  while (pool.length) {
    const [r] = pool.splice(Math.floor(Math.random() * pool.length), 1);
    const game = challenge(data, r);
    if (game.slots.length !== output || game.slots.some(s => s?.id === r.id)) continue;
    if (preferChain && pool.length && r.inputs.every(input => !input ||
      game.slots.some(s => s && options(data, input).includes(s.id)))) continue;
    return game;
  }
  throw new Error("Нет доступных рецептов");
}

function move(data: Data, slots: Slot[], stack: Stack, into: number[]) {
  for (const empty of [false, true]) {
    for (const i of into) {
      const dest = slots[i];
      if (empty ? dest : !same(dest, stack)) continue;
      const count = dest?.count ?? 0;
      const add = Math.min(stack.count, data.items[stack.id].max - count);
      slots[i] = { ...stack, count: count + add };
      stack.count -= add;
      if (!stack.count) return;
    }
  }
}

function craft(data: Data, game: Game, shift: boolean, hotkey?: number) {
  const first = result(data, game);
  if (!first) return;
  do {
    const item = result(data, game);
    if (!item || !same(item, first)) break;
    const slots = game.slots.slice();
    if (shift || hotkey !== undefined) {
      move(data, slots, item, shift ? [...inventory].reverse() : [hotkey!]);
      if (item.count) break;
    } else {
      if (game.hand && !same(game.hand, item)) return;
      item.count += game.hand?.count ?? 0;
      if (item.count > data.items[item.id].max) return;
      game.hand = item;
    }
    for (let i = 0; i < 9; i++) {
      const s = slots[i];
      if (!s || s.id === "written_book" || (s.variant && data.tags["#banners"].includes(s.id) && first.id === s.id)) continue;
      slots[i] = s.count > 1 ? { ...s, count: s.count - 1 } : null;
      const remainder = s.id === "honey_bottle" ? "glass_bottle" : s.id.endsWith("_bucket") ? "bucket" : null;
      if (remainder) move(data, slots, { id: remainder, count: 1 }, [i, ...inventory]);
    }
    game.slots = slots;
    game.solved = first.id === game.target;
  } while (shift && !game.solved);
}

export function click(data: Data, state: Game, i: number, right = false, shift = false, hotkey?: number): Game {
  const game = structuredClone(state);
  const { slots, hand } = game;
  const slot = slots[i];
  if (i === output) craft(data, game, shift, hotkey);
  else if (hotkey !== undefined) [slots[i], slots[hotkey]] = [slots[hotkey], slots[i]];
  else if (shift && slot) {
    move(data, slots, slot, i < 9 ? inventory : i < 36 ? inventory.slice(27) : inventory.slice(0, 27));
    if (!slot.count) slots[i] = null;
  } else if (!hand && slot) {
    const count = right ? Math.ceil(slot.count / 2) : slot.count;
    game.hand = { ...slot, count };
    slot.count -= count;
    if (!slot.count) slots[i] = null;
  } else if (hand && (!slot || same(hand, slot))) {
    const count = Math.min(right ? 1 : hand.count, data.items[hand.id].max - (slot?.count ?? 0));
    slots[i] = { ...hand, count: (slot?.count ?? 0) + count };
    hand.count -= count;
    if (!hand.count) game.hand = null;
  } else if (hand) [game.hand, slots[i]] = [slot, hand];
  return game;
}

export function distribute(data: Data, state: Game, indices: number[], right: boolean) {
  const game = structuredClone(state);
  const hand = game.hand;
  if (!hand) return game;
  const max = data.items[hand.id].max;
  const valid = indices.filter(i => i < output && (!game.slots[i] ||
    (same(game.slots[i], hand) && game.slots[i]!.count < max))).slice(0, hand.count);
  const each = right ? 1 : Math.floor(hand.count / valid.length);
  for (const i of valid) {
    const count = game.slots[i]?.count ?? 0;
    const add = Math.min(max - count, each);
    game.slots[i] = { ...hand, count: count + add };
    hand.count -= add;
  }
  if (!hand.count) game.hand = null;
  return game;
}

export function collect(data: Data, state: Game) {
  const game = structuredClone(state);
  const hand = game.hand;
  if (hand) for (const [i, s] of game.slots.entries()) {
    if (!s || !same(hand, s)) continue;
    const add = Math.min(s.count, data.items[hand.id].max - hand.count);
    hand.count += add;
    s.count -= add;
    if (!s.count) game.slots[i] = null;
  }
  return game;
}

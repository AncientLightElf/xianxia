import type { SteedId } from '../player/mounts';

export interface Entry { name: string; file: string; /** What the model could and could not do as it was delivered. */ note?: string; steed?: SteedId; /** Playback rate of the clips; the big ones move heavily. */ pace?: number; /** Height in metres of a four-legged sculpt, which sets the length of its stride. */ tall?: number }
export interface Tab { id: string; name: string; people: boolean; entries: readonly Entry[] }

const asset = (file: string, name: string, note?: string): Entry => ({ name, file: `assets/${file}.glb`, note });
const sent = (file: string, name: string, note?: string): Entry => ({ name, file: `gallery/${file}.glb`, note });
const heavy = (file: string, name: string, pace = 0.62): Entry => ({ ...asset(file, name), pace });
const steed = (id: SteedId, file: string, name: string): Entry => ({ ...asset(file, name), steed: id });

export const TABS: readonly Tab[] = [
  { id: 'heroes', name: 'Characters', people: true, entries: [
    asset('player-hd', 'Renegade Immortal'), asset('hero-azure', 'Azure Disciple'), asset('hero-crimson', 'Midnight Blade'),
    asset('hero-shadow', 'Shadow Sword Lord'), asset('hero-wanderer', 'Wandering Swordsaint'), asset('hero-mirror', 'Mirror Sage', 'Perlu perbaikan: ujung jubah melar saat Swim.'),
  ] },
  { id: 'npc', name: 'NPC', people: true, entries: [
    sent('qinglan', 'Qinglan Traveler'), sent('merchant', 'Wandering Merchant'), sent('ascetic', 'Stele Ascetic'), sent('raider', 'Tomb Raider'),
    sent('binder', 'Array Binder'), sent('trapper', 'Talisman Trapper'), sent('bandit', 'Bamboo Bandit'), sent('twin', 'Twin Raider'),
    sent('reaver', 'Mine Reaver'), { ...sent('scribe', 'Mirror Scribe'), pace: 0.7 }, { ...sent('fiend', 'Wood Fiend'), pace: 0.62 },
  ].map((e) => ({ ...e, note: 'Clay polos dari zip: belum diwarnai.' })) },
  { id: 'mounts', name: 'Mounts', people: false, entries: [
    steed('horse', 'horse', 'Spirit Horse'), steed('stag', 'valley-spirit', 'Sacred Stag'), steed('wolf', 'frost-wolf', 'Frost Wolf King'), steed('lion', 'cloud-lion', 'Celestial Winged Lion'),
    steed('skyBeast', 'sky-beast', 'Auspicious Sky Beast'), steed('roc', 'void-roc', 'Void Roc'), { ...sent('wraith', 'Wraith Dragon'), steed: 'wraith', pace: 0.6 },
  ] },
  { id: 'guardians', name: 'Guardians', people: false, entries: [
    asset('thunder-saint', 'Thunder Saint'), heavy('celestial-arbiter', 'Celestial Arbiter'), heavy('tomb-king', 'Tomb King'), heavy('furnace-warden', 'Furnace Warden'), heavy('oath-guardian', 'Oath Guardian'),
    heavy('crimson-construct', 'Crimson Construct'), heavy('briar-matriarch', 'Briar Matriarch'), heavy('kiln-titan', 'Kiln Titan'), heavy('mountain-ape', 'Mountain Ape'), heavy('lava-golem', 'Lava Golem'),
  ] },
  { id: 'creatures', name: 'Creatures', people: false, entries: [
    asset('storm-dragon', 'Storm Dragon'), asset('flame-dragon', 'Flame Dragon'), { ...asset('stele-tortoise', 'Stele Tortoise'), tall: 2.4, pace: 0.6 }, { ...asset('jade-monitor', 'Jade Monitor'), tall: 1.7, pace: 0.8 }, heavy('root-fiend', 'Root Fiend'),
    { ...asset('frost-pup', 'Frost Pup'), tall: 0.8, pace: 0.8 }, asset('spirit-crane', 'Spirit Crane'), { ...asset('flame-lizard', 'Flame Lizard'), tall: 0.9, pace: 0.7 }, heavy('talisman-golem', 'Talisman Golem'), { ...sent('golem', 'Stone Golem'), pace: 0.62 }, sent('crane', 'Crane'),
  ] },
];

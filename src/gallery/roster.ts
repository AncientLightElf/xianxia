import type { SteedId } from '../player/mounts';

export interface Entry { name: string; file: string; /** What the model could and could not do as it was delivered. */ note?: string; steed?: SteedId }
export interface Tab { id: string; name: string; people: boolean; entries: readonly Entry[] }

const asset = (file: string, name: string, note?: string): Entry => ({ name, file: `assets/${file}.glb`, note });
const sent = (file: string, name: string, note?: string): Entry => ({ name, file: `gallery/${file}.glb`, note });
const steed = (id: SteedId, file: string, name: string): Entry => ({ ...asset(file, name), steed: id });

export const TABS: readonly Tab[] = [
  { id: 'heroes', name: 'Characters', people: true, entries: [
    asset('player-hd', 'Renegade Immortal'), asset('hero-azure', 'Azure Disciple', 'Perlu perbaikan: jubah dan celana bolong saat Run dan Ride.'), asset('hero-crimson', 'Midnight Blade'),
    asset('hero-shadow', 'Shadow Sword Lord'), asset('hero-wanderer', 'Wandering Swordsaint'), asset('hero-mirror', 'Mirror Sage', 'Perlu perbaikan: ujung jubah melar saat Swim.'),
  ] },
  { id: 'npc', name: 'NPC', people: true, entries: [
    sent('qinglan', 'Qinglan Traveler'), sent('merchant', 'Wandering Merchant'), sent('ascetic', 'Stele Ascetic'), sent('raider', 'Tomb Raider'),
    sent('binder', 'Array Binder'), sent('trapper', 'Talisman Trapper'), sent('bandit', 'Bamboo Bandit'), sent('twin', 'Twin Raider'),
    sent('reaver', 'Mine Reaver'), sent('scribe', 'Mirror Scribe'), sent('fiend', 'Wood Fiend'),
  ].map((e) => ({ ...e, note: 'Clay polos dari zip: belum diwarnai, belum dipakai di game.' })) },
  { id: 'mounts', name: 'Mounts', people: false, entries: [
    steed('horse', 'horse', 'Spirit Horse'), steed('stag', 'valley-spirit', 'Sacred Stag'), steed('wolf', 'frost-wolf', 'Frost Wolf King'), steed('lion', 'cloud-lion', 'Celestial Winged Lion'),
    steed('skyBeast', 'sky-beast', 'Auspicious Sky Beast'), steed('roc', 'void-roc', 'Void Roc'), steed('wraith', 'dragon', 'Wraith Dragon'),
  ] },
  { id: 'guardians', name: 'Guardians', people: false, entries: [
    asset('thunder-saint', 'Thunder Saint'), asset('celestial-arbiter', 'Celestial Arbiter'), asset('tomb-king', 'Tomb King'), asset('furnace-warden', 'Furnace Warden'), asset('oath-guardian', 'Oath Guardian'),
    asset('crimson-construct', 'Crimson Construct'), asset('briar-matriarch', 'Briar Matriarch'), asset('kiln-titan', 'Kiln Titan'), asset('mountain-ape', 'Mountain Ape'), asset('lava-golem', 'Lava Golem'),
  ] },
  { id: 'creatures', name: 'Creatures', people: false, entries: [
    asset('storm-dragon', 'Storm Dragon'), asset('flame-dragon', 'Flame Dragon'), asset('stele-tortoise', 'Stele Tortoise'), asset('jade-monitor', 'Jade Monitor'), asset('root-fiend', 'Root Fiend'),
    asset('frost-pup', 'Frost Pup'), asset('spirit-crane', 'Spirit Crane'), asset('flame-lizard', 'Flame Lizard'), asset('talisman-golem', 'Talisman Golem'), asset('golem', 'Stone Golem'), asset('crane', 'Crane'),
  ] },
];

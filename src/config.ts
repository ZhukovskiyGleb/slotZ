export type SymbolType =
  | 'regular'
  | 'premium'
  | 'wild'
  | 'scatter'
  | 'bonus'
  | 'modifier'

export interface SymbolConfig {
  id: number
  title: string
  image: string
  type: SymbolType
  common_payout?: number[]
  /** Adds to money (not profit) per match length */
  extra_payout?: number[]
  /** For type 'wild': which symbol types this wild can replace. For type 'modifier': which symbol types this modifier multiplies (only those in fit). */
  fit?: ('regular' | 'premium')[]
  /** For type 'wild': multiplies combination result when this wild is part of the combo (default 1). Also for type 'modifier': multiplies combo when modifier is on the same line. */
  multiplier?: number
  /** For type 'scatter': free spins awarded by count on enabled paylines. Index = count (0,1,2,...), value = free spins (e.g. [0,0,3,5,10] => 3 scatters→3, 4→5, 5+→10). */
  freespins?: number[]
  /** For type 'bonus': amount added to level progress when this symbol appears on the reels (e.g. 10). */
  progress?: number
}

export interface LevelSymbolConfig {
  id: number
  weight: number
}

export interface GameSize {
  width: number
  height: number
}

export interface TargetConfig {
  type: 'collect' | 'resources' | 'ammo' | 'level'
  title: string
  /** Required for type 'collect'. Symbol id to count from winning cells. */
  symbol?: number
  amount: number
}

export interface GameConfig {
  symbols: SymbolConfig[]
  size: GameSize
  money?: number
  level: LevelSymbolConfig[][]
  targets?: TargetConfig[]
}

export interface LoadedConfig {
  symbols: SymbolConfig[]
  game: GameConfig
}

export async function loadConfig(): Promise<LoadedConfig> {
  const res = await fetch('/config/Game.json')
  if (!res.ok) {
    throw new Error(`Failed to load Game.json: ${res.status} ${res.statusText}`)
  }
  const game = (await res.json()) as GameConfig
  return { symbols: game.symbols, game }
}

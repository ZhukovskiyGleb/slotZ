import './style.css'
import { Application, Container, Graphics, Text, Sprite, Assets, Texture } from 'pixi.js'
import { loadConfig, type LevelSymbolConfig, type SymbolConfig, type TargetConfig } from './config'

type SymbolMap = Map<number, SymbolConfig>

function buildSymbolMap(symbols: SymbolConfig[]): SymbolMap {
  const map = new Map<number, SymbolConfig>()
  for (const s of symbols) {
    map.set(s.id, s)
  }
  return map
}

async function loadSymbolTextures(symbols: SymbolConfig[]): Promise<Map<string, Texture>> {
  const textureCache = new Map<string, Texture>()
  const paths = Array.from(new Set(symbols.map((s) => s.image)))

  await Assets.init()

  for (const path of paths) {
    const texture = await Assets.load<Texture>(path)
    textureCache.set(path, texture)
  }

  return textureCache
}

function pickSymbolId(level: LevelSymbolConfig[]): number {
  const totalWeight = level.reduce((sum, entry) => sum + entry.weight, 0)
  let r = Math.random() * totalWeight

  for (const entry of level) {
    r -= entry.weight
    if (r <= 0) {
      return entry.id
    }
  }

  return level[level.length - 1]?.id ?? 0
}

async function createPixiSlotGame() {
  const appContainer = document.querySelector<HTMLDivElement>('#app')

  if (!appContainer) {
    throw new Error('Root element #app not found')
  }

  const app = new Application()
  await app.init({
    backgroundColor: 0x003049,
    resizeTo: window,
    antialias: true,
  })

  appContainer.innerHTML = ''
  appContainer.appendChild(app.canvas)

  const stage = new Container()
  app.stage.addChild(stage)

  const stageBackground = new Graphics()
  stage.addChild(stageBackground)

  // HUD counters (top of screen)
  let money = 0
  let profit = 0
  let score = 0
  let freeSpinsMode = false
  let freeSpinsRemaining = 0
  let bonusGameMode = false
  let bonusSpinsRemaining = 0
  let savedFreeSpinsRemaining = 0

  const hud = new Container()
  hud.x = 24
  hud.y = 20
  stage.addChild(hud)

  function createPill(text: string) {
    const container = new Container()

    const background = new Graphics()
      .roundRect(0, 0, 10, 10, 14)
      .fill(0x0b2239)
      .stroke({ width: 3, color: 0x1d3557 })

    const label = new Text({
      text,
      style: { fill: 0xffffff, fontSize: 18, fontWeight: '700' },
    })
    label.x = 14
    label.y = 10

    container.addChild(background, label)

    function layout() {
      const paddingX = 14
      const paddingY = 10
      const width = label.width + paddingX * 2
      const height = label.height + paddingY * 2
      background.clear()
      background.roundRect(0, 0, width, height, 14).fill(0x0b2239).stroke({ width: 3, color: 0x1d3557 })
      label.x = paddingX
      label.y = paddingY
    }

    layout()

    return {
      container,
      setText: (nextText: string) => {
        label.text = nextText
        layout()
      },
      getWidth: () => background.width,
      getHeight: () => background.height,
    }
  }

  const moneyPill = createPill('Ammo: 0')
  hud.addChild(moneyPill.container)

  const addButton = new Container()
  addButton.x = 0
  addButton.y = 0
  addButton.eventMode = 'static'
  addButton.cursor = 'pointer'

  const addBg = new Graphics()
    .roundRect(0, 0, 10, 10, 14)
    .fill(0x2a9d8f)
    .stroke({ width: 3, color: 0xf4a261 })

  const addLabel = new Text({
    text: 'ADD',
    style: { fill: 0xffffff, fontSize: 18, fontWeight: '900' },
  })
  addLabel.x = 16
  addLabel.y = 10

  addButton.addChild(addBg, addLabel)

  function layoutAddButton() {
    const paddingX = 16
    const paddingY = 10
    const width = addLabel.width + paddingX * 2
    const height = addLabel.height + paddingY * 2
    addBg.clear()
    addBg.roundRect(0, 0, width, height, 14).fill(0x2a9d8f).stroke({ width: 3, color: 0xf4a261 })
    addLabel.x = paddingX
    addLabel.y = paddingY
  }

  layoutAddButton()
  hud.addChild(addButton)

  const profitPill = createPill('Resources: 0')
  stage.addChild(profitPill.container)

  const scorePill = createPill('Experience: 0')
  stage.addChild(scorePill.container)

  function updateHud(appWidth: number) {
    moneyPill.setText(`Ammo: ${Math.floor(money)}`)
    profitPill.setText(`Resources: ${Math.floor(profit)}`)
    scorePill.setText(`Experience: ${Math.floor(score)}`)

    layoutAddButton()

    // Center ADD button under money
    addButton.x = (moneyPill.getWidth() - addBg.width) / 2
    addButton.y = moneyPill.getHeight() + 8

    // Align profit and score pills to the right side of the screen
    const margin = 24
    const rightX = appWidth - margin
    profitPill.container.x = rightX - profitPill.getWidth()
    profitPill.container.y = hud.y

    scorePill.container.x = rightX - scorePill.getWidth()
    scorePill.container.y = profitPill.container.y + profitPill.getHeight() + 8

    if (targetWidgets.length > 0) {
      let totalTargetsWidth = 0
      for (let i = 0; i < targetWidgets.length; i++) totalTargetsWidth += targetWidgets[i].getWidth() + (i < targetWidgets.length - 1 ? TARGET_GAP : 0)
      targetsContainer.x = (appWidth - totalTargetsWidth) / 2
    }
  }

  const { symbols, game } = await loadConfig()
  const symbolMap = buildSymbolMap(symbols)
  const textureCache = await loadSymbolTextures(symbols)

  const reelWidth = game.size.width
  const reelHeight = game.size.height

  const gridScale = 0.6
  const referenceReelHeight = 5
  const gridHeight = (app.renderer.height * gridScale) * (reelHeight / referenceReelHeight)
  const cellHeight = gridHeight / reelHeight
  const cellWidth = (app.renderer.width * gridScale) / reelWidth

  const gridWidth = cellWidth * reelWidth

  const offsetX = (app.renderer.width - gridWidth) / 2
  const offsetY = (app.renderer.height - gridHeight) / 2

  const designWidth = app.renderer.width
  const designHeight = app.renderer.height

  function updateStageBackground() {
    stageBackground.clear()
    const bgColor = bonusGameMode ? 0x9d0208 : freeSpinsMode ? 0x2d6a4f : 0x003049
    stageBackground.rect(0, 0, designWidth, designHeight).fill(bgColor)
  }

  const framePaddingX = cellWidth * 0.2
  const framePaddingY = cellHeight * 0.2

  const frame = new Graphics()
    .roundRect(
      offsetX - framePaddingX,
      offsetY - framePaddingY,
      gridWidth + framePaddingX * 2,
      gridHeight + framePaddingY * 2,
      20,
    )
    .fill(0x0b2239)
    .stroke({ width: 6, color: 0xf4a261 })

  stage.addChild(frame)

  const targets: TargetConfig[] = game.targets ?? []
  const targetProgress = targets.map(() => 0)
  let totalMoneySpent = 0
  const targetsContainer = new Container()
  targetsContainer.y = 8
  const TARGET_GAP = 12
  const targetPadding = 14
  type TargetWidget = { container: Container; setCounterText: (text: string) => void; getWidth: () => number; getHeight: () => number }
  const targetWidgets: TargetWidget[] = []
  const targetIconSize = 28
  const targetCounterFontSize = 20
  if (targets.length > 0) {
    for (const t of targets) {
      const titleLabel = new Text({
        text: t.title,
        style: { fill: 0xffffff, fontSize: 16, fontWeight: '700' },
      })
      const counterLabel = new Text({
        text: t.type === 'level' ? 'Not reached' : `0 / ${t.amount}`,
        style: { fill: 0xf4a261, fontSize: targetCounterFontSize, fontWeight: '700' },
      })
      titleLabel.x = targetPadding
      titleLabel.y = targetPadding
      const counterRowY = titleLabel.y + titleLabel.height + 6
      const counterCenterY = counterRowY + counterLabel.height / 2
      let counterRowWidth = targetPadding
      const hasIcon = t.type === 'collect' && t.symbol != null
      const iconSprite =
        hasIcon
          ? (() => {
              const sym = symbolMap.get(t.symbol!)
              const texture = sym ? textureCache.get(sym.image) : undefined
              if (!texture) return null
              const sprite = new Sprite(texture)
              sprite.anchor.set(0.5)
              const scale = targetIconSize / Math.max(sprite.texture.width, sprite.texture.height)
              sprite.scale.set(scale)
              sprite.x = targetPadding + targetIconSize / 2
              sprite.y = counterCenterY
              counterRowWidth += targetIconSize + 6
              return sprite
            })()
          : null
      counterLabel.x = counterRowWidth
      counterLabel.y = counterRowY
      counterRowWidth += counterLabel.width
      const width = Math.max(titleLabel.width + targetPadding * 2, counterRowWidth + targetPadding)
      const height = counterLabel.y + counterLabel.height + targetPadding
      const bg = new Graphics()
        .roundRect(0, 0, width, height, 14)
        .fill(0x0b2239)
        .stroke({ width: 3, color: 0x1d3557 })
      const container = new Container()
      container.addChild(bg, titleLabel)
      if (iconSprite) container.addChild(iconSprite)
      container.addChild(counterLabel)
      function setCounterText(text: string) {
        counterLabel.text = text
      }
      function getWidth() {
        return width
      }
      function getHeight() {
        return height
      }
      targetWidgets.push({ container, setCounterText, getWidth, getHeight })
      targetsContainer.addChild(container)
    }
    let x = 0
    for (let i = 0; i < targetWidgets.length; i++) {
      targetWidgets[i].container.x = x
      x += targetWidgets[i].getWidth() + TARGET_GAP
    }
    const totalTargetsWidth = x - TARGET_GAP
    targetsContainer.x = (app.renderer.width - totalTargetsWidth) / 2
    stage.addChild(targetsContainer)
  }

  function updateTargetsDisplay() {
    for (let i = 0; i < targets.length; i++) {
      const t = targets[i]
      if (t.type === 'level') {
        const currentLevel = currentLevelIndex + 1
        const text = currentLevel >= t.amount ? 'Done' : 'Not reached'
        targetWidgets[i].setCounterText(text)
        continue
      }
      const current =
        t.type === 'collect'
          ? targetProgress[i]
          : t.type === 'resources'
            ? Math.min(t.amount, Math.floor(profit))
            : t.type === 'ammo'
              ? Math.min(t.amount, totalMoneySpent)
              : 0
      const text = current >= t.amount ? 'done' : `${current} / ${t.amount}`
      targetWidgets[i].setCounterText(text)
    }
  }

  function addTargetProgressFromWinningCells(winningCells: { row: number; col: number }[]) {
    for (let i = 0; i < targets.length; i++) {
      const t = targets[i]
      if (t.type !== 'collect' || t.symbol == null) continue
      const count = winningCells.filter((c) => reelGrid[c.row]?.[c.col] === t.symbol).length
      targetProgress[i] = Math.min(t.amount, targetProgress[i] + count)
    }
    if (bubbleAnimationEnabled) {
      updateTargetsDisplay()
    } else {
      setTimeout(() => updateTargetsDisplay(), BUBBLE_FLY_DURATION_MS)
    }
  }

  // Initialize money from config and layout HUD with final renderer width (ammo: integer only)
  money = Math.floor(typeof game.money === 'number' ? game.money : 0)
  updateHud(app.renderer.width)

  let currentLevelIndex = 0
  let level = game.level[currentLevelIndex]
  let levelHasBonus = level.some((entry) => symbolMap.get(entry.id)?.type === 'bonus')
  let levelBonusFiltered = level.filter((entry) => {
    const t = symbolMap.get(entry.id)?.type
    return t === 'regular' || t === 'premium' || t === 'wild'
  })
  let wildSymbolIdForBonus =
    levelBonusFiltered.find((e) => symbolMap.get(e.id)?.type === 'wild')?.id ?? null
  if (targets.length > 0) updateTargetsDisplay()
  const fixedWildCells = new Set<string>()
  let levelProgress = 0

  // Level progress UI (title + progress bar) above the reels when level has any bonus symbol
  const levelProgressContainer = new Container()
  levelProgressContainer.visible = levelHasBonus
  const levelTitleHeight = 22
  const levelBarHeight = 20
  const levelGap = 8
  const levelTotalHeight = levelTitleHeight + levelGap + levelBarHeight
  levelProgressContainer.y = offsetY - framePaddingY - levelTotalHeight - 12

  const levelTitle = new Text({
    text: `Level ${currentLevelIndex + 1}`,
    style: { fill: 0xf4a261, fontSize: 18, fontWeight: '700' },
  })
  levelTitle.anchor.set(0.5, 0)
  levelTitle.x = offsetX + gridWidth / 2
  levelTitle.y = 0

  const levelBarWidth = gridWidth + framePaddingX * 2
  const levelBarX = offsetX - framePaddingX
  const levelBarBg = new Graphics()
  const levelBarFill = new Graphics()
  const levelBarPctLabel = new Text({
    text: '0%',
    style: { fill: 0xffffff, fontSize: 14, fontWeight: '700' },
  })
  levelBarPctLabel.anchor.set(0.5)
  levelBarPctLabel.x = levelBarX + levelBarWidth / 2
  levelBarPctLabel.y = levelTitleHeight + levelGap + levelBarHeight / 2

  const levelBonusIconsGap = 8
  const levelBonusIconSize = levelBarHeight * 2
  const levelBonusIconSpacing = 4
  let levelBonusIconsTotalWidth = 0
  let levelBarFillWidth = levelBarWidth

  const levelBonusIconsContainer = new Container()
  levelBonusIconsContainer.y = levelTitleHeight + levelGap + levelBarHeight / 2

  function rebuildLevelBonusIcons() {
    const bonusIds = [...new Set(level.filter((e) => symbolMap.get(e.id)?.type === 'bonus').map((e) => e.id))]
    levelBonusIconsTotalWidth =
      bonusIds.length > 0
        ? bonusIds.length * (levelBonusIconSize + levelBonusIconSpacing) - levelBonusIconSpacing
        : 0
    levelBarFillWidth =
      levelBonusIconsTotalWidth > 0 ? levelBarWidth - levelBonusIconsTotalWidth - levelBonusIconsGap : levelBarWidth
    levelBonusIconsContainer.removeChildren()
    for (let i = 0; i < bonusIds.length; i++) {
      const sym = symbolMap.get(bonusIds[i])
      const texture = sym ? textureCache.get(sym.image) : undefined
      if (!texture || !sym) continue
      const sprite = new Sprite(texture)
      sprite.anchor.set(0.5)
      const scale = levelBonusIconSize / Math.max(sprite.texture.width, sprite.texture.height)
      sprite.scale.set(scale)
      sprite.x = i * (levelBonusIconSize + levelBonusIconSpacing)
      levelBonusIconsContainer.addChild(sprite)
    }
  }

  rebuildLevelBonusIcons()

  function updateLevelProgressBar() {
    const pct = bonusGameMode ? 100 : Math.min(100, Math.max(0, levelProgress))
    levelBarBg.clear()
    levelBarBg
      .roundRect(levelBarX, levelTitleHeight + levelGap, levelBarWidth, levelBarHeight, levelBarHeight / 2)
      .fill(0x1d3557)
      .stroke({ width: 2, color: 0x457b9d })
    levelBarFill.clear()
    if (pct > 0) {
      const fillW =
        pct >= 100 ? levelBarWidth : (levelBarFillWidth * pct) / 100
      levelBarFill
        .roundRect(levelBarX, levelTitleHeight + levelGap, fillW, levelBarHeight, levelBarHeight / 2)
        .fill(0x2a9d8f)
    }
    levelBarPctLabel.x = levelBarX + levelBarWidth / 2
    levelBarPctLabel.text = `${Math.floor(pct)}%`
    const n = levelBonusIconsContainer.children.length
    if (n > 0) {
      levelBonusIconsContainer.x =
        levelBarX +
        levelBarWidth -
        (n - 1) * (levelBonusIconSize + levelBonusIconSpacing) -
        levelBonusIconSize / 2
    } else {
      levelBonusIconsContainer.x = levelBarX + levelBarWidth
    }
  }

  levelProgressContainer.addChild(levelTitle, levelBarBg, levelBarFill, levelBarPctLabel, levelBonusIconsContainer)

  function advanceToNextLevel() {
    currentLevelIndex++
    const levelIndex = Math.min(currentLevelIndex, game.level.length - 1)
    level = game.level[levelIndex]
    levelHasBonus = level.some((entry) => symbolMap.get(entry.id)?.type === 'bonus')
    levelBonusFiltered = level.filter((entry) => {
      const t = symbolMap.get(entry.id)?.type
      return t === 'regular' || t === 'premium' || t === 'wild'
    })
    wildSymbolIdForBonus = levelBonusFiltered.find((e) => symbolMap.get(e.id)?.type === 'wild')?.id ?? null
    levelTitle.text = `Level ${currentLevelIndex + 1}`
    levelProgressContainer.visible = levelHasBonus
    rebuildLevelBonusIcons()
    updateTargetsDisplay()
  }

  // Containers for paylines (behind) and symbols (in front)
  const paylinesContainer = new Container()
  const symbolsContainer = new Container()
  const highlightsContainer = new Container()
  const bubblesContainer = new Container()
  const combinationsListContainer = new Container()
  stage.addChild(paylinesContainer)
  stage.addChild(symbolsContainer)
  stage.addChild(levelProgressContainer)
  updateLevelProgressBar()
  stage.addChild(highlightsContainer)
  stage.addChild(bubblesContainer)
  stage.addChild(combinationsListContainer)

  // Payline state: one horizontal line per row
  const paylineStates = Array.from({ length: reelHeight }, () => true)

  const PAYLINE_COLORS = [
    0xffc107, 0x00b4d8, 0xf72585, 0x06d6a0, 0xff9e00,
    0x9b5de5, 0x00f5d4, 0xf15bb5, 0xfee440, 0x00bbf9,
    0x9d4edd, 0x38b000, 0xff6b6b, 0x4cc9f0, 0x7209b7,
    0x2dc653, 0xff8fa3, 0x4361ee, 0x52b788, 0xef233c,
  ]

  // Diagonal paylines: start from first symbol of a row, go diagonal to neighbour row, mirror at top/bottom wall
  type PaylinePath = number[]
  function pathFromFirstColDiagonal(
    startRow: number,
    numCols: number,
    numRows: number,
    initialDirection: 1 | -1,
  ): PaylinePath {
    const path: number[] = []
    let r = startRow
    let dir = initialDirection
    for (let c = 0; c < numCols; c++) {
      path.push(r)
      if (c === numCols - 1) break
      r += dir
      if (r >= numRows) {
        r = numRows - 2
        dir = -1
      } else if (r < 0) {
        r = 1
        dir = 1
      }
    }
    return path
  }

  // Build list of diagonal paylines: [top], [bottom], [middle row 1 down, up], [middle row 2 down, up], ...
  const diagonalPaylineSpecs: { startRow: number; direction: 1 | -1 }[] = []
  diagonalPaylineSpecs.push({ startRow: 0, direction: 1 }) // top row -> goes down
  diagonalPaylineSpecs.push({ startRow: reelHeight - 1, direction: -1 }) // bottom row -> goes up
  for (let r = 1; r < reelHeight - 1; r++) {
    diagonalPaylineSpecs.push({ startRow: r, direction: 1 })
    diagonalPaylineSpecs.push({ startRow: r, direction: -1 })
  }
  const diagonalPaylineStates = Array.from({ length: diagonalPaylineSpecs.length }, () => false)

  function getEnabledPaylines(): number {
    const horizontalCount = paylineStates.reduce((count, active) => (active ? count + 1 : count), 0)
    const diagonalCount = diagonalPaylineStates.filter(Boolean).length
    return horizontalCount + diagonalCount
  }

  function redrawPaylines() {
    paylinesContainer.removeChildren()

    let colorIndex = 0

    // Horizontal paylines
    for (let row = 0; row < reelHeight; row++) {
      if (!paylineStates[row]) continue

      const y = offsetY + row * cellHeight + cellHeight / 2
      const lineColor = PAYLINE_COLORS[colorIndex % PAYLINE_COLORS.length]
      colorIndex++

      const line = new Graphics()
        .moveTo(offsetX - framePaddingX * 0.4, y)
        .lineTo(offsetX + gridWidth + framePaddingX * 0.4, y)
        .stroke({ width: 4, color: lineColor })

      paylinesContainer.addChild(line)
    }

    // Diagonal paylines (start from first symbol of row, diagonal to neighbour, mirror at wall)
    for (let i = 0; i < diagonalPaylineSpecs.length; i++) {
      if (!diagonalPaylineStates[i]) continue

      const lineColor = PAYLINE_COLORS[colorIndex % PAYLINE_COLORS.length]
      colorIndex++

      const spec = diagonalPaylineSpecs[i]
      const path = pathFromFirstColDiagonal(spec.startRow, reelWidth, reelHeight, spec.direction)
      const g = new Graphics()
      for (let col = 0; col < path.length; col++) {
        const x = offsetX + col * cellWidth + cellWidth / 2
        const y = offsetY + path[col] * cellHeight + cellHeight / 2
        if (col === 0) g.moveTo(x, y)
        else g.lineTo(x, y)
      }
      g.stroke({ width: 4, color: lineColor })
      paylinesContainer.addChild(g)
    }
  }

  let isSpinning = false
  let bubbleAnimationEnabled = false
  let autoSpinEnabled = false
  let autoSpinTimeoutId: ReturnType<typeof setTimeout> | null = null
  const spinDurationMs = 900
  const bonusSpinDurationMs = 400
  const BUBBLE_FLY_DURATION_MS = 700
  const AUTO_DELAY_NORMAL_MS = 900
  const AUTO_DELAY_BONUS_MS = 900
  const spinSpeed = cellHeight * 12
  let spinElapsedMs = 0
  const baseSymbolsY = 0
  let highlightBlinkPhase = 0

  const PAYLINE_BET = 1

  const EMPTY_SYMBOL_ID = -1

  let reelGrid: number[][] = [] // reelGrid[row][col] = symbolId
  let reelColumnContainers: Container[] = []

  function drawRandomSymbols() {
    symbolsContainer.removeChildren()
    reelColumnContainers = []
    reelGrid = []
    for (let row = 0; row < reelHeight; row++) reelGrid[row] = []

    for (let col = 0; col < reelWidth; col++) {
      const columnContainer = new Container()
      columnContainer.x = offsetX + col * cellWidth
      columnContainer.y = baseSymbolsY

      for (let row = 0; row < reelHeight; row++) {
        const key = `${row},${col}`
        let symbolId: number
        if (bonusGameMode && fixedWildCells.has(key) && wildSymbolIdForBonus != null) {
          symbolId = wildSymbolIdForBonus
        } else if (bonusGameMode) {
          const picked = pickSymbolId(level)
          const pickedSym = symbolMap.get(picked)
          symbolId =
            pickedSym?.type === 'scatter' || pickedSym?.type === 'bonus' || pickedSym?.type === 'modifier'
              ? EMPTY_SYMBOL_ID
              : picked
        } else {
          symbolId = pickSymbolId(level)
        }
        reelGrid[row][col] = symbolId
        const symbol = symbolMap.get(symbolId)

        const x = cellWidth / 2
        const y = offsetY + row * cellHeight + cellHeight / 2

        const cell = new Graphics()
          .roundRect(-cellWidth * 0.4, -cellHeight * 0.4, cellWidth * 0.8, cellHeight * 0.8, 12)
          .fill(0x457b9d)
          .stroke({ width: 3, color: 0xa8dadc })

        const cellContainer = new Container()
        cellContainer.x = x
        cellContainer.y = y

        if (symbolId === EMPTY_SYMBOL_ID) {
          cellContainer.addChild(cell)
        } else {
          const texture = symbol ? textureCache.get(symbol.image) : undefined
          if (texture) {
            const sprite = new Sprite(texture)
            sprite.anchor.set(0.5)
            const maxSpriteSize = Math.max(sprite.texture.width, sprite.texture.height)
            const targetSize = Math.min(cellWidth, cellHeight) * 0.6
            const scale = targetSize / maxSpriteSize
            sprite.scale.set(scale)
            cellContainer.addChild(cell, sprite)
          } else {
            const label = new Text({
              text: symbol ? symbol.title : `ID ${symbolId}`,
              style: {
                fill: 0xf1faee,
                fontSize: Math.min(cellWidth, cellHeight) * 0.25,
                fontWeight: 'bold',
              },
            })
            label.anchor.set(0.5)
            cellContainer.addChild(cell, label)
          }
        }
        columnContainer.addChild(cellContainer)
      }
      symbolsContainer.addChild(columnContainer)
      reelColumnContainers.push(columnContainer)
    }
  }

  function setSymbolsAlphaFromWins(winningCells: { row: number; col: number }[]) {
    const winningSet = new Set(winningCells.map((c) => `${c.row},${c.col}`))
    for (let col = 0; col < reelColumnContainers.length; col++) {
      const column = reelColumnContainers[col]
      for (let row = 0; row < column.children.length; row++) {
        const cell = column.children[row] as Container
        cell.alpha = winningSet.has(`${row},${col}`) ? 1 : 0.5
      }
    }
  }

  function resetSymbolsAlpha() {
    for (let col = 0; col < reelColumnContainers.length; col++) {
      const column = reelColumnContainers[col]
      for (let i = 0; i < column.children.length; i++) {
        (column.children[i] as Container).alpha = 1
      }
    }
  }

  interface WinResult {
    profitToAdd: number
    extraToAdd: number
    /** Free spins awarded this spin from scatter symbols on enabled paylines. */
    freeSpinsAwarded: number
    /** Scatter symbol positions that were counted (for highlight and bubbles). */
    scatterCells: { row: number; col: number }[]
    winningCells: { row: number; col: number }[]
    /** Modifier cells that counted toward a combo and have multiplier < 1 (highlight in red). */
    negativeModifierCells: { row: number; col: number }[]
    combinations: {
      profit: number
      extra: number
      cells: { row: number; col: number }[]
      paylineIndex: number
      symbolIds: number[]
      symbolIdsInOrder: number[]
    }[]
  }

  function wildCanReplace(symbolId: number, targetType: 'regular' | 'premium'): boolean {
    const sym = symbolMap.get(symbolId)
    return sym?.type === 'wild' && !!sym.fit?.includes(targetType)
  }

  function getWildMultiplierForCells(cells: { row: number; col: number }[]): number {
    let m = 1
    for (const c of cells) {
      const sym = symbolMap.get(reelGrid[c.row][c.col])
      if (sym?.type === 'wild' && sym.multiplier != null) m *= sym.multiplier
    }
    return m
  }

  /** Pierce mode: extended range through all consecutive fitting modifiers (start/middle/end). */
  function getComboModifierRangePierce(
    path: number[],
    cells: { row: number; col: number }[],
    comboSymbolType: 'regular' | 'premium',
  ): { startCol: number; endCol: number } {
    if (cells.length === 0) return { startCol: 0, endCol: -1 }
    const modifierFits = (sym: ReturnType<SymbolMap['get']>) =>
      sym?.type === 'modifier' &&
      sym.multiplier != null &&
      (!sym.fit || sym.fit.length === 0 || sym.fit.includes(comboSymbolType))
    const cols = cells.map((c) => c.col)
    const minCol = Math.min(...cols)
    const maxCol = Math.max(...cols)
    let startCol = Math.max(0, minCol - 1)
    let endCol = Math.min(path.length - 1, maxCol + 1)
    const isModifierThatFits = (col: number) => modifierFits(symbolMap.get(reelGrid[path[col]][col]))
    while (startCol > 0 && isModifierThatFits(startCol - 1)) startCol--
    while (endCol < path.length - 1 && isModifierThatFits(endCol + 1)) endCol++
    return { startCol, endCol }
  }

  /** Non-pierce mode: only modifiers at the very start or very end of the combo (contiguous blocks, not split by other symbols). */
  function getComboModifierColsStartEnd(
    path: number[],
    cells: { row: number; col: number }[],
    comboSymbolType: 'regular' | 'premium',
  ): { leftModifierCols: number[]; rightModifierCols: number[] } {
    const leftModifierCols: number[] = []
    const rightModifierCols: number[] = []
    if (cells.length === 0) return { leftModifierCols, rightModifierCols }
    const modifierFits = (sym: ReturnType<SymbolMap['get']>) =>
      sym?.type === 'modifier' &&
      sym.multiplier != null &&
      (!sym.fit || sym.fit.length === 0 || sym.fit.includes(comboSymbolType))
    const isModifierThatFits = (col: number) => modifierFits(symbolMap.get(reelGrid[path[col]][col]))
    const cols = cells.map((c) => c.col)
    const minCol = Math.min(...cols)
    const maxCol = Math.max(...cols)
    for (let c = minCol - 1; c >= 0 && isModifierThatFits(c); c--) leftModifierCols.push(c)
    leftModifierCols.reverse()
    for (let c = maxCol + 1; c < path.length && isModifierThatFits(c); c++) rightModifierCols.push(c)
    return { leftModifierCols, rightModifierCols }
  }

  function getComboModifierMultiplier(
    path: number[],
    cells: { row: number; col: number }[],
    comboSymbolType: 'regular' | 'premium',
  ): number {
    const modifierFits = (sym: ReturnType<SymbolMap['get']>) =>
      sym?.type === 'modifier' &&
      sym.multiplier != null &&
      (!sym.fit || sym.fit.length === 0 || sym.fit.includes(comboSymbolType))
    let m = 1
    if (pierceEnabled) {
      const { startCol, endCol } = getComboModifierRangePierce(path, cells, comboSymbolType)
      for (let col = startCol; col <= endCol; col++) {
        const sym = symbolMap.get(reelGrid[path[col]][col])
        if (modifierFits(sym)) m *= sym!.multiplier!
      }
    } else {
      const { leftModifierCols, rightModifierCols } = getComboModifierColsStartEnd(path, cells, comboSymbolType)
      for (const col of [...leftModifierCols, ...rightModifierCols]) {
        const sym = symbolMap.get(reelGrid[path[col]][col])
        if (modifierFits(sym)) m *= sym!.multiplier!
      }
    }
    return m
  }

  /** Modifier cell positions: pierce = full range; non-pierce = start/end only (for highlighting). */
  function getComboModifierCells(
    path: number[],
    cells: { row: number; col: number }[],
    comboSymbolType: 'regular' | 'premium',
  ): { row: number; col: number }[] {
    const modifierCells: { row: number; col: number }[] = []
    const modifierFits = (sym: ReturnType<SymbolMap['get']>) =>
      sym?.type === 'modifier' &&
      sym.multiplier != null &&
      (!sym.fit || sym.fit.length === 0 || sym.fit.includes(comboSymbolType))
    if (pierceEnabled) {
      const { startCol, endCol } = getComboModifierRangePierce(path, cells, comboSymbolType)
      for (let col = startCol; col <= endCol; col++) {
        if (modifierFits(symbolMap.get(reelGrid[path[col]][col])))
          modifierCells.push({ row: path[col], col })
      }
    } else {
      const { leftModifierCols, rightModifierCols } = getComboModifierColsStartEnd(path, cells, comboSymbolType)
      for (const col of [...leftModifierCols, ...rightModifierCols])
        modifierCells.push({ row: path[col], col })
    }
    return modifierCells
  }

  /** Full symbol sequence for combo list (modifiers: pierce = full range; non-pierce = start/end only). */
  function getSymbolIdsInOrderWithModifiers(
    path: number[],
    cells: { row: number; col: number }[],
    comboSymbolType: 'regular' | 'premium',
  ): number[] {
    const comboCols = new Set(cells.map((c) => c.col))
    const modifierFits = (s: ReturnType<SymbolMap['get']>) =>
      s?.type === 'modifier' &&
      s.multiplier != null &&
      (!s.fit || s.fit.length === 0 || s.fit.includes(comboSymbolType))
    if (pierceEnabled) {
      const { startCol, endCol } = getComboModifierRangePierce(path, cells, comboSymbolType)
      const ids: number[] = []
      for (let col = startCol; col <= endCol; col++) {
        const symbolId = reelGrid[path[col]][col]
        const sym = symbolMap.get(symbolId)
        if (comboCols.has(col) || modifierFits(sym)) ids.push(symbolId)
      }
      return ids
    }
    const { leftModifierCols, rightModifierCols } = getComboModifierColsStartEnd(path, cells, comboSymbolType)
    const ids: number[] = []
    for (const col of leftModifierCols) ids.push(reelGrid[path[col]][col])
    for (const col of [...comboCols].sort((a, b) => a - b)) ids.push(reelGrid[path[col]][col])
    for (const col of rightModifierCols) ids.push(reelGrid[path[col]][col])
    return ids
  }

  function evaluateWins(): WinResult {
    let profitToAdd = 0
    let extraToAdd = 0
    const winningCells: { row: number; col: number }[] = []
    const negativeModifierCells: { row: number; col: number }[] = []
    const combinations: WinResult['combinations'] = []

    const paylinePaths: number[][] = [] // each path is row index per column

    for (let row = 0; row < reelHeight; row++) {
      if (!paylineStates[row]) continue
      paylinePaths.push(Array.from({ length: reelWidth }, () => row))
    }
    for (let i = 0; i < diagonalPaylineSpecs.length; i++) {
      if (!diagonalPaylineStates[i]) continue
      const spec = diagonalPaylineSpecs[i]
      paylinePaths.push(pathFromFirstColDiagonal(spec.startRow, reelWidth, reelHeight, spec.direction))
    }

    // Scatter count on enabled paylines (each reel position counted once even if on multiple paylines)
    const positionsOnPaylines = new Set<string>()
    for (const path of paylinePaths) {
      for (let col = 0; col < reelWidth; col++) positionsOnPaylines.add(`${path[col]},${col}`)
    }
    const scatterCountBySymbolId = new Map<number, number>()
    for (const key of positionsOnPaylines) {
      const [r, c] = key.split(',').map(Number)
      const symbolId = reelGrid[r][c]
      const sym = symbolMap.get(symbolId)
      if (sym?.type === 'scatter') {
        scatterCountBySymbolId.set(symbolId, (scatterCountBySymbolId.get(symbolId) ?? 0) + 1)
      }
    }
    let freeSpinsAwarded = 0
    const scatterIdsThatAward = new Set<number>()
    for (const [symbolId, count] of scatterCountBySymbolId) {
      const sym = symbolMap.get(symbolId)
      if (sym?.type === 'scatter' && sym.freespins?.length) {
        const index = count >= 1 ? Math.min(count - 1, sym.freespins.length - 1) : -1
        const awarded = index >= 0 ? (sym.freespins[index] ?? 0) : 0
        freeSpinsAwarded += awarded
        if (awarded > 0) scatterIdsThatAward.add(symbolId)
      }
    }
    const scatterCells: { row: number; col: number }[] = []
    for (const key of positionsOnPaylines) {
      const [r, c] = key.split(',').map(Number)
      const symbolId = reelGrid[r][c]
      if (scatterIdsThatAward.has(symbolId)) scatterCells.push({ row: r, col: c })
    }

    for (let pathIndex = 0; pathIndex < paylinePaths.length; pathIndex++) {
      const path = paylinePaths[pathIndex]
      const symbolIds: number[] = []
      for (let col = 0; col < reelWidth; col++) {
        const r = path[col]
        symbolIds.push(reelGrid[r][col])
      }

      if (bonusGameMode && symbolIds.length > 0 && symbolIds.every((id) => symbolMap.get(id)?.type === 'wild')) {
        const wildSym = symbolMap.get(symbolIds[0])
        if (wildSym && (wildSym.common_payout?.length || wildSym.extra_payout?.length)) {
          const runLength = symbolIds.length
          const payoutIndex = Math.min(runLength - 1, (wildSym.common_payout?.length ?? 1) - 1)
          const commonValue = wildSym.common_payout?.[payoutIndex] ?? 0
          const extraIndex = Math.min(runLength - 1, (wildSym.extra_payout?.length ?? 1) - 1)
          const extraValue = wildSym.extra_payout?.[extraIndex] ?? 0
          const comboProfit = PAYLINE_BET * commonValue
          const comboExtra = PAYLINE_BET * extraValue
          if (comboProfit > 0 || comboExtra > 0) {
            const cells = path.map((row, col) => ({ row, col }))
            profitToAdd += comboProfit
            extraToAdd += comboExtra
            winningCells.push(...cells)
            combinations.push({
              profit: comboProfit,
              extra: comboExtra,
              cells,
              paylineIndex: pathIndex,
              symbolIds: [symbolIds[0]],
              symbolIdsInOrder: symbolIds.slice(),
            })
          }
        }
      }

      if (pierceEnabled) {
        // PIERCE: count each symbol type anywhere on the payline; wild can replace per fit. Modifiers at start/middle/end of combo multiply result.
        const countBySymbol = new Map<number, { row: number; col: number }[]>()
        const wildPositionsByFit: { regular: { row: number; col: number }[]; premium: { row: number; col: number }[] } = {
          regular: [],
          premium: [],
        }
        for (let col = 0; col < reelWidth; col++) {
          const symbolId = symbolIds[col]
          const symbol = symbolMap.get(symbolId)
          const pos = { row: path[col], col }
          if (symbol?.type === 'regular' || symbol?.type === 'premium') {
            const list = countBySymbol.get(symbolId) ?? []
            list.push(pos)
            countBySymbol.set(symbolId, list)
          } else if (symbol?.type === 'wild' && symbol.fit) {
            if (symbol.fit.includes('regular')) wildPositionsByFit.regular.push(pos)
            if (symbol.fit.includes('premium')) wildPositionsByFit.premium.push(pos)
          }
        }
        for (const [symbolId, positions] of countBySymbol) {
          const symbol = symbolMap.get(symbolId)
          if (!symbol || (symbol.type !== 'regular' && symbol.type !== 'premium')) continue
          const fitType = symbol.type as 'regular' | 'premium'
          const wildPositions = wildPositionsByFit[fitType]
          const count = positions.length + wildPositions.length
          if (count === 0) continue
          const payoutIndex = Math.min(count - 1, (symbol.common_payout?.length ?? 1) - 1)
          const commonValue = symbol.common_payout?.[payoutIndex] ?? 0
          const extraIndex = Math.min(count - 1, (symbol.extra_payout?.length ?? 1) - 1)
          const extraValue = symbol.extra_payout?.[extraIndex] ?? 0
          const comboProfit = PAYLINE_BET * commonValue
          const comboExtra = PAYLINE_BET * extraValue
          if (comboProfit > 0 || comboExtra > 0) {
            const cells = [...positions, ...wildPositions]
            const wildMult = getWildMultiplierForCells(cells)
            const modifierMult = getComboModifierMultiplier(path, cells, fitType)
            const finalProfit = comboProfit * wildMult * modifierMult
            const finalExtra = comboExtra * wildMult * modifierMult
            profitToAdd += finalProfit
            extraToAdd += finalExtra
            const modifierCells = getComboModifierCells(path, cells, fitType)
            winningCells.push(...cells, ...modifierCells)
            for (const c of modifierCells) {
              const sym = symbolMap.get(reelGrid[c.row][c.col])
              if (sym?.type === 'modifier' && sym.multiplier != null && sym.multiplier < 1)
                negativeModifierCells.push(c)
            }
            const symbolIdsInOrder = getSymbolIdsInOrderWithModifiers(path, cells, fitType)
            combinations.push({
              profit: finalProfit,
              extra: finalExtra,
              cells,
              paylineIndex: pathIndex,
              symbolIds: [symbolId],
              symbolIdsInOrder,
            })
          }
        }
      } else {
        // Default: contiguous runs; can start with wild(s); must contain at least one regular/premium.
        // Leading wilds attach to the following run. Modifiers are transparent.
        // Wild after modifiers: if next non-modifier symbol is different type, break so that wild attaches to next run (e.g. cherry, x2, joker, lemon → Cherry x1, then Lemon x3 with joker).
        let col = 0
        while (col < reelWidth) {
          let runSymbolId: number | null = null
          let runType: 'regular' | 'premium' | null = null
          const leadingWildCells: { row: number; col: number }[] = []
          const runCells: { row: number; col: number }[] = []
          let i = 0
          while (col + i < reelWidth) {
            const sid = symbolIds[col + i]
            const sym = symbolMap.get(sid)
            if (sym?.type === 'regular' || sym?.type === 'premium') {
              if (runSymbolId === null) {
                runSymbolId = sid
                runType = sym.type as 'regular' | 'premium'
                runCells.push(...leadingWildCells, { row: path[col + i], col: col + i })
                i++
                continue
              }
              if (sid !== runSymbolId) break
              runCells.push({ row: path[col + i], col: col + i })
              i++
              continue
            }
            if (sym?.type === 'wild' && sym.fit) {
              if (runType === null) {
                leadingWildCells.push({ row: path[col + i], col: col + i })
                i++
                continue
              }
              if (wildCanReplace(sid, runType)) {
                // Look ahead past modifiers: only break if next non-modifier is a *different* regular/premium (then wild leads next run). Add wild if at end, or next is wild, or next is same symbol.
                let k = i + 1
                while (k < reelWidth && symbolMap.get(symbolIds[col + k])?.type === 'modifier') k++
                const nextId = k < reelWidth ? symbolIds[col + k] : null
                const nextSym = nextId != null ? symbolMap.get(nextId) : null
                const nextIsDifferentSymbol =
                  nextSym &&
                  (nextSym.type === 'regular' || nextSym.type === 'premium') &&
                  nextId !== runSymbolId
                const nextIsSame = !nextIsDifferentSymbol
                if (nextIsSame) {
                  runCells.push({ row: path[col + i], col: col + i })
                  i++
                  continue
                }
                // Same wild can be used in current run AND in the next run: add to current run, then break so we process this combo and next iteration starts from this wild
                runCells.push({ row: path[col + i], col: col + i })
                break
              }
            }
            if (sym?.type === 'modifier' || sym?.type === 'scatter' || sym?.type === 'bonus') {
              break
            }
            break
          }
          if (runCells.length > 0 && runSymbolId !== null) {
            const symbol = symbolMap.get(runSymbolId)
            if (symbol) {
              const cells = runCells
              const minCol = Math.min(...cells.map((c) => c.col))
              const maxCol = Math.max(...cells.map((c) => c.col))
              let hasBreakerInside = false
              for (let c = minCol; c <= maxCol; c++) {
                const t = symbolMap.get(reelGrid[path[c]][c])?.type
                if (t === 'modifier' || t === 'scatter' || t === 'bonus') {
                  hasBreakerInside = true
                  break
                }
              }
              if (hasBreakerInside) {
                col += i
                continue
              }
              const runLength = cells.length
              const payoutIndex = Math.min(runLength - 1, (symbol.common_payout?.length ?? 1) - 1)
              const commonValue = symbol.common_payout?.[payoutIndex] ?? 0
              const extraIndex = Math.min(runLength - 1, (symbol.extra_payout?.length ?? 1) - 1)
              const extraValue = symbol.extra_payout?.[extraIndex] ?? 0
              const comboProfit = PAYLINE_BET * commonValue
              const comboExtra = PAYLINE_BET * extraValue
              if (comboProfit > 0 || comboExtra > 0) {
                for (const c of cells) winningCells.push(c)
                const wildMult = getWildMultiplierForCells(cells)
                const modifierMult = getComboModifierMultiplier(path, cells, runType!)
                const finalProfit = comboProfit * wildMult * modifierMult
                const finalExtra = comboExtra * wildMult * modifierMult
                profitToAdd += finalProfit
                extraToAdd += finalExtra
                const runModifierCells = getComboModifierCells(path, cells, runType!)
                winningCells.push(...runModifierCells)
                for (const c of runModifierCells) {
                  const sym = symbolMap.get(reelGrid[c.row][c.col])
                  if (sym?.type === 'modifier' && sym.multiplier != null && sym.multiplier < 1)
                    negativeModifierCells.push(c)
                }
                const symbolIdsInOrder = getSymbolIdsInOrderWithModifiers(path, cells, runType!)
                combinations.push({
                  profit: finalProfit,
                  extra: finalExtra,
                  cells,
                  paylineIndex: pathIndex,
                  symbolIds: [runSymbolId],
                  symbolIdsInOrder,
                })
              }
            }
            col += i
          } else {
            col += leadingWildCells.length > 0 ? i : 1
          }
        }
      }
    }

    winningCells.push(...scatterCells)
    return { profitToAdd, extraToAdd, freeSpinsAwarded, scatterCells, winningCells, negativeModifierCells, combinations }
  }

  function drawHighlights(
    cells: { row: number; col: number }[],
    redCells?: { row: number; col: number }[],
    greenCells?: { row: number; col: number }[],
  ) {
    highlightsContainer.removeChildren()
    const redSet = new Set(redCells?.map((c) => `${c.row},${c.col}`) ?? [])
    const greenSet = new Set(greenCells?.map((c) => `${c.row},${c.col}`) ?? [])
    const seen = new Set<string>()
    for (const { row, col } of cells) {
      const key = `${row},${col}`
      if (seen.has(key)) continue
      seen.add(key)
      const x = offsetX + col * cellWidth + cellWidth / 2
      const y = offsetY + row * cellHeight + cellHeight / 2
      const isGreen = greenSet.has(key)
      const isRed = redSet.has(key)
      const color = isGreen ? 0x95d5b2 : isRed ? 0xe63946 : 0xffeb3b
      const g = new Graphics()
        .roundRect(-cellWidth * 0.42, -cellHeight * 0.42, cellWidth * 0.84, cellHeight * 0.84, 14)
        .stroke({ width: 5, color })
      g.x = x
      g.y = y
      highlightsContainer.addChild(g)
    }
  }

  function drawBubbles(
    combinations: { profit: number; extra: number; cells: { row: number; col: number }[] }[],
    scatter?: {
      scatterCells: { row: number; col: number }[]
      getFreeSpinsPillCenter: () => { x: number; y: number }
    },
    bonus?: {
      bonusCells: { row: number; col: number; progress: number }[]
      getProgressBarCenter: () => { x: number; y: number }
    },
    newWild?: {
      cells: { row: number; col: number }[]
      getBonusSpinsPillCenter: () => { x: number; y: number }
    },
    bonusGameTrigger?: {
      getProgressBarCenter: () => { x: number; y: number }
      getBonusSpinsPillCenter: () => { x: number; y: number }
    },
  ) {
    bubblesContainer.removeChildren()
    const getProfitPillCenter = () => ({
      x: hud.x + profitPill.container.x + profitPill.getWidth() / 2,
      y: hud.y + profitPill.container.y + profitPill.getHeight() / 2,
    })
    const getMoneyPillCenter = () => ({
      x: hud.x + moneyPill.container.x + moneyPill.getWidth() / 2,
      y: hud.y + moneyPill.container.y + moneyPill.getHeight() / 2,
    })
    const bubbleDurationMs = BUBBLE_FLY_DURATION_MS

    function addBubble(
      startX: number,
      startY: number,
      text: string,
      getTarget: () => { x: number; y: number },
      fillColor: number,
      strokeColor: number,
    ) {
      const bubble = new Container()
      bubble.x = startX
      bubble.y = startY
      const paddingX = 12
      const paddingY = 6
      const label = new Text({
        text,
        style: { fill: 0x1d3557, fontSize: 16, fontWeight: '900' },
      })
      label.anchor.set(0.5)
      const w = label.width + paddingX * 2
      const h = label.height + paddingY * 2
      const bg = new Graphics()
        .roundRect(-w / 2, -h / 2, w, h, h / 2)
        .fill(fillColor)
        .stroke({ width: 2, color: strokeColor })
      bubble.addChild(bg, label)
      bubblesContainer.addChild(bubble)
      if (bubbleAnimationEnabled) {
        return
      }
      const startMs = performance.now()
      const tick = () => {
        const elapsed = performance.now() - startMs
        const t = Math.min(elapsed / bubbleDurationMs, 1)
        const target = getTarget()
        bubble.x = startX + (target.x - startX) * t
        bubble.y = startY + (target.y - startY) * t
        bubble.alpha = t < 0.7 ? 1 : 1 - (t - 0.7) / 0.3
        if (t >= 1) {
          app.ticker.remove(tick)
          bubblesContainer.removeChild(bubble)
        }
      }
      app.ticker.add(tick)
    }

    for (const { profit, extra, cells } of combinations) {
      if (cells.length === 0) continue
      const centerX = cells.reduce((s, c) => s + (c.col + 0.5) * cellWidth, 0) / cells.length
      const centerY = cells.reduce((s, c) => s + (c.row + 0.5) * cellHeight, 0) / cells.length
      const startX = offsetX + centerX
      const startY = offsetY + centerY - cellHeight * 0.6
      if (profit > 0) {
        addBubble(startX, startY, `+${Math.floor(profit)}`, getProfitPillCenter, 0xffeb3b, 0xf59e0b)
      }
      if (extra > 0) {
        addBubble(startX, startY, `+${Math.floor(extra)}`, getMoneyPillCenter, 0x06d6a0, 0x059669)
      }
    }

    if (scatter?.scatterCells.length) {
      const getTarget = scatter.getFreeSpinsPillCenter
      for (const { row, col } of scatter.scatterCells) {
        const startX = offsetX + col * cellWidth + cellWidth / 2
        const startY = offsetY + row * cellHeight + cellHeight / 2 - cellHeight * 0.4
        addBubble(startX, startY, 'FS', getTarget, 0x9d4edd, 0x7b2cbf)
      }
    }
    if (bonus?.bonusCells.length) {
      const getTarget = bonus.getProgressBarCenter
      for (const { row, col, progress } of bonus.bonusCells) {
        const startX = offsetX + col * cellWidth + cellWidth / 2
        const startY = offsetY + row * cellHeight + cellHeight / 2 - cellHeight * 0.4
        addBubble(startX, startY, `+${progress}`, getTarget, 0xf4a261, 0xe76f51)
      }
    }
    if (newWild?.cells.length) {
      const getTarget = newWild.getBonusSpinsPillCenter
      for (const { row, col } of newWild.cells) {
        const startX = offsetX + col * cellWidth + cellWidth / 2
        const startY = offsetY + row * cellHeight + cellHeight / 2 - cellHeight * 0.4
        addBubble(startX, startY, 'W', getTarget, 0xffeb3b, 0xf59e0b)
      }
    }
    if (bonusGameTrigger) {
      const start = bonusGameTrigger.getProgressBarCenter()
      const getTarget = bonusGameTrigger.getBonusSpinsPillCenter
      addBubble(start.x, start.y, '3', getTarget, 0xf4a261, 0xe76f51)
    }
  }

  const combinationsListGap = 56
  const combinationsListMaxWidth = 200
  const combinationsLineGap = 4
  const combinationsListPadding = 12

  function updateCombinationsList(
    combinations: { profit: number; extra: number; paylineIndex: number; symbolIdsInOrder: number[] }[],
    scoreThisSpin: number,
    scatter?: { scatterCount: number; freeSpinsAwarded: number },
    bonus?: { bonusCount: number; progressAdded: number },
  ) {
    combinationsListContainer.removeChildren()
    combinationsListContainer.x = offsetX + gridWidth + combinationsListGap
    combinationsListContainer.y = offsetY
    const listBg = new Graphics()
      .roundRect(0, 0, combinationsListMaxWidth + combinationsListPadding * 2, gridHeight, 12)
      .fill(0x0b2239)
      .stroke({ width: 3, color: 0x1d3557 })
    combinationsListContainer.addChild(listBg)
    let y = combinationsListPadding
    for (let i = 0; i < combinations.length; i++) {
      const combo = combinations[i]
      const color = PAYLINE_COLORS[combo.paylineIndex % PAYLINE_COLORS.length]
      const namePart = combo.symbolIdsInOrder.map((id) => symbolMap.get(id)?.title ?? '?').join(', ')
      const parts: string[] = []
      if (combo.profit > 0) parts.push(`+${Math.floor(combo.profit)} resources`)
      if (combo.extra > 0) parts.push(`+${Math.floor(combo.extra)} ammo`)
      const text = `${namePart}: ${parts.join(', ')}`
      const label = new Text({
        text,
        style: {
          fill: color,
          fontSize: 16,
          fontWeight: '700',
          wordWrap: true,
          wordWrapWidth: combinationsListMaxWidth,
        },
      })
      label.x = combinationsListPadding
      label.y = y
      y += label.height + combinationsLineGap
      combinationsListContainer.addChild(label)
    }
    if (scatter && scatter.freeSpinsAwarded > 0) {
      const scatterLabel = new Text({
        text: `Free Shots: ${scatter.scatterCount} scatters, +${scatter.freeSpinsAwarded} free shots`,
        style: {
          fill: 0x9d4edd,
          fontSize: 16,
          fontWeight: '700',
          wordWrap: true,
          wordWrapWidth: combinationsListMaxWidth,
        },
      })
      scatterLabel.x = combinationsListPadding
      scatterLabel.y = y
      y += scatterLabel.height + combinationsLineGap
      combinationsListContainer.addChild(scatterLabel)
    }
    if (bonus && bonus.bonusCount > 0) {
      const bonusLabel = new Text({
        text: `Bonus: ${bonus.bonusCount} symbols, +${bonus.progressAdded}% progress`,
        style: {
          fill: 0xf4a261,
          fontSize: 16,
          fontWeight: '700',
          wordWrap: true,
          wordWrapWidth: combinationsListMaxWidth,
        },
      })
      bonusLabel.x = combinationsListPadding
      bonusLabel.y = y
      y += bonusLabel.height + combinationsLineGap
      combinationsListContainer.addChild(bonusLabel)
    }
    if (combinations.length > 0 || (scatter && scatter.freeSpinsAwarded > 0) || (bonus && bonus.bonusCount > 0)) {
      const scoreLabel = new Text({
        text: `Experience this shot: +${Math.floor(scoreThisSpin)}`,
        style: {
          fill: 0xfee440,
          fontSize: 16,
          fontWeight: '700',
          wordWrap: true,
          wordWrapWidth: combinationsListMaxWidth,
        },
      })
      scoreLabel.x = combinationsListPadding
      scoreLabel.y = y
      combinationsListContainer.addChild(scoreLabel)
    }
  }

  drawRandomSymbols()
  redrawPaylines()

  // Payline toggle buttons on the left side (one per row)
  const paylineButtonsContainer = new Container()
  stage.addChild(paylineButtonsContainer)

  const rowButtonWidth = cellWidth * 0.6
  const rowButtonHeight = cellHeight * 0.5
  const rowButtonOffsetX = offsetX - framePaddingX - rowButtonWidth * 0.8

  const extraButtonWidth = rowButtonWidth * 0.55
  const extraButtonHeight = rowButtonHeight * 0.5
  const extraGap = cellHeight * 0.22
  const leftColumnX = rowButtonOffsetX - extraButtonWidth - 24
  const rightColumnX = rowButtonOffsetX

  function updateRowButtonVisual(background: Graphics, active: boolean) {
    background.clear()
    background
      .roundRect(-rowButtonWidth / 2, -rowButtonHeight / 2, rowButtonWidth, rowButtonHeight, rowButtonHeight / 2)
      .fill(active ? 0x2a9d8f : 0x264653)
      .stroke({ width: 3, color: active ? 0xf4a261 : 0x1d3557 })
  }

  const rowButtonBackgrounds: Graphics[] = []
  const diagonalRefreshFns: (() => void)[] = []

  const rowButtonsX = reelHeight > 1 ? leftColumnX : rightColumnX
  for (let row = 0; row < reelHeight; row++) {
    const rowButtonContainer = new Container()
    rowButtonContainer.x = rowButtonsX
    rowButtonContainer.y = offsetY + row * cellHeight + cellHeight / 2
    rowButtonContainer.eventMode = 'static'
    rowButtonContainer.cursor = 'pointer'

    const background = new Graphics()
    updateRowButtonVisual(background, paylineStates[row])
    rowButtonBackgrounds.push(background)

    const label = new Text({
      text: '→',
      style: {
        fill: 0xffffff,
        fontSize: rowButtonHeight * 0.55,
        fontWeight: '700',
      },
    })
    label.anchor.set(0.5)

    rowButtonContainer.addChild(background, label)
    paylineButtonsContainer.addChild(rowButtonContainer)

    rowButtonContainer.on('pointerdown', () => {
      paylineStates[row] = !paylineStates[row]
      updateRowButtonVisual(background, paylineStates[row])
      redrawPaylines()
      updateBetAndSpinState()
    })
  }

  // Extra payline buttons: 1 for top row, 2 for each middle row, 1 for bottom row (diagonal, mirror at wall). Only when more than one row.
  if (reelHeight > 1) {
    function getDiagonalStateIndex(row: number, slot: 0 | 1): number {
      if (row === 0) return 0
      if (row === reelHeight - 1) return 1
      return 2 + (row - 1) * 2 + slot
    }

    // Top row: one button (index 0)
    const topBtn = new Container()
    topBtn.x = rightColumnX
    topBtn.y = offsetY + cellHeight / 2
    topBtn.eventMode = 'static'
    topBtn.cursor = 'pointer'
    const topBg = new Graphics()
    function drawTopBtn() {
      topBg.clear()
      topBg
        .roundRect(-extraButtonWidth / 2, -extraButtonHeight / 2, extraButtonWidth, extraButtonHeight, extraButtonHeight / 2)
        .fill(diagonalPaylineStates[0] ? 0x2a9d8f : 0x264653)
        .stroke({ width: 3, color: diagonalPaylineStates[0] ? 0xf4a261 : 0x1d3557 })
    }
    drawTopBtn()
    const topLabel = new Text({ text: '↘', style: { fill: 0xffffff, fontSize: extraButtonHeight * 0.55, fontWeight: '700' } })
    topLabel.anchor.set(0.5)
    topBtn.addChild(topBg, topLabel)
    paylineButtonsContainer.addChild(topBtn)
    diagonalRefreshFns.push(drawTopBtn)
    topBtn.on('pointerdown', () => {
      diagonalPaylineStates[0] = !diagonalPaylineStates[0]
      drawTopBtn()
      redrawPaylines()
      updateBetAndSpinState()
    })

    // Middle rows: two buttons each (down ↘, up ↗) stacked vertically
    for (let r = 1; r < reelHeight - 1; r++) {
      const baseY = offsetY + r * cellHeight + cellHeight / 2
      for (const slot of [0, 1] as const) {
        const idx = getDiagonalStateIndex(r, slot)
        const btn = new Container()
        btn.x = rightColumnX
        btn.y = baseY + (slot === 0 ? -extraGap : extraGap)
        btn.eventMode = 'static'
        btn.cursor = 'pointer'
        const bg = new Graphics()
        function drawExtra() {
          bg.clear()
          bg
            .roundRect(-extraButtonWidth / 2, -extraButtonHeight / 2, extraButtonWidth, extraButtonHeight, extraButtonHeight / 2)
            .fill(diagonalPaylineStates[idx] ? 0x2a9d8f : 0x264653)
            .stroke({ width: 3, color: diagonalPaylineStates[idx] ? 0xf4a261 : 0x1d3557 })
        }
        drawExtra()
        const label = new Text({
          text: slot === 0 ? '↘' : '↗',
          style: { fill: 0xffffff, fontSize: extraButtonHeight * 0.55, fontWeight: '700' },
        })
        label.anchor.set(0.5)
        btn.addChild(bg, label)
        paylineButtonsContainer.addChild(btn)
        diagonalRefreshFns.push(drawExtra)
        btn.on('pointerdown', () => {
          diagonalPaylineStates[idx] = !diagonalPaylineStates[idx]
          drawExtra()
          redrawPaylines()
          updateBetAndSpinState()
        })
      }
    }

    // Bottom row: one button (index 1)
    const bottomBtn = new Container()
    bottomBtn.x = rightColumnX
    bottomBtn.y = offsetY + (reelHeight - 1) * cellHeight + cellHeight / 2
    bottomBtn.eventMode = 'static'
    bottomBtn.cursor = 'pointer'
    const bottomBg = new Graphics()
    function drawBottomBtn() {
      bottomBg.clear()
      bottomBg
        .roundRect(-extraButtonWidth / 2, -extraButtonHeight / 2, extraButtonWidth, extraButtonHeight, extraButtonHeight / 2)
        .fill(diagonalPaylineStates[1] ? 0x2a9d8f : 0x264653)
        .stroke({ width: 3, color: diagonalPaylineStates[1] ? 0xf4a261 : 0x1d3557 })
    }
    drawBottomBtn()
    const bottomLabel = new Text({ text: '↗', style: { fill: 0xffffff, fontSize: extraButtonHeight * 0.55, fontWeight: '700' } })
    bottomLabel.anchor.set(0.5)
    bottomBtn.addChild(bottomBg, bottomLabel)
    paylineButtonsContainer.addChild(bottomBtn)
    diagonalRefreshFns.push(drawBottomBtn)
    bottomBtn.on('pointerdown', () => {
      diagonalPaylineStates[1] = !diagonalPaylineStates[1]
      drawBottomBtn()
      redrawPaylines()
      updateBetAndSpinState()
    })
  }

  // ALL button: enable all paylines (only when more than one row)
  if (reelHeight > 1) {
    const allBtnY = offsetY + gridHeight + cellHeight * 0.4
    const allBtnWidth = Math.max(rowButtonWidth, extraButtonWidth) * 1.4
    const allBtnHeight = rowButtonHeight * 0.9
    const allBtnCenterX = (leftColumnX + rightColumnX) / 2

    const allBtn = new Container()
    allBtn.x = allBtnCenterX
    allBtn.y = allBtnY
    allBtn.eventMode = 'static'
    allBtn.cursor = 'pointer'

    const allBtnBg = new Graphics()
      .roundRect(-allBtnWidth / 2, -allBtnHeight / 2, allBtnWidth, allBtnHeight, allBtnHeight / 2)
      .fill(0x2a9d8f)
      .stroke({ width: 3, color: 0xf4a261 })

    const allBtnLabel = new Text({
      text: 'ALL',
      style: { fill: 0xffffff, fontSize: allBtnHeight * 0.5, fontWeight: '900' },
    })
    allBtnLabel.anchor.set(0.5)
    allBtn.addChild(allBtnBg, allBtnLabel)
    paylineButtonsContainer.addChild(allBtn)

    allBtn.on('pointerdown', () => {
      paylineStates.fill(true)
      diagonalPaylineStates.fill(true)
      rowButtonBackgrounds.forEach((bg, row) => updateRowButtonVisual(bg, paylineStates[row]))
      diagonalRefreshFns.forEach((fn) => fn())
      redrawPaylines()
      updateBetAndSpinState()
    })
  }

  // PIXI SPIN button under reels
  const buttonWidth = gridWidth * 0.5
  const buttonHeight = cellHeight * 0.6
  const buttonY = offsetY + gridHeight + framePaddingY * 2 + buttonHeight

  const spinButtonContainer = new Container()
  spinButtonContainer.x = offsetX + gridWidth / 2
  spinButtonContainer.y = buttonY
  spinButtonContainer.eventMode = 'static'
  spinButtonContainer.cursor = 'pointer'

  const spinButtonBackground = new Graphics()
    .roundRect(-buttonWidth / 2, -buttonHeight / 2, buttonWidth, buttonHeight, buttonHeight / 2)
    .fill(0xe76f51)
    .stroke({ width: 4, color: 0xf4a261 })

  const spinLabel = new Text({
    text: 'SHOT',
    style: {
      fill: 0xffffff,
      fontSize: buttonHeight * 0.4,
      fontWeight: '900',
      letterSpacing: 4,
    },
  })
  spinLabel.anchor.set(0.5)

  spinButtonContainer.addChild(spinButtonBackground, spinLabel)
  stage.addChild(spinButtonContainer)

  const autoBtnWidth = 80
  const autoBtnHeight = 32
  const autoBtnGap = 8
  const autoButtonContainer = new Container()
  autoButtonContainer.x = spinButtonContainer.x
  autoButtonContainer.y = spinButtonContainer.y + buttonHeight / 2 + autoBtnGap + autoBtnHeight / 2
  autoButtonContainer.eventMode = 'static'
  autoButtonContainer.cursor = 'pointer'

  const autoBtnBg = new Graphics()
  function updateAutoButtonVisual() {
    const isAutoActive = autoSpinEnabled || freeSpinsMode || bonusGameMode
    autoBtnBg
      .clear()
      .roundRect(-autoBtnWidth / 2, -autoBtnHeight / 2, autoBtnWidth, autoBtnHeight, autoBtnHeight / 2)
      .fill(isAutoActive ? 0x2a9d8f : 0x264653)
      .stroke({ width: 3, color: isAutoActive ? 0xf4a261 : 0x1d3557 })
  }

  const autoLabel = new Text({
    text: 'AUTO',
    style: { fill: 0xffffff, fontSize: 14, fontWeight: '900' },
  })
  autoLabel.anchor.set(0.5)
  autoButtonContainer.addChild(autoBtnBg, autoLabel)
  stage.addChild(autoButtonContainer)

  autoButtonContainer.on('pointerdown', () => {
    if (freeSpinsMode || bonusGameMode) return
    autoSpinEnabled = !autoSpinEnabled
    if (!autoSpinEnabled && autoSpinTimeoutId) {
      clearTimeout(autoSpinTimeoutId)
      autoSpinTimeoutId = null
    }
    if (autoSpinEnabled) doSpin()
    updateAutoButtonVisual()
  })

  // PIERCE toggle button - bottom right of the screen
  let pierceEnabled = false
  const pierceBtnWidth = 100
  const pierceBtnHeight = 36
  const pierceMargin = 24

  const pierceBtn = new Container()
  pierceBtn.x = app.renderer.width - pierceMargin - pierceBtnWidth / 2
  pierceBtn.y = app.renderer.height - pierceMargin - pierceBtnHeight / 2
  pierceBtn.eventMode = 'static'
  pierceBtn.cursor = 'pointer'

  const pierceBg = new Graphics()
  function updatePierceBtn() {
    pierceBg.clear()
    pierceBg
      .roundRect(-pierceBtnWidth / 2, -pierceBtnHeight / 2, pierceBtnWidth, pierceBtnHeight, pierceBtnHeight / 2)
      .fill(pierceEnabled ? 0x2a9d8f : 0x264653)
      .stroke({ width: 3, color: pierceEnabled ? 0xf4a261 : 0x1d3557 })
  }
  updatePierceBtn()

  const pierceLabel = new Text({
    text: 'PIERCE',
    style: { fill: 0xffffff, fontSize: 14, fontWeight: '900' },
  })
  pierceLabel.anchor.set(0.5)
  pierceBtn.addChild(pierceBg, pierceLabel)
  stage.addChild(pierceBtn)

  pierceBtn.on('pointerdown', () => {
    pierceEnabled = !pierceEnabled
    updatePierceBtn()
  })

  // BUBBLE toggle - above PIERCE; when on, bubbles appear without fly animation and stay until next spin
  const bubbleBtnWidth = 100
  const bubbleBtnHeight = 36
  const bubbleBtnGap = 10

  const bubbleBtn = new Container()
  bubbleBtn.x = app.renderer.width - pierceMargin - bubbleBtnWidth / 2
  bubbleBtn.y = pierceBtn.y - pierceBtnHeight - bubbleBtnGap
  bubbleBtn.eventMode = 'static'
  bubbleBtn.cursor = 'pointer'

  const bubbleBtnBg = new Graphics()
  function updateBubbleBtn() {
    bubbleBtnBg.clear()
    bubbleBtnBg
      .roundRect(-bubbleBtnWidth / 2, -bubbleBtnHeight / 2, bubbleBtnWidth, bubbleBtnHeight, bubbleBtnHeight / 2)
      .fill(bubbleAnimationEnabled ? 0x2a9d8f : 0x264653)
      .stroke({ width: 3, color: bubbleAnimationEnabled ? 0xf4a261 : 0x1d3557 })
  }
  updateBubbleBtn()

  const bubbleBtnLabel = new Text({
    text: 'BUBBLE',
    style: { fill: 0xffffff, fontSize: 14, fontWeight: '900' },
  })
  bubbleBtnLabel.anchor.set(0.5)
  bubbleBtn.addChild(bubbleBtnBg, bubbleBtnLabel)
  stage.addChild(bubbleBtn)

  bubbleBtn.on('pointerdown', () => {
    bubbleAnimationEnabled = !bubbleAnimationEnabled
    updateBubbleBtn()
  })

  const betPill = createPill('Ammo per shot: 0')
  stage.addChild(betPill.container)

  function updateSpinButtonVisual(canSpin: boolean) {
    spinButtonBackground
      .clear()
      .roundRect(-buttonWidth / 2, -buttonHeight / 2, buttonWidth, buttonHeight, buttonHeight / 2)
      .fill(canSpin ? 0xe76f51 : 0x555555)
      .stroke({ width: 4, color: canSpin ? 0xf4a261 : 0x333333 })

    spinLabel.alpha = canSpin ? 1 : 0.6
    spinButtonContainer.cursor = canSpin ? 'pointer' : 'default'
    spinButtonContainer.eventMode = canSpin ? 'static' : 'none'
  }

  function setPaylineButtonsLocked(locked: boolean) {
    paylineButtonsContainer.eventMode = locked ? 'none' : 'static'
    paylineButtonsContainer.cursor = locked ? 'default' : 'pointer'
    paylineButtonsContainer.alpha = locked ? 0.6 : 1
    for (const child of paylineButtonsContainer.children) {
      const c = child as Container
      c.eventMode = locked ? 'none' : 'static'
      c.cursor = locked ? 'default' : 'pointer'
    }
  }

  function updateBetAndSpinState() {
    const enabledLines = getEnabledPaylines()

    if (bonusGameMode) {
      betPill.setText(`BONUS SHOTS: ${bonusSpinsRemaining}`)
    } else if (freeSpinsMode) {
      betPill.setText(`FREE SHOTS: ${freeSpinsRemaining}`)
    } else {
      betPill.setText(`Ammo per shot: ${enabledLines}`)
    }
    betPill.container.x = spinButtonContainer.x - betPill.getWidth() / 2

    const reelFrameBottom = offsetY + gridHeight + framePaddingY
    const spinButtonTop = spinButtonContainer.y - buttonHeight / 2
    const gapCenterY = (reelFrameBottom + spinButtonTop) / 2
    betPill.container.y = gapCenterY - betPill.getHeight() / 2

    const canSpin = !isSpinning && !bonusGameMode && (
      freeSpinsMode
        ? freeSpinsRemaining > 0
        : enabledLines > 0 && money >= enabledLines
    )
    updateSpinButtonVisual(canSpin)
    setPaylineButtonsLocked(freeSpinsMode || bonusGameMode)
    updateStageBackground()
    updateAutoButtonVisual()
  }

  function doSpin() {
    if (isSpinning) return
    if (bonusGameMode) {
      if (bonusSpinsRemaining <= 0) return
      bonusSpinsRemaining--
    } else if (freeSpinsMode) {
      if (freeSpinsRemaining <= 0) return
      freeSpinsRemaining--
    } else {
      const enabledLines = getEnabledPaylines()
      if (enabledLines <= 0 || money < enabledLines) return
      money -= enabledLines
      totalMoneySpent += enabledLines
      updateHud(app.renderer.width)
      updateTargetsDisplay()
    }
    isSpinning = true
    spinElapsedMs = 0
    resetSymbolsAlpha()
    drawHighlights([])
    drawBubbles([])
    updateCombinationsList([], 0)
    updateBetAndSpinState()
  }

  function scheduleAutoSpinIfNeeded() {
    if (isSpinning) return
    const shouldAuto = bonusGameMode || freeSpinsMode || autoSpinEnabled
    if (!shouldAuto) return
    const canSpinNow = bonusGameMode
      ? bonusSpinsRemaining > 0
      : freeSpinsMode
        ? freeSpinsRemaining > 0
        : getEnabledPaylines() > 0 && money >= getEnabledPaylines()
    if (!canSpinNow) return
    if (autoSpinTimeoutId) clearTimeout(autoSpinTimeoutId)
    const delayMs = bonusGameMode ? AUTO_DELAY_BONUS_MS : AUTO_DELAY_NORMAL_MS
    autoSpinTimeoutId = setTimeout(() => {
      autoSpinTimeoutId = null
      doSpin()
    }, delayMs)
  }

  spinButtonContainer.on('pointerdown', () => {
    doSpin()
  })

  addButton.on('pointerdown', () => {
    const addAmount = typeof game.money === 'number' ? game.money : 100
    money = Math.floor(money + addAmount)
    updateHud(app.renderer.width)
    updateBetAndSpinState()
  })

  // Initial layout so BET field is positioned correctly on load
  updateBetAndSpinState()

  app.ticker.add((ticker) => {
    const deltaMs = ticker.deltaMS

    if (isSpinning) {
      spinElapsedMs += deltaMs
      const scrollOffset = (spinElapsedMs / 1000) * spinSpeed
      const offset = scrollOffset % cellHeight
      for (let col = 0; col < reelColumnContainers.length; col++) {
        const direction = col % 2 === 0 ? 1 : -1
        reelColumnContainers[col].y =
          baseSymbolsY + (direction > 0 ? offset : cellHeight - offset)
      }
      if (bonusGameMode && fixedWildCells.size > 0) {
        for (const key of fixedWildCells) {
          const [r, c] = key.split(',').map(Number)
          const column = reelColumnContainers[c]
          const cellContainer = column.children[r] as Container
          cellContainer.y = offsetY + r * cellHeight + cellHeight / 2 - column.y
        }
      }

      const effectiveSpinDurationMs = bonusGameMode ? bonusSpinDurationMs : spinDurationMs
      if (spinElapsedMs >= effectiveSpinDurationMs) {
        isSpinning = false
        spinElapsedMs = 0
        drawRandomSymbols()
        if (bonusGameMode) {
          const paylinePathsForFixedWilds: number[][] = []
          for (let row = 0; row < reelHeight; row++) {
            if (!paylineStates[row]) continue
            paylinePathsForFixedWilds.push(Array.from({ length: reelWidth }, () => row))
          }
          for (let i = 0; i < diagonalPaylineSpecs.length; i++) {
            if (!diagonalPaylineStates[i]) continue
            const spec = diagonalPaylineSpecs[i]
            paylinePathsForFixedWilds.push(pathFromFirstColDiagonal(spec.startRow, reelWidth, reelHeight, spec.direction))
          }
          const positionsOnPaylinesForFixedWilds = new Set<string>()
          for (const path of paylinePathsForFixedWilds) {
            for (let col = 0; col < reelWidth; col++) positionsOnPaylinesForFixedWilds.add(`${path[col]},${col}`)
          }
          const newWildCells: { row: number; col: number }[] = []
          for (let r = 0; r < reelHeight; r++) {
            for (let c = 0; c < reelWidth; c++) {
              const key = `${r},${c}`
              if (
                positionsOnPaylinesForFixedWilds.has(key) &&
                symbolMap.get(reelGrid[r][c])?.type === 'wild' &&
                !fixedWildCells.has(key)
              ) {
                fixedWildCells.add(key)
                newWildCells.push({ row: r, col: c })
                bonusSpinsRemaining = 3
              }
            }
          }
          if (newWildCells.length > 0) {
            drawHighlights(newWildCells)
            drawBubbles([], undefined, undefined, {
              cells: newWildCells,
              getBonusSpinsPillCenter: () => ({
                x: betPill.container.x + betPill.getWidth() / 2,
                y: betPill.container.y + betPill.getHeight() / 2,
              }),
            })
          }
          const allReelsAllWilds = Array.from({ length: reelHeight * reelWidth }, (_, i) => {
            const r = Math.floor(i / reelWidth)
            const c = i % reelWidth
            return symbolMap.get(reelGrid[r][c])?.type === 'wild'
          }).every(Boolean)
          if (allReelsAllWilds) {
            bonusSpinsRemaining = 0
          }
          if (bonusSpinsRemaining === 0) {
            const { profitToAdd, extraToAdd, freeSpinsAwarded, scatterCells, winningCells, negativeModifierCells, combinations } =
              evaluateWins()
            winningCells.push(...[])
            profit += profitToAdd
            money += extraToAdd
            if (freeSpinsAwarded > 0) {
              freeSpinsRemaining += freeSpinsAwarded
              freeSpinsMode = true
            }
            const scoreThisSpin = combinations.reduce((s, c) => s + c.profit * 2 + c.extra * 1, 0)
            score += scoreThisSpin
            drawHighlights(winningCells, negativeModifierCells)
            setSymbolsAlphaFromWins(winningCells)
            addTargetProgressFromWinningCells(winningCells)
            const hasScatterBubbles = scatterCells.length > 0
            drawBubbles(
              combinations,
              hasScatterBubbles
                ? {
                    scatterCells,
                    getFreeSpinsPillCenter: () => ({
                      x: betPill.container.x + betPill.getWidth() / 2,
                      y: betPill.container.y + betPill.getHeight() / 2,
                    }),
                  }
                : undefined,
              undefined,
            )
            updateCombinationsList(combinations, scoreThisSpin, {
              scatterCount: scatterCells.length,
              freeSpinsAwarded,
            })
            if (combinations.length > 0 || hasScatterBubbles) {
              setTimeout(() => updateHud(app.renderer.width), BUBBLE_FLY_DURATION_MS)
            } else {
              updateHud(app.renderer.width)
            }
            highlightBlinkPhase = 0
            bonusGameMode = false
            fixedWildCells.clear()
            levelProgress = 0
            updateLevelProgressBar()
            advanceToNextLevel()
            if (savedFreeSpinsRemaining > 0) {
              freeSpinsRemaining = savedFreeSpinsRemaining
              freeSpinsMode = true
              savedFreeSpinsRemaining = 0
            }
          }
          updateBetAndSpinState()
          scheduleAutoSpinIfNeeded()
        } else {
          const bonusCells: { row: number; col: number; progress: number }[] = []
          let justTriggeredBonusGame = false
          if (levelHasBonus) {
            const paylinePathsForBonus: number[][] = []
            for (let row = 0; row < reelHeight; row++) {
              if (!paylineStates[row]) continue
              paylinePathsForBonus.push(Array.from({ length: reelWidth }, () => row))
            }
            for (let i = 0; i < diagonalPaylineSpecs.length; i++) {
              if (!diagonalPaylineStates[i]) continue
              const spec = diagonalPaylineSpecs[i]
              paylinePathsForBonus.push(pathFromFirstColDiagonal(spec.startRow, reelWidth, reelHeight, spec.direction))
            }
            const positionsOnPaylinesForBonus = new Set<string>()
            for (const path of paylinePathsForBonus) {
              for (let col = 0; col < reelWidth; col++) positionsOnPaylinesForBonus.add(`${path[col]},${col}`)
            }
            let bonusSum = 0
            for (let r = 0; r < reelHeight; r++) {
              for (let c = 0; c < reelWidth; c++) {
                if (!positionsOnPaylinesForBonus.has(`${r},${c}`)) continue
                const sym = symbolMap.get(reelGrid[r][c])
                if (sym?.type === 'bonus' && sym.progress != null) {
                  bonusSum += sym.progress
                  bonusCells.push({ row: r, col: c, progress: sym.progress })
                }
              }
            }
            levelProgress = Math.min(100, levelProgress + bonusSum)
            if (levelProgress >= 100) {
              if (freeSpinsMode) {
                savedFreeSpinsRemaining = freeSpinsRemaining
                freeSpinsRemaining = 0
                freeSpinsMode = false
                bonusGameMode = true
                bonusSpinsRemaining = 3
                fixedWildCells.clear()
                levelProgress = 0
                updateLevelProgressBar()
                justTriggeredBonusGame = true
              } else {
                bonusGameMode = true
                bonusSpinsRemaining = 3
                fixedWildCells.clear()
                levelProgress = 0
                updateLevelProgressBar()
                justTriggeredBonusGame = true
              }
            }
          }
          const { profitToAdd, extraToAdd, freeSpinsAwarded, scatterCells, winningCells, negativeModifierCells, combinations } = evaluateWins()
          winningCells.push(...bonusCells.map(({ row, col }) => ({ row, col })))
          profit += profitToAdd
          money += extraToAdd
          if (freeSpinsAwarded > 0) {
            freeSpinsRemaining += freeSpinsAwarded
            freeSpinsMode = true
          }
          const scoreThisSpin = combinations.reduce((s, c) => s + c.profit * 2 + c.extra * 1, 0)
          score += scoreThisSpin
          drawHighlights(
            winningCells,
            negativeModifierCells,
            bonusCells.map(({ row, col }) => ({ row, col })),
          )
          setSymbolsAlphaFromWins(winningCells)
          addTargetProgressFromWinningCells(winningCells)
          const hasScatterBubbles = scatterCells.length > 0
          const hasBonusBubbles = bonusCells.length > 0
          const bonusGameTriggerGetters = {
            getProgressBarCenter: () => ({
              x: levelBarX + levelBarWidth / 2,
              y: levelProgressContainer.y + levelTitleHeight + levelGap + levelBarHeight / 2,
            }),
            getBonusSpinsPillCenter: () => ({
              x: betPill.container.x + betPill.getWidth() / 2,
              y: betPill.container.y + betPill.getHeight() / 2,
            }),
          }
          drawBubbles(
            combinations,
            hasScatterBubbles
              ? {
                  scatterCells,
                  getFreeSpinsPillCenter: () => ({
                    x: betPill.container.x + betPill.getWidth() / 2,
                    y: betPill.container.y + betPill.getHeight() / 2,
                  }),
                }
              : undefined,
            hasBonusBubbles
              ? {
                  bonusCells,
                  getProgressBarCenter: () => ({
                    x: levelBarX + levelBarWidth,
                    y: levelProgressContainer.y + levelTitleHeight + levelGap + levelBarHeight / 2,
                  }),
                }
              : undefined,
            undefined,
            justTriggeredBonusGame ? bonusGameTriggerGetters : undefined,
          )
          updateCombinationsList(combinations, scoreThisSpin, {
            scatterCount: scatterCells.length,
            freeSpinsAwarded,
          }, hasBonusBubbles ? { bonusCount: bonusCells.length, progressAdded: bonusCells.reduce((s, c) => s + c.progress, 0) } : undefined)
          if (hasBonusBubbles) {
            setTimeout(() => updateLevelProgressBar(), BUBBLE_FLY_DURATION_MS)
          } else {
            updateLevelProgressBar()
          }
          if (combinations.length > 0 || hasScatterBubbles || hasBonusBubbles || justTriggeredBonusGame) {
            setTimeout(() => updateHud(app.renderer.width), BUBBLE_FLY_DURATION_MS)
          } else {
            updateHud(app.renderer.width)
          }
          highlightBlinkPhase = 0
          if (freeSpinsRemaining === 0) freeSpinsMode = false
          updateBetAndSpinState()
          scheduleAutoSpinIfNeeded()
        }
      }
    }

    if (highlightsContainer.children.length > 0) {
      highlightBlinkPhase += deltaMs
      highlightsContainer.alpha = 0.3 + 0.7 * Math.sin((highlightBlinkPhase / 200) * Math.PI * 2)
    } else {
      highlightsContainer.alpha = 1
    }
  })

  function fitStageToScreen() {
    const w = app.renderer.width
    const h = app.renderer.height
    const scale = Math.min(w / designWidth, h / designHeight)
    stage.scale.set(scale)
    stage.x = (w - designWidth * scale) / 2
    stage.y = (h - designHeight * scale) / 2
  }

  fitStageToScreen()
  window.addEventListener('resize', fitStageToScreen)
}

createPixiSlotGame().catch((error) => {
  console.error('Failed to initialize Pixi slot game', error)
})

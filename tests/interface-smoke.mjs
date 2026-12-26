import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { dialog } from 'electron'

import { catalogSize, longTitle } from './fixtures/interface-catalog.mjs'

export async function verifyInterface({ player, run, click, waitFor, waitForAudio, folder, pendingRows, importLabel, v8 }) {
  const { webContents } = player
  const output = process.env.MUSTPLAY_SCREENSHOTS
  const queueToggle = '.queue-toggle'
  const noOverflow = String.raw`(() => {
    const main = document.querySelector('main')
    const player = document.querySelector('footer')
    const queue = document.querySelector('.queue-panel')
    const scroll = document.scrollingElement
    return [main, player, queue, scroll].every(element =>
      element.scrollWidth <= element.clientWidth) &&
      main.getBoundingClientRect().bottom <= player.getBoundingClientRect().top &&
      (queue.hidden || queue.getBoundingClientRect().bottom <= player.getBoundingClientRect().top) &&
      scroll.scrollHeight === scroll.clientHeight
  })()`
  const key = keyCode => {
    webContents.sendInputEvent({ type: 'keyDown', keyCode })
    if (keyCode === 'Enter' || keyCode === 'Space') {
      webContents.sendInputEvent({ type: 'char', keyCode: keyCode === 'Enter' ? '\r' : ' ' })
    }
    webContents.sendInputEvent({ type: 'keyUp', keyCode })
  }
  const focus = selector => run('document.querySelector(' + JSON.stringify(selector) + ').focus()')
  const setInput = (selector, value) => run(`(() => {
    const input = document.querySelector(${JSON.stringify(selector)});
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, ${JSON.stringify(value)});
    input.dispatchEvent(new Event('input', { bubbles: true }));
  })()`)
  const size = async (width, height) => {
    player.setContentSize(width, height)
    await waitFor('innerWidth === ' + width + ' && innerHeight === ' + height, 'viewport ' + width + ' × ' + height)
    assert.equal(await run(noOverflow), true, `viewport ${width} × ${height}: ` + await run(`JSON.stringify(
      [...document.querySelectorAll('main, footer, .playlist-collection, .playlist-content, .playlist-detail, .playlist-shelf')]
        .map(element => [element.className, element.clientWidth, element.scrollWidth]))`))
  }
  const capture = async name => {
    if (!output) return
    await run('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))')
    await mkdir(output, { recursive: true })
    const image = await webContents.capturePage()
    assert.equal(image.isEmpty(), false)
    await writeFile(join(output, name + '.png'), image.toPNG())
  }
  const openPicker = async (selector, direction) => {
    const target = 'document.querySelector(' + JSON.stringify(selector) + ')'
    await waitFor(target + ' && !' + target + '.disabled', 'picker is enabled')
    await focus(selector)
    key('Space')
    await waitFor(target + '.matches(":open")', 'picker opens by keyboard')
    const layout = await run(`(() => {
      const select = ${target}
      const picker = getComputedStyle(select, '::picker(select)')
      const control = select.getBoundingClientRect()
      const first = select.options[0].getBoundingClientRect()
      return {
        appearance: picker.appearance, background: picker.backgroundColor,
        expectedBackground: getComputedStyle(document.querySelector('.player')).backgroundColor,
        fits: first.width > 0 && first.left >= 0 && first.right <= innerWidth && first.top >= 0 && first.bottom <= innerHeight,
        above: first.bottom <= control.top, below: first.top >= control.bottom,
      }
    })()`)
    assert.equal(layout.appearance, 'base-select', selector)
    assert.equal(layout.background, layout.expectedBackground, selector)
    assert.ok(layout.fits && (direction ? layout[direction] : layout.above || layout.below), JSON.stringify({ selector, ...layout }))
  }
  const closePicker = async selector => {
    key('Escape')
    const target = 'document.querySelector(' + JSON.stringify(selector) + ')'
    await waitFor('!' + target + '.matches(":open") && document.activeElement === ' + target, 'Escape closes picker and restores focus')
  }
  const mouseClick = async selector => {
    const point = await run(`(() => {
      const { x, y, width, height } = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect()
      return { x: Math.round(x + width / 2), y: Math.round(y + height / 2) }
    })()`)
    webContents.sendInputEvent({ type: 'mouseDown', button: 'left', clickCount: 1, ...point })
    webContents.sendInputEvent({ type: 'mouseUp', button: 'left', clickCount: 1, ...point })
  }
  const openQueue = async () => {
    await focus(queueToggle)
    key('Enter')
    await waitFor('document.activeElement.matches(".queue-heading button") && ' +
      '!document.querySelector(".queue-panel").hidden', 'queue close button receives focus')
  }

  await size(1280, 800)
  await capture('05-library-empty-1280x800')
  await click('Моя волна')
  assert.equal(await run('document.querySelector(".wave-start .primary").disabled'), true)
  await click('Открыть библиотеку')
  assert.equal(await run('document.activeElement.getAttribute("aria-label")'), 'Библиотека')
  dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] })
  await click(importLabel)
  await waitFor('document.querySelectorAll("tbody tr").length === 100', 'first page of the synthetic library')
  const libraryPager = '[aria-label="Страницы библиотеки"]'
  const libraryNext = libraryPager + ' [aria-label="Следующая страница"]'
  player.focus()
  webContents.focus()
  const sortPicker = 'select[aria-label="Сортировка"]'
  await openPicker(sortPicker, 'below')
  await capture('10-sort-picker')
  key('Down')
  key('Enter')
  await waitFor('document.querySelector(".sort-control select").value === "title"', 'sorting choice applies by keyboard')
  await openPicker(sortPicker)
  key('Up')
  key('Enter')
  await waitFor('document.querySelector(".sort-control select").value === ""', 'restore import order')
  await focus(libraryNext)
  key('Enter')
  await waitFor('document.querySelectorAll("tbody tr").length === ' + (catalogSize - 100), 'second page renders the remaining tracks')
  assert.equal(await run('document.activeElement.matches(' + JSON.stringify(libraryNext) + ')'), true)
  await setInput('.search-control input', 'Полевая запись · 120')
  await waitFor('document.querySelectorAll("tbody tr").length === 1 && ' +
    'document.querySelector("tbody .track-name").textContent === "Полевая запись · 120"', 'search includes tracks outside the first page')
  await setInput('.search-control input', '')
  await waitFor('document.querySelector("tbody .track-name").textContent === ' + JSON.stringify(longTitle), 'clearing search returns to first page')
  await run('document.querySelector("main").scrollTop = 0')
  assert.equal(await run('document.querySelector(".import-result") === null'), true)

  await waitFor('document.querySelector("tbody img")?.naturalWidth > 0', 'embedded cover decoded')
  assert.equal(await run('!document.querySelector("tbody tr:first-child img") && ' +
    '!!document.querySelector("tbody tr:first-child .artwork [data-icon=music]")'), true)

  player.focus()
  webContents.focus()
  await focus('nav button[aria-label="Библиотека"]')
  key('Tab')
  await waitFor('document.activeElement.getAttribute("aria-label") === "Поиск"', 'navigation is in the tab order')
  key('Tab')
  await waitFor('document.activeElement.getAttribute("aria-label") === "Моя волна"', 'navigation is in the tab order')
  await waitFor('!document.querySelector(".play-button").disabled', 'keyboard play control is ready')
  await focus('footer .play-button')
  assert.equal(await run('document.activeElement.matches(".play-button")'), true)
  key('Enter')
  const source = await waitForAudio('!audio.paused && audio.currentTime > 0.1', 'keyboard starts playback')
  await waitFor('document.querySelectorAll(".playing-mark[data-playing=true] i").length === 3', 'one active track shows three bars')
  await run('void (window.originalAudio = document.querySelector("audio"))')

  await focus('nav button[aria-label="Моя волна"]')
  key('Enter')
  await waitFor('document.querySelector("nav [aria-current]").getAttribute("aria-label") === "Моя волна"', 'keyboard opens Wave')
  await click('Плейлисты')
  await waitForAudio('audio === window.originalAudio && !audio.paused && audio.src === ' + JSON.stringify(source), 'same audio plays across all sections')
  await waitFor('!document.querySelector(".play-button").disabled', 'keyboard play control is ready')
  await focus('footer .play-button')
  assert.equal(await run('document.activeElement.matches(".play-button")'), true)
  key('Enter')
  await waitForAudio('audio.paused', 'keyboard pauses playback')
  await waitFor('document.querySelector(".playing-mark")?.dataset.playing === "false"', 'paused track retains its marker')

  const events = () => run('window.mustplay.getListeningData().then(data => data.events)')
  await waitFor('(async () => (await window.mustplay.getListeningData()).events.length === 1)()', 'one started event')
  const initialEvents = await events()
  assert.deepEqual(initialEvents.map(event => event.type), ['started'])
  await click('Библиотека')
  await click('Воспроизвести следующим: ' + longTitle)
  await click('Добавить в очередь: ' + longTitle)
  await waitFor('!!document.querySelector("[data-track-action=append][data-confirmed=true] [data-icon=check]")', 'accepted queue addition shows a check')
  const pending = await run('window.mustplay.getPlaybackSession().then(session => session.queue.pending.length)')
  assert.equal(pending, catalogSize + 1)
  assert.equal(await run('document.querySelector(".queue-panel").hidden'), true)
  await click('Лайк текущему треку')
  await waitFor('(async () => (await window.mustplay.getListeningData()).preferences.some(item => item.liked))()', 'player saves like')
  await waitFor('!!document.querySelector("tbody button[aria-pressed=true]")', 'track row reflects the player like')

  for (const [width, height] of [[620, 700], [900, 700], [1280, 800], [1480, 1024]]) {
    await size(width, height)
    const playerHeight = await run('document.querySelector("footer").getBoundingClientRect().height')
    const mainWidth = await run('document.querySelector("main").getBoundingClientRect().width')
    await openQueue()
    assert.equal(await run(noOverflow), true)
    assert.equal(await run('document.querySelector("footer").getBoundingClientRect().height'), playerHeight)
    assert.equal(await run('document.querySelector("main").inert'), width < 1080)
    assert.equal(await run('document.querySelector(".section-nav").inert'), width < 1080)
    assert.equal(await run('!document.querySelector(".queue-scrim").hidden'), width < 1080)
    const openedWidth = await run('document.querySelector("main").getBoundingClientRect().width')
    assert.ok(width < 1080 ? openedWidth === mainWidth : openedWidth < mainWidth)
    const firstPage = await pendingRows()
    assert.equal(firstPage.length, 100)
    const queuePager = '[aria-label="Страницы очереди"]'
    const pageQueue = async label => run('document.querySelector(' + JSON.stringify(queuePager + ' [aria-label="' + label + '"]') + ').click()')
    await pageQueue('Следующая страница')
    await waitFor('document.querySelectorAll(".queue-list li").length === ' + (pending - 100), 'queue second page is reachable')
    const rows = [...firstPage, ...await pendingRows()]
    assert.equal(rows.length, pending)
    assert.equal(rows.filter(row => row.title === longTitle).length, 2)
    assert.equal(new Set(rows.map(row => row.id)).size, pending)
    await pageQueue('Предыдущая страница')
    await waitFor('document.querySelectorAll(".queue-list li").length === 100', 'queue returns to the first page')
    assert.equal(await run(String.raw`(() => {
      const main = document.querySelector('main')
      const queue = document.querySelector('.queue-body')
      const previous = main.scrollTop
      queue.scrollTop = queue.scrollHeight
      const independent = queue.scrollTop > 0 && main.scrollTop === previous
      queue.scrollTop = 0
      return independent
    })()`), true)
    if (width === 620) {
      assert.equal(await run(String.raw`(() => {
        const title = document.querySelector('tbody .track-name')
        return title.scrollWidth > title.clientWidth &&
          getComputedStyle(document.querySelector('.album-column')).display === 'none' &&
          getComputedStyle(document.querySelector('.format-column')).display === 'none'
      })()`), true)
      key('Tab')
      await waitFor('document.activeElement.textContent === "Очистить ожидающие"', 'queue has a predictable tab order')
      await capture('04-queue-overlay-620x700')
    }
    if (width === 900) {
      await focus('.queue-list li:last-child [data-move="1"]')
      key('Enter')
      await waitFor('document.activeElement.closest("li")?.dataset.queueEntry === ' +
        JSON.stringify(rows[99].id), 'moving down across pages keeps the moved row focused')
      assert.equal((await pendingRows())[0].id, rows[99].id)
      await focus('.queue-list li:first-child [data-move="-1"]')
      key('Enter')
      await waitFor('document.activeElement.closest("li")?.dataset.queueEntry === ' +
        JSON.stringify(rows[99].id) + ' && document.querySelectorAll(".queue-list li").length === 100',
      'moving up across pages keeps the moved row focused')
      assert.deepEqual(await pendingRows(), firstPage)
    }
    if (width === 1280) await capture('03-queue-docked-1280x800')
    key('Escape')
    await waitFor('document.querySelector(".queue-panel").hidden && document.activeElement.matches(".queue-toggle")', 'Escape closes queue and restores focus')
    await waitFor('getComputedStyle(document.querySelector(".queue-panel")).display === "none"', 'queue exit completes before resizing')
    if (width === 620 && v8) {
      const repeat = '.repeat-control'
      await mouseClick(repeat)
      await waitFor('document.querySelector(".repeat-control").dataset.repeat === "all"', 'repeat all by mouse')
      assert.equal(await run('getComputedStyle(document.querySelector(".repeat-control")).outlineStyle'), 'none')
      await waitFor('!document.querySelector(".repeat-control").getAnimations().some(animation => animation.playState === "running")',
        'repeat active background settles')
      const activeBackground = await run('getComputedStyle(document.querySelector(".repeat-control")).backgroundColor')
      await focus(repeat)
      key('Enter')
      await waitFor('document.querySelector(".repeat-control span")?.textContent === "1"', 'repeat one by keyboard')
      assert.equal(await run('getComputedStyle(document.querySelector(".repeat-control")).backgroundColor'), activeBackground)
      key('Enter')
      await waitFor('document.querySelector(".repeat-control").dataset.repeat === "off"', 'repeat returns to off')
    } else if (width === 620) {
      const repeatPicker = 'select[aria-label="Режим повтора"]'
      await openPicker(repeatPicker, 'above')
      await capture('11-repeat-picker')
      await closePicker(repeatPicker)
      await mouseClick(repeatPicker)
      await waitFor('document.querySelector(".repeat-control select").matches(":open")', 'repeat opens by mouse')
      await mouseClick(repeatPicker + ' option[value="one"]')
      await waitFor('document.querySelector(".repeat-control select").value === "one"', 'repeat choice applies by mouse')
      await openPicker(repeatPicker, 'above')
      key('Up')
      key('Up')
      key('Enter')
      await waitFor('document.querySelector(".repeat-control select").value === "off"', 'repeat restored to off')
    }
  }
  assert.deepEqual(await events(), initialEvents)
  assert.equal(await run('document.querySelectorAll("audio").length'), 1)
  await capture('01-library-1480x1024')

  await click('Добавить в плейлист: ' + longTitle)
  await waitFor('document.activeElement.textContent.trim() === "Создать плейлист"', 'library shortcut focuses the first playlist action')
  await click('Создать плейлист')
  await setInput('[aria-label="Название плейлиста"]', 'Ночная смена')
  await click('Сохранить')
  await waitFor('!!document.querySelector(".playlist-result [data-requested]")', 'requested track is highlighted')
  await click('Добавить: ' + longTitle)
  await waitFor('!!document.querySelector(".playlist-track")', 'track added via the library shortcut')
  for (const [index, title] of ['Полярная ночь', 'Километр тишины'].entries()) {
    await click('Библиотека')
    await click('Добавить в плейлист: ' + title)
    await waitFor('document.activeElement.matches(".playlist-result [data-requested]")', 'library shortcut focuses the track picker')
    await click('Добавить: ' + title)
    await waitFor('document.querySelectorAll(".playlist-track").length === ' + (index + 2), 'another track added')
  }
  await run('document.querySelector("main").scrollTop = 0')
  await capture('06-playlists-1480x1024')
  await click('Переименовать')
  const longName = 'Очень длинное название плейлиста для проверки переноса в компактном окне'
  await setInput('[aria-label="Название плейлиста"]', longName)
  await click('Сохранить')
  await waitFor('document.querySelector(".playlist-identity h2").textContent === ' + JSON.stringify(longName), 'long playlist name is shown in the detail header')
  for (const [width, height] of [[620, 700], [900, 700], [1280, 800], [1480, 1024]]) await size(width, height)
  await size(620, 700)
  assert.equal(await run('document.querySelector(".playlist-choice[aria-current] strong").textContent'), longName)
  await setInput('[aria-label="Найти трек для добавления"]', 'Glass Harbor')
  await waitFor('document.querySelectorAll(".playlist-result").length === 1', 'library search narrows results')
  await capture('13-playlist-library-search')
  await click('Удалить плейлист')
  await waitFor('document.activeElement.textContent === "Отмена"', 'delete confirmation starts on the safe action')
  assert.match(await run('document.querySelector(".playlist-confirm").innerText'), new RegExp(longName))
  await capture('07-playlist-delete-620x700')
  key('Escape')
  await waitFor('!document.querySelector(".playlist-confirm") && document.activeElement.textContent === "Удалить плейлист"', 'Escape cancels deletion and restores focus')
  assert.equal(await run('document.querySelectorAll(".playlist-track").length'), 3)

  await size(900, 700)
  await click('Настройки')
  await click('Воспроизведение')
  const pulse = 'input[aria-label="Сила пульсации"]'
  await waitFor('document.querySelector(' + JSON.stringify(pulse) + ')?.disabled === false', 'pulse slider ready')
  await setInput(pulse, '0')
  await waitFor('(async () => (await window.mustplay.getWavePulse()) === 0)()', 'pulse can be disabled')
  await click('Моя волна')
  await focus('input[name="wave-mode"]:checked')
  key('Right')
  await waitFor('(async () => (await window.mustplay.getWaveMode()) === "discovery")()', 'arrow key changes the Wave mode')
  await waitFor('document.querySelector(\'input[value="discovery"]\').checked', 'selected mode reflected on the page')
  assert.deepEqual(await events(), initialEvents)
  await click('Запустить волну')
  await waitForAudio('!audio.paused && audio.currentTime > 0.1', 'Wave starts from its dedicated section')
  assert.equal(await run('getComputedStyle(document.querySelector(".wave-art"), "::before").opacity'), '0')
  await click('Настройки')
  await setInput(pulse, '300')
  await click('Моя волна')
  assert.equal(await run('document.querySelector(".wave-art").style.getPropertyValue("--wave-intensity")'), '3')
  await waitFor('Number(document.querySelector(".wave-art").style.getPropertyValue("--wave-level")) > 0.01', 'Wave pulses from decoded audio')
  assert.equal(await run('document.querySelector("audio") === window.originalAudio'), true)
  await click('Без звука')
  await waitFor('Number(document.querySelector(".wave-art").style.getPropertyValue("--wave-level")) < 0.01', 'Wave settles when muted')
  await click('Без звука')
  await waitFor('Number(document.querySelector(".wave-art").style.getPropertyValue("--wave-level")) > 0.01', 'Wave follows audio after unmuting')
  await waitFor('document.querySelector(".wave-status[role=status]")?.innerText.includes("Сейчас играет")', 'Wave reports active playback')
  assert.equal(await run('document.querySelector(".wave-now strong").textContent === document.querySelector("footer .track-name").textContent'), true)
  assert.equal(await run('document.querySelector(".wave-mode[data-selected=true] input").value'), 'discovery')
  await capture('02-wave-900x700')
  await waitFor('!!document.querySelector(".wave-explanation summary")', 'Wave explanation is available')
  await click('Пауза')
  await waitForAudio('audio.paused', 'Pause before capturing the explanation')
  await waitFor('!document.querySelector(".wave-art").style.getPropertyValue("--wave-level")', 'Wave pulse stops with playback')
  await run('document.querySelector(".wave-explanation summary").click()')
  await waitFor('document.querySelector(".wave-explanation").open', 'short explanation opens')
  await capture('08-wave-explanation-900x700')
  await size(1280, 900)
  await run('document.querySelector(".wave-diagnostics summary").click()')
  await waitFor('document.querySelector(".wave-diagnostics").open', 'technical details open')
  await run(`(async () => {
    document.querySelector(".wave-diagnostics").scrollIntoView({ block: "center" })
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  })()`)
  await capture('09-wave-diagnostics-1280x900')

  await size(900, 700)
  await click('Библиотека')
  const libraryScroll = await run(`(() => {
    const content = document.querySelector('main')
    content.scrollTop = 380
    return content.scrollTop
  })()`)
  assert.ok(libraryScroll > 0)
  await click('Моя волна')
  await click('Библиотека')
  assert.equal(await run('document.querySelector("main").scrollTop'), libraryScroll)

  await openQueue()
  key('Escape')
  await openQueue()
  assert.equal(await run('document.querySelector(".queue-panel").inert'), false)
  key('Escape')
  await waitFor('getComputedStyle(document.querySelector(".queue-panel")).display === "none"', 'compact queue finishes closing')

  webContents.debugger.attach('1.3')
  try {
    await webContents.debugger.sendCommand('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
    })
    await waitFor('matchMedia("(prefers-reduced-motion: reduce)").matches', 'reduced motion is active')
    await openQueue()
    assert.equal(await run('getComputedStyle(document.querySelector(".queue-panel")).transitionDuration'), '0s, 0s, 0s')
    key('Escape')
    await waitFor('document.activeElement.matches(".queue-toggle") && document.querySelector(".queue-panel").inert', 'reduced-motion close restores focus')
  } finally {
    webContents.debugger.detach()
  }

  await click('Полярная ночь')
  await waitFor('document.querySelector("footer .cover-layer img")?.naturalWidth > 0', 'first player cover is decoded')
  const coverWidth = await run('document.querySelector("footer .playback-artwork").offsetWidth')
  await click('Километр тишины')
  await click('Полярная ночь')
  await click('Километр тишины')
  const latestCover = await run(`(async () => (await window.mustplay.getTracks())
    .find(track => track.title === 'Километр тишины').artworkUrl)()`)
  await waitFor(`(() => {
    const image = document.querySelector('footer .cover-layer img')
    return image?.naturalWidth > 0 && image.src === ${JSON.stringify(latestCover)} &&
      document.querySelector('footer .track-name').textContent === 'Километр тишины'
  })()`, 'rapid selection leaves the newest cover visible')
  assert.equal(await run('document.querySelector("footer .playback-artwork").offsetWidth'), coverWidth)
  assert.equal(await run('document.querySelector("audio") === window.originalAudio'), true)
}

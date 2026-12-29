// Keep the last page while playing, without creating another saved preference.
export function settingsTabs(get) {
  const tabs = [...get('settingTabs').querySelectorAll('[role=tab]')]
  function select(active) {
    for (const tab of tabs) {
      const selected = tab === active
      tab.setAttribute('aria-selected', String(selected))
      tab.tabIndex = selected ? 0 : -1
      get(tab.getAttribute('aria-controls')).hidden = !selected
    }
    get('playPage').scrollTop = 0
  }
  tabs.forEach((tab, i) => {
    tab.onclick = () => select(tab)
    tab.onkeydown = event => {
      const index = {
        ArrowLeft: (i + tabs.length - 1) % tabs.length,
        ArrowRight: (i + 1) % tabs.length,
        Home: 0,
        End: tabs.length - 1,
      }[event.key]
      if (index === undefined) return
      event.preventDefault()
      event.stopPropagation()
      select(tabs[index])
      tabs[index].focus()
    }
  })
  return select
}

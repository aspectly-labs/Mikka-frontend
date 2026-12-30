import type { Bot } from '@mikka/client'

// A Factory still dispatches through one Bot. Its display identity belongs
// to navigation, never to an @mention or to an agent's profile.
export function factoryName(bot: Bot, workspace: string) {
  return bot.factoryName === null ? workspace : (bot.factoryName ?? bot.name)
}

export function factoryList(bots: Bot[], workspace: string) {
  return bots.map((bot) => ({ ...bot, name: factoryName(bot, workspace) }))
}

export function threadContextName(bots: Bot[], botId: string | null | undefined, workspace: string) {
  const owner = botId && bots.find((bot) => bot.id === botId)
  return owner ? factoryName(owner, workspace) : workspace
}

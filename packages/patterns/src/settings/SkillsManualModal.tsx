import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Input, Modal, Textarea } from '@mikka/ui'
import { Notice } from '../controls'
import { pluginsApi } from './pluginsClient'
import { Field, useAction } from './shared'

function toSlug(name: string) {
  const raw = name.toLowerCase().replace(/[^a-z0-9_-]+/g, '-')
  let start = 0
  let end = raw.length
  while (start < end && (raw[start] === '-' || raw[start] === '_')) start++
  while (end > start && (raw[end - 1] === '-' || raw[end - 1] === '_')) end--
  return raw.slice(start, end).slice(0, 60)
}

export function SkillsManualModal({
  skillsKey,
  close,
}: {
  skillsKey: readonly unknown[]
  close: () => void
}) {
  const { t } = useTranslation('settings')
  const [name, setName] = useState('')
  const [slug, setSlug] = useState('')
  const [slugTouched, setSlugTouched] = useState(false)
  const [instructions, setInstructions] = useState('')

  const effectiveSlug = slugTouched ? slug.trim() : toSlug(name)

  const create = useAction(
    () => JSON.stringify(['sk:manual', name.trim(), effectiveSlug, instructions.trim()]),
    (_, key) =>
      pluginsApi.createManualSkill(
        { name: name.trim(), slug: effectiveSlug, instructions: instructions.trim() },
        key,
      ),
    [skillsKey],
    close,
  )

  const valid = Boolean(
    name.trim() && /^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$/.test(effectiveSlug) && instructions.trim(),
  )

  return (
    <Modal title={t('Create skill')} closeLabel={t('Close', { ns: 'shell' })} close={close}>
      <form
        className="flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault()
          if (valid && !create.isPending) create.mutate(undefined)
        }}
      >
        <Field label={t('Name', { ns: 'shell' })}>
          <Input
            name="skillName"
            required
            maxLength={80}
            value={name}
            onChange={(e) => setName(e.currentTarget.value)}
          />
        </Field>
        <Field label={t('Slug')}>
          <Input
            name="skillSlug"
            required
            maxLength={100}
            pattern="^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$"
            value={effectiveSlug}
            onChange={(e) => {
              setSlugTouched(true)
              setSlug(e.currentTarget.value)
            }}
          />
        </Field>
        <Field label={t('Instructions')}>
          <Textarea
            name="skillInstructions"
            required
            rows={6}
            maxLength={12000}
            value={instructions}
            onChange={(e) => setInstructions(e.currentTarget.value)}
          />
        </Field>
        <Notice error={create.error} />
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={close}>
            {t('Cancel', { ns: 'common' })}
          </Button>
          <Button type="submit" variant="primary" disabled={!valid || create.isPending}>
            {t('Create', { ns: 'shell' })}
          </Button>
        </div>
      </form>
    </Modal>
  )
}

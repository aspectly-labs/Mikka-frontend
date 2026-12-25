import type { Environment } from '@mikka/client'
import { Button } from '@mikka/ui'
import { Folder, Plus } from 'lucide-react'

export function EnvironmentList({
  environments,
  create,
}: {
  environments: Environment[]
  create: () => void
}) {
  return (
    <section className="flex flex-col gap-4 py-5">
      <div className="flex flex-wrap justify-between items-center">
        <h2 className="font-medium">工作区环境</h2>
        <Button variant="outline" onClick={create}>
          <Plus />
          新建环境
        </Button>
      </div>
      {!environments.length && <p className="text-muted-foreground">暂无环境</p>}
      {environments.map((e) => (
        <div key={e.id} className="flex gap-3 wrap-anywhere">
          <Folder />
          <div>
            {e.name}
            <p className="text-xs text-muted-foreground">{e.repositoryKeys.join(' · ')}</p>
          </div>
        </div>
      ))}
    </section>
  )
}

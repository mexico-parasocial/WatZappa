import { DAY, HOUR, MINUTE, SECOND } from '@atproto/common'
import { LtHash } from '@atproto/space'
import { type DidString, SpaceRef, type SpaceRefString } from '@atproto/syntax'
import { ForbiddenError, InvalidRequestError } from '@atproto/xrpc-server'
import type { SpaceNotificationRetry } from './account-manager/db/index.js'
import { processNotifyWrite } from './api/com/atproto/space/write-access.js'
import type { AppContext } from './context.js'
import { spaceLogger } from './logger.js'

/** Coalesce by writer and space. Revision guards make duplicate deliveries and concurrent workers safe. */
export class SpaceWriteNotifications implements AsyncDisposable {
  private timer?: NodeJS.Timeout
  private running?: Promise<void>
  constructor(private readonly ctx: AppContext) {}
  private get db() {
    return this.ctx.accountManager.db.db
  }
  start() {
    if (this.timer) return
    const run = () =>
      void this.retryPending().catch((err) =>
        spaceLogger.warn({ err }, 'space write retry failed'),
      )
    this.timer = setInterval(run, 10 * SECOND)
    this.timer.unref()
    run()
  }
  async destroy() {
    clearInterval(this.timer)
    await this.running
  }
  async [Symbol.asyncDispose]() {
    await this.destroy()
  }
  async notify(
    space: SpaceRefString,
    repo: DidString,
    commit: { rev: string; setHash: Uint8Array } | null,
  ) {
    if (!commit || SpaceRef.parse(space).spaceDid === repo) return
    const now = Date.now()
    const row = {
      space,
      repo,
      repoRev: commit.rev,
      data: new LtHash(commit.setHash).digest(),
      attempts: 0,
      retryAt: now + MINUTE,
      expiresAt: now + DAY,
    }
    await this.db
      .insertInto('space_notification_retry')
      .values(row)
      .onConflict((oc) =>
        oc
          .columns(['repo', 'space'])
          .doUpdateSet(row)
          .where('space_notification_retry.repoRev', '<', row.repoRev),
      )
      .execute()
    await this.deliver(row)
  }
  retryPending(): Promise<void> {
    return (this.running ??= this.retry().finally(() => {
      this.running = undefined
    }))
  }
  private async retry() {
    const rows = await this.db
      .selectFrom('space_notification_retry')
      .selectAll()
      .where('retryAt', '<=', Date.now())
      .orderBy('retryAt')
      .limit(20)
      .execute()
    for (const row of rows) await this.deliver(row)
  }
  private async deliver(row: SpaceNotificationRetry) {
    const { space, repo, repoRev, data } = row
    if (row.expiresAt > Date.now()) {
      try {
        await processNotifyWrite(this.ctx, { space, repo, repoRev, data })
      } catch (err) {
        if (!(
          err instanceof ForbiddenError || err instanceof InvalidRequestError
        )) {
          const attempts = row.attempts + 1
          const retryAt = Math.min(
            row.expiresAt,
            Date.now() +
              Math.min(HOUR, MINUTE * 2 ** Math.min(6, row.attempts)),
          )
          await this.db
            .updateTable('space_notification_retry')
            .set({ attempts, retryAt })
            .where('repo', '=', repo)
            .where('space', '=', space)
            .where('repoRev', '=', repoRev)
            .where('attempts', '=', row.attempts)
            .execute()
          spaceLogger.warn({ err }, 'space write queued for retry')
          return
        }
        spaceLogger.warn({ err }, 'space write notification refused')
      }
    }
    await this.db
      .deleteFrom('space_notification_retry')
      .where('repo', '=', repo)
      .where('space', '=', space)
      .where('repoRev', '<=', repoRev)
      .execute()
  }
}

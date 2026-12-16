import {
  ASSEMBLY_DECISIONS,
  assemblyQuorumTarget,
  evaluateAssemblyVote,
  policyTallyOutcome,
} from './community-assembly.js'
import { resolveAvailableAction } from './community-authority.js'

describe('assembly decisions', () => {
  describe(assemblyQuorumTarget, () => {
    it.each([
      [0, 0],
      [1, 1],
      [3, 3],
      [10, 10],
      [11, 10],
      [50, 10],
      [100, 20],
      [1001, 201],
    ])('asks %i members for %i ballots', (electorate, target) => {
      expect(assemblyQuorumTarget(electorate)).toBe(target)
    })
  })

  describe(evaluateAssemblyVote, () => {
    const vote = (
      policy: 'assembly_majority' | 'assembly_supermajority',
      electorate: number,
      approvals: number,
      rejections: number,
      minQuorum?: number,
    ) =>
      evaluateAssemblyVote({
        policy,
        electorate,
        approvals,
        rejections,
        minQuorum,
      })

    it('passes a majority only with more than half of the ballots', () => {
      expect(vote('assembly_majority', 5, 3, 2).approved).toBe(true)
      expect(vote('assembly_majority', 4, 2, 2)).toMatchObject({
        approved: false,
        reason: 'threshold-not-met',
      })
    })

    it('passes a supermajority at exactly two thirds', () => {
      expect(vote('assembly_supermajority', 3, 2, 1).approved).toBe(true)
      expect(vote('assembly_supermajority', 6, 4, 2).approved).toBe(true)
      expect(vote('assembly_supermajority', 5, 3, 2)).toMatchObject({
        approved: false,
        reason: 'threshold-not-met',
      })
    })

    it('fails below quorum however lopsided the ballots are', () => {
      expect(vote('assembly_majority', 100, 5, 0)).toMatchObject({
        approved: false,
        reason: 'quorum-not-met',
        quorumTarget: 20,
      })
    })

    it('never passes without ballots, even for an empty electorate', () => {
      expect(vote('assembly_majority', 0, 0, 0)).toMatchObject({
        approved: false,
        reason: 'no-ballots',
      })
      expect(vote('assembly_majority', 7, 0, 0).approved).toBe(false)
    })

    it('lets the proposer raise the quorum and never lower it', () => {
      expect(vote('assembly_majority', 100, 25, 0).approved).toBe(true)
      expect(vote('assembly_majority', 100, 25, 0, 60)).toMatchObject({
        approved: false,
        reason: 'quorum-not-met',
        quorumTarget: 60,
      })
      expect(vote('assembly_majority', 100, 3, 0, 1).approved).toBe(false)
    })

    it('never lets a rejection complete the quorum', () => {
      // Nine approvals of a quorum of ten already hold a majority of it.
      expect(vote('assembly_majority', 50, 9, 0).approved).toBe(true)
      expect(vote('assembly_majority', 50, 5, 0)).toMatchObject({
        approved: false,
        reason: 'quorum-not-met',
      })
      // Five rejections reach the quorum and change nothing.
      expect(vote('assembly_majority', 50, 5, 5)).toMatchObject({
        approved: false,
        reason: 'threshold-not-met',
      })
    })

    it('never approves because someone voted against', () => {
      for (const policy of [
        'assembly_majority',
        'assembly_supermajority',
      ] as const) {
        for (const electorate of [1, 3, 12, 60, 200]) {
          for (let approvals = 0; approvals <= 45; approvals++) {
            for (let rejections = 0; rejections < 45; rejections++) {
              if (vote(policy, electorate, approvals, rejections).approved)
                continue
              expect(
                vote(policy, electorate, approvals, rejections + 1).approved,
              ).toBe(false)
            }
          }
        }
      }
    })

    it('counts a single member assembly', () => {
      expect(vote('assembly_majority', 1, 1, 0).approved).toBe(true)
      expect(vote('assembly_majority', 1, 0, 1).approved).toBe(false)
    })
  })

  describe(policyTallyOutcome, () => {
    const read = (signals: number[], quorumTarget: number) =>
      policyTallyOutcome({
        voteCount: signals.length,
        signalSum: signals.reduce((sum, signal) => sum + signal, 0),
        quorumTarget,
      })
    const many = (count: number, signal: number) =>
      Array.from({ length: count }, () => signal)

    it('reads a full quorum by its average', () => {
      expect(read(many(10, 3), 10)).toBe('strong_passed')
      expect(read(many(10, 1), 10)).toBe('passed')
      expect(read(many(10, -1), 10)).toBe('failed')
      expect(read([...many(5, 1), ...many(5, -1)], 10)).toBe('contested')
    })

    it('waits for ballots while the missing ones could change it', () => {
      expect(read([], 10)).toBe('insufficient_quorum')
      expect(read(many(4, 3), 10)).toBe('insufficient_quorum')
      expect(read(many(4, -3), 10)).toBe('insufficient_quorum')
    })

    it('does not let a ballot against complete the quorum', () => {
      // Nine at +2 of ten pass by themselves, as they would with a -1 added.
      expect(read(many(9, 2), 10)).toBe('passed')
      expect(read([...many(9, 2), -1], 10)).toBe('passed')
      // Six at +2 do not, and four ballots against do not make them.
      expect(read(many(6, 2), 10)).toBe('insufficient_quorum')
      expect(read([...many(6, 2), ...many(4, -1)], 10)).toBe('contested')
    })

    it('never moves towards the side a ballot opposes', () => {
      const rank = {
        failed: 0,
        contested: 1,
        insufficient_quorum: 1,
        // One side: a mild ballot in favour can dilute a strong average.
        passed: 2,
        strong_passed: 2,
      }
      for (const quorumTarget of [1, 4, 10, 25]) {
        for (let voteCount = 0; voteCount <= 30; voteCount++) {
          for (
            let signalSum = -3 * voteCount;
            signalSum <= 3 * voteCount;
            signalSum++
          ) {
            const before =
              rank[policyTallyOutcome({ voteCount, signalSum, quorumTarget })]
            for (const signal of [1, 2, 3]) {
              const after = (delta: number) =>
                rank[
                  policyTallyOutcome({
                    voteCount: voteCount + 1,
                    signalSum: signalSum + delta,
                    quorumTarget,
                  })
                ]
              expect(after(-signal)).toBeLessThanOrEqual(before)
              expect(after(signal)).toBeGreaterThanOrEqual(before)
            }
          }
        }
      }
    })
  })

  describe('ASSEMBLY_DECISIONS', () => {
    it('names the same policy as the available-action table', () => {
      for (const [action, { policy }] of Object.entries(ASSEMBLY_DECISIONS)) {
        expect(resolveAvailableAction(action, ['member'])).toMatchObject({
          status: 'requires_approval',
          policy,
        })
      }
    })

    it('does not reopen moderator elections or permanent sanctions', () => {
      for (const action of [
        'moderator.elect',
        'moderator.recall',
        'member.remove',
        'member.block',
      ]) {
        expect(ASSEMBLY_DECISIONS[action]).toBeUndefined()
      }
    })
  })
})

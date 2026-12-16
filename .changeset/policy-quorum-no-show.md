---
'@atproto/common': minor
'@atproto/bsky': minor
'@atproto/api': patch
'@atproto/pds': patch
'@atproto/ozone': patch
---

A ballot no longer completes a quorum for the side it opposes. The quorum was a turnout gate, so an opponent who voted could be the ballot that let a policy pass, or an assembly approve, and did better by abstaining. `evaluateAssemblyVote` now takes the approving share of the ballots cast or of the quorum, whichever is larger, and the new `policyTallyOutcome` in `@atproto/common` reads a policy with each ballot missing from the quorum counted as the mildest ballot against the leading side. `getPolicyTally` uses it: a lopsided policy can pass or fail before `voteCount` reaches `quorumTarget`, and `quorumMet` is now true once the missing ballots could no longer change `outcome`.

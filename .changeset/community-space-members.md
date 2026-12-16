---
'@atproto/bsky': patch
'@atproto/pds': patch
'@atproto/oauth-provider': patch
---

With `PDS_SPACES_ENABLED`, each community account owns a member-only space (`com.para.space.community`, key `members`). Its member list is projected from the community's event chain in the transaction that appends each event, so joining admits a member and leaving, removal, blocking or suspension drops them in the same commit. Active local members with an OAuth read grant can inspect the space configuration and exchange a single-use delegation for a key-bound credential. Members can contribute to their own repositories in a locally hosted community space. The authority sequences write notifications and exposes the writer list to signed readers. Signed reads check the current membership and requested repository audience. Signed subscribers can register, renew and withdraw daily write notifications. The PDS rechecks membership before forwarding updates and signs write and deletion notices for the destination service.

With `BSKY_SPACE_SYNC_ENABLED=true`, active members can request a temporary AppView key and use a credential bound to that key to read verified community space snapshots. Optional subscriptions invalidate cached snapshots. Each read reconciles the writer list to recover missed updates.

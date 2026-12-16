---
'@atproto/bsky': patch
'@atproto/api': patch
'@atproto/pds': patch
'@atproto/ozone': patch
---

Add collab posts (co-authored posts). An author lists invitees in `com.para.feed.collab`, which shares its post's record key. An invitee accepts with a `com.para.feed.collabAcceptance` in their own repo. A collaborator counts only while both records exist and neither account blocks the other. `com.para.feed.collabDeclaration` sets who may invite an account: everyone, accounts it follows (the default), or nobody.

The AppView joins the two records whichever arrives first. It puts the post on each collaborator's feeds (`feed_item` type `collab`, never a repost), and shows it once in a timeline that reaches it through several authors. Post views gain `collab` (co-authors, pending count for the author, the viewer's own state). New endpoints: `com.para.feed.getPostCollaborators`, `getCollabInvites`, and `declineCollabInvite`, a private decline kept only by the AppView. New notification reasons: `collab-invite` and `collab-accept`.

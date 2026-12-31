# Reading a freeze trail

## Two limits of a trail

**Read a freeze trail of `Advanced Debug Mode` with two limits in mind.** Each segment names only the HEAVIEST stack per plugin, so ending one cost makes the next one appear: on 2.20.0 the property synchronize hid most of the others, and a stack that is new in the trail is not proof of a new regression. A `getFileCache` walk made by another plugin is charged to this one, because its `getCache` patches are the nearest plugin frame, so look below `getFileCache` for the caller. In the owner's vault on 2.20.1 (107 h to 2026-12-31) the property synchronize fell from about 1,006 s in 39 h to 10 s, and other plugins' `getFileCache` walks were 1,796 s of this plugin's 2,875 s.

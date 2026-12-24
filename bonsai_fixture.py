# Public known-answer test, never a real wallet.
FIXTURE = 'zcash-digest-regular'
SIG_SHA256 = '931e54a3d21747cf6140cc5e88a3a07c2d11c09f8d81a971aa60acd850f530c3'
SIG_BYTES = 7812
POOL_BYTES = (10240, 5120, 3072, 3072, 1280, 1280, 1280, 1280, 1024, 1024, 1024)
ARENA_BYTES = sum(POOL_BYTES)  # Excludes signature, allocator metadata and UI.
